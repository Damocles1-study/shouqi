// node camera-test.cjs — no GUI, no native bridge, no system photos.
// An authorized GUI session can add --browser for a local synthetic page test.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {pathToFileURL}=require('node:url'),{createRequire}=require('node:module');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const source=read('camera.js'),css=read('camera.css');
let checks=0;
function eq(actual,expected){assert.deepEqual(actual,expected);checks++}
function match(actual,re){assert.match(actual,re);checks++}
const lines=[
  {text:'学号 姓名',confidence:.95,top:.01,bottom:.10},
  {text:'001 许星',confidence:.97,top:.18,bottom:.28},
  {text:'林月 002',confidence:.55,warning:'复核笔画',top:.4,bottom:.5},
  {text:'003林月',confidence:.99,top:.61,bottom:.73},
  {text:'004 姜云 一班',confidence:.8,warning:'可能多列',top:.84,bottom:.94}
];
const expected='学号\t姓名\n001\t许星\n002\t林月\n003\t林月\n004\t姜云\n005\t丁青';
function testUI(){
  const parts=new Map(),messages=[],calls=[],notices=[];
  let focused=null,reject=false;
  class Part{
    constructor(tag){
      this.tagName=tag;this.attrs={};this.style={};this.children=[];this.handlers={};
      this.value='';this.textContent='';this.checked=false;this.disabled=false;
      this.hidden=false;this.open=false;this.scrollTop=0;this.scrollLeft=0;
      this.clientWidth=400;this.clientHeight=tag==='img'?1000:320;
    }
    set id(v){this._id=v;parts.set(v,this)}
    get id(){return this._id}
    append(...items){
      for(const n of items){
        if(n.tagName==='fragment')this.append(...n.children);
        else{n.parent=this;this.children.push(n)}
      }
    }
    replaceChildren(...items){this.children=[];this.append(...items)}
    insertBefore(n,other){
      const i=other===null?this.children.length:this.children.indexOf(other);
      if(i<0)throw Error('missing insertion point');
      n.parent=this;this.children.splice(i,0,n);
    }
    setAttribute(k,v){this.attrs[k]=String(v)}
    removeAttribute(k){delete this.attrs[k];if(k==='src')this.src=''}
    addEventListener(k,fn){(this.handlers[k]??=[]).push(fn)}
    fire(k,opts={}){
      const event={target:this,key:'',isTrusted:true,preventDefault(){},...opts};
      for(const fn of this.handlers[k]||[])fn(event);
    }
    focus(){focused=this;this.fire('focusin');this.parent?.fire('focusin')}
    select(){this.focus()}
    showModal(){this.open=true}
    close(){this.open=false;this.fire('close')}
    getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight,bottom:this.clientHeight}}
    set innerHTML(_v){throw Error('untrusted HTML insertion')}
  }
  const entry=new Part('span');entry.id='sheetEntry';const roster=new Part('textarea');roster.id='roster';
  const document={createElement:tag=>new Part(tag),getElementById:id=>parts.get(id),body:new Part('body'),
    createDocumentFragment:()=>new Part('fragment')};
  const window=Object.assign(new Part('window'),{
    Receipt:require('../engine.js'),receiptNotice:s=>notices.push(s),
    webkit:{messageHandlers:{qsPhoto:{postMessage:message=>messages.push({...message})}}},
    receiveRoster:value=>{if(reject)return {ok:false,error:'合成拒绝'};calls.push(value);roster.value=value;return {ok:true}}
  });
  vm.runInNewContext(source,{window,document},{filename:'camera.js'});
  const $=name=>parts.get('photo'+name),click=(name,opts={})=>{if(!$(name).disabled)$(name).fire('click',opts)};
  const row=i=>$('Rows').children[i],code=i=>row(i).children[1],name=i=>row(i).children[2],use=i=>row(i).children[0].children[0];
  const edit=(el,v)=>{el.value=v;el.fire('input')};
  const check=(el,yes=true)=>{el.checked=yes;el.fire('change')};
  const latest=()=>messages.at(-1).requestId;
  const deliver=(payload,requestId=latest())=>window.qsScan.receive({requestId,...payload});
  const start=(arr=lines,load=true)=>{
    click('Pick');eq(deliver({status:'ok',picture:'data:image/jpeg;base64,/9j/2Q==',lines:arr}),true);
    if(load)$('Image').onload();
  };
  function cleared(){
    eq($('Dialog').open,false);eq($('Image').src,'');eq($('Rows').children.length,0);eq($('Original').textContent,'');
    eq($('Reviewed').checked,false);eq($('Pick').disabled,false);eq($('Confirm').disabled,true);
  }
  eq(messages.length,0);eq(window.qsScan.receive({requestId:1,status:'ok'}),false);
  click('Pick',{isTrusted:false});eq(messages.length,0);click('Pick');
  eq(messages,[{action:'pick',requestId:1}]);$('Pick').fire('click');eq(messages.length,1);
  eq(deliver({status:'cancel'},2),false);eq(window.qsScan.receive({status:'cancel'}),false);
  eq($('Pick').disabled,true);eq(deliver({status:'cancel'}),true);cleared();
  click('Pick');eq(deliver({status:'error',message:'合成图片不可用'}),true);
  eq(notices.at(-1),'合成图片不可用');cleared();
  start(lines,false);eq(calls.length,0);eq($('Dialog').open,true);eq($('Rows').children.length,5);
  eq($('Reviewed').disabled,true);eq(use(0).checked,true);
  eq(row(0).attrs['data-state'],'bad');eq(code(1).value,'001');eq(name(3).value,'林月');
  eq(code(2).value,'002');match(row(2).children[3].textContent,/复核笔画.*同名/);
  match(row(4).children[3].textContent,/多列/);eq(name(4).value,'004 姜云 一班');
  $('Image').onload();eq($('Reviewed').disabled,true);click('SkipHeader');
  eq(row(0).attrs['data-state'],'skip');eq(code(0).disabled,true);eq($('Highlight').style.top,'18%');
  eq(use(0).checked,false);click('SkipHeader');eq(use(0).checked,true);click('SkipHeader');
  row(4).fire('click');match($('Original').textContent,/姜云/);eq($('Highlight').style.top,'84%');
  edit(name(4),'姜云');edit(code(4),'004');eq($('Reviewed').disabled,false);eq(calls.length,0);
  check($('Reviewed'));eq($('Confirm').disabled,false);
  click('Add');eq($('Rows').children.length,6);eq($('Highlight').hidden,true);eq($('Reviewed').checked,false);
  eq($('Confirm').disabled,true);eq(focused,name(5));
  edit(code(5),'005');edit(name(5),'丁青');eq($('Reviewed').disabled,false);
  name(5).fire('keydown',{key:'ArrowUp'});eq(focused,name(4));
  $('Viewport').fire('keydown',{key:'ArrowUp'});eq(row(3).attrs['aria-current'],'true');
  $('Viewport').fire('click',{clientX:180,clientY:235});eq($('Zoom').value,'200');eq($('Highlight').style.top,'18%');
  click('Toggle');eq($('Zoom').value,'100');$('Viewport').fire('keydown',{key:'+'});eq($('Zoom').value,'120');
  eq(deliver({status:'cancel'}),false);eq($('Dialog').open,true);
  check($('Reviewed'));reject=true;click('Confirm');eq(calls.length,0);eq($('Error').textContent,'合成拒绝');
  reject=false;click('Confirm');eq(calls,[expected]);cleared();
  start([{text:'<img src=x onerror=bad>',warning:'<b>原始文字</b>',confidence:.2,top:-1,bottom:2}]);
  eq($('Highlight').hidden,true);match($('Original').textContent,/<img src=x/);eq($('Reviewed').disabled,true);
  edit(name(0),'安全姓名');eq($('Reviewed').disabled,false);
  click('Cancel');cleared();eq(roster.value,expected);
  start([{text:'007 朱明',top:0,bottom:.5}]);check(use(0),false);eq($('Reviewed').disabled,true);
  check(use(0));check($('Reviewed'));edit(name(0),'朱闵');eq($('Reviewed').checked,false);
  eq($('Confirm').disabled,true);$('Dialog').fire('cancel');cleared();
  start([]);eq($('Rows').children.length,0);click('Add');edit(name(0),'松竹');check($('Reviewed'));
  eq($('Confirm').disabled,false);window.fire('receiptclear');cleared();eq(calls.length,1);
  click('Pick');const prev=latest();window.fire('receiptclear');cleared();
  click('Pick');eq(deliver({status:'ok',lines:[],picture:'data:image/jpeg;base64,AAAA'},prev),false);
  eq($('Pick').disabled,true);eq(deliver({status:'ok',lines:[],picture:'https://invalid.invalid/'}),false);cleared();
  click('Pick');eq(deliver({status:'ok',lines:new Array(2001),picture:'data:image/jpeg;base64,AAAA'}),false);cleared();
  start(lines,false);$('Image').onerror();cleared();eq(calls.length,1);
  start([{text:'宋青',top:0,bottom:.5}]);click('Add',{shiftKey:true});eq(name(1).value,'宋青');eq(name(0).value,'');
  window.fire('pagehide');cleared();eq(calls.length,1);
  eq((source.match(/if\(!event\.isTrusted\)return;/g)||[]).length,1);
  eq(/localStorage|sessionStorage|fetch\(|XMLHttpRequest|\.innerHTML/.test(source),false);
}

