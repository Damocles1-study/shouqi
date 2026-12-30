import Foundation
import CoreText
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// These generated strings exist only in this standalone test executable.
private let people = ["林杉","陈小雨","方一","苏文","王明","叶青","周宁","张宇","叶青","沈安","刘晓南","许星",
                      "胡小林","夏雨","徐小云","于平","李华","马宁","陆平","朱安","邓亮","董一","林天","潘静",
                      "蔡小雨","秦松","齐林","赵春","王林","顾小南","吴云","吴东","谢小山","韩林","田平","曾佳",
                      "许宁","傅文","冯清","肖安","杜雪","罗小雪","钟灵","施阳","程文","周天","杨明","孙小白","姚青","高山"]
private struct TestError: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}
private func require(_ condition: Bool, _ reason: String) throws {
    if !condition { throw TestError(reason) }
}
private func bitmap(_ width: Int, _ height: Int) throws -> CGContext {
    guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                              bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { throw TestError("bitmap allocation") }
    return ctx
}
private func fill(_ ctx: CGContext, _ rect: CGRect, _ level: CGFloat, alpha: CGFloat = 1) {
    ctx.setFillColor(red: level, green: level, blue: level, alpha: alpha)
    ctx.fill(rect)
}
private func write(_ ctx: CGContext, _ text: String, _ x: CGFloat, _ y: CGFloat, size: CGFloat, gray: CGFloat) {
    let font = CTFontCreateWithName("PingFangSC-Medium" as CFString, size, nil)
    let color = CGColor(gray: gray, alpha: 1)
    let string = NSAttributedString(string: text, attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): color
    ])
    ctx.textPosition = CGPoint(x: x, y: y)
    CTLineDraw(CTLineCreateWithAttributedString(string), ctx)
}

private struct Fixture {
    let count: Int
    var namesOnly = false
    var glare = false
    var projection = false
    var width: Int { count > 20 ? 620 : 860 }
    var pitch: Int { count > 20 ? 56 : 98 }
    var height: Int { (count + 1) * pitch }
    func id(_ i: Int) -> String { String(format:"%04d", i+1) }
    func center(_ i: Int) -> Double { Double(i+1) / Double(count+1) }
    func draw() throws -> CGImage {
        let ctx = try bitmap(width, height)
        fill(ctx, CGRect(x:0, y:0, width:width, height:height), glare || projection ? 0.82 : 1)
        if projection {
            ctx.concatenate(CGAffineTransform(a:1, b:0.018, c:0.018, d:1, tx:-12, ty:-6))
        }
        let size = CGFloat(pitch) * 0.53
        for i in 0..<count {
            let y = CGFloat(height - (i+1) * pitch) - size * 0.36
            let color: CGFloat = glare || projection ? 0.31 : 0.07
            if !namesOnly { write(ctx, id(i), CGFloat(width)*0.15, y, size:size, gray:color) }
            write(ctx, people[i], CGFloat(width)*(namesOnly ? 0.31 : 0.50), y, size:size, gray:color)
        }
        if glare {
            // One fully occluded row and two partial highlights. Missing text
            // must stay missing: the app must never infer sequential identifiers.
            let block = CGFloat(height - pitch*5)
            fill(ctx, CGRect(x:0, y:block-CGFloat(pitch)*0.43, width:CGFloat(width), height:CGFloat(pitch)*0.86), 1)
            let shine = CGFloat(height - pitch*8)
            fill(ctx, CGRect(x:0,y:shine-size*0.6,width:CGFloat(width)*0.24,height:size*1.2), 0.97)
            fill(ctx, CGRect(x:CGFloat(width)*0.5,y:shine-CGFloat(pitch)-size*0.6,
                             width:size*0.7,height:size*1.3), 0.97, alpha:0.88)
        }
        if projection {
            // Mild shear, periodic screen bands, a light gradient and resampling.
            for y in stride(from:0, to:height, by:5) {
                fill(ctx, CGRect(x:0,y:y,width:width,height:1),0.12,alpha:0.06)
            }
            for x in stride(from:0, to:width, by:8) {
                fill(ctx, CGRect(x:x,y:0,width:8,height:height),1,alpha:0.32*CGFloat(x)/CGFloat(width))
            }
            let small = try bitmap(width/2,height/2)
            small.interpolationQuality = .high
            small.draw(ctx.makeImage()!,in:CGRect(x:0,y:0,width:width/2,height:height/2))
            let full = try bitmap(width,height)
            full.interpolationQuality = .high
            full.draw(small.makeImage()!,in:CGRect(x:0,y:0,width:width,height:height))
            return full.makeImage()!
        }
        guard let image = ctx.makeImage() else { throw TestError("drawing failed") }
        return image
    }
}
private func rotated(_ image: CGImage) throws -> CGImage {
    let ctx = try bitmap(image.height, image.width)
    ctx.translateBy(x:CGFloat(image.height), y:0)
    ctx.rotate(by:.pi/2)
    ctx.draw(image, in:CGRect(x:0,y:0,width:image.width,height:image.height))
    guard let swapped = ctx.makeImage() else { throw TestError("cannot rotate") }
    return swapped
}
private func encode(_ image: CGImage, type: UTType = .png, orientation: Int = 1) throws -> Data {
    let data = NSMutableData()
    guard let sink = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil)
        else { throw TestError("cannot create image encoder") }
    let options: [CFString:Any] = [kCGImagePropertyOrientation:orientation,
                                     kCGImageDestinationLossyCompressionQuality:0.88]
    CGImageDestinationAddImage(sink, image, options as CFDictionary)
    guard CGImageDestinationFinalize(sink) else { throw TestError("cannot encode image") }
    return data as Data
}

