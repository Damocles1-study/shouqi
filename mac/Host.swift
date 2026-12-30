import AppKit
import WebKit
import UniformTypeIdentifiers
import ImageIO
import Foundation

enum BatchError: Error { case excessive, unsupported, incomplete }
struct SelectedBatch {
    // Enumerate metadata without following links or opening submitted files.
    static func rows(_ urls: [URL], isDirectory: Bool) throws -> [[String: Any]] {
        var accepted = [[String: Any]]()
        var checked = 0
        let attrs: Set<URLResourceKey> = [.nameKey,.fileSizeKey,.isRegularFileKey,.isDirectoryKey,.isSymbolicLinkKey,.isPackageKey,.isAliasFileKey]
        func visit(_ item: URL, _ iterator: FileManager.DirectoryEnumerator?) throws {
            checked += 1
            guard checked <= 20000, item.isFileURL else { throw BatchError.excessive }
            let r = try item.resourceValues(forKeys: attrs)
            if r.isSymbolicLink == true || r.isAliasFile == true || (r.isDirectory == true && r.isPackage == true) {
                if r.isDirectory == true { iterator?.skipDescendants() }
                throw BatchError.unsupported
            }
            if r.isDirectory == true, iterator != nil { return }
            guard r.isRegularFile == true, let bytes = r.fileSize, bytes >= 0,
                  let name = r.name, !name.isEmpty, accepted.count < 5000 else { throw BatchError.excessive }
            accepted.append(["name":name,"size":bytes])
        }
        if isDirectory {
            guard urls.count == 1, let root = urls.first, root.isFileURL else { throw BatchError.unsupported }
            let r = try root.resourceValues(forKeys: attrs)
            guard r.isDirectory == true, r.isSymbolicLink != true, r.isPackage != true else { throw BatchError.unsupported }
            var failure = false
            guard let list = FileManager.default.enumerator(at: root, includingPropertiesForKeys: Array(attrs),
                options: [.skipsHiddenFiles, .skipsPackageDescendants], errorHandler: { _,_ in failure = true;return false })
                else { throw BatchError.unsupported }
            for case let item as URL in list { try visit(item, list) }
            if failure { throw BatchError.incomplete }
            accepted.sort { ($0["name"] as? String ?? "") < ($1["name"] as? String ?? "") }
        } else {
            for url in urls { try visit(url,nil) }
        }
        return accepted
    }
}
struct Photo {
    static func summary(_ url: URL) throws -> [String:Any] {
        guard url.isFileURL, ["jpg","jpeg","png","heic"].contains(url.pathExtension.lowercased()) else { throw BatchError.unsupported }
        let (lines, original) = try RosterOCR.recognizeForPreview(url)
        guard !lines.isEmpty, lines.count <= 2000 else { throw BatchError.incomplete }
        let scale = min(1,1600.0/CGFloat(max(original.width,original.height)))
        let w = max(1,Int((CGFloat(original.width)*scale).rounded()))
        let h = max(1,Int((CGFloat(original.height)*scale).rounded()))
        guard let ctx = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,
                space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)
              else { throw BatchError.unsupported }
        ctx.interpolationQuality = .high
        let bounds = CGRect(x:0,y:0,width:w,height:h)
        ctx.setFillColor(CGColor(gray:1,alpha:1));ctx.fill(bounds);ctx.draw(original,in:bounds)
        guard let image = ctx.makeImage() else {throw BatchError.unsupported}
        let preview = NSMutableData()
        guard let sink = CGImageDestinationCreateWithData(preview, UTType.jpeg.identifier as CFString, 1, nil) else { throw BatchError.unsupported }
        CGImageDestinationAddImage(sink, image, [kCGImageDestinationLossyCompressionQuality:0.88] as CFDictionary)
        guard CGImageDestinationFinalize(sink), preview.length <= 6 * 1024 * 1024 else { throw BatchError.excessive }
        let encoded = try JSONEncoder().encode(lines)
        guard encoded.count < 1_000_000 else { throw BatchError.excessive }
        return ["status":"ok","picture":"data:image/jpeg;base64,"+(preview as Data).base64EncodedString(),
                "lines":try JSONSerialization.jsonObject(with:encoded)]
    }
}
@MainActor final class Host: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private var window: NSWindow!
    private var page: WKWebView!
    private var busy = false
    private var opened = false
    private var incoming: URL { Bundle.main.url(forResource:"desk", withExtension:"html")! }
    private func menus() {
        let bar = NSMenu()
        let app = bar.addItem(withTitle:"收齐",action:nil,keyEquivalent:"")
        let main = NSMenu(title:"收齐")
        main.addItem(withTitle:"隐藏收齐",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        main.addItem(withTitle:"退出收齐",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        app.submenu = main
        let edit = NSMenu(title:"编辑")
        for (title,key,action) in [("撤销","z","undo:"), ("重做","Z","redo:"), ("剪切","x","cut:"), ("复制","c","copy:"), ("粘贴","v","paste:"), ("全选","a","selectAll:")] {
            edit.addItem(withTitle:title,action:Selector(action),keyEquivalent:key)
        }
        bar.addItem(withTitle:"编辑",action:nil,keyEquivalent:"").submenu = edit
        let view = NSMenu(title:"显示")
        for (title,key) in [("放大","+"),("缩小","-"),("实际大小","0")] {
            let item = view.addItem(withTitle:title, action:#selector(zoom(_:)),keyEquivalent:key)
            item.target = self
        }
        bar.addItem(withTitle:"显示",action:nil,keyEquivalent:"").submenu = view
        let win = NSMenu(title:"窗口")
        win.addItem(withTitle:"最小化",action:#selector(NSWindow.miniaturize(_:)),keyEquivalent:"m")
        win.addItem(withTitle:"关闭",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        bar.addItem(withTitle:"窗口",action:nil,keyEquivalent:"").submenu = win
        NSApp.mainMenu = bar
    }
    @objc private func zoom(_ sender: NSMenuItem) {
        if sender.keyEquivalent == "0" { page.pageZoom = 1 }
        else { page.pageZoom = min(2,max(0.8,page.pageZoom + (sender.keyEquivalent == "-" ? -0.1 : 0.1))) }
    }
    func applicationDidFinishLaunching(_ n: Notification) {
        menus()
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.userContentController.add(self,name:"qsPhoto")
        cfg.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"qsHost")
        let frame = NSRect(x:0,y:0,width:1190,height:820)
        page = WKWebView(frame:frame,configuration:cfg)
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsLinkPreview = false
        page.underPageBackgroundColor = NSColor(srgbRed:0.075,green:0.075,blue:0.105,alpha:1)
        window = NSWindow(contentRect:frame,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width:486,height:440)
        window.title = "收齐"
        window.appearance = NSAppearance(named:.darkAqua)
        window.contentView = page
        window.center()
        window.setFrame(window.constrainFrameRect(window.frame,to:window.screen),display:false)
        // macOS WebKit checks the sandbox client entitlement before launching.
        // Deny every non-local network protocol before loading our only page.
        let rules = #"[{"trigger":{"url-filter":"^http://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^https://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ws://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ftp://"},"action":{"type":"block"}}]"#
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier:"receipt-no-network-v1",encodedContentRuleList:rules) { [weak self] filter, error in
            guard let self else { return }
            guard let filter, error == nil else {
                #if CHECK
                fputs("本地页面网络限制未能加载\n",stderr);exit(11)
                #else
                let alert=NSAlert()
                alert.messageText="无法启用本地保护"
                alert.informativeText="页面未打开，未读取任何名单。请重开应用或改用收齐单页。"
                alert.runModal()
                NSApp.terminate(nil)
                return
                #endif
            }
            self.page.configuration.userContentController.add(filter)
            self.page.loadFileURL(self.incoming,allowingReadAccessTo:self.incoming)
        }
        #if CHECK
        DispatchQueue.main.asyncAfter(deadline:.now()+45) { fputs("验收超时\n",stderr);exit(9) }
        #else
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        #endif
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void){
        guard web===page, action.targetFrame?.isMainFrame==true, action.request.url==incoming,
              !opened, action.navigationType == .other else { decisionHandler(.cancel);return }
        decisionHandler(.allow)
    }
    func webView(_ w:WKWebView,didFinish navigation:WKNavigation!){
        guard w===page, w.url==incoming, !opened else { return }
        opened = true
        #if CHECK
        runCheck(w)
        #endif
    }
    func webViewWebContentProcessDidTerminate(_ w:WKWebView){
        guard w===page else{return}
        #if CHECK
        exit(8)
        #else
        let alert = NSAlert()
        alert.messageText = "页面已中断"
        alert.informativeText = "收齐不会保存名单或照片。请重新选择材料，已导出的核对表不受影响。"
        alert.addButton(withTitle:"重新开始")
        alert.beginSheetModal(for:window){_ in self.opened=false;w.loadFileURL(self.incoming,allowingReadAccessTo:self.incoming)}
        #endif
    }
    private func own(_ message:WKScriptMessage)->Bool {
        opened && message.webView===page && page.url==incoming && message.frameInfo.isMainFrame && message.frameInfo.request.url==incoming
    }
    private func sendScan(_ body:[String:Any], _ request:Int){
        var result=body
        result["requestId"]=request
        page.callAsyncJavaScript("window.qsScan.receive(result)",arguments:["result":result],in:nil,in:.page){_ in}
    }
    func userContentController(_ c:WKUserContentController, didReceive message:WKScriptMessage) {
        guard own(message),message.name=="qsPhoto",let v=message.body as? [String:Any],v["action"] as? String=="pick",
              let rid=v["requestId"] as? Int, rid>0 && rid<=9007199254740991 else{return}
        if busy {sendScan(["status":"cancel"],rid);return}
        busy=true
        #if CHECK
        receivePhoto(Bundle.main.url(forResource:"名单",withExtension:"png"),rid)
        #else
        let p=NSOpenPanel()
        p.canChooseFiles=true;p.canChooseDirectories=false;p.allowsMultipleSelection=false
        p.allowedContentTypes=[.jpeg,.png,.heic]
        p.message="选择一张印刷名单照片。本机首次识别可能稍久，完成后请对照原图核对。"
        p.beginSheetModal(for:window){answer in self.receivePhoto(answer == .OK ? p.url : nil,rid)}
        #endif
    }
    private func receivePhoto(_ url:URL?,_ rid:Int) {
        guard let url=url else{busy=false;sendScan(["status":"cancel"],rid);return}
        DispatchQueue.global(qos:.userInitiated).async {
            let result: [String:Any]
            do {result=try Photo.summary(url)}
            catch let issue as RosterOCR.Failure {result=["status":"error","message":issue.localizedDescription]}
            catch {result=["status":"error","message":"未能读出这张名单。请选择清晰、正向、单列的 JPG、PNG 或 HEIC，或直接导入表格。"]}
            DispatchQueue.main.async {
                self.busy=false
                self.sendScan(result,rid)
            }
        }
    }
    // WKOpenPanelParameters has no accept list. Look up the initiating control on
    // the pinned page, then constrain both the panel and its return value.
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
        guard opened, webView===page, frame.isMainFrame, frame.request.url==incoming,
              page.url==incoming, !busy, !parameters.allowsDirectories else {completionHandler(nil);return}
        busy=true
        webView.evaluateJavaScript("document.documentElement.dataset.receiptPicker") { value,err in
            guard err==nil,let key=value as? String,["zipPicker","sheetFile","picker"].contains(key),
                  (key=="picker")==parameters.allowsMultipleSelection else {
                self.busy=false;completionHandler(nil);return
            }
            #if CHECK
            self.busy=false
            if key=="zipPicker",let url=Bundle.main.url(forResource:"收到的文件",withExtension:"zip"){
                completionHandler([url])
            } else {completionHandler(nil)}
            #else
            let p=NSOpenPanel()
            p.canChooseFiles=true;p.canChooseDirectories=false;p.resolvesAliases=false
            p.allowsMultipleSelection=key=="picker"
            switch key {
            case "zipPicker":
                p.allowedContentTypes=[.zip]
                p.message="选择一个 ZIP。只读取目录和文件头，预览确认后再加入。"
            case "sheetFile":
                guard let type=UTType(filenameExtension:"xlsx") else {self.busy=false;completionHandler(nil);return}
                p.allowedContentTypes=[type]
                p.message="只读取你选中的名单表格，预览确认后再导入。"
            default:
                p.message="普通文件只核对名称和大小。单选一个 ZIP 可预览包内目录。"
            }
            p.beginSheetModal(for:self.window){answer in
                guard answer == .OK,!p.urls.isEmpty else {self.busy=false;completionHandler(nil);return}
                self.finishSelection(p.urls,key:key,completionHandler:completionHandler)
            }
            #endif
        }
    }
    private func finishSelection(_ urls:[URL],key:String,completionHandler:@escaping ([URL]?)->Void) {
        DispatchQueue.global(qos:.userInitiated).async {
            let items=try? SelectedBatch.rows(urls,isDirectory:false)
            DispatchQueue.main.async {
                self.busy=false
                if items != nil,urls.count==1,let u=urls.first {
                    let ext=u.pathExtension.lowercased()
                    if (key=="sheetFile" && ext=="xlsx") || (key != "sheetFile" && ext=="zip") {
                        completionHandler([u]);return
                    }
                }
                // Do not grant WebKit a handle to ordinary submissions.
                completionHandler(nil)
                guard self.opened,self.page.url==self.incoming else {return}
                if key=="picker",let rows=items {
                    self.page.callAsyncJavaScript("window.qsPickedFiles(files)",arguments:["files":rows],in:nil,in:.page){_ in}
                } else {
                    self.page.evaluateJavaScript("window.qsPickedFiles(null)",completionHandler:nil)
                }
            }
        }
    }
    func userContentController(_ c:WKUserContentController, didReceive message:WKScriptMessage,replyHandler reply:@escaping(Any?,String?)->Void) {
        guard own(message),message.name=="qsHost",!busy,let v=message.body as? [String:Any],let action=v["action"] as? String else {reply(nil,"请求无效");return}
        if action=="folder" {
            #if CHECK
            reply(["files":[["name":"0001_林杉.pdf","size":1280],["name":"0002.pdf","size":0]]],nil)
            #else
            busy=true
            let p=NSOpenPanel()
            p.canChooseDirectories=true;p.canChooseFiles=false;p.allowsMultipleSelection=false
            p.resolvesAliases=false
            p.message="浏览文件夹时只记录文件名和大小，跳过隐藏项。要查看包内目录，请单独选 ZIP。"
            p.beginSheetModal(for:window){answer in
                guard answer == .OK else {self.busy=false;reply(["cancel":true],nil);return}
                let urls=p.urls
                DispatchQueue.global(qos:.userInitiated).async{
                    let items = try? SelectedBatch.rows(urls,isDirectory:true)
                    DispatchQueue.main.async {
                        self.busy=false
                        guard let items=items else {reply(nil,"请检查数量、替身、符号链接及访问范围");return}
                        var result:[String:Any]=["files":items]
                        if items.isEmpty{result["note"]="没有找到可核对的普通文件。"}
                        reply(result,nil)
                    }
                }
            }
            #endif
            return
        }
        guard let text=v["text"] as? String, !text.isEmpty,text.utf8.count<=8*1024*1024 else {reply(nil,"内容为空或过大");return}
        switch action {
        case "copy":
            #if CHECK
            reply(true,nil)
            #else
            NSPasteboard.general.clearContents()
            let ok=NSPasteboard.general.setString(text,forType:.string)
            reply(ok,ok ? nil : "无法复制")
            #endif
        case "save":
            guard let demo=v["demo"] as? Bool else{reply(nil,"无效批次");return}
            #if CHECK
            reply(text.contains("姓名") && !demo,nil)
            #else
            busy=true
            let p=NSSavePanel()
            p.nameFieldStringValue=demo ? "收齐-示例核对表.csv" : "收齐-核对表.csv"
            p.allowedContentTypes=[.commaSeparatedText]
            p.message="核对表保留完整姓名、编号和文件名，仅供内部核对。"
            p.beginSheetModal(for:window){answer in
                defer{self.busy=false}
                guard answer == .OK,let url=p.url else{reply(false,nil);return}
                do{try Data(text.utf8).write(to:url,options:.atomic);reply(true,nil)}
                catch{reply(nil,"保存失败")}
            }
            #endif
        default:reply(nil,"不支持的操作")
        }
    }
}

@main enum Entry {
@MainActor static func main() {
let app=NSApplication.shared
let delegate=Host()
app.delegate=delegate
#if CHECK
app.setActivationPolicy(.accessory)
#else
app.setActivationPolicy(.regular)
#endif
withExtendedLifetime(delegate) { app.run() }
}
}
