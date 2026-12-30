// Offline smoke test of the real app handlers against a small DOM substitute.
// No GUI, no access to the system clipboard, no disk writes or personal files.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const html=read('收齐.html');
for(const name of ['engine.js','zip.js','zip-ui.js','zip.css','app.js','sheet.js','style.css','sheet.css']){
  if(fs.existsSync(path.join(__dirname,name)))assert.ok(html.includes(read(name).trim()),'stale '+name);
}
assert.ok(!/<(?:img|iframe|script|link)\b[^>]+\b(?:src|href)=/i.test(html));
let checks=0,clipboard='',exported=null,focused=null;
const eq=(x,y)=>{assert.deepEqual(x,y);checks++};
const match=(x,re)=>{assert.match(x,re);checks++};
class Part{
  constructor(tag='div',attrs=''){
    this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.handlers={};this._text='';this._value='';
    this.attrs=Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
    this.id=this.attrs.id||'';this.hidden=attrs.includes(' hidden');this.checked=attrs.includes(' checked');
    this.disabled=attrs.includes(' disabled');this.open=false;this.className=this.attrs.class||'';
    this.classList={add:()=>{},remove:()=>{}};
    if(this.attrs['data-close'])this.dataset.close=this.attrs['data-close'];
    if(attrs.includes(' webkitdirectory'))this.webkitdirectory=true;
  }
  set value(s){this._value=String(s)}
  get value(){return this.tagName==='SELECT'&&this.selectedIndex<0?'':this._value}
  get selectedIndex(){return this.children.findIndex(c=>c.value===this._value)}
  set selectedIndex(i){this._value=this.children[i]?.value??''}
  set textContent(v){this.children=[];this._text=String(v)}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  addEventListener(k,fn){(this.handlers[k]??=[]).push(fn)}
  dispatchEvent(e){for(const fn of this.handlers[e.type]||[])fn(e);return true}
  fire(type,args={}){this.dispatchEvent({type,target:this,preventDefault(){},...args})}
  setAttribute(k,v){this.attrs[k]=String(v)}
  append(...items){for(const item of items)if(item.tagName==='FRAGMENT')this.children.push(...item.children);else this.children.push(item)}
  replaceChildren(...items){this.textContent='';this.append(...items)}
  click(){if(!this.disabled)this.fire('click')}
  focus(){focused=this}
  select(){this.focus()}
  setSelectionRange(a,b){this.range=[a,b]}
  scrollIntoView(){}
  close(){this.open=false;this.fire('close')}
  showModal(){this.open=true}
  remove(){}
}
const parts=[...html.split('<script>')[0].matchAll(/<([a-zA-Z0-9]+)\b([^>]*)>/g)].map(m=>new Part(m[1],m[2]));
const byId=new Map(parts.filter(e=>e.id).map(e=>[e.id,e]));
eq(byId.size,parts.filter(e=>e.id).length);
const $=id=>{const e=byId.get(id);if(!e)throw Error('missing #'+id);return e};
const document=Object.assign(new Part(),{getElementById:$,createElement:t=>new Part(t),createDocumentFragment:()=>new Part('fragment'),
  body:new Part('body'),querySelectorAll:s=>s==='[data-close]'?parts.filter(e=>e.dataset.close):[],
  querySelector:s=>s==='dialog[open]'?parts.find(e=>e.open):null});
const window=Object.assign(new Part(),{Receipt:require('./engine'),ReceiptZip:require('./zip')});
const sandbox={document,window,Event,Blob,AbortController,URL:{createObjectURL:blob=>{exported=blob;return 'blob:local'},revokeObjectURL(){}},
  navigator:{clipboard:{writeText:async s=>{clipboard=s}}},Option:class extends Part{constructor(label,value){super('option');this.textContent=label;this.value=value}},
  setTimeout(){return 1},clearTimeout(){}};