private func unique(_ bytes: Data, _ url: URL) throws {
    try bytes.write(to:url,options:.withoutOverwriting)
}
@main struct TestOCR {
    static func main() {
        do {
            let args = Array(CommandLine.arguments.dropFirst())
            if args.count == 2 && args[0] == "--sample" && args[1].lowercased().hasSuffix(".png") {
                try unique(encode(Fixture(count:12).draw()), URL(fileURLWithPath:args[1]))
                print("合成清晰名单 · 12 行 · 860 × 1274")
                return
            }
            try require(args.isEmpty, "usage: test-ocr.sh [--sample NEW.png]")
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("sq-ocr-"+UUID().uuidString)
            try FileManager.default.createDirectory(at:dir, withIntermediateDirectories:false,
                                                    attributes:[.posixPermissions:0o700])
            defer { try? FileManager.default.removeItem(at:dir) }
            try run(dir)
        } catch {
            let message = (error as? RosterOCR.Failure)?.errorDescription ?? String(describing:error)
            FileHandle.standardError.write(Data(("OCR test failed: "+message+"\n").utf8))
            exit(1)
        }
    }
}

private func clean(_ text: String) -> String { text.filter { !$0.isWhitespace } }

private func evaluate(_ title: String, _ fixture: Fixture, _ url: URL) throws -> [String: Any] {
    let start = Date()
    let result = try RosterOCR.recognizeForPreview(url)
    try require(result.picture.width == fixture.width && result.picture.height == fixture.height,
                "review pixels and upright coordinates differ")
    let lines = result.lines
    let seconds = Date().timeIntervalSince(start)
    let decoded = try JSONDecoder().decode([OCRLine].self, from: JSONEncoder().encode(lines))
    try require(decoded.map(\.text) == lines.map(\.text), "JSON text round trip")
    var slots = Array(repeating: [OCRLine](), count: fixture.count)
    var extra = [String]()
    for line in lines {
        try require(line.top >= 0 && line.top < line.bottom && line.bottom <= 1, "image bounds")
        try require((0...1).contains(line.confidence), "unbounded confidence")
        let y = (line.top + line.bottom) / 2
        let index = Int((y * Double(fixture.count+1)).rounded()) - 1
        if slots.indices.contains(index) && abs(y - fixture.center(index)) < 0.46/Double(fixture.count+1) {
            slots[index].append(line)
        } else { extra.append(line.text) }
    }
    var exact = 0, idExact = 0, missing = 0, corrections = 0, flagged = 0
    var detail = [[String:Any]]()
    for (i, seen) in slots.enumerated() {
        let id = fixture.namesOnly ? "" : fixture.id(i)
        let truth = fixture.namesOnly ? people[i] : id+" "+people[i]
        let equal = seen.count == 1 && clean(seen[0].text) == clean(truth)
        if equal { exact += 1 }
        if !id.isEmpty && seen.count == 1 && clean(seen[0].text).prefix(while: { $0.isASCII && $0.isNumber }) == id {
            idExact += 1
        }
        if seen.isEmpty { missing += 1 }
        if seen.contains(where: { $0.warning.contains("局部复读") }) { corrections += 1 }
        if seen.contains(where: { !$0.warning.isEmpty }) { flagged += 1 }
        detail.append(["row":i+1, "expected":truth, "observed":seen.map(\.text), "exact":equal,
                       "warnings":seen.map(\.warning), "confidence":seen.map { Int(($0.confidence * 1000).rounded()) }])
    }
    let idScore: Any = fixture.namesOnly ? NSNull() : idExact as Any
    return ["case":title, "expected":fixture.count, "observed":lines.count,
            "exact":exact, "idExact":idScore, "missing":missing, "outside":extra,
            "localRead":corrections, "flagged":flagged, "rows":detail, "elapsedMs":Int(seconds * 1000)]
}

