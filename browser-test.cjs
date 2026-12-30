// Run only in a permitted GUI session: node browser-test.cjs --browser
// Only in-memory synthetic input. A private context intercepts clipboard & download.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),{pathToFileURL}=require('node:url');
const runtime=createRequire(path.resolve(path.dirname(process.execPath),'..','package.json'));
function dependency(name){try{return runtime(name)}catch{return require(name)}}
async function checkBrowser(browser){
  const file=path.join(__dirname,'收齐.html'),url=pathToFileURL(file).href;
  const built=fs.readFileSync(file,'utf8');
  let checks=0;
  const eq=(a,b)=>{assert.deepEqual(a,b);checks++},match=(s,re)=>{assert.match(s,re);checks++};
  for(const source of ['app.js','engine.js','style.css','sheet.js','sheet.css'])
    eq(built.includes(fs.readFileSync(path.join(__dirname,source),'utf8').trim()),true);
  const errors=[],requests=[];
  const context=await browser.newContext({viewport:{width:1200,height:840},acceptDownloads:false,serviceWorkers:'block'});
  try{
    await context.route('**/*',route=>{
      const target=route.request().url();
      if(target===url)return route.continue();
      requests.push(target);return route.abort();
    });
    await context.addInitScript(()=>{
      window.copied=[];window.csvPreview='';window.badRead=[];
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.copied.push(s)}}});
      for(const key of ['text','stream','arrayBuffer','slice','bytes'])Object.defineProperty(File.prototype,key,{
        value(){window.badRead.push(key);throw Error('unexpected file read')},configurable:true
      });
      const native=URL.createObjectURL.bind(URL);
      URL.createObjectURL=b=>{if(b.type.startsWith('text/csv'))b.text().then(s=>window.csvPreview=s);return native(b)};
      document.addEventListener('click',e=>{if(e.target.tagName==='A'&&e.target.download)e.preventDefault()},true);
    });
    const page=await context.newPage();page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',async d=>{errors.push('unhandled browser prompt');await d.dismiss()});
    const read=s=>page.locator(s).innerText(),click=s=>page.locator(s).click(),value=s=>page.locator(s).inputValue();
    const shown=s=>page.locator(s).isVisible();
    const copied=()=>page.evaluate(()=>window.copied.at(-1));
    const noOverflow=async(width,height=820)=>{
      await page.setViewportSize({width,height});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      eq(overflow<=1,true);
      const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll('dialog[open]')).some(d=>d.scrollWidth>d.clientWidth+2));
      eq(clipped,false);
    };
    await page.goto(url);eq(await value('#roster'),'');eq(await shown('#results'),false);
    for(const width of [320,390,768,1200])await noOverflow(width);
    await click('#sample');match(await read('#status'),/2 \/ 8/);match(await read('#detail'),/待核对 3 人/);
    await click('#resolve');eq(await page.locator('#list .entry').count(),2);
    await click('#list [data-file="7"] button');eq(await shown('#assignDialog'),true);
    await page.fill('#ownerQuery','陆遥');eq(await value('#ownerChoice'),'8');await click('#link');
    match(await read('#status'),/3 \/ 8/);await click('#undo');match(await read('#status'),/2 \/ 8/);
    await click('#copy');match(await copied(),/陆＊/);eq(/\d|陆遥|林舟|\.pdf/.test(await copied()),false);
    await click('#customize');await page.uncheck('#mask');await click('#selectionTitle');
    await page.locator('#recipients input').first().uncheck();
    await click('#copyPreview');eq((await copied()).includes('温晴'),false);match(await copied(),/陆遥/);
    const imported=await page.evaluate(()=>window.receiveRoster('学号\t姓名\n001\t云舒\n002\t江左\n003\t花泽'));
    eq(imported,{ok:true,people:3,issues:0});eq(await shown('#demo'),false);eq(await shown('#results'),false);
    await page.fill('#allow','pdf');
    const fake=(name,content)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(content)});
    await page.locator('#picker').setInputFiles([fake('001云舒.PDF','only metadata'),fake('002江左.pdf',''),fake('云舒(1).pdf','updated')]);
    match(await read('#detail'),/缺交 1 人 · 需补交 1 人 · 待核对 1 人/);
    await click('#list [data-person="2"] button');await page.selectOption('#fileChoice','2');await click('#keep');
    match(await read('#status'),/1 \/ 3/);await click('#undo');match(await read('#status'),/0 \/ 3/);
    await page.evaluate(()=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File(['x'],'非标准命名.pdf'));
      document.querySelector('#drop').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
    });
    eq(await read('#fileCount'),'4 份');await click('#resolve');await click('#list [data-file="3"] button');
    await noOverflow(320);await page.selectOption('#ownerChoice','4');await click('#link');match(await read('#status'),/1 \/ 3/);
    await click('#paste');await noOverflow(390);await page.fill('#pasteText','D:\\本地\\=SUM(1,9).pdf\n<img src=x onerror=alert(1)>.pdf\n~$002.docx');
    await click('#acceptNames');match(await read('#alertInfo'),/2 份/);await click('#resolve');
    eq(await page.locator('#list img').count(),0);match(await read('#list'),/<img src=x/);
    await page.fill('#query','=sum');eq(await page.locator('#list .entry').count(),1);
    await click('#list [data-file="4"] button');await click('#ignore');match(await read('#tail'),/已忽略 2 份/);
    await click('#export');await page.waitForFunction(()=>window.csvPreview.length>0);
    const csv=await page.evaluate(()=>window.csvPreview);
    match(csv,/"'001"/);match(csv,/"'=SUM\(1,9\)\.pdf"/);eq(csv.includes('D:\\本地'),false);
    for(const width of [320,375,768,1366])await noOverflow(width);
    await click('#customize');await noOverflow(320);await page.keyboard.press('Escape');eq(await shown('#messageDialog'),false);
    await page.fill('#roster','云舒\n12345');eq(await shown('#badRows'),true);eq(await page.locator('#copy').isDisabled(),true);
    await click('#clear');await click('#confirmClear');eq(await value('#roster'),'');eq(await shown('#undo'),false);
    eq(await page.evaluate(()=>window.badRead),[]);
    await page.fill('#roster','吴青\n何梦');await click('#paste');await page.fill('#pasteText','吴青.pdf');await click('#acceptNames');
    match(await read('#status'),/1 \/ 2/);
    await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('clipboard denied')};document.execCommand=()=>false});
    await click('#copy');eq(await shown('#messageDialog'),true);match(await read('#copyNote'),/长按/);
    eq(await page.evaluate(()=>{const el=document.querySelector('#preview');return el.selectionEnd===el.value.length}),true);
    await page.reload();eq(await value('#roster'),'');eq(await shown('#results'),false);
    eq(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    eq(errors,[]);eq(requests,[]);
    return {suite:'shouqi-browser-01',checks,requests:requests.length,errors:errors.length,gui:true};
  }finally{await context.close()}
}
module.exports={checkBrowser};
if(require.main===module){
  if(process.argv[2]!=='--browser'||process.platform==='darwin'&&process.env.CODEX_SANDBOX==='seatbelt'){
    console.error('仅在获准的图形会话执行 node browser-test.cjs --browser。');process.exit(77);
  }
  (async()=>{
    const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',opts={headless:true};
    if(process.platform==='darwin'&&fs.existsSync(chrome))opts.executablePath=chrome;
    const browser=await dependency('playwright').chromium.launch(opts);
    try{console.log(JSON.stringify(await checkBrowser(browser)))}finally{await browser.close()}
  })().catch(e=>{console.error(e);process.exitCode=1});
}
