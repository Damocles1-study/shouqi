// Mac-only enhancement. Receives a local, upright JPEG and line observations.
// This controller never opens a path, reads a file or invokes a network API.
;(() => {
  'use strict';
  const entry=document.getElementById('sheetEntry');
  if(!entry||document.getElementById('photoPick'))return;
  const api=window.Receipt;
  const limit=api.limits.people;
  const txt=(el,value)=>{if(el.textContent!==String(value))el.textContent=String(value)};
  const el=(tag,cls='',label)=>{
    const p=document.createElement(tag);
    if(cls)p.className=cls;
    if(label!==undefined)txt(p,label);
    return p;
  };
  function make(tag,id,label='',cls=''){
    const n=el(tag,cls,label);n.id='photo'+id;return n;
  }
  function button(id,label,cls='text'){
    const b=make('button',id,label,cls);b.type='button';return b;
  }
  function check(id){
    const c=make('input',id);c.type='checkbox';return c;
  }
  function attrs(n,obj){for(const [k,v] of Object.entries(obj))n.setAttribute(k,String(v))}
  const pick=button('Pick','照片识别');
  attrs(pick,{'aria-haspopup':'dialog','aria-controls':'photoDialog'});
  entry.append(pick);
  const modal=make('dialog','Dialog');
  attrs(modal,{'aria-labelledby':'photoTitle','aria-describedby':'photoHint'});
  const head=el('div','photoHead'),title=make('h2','Title','对照照片核对名单');
  const local=el('span','photoLocal','本机识别 · 未写入名单');
  const dismiss=button('Dismiss','×','close');
  attrs(dismiss,{'aria-label':'取消照片识别'});
  head.append(title,local,dismiss);
  const hint=make('p','Hint','点任意行，对照左侧原图。多列请拆成一人一行，注意漏行和编号前面的零。');
  const area=el('div','photoSplit'),left=el('div','photoSide'),right=el('div','photoSide');
  const tools=el('div','photoBar');
  const position=make('span','Position','原图');
  const zoom=make('input','Zoom');zoom.type='range';zoom.min='100';zoom.max='300';zoom.step='10';zoom.value='100';
  attrs(zoom,{'aria-label':'照片缩放百分比'});
  const toggle=button('Toggle','放大');
  const percent=make('output','Percent','100%');attrs(percent,{for:'photoZoom'});
  tools.append(position,zoom,percent,toggle);
  const viewport=make('div','Viewport');
  attrs(viewport,{tabindex:'0',role:'region','aria-label':'照片。点击行放大，方向上下切换，按加减号缩放。'});
  const paper=make('div','Paper'),highlight=make('div','Highlight');
  attrs(highlight,{'aria-hidden':'true'});highlight.hidden=true;
  const image=make('img','Image');
  image.alt='所选的名单照片';image.draggable=false;
  paper.append(image,highlight);viewport.append(paper);
  const original=make('p','Original');
  const guide=el('p','photoGuide','点击照片放大或还原　·　上下键切换行');
  left.append(tools,viewport,original,guide);
  const options=el('div','photoBar'),skip=button('SkipHeader','排除首行');
  const add=button('Add','补一行');
  add.title='在当前行后插入，按住 Shift 可以插到前面';
  const status=make('span','Status');
  attrs(status,{role:'status','aria-live':'polite'});
  options.append(status,skip,add);
  const columns=el('div','photoLabels');
  for(const label of ['采用','编号（可空）','姓名'])columns.append(el('span','',label));
  const list=make('div','Rows');attrs(list,{role:'list','aria-label':'照片识别草稿'});
  const reviewHint=make('p','Warnings');
  right.append(options,columns,list,reviewHint);
  area.append(left,right);
  const bar=el('div','photoFoot'),approved=check('Reviewed');
  const approvedLabel=el('label','photoReviewedLabel');
  approvedLabel.append(approved,el('span','','我已对照原图，核实姓名和人数'));
  const cancel=button('Cancel','取消',''),confirm=button('Confirm','确认导入','primary');
  confirm.disabled=true;bar.append(approvedLabel,cancel,confirm);
  const warning=make('p','Error');warning.hidden=true;attrs(warning,{role:'alert'});
  modal.append(head,hint,area,warning,bar);document.body.append(modal);

  let sequence=0,waiting=0,active=-1,rows=[],ready='',loaded=false,shown=false;
  const notice=s=>window.receiptNotice?.(s);
  const numeric=x=>Number.isFinite(x);
  const cap=(n,l,h)=>Math.max(l,Math.min(h,n));
  const clean=x=>String(x??'').normalize('NFKC').trim();
  const oneLine=x=>String(x??'').replace(/[\t\r\n]+/g,' ').trim();
  const controls=/[\p{Cf}\u0000-\u001f\u007f-\u009f]/u;
  const header=text=>{
    const t=clean(text).toLowerCase().replace(/[\s |,，、:：/()（）._-]/gu,'');
    return /^(?:(?:姓名|名字|学生姓名|成员姓名|学号|工号|序号|班级|编号|年级|性别|name|id|studentid|studentname))+$/u.test(t);
  };
  const codeLike=t=>/^(?=.*\d)[a-zA-Z0-9-]+$/.test(clean(t));
  const possibleNames=s=>/^[\p{Script=Han}·]{1,8}(?:[\s,，、|/]+[\p{Script=Han}·]{1,8})+$/u.test(s);
  function suggest(text){
    const all=oneLine(text);
    if(!all)return {id:'',name:'',problem:'识别为空，请补姓名或取消采用'};
    if(header(all))return {id:'',name:all,problem:'疑似表头，请排除或修改'};
    const parts=clean(text).split(/[\s|,，、;；]+/u).filter(Boolean);
    const many=parts.filter(codeLike).length>1||/[\r\n]/.test(text)||parts.length>2&&
      (parts.filter(t=>/\p{Script=Han}/u.test(t)).length>=2||/\t.*\t/.test(text));
    if(many)return {id:'',name:all,problem:'疑似多列，请拆分或改成一人一行'};
    const parsed=api.parseRoster(text);
    if(parsed.people.length===1&&!parsed.issues.length){
      const p=parsed.people[0];
      return {id:p.id,name:p.name,problem:possibleNames(p.name)?'可能有多个人名，请拆开':''};
    }
    if(codeLike(all))return {id:all,name:'',problem:'只有编号，请补姓名'};
    return {id:'',name:all,problem:'未能分清姓名和编号，请修改'};
  }
  function observe(line){
    const raw=String(line?.text??'');
    const top=line?.top,bottom=line?.bottom;
    const located=numeric(top)&&numeric(bottom)&&top>=0&&bottom<=1&&top<bottom;
    const tips=[];
    const tip=oneLine(line?.warning??'');
    if(tip)tips.push(...tip.split(' · ').filter(x=>x!=='同名，核对编号'));
    if(numeric(line?.confidence)&&line.confidence<.75&&!tip.includes('识别把握较低'))tips.push('识别把握较低');
    if(!located)tips.push('请在原图中找到这一行');
    return {raw,top:located?top:null,bottom:located?bottom:null,tips,base:suggest(raw),manual:false};
  }
  function field(cls,initial){
    const input=el('input',cls);input.type='text';input.value=initial;
    input.spellcheck=false;input.autocomplete='off';
    attrs(input,{autocorrect:'off',autocapitalize:'off'});
    return input;
  }
  function createRow(info){
    const row=el('div','photoRow'),number=el('label','photoNumber'),index=el('span');
    attrs(row,{role:'listitem'});
    const use=el('input','photoUse');use.type='checkbox';use.checked=true;
    number.append(use,index);
    const code=field('photoCode',info.base.id),name=field('photoName',info.base.name);
    const msg=el('span','photoMessage');
    row.append(number,code,name,msg);
    const record={...info,row,index,use,code,name,msg};
    function select(){activate(rows.indexOf(record),false,true)}
    row.addEventListener('click',select);
    row.addEventListener('focusin',select);
    for(const input of [code,name]){
      input.addEventListener('input',e=>{approved.checked=false;if(!e.isComposing)validate()});
      input.addEventListener('compositionend',validate);
      input.addEventListener('keydown',e=>{
        if(e.isComposing||e.keyCode===229||e.altKey||e.metaKey||e.ctrlKey)return;
        if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
        e.preventDefault();
        const d=e.key==='ArrowUp'||e.key==='Enter'&&e.shiftKey?-1:1;
        const cursor=rows.indexOf(record);
        for(let i=cursor+d;i>=0&&i<rows.length;i+=d)if(rows[i].use.checked){
          activate(i,true,true);const next=input===code?rows[i].code:rows[i].name;
          next.focus({preventScroll:true});next.select();break;
        }
      });
    }
    use.addEventListener('change',()=>{select();validate()});
    return record;
  }
  function numberRows(){
    rows.forEach((r,i)=>{
      txt(r.index,i+1);
      const name='第 '+(i+1)+' 行';
      attrs(r.row,{'data-index':i});
      attrs(r.use,{'aria-label':'采用'+name});
      attrs(r.code,{'aria-label':name+'编号'});
      attrs(r.name,{'aria-label':name+'姓名'});
    });
  }
  function validate(){
    ready='';approved.checked=false;confirm.disabled=true;warning.hidden=true;txt(warning,'');
    const chosen=[],tsv=['学号\t姓名'];
    for(const r of rows){
      const id=clean(r.code.value),name=clean(r.name.value);
      r.code.disabled=r.name.disabled=!r.use.checked;r.problems=[];r.notes=[];
      if(!r.use.checked)continue;
      const edited=id!==r.base.id||name!==r.base.name;
      if(!edited&&r.base.problem)r.problems.push(r.base.problem);
      else if(!name)r.problems.push('请填写姓名或取消采用');
      else if(header(name))r.problems.push('疑似表头，请排除或修改');
      else if(controls.test(id+name)||/[<>]/.test(name))r.problems.push('请检查特殊符号');
      else if(/\p{Number}/u.test(name))r.problems.push('姓名中含数字，请核对两列');
      else if(possibleNames(name)||/[,，、|;；]/.test(name))r.problems.push('请拆成一人一行');
      if(!edited){
        r.notes.push(...r.tips);
        if(/[OoIl]/.test(id)&&/\d/.test(id))r.notes.push('核对字母和数字');
      }
      chosen.push(r);
      tsv.push(id.replace(/[\r\n\t]/g,' ')+'\t'+name.replace(/[\r\n\t]/g,' '));
    }
    let fatal='';
    if(chosen.length){
      try{
        const parsed=api.parseRoster(tsv.join('\n'));
        for(const issue of parsed.issues){
          const r=chosen[issue.line-2];
          if(r&&!r.problems.length)r.problems.push(issue.reason);
        }
        for(const p of parsed.people){
          const r=chosen[p.line-2];if(!r)continue;
          if(p.sameName)r.notes.push('同名，请核对编号');
          if(p.flags.length)r.notes.push(...p.flags);
        }
        if(parsed.people.length!==chosen.length&&!chosen.some(r=>r.problems.length))
          fatal='有行未能按一人一行处理，请检查空行和表头。';
      }catch(e){fatal=e.message||'名单过长，请分批导入。'}
    }
    let bad=0,caution=0;
    for(const r of rows){
      const accepted=r.use.checked,problem=!!r.problems.length,note=!!r.notes.length;
      if(problem)bad++;else if(note)caution++;
      const state=!accepted?'skip':problem?'bad':note?'warn':'ok';
      attrs(r.row,{'data-state':state});
      attrs(r.name,{'aria-invalid':problem});attrs(r.code,{'aria-invalid':problem});
      const details=!accepted?'已排除，勾选可恢复':r.problems.concat(r.notes).join(' · ');
      txt(r.msg,details);r.msg.hidden=!details;
    }
    txt(status,'采用 '+chosen.length+' / '+rows.length+' 行');
    txt(skip,rows[0]?.use.checked?'排除首行':'恢复首行');skip.disabled=!rows.length;
    add.disabled=rows.length>=limit;
    const replace=document.getElementById('roster').value.trim().length>0;
    txt(confirm,(replace?'确认替换':'确认导入')+' '+chosen.length+' 人');
    if(fatal||bad||!chosen.length){
      txt(reviewHint,fatal||(bad?bad+' 行需要修改或排除。':'请至少采用一行。'));
      attrs(reviewHint,{'data-alert':'true'});
    }else{
      ready=tsv.join('\n');
      txt(reviewHint,(caution?caution+' 行有提醒，请对照原图。':'请再核对原图有无漏行。')+
        (replace?'确认后将替换现有名单。':''));
      attrs(reviewHint,{'data-alert':caution>0});
    }
    approved.disabled=!ready||!loaded;
  }
  function centerBand(){
    const r=rows[active];
    if(!r||r.top===null)return;
    const mid=(r.top+r.bottom)*image.clientHeight*.5;
    const y=viewport.scrollTop;
    if(mid<y+38||mid>y+viewport.clientHeight-38)
      viewport.scrollTop=Math.max(0,mid-viewport.clientHeight/2);
  }
  function showRow(r){
    const box=r.row.getBoundingClientRect(),bounds=list.getBoundingClientRect();
    if(box.top<bounds.top||box.bottom>bounds.bottom)
      list.scrollTop+=box.top-bounds.top-list.clientHeight/2+box.height/2;
  }
  function activate(i,bringToList=true,bringToImage=true){
    if(i<0||i>=rows.length)return;
    if(rows[active])attrs(rows[active].row,{'aria-current':'false'});
    active=i;
    const r=rows[i];
    attrs(r.row,{'aria-current':'true'});
    txt(position,'第 '+(i+1)+' 行');
    txt(original,r.manual?'手动补行，请对照原图。':'识别原文　'+(r.raw||'（空白）'));
    highlight.hidden=r.top===null;
    if(r.top!==null){
      highlight.style.top=(100*r.top)+'%';
      highlight.style.height=(100*(r.bottom-r.top))+'%';
      if(bringToImage)centerBand();
    }
    if(bringToList)showRow(r);
  }
  function magnify(value,anchor){
    const z=cap(Math.round(value/10)*10,100,300);
    const x=anchor?.x??((viewport.scrollLeft+viewport.clientWidth/2)/Math.max(1,image.clientWidth));
    const y=anchor?.y??((viewport.scrollTop+viewport.clientHeight/2)/Math.max(1,image.clientHeight));
    attrs(paper,{'data-zoomed':z>100});zoom.value=String(z);paper.style.width=z+'%';txt(percent,z+'%');txt(toggle,z>100?'还原':'放大');
    viewport.scrollLeft=Math.max(0,image.clientWidth*x-viewport.clientWidth/2);
    viewport.scrollTop=Math.max(0,image.clientHeight*y-viewport.clientHeight/2);
    if(!anchor)centerBand();
  }
  function clear(){
    waiting=0;shown=false;ready='';loaded=false;active=-1;approved.checked=false;approved.disabled=true;
    pick.disabled=false;confirm.disabled=true;
    txt(pick,'照片识别');txt(confirm,'确认导入');
    for(const r of rows){r.code.value='';r.name.value='';r.raw='';r.tips=[]}
    rows=[];list.replaceChildren();
    image.onload=image.onerror=null;image.removeAttribute('src');
    highlight.hidden=true;attrs(paper,{'data-zoomed':'false'});paper.style.width='100%';zoom.value='100';txt(percent,'100%');txt(toggle,'放大');
    viewport.scrollTop=viewport.scrollLeft=list.scrollTop=0;
    for(const n of [original,warning,position,status,reviewHint])txt(n,'');
    warning.hidden=true;
  }
  function close(restore=true){
    clear();
    if(modal.open)modal.close();
    if(restore)pick.focus({preventScroll:true});
  }
  function fail(message){
    close();notice(oneLine(message)||'这张照片没有识别成功，请换一张清晰的名单照片。');
  }
  function receive(packet){
    if(!waiting||!packet||typeof packet!=='object')return false;
    if(packet.requestId!==waiting)return false;
    const key=waiting;waiting=0;
    if(packet.status==='cancel'){close();return true}
    if(packet.status==='error'){fail(packet.message);return true}
    try{
      if(packet.status!=='ok'||!Array.isArray(packet.lines))throw Error('没有收到可用的照片识别结果，请重新选择。');
      if(packet.lines.length>limit)throw Error('识别到 '+packet.lines.length+' 行，一次最多 '+limit+' 行，请分批拍摄。');
      const payload=packet.picture,prefix='data:image/jpeg;base64,';
      if(typeof payload!=='string'||payload.length>12000000||!payload.startsWith(prefix)||
         payload.length<=prefix.length||/[^A-Za-z0-9+/=]/.test(payload.slice(prefix.length)))
        throw Error('照片预览无效，请重新选择图片。');
      rows=packet.lines.map(item=>createRow(observe(item)));
      const frag=document.createDocumentFragment();
      for(const r of rows)frag.append(r.row);
      list.replaceChildren(frag);numberRows();
      shown=true;loaded=false;
      txt(pick,'照片识别');txt(position,'原图');txt(original,'');
      if(!rows.length)txt(original,'没有识别到文字，可按「补一行」手动录入。');
      image.onload=()=>{
        if(sequence!==key||!shown)return;
        loaded=true;approved.disabled=!ready;centerBand();
      };
      image.onerror=()=>{if(sequence===key&&shown)fail('照片无法显示，请重新选择。')};
      validate();
      modal.showModal();image.src=payload;
      if(rows.length)activate(0,false,false);
      return true;
    }catch(e){fail(e.message);return false}
  }
  pick.addEventListener('click',event=>{
    if(!event.isTrusted)return;
    if(waiting||shown)return;
    const bridge=window.webkit?.messageHandlers?.qsPhoto;
    if(!bridge||typeof bridge.postMessage!=='function'){notice('请在收齐 Mac 版中使用照片识别。');return}
    waiting=++sequence;pick.disabled=true;txt(pick,'正在识别…');
    try{bridge.postMessage({action:'pick',requestId:waiting})}
    catch{fail('无法打开照片，请重试。')}
  });
  viewport.addEventListener('click',e=>{
    if(!loaded)return;
    const box=image.getBoundingClientRect();
    if(!box.height||!box.width)return;
    const x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;
    if(x<0||x>1||y<0||y>1)return;
    let d=Infinity,idx=-1;
    rows.forEach((r,i)=>{
      if(r.top===null)return;
      const dist=Math.max(0,r.top-y,y-r.bottom);
      if(dist<d){d=dist;idx=i}
    });
    const same=idx===active;
    if(idx!==-1)activate(idx,true,false);
    magnify(+zoom.value===100?200:same?100:+zoom.value,{x,y});
  });
  viewport.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp')activate(cap(active+(e.key==='ArrowDown'?1:-1),0,rows.length-1));
    else if(e.key==='+'||e.key==='=')magnify(+zoom.value+20);
    else if(e.key==='-'||e.key==='_')magnify(+zoom.value-20);
    else if(e.key==='0')magnify(100);
    else return;
    e.preventDefault();
  });
  zoom.addEventListener('input',()=>magnify(+zoom.value));
  toggle.addEventListener('click',()=>magnify(+zoom.value===100?200:100));
  skip.addEventListener('click',()=>{
    if(!rows.length)return;
    const r=rows[0];r.use.checked=!r.use.checked;validate();activate(r.use.checked?0:Math.min(1,rows.length-1));
  });
  add.addEventListener('click',e=>{
    if(!shown||rows.length>=limit)return;
    const idx=active<0?0:active+(e.shiftKey?0:1);
    const r=createRow({raw:'',top:null,bottom:null,tips:[],manual:true,base:{id:'',name:'',problem:''}});
    if(rows[active])attrs(rows[active].row,{'aria-current':'false'});
    list.insertBefore(r.row,rows[idx]?.row||null);rows.splice(idx,0,r);active=-1;
    numberRows();validate();activate(idx);r.name.focus({preventScroll:true});
  });
  approved.addEventListener('change',()=>{confirm.disabled=!(ready&&approved.checked&&shown&&loaded)});
  confirm.addEventListener('click',()=>{
    if(!shown||!loaded||!approved.checked||!ready||confirm.disabled)return;
    confirm.disabled=true;
    const count=rows.filter(r=>r.use.checked).length;
    try{
      const reply=window.receiveRoster(ready);
      if(!reply?.ok)throw Error(reply?.error||'无法写入名单，请检查后重试。');
      close();notice('照片已导入 '+count+' 人。');
    }catch(e){
      txt(warning,e.message||'导入失败，请核对后重试。');warning.hidden=false;
      confirm.disabled=false;
    }
  });
  cancel.addEventListener('click',()=>close());
  dismiss.addEventListener('click',()=>close());
  modal.addEventListener('cancel',e=>{e.preventDefault();close()});
  modal.addEventListener('close',()=>{if(!modal.open&&shown)clear()});
  window.addEventListener('receiptclear',()=>close(false));
  window.addEventListener('pagehide',()=>close(false));
  window.qsScan=Object.freeze({receive});
})();