private func geometryAndFiles(_ dir: URL) throws -> Int {
    typealias Failure = RosterOCR.Failure
    var n = 0
    func test(_ ok: Bool, _ message: String) throws {
        try require(ok, message); n += 1
    }
    func refused(_ why: Failure, _ action: () throws -> Void) throws {
        do { try action(); throw TestError("accepted invalid input for \(why)") }
        catch let actual as Failure { try test(why == actual, "unexpected rejection: \(actual) instead of \(why)") }
    }
    typealias Part = RosterOCR.Part
    func box(_ text: String, _ x: Double, _ y: Double, _ c: Double = 0.94) -> Part {
        Part(text:text, confidence:c, left:x, right:x+0.10, top:y, bottom:y+0.04)
    }
    let fragments = [box("学号",0.08,0.02),box("姓名",0.35,0.02),
                     box("0001",0.08,0.10),box("李云",0.35,0.103,0.5),
                     box("0002",0.08,0.18),box("李云",0.35,0.18),
                     box("0003",0.08,0.26),box("Lin Shan",0.35,0.26),
                     box("04",0.08,0.34),box("方一",0.35,0.34),
                     box("0005",0.08,0.42),box("苏宁",0.35,0.42),
                     box("0006",0.6,0.42),box("王田",0.8,0.42),
                     box("OO21 陈一",0.08,0.50),box("0007",0.08,0.58),
                     box("李华",0.08,0.66),box("苏文",0.6,0.66)]
    let rows = try RosterOCR.assemble(Array(fragments.reversed()))
    try test(rows.count == 11, "retained split and merged rows: " + rows.map(\.text).joined(separator:"|"))
    try test(rows[0].warning.contains("表头"), "heading")
    try test(rows[1].text == "0001 李云" && rows[1].confidence == 0.5, "ID, name and confidence")
    try test(abs(rows[1].top - 0.1) < 1e-6 && abs(rows[1].bottom - 0.143) < 1e-6, "row bounds")
    try test(rows[1].warning.contains("同名") && rows[2].warning.contains("同名"), "both duplicate names")
    try test(rows[3].text == "0003 Lin Shan" && rows[3].warning.contains("拼音"), "unmodified Latin name")
    try test(rows[4].text == "04 方一" && rows[4].warning.contains("前导零"), "do not pad")
    try test(rows[5].text == "0005 苏宁" && rows[6].text == "0006 王田", "two ID/name columns")
    try test([5,6,9,10].allSatisfy { rows[$0].warning.contains("多列") }, "two-column warning")
    try test(rows[7].text.hasPrefix("OO21") && rows[7].warning.contains("字母"), "do not change O to zero")
    try test(rows[8].text == "0007" && rows[8].warning.contains("缺姓名"), "keep isolated number")
    let duplicates = try RosterOCR.assemble([box("0123 赵文",0.2,0.2),box("0123 钱丰",0.2,0.3)])
    try test(duplicates.allSatisfy { $0.warning.contains("编号重复") }, "duplicate ID")
    try refused(.empty) { _ = try RosterOCR.assemble([]) }
    try refused(.crowded) { _ = try RosterOCR.assemble(Array(repeating:fragments[0],count:301)) }
    try refused(.vision) { _ = try RosterOCR.assemble([box("甲",0.2,0.99)]) }
    for orientation in 1...8 {
        try RosterOCR.checkGeometry(width:5000,height:10000,orientation:orientation)
    }
    try refused(.direction) { try RosterOCR.checkGeometry(width:700,height:900,orientation:9) }
    try refused(.pixels) { try RosterOCR.checkGeometry(width:5001,height:10000,orientation:1) }
    try refused(.pixels) { try RosterOCR.checkGeometry(width:500,height:Int.max,orientation:1) }
    try refused(.unavailable) { _ = try RosterOCR.recognize(URL(string:"https://invalid.example/none.jpg")!) }
    try refused(.format) { _ = try RosterOCR.recognize(dir.appendingPathComponent("synthetic.tiff")) }
    let bad = dir.appendingPathComponent("bad.png")
    try unique(Data("not an image".utf8), bad)
    try refused(.damaged) { _ = try RosterOCR.recognize(bad) }
    let mismatch = dir.appendingPathComponent("wrong.jpg")
    try unique(encode(Fixture(count:6).draw()), mismatch)
    try refused(.format) { _ = try RosterOCR.recognize(mismatch) }
    let link = dir.appendingPathComponent("link.png")
    try FileManager.default.createSymbolicLink(at:link,withDestinationURL:bad)
    try refused(.unavailable) { _ = try RosterOCR.recognize(link) }
    let oversized = dir.appendingPathComponent("huge.png")
    try unique(Data(repeating:0,count:RosterOCR.byteLimit+1), oversized)
    try refused(.size) { _ = try RosterOCR.recognize(oversized) }
    let tiny = dir.appendingPathComponent("tiny.png")
    try unique(encode(bitmap(95,200).makeImage()!), tiny)
    try refused(.pixels) { _ = try RosterOCR.recognize(tiny) }
    let blank = dir.appendingPathComponent("blank.png")
    let white = try bitmap(350,420)
    fill(white,CGRect(x:0,y:0,width:350,height:420),1)
    try unique(encode(white.makeImage()!), blank)
    try refused(.empty) { _ = try RosterOCR.recognize(blank) }
    return n
}

