import Foundation
import Darwin
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import Vision

struct OCRLine: Codable, Sendable {
    let text: String
    let confidence: Double
    let warning: String
    let top: Double
    let bottom: Double
}

/// Call off the UI thread for one explicitly selected, local image.
struct RosterOCR {
    static let byteLimit = 16 * 1024 * 1024
    static let pixelLimit = 50_000_000
    static let edgeLimit = 10_000
    static let workingEdge = 3_200

    enum Failure: LocalizedError, Equatable {
        case format, unavailable, size, damaged, frames, pixels, direction, language, vision, empty, crowded
        var errorDescription: String? {
            switch self {
            case .format: return "请选择一张 JPG、JPEG、PNG 或 HEIC 图片，扩展名应与图片格式相符。"
            case .unavailable: return "请选已下载到本机的普通图片文件。无法读取链接、云端占位文件或网络卷。"
            case .size: return "图片超过 16 MB，请缩小后重试。"
            case .damaged: return "图片无法完整解码，请重新导出。"
            case .frames: return "请选择一张静态图片，暂不读取动画或多帧文件。"
            case .pixels: return "图片每边需为 96 至 10,000 像素，总计不超过 5,000 万像素。"
            case .direction: return "图片方向信息异常，请转正并重新导出。"
            case .language: return "这台 Mac 暂时无法使用系统的中文文字识别。可改用粘贴名单。"
            case .vision: return "系统文字识别未完成，请换一张清晰的单列名单。"
            case .empty: return "没读到文字，请让名单充满画面，避开反光和遮挡。"
            case .crowded: return "文字过多，请裁成单列，每次拍 6 到 50 人。"
            }
        }
    }

