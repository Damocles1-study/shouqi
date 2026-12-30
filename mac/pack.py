"""Create the separate, Mac-only page from the exact portable page sources."""
from pathlib import Path
import hashlib,base64,runpy,re
HERE=Path(__file__).resolve().parent
BASE=HERE.parent
def replace(s,a,b):
    if s.count(a)!=1:raise ValueError('Integration hook changed: '+a[:40])
    return s.replace(a,b)
def page(*, fixture=False):
    source=(BASE/'收齐.html').read_bytes()
    if source!=runpy.run_path(str(BASE/'build.py'))['build']():raise ValueError('rebuild the portable page')
    s=source.decode()
    # Only an explicit ZIP or roster selection yields a File. Ordinary submissions
    # are still reduced to name and size by the native host before entering the page.
    s=replace(s,"show('folder','webkitdirectory' in $('folderPicker'));", """show('folder',true);
  const host=window.webkit.messageHandlers.qsHost;
  document.addEventListener('click',event=>{
    if(event.target.type==='file')document.documentElement.dataset.receiptPicker=event.target.id;
  },true);
  window.qsPickedFiles=files=>{
    if(Array.isArray(files))importFiles(files);
    else notice('未加入文件。请检查数量、替身、符号链接和访问范围。');
  };
  const chooseFolder=async()=>{
    try{
      const response=await host.postMessage({action:'folder'});
      if(response.cancel)return;
      if(!Array.isArray(response.files))throw Error('选取失败');
      importFiles(response.files,true);
      if(response.note)notice(response.note);
    }catch{notice('这批文件未加入。请选可读取的普通文件，每批最多 5,000 份。')}
  };""")
    s=replace(s,"click('folder',()=>$('folderPicker').click());","click('folder',chooseFolder);")
    s=replace(s,"await navigator.clipboard.writeText(s);","await host.postMessage({action:'copy',text:s});")
    start=s.index("  click('export',()=>{")
    end=s.index("  window.addEventListener('pagehide'",start)
    s=s[:start]+"""  click('export',async()=>{
    if(!result)return;
    try{
      const saved=await host.postMessage({action:'save',text:E.csv(result),demo:data.demo});
      if(saved)notice('已保存。核对表含完整姓名和编号，适合内部核对。');
    }catch{notice('没有保存成功，请确认有写入空间并换一个位置。')}
  });
"""+s[end:]
    s=replace(s,'只在本机核对，刷新后清空','只在本机核对，关窗后清空')
    s=replace(s,'</style>',(HERE/'camera.css').read_text()+'\n</style>')
    camera=(HERE/'camera.js').read_text()
    if fixture:
        # The CHECK host can select only the bundled fixture. The feature is
        # absent from the production build, which requires a trusted click.
        camera=replace(camera,"if(!event.isTrusted)return;","if(!event.isTrusted && event.detail!==4371)return;")
    s=replace(s,'</script>',"\n;\n"+camera+'\n</script>')
    # Only this exact built script is trusted. No inline event attributes or remote origins.
    body=re.findall(r'<script>([\s\S]*?)</script>',s)
    if len(body)!=1 or len(re.findall('<script',s))!=1:raise ValueError('extra script')
    digest=base64.b64encode(hashlib.sha256(body[0].replace('\r\n','\n').encode()).digest()).decode()
    s=replace(s,"script-src 'unsafe-inline'","script-src 'sha256-"+digest+"'")
    if 'connect-src \'none\'' not in s:raise ValueError('offline policy')
    return s.encode()
if __name__=='__main__':print('Mac page',len(page()),'bytes')