async function checkBrowser(browser){
  const url=pathToFileURL(path.join(__dirname,'..','收齐.html')).href;
  const context=await browser.newContext({viewport:{width:1170,height:792},serviceWorkers:'block'});
  const errors=[],requests=[];
  try{
    await context.route('**/*',r=>{
      if(r.request().url()===url)return r.continue();
      requests.push(r.request().url());return r.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.evaluate(()=>{
      window.picked=[];
      window.webkit={messageHandlers:{qsPhoto:{postMessage:data=>window.picked.push(data)}}};
      const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1100;
      const p=canvas.getContext('2d');p.fillStyle='white';p.fillRect(0,0,720,1100);
      p.fillStyle='black';p.font='36px sans-serif';
      ['学号 姓名','001 许星','林月 002','003 林月','004 姜云 一班'].forEach((t,i)=>p.fillText(t,45,[74,255,499,742,989][i]));
      window.picture=canvas.toDataURL('image/jpeg',.88);
    });
    await page.addStyleTag({content:css});await page.addScriptTag({content:source});
    const click=s=>page.locator(s).click(),read=s=>page.locator(s).innerText(),value=s=>page.locator(s).inputValue();
    const count=s=>page.locator(s).count(),shown=s=>page.locator(s).isVisible();
    const receive=(v=lines)=>page.evaluate(lines=>window.qsScan.receive({requestId:window.picked.at(-1).requestId,status:'ok',picture:window.picture,lines}),v);
    const currentId=()=>page.evaluate(()=>window.picked.at(-1)?.requestId||0);
    const closed=async()=>{
      eq(await shown('#photoDialog'),false);eq(await count('#photoRows .photoRow'),0);
      eq(await page.locator('#photoImage').getAttribute('src'),null);
      eq(await page.locator('#photoOriginal').textContent(),'');
    };
    await page.evaluate(()=>document.querySelector('#photoPick').click());eq(await currentId(),0);
    await click('#photoPick');eq(await currentId(),1);
    eq(await page.evaluate(()=>window.qsScan.receive({requestId:3,status:'cancel'})),false);
    eq(await page.evaluate(()=>window.qsScan.receive({requestId:1,status:'cancel'})),true);
    await closed();
    await page.fill('#roster','原名单');
    await click('#photoPick');eq(await receive(),true);
    await page.waitForFunction(()=>document.querySelector('#photoImage').naturalHeight>0);
    eq(await count('#photoRows .photoRow'),5);eq(await value('#roster'),'原名单');
    eq(await page.locator('#photoReviewed').isDisabled(),true);
    await click('#photoSkipHeader');
    const row=i=>page.locator('#photoRows .photoRow').nth(i);
    eq(await row(0).locator('.photoUse').isChecked(),false);
    eq(await row(1).locator('.photoCode').inputValue(),'001');
    match(await row(2).innerText(),/同名/);
    await row(4).locator('.photoName').fill('姜云');
    await row(4).locator('.photoCode').fill('004');
    await page.check('#photoReviewed');eq(await page.locator('#photoConfirm').isEnabled(),true);
    await click('#photoAdd');eq(await count('#photoRows .photoRow'),6);
    eq(await page.locator('#photoReviewed').isChecked(),false);
    await row(5).locator('.photoCode').fill('005');await row(5).locator('.photoName').fill('丁青');
    await page.keyboard.press('ArrowUp');
    eq(await row(4).getAttribute('aria-current'),'true');
    match(await read('#photoOriginal'),/姜云/);
    await click('#photoToggle');eq(await value('#photoZoom'),'200');
    await page.locator('#photoViewport').focus();await page.keyboard.press('ArrowUp');
    eq(await row(3).getAttribute('aria-current'),'true');
    eq(await page.evaluate(()=>document.querySelector('#photoHighlight').style.top),'61%');
    await page.keyboard.press('0');eq(await value('#photoZoom'),'100');
    for(const [width,height] of [[840,562],[375,700],[1130,760]]){
      await page.setViewportSize({width,height});
      eq(await page.evaluate(()=>{
        const d=document.querySelector('#photoDialog');
        return d.scrollWidth<=d.clientWidth+2&&document.documentElement.scrollWidth<=innerWidth+2;
      }),true);
    }
    await page.check('#photoReviewed');await click('#photoConfirm');eq(await value('#roster'),expected);await closed();
    await click('#photoPick');await receive([{text:'<img src=x onerror=alert(1)>',warning:'<script>',top:0,bottom:1}]);
    eq(await count('#photoDialog img'),1);match(await read('#photoOriginal'),/<img/);
    await page.keyboard.press('Escape');await closed();eq(await value('#roster'),expected);
    await click('#photoPick');await receive();
    await page.evaluate(()=>window.dispatchEvent(new Event('receiptclear')));await closed();
    await click('#photoPick');const stale=await currentId();
    await page.evaluate(()=>window.dispatchEvent(new Event('receiptclear')));
    await click('#photoPick');
    eq(await page.evaluate(id=>window.qsScan.receive({status:'ok',picture:window.picture,lines:[],requestId:id}),stale),false);
    eq(await shown('#photoDialog'),false);
    await page.evaluate(()=>window.qsScan.receive({status:'error',message:'合成错误',requestId:window.picked.at(-1).requestId}));
    match(await read('#notice'),/合成错误/);await closed();
    eq(requests,[]);eq(errors,[]);
  }finally{await context.close()}
}
module.exports={checkBrowser,testUI};
if(require.main===module){
  (async()=>{
    testUI();const localChecks=checks;
    if(process.argv[2]==='--browser'){
      if(process.platform==='darwin'&&process.env.CODEX_SANDBOX==='seatbelt'){
        console.error('请在获准的图形会话执行 --browser。');process.exitCode=77;return;
      }
      const runtime=createRequire(path.resolve(path.dirname(process.execPath),'..','package.json'));
      let tools;
      try{tools=runtime('playwright')}catch{tools=require('playwright')}
      const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
      const opts={headless:true};if(process.platform==='darwin'&&fs.existsSync(chrome))opts.executablePath=chrome;
      const browser=await tools.chromium.launch(opts);
      try{await checkBrowser(browser)}finally{await browser.close()}
    }else if(process.argv[2])throw Error('usage: node camera-test.cjs [--browser]');
    console.log(JSON.stringify({suite:'photo-review-01',localChecks,browserChecks:checks-localChecks,native:false}));
  })().catch(e=>{console.error(e);process.exitCode=1});
}