private func run(_ dir: URL) throws {
    let unitChecks = try geometryAndFiles(dir)
    var results = [[String:Any]]()
    let fixtures: [(String,Fixture,UTType,Int)] = [
        ("clear", Fixture(count:12), .png, 1),
        ("rotated", Fixture(count:12), .jpeg, 6),
        ("namesOnly", Fixture(count:6,namesOnly:true), .png, 1),
        ("dense", Fixture(count:50), .jpeg, 1),
        ("glare", Fixture(count:12,glare:true), .jpeg, 1),
        ("screen", Fixture(count:18,projection:true), .jpeg, 1)
    ]
    for (label,fixture,type,orientation) in fixtures {
        let result = try autoreleasepool {
            let raw = try fixture.draw()
            let pixels = orientation == 6 ? try rotated(raw) : raw
            let url = dir.appendingPathComponent(label).appendingPathExtension(type == .jpeg ? "JPEG" : "png")
            try unique(encode(pixels,type:type,orientation:orientation),url)
            return try evaluate(label, fixture, url)
        }
        results.append(result)
    }
    let syntheticHEIC = dir.appendingPathComponent("still.heic")
    let heic = try encode(Fixture(count:6).draw(), type:.heic)
    try unique(heic,syntheticHEIC)
    results.append(try evaluate("heic",Fixture(count:6),syntheticHEIC))
    let output: [String:Any] = ["synthetic":true, "checks":unitChecks, "cases":results,
                                "confidenceUnit":"0..1000", "system":ProcessInfo.processInfo.operatingSystemVersionString]
    var encoded = try JSONSerialization.data(withJSONObject:output,options:[.sortedKeys,.withoutEscapingSlashes])
    encoded.append(10)
    FileHandle.standardOutput.write(encoded)
    try require(results[0]["exact"] as! Int >= 9, "clear roster: fewer than 9 of 12 exact rows")
    try require(results[1]["exact"] as! Int >= 9, "rotated roster: fewer than 9 of 12 exact rows")
    try require(results[2]["exact"] as! Int >= 4, "name-only roster: fewer than 4 of 6 exact rows")
    try require(results[3]["exact"] as! Int >= 40, "dense roster: fewer than 40 of 50 exact rows")
    try require((results[4]["exact"] as! Int) < 12, "fully occluded person must not be inferred")
    try require(results[5]["exact"] as! Int >= 12, "screen: fewer than 12 of 18 exact rows")
    try require(results[6]["exact"] as! Int >= 4, "HEIC: fewer than 4 of 6 exact rows")
    for result in results where result["case"] as? String != "namesOnly" {
        try require((result["idExact"] as! Int) >= (result["exact"] as! Int), "ID statistics disagree with row scores")
    }
}
