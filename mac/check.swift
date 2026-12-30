#if CHECK
import AppKit
import WebKit
import Foundation
private func fixtureFiles() throws {
    let d=FileManager.default, dir=d.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory:true)
    try d.createDirectory(at:dir,withIntermediateDirectories:false)
    defer {try? d.removeItem(at:dir)}
    let sub=dir.appendingPathComponent("件",isDirectory:true)
    try d.createDirectory(at:sub,withIntermediateDirectories:false)
    let source=sub.appendingPathComponent("001_陈小雨.docx")
    try Data([0,1,2]).write(to:source)
    try Data().write(to:sub.appendingPathComponent("002.pdf"))
    try Data([1]).write(to:dir.appendingPathComponent(".hidden"))
    let rows=try SelectedBatch.rows([dir],isDirectory:true)
    guard rows.count==2, rows.allSatisfy({Set($0.keys)==["name","size"]}),
       rows.compactMap({$0["size"] as? Int}).sorted()==[0,3] else {throw BatchError.incomplete}
    try d.createSymbolicLink(at:dir.appendingPathComponent("跳转"),withDestinationURL:source)
    guard (try? SelectedBatch.rows([dir],isDirectory:true))==nil else {throw BatchError.incomplete}
}
@MainActor func runCheck(_ w: WKWebView) {
    do {try fixtureFiles()} catch {print("FAIL metadata",error);exit(5)}
    guard let fixtures=Bundle.main.resourceURL,
          let folder=try? SelectedBatch.rows([fixtures.appendingPathComponent("收到的文件",isDirectory:true)],isDirectory:true),
          folder.count==4,
          let sample=try? Data(contentsOf:fixtures.appendingPathComponent("收到的文件.zip")),
          let negative=try? Data(contentsOf:fixtures.appendingPathComponent("反例-只有系统文件.zip")),
          let foreign=try? Data(contentsOf:fixtures.appendingPathComponent("反例-同号不同班.zip")) else {
        print("FAIL ZIP fixtures");exit(5)
    }
    let args:[String:Any]=["folder":folder,"good":sample.base64EncodedString(),"bad":negative.base64EncodedString(),
                           "foreign":foreign.base64EncodedString()]
    let source = #"""
        const q=id=>document.getElementById(id), ck=(v,t)=>{if(!v)throw Error(t)}, tap=id=>q(id).click()
        const wait=async(test,t)=>{for(let i=0;i<250;i++){
            if(test())return;await new Promise(f=>setTimeout(f,40))
        } throw Error(t+" "+q("notice").textContent+" "+(q("photoStatus")?.textContent||""))}
        try{
          ck(q('photoPick')&&window.qsScan&&window.receiveRoster,'init')
          const loadZip=(bytes,drop=false)=>{
            const t=new DataTransfer()
            t.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'合成包.zip',{type:'application/zip'}))
            if(drop)q('drop').dispatchEvent(new DragEvent('drop',{dataTransfer:t,bubbles:true,cancelable:true}))
            else{q('zipPicker').files=t.files;q('zipPicker').dispatchEvent(new Event('change'))}
          }
          const ready=()=>q('zipDialog').open&&q('zipRows').children.length===4&&!q('zipConfirm').disabled
          const initial=()=>q('status').textContent.includes('2 / 12')&&q('detail').textContent.includes('缺交 8 人')&&q('detail').textContent.includes('待核对 2 人')
          tap('zip')
          await wait(ready,'WK ZIP picker')
          ck(q('zipStatus').textContent.includes('名单')&&q('results').hidden,'preview only')
          tap('zipCancel')
          ck(!q('zipDialog').open&&!q('zipRows').children.length&&!q('zipName').textContent&&q('undo').hidden,'ZIP cancel')
          tap('photoPick')
          ck(!q('photoPick').disabled,'untrusted')
          const pick=()=>q('photoPick').dispatchEvent(new MouseEvent('click',{detail:4371,bubbles:true}))
          pick()
          await wait(()=>q('photoDialog').open&&q('photoImage').naturalWidth>0,'picture')
          ck(q('photoConfirm').disabled&&q('roster').value==='','manual gate')
          tap('photoCancel')
          ck(!q('photoDialog').open&&!q('photoImage').hasAttribute('src')&&!q('roster').value,'cancel')
          pick()
          await wait(()=>q('photoDialog').open&&q('photoImage').naturalWidth>0&&!q('photoReviewed').disabled,'decode')
          const rs=[...document.querySelectorAll('#photoRows .photoRow')]
          ck(rs.length===12,'line count '+rs.length)
          ck(rs[0].querySelector('.photoCode').value==='0001'&&rs[0].querySelector('.photoName').value==='林杉','leading zeros')
          tap('photoReviewed');ck(!q('photoConfirm').disabled,'confirm')
          let input=rs[0].querySelector('.photoName')
          input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))
          ck(q('photoConfirm').disabled&&!q('photoReviewed').checked,'old review')
          input.value='林杉';input.dispatchEvent(new Event('input',{bubbles:true}))
          tap('photoReviewed');tap('photoConfirm')
          ck(!q('photoDialog').open&&q('roster').value.includes('0001')&&q('roster').value.includes('林杉'),'roster')
          tap('folder'); await wait(()=>!q('results').hidden&&q('fileCount').textContent.includes('2'),'folder bridge')
          ck(q('list').textContent.includes('林杉'),'owner')
          tap('export');await wait(()=>q('notice').textContent.includes('已保存'),'save bridge')
          tap('copy');await wait(()=>q('notice').textContent.includes('已复制'),'copy bridge')
          tap('undo');ck(q('results').hidden,'undo ordinary files')
          window.qsPickedFiles(folder)
          ck(initial(),'native folder 2/2/8')
          tap('undo');ck(q('results').hidden,'undo folder')
          loadZip(good)
          await wait(ready,'ZIP preview')
          ck(q('notice').hidden&&!q('notice').textContent,'stale undo before preview')
          ck(q('zipStatus').textContent.includes('已对上 2')&&q('zipStatus').textContent.includes('待核对 2')&&q('zipStatus').textContent.includes('缺交 8'),'ZIP forecast')
          tap('zipConfirm')
          ck(q('notice').hidden&&!q('notice').textContent,'stale undo after ZIP')
          ck(initial()&&q('copy').disabled&&q('customize').disabled,'ZIP 2/2/8')
          tap('resolve');q('list').querySelector('button').click()
          ck(q('fileHelp').textContent.includes('收到的文件/叶青.txt'),'relative source')
          q('ownerQuery').value='0009';q('ownerQuery').dispatchEvent(new Event('input'));tap('link')
          ck(q('status').textContent.includes('4 / 12')&&!q('copy').disabled,'verified 0009')
          loadZip(bad)
          await wait(()=>q('zipDialog').open&&q('zipError').textContent.includes('没有可核对'),'ZIP reject hidden')
          ck(q('zipConfirm').disabled&&!q('zipRows').children.length,'no partial result')
          tap('zipCancel')
          ck(q('status').textContent.includes('4 / 12'),'bad ZIP changed batch')
          tap('undo');ck(initial(),'undo assignment')
          tap('undo');ck(q('results').hidden&&!q('fileCount').textContent,'undo ZIP')
          loadZip(foreign)
          await wait(()=>q('zipDialog').open&&q('zipRows').children.length===2&&!q('zipConfirm').disabled,'foreign class')
          ck(q('zipStatus').textContent.includes('暂不统计缺交')&&q('zipRows').textContent.includes('请核对编号旁的人名'),'foreign names')
          tap('zipConfirm')
          ck(q('status').textContent.includes('还没有文件能确认归属')&&q('copy').disabled&&q('customize').disabled&&q('export').disabled,'no foreign reminders')
          tap('undo');ck(q('results').hidden&&!q('fileCount').textContent,'undo wrong class')
          loadZip(good,true)
          await wait(ready,'drop ZIP')
          tap('zipConfirm');ck(initial(),'drop ZIP 2/2/8')
          let reject=false
          try{await window.webkit.messageHandlers.qsHost.postMessage({action:'external',text:'fixture'})}catch{reject=true}
          ck(reject,'unsupported request')
          tap('clear');tap('confirmClear')
          ck(!q('roster').value&&!q('photoImage').hasAttribute('src')&&!q('photoRows').children.length,'clear')
          return 'PASS metadata, symlink refusal, trusted event guard, Vision 12 lines, cancel, review, correction, folder, simulated CSV/copy, WK ZIP picker and drop, folder = ZIP 2/2/8, 0009 -> 4, hidden-only refusal, undo both, no stale ZIP notices, no cross-class reminders, invalid action, clear'
        } catch(e){return 'FAIL '+String(e)}
    """#
    w.callAsyncJavaScript(source,arguments:args,in:nil,in:.page){ r in
        switch r {
        case .success(let value):
            let text=value as? String ?? "missing result";print(text);exit(text.hasPrefix("PASS " ) ? 0:6)
        case .failure(let error): print("FAIL",error);exit(7)
        }
    }
}
#endif
