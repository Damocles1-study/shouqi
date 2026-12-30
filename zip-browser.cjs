// Run only in an authorized graphical session. No network, real roster, downloads or clipboard.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),{pathToFileURL}=require('node:url');
const {roster,make,synthetic}=require('./zip-fixtures.cjs');
const file=name=>path.join(__dirname,'示例',name);
const target=pathToFileURL(path.join(__dirname,'收齐.html')).href;
const sizes=[320,390,420,720,960,1280,1440];
const shots=process.env.RECEIPT_SHOTS;
const shot=async(page,name)=>{
  if(shots)await page.screenshot({path:path.join(shots,name+'.png'),animations:'disabled'});
};
const input=(source,name='审计.zip')=>({name,mimeType:'application/zip',buffer:source.bytes});
async function checkBrowser(browser){
  const errors=[],requests=[];
  let checks=0,guardedReads=0;
  const eq=(v,w)=>{assert.deepEqual(v,w);checks++};
  const match=(v,re)=>{assert.match(v,re);checks++};
  eq(fs.readFileSync(file('名单.tsv'),'utf8'),roster);
  const zip=make();
  const local=async options=>{
    // Playwright WebKit's offline switch also blocks file://. In both engines
    // deny all requests except this exact local page and count any attempt.
    const ctx=await browser.newContext({offline:browser.browserType().name()!=='webkit',serviceWorkers:'block',acceptDownloads:false,
      viewport:{width:1280,height:850},reducedMotion:'reduce',...options});
    await ctx.route('**/*',r=>{
      if(r.request().url()===target)return r.continue();
      requests.push(r.request().resourceType());return r.abort();
    });
    await ctx.addInitScript(spans=>{
      window.attempts=[];window.ranges=[];window.copies=[];window.csvFixture='';
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copies.push(s)}});
      const slice=File.prototype.slice;
      File.prototype.slice=function(a,b){
        if(this.name==='审计.zip'){
          window.ranges.push([a,b]);
          if(spans.some(([m,n])=>a<n&&m<b)){window.attempts.push('body');throw Error('read body')}
        }
        const blob=slice.call(this,a,b);
        if(this.name==='延迟.zip'&&!window.late){
          window.late=true;
          return {arrayBuffer:async()=>{await new Promise(resolve=>{window.finishRead=resolve});return blob.arrayBuffer()}};
        }
        return blob;
      };
      for(const method of ['arrayBuffer','text','bytes','stream'])Object.defineProperty(File.prototype,method,{
        value(){window.attempts.push('whole file '+method);throw Error('whole file')},configurable:true
      });
      const create=URL.createObjectURL.bind(URL);
      URL.createObjectURL=blob=>{
        if(blob.type.startsWith('text/csv'))blob.text().then(s=>window.csvFixture=s);
        return create(blob);
      };
      document.addEventListener('click',e=>{if(e.target.tagName==='A'&&e.target.download)e.preventDefault()},true);
    },zip.spans);
    const p=await ctx.newPage();p.setDefaultTimeout(6000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',async d=>{errors.push('unexpected dialog');await d.dismiss()});
    await p.goto(target);
    return [ctx,p];
  };
  const [context,page]=await local();
  try{
    const by=id=>page.locator('#'+id),read=id=>by(id).innerText(),click=id=>by(id).click();
    const disabled=id=>by(id).isDisabled(),shown=id=>by(id).isVisible(),focused=()=>page.evaluate(()=>document.activeElement.id);
    const pick=(archive,field='zipPicker')=>by(field).setInputFiles(archive);
    const drop=(bytes,name)=>page.evaluate(({source,name})=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(source),c=>c.charCodeAt(0))],name,{type:'application/zip'}));
      document.querySelector('#drop').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
    },{source:bytes.toString('base64'),name});
    const ready=()=>page.waitForFunction(()=>document.getElementById('zipDialog').open&&
      (!document.getElementById('zipRows').hidden||!document.getElementById('zipError').hidden));
    const close=async()=>{
      eq(await shown('zipDialog'),false);
      eq(await by('zipPicker').inputValue(),'');
      eq(await page.locator('#zipRows li').count(),0);
      eq(await by('zipName').textContent(),'');
    };
    const shape=async(width,height=830,factor=1)=>{
      await page.setViewportSize({width,height});
      await page.evaluate(value=>{document.documentElement.style.fontSize=(value*100)+'%'},factor);
      const failures=await page.evaluate(()=>{
        const d=document.querySelector('dialog[open]'),issues=[];
        if(document.documentElement.scrollWidth>innerWidth+1)issues.push('page');
        if(d){
          const box=d.getBoundingClientRect();
          if(box.left<0||box.right>innerWidth+1||box.height>innerHeight+1)issues.push('bounds');
          for(const el of [d,...d.querySelectorAll('*')]){
            if(!el.clientWidth)continue;
            if(el.scrollWidth>el.clientWidth+2)issues.push(el.id||el.className||el.tagName);
          }
          const a=d.querySelector('#zipCancel').getBoundingClientRect(),b=d.querySelector('#zipConfirm').getBoundingClientRect();
          if(a.width&&b.width&&a.bottom>b.top&&a.right>b.left&&a.left<b.right&&a.top<b.bottom)issues.push('overlap');
        }
        return issues;
      });
      assert.deepEqual(failures,[],width+'×'+height+' @'+factor+' '+JSON.stringify(failures));checks++;
    };
    const view=async()=>page.evaluate(()=>['fileCount','status','detail','list'].map(id=>document.getElementById(id).textContent));
    const confirm0009=async()=>{
      await click('resolve');eq(await page.locator('#list .entry').count(),1);await page.locator('#list button').click();
      match(await read('fileHelp'),/叶青\.txt/);
      await by('ownerQuery').fill('0009');
      await by('link').focus();await page.keyboard.press('Enter');
      match(await read('status'),/4 \/ 12/);match(await read('detail'),/缺交 8 人 .*待核对 0 人/);
      eq(await disabled('copy'),false);
    };
    await page.fill('#roster',roster);
    const empty=await view();
    await by('folderPicker').setInputFiles(file('收到的文件'));
    const reference=await view();
    match(reference[1],/2 \/ 12/);match(reference[2],/缺交 8 人 .*待核对 2 人/);
    await confirm0009();await click('undo');eq(await view(),reference);
    await click('undo');eq(await view(),empty);eq(await disabled('copy'),true);
    match(await read('notice'),/已撤销上一步/);
    await by('zip').focus();
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.keyboard.press('Enter')]);
    eq(chooser.isMultiple(),false);
    await chooser.setFiles(file('收到的文件.zip'));await ready();
    eq(await shown('notice'),false);eq(await by('notice').textContent(),'');
    eq(await view(),empty);eq(await focused(),'zipCancel');
    eq(await page.getByRole('dialog',{name:'核对 ZIP 收件'}).count(),1);
    eq(await page.getByRole('list',{name:'包内文件预览'}).getByRole('listitem').count(),4);
    match((await read('zipStatus')).replace(/\s+/g,' '),/已对上 2 人\s*待核对 2 人.*缺交 8 人/);
    match(await read('zipRows'),/同名，缺少可区分的编号/);
    for(const width of sizes){
      await shape(width);if([320,390,1280].includes(width))await shot(page,'preview-'+width);
    }
    await shape(960,568,1.2);await shape(720,480,2);await shot(page,'large-text');
    await shape(320,568,2);await shape(1280,850);
    await page.keyboard.press('Escape');await close();eq(await focused(),'zip');eq(await view(),empty);
    await pick(input(zip),'picker');await ready();
    eq(await disabled('zipConfirm'),false);
    // A delayed response for the previous action can arrive during the preview.
    await page.evaluate(()=>window.receiptNotice('上一批的提示'));
    const nextControl=browser.browserType().name()==='webkit'&&process.platform==='darwin'?'Alt+Tab':'Tab';
    await page.keyboard.press(nextControl);eq(await focused(),'zipConfirm');
    await page.keyboard.press('Enter');await close();
    eq(await focused(),'drop');eq(await view(),reference);
    eq(await shown('notice'),false);eq(await by('notice').textContent(),'');
    eq(await disabled('copy'),true);eq(await disabled('customize'),true);
    await shot(page,'after');
    await confirm0009();
    const good=await view();await click('copy');eq(await page.evaluate(()=>window.copies.length),1);
    eq(await page.evaluate(()=>/\.zip|\.txt|叶青|\d/.test(window.copies[0])),false);
    await click('export');await page.waitForFunction(()=>window.csvFixture.length>0);
    const exported=await page.evaluate(()=>window.csvFixture);
    match(exported,/"'0009"/);eq(/审计.zip|收到的文件\//.test(exported),false);
    await shot(page,'reviewed');
    const broken=make();broken.bytes[broken.offsets[3]+30]^=1;
    for(const [archive,re] of [[file('反例-只有系统文件.zip'),/没有可核对/],
      [input(make(['文件','文件/01.txt']),'同路径.zip'),/冲突/],
      [input(make(['通过.txt','../坏路径.txt']),'混合.zip'),/异常路径/],
      [input(make(['通过.txt',{name:'加密.txt',flags:1}]),'加密.zip'),/加密/],
      [input(make([{name:Buffer.from([0xff,0x44])}]),'乱码.zip'),/编码/],
      [input(broken,'损坏.zip'),/损坏/],
      [input(make(['无编号的资料.pdf']),'别班.zip'),/核对名单/]]){
      await pick(archive);await ready();
      match(await read('zipError'),re);eq(await disabled('zipConfirm'),true);eq(await view(),good);
      await shape(320,530);
      if(String(re).includes('异常路径'))await shot(page,'error');
      await click('zipCancel');await close();eq(await view(),good);
    }
    await shape(1280,850);
    await pick([input(zip),{name:'不会加入.pdf',mimeType:'application/pdf',buffer:Buffer.from('x')}],'picker');await ready();
    match(await read('zipError'),/只选一个 ZIP/);await click('zipCancel');eq(await view(),good);
    await pick(input(zip,'延迟.zip'));await page.waitForFunction(()=>!!window.finishRead);
    await page.keyboard.press('Escape');await close();
    await drop(make(['0002.txt']).bytes,'新.zip');await ready();
    await page.evaluate(()=>window.finishRead());
    eq(await read('zipName'),'新.zip');eq(await page.locator('#zipRows li').count(),1);
    await click('zipConfirm');eq(await read('fileCount'),'5 份');match(await read('status'),/5 \/ 12/);
    await click('undo');eq(await view(),good);
    await click('undo');eq(await view(),reference);
    await click('undo');eq(await view(),empty);
    await pick(file('反例-同号不同班.zip'));await ready();
    match(await read('zipStatus'),/暂不统计缺交/);
    eq(await page.locator('#zipRows li').count(),2);
    eq(await page.locator('#zipRows li').filter({hasText:'请核对编号旁的人名'}).count(),2);
    eq(await view(),empty);await shot(page,'foreign-preview');await click('zipConfirm');
    const held=async()=>{
      match(await read('status'),/还没有文件能确认归属/);
      for(const id of ['copy','customize','export'])eq(await disabled(id),true);
      eq(await page.evaluate(()=>window.copies.length),1);
    };
    await held();await shot(page,'foreign-result');
    await by('roster').fill('0001 甲一一\n0002 甲二二\n0003 甲三三\n0004 甲四四');
    match(await read('status'),/2 \/ 4/);eq(await disabled('copy'),false);
    await by('roster').blur();await by('roster').fill(roster);await held();await click('undo');
    match(await read('status'),/2 \/ 4/);
    await click('undo');await held();await click('undo');eq(await view(),empty);
    const variants=make([{name:'甲/0001_林杉.txt',flags:0},'乙/0001_林杉.txt',{name:'0002.txt',body:''},
      '.DS_Store','__MACOSX/._a','隐藏.tmp','丙/0006_叶青.txt']);
    await drop(variants.bytes,'两组同名.zip');await ready();eq(await disabled('zipConfirm'),true);
    match(await read('zipFacts'),/2 份同名.*1 份空文件.*3 份隐藏/);
    await by('zipReviewed').check();eq(await disabled('zipConfirm'),false);
    await by('zipReviewed').uncheck();eq(await disabled('zipConfirm'),true);
    await by('zipReviewed').check();await shot(page,'variants');await click('zipConfirm');
    match(await read('detail'),/需补交 1 人 · 待核对 1 人/);
    await page.locator('[data-view="files"]').click();
    await by('query').fill('乙/');eq(await page.locator('#list .entry').count(),1);
    await page.locator('#list button').click();match(await read('fileHelp'),/乙\/0001_林杉/);
    await click('keep');match(await read('status'),/2 \/ 12/);
    await click('undo');await click('undo');eq(await view(),empty);
    const all=Array.from({length:5000},(_,i)=>'第'+i+'组/0001.txt');
    const start=Date.now();
    await pick(input(make(all),'批量.zip'));await ready();
    const largeMs=Date.now()-start;
    eq(await page.locator('#zipRows li').count(),60);eq(await read('zipRange'),'1–60 / 5000');
    await click('zipNext');eq(await read('zipRange'),'61–120 / 5000');await click('zipCancel');await close();
    const longZip=make(['学号0001/'+('超长'.repeat(90))+'/0001_林杉.txt','0002_陈小雨.txt']);
    await pick(input(longZip,'长'.repeat(70)+'.zip'));await ready();
    for(const width of sizes)await shape(width,560);
    await shape(320,510,1.2);await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
    await shape(390,530);await by('zipCancel').focus();await page.keyboard.press('Enter');await close();
    await page.emulateMedia({forcedColors:'none'});
    await pick(input(zip));await ready();await page.evaluate(()=>window.receiveRoster('001 另一位'));
    await click('zipConfirm');match(await read('zipError'),/变化/);await click('zipCancel');
    eq(await read('fileCount'),'');await click('undo');
    await drop(zip.bytes,'审计.zip');await ready();eq(await disabled('zipConfirm'),false);
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await close();
    eq(await by('roster').inputValue(),'');eq(await read('fileCount'),'');
    eq(await page.evaluate(()=>window.attempts),[]);
    guardedReads=await page.evaluate(()=>window.ranges.length);eq(guardedReads>=36,true);
    await page.reload();eq(await by('roster').inputValue(),'');eq(await read('fileCount'),'');
    eq(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    eq(requests,[]);eq(errors,[]);
    const [narrow,touch]=await local({viewport:{width:390,height:740},isMobile:true,hasTouch:true});
    try{
      await touch.fill('#roster',roster);
      const [select]=await Promise.all([touch.waitForEvent('filechooser'),touch.tap('#zip')]);
      await select.setFiles(file('收到的文件.zip'));await touch.waitForSelector('#zipConfirm:enabled');
      await touch.tap('#zipConfirm');match(await touch.innerText('#status'),/2 \/ 12/);
      await touch.tap('#undo');eq(await touch.innerText('#fileCount'),'');
    }finally{await narrow.close()}
    eq(requests,[]);eq(errors,[]);
    return {suite:'shouqi-zip-browser',checks,viewports:sizes,textScale:[120,200],emulatedTouch:true,
      nextControl,guardedReads,bodyReads:0,large:5000,largeMs,requests:requests.length,errors:errors.length};
  }catch(e){
    if(shots)await shot(page,'browser-failure');
    if(errors.length)console.error(errors);throw e;
  }finally{await context.close()}
}
module.exports={checkBrowser};
if(require.main===module){
  if(!['--browser','--webkit'].includes(process.argv[2])||(process.platform==='darwin'&&(process.env.CODEX_SANDBOX==='seatbelt'||
     require('node:child_process').execFileSync('launchctl',['managername'],{encoding:'utf8'}).trim()!=='Aqua'))){
    console.error('请在获准的图形会话运行 node zip-browser.cjs --browser');process.exit(77);
  }
  (async()=>{
    const runtime=createRequire(path.join(path.dirname(process.execPath),'..','package.json'));
    let playwright;try{playwright=runtime('playwright')}catch{playwright=require('playwright')}
    const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const webkit=process.argv[2]==='--webkit';
    const browser=webkit?await playwright.webkit.launch({headless:true}):
      await playwright.chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
    try{console.log(JSON.stringify({engine:webkit?'desktop WebKit':'Chrome',version:browser.version(),...await checkBrowser(browser)}))}finally{await browser.close()}
  })().catch(e=>{console.error(e);process.exitCode=1});
}