    // Inspect before opening a placeholder. Recheck the opened file and bound
    // the actual read. Do not follow a file link or enumerate its directory.
    private static func load(_ url: URL) throws -> (Data, String) {
        guard url.isFileURL, (url.host ?? "").isEmpty || url.host == "localhost",
              !url.hasDirectoryPath else { throw Failure.unavailable }
        let type: UTType
        switch url.pathExtension.lowercased() {
        case "jpg", "jpeg": type = .jpeg
        case "png": type = .png
        case "heic": type = .heic
        default: throw Failure.format
        }
        let bytes = try url.withUnsafeFileSystemRepresentation { path -> Data in
            guard let path else { throw Failure.unavailable }
            var info = stat()
            var volume = statfs()
            guard lstat(path, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
                  info.st_flags & UInt32(SF_DATALESS) == 0, statfs(path, &volume) == 0,
                  volume.f_flags & UInt32(MNT_LOCAL) != 0 else { throw Failure.unavailable }
            guard info.st_size <= byteLimit else { throw Failure.size }
            let fd = Darwin.open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
            guard fd >= 0 else { throw Failure.unavailable }
            defer { Darwin.close(fd) }
            var opened = stat()
            guard fstat(fd, &opened) == 0, opened.st_dev == info.st_dev,
                  opened.st_ino == info.st_ino, opened.st_size == info.st_size,
                  opened.st_mode & S_IFMT == S_IFREG else { throw Failure.unavailable }
            guard opened.st_size > 0 else { throw Failure.damaged }
            var result = Data(count: Int(opened.st_size))
            try result.withUnsafeMutableBytes { buffer in
                guard let base = buffer.baseAddress else { throw Failure.damaged }
                var offset = 0
                while offset < buffer.count {
                    let n = Darwin.read(fd, base.advanced(by: offset), buffer.count - offset)
                    if n < 0 && errno == EINTR { continue }
                    guard n > 0 else { throw Failure.unavailable }
                    offset += n
                }
            }
            var after = stat()
            guard fstat(fd, &after) == 0, after.st_size == opened.st_size,
                  after.st_mtimespec.tv_sec == opened.st_mtimespec.tv_sec,
                  after.st_mtimespec.tv_nsec == opened.st_mtimespec.tv_nsec else { throw Failure.unavailable }
            return result
        }
        return (bytes, type.identifier)
    }

    static func checkGeometry(width: Int, height: Int, orientation: Int) throws {
        guard (96...edgeLimit).contains(width), (96...edgeLimit).contains(height),
              width * height <= pixelLimit else { throw Failure.pixels }
        guard (1...8).contains(orientation) else { throw Failure.direction }
    }

    static func uprightImage(_ url: URL) throws -> CGImage {
        let (bytes, type) = try load(url)
        let metadata = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(bytes as CFData, metadata),
              let detected = CGImageSourceGetType(source) else { throw Failure.damaged }
        guard detected as String == type else { throw Failure.format }
        guard CGImageSourceGetCount(source) == 1 else { throw Failure.frames }
        guard let props = CGImageSourceCopyPropertiesAtIndex(source, 0, metadata) as? [CFString: Any],
              let width = props[kCGImagePropertyPixelWidth] as? Int,
              let height = props[kCGImagePropertyPixelHeight] as? Int else { throw Failure.damaged }
        let orientation = props[kCGImagePropertyOrientation] as? Int ?? 1
        try checkGeometry(width: width, height: height, orientation: orientation)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: min(workingEdge, max(width, height)),
            kCGImageSourceShouldCacheImmediately: true
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete,
              max(image.width, image.height) <= workingEdge else { throw Failure.damaged }
        return image
    }

    static func recognize(_ url: URL) throws -> [OCRLine] {
        try recognizeForPreview(url).lines
    }

    /// The very same upright pixels are returned for review. No second URL read.
    static func recognizeForPreview(_ url: URL) throws -> (lines: [OCRLine], picture: CGImage) {
        try autoreleasepool {
            let image = try uprightImage(url)
            let request = VNRecognizeTextRequest()
            request.revision = VNRecognizeTextRequestRevision3
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false
            request.automaticallyDetectsLanguage = false
            request.preferBackgroundProcessing = true
            let supported = (try? request.supportedRecognitionLanguages()) ?? []
            let languages = ["zh-Hans", "zh-Hant", "en-US"].filter { supported.contains($0) }
            guard languages.contains("zh-Hans") else { throw Failure.language }
            request.recognitionLanguages = languages
            let handler = VNImageRequestHandler(cgImage: image, orientation: .up)
            do { try handler.perform([request]) }
            catch { throw Failure.vision }
            let observations = request.results ?? []
            guard observations.count <= 300 else { throw Failure.crowded }
            var parts = [Part]()
            for observation in observations {
                guard let candidate = observation.topCandidates(1).first else { throw Failure.vision }
                let bounds = observation.boundingBox.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
                guard !bounds.isEmpty else { throw Failure.vision }
                parts.append(Part(text: candidate.string, confidence: Double(candidate.confidence),
                                  left: bounds.minX, right: bounds.maxX,
                                  top: 1 - bounds.maxY, bottom: 1 - bounds.minY))
            }
            let expanded = try recoverIsolatedIDs(parts, image: image, languages: languages)
            return (try assemble(expanded), image)
        }
    }

    struct Part {
        let text: String
        let confidence: Double
        let left: Double
        let right: Double
        let top: Double
        let bottom: Double
        var recovered = false
        var mid: Double { (top + bottom) / 2 }
        var height: Double { bottom - top }
    }

    /// A number alone is useful evidence. If it has room to its right and its
    /// band is isolated, ask Vision once more about that strip of actual pixels.
    /// Never guess an ID or add a line unsupported by the first pass.
    private static func recoverIsolatedIDs(_ parts: [Part], image: CGImage, languages: [String]) throws -> [Part] {
        var all = parts
        var attempts = 0
        let w = Double(image.width), h = Double(image.height)
        for (i, p) in parts.enumerated() {
            guard attempts < 8 else { break }
            guard looksLikeID(folded(p.text)), p.right < 0.75 else { continue }
            let other = parts.indices.filter { $0 != i }.map { parts[$0].mid }
            let clearance = other.map { abs(p.mid - $0) }.min() ?? 1
            let span = min(1.12 * p.height, 0.47 * clearance)
            guard span >= 0.73 * p.height, span * h >= 12 else { continue }
            let rect = CGRect(x: ceil(p.right*w), y: (p.mid-span)*h,
                              width: w-ceil(p.right*w), height: 2*span*h).integral
                .intersection(CGRect(x:0, y:0, width:w, height:h))
            guard !rect.isEmpty, let strip = image.cropping(to: rect) else { continue }
            attempts += 1
            let request = VNRecognizeTextRequest()
            request.revision = VNRecognizeTextRequestRevision3
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false
            request.recognitionLanguages = languages
            request.preferBackgroundProcessing = true
            do { try VNImageRequestHandler(cgImage: strip, orientation:.up).perform([request]) }
            catch { continue } // The original ID still goes to review.
            guard let found = request.results, found.count == 1,
                  let candidate = found[0].topCandidates(1).first,
                  matches(folded(candidate.string), #"^[\p{Han} ·]{2,10}$"#) else { continue }
            let box = found[0].boundingBox.intersection(CGRect(x:0, y:0, width:1, height:1))
            guard !box.isEmpty else { continue }
            let name = Part(text:candidate.string, confidence:Double(candidate.confidence),
                            left:(rect.minX + rect.width * box.minX)/w,
                            right:(rect.minX + rect.width * box.maxX)/w,
                            top:(rect.minY + rect.height * (1-box.maxY))/h,
                            bottom:(rect.minY + rect.height * (1-box.minY))/h,
                            recovered:true)
            if Band(p).accepts(name) { all.append(name) }
        }
        return all
    }

    private struct Band {
        var parts: [Part]
        let anchor: Part
        init(_ p: Part) { parts = [p]; anchor = p }
        func accepts(_ p: Part) -> Bool {
            // A fixed anchor prevents a tall outlier from chaining rows.
            let h = min(p.height, anchor.height)
            let overlap = min(p.bottom, anchor.bottom) - max(p.top, anchor.top)
            return overlap >= 0.52 * h && abs(p.mid - anchor.mid) <= 0.55 * h
        }
    }
    private struct Draft {
        let text: String
        let confidence: Double
        let top: Double
        let bottom: Double
        var flags: [String] = []
        var id = ""
        var name = ""
    }

    private static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    private static func folded(_ text: String) -> String {
        text.precomposedStringWithCompatibilityMapping.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func looksLikeID(_ text: String) -> Bool {
        matches(text, #"^(?=[a-zA-Z0-9-]*[0-9])[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$"#)
    }

    private static func beginsID(_ text: String) -> Bool {
        guard let token = folded(text).split(whereSeparator: \.isWhitespace).first else { return false }
        return looksLikeID(String(token)) || matches(String(token), #"^[0-9]{2,}(?=\p{Han})"#)
    }

    private static func splitColumns(_ parts: [Part]) -> [[Part]] {
        var columns = [[Part]]()
        var current = [Part]()
        for p in parts.sorted(by: { $0.left < $1.left }) {
            if let prev = current.last {
                let gap = p.left - prev.right
                let left = current.map(\.text).joined(separator: " ")
                let pair = beginsID(left) && matches(left, #"\p{Han}|\s+\p{L}"#) && beginsID(p.text)
                let separateNames = gap >= 0.12 && matches(folded(left), #"^\p{Han}{2,6}$"#)
                    && matches(folded(p.text), #"^\p{Han}{2,6}$"#)
                let isHeader = matches(left + p.text, #"学号|學號|编号|序号|姓名|班级"#)
                if pair || (separateNames && !isHeader) {
                    columns.append(current)
                    current = []
                }
            }
            current.append(p)
        }
        if !current.isEmpty { columns.append(current) }
        return columns
    }

    private static func draft(_ parts: [Part], multiple: Bool) -> Draft {
        let text = parts.map(\.text).joined(separator: " ")
        let confidence = parts.map(\.confidence).min() ?? 0
        var row = Draft(text: text, confidence: confidence,
                        top: parts.map(\.top).min() ?? 0, bottom: parts.map(\.bottom).max() ?? 1)
        let trimmed = folded(text)
        if multiple { row.flags.append("疑似多列") }
        if confidence < 0.75 { row.flags.append("识别把握较低") }
        if parts.contains(where: { $0.recovered }) { row.flags.append("局部复读，请核对姓名") }
        if matches(trimmed, #"[\p{Cc}\p{Cf}]"#) { row.flags.append("含隐藏字符") }
        if matches(trimmed, #"姓名|学号|學號|名单|名單|编号|班级|签到|序号|(?i:\b(?:name|student\s*id)\b)"#) {
            row.flags.append("疑似标题或表头")
            return row
        }
        var words = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        if let first = words.first, looksLikeID(first) {
            row.id = words.removeFirst()
        } else if let last = words.last, looksLikeID(last) {
            row.id = words.removeLast()
        } else if let r = trimmed.range(of: #"^[0-9]{2,}(?=\p{Han})"#, options: .regularExpression) {
            // Only for comparison. Keep the original text untouched.
            row.id = String(trimmed[r])
            words = [String(trimmed[r.upperBound...])]
            row.flags.append("编号与姓名相连")
        }
        row.name = words.joined().lowercased()
        if row.name.isEmpty { row.flags.append("疑似缺姓名") }
        if matches(row.id, #"[OoIl]"#) { row.flags.append("核对编号中的字母和数字") }
        if matches(row.name, #"[0-9]"#) { row.flags.append("疑似多列或编号断开") }
        if matches(row.name, #"\p{Latin}"#) { row.flags.append("核对拼音或外文姓名") }
        if words.count > 1 && words.allSatisfy({ matches($0, #"^\p{Han}{2,}$"#) }) {
            row.flags.append("疑似多个姓名")
        }
        if !row.name.isEmpty && !matches(row.name, #"^\p{Han}{2,6}$"#) &&
            !matches(row.name, #"\p{Latin}|[0-9]"#) { row.flags.append("核对姓名") }
        return row
    }

    static func assemble(_ parts: [Part]) throws -> [OCRLine] {
        guard !parts.isEmpty else { throw Failure.empty }
        guard parts.count <= 300, parts.reduce(0, { $0 + $1.text.utf8.count }) <= 24_000
            else { throw Failure.crowded }
        var bands = [Band]()
        for p in parts.sorted(by: { $0.mid == $1.mid ? $0.left < $1.left : $0.mid < $1.mid }) {
            guard (0...1).contains(p.top), (0...1).contains(p.bottom), p.bottom > p.top,
                  (0...1).contains(p.left), (0...1).contains(p.right), p.right > p.left,
                  (0...1).contains(p.confidence), !folded(p.text).isEmpty else { throw Failure.vision }
            if let i = bands.indices.last, bands[i].accepts(p) {
                bands[i].parts.append(p)
            } else {
                bands.append(Band(p))
            }
        }
        var rows = [Draft]()
        for band in bands {
            let columns = splitColumns(band.parts)
            for column in columns { rows.append(draft(column, multiple: columns.count > 1)) }
        }
        guard rows.count <= 120 else { throw Failure.crowded }
        let ids = Dictionary(grouping: rows.filter { !$0.id.isEmpty }, by: { $0.id.lowercased() })
        let names = Dictionary(grouping: rows.filter { !$0.name.isEmpty }, by: \.name)
        let digits = rows.filter { matches($0.id, #"^\d+$"#) }
        let lengths = Dictionary(grouping: digits, by: { $0.id.count })
        let common = lengths.first { _, list in list.count >= 3 && list.count * 2 > digits.count }?.key
        return rows.map { row in
            var flags = row.flags
            if (ids[row.id.lowercased()]?.count ?? 0) > 1 { flags.append("编号重复") }
            if (names[row.name]?.count ?? 0) > 1 { flags.append("同名，核对编号") }
            if let common, matches(row.id, #"^\d+$"#), row.id.count != common {
                flags.append("编号位数不同，核对前导零")
            }
            if row.id.isEmpty && ids.count >= 3 && !row.name.isEmpty { flags.append("未读到编号") }
            return OCRLine(text: row.text, confidence: row.confidence, warning: flags.joined(separator: " · "),
                           top: row.top, bottom: row.bottom)
        }
    }
}
