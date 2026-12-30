// One modal transaction. No file handles or preview objects enter undo history.
window.setupReceiptZip=options=>{
  'use strict';
  const {snapshot,commit,clearNotice}=options;
  const $=name=>document.getElementById('zip'+name);
  const E=window.Receipt,Z=window.ReceiptZip;
  const dialog=$('Dialog'),picker=$('Picker'),confirm=$('Confirm'),cancel=$('Cancel'),rows=$('Rows');
  const pageSize=60;
  let current=null,preview=null,focusBack=null,offset=0;
  const label=(id,text)=>{$(id).textContent=text;$(id).hidden=!text};
  const piece=(tag,cls,text)=>{
    const node=document.createElement(tag);
    node.className=cls;node.textContent=text;return node;
  };
  const clean=name=>String(name).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,'▧');
  function reset(){
    current?.abort();current=preview=null;offset=0;picker.value='';
    confirm.disabled=true;confirm.hidden=false;confirm.textContent='确认加入';
    cancel.textContent='取消';
    for(const id of ['Name','Status','Facts','Error','Range','Encoding','Action'])label(id,'');
    rows.replaceChildren();rows.hidden=true;
    $('Check').hidden=$('Pages').hidden=true;$('Reviewed').checked=false;
  }
  function close(restore=true){
    const back=focusBack;focusBack=null;reset();
    if(dialog.open)dialog.close();
    if(restore)back?.focus();
  }
  function error(message){
    const name=$('Name').textContent;
    reset();label('Name',name);
    label('Error',message);label('Action','本次未加入，原批次和撤销记录不变。');
    confirm.hidden=true;cancel.textContent='返回';cancel.focus();
  }
  function page(start){
    offset=start;
    const {items,report,base}=preview;
    const frag=document.createDocumentFragment(),stop=Math.min(start+pageSize,items.length);
    for(let i=start;i<stop;i++){
      const f=report.records[base+i],source=items[i],person=report.rows.get(f.owner);
      const line=document.createElement('li'),left=document.createElement('div');
      const group=source.path.slice(0,-source.name.length);
      left.append(piece('div','zipFile',source.name));
      if(group)left.append(piece('div','zipDir',group));
      const bytes=piece('span','zipBytes',f.size.toLocaleString('zh-CN')+' 字节');
      const status=!report.people.length?'待加名单':person?
        person.name+(person.id?' · '+person.id:'')+(person.state==='check'?' · 待核对':''):f.reason;
      const notes=[status,...f.fail];
      if(source.duplicate)notes.push('同名文件');
      if(/\.zip$/i.test(f.name))notes.push('只算这份，不向内读');
      const review=!person||f.fail.length||person.state==='check'||source.duplicate;
      line.append(left,bytes,piece('div',review?'zipReview':'zipMatch',notes.join(' · ')));
      frag.append(line);
    }
    rows.replaceChildren(frag);rows.hidden=false;rows.scrollTop=0;
    $('Pages').hidden=items.length<=pageSize;
    label('Range',(start+1)+'–'+stop+' / '+items.length);
    $('Prev').disabled=start===0;$('Next').disabled=stop===items.length;
  }
  function prepare(file,zip,at){
    const {batch,demo,revision}=snapshot();
    if(at!==revision)return error('名单或文件已变化，请重新选包核对。');
    const base=batch.files.length;
    const names=new Map(),key=name=>name.normalize('NFKC').toUpperCase();
    const items=zip.files.filter(f=>!E.isTemporary(f.name));
    if(!items.length)return error('包内只有临时文件和系统项，请重新选择。');
    for(const f of [...batch.files,...items]){
      const k=key(f.name);names.set(k,(names.get(k)||0)+1);
    }
    const additions=items.map(f=>{
      f.duplicate=names.get(key(f.name))>1;
      // Keep a relative source label for local disambiguation, outside the engine and CSV.
      return {...E.fileRecord(f.name,f.size),archive:clean(file.name),path:f.path};
    });
    const next={...batch,files:[...batch.files,...additions]};
    let report;
    try{report=E.analyze(next,{compact:true})}
    catch(e){return error(e.message)}
    const fresh=report.records.slice(base),unknown=fresh.filter(f=>f.owner===null).length;
    const n=items.length,c=report.counts;
    if(report.people.length&&unknown===n){
      label('Status','请核对名单和这包文件的归属，暂不统计缺交。');
    }else if(report.people.length){
      label('Status','按 '+report.people.length+' 人名单预估');
      for(const [what,num] of [['已对上',c.ok],['待核对',c.check],['需补交',c.repair],['缺交',c.missing]]){
        $('Status').append(piece('span','zipMetric',' '+what+' '+num+' 人'));
      }
    }else label('Status','找到 '+n+' 份文件，加入名单后才能判断归属。');
    const facts=[n+' 份文件'];
    const count=(num,what)=>{if(num)facts.push(num+what)};
    count(items.filter(f=>f.duplicate).length,' 份同名，分别保留');
    count(items.filter(f=>f.size===0).length,' 份空文件');
    count(report.people.length&&unknown,' 份待认领');
    count(zip.directories,' 个目录');
    count(zip.hidden+zip.files.length-n,' 份隐藏、系统或临时文件已跳过');
    count(report.issues.length,' 行名单需修正');
    preview={items,report,next,base,at};
    label('Facts',facts.join(' · '));page(0);
    if(report.people.length&&!fresh.some(f=>f.owner!==null||f.candidates.length)){
      label('Status','这包文件都找不到对应人。');
      label('Error','请先核对名单和包内文件名，或改选对应的 ZIP。');
      label('Action','本次未加入，原批次和撤销记录不变。');
      preview.next=null;confirm.hidden=true;cancel.textContent='返回';return;
    }
    if(zip.unmarked){
      $('Check').hidden=false;
      label('Encoding','有路径未标明编码，已按 UTF-8 显示。我已核实文件名没有乱码。');
    }
    label('Action',demo?'确认后离开示例，再添加自己的名单。':base?
      '保留已有 '+base+' 份，合计 '+(base+n)+' 份。可撤销。':'确认后才加入本批，可撤销。');
    confirm.textContent='加入 '+n+' 份';confirm.disabled=!!zip.unmarked;
  }
  async function open(files,trigger=$('')){
    if(dialog.open||document.querySelector('dialog[open]'))return;
    clearNotice();reset();focusBack=trigger;
    const {batch,revision}=snapshot();
    label('Status','正在核对 ZIP 目录…');label('Action','读取期间可取消，原批次不变。');
    dialog.showModal();cancel.focus();
    if(files.length!==1)return error('请一次只选一个 ZIP，普通文件可另行添加。');
    const file=files[0];
    label('Name',clean(file.name));
    if(typeof file.slice!=='function')return error('请用「选 ZIP」单独选择压缩包，或把它拖进收齐。');
    const job=current=new AbortController();
    const active=()=>current===job&&dialog.open;
    try{
      const result=await Z.read(file,{capacity:E.limits.files-batch.files.length,signal:job.signal,
        progress:(n,total)=>{if(active()&&total>100)label('Status','正在核对目录 '+n+' / '+total+' 项…')}});
      if(active())prepare(file,result,revision);
    }catch(e){
      if(active())error(e instanceof Z.ZipError?e.message:'无法完成核对。请检查文件名和压缩包格式。');
    }
  }
  $('').addEventListener('click',()=>picker.click());
  picker.addEventListener('change',()=>{
    const files=Array.from(picker.files);picker.value='';
    if(files.length)open(files);
  });
  cancel.addEventListener('click',()=>close());
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('close',()=>{if(!dialog.open&&focusBack)close()});
  $('Prev').addEventListener('click',()=>{if(preview&&offset>0){page(offset-pageSize);rows.focus()}});
  $('Next').addEventListener('click',()=>{if(preview&&offset+pageSize<preview.items.length){page(offset+pageSize);rows.focus()}});
  $('Reviewed').addEventListener('change',()=>{confirm.disabled=!preview?.next||!$('Reviewed').checked});
  confirm.addEventListener('click',()=>{
    if(!dialog.open||!preview?.next||confirm.disabled||(!$('Check').hidden&&!$('Reviewed').checked))return;
    if(snapshot().revision!==preview.at)return error('名单或文件已变化，请重新选包核对。');
    const {next}=preview;
    close();clearNotice();commit(next);
  });
  window.addEventListener('receiptclear',()=>close(false));
  return open;
};