vm.runInNewContext(read('zip-ui.js'),sandbox,{filename:'zip-ui.js'});
vm.runInNewContext(read('app.js'),sandbox,{filename:'app.js'});
const text=id=>$(id).textContent, click=id=>$(id).click(), val=(id,v,type='input')=>{$(id).value=v;$(id).fire(type)};
const child=(id,k)=>$(id).children[k],action=(i)=>child('list',i).children.at(-1).click();
const meta=(name,size)=>new Proxy({name,size},{get:(target,k)=>{
  if(k==='name'||k==='size')return target[k];
  throw Error('app tried to read more than filename and size: '+String(k));
}});
async function exercise(){
  eq($('roster').value,'');eq($('empty').hidden,false);eq($('results').hidden,true);eq($('sample').hidden,false);
  click('sample');eq($('demo').hidden,false);match(text('status'),/2 \/ 8/);match(text('detail'),/缺交 1 人 · 需补交 2 人 · 待核对 3 人/);
  match(text('alertInfo'),/2 份文件/);click('resolve');eq($('list').children.length,2);action(1);
  eq($('assignDialog').open,true);val('ownerQuery','陆遥');eq($('ownerChoice').value,'8');click('link');
  match(text('status'),/3 \/ 8/);eq($('assignDialog').open,false);click('undo');match(text('status'),/2 \/ 8/);
  click('copy');await Promise.resolve();eq(/\d|\.pdf|\.docx|陆遥/.test(clipboard),false);match(clipboard,/陆＊/);
  click('customize');eq($('messageDialog').open,true);eq(child('recipients',0).children[0].checked,true);
  const box=child('recipients',0).children[0];box.checked=false;box.fire('change');
  eq($('preview').value.includes('温＊'),false);
  $('mask').checked=false;$('mask').fire('change');match($('preview').value,/陆遥/);
  click('copyPreview');await new Promise(r=>setImmediate(r));eq($('messageDialog').open,false);
  eq(clipboard.includes('温晴'),false);eq(clipboard.includes('江文'),true);eq(/\d/.test(clipboard),false);
  const got=window.receiveRoster('学号\t姓名\n001\t顾欢\n002\t童乐\n003\t陆云');
  eq([got.ok,got.people,got.issues],[true,3,0]);
  eq($('demo').hidden,true);eq(text('fileCount'),'');eq($('mask').checked,true);
  eq($('roster').value.includes('陈小雨'),false);eq($('empty').hidden,false);
  $('picker').files=[meta('001顾欢.pdf',403),meta('002童乐.PDF',0),meta('顾欢(1).pdf',932)];
  $('picker').fire('change');eq(text('fileCount'),'3 份');match(text('detail'),/缺交 1 人 · 需补交 1 人 · 待核对 1 人/);
  action(0);eq($('keepBox').hidden,false);val('fileChoice',2,'change');click('keep');match(text('status'),/1 \/ 3/);
  click('undo');match(text('status'),/0 \/ 3/);
  document.fire('drop',{dataTransfer:{types:['Files'],files:[meta('其他文件.docx',301)]}});
  match(text('alertInfo'),/1 份文件/);eq(text('fileCount'),'4 份');
  click('resolve');action(0);val('ownerChoice',4,'change');click('link');match(text('status'),/1 \/ 3/);
  val('allow','pdf');match(text('detail'),/需补交 2 人/);val('allow','..');eq($('error').hidden,false);
  val('allow','pdf docx');eq($('error').hidden,true);eq($('results').hidden,false);
  click('paste');val('pasteText','C:\\a\\=1+1.pdf\n<x onerror=bad>报告.txt\n~$003.docx');
  eq(text('pasteCount'),'3 个文件名');click('acceptNames');eq(text('fileCount'),'7 份');eq($('pasteText').value,'');
  click('resolve');eq($('list').children.length,2);match(text('list'),/<x onerror=bad>/);
  val('query','=1+1');eq($('list').children.length,1);action(0);click('ignore');match(text('tail'),/已忽略 2/);
  click('export');const csv=await exported.text();match(csv,/"'001"/);match(csv,/"'=1\+1\.pdf"/);
  eq(csv.includes('C:\\a'),false);
  val('roster','001 顾欢\n002 童乐\n003 陆云\n1234');eq($('copy').disabled,true);eq($('badRows').hidden,false);
  child('badList',0).click();eq(focused,$('roster'));eq($('roster').value.slice(...$('roster').range),'1234');
  click('undo');eq($('badRows').hidden,true);eq($('copy').disabled,false);
  click('clear');eq($('clearDialog').open,true);click('confirmClear');
  eq($('undo').hidden,true);eq(text('list'),'');eq($('roster').value,'');eq($('query').value,'');eq($('preview').value,'');
  click('sample');$('picker').files=[meta('真实批次.pdf',403)];$('picker').fire('change');
  eq(text('fileCount'),'1 份');eq($('roster').value,'');eq(text('list').includes('陆遥'),false);
  window.fire('pagehide');eq(text('fileCount'),'');eq($('results').hidden,true);
  val('roster','李华\n杨涛');click('paste');val('pasteText','李华.pdf');click('acceptNames');match(text('status'),/1 \/ 2/);
  sandbox.navigator.clipboard={};click('copy');await new Promise(r=>setImmediate(r));
  eq($('messageDialog').open,true);eq(focused,$('preview'));match(text('copyNote'),/按/);
  window.fire('pagehide');eq($('messageDialog').open,false);
  console.log(JSON.stringify({suite:'shouqi-session-01',checks,metadataOnly:true,dom:'synthetic',gui:false}));
}
if(require.main===module)exercise().catch(e=>{console.error(e);process.exitCode=1});
else module.exports={$,text,click,val,action,window,document,child,meta,
  copied:()=>clipboard,exported:()=>exported,focused:()=>focused};
