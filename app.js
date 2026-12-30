(() => {
  'use strict';
  const E=window.Receipt,$=id=>document.getElementById(id);
  const on=(id,event,fn)=>$(id).addEventListener(event,fn);
  const click=(id,fn)=>on(id,'click',fn);
  const text=(id,s)=>{$(id).textContent=String(s)};
  const show=(id,yes)=>{$(id).hidden=!yes};
  const visible=s=>String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'▧');
  const words=s=>String(s).trim().normalize('NFKC').toLowerCase();
  function el(tag,cls='',v){
    const piece=document.createElement(tag);
    if(cls)piece.className=cls;
    if(v!==undefined)piece.textContent=visible(v);
    return piece;
  }
  function button(label,fn,cls='text'){
    const b=el('button',cls,label);
    b.type='button';b.addEventListener('click',fn);
    return b;
  }
  const size=n=>n===null?'大小未知':n===0?'0 字节':n<1024?n+' 字节':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
  const empty=()=>({roster:'',files:[],overrides:{},allow:'',demo:false});
  let data=empty(),result=null,history=[],editing='',view='all',limit=60,toast=0,revision=0;
  const omitted=new Set(),pendingLinks=new Set();
  const hasData=()=>!!(data.roster||data.files.length||data.allow||history.length);
  const personName=p=>p.name+(p.id?' · '+p.id:'')+(p.sameName||p.flags.length?' · 第 '+p.line+' 行':'');
  const pop=id=>{if(!$(id).open)$(id).showModal()};
  const dismiss=id=>{if($(id).open)$(id).close()};
  function clearNotice(){
    clearTimeout(toast);toast=0;show('notice',false);text('notice','');
  }
  window.receiptNotice=message=>{
    clearTimeout(toast);text('notice',message);show('notice',true);
    toast=setTimeout(clearNotice,4600);
  };
  const notice=window.receiptNotice;
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>dismiss(b.dataset.close));
  function resetPreferences(){
    omitted.clear();
    $('incMissing').checked=$('incRepair').checked=$('mask').checked=true;
    $('incCheck').checked=false;$('peopleSelection').open=false;
  }
  function unwind(){
    for(const id of ['pasteDialog','messageDialog','assignDialog','clearDialog'])dismiss(id);
    for(const id of ['picker','folderPicker','pasteText','ownerQuery','preview','query','roster','allow'])$(id).value='';
    for(const id of ['recipients','fileChoice','ownerChoice','badList','list','filters'])$(id).replaceChildren();
    for(const id of ['fileHelp','keepNote','copyNote','error','badTitle','alertInfo'])text(id,'');
    for(const url of pendingLinks)URL.revokeObjectURL(url);
    pendingLinks.clear();clearNotice();
    window.dispatchEvent(new Event('receiptclear'));
    data=empty();result=null;history=[];editing='';view='all';limit=60;resetPreferences();render();
  }
  function commit(next,field=''){
    if(!field||editing!==field){
      history.push(data);
      if(history.length>24)history.shift();
    }
    if(next.roster!==data.roster){
      resetPreferences();
      if(Object.keys(data.overrides).length)notice('名单已改，手动归属和忽略已重置。可撤销。');
    }
    data=next;editing=field;
    if(!field||field==='roster'){view='all';limit=60;$('query').value=''}
    render();
  }
  function enterRealBatch(){
    if(!data.demo)return;
    data=empty();history=[];editing='';resetPreferences();
  }
  window.receiveRoster=input=>{
    if(typeof input!=='string')return {ok:false,error:'名单需要是文字。'};
    try{
      const parsed=E.parseRoster(input);
      if(!parsed.people.length)return {ok:false,error:'没有找到可用姓名，请核对所选列。'};
      enterRealBatch();
      commit({...data,roster:input,overrides:data.roster===input?data.overrides:{}});
      return {ok:true,people:parsed.people.length,issues:parsed.issues.length};
    }catch(e){return {ok:false,error:e.message}}
  };
  function edit(id){
    const value=$(id).value;
    if(value===data[id])return;
    if(id==='roster'&&data.demo)enterRealBatch();
    const copy={...data,[id]:value};
    if(id==='roster')copy.overrides={};
    commit(copy,id);
  }
  for(const id of ['allow','roster']){
    on(id,'input',e=>{if(!e.isComposing)edit(id)});
    on(id,'compositionend',()=>edit(id));
    on(id,'blur',()=>{if(editing===id)editing=''});
  }
  click('undo',()=>{
    if(!history.length)return;
    const old=history.pop();
    if(data.roster!==old.roster)resetPreferences();
    data=old;editing='';view='all';limit=60;$('query').value='';render();notice('已撤销上一步。');
  });
  click('clear',()=>pop('clearDialog'));
  click('confirmClear',()=>{unwind();$('roster').focus();notice('本次名单和文件记录已清空。')});
  click('leave',()=>{unwind();$('roster').focus()});
  click('editRoster',()=>{if(data.demo)unwind();$('roster').focus();$('roster').select()});
  click('sample',()=>{
    if(hasData())return;
    data={demo:true,allow:'pdf',overrides:{},
      roster:'学号\t姓名\n001\t陈小雨\n002\t林舟\n003\t夏竹\n004\t夏竹\n005\t温晴\n006\t江文\n007\t陆遥\n008\t谢桐',
      files:[
        ['001_陈小雨.pdf',176280],['002林舟.pdf',241089],['002林舟(1).pdf',258219],
        ['夏竹.pdf',164283],['005温晴.docx',53651],['006江文.pdf',0],['008_谢桐.PDF',285730],
        ['最后一版.pdf',238934],['~$007陆遥.docx',166]
      ].map(([name,bytes])=>E.fileRecord(name,bytes))};
    resetPreferences();view='all';render();
  });
  function addFiles(files){
    if(!files.length)return false;
    if(files.length+(data.demo?0:data.files.length)>E.limits.files)throw Error('每批最多 5,000 份，请分批加入。');
    enterRealBatch();commit({...data,files:[...data.files,...files]});
    notice('加入 '+files.length+' 份记录，可撤销。');return true;
  }
  const previewZip=window.setupReceiptZip({
    snapshot:()=>({batch:data.demo?empty():data,demo:data.demo,revision}),commit,clearNotice
  });
  function importFiles(list,folder=false){
    try{
      if(list.length>E.limits.files)throw Error('每批最多 5,000 份，请分批加入。');
      if(!folder&&Array.from(list).some(f=>words(f.name).endsWith('.zip'))){
        previewZip(Array.from(list),$('drop'));return;
      }
      // Ordinary files: snapshot just the name and size, never retain or open the File.
      addFiles(Array.from(list,f=>E.fileRecord(f.name,f.size)));
    }catch(e){notice(e.message)}
  }
  for(const id of ['picker','folderPicker'])on(id,'change',()=>{
    try{importFiles($(id).files,id==='folderPicker')}finally{$(id).value=''}
  });
  show('folder','webkitdirectory' in $('folderPicker'));
  click('folder',()=>$('folderPicker').click());click('drop',()=>$('picker').click());
  const draggedFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  document.addEventListener('dragover',e=>{
    if(!draggedFiles(e))return;
    e.preventDefault();e.dataTransfer.dropEffect='copy';$('drop').classList.add('over');
  });
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').classList.remove('over')});
  document.addEventListener('drop',e=>{
    if(!draggedFiles(e)&&!e.dataTransfer?.files.length)return;
    e.preventDefault();$('drop').classList.remove('over');
    if(document.querySelector('dialog[open]'))return;
    const items=Array.from(e.dataTransfer.items||[]).filter(item=>item.kind==='file');
    if(items.length&&(items.length!==e.dataTransfer.files.length||items.some(item=>item.webkitGetAsEntry?.()?.isDirectory))){
      notice('本次未加入。请单独拖入文件，文件夹请用「选文件夹」。');return;
    }
    if(!e.dataTransfer.files.length){notice('请拖入具体文件，文件夹请用「选文件夹」。');return}
    importFiles(e.dataTransfer.files);
  });
  function pasteStatus(){
    let n=0;
    try{
      const t=$('pasteText').value;
      if(t.length>5250000)throw Error('粘贴内容过长。');
      n=E.namesFromText(t).length;
      if(n+(data.demo?0:data.files.length)>E.limits.files)throw Error('每批最多 5,000 份。');
      text('pasteCount',n?n+' 个文件名':'不读取文件内容');
    }catch(e){n=0;text('pasteCount',e.message)}
    $('acceptNames').disabled=!n;
  }
  click('paste',()=>{pasteStatus();pop('pasteDialog');$('pasteText').focus()});
  on('pasteText','input',pasteStatus);
  on('pasteDialog','close',()=>{$('pasteText').value='';text('pasteCount','')});
  click('acceptNames',()=>{
    try{if(addFiles(E.namesFromText($('pasteText').value)))dismiss('pasteDialog')}
    catch(e){text('pasteCount',e.message)}
  });
  function go(viewName){view=viewName;limit=60;$('query').value='';filters();renderList()}
  click('resolve',()=>{go('unmatched');$('list').scrollIntoView({block:'nearest'})});
  on('query','input',()=>{limit=60;renderList()});
  click('more',()=>{limit+=60;renderList()});
  const severity=['check','repair','missing','ok'];
  function filters(){
    const {people,counts,records,unmatched}=result;
    const options=[['all','全部',people.length],['missing','缺交',counts.missing],['repair','需补交',counts.repair],
      ['check','待核对',counts.check],['ok','已对上',counts.ok],['unmatched','待认领',unmatched.length],['files','文件',records.length]];
    const noOwner=!records.some(f=>f.owner!==null);
    if((!people.length||noOwner)&&view!=='unmatched')view='files';
    if(view==='unmatched'&&!unmatched.length)view='all';
    $('filters').replaceChildren();
    for(const [k,label,n] of options){
      if(k==='unmatched'&&!n||!people.length&&k!=='files'||noOwner&&!['files','unmatched'].includes(k))continue;
      const b=button(label,()=>go(k),'');b.dataset.view=k;b.setAttribute('aria-pressed',String(view===k));
      b.append(el('span','',n));$('filters').append(b);
    }
  }
  function personEntry(p){
    const row=el('div','entry');row.dataset.person=p.key;
    const who=el('div','identity');
    who.append(el('div','name',p.name),el('div','note',p.id||'名单第 '+p.line+' 行'));
    const info=el('div','info');
    const related=p.files.length+p.doubts.length,file=p.doubts[0]||p.files[0];
    if(file)info.append(el('span','filename',file.name+(related>1?' 等 '+related+' 份':'')));
    const why=p.reason+(p.sameName&&!p.flags.length?' · 同名':'');
    info.append(el('div','why',why));
    const edit=button(p.flags.length?'改名单':file?'核对':'关联文件',()=>{
      if(p.flags.length){locate(p.line);return}
      openAssignment(file?.k,p.key);
    });
    edit.disabled=!p.flags.length&&!result.records.some(f=>!f.temporary);
    edit.setAttribute('aria-label',edit.textContent+' · '+personName(p));
    row.append(who,el('span','tag '+p.state,E.labels[p.state]),info,el('div','next',p.next),edit);
    return row;
  }
  function origin(f){
    const source=data.files[f.k];
    return source?.archive?'#'+(f.k+1)+' · '+source.archive+' › '+source.path:'';
  }
  function fileEntry(f){
    const row=el('div','entry file');row.dataset.file=f.k;
    const who=el('div','identity');who.append(el('div','name',f.name),el('div','size',size(f.size)));
    if(origin(f))who.append(el('div','zipSource',origin(f)));
    const owner=result.rows.get(f.owner);
    const state=f.ignored?'':!owner?'check':f.fail.length?'repair':owner.state;
    const status=f.ignored?'已忽略':owner?E.labels[state]:'待认领';
    const info=el('div','info');
    info.append(el('span','filename',owner?personName(owner):f.reason));
    if(owner)info.append(el('div','why',f.reason));
    const next=f.fail.length&&!f.ignored?f.fail.join(' · '):f.ignored?'不计作提交':owner?owner.next:'确认归属';
    const action=button(f.ignored?'恢复':owner?'核对':'选人关联',()=>openAssignment(f.k));
    action.disabled=f.temporary;
    if(f.temporary)action.textContent='临时文件';
    action.setAttribute('aria-label',action.textContent+' · '+(origin(f)||f.name));
    row.append(who,el('span','tag '+state,status),info,el('div','next',next),action);
    return row;
  }
  function renderList(){
    if(!result)return;
    const q=words($('query').value),fileMode=view==='files'||view==='unmatched';
    let items;
    if(fileMode){
      items=(view==='files'?result.records:result.unmatched).filter(f=>{
        const owner=result.rows.get(f.owner);
        return !q||words(f.name+' '+origin(f)+' '+f.reason+' '+(owner?personName(owner):'')).includes(q);
      });
    }else{
      // Normalize each filename and ZIP path once per query, independent of
      // how many same-name people it could belong to.
      const found=new Set(),seen=new Set();
      if(q)for(const f of result.records){
        if(f.ignored||!words(f.name+' '+origin(f)).includes(q))continue;
        if(f.owner!==null)found.add(f.owner);
        else if(!seen.has(f.candidates)){
          seen.add(f.candidates);
          for(const key of f.candidates)found.add(key);
        }
      }
      items=result.people.filter(p=>(view==='all'||p.state===view)&&
        (!q||words(personName(p)).includes(q)||found.has(p.key)))
        .sort((a,b)=>severity.indexOf(a.state)-severity.indexOf(b.state)||a.line-b.line);
    }
    const frag=document.createDocumentFragment();
    for(const item of items.slice(0,limit))frag.append(fileMode?fileEntry(item):personEntry(item));
    if(!items.length)frag.append(el('p','emptyMessage',q?'没有找到，试试别的关键词。':'这一组暂时没有人。'));
    $('list').replaceChildren(frag);show('more',items.length>limit);
    text('more','再看 '+Math.min(60,Math.max(0,items.length-limit))+' 条');
    const unknown=result.records.filter(f=>f.size===null&&!f.ignored).length;
    text('tail','共 '+items.length+' 条'+(result.ignored.length?' · 已忽略 '+result.ignored.length+' 份，可在「文件」查看':'')+
      (unknown?' · '+unknown+' 份大小未知':'')+'。已对上只代表名称与规则相符。');
  }
  function locate(line){
    const t=$('roster');
    if(data.demo){notice('示例名单只读，请开始自己的批次。');return}
    const list=t.value.split('\n');
    const pos=list.slice(0,line-1).reduce((v,s)=>v+s.length+1,0);
    t.focus();t.setSelectionRange(pos,pos+(list[line-1]||'').length);
  }
  function clearResults(){
    for(const id of ['status','detail','alertInfo','sharePolicy','tail'])text(id,'');
    for(const id of ['copy','customize','export'])$(id).disabled=true;
    for(const id of ['list','filters'])$(id).replaceChildren();
    show('unmatched',false);show('more',false);
  }
  function render(){
    revision++;
    const active=hasData();
    if($('roster').value!==data.roster)$('roster').value=data.roster;
    if($('allow').value!==data.allow)$('allow').value=data.allow;
    $('roster').readOnly=data.demo;
    show('editRoster',!!data.roster);show('sample',!active);show('clear',active);show('undo',history.length>0);show('demo',data.demo);
    text('fileCount',data.files.length?data.files.length+' 份':'');
    const fromZip=data.files.filter(f=>f.archive).length;
    text('fileHint',fromZip?'其中 '+fromZip+' 份来自 ZIP，只核对名称和大小':'支持多选，也可单独拖入一个 ZIP 预览');
    text('dropTitle',data.demo?'选择自己的文件':data.files.length?'继续添加文件':'选择文件，或拖到这里');
    try{result=E.analyze(data,{compact:true});show('error',false)}
    catch(e){
      result=null;show('badRows',false);show('results',false);show('empty',false);show('error',true);
      text('peopleCount','');text('error',e.message);clearResults();return;
    }
    const {people,issues,records,unmatched,counts,ignored}=result;
    text('peopleCount',people.length?people.length+' 人':'');
    show('badRows',issues.length>0);$('badList').replaceChildren();
    if(issues.length){
      text('badTitle',issues.length+' 行名单未计入，点开修正');
      for(const issue of issues)$('badList').append(button('第 '+issue.line+' 行 · '+issue.reason,()=>locate(issue.line)));
    }
    const ready=records.length>0;
    show('results',ready);show('empty',!ready);
    if(!ready){
      text('emptyTitle',people.length?'名单已有 '+people.length+' 人':'等名单和文件到齐');
      text('emptyBody',people.length?'再选一批文件，或粘贴文件名。':'缺交、重传、同名和格式问题都会列在这里。');
      clearResults();return;
    }
    const total=people.length;
    const noOwner=total&&!records.some(f=>f.owner!==null);
    $('export').disabled=!!noOwner;
    text('status',!total?'已加入 '+records.length+' 份文件':noOwner?'还没有文件能确认归属':counts.ok+' / '+total+' 人已对上'+(counts.ok===total?'':'，'+(total-counts.ok)+' 人需跟进'));
    text('detail',!total?'粘贴名单后自动核对。':noOwner?'先核对名单与文件，确认归属后再统计缺交和导出。':'缺交 '+counts.missing+' 人 · 需补交 '+counts.repair+' 人 · 待核对 '+counts.check+' 人');
    show('unmatched',unmatched.length>0&&total>0);
    text('alertInfo',unmatched.length+' 份文件待认领，建议先确认归属再催交。');
    const canNotify=canRemind();
    const blocked=total&&!canNotify&&!issues.length;
    if(blocked&&unmatched.length)text('alertInfo',unmatched.length+' 份文件待认领。请先核对归属或忽略无关文件，暂不生成催交单。');
    $('customize').disabled=!canNotify;
    $('copy').disabled=!canNotify||!getMessage();
    text('sharePolicy',issues.length?'先修正名单再催交。核对表含完整姓名、编号和文件名。':
      blocked?'暂不催交。核对表含完整姓名、编号和文件名。':
      '催交单'+($('mask').checked?'遮住部分姓名':'保留完整姓名')+'，不含编号。核对表含完整姓名、编号和文件名。');
    filters();renderList();
  }
  const chosenFile=()=>result.records[Number($('fileChoice').value)];
  function owners(selected=null){
    const f=chosenFile();if(!f)return;
    const q=words($('ownerQuery').value),sel=$('ownerChoice');
    const candidates=new Set(f.candidates);
    const all=result.people.filter(p=>!q||words(personName(p)).includes(q))
      .sort((a,b)=>Number(candidates.has(b.key))-Number(candidates.has(a.key))||a.line-b.line);
    const frag=document.createDocumentFragment();
    for(const p of all)frag.append(new Option(personName(p)+(candidates.has(p.key)?'　可能相关':'')+(p.files.length&&p.key!==f.owner?'　已有 '+p.files.length+' 份':''),String(p.key)));
    // WebKit updates a visible multi-select on every removed option.
    // Reuse the control and its listeners, keeping keyboard focus intact.
    const parent=sel.parentNode,next=sel.nextSibling;
    const detach=parent&&sel.options.length>100&&document.activeElement!==sel;
    if(detach)sel.remove();
    try{sel.replaceChildren();sel.append(frag)}
    finally{if(detach)parent.insertBefore(sel,next)}
    sel.value=String(selected??'');
    if(sel.selectedIndex<0&&all.length===1&&q)sel.selectedIndex=0;
    $('link').disabled=!sel.value||f.temporary;
  }
  function fileDetail(preferred){
    const f=chosenFile();if(!f)return;
    const owner=result.rows.get(f.owner);
    $('ownerQuery').value='';
    text('fileHelp',[origin(f)||f.name,size(f.size),f.reason,...f.fail].join(' · '));
    text('ignore',f.ignored?'撤销忽略':'忽略这份');
    show('auto',f.manual&&!f.ignored);show('choiceBox',result.people.length>0);
    show('link',result.people.length>0);
    const keep=!!owner&&owner.files.length>1&&!f.fail.length;
    show('keepBox',keep);
    text('keepNote',keep?'只保留这份会忽略 '+owner.name+' 的其余 '+(owner.files.length-1)+' 份，不删除原文件。':'');
    owners(preferred??f.owner);
  }
  function openAssignment(k,preferred){
    const select=$('fileChoice');
    const files=result.records.filter(f=>!f.temporary);
    if(!files.length)return;
    const person=result.rows.get(preferred);
    const related=person?new Set([...person.files,...person.doubts]):null;
    const priority=f=>related?.has(f)?0:f.ignored?3:f.owner===null?1:2;
    files.sort((x,y)=>priority(x)-priority(y)||x.k-y.k);
    const frag=document.createDocumentFragment();
    for(const f of files){
      const owner=result.rows.get(f.owner);
      frag.append(new Option(visible(origin(f)||'#'+(f.k+1)+'　'+f.name)+' · '+(owner?owner.name:f.ignored?'已忽略':'未关联'),String(f.k)));
    }
    select.replaceChildren(frag);
    select.value=String(k??files[0].k);
    fileDetail(preferred);pop('assignDialog');
    if(k===undefined)select.focus();else $('ownerQuery').focus();
  }
  function applyAssignment(changes,label){
    const overrides={...data.overrides};
    for(const [key,value] of changes){
      if(value===undefined)delete overrides[key];else overrides[key]=value;
    }
    dismiss('assignDialog');commit({...data,overrides});notice(label+'，可撤销。');
  }
  on('fileChoice','change',()=>fileDetail());
  on('ownerQuery','input',()=>owners());
  on('ownerChoice','change',()=>{$('link').disabled=!$('ownerChoice').value});
  on('assignDialog','close',()=>{
    $('fileChoice').replaceChildren();$('ownerChoice').replaceChildren();$('ownerQuery').value='';text('fileHelp','');text('keepNote','');
  });
  click('ignore',()=>{
    const f=chosenFile();
    applyAssignment([[f.k,f.ignored?undefined:'ignore']],f.ignored?'已恢复自动判断':'已忽略这份文件');
  });
  click('auto',()=>applyAssignment([[chosenFile().k,undefined]],'已恢复自动判断'));
  click('link',()=>{
    const owner=Number($('ownerChoice').value),f=chosenFile();
    if(!f||!result.rows.has(owner))return;
    applyAssignment([[f.k,owner]],'已关联给 '+result.rows.get(owner).name);
  });
  click('keep',()=>{
    const f=chosenFile(),p=result.rows.get(f.owner);
    if(!p||f.fail.length)return;
    applyAssignment(p.files.filter(a=>a.k!==f.k).map(a=>[a.k,'ignore']),'只保留当前版本');
  });
  function groups(){
    return [['missing','incMissing'],['repair','incRepair'],['check','incCheck']].filter(([,id])=>$(id).checked).map(([name])=>name);
  }
  function canRemind(){
    if(!result||!result.people.length||result.issues.length||!result.records.some(f=>f.owner!==null))return false;
    // A ZIP is one batch. An unclaimed entry may belong to someone marked missing.
    return !result.unmatched.length||!data.files.some(f=>f.archive);
  }
  function getMessage(){
    return canRemind()?E.message(result,{groups:groups(),mask:$('mask').checked,omit:[...omitted]}):'';
  }
  function summaryMessage(refresh=false){
    const included=groups(),shortlist=result.people.filter(p=>included.includes(p.state));
    const n=shortlist.filter(p=>!omitted.has(p.key)).length;
    text('selectionTitle','选择具体人员（已选 '+n+' / '+shortlist.length+'）');
    if(refresh){
      const frag=document.createDocumentFragment();
      for(const p of shortlist){
        const label=el('label','person'),box=el('input');
        box.type='checkbox';box.checked=!omitted.has(p.key);
        box.addEventListener('change',()=>{if(box.checked)omitted.delete(p.key);else omitted.add(p.key);summaryMessage()});
        label.append(box,el('span','',personName(p)+' · '+E.labels[p.state]));frag.append(label);
      }
      $('recipients').replaceChildren(frag);
    }
    $('preview').value=getMessage();
    $('copyPreview').disabled=!$('preview').value;
    text('copyNote',n?'仅复制文字，不会发送。':'还没有选中需要提醒的人。');
  }
  function showMessage(){
    if(canRemind()){summaryMessage(true);pop('messageDialog')}
  }
  click('customize',showMessage);
  for(const id of ['incMissing','incRepair','incCheck','mask'])on(id,'change',()=>summaryMessage(true));
  on('messageDialog','close',()=>{
    $('preview').value='';$('recipients').replaceChildren();
    if(result)render();
  });
  async function copy(){
    const s=getMessage(),at=revision;
    if(!s)return;
    try{
      await navigator.clipboard.writeText(s);
      if(at===revision){dismiss('messageDialog');notice('催交单已复制，不含编号和文件名。')}
    }catch{
      if(at!==revision)return;
      showMessage();$('preview').focus();$('preview').select();
      let copied=false;
      try{copied=document.execCommand('copy')}catch{}
      if(copied){dismiss('messageDialog');notice('已复制催交单。')}
      else text('copyNote','文字已选中。请按 ⌘C、Ctrl+C 或长按复制。');
    }
  }
  click('copy',copy);click('copyPreview',copy);
  click('export',()=>{
    if(!result)return;
    const content=E.csv(result),link=el('a'),url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
    pendingLinks.add(url);link.href=url;link.download=data.demo?'收齐-示例核对表.csv':'收齐-核对表.csv';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>{if(pendingLinks.delete(url))URL.revokeObjectURL(url)},4000);
    notice('核对表含完整姓名、编号和文件名，请留作内部核对。');
  });
  window.addEventListener('pagehide',unwind);
  window.addEventListener('pageshow',e=>{if(e.persisted)unwind()});
  resetPreferences();render();
})();
