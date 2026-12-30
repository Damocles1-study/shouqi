// Reuse the real page handlers, replacing only the DOM, clipboard and downloads.
'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {make,roster,synthetic}=require('./zip-fixtures.cjs');
const {$,text,click,val,action,window,document,child,meta,copied,exported,focused}=require('./session.cjs');
let checks=0;const transcript=[];
const eq=(actual,expected)=>{assert.deepEqual(actual,expected);checks++;transcript.push(actual)};
const match=(s,re)=>{assert.match(s,re);checks++;transcript.push(s)};
const turn=()=>new Promise(r=>setImmediate(r));
const archive=(entries=synthetic,name='本地.ZIP')=>new File([make(entries).bytes],name);
const pick=(file=archive(),control='zipPicker')=>{
  $(control).files=[file];$(control).fire('change');
};
const drop=files=>document.fire('drop',{dataTransfer:{types:['Files'],files}});
async function wait(test){
  for(let i=0;i<100;i++){if(test())return;await turn()}
  throw Error('timed out '+text('zipStatus')+' '+text('zipError'));
}
const ready=()=>wait(()=>$('zipDialog').open&&!$('zipRows').hidden);
const error=()=>wait(()=>$('zipDialog').open&&!$('zipError').hidden);
const summary=()=>[text('fileCount'),text('status'),text('detail'),text('list'),$('roster').value,$('copy').disabled];
const start=()=>{match(text('status'),/2 \/ 12/);match(text('detail'),/缺交 8 人 .*待核对 2 人/);eq(text('fileCount'),'4 份')};
const closed=()=>{
  eq($('zipDialog').open,false);eq($('zipRows').children.length,0);
  eq(['zipName','zipStatus','zipError','zipFacts','zipEncoding','zipAction'].map(text),['','','','','','']);
  eq($('zipConfirm').disabled,true);eq($('zipPicker').value,'');
};
async function run(){
  val('roster',roster);
  const blank=summary();
  pick();await ready();eq(summary(),blank);eq($('zipRows').children.length,4);
  match(text('zipStatus'),/已对上 2 人 .*待核对 2 人 .*缺交 8 人/);
  match(text('zipRows'),/同名/);
  $('zipDialog').fire('cancel');closed();eq(focused().id,'zip');eq(summary(),blank);
  pick(archive(),'picker');await ready();click('zipConfirm');click('zipConfirm');start();
  eq($('copy').disabled,true);eq($('customize').disabled,true);
  click('copy');click('customize');eq(copied(),'');eq($('messageDialog').open,false);
  click('resolve');action(0);match(text('fileHelp'),/本地.ZIP › 收到的文件\/叶青.txt/);
  val('ownerQuery','0009');click('link');match(text('status'),/4 \/ 12/);
  eq($('copy').disabled,false);
  click('copy');await turn();
  eq(/\.ZIP|收到的文件|叶青|\.txt|\d/i.test(copied()),false);
  click('export');const csv=await exported().text();
  match(csv,/"'0009"/);eq(/本地.ZIP|收到的文件\//.test(csv),false);
  const old=summary();
  for(const [file,re] of [
    [archive(['ok','../不行.txt']),/路径/],
    [archive(['ok','.DS_Store',{name:'__MACOSX/x',flags:1}]),/加密/],
    [archive(['ok','OK']),/冲突/],
    [archive(['.DS_Store','__MACOSX/._a']),/没有可核对/],
    [archive(['~$0001.docx','003.tmp']),/临时文件/],
    [archive(['无关资料.pdf']),/先核对名单/],
    [archive([{name:Buffer.from([255])}]),/编码/],
    [new File(['garbage'],'错包.zip'),/损坏/],
    [new File([make().bytes],'名册.xlsx'),/普通的/],
    [{name:'大.zip',size:1024**3+1,slice(){throw Error('must not read')}},/超过/]
  ]){
    if(file.name.endsWith('.xlsx'))pick(file);else drop([file]);
    await error();match(text('zipError'),re);
    eq($('zipConfirm').disabled,true);click('zipConfirm');eq(summary(),old);click('zipCancel');closed();eq(summary(),old);
  }
  drop([archive(),meta('普通.pdf',33)]);await error();match(text('zipError'),/只选一个/);
  click('zipCancel');eq(focused().id,'drop');eq(summary(),old);
  drop([archive(),archive()]);await error();click('zipCancel');eq(summary(),old);
  pick();await ready();match(text('zipAction'),/保留已有 4 份.*合计 8 份/);click('zipConfirm');eq(text('fileCount'),'8 份');
  click('undo');eq(summary(),old);
  click('undo');start();click('undo');
  eq($('results').hidden,true);eq(text('fileCount'),'');eq($('roster').value,roster);
  eq(text('status'),'');eq($('copy').disabled,true);
  // An immediate re-import must not announce that the newly added batch was undone.
  match(text('notice'),/已撤销上一步/);
  pick();await ready();eq(text('notice'),'');eq($('notice').hidden,true);
  click('zipConfirm');start();eq(text('notice'),'');eq($('notice').hidden,true);
  click('undo');eq(summary(),blank);
  window.receiptNotice('上一批已关联给叶青');
  pick(archive(['.DS_Store']));await error();click('zipCancel');
  eq(text('notice'),'');eq($('notice').hidden,true);eq(summary(),blank);
  const delayed=(desc)=>{
    let release;
    const raw=archive(['0001.txt'],desc+'.zip');
    const file={size:raw.size,name:raw.name,slice(a,b){
      return {arrayBuffer(){return new Promise(resolve=>{release=()=>resolve(raw.slice(a,b).arrayBuffer())})}};
    }};
    pick(file);return ()=>release();
  };
  const finishLate=delayed('旧');
  click('zipCancel');closed();pick(archive(['0002_陈小雨.pdf'],'新.zip'));await ready();
  finishLate();await turn();eq(text('zipName'),'新.zip');eq($('zipRows').children.length,1);
  click('zipConfirm');eq(text('fileCount'),'1 份');match(text('status'),/1 \/ 12/);
  click('undo');
  pick();await ready();window.receiveRoster('001 黄明');click('zipConfirm');await error();
  match(text('zipError'),/已变化/);click('zipCancel');eq($('roster').value,'001 黄明');
  click('undo');eq($('roster').value,roster);
  pick(archive([{name:'前/0001_林杉.txt',flags:0},{name:'后/0001_林杉.txt'},{name:'0002.txt',body:''},
    '.DS_Store','临时.tmp','__MACOSX/._foo']));
  await ready();
  eq($('zipCheck').hidden,false);eq($('zipConfirm').disabled,true);
  match(text('zipFacts'),/2 份同名.*1 份空文件.*3 份隐藏/);
  match(text('zipRows'),/空文件/);
  for(const checked of [true,false,true]){
    $('zipReviewed').checked=checked;$('zipReviewed').fire('change');eq($('zipConfirm').disabled,!checked);
  }
  click('zipConfirm');eq(text('fileCount'),'3 份');match(text('detail'),/需补交 1 人 · 待核对 1 人/);
  $('filters').children.find(c=>c.dataset.view==='files').click();
  val('query','前/');eq($('list').children.length,1);match(text('list'),/前\/0001_林杉/);
  val('query','后/');eq($('list').children.length,1);action(0);
  match(text('fileHelp'),/后\/0001_林杉/);click('keep');match(text('status'),/1 \/ 12/);
  click('undo');click('undo');eq(text('fileCount'),'');
  val('allow','..');pick();await error();match(text('zipError'),/扩展名/);click('zipCancel');val('allow','');
  pick(archive(Array.from({length:122},(_,i)=>'组'+i+'/0001.pdf')));
  await ready();eq($('zipRows').children.length,60);eq($('zipPages').hidden,false);eq($('zipPrev').disabled,true);
  click('zipNext');eq(text('zipRange'),'61–120 / 122');click('zipNext');eq($('zipRows').children.length,2);
  eq($('zipNext').disabled,true);click('zipPrev');eq(text('zipRange'),'61–120 / 122');click('zipCancel');
  const release=delayed('已清空');window.fire('pagehide');release();await turn();closed();
  eq($('roster').value,'');eq($('undo').hidden,true);eq(text('fileCount'),'');
  pick(archive(['无人认领.pdf']));await ready();click('zipConfirm');
  eq(text('fileCount'),'1 份');val('roster',roster);
  eq($('copy').disabled,true);eq($('customize').disabled,true);
  match(text('status'),/核对归属|没有文件/);eq(text('detail').includes('缺交 12 人'),false);
  click('resolve');action(0);val('ownerQuery','0001');click('link');eq($('copy').disabled,false);
  window.fire('pagehide');
  click('sample');const demo=summary();pick();await ready();click('zipCancel');eq(summary(),demo);
  pick();await ready();click('zipConfirm');eq($('demo').hidden,true);eq($('roster').value,'');eq(text('fileCount'),'4 份');
  click('undo');eq(summary(),demo);window.fire('pagehide');
  // Two classes reused numbers. Different names plus long suffixes must not produce reminders.
  const alpha='0001 甲一一\n0002 甲二二\n0003 甲三三\n0004 甲四四';
  const beta='0001 乙一一\n0002 乙二二\n0003 乙三三\n0004 乙四四';
  const foreign=['甲班/0001_甲一一作业.pdf','甲班/0002_甲二二实验报告.pdf'];
  const hold=async()=>{
    const before=copied();
    match(text('status'),/还没有文件能确认归属/);
    eq(text('detail').includes('缺交 2 人'),false);
    eq(['copy','customize','export'].map(k=>$(k).disabled),[true,true,true]);
    click('copy');click('customize');await turn();
    eq(copied(),before);eq($('messageDialog').open,false);
  };
  val('roster',alpha);pick(archive(foreign));await ready();click('zipConfirm');
  const ok=summary();match(text('status'),/2 \/ 4/);eq($('copy').disabled,false);
  val('roster',beta);await hold();click('undo');eq(summary(),ok);
  click('undo');val('roster',beta);const prior=summary();
  for(const files of [foreign,['0001_单.pdf','0002_欧阳晓林的作业.pdf'],
    ['0001_甲一一课程设计终稿.pdf','0002_艾·尔.pdf'],['0001_Élodie.pdf','0002_김하늘.pdf'],
    ['0001.甲一一','0002.甲二二实验报告'],['0001.Jane','0002.Sam']]){
    pick(archive(files));await ready();eq(summary(),prior);
    match(text('zipStatus'),/请核对名单.*暂不统计缺交/);eq(/缺交\s*\d/.test(text('zipStatus')),false);
    match(text('zipRows'),/请核对编号旁的人名/);
    click('zipConfirm');await hold();click('undo');eq(summary(),prior);
  }
  // Preserve ordinary labels and the distinction between one uncertain file and no owners.
  pick(archive(['0001_作业.pdf','0002_实验报告.pdf','0003-report.pdf','0004.pdf']));await ready();
  match(text('zipStatus'),/已对上 4 人/);click('zipCancel');eq(summary(),prior);
  val('allow','data tar.gz');pick(archive(['0001.data','0002.tar.gz']));await ready();
  match(text('zipStatus'),/已对上 2 人/);click('zipCancel');val('allow','');
  pick(archive([foreign[0],'0002_乙二二实验报告.pdf']));await ready();
  match(text('zipStatus'),/已对上 1 人 .*待核对 1 人/);click('zipConfirm');
  eq($('copy').disabled,true);eq($('customize').disabled,true);
  click('undo');eq(summary(),prior);window.fire('pagehide');
  const sha256=createHash('sha256').update(JSON.stringify(transcript)).digest('hex');
  console.log(JSON.stringify({suite:'shouqi-zip-session',checks,dom:'synthetic',gui:false,sha256}));
}
run().catch(e=>{console.error(e);process.exitCode=1});
