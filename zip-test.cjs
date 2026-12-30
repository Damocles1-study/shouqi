// No filesystem, DOM, clipboard or real student data. Same output on both machines.
'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const Z=require('./zip.js'), E=require('./engine.js');
const {make,roster,four,synthetic,field,unicodePath}=require('./zip-fixtures.cjs');
let checks=0,refusals=0,reads=0,overlap=0;
const transcript=[];
const eq=(value,want)=>{assert.deepEqual(value,want);checks++;transcript.push(value)};
function guarded({bytes,spans},onRead){
  return {
    name:'本地收件.ZIP',size:bytes.length,
    slice(a,b){
      reads++;
      assert.ok(Number.isInteger(a)&&a>=0&&Number.isInteger(b)&&a<b&&b<=bytes.length);
      if(spans.some(([start,stop])=>start<stop&&a<stop&&start<b)){
        overlap++;
        throw Error('attempt to read a submitted body');
      }
      onRead?.(a,b);
      return new Blob([bytes.subarray(a,b)]);
    },
    arrayBuffer(){throw Error('no whole archive read')},
    text(){throw Error('no text conversion')},stream(){throw Error('no stream')}
  };
}
async function reject(task,code){
  let caught=false;
  try{await task()}catch(error){
    assert.ok(error instanceof Z.ZipError,String(error));
    assert.equal(error.code,code,error.message+' expected '+code);
    caught=true;
  }
  assert.ok(caught,'should refuse '+code);transcript.push(code);checks++;refusals++;
}
const read=(zip,opts)=>Z.read(guarded(zip),opts);
const bad=(items,code)=>reject(()=>read(make(items)),code);
async function run(){
  const files=four.map(name=>({name,size:53}));
  const expected=E.analyze({roster,files});
  eq(expected.counts,{ok:2,check:2,missing:8,repair:0});
  for(const reverse of [false,true]){
    const zip=make(synthetic,{reverse});
    const result=await read(zip);
    eq(result.files.map(f=>[f.name,f.size]).sort(),files.map(f=>[f.name,f.size]).sort());
    eq([result.unmarked,result.hidden,result.directories],[0,0,0]);
    const input={roster,files:result.files},a=E.analyze(input);
    eq(a.counts,expected.counts);
    eq(a.unmatched.map(f=>f.name),['叶青.txt']);
    const reviewed=E.analyze({...input,overrides:{[a.unmatched[0].k]:a.people.find(p=>p.id==='0009').line}});
    eq(reviewed.counts,{ok:4,check:0,missing:8,repair:0});
    eq(E.analyze(input).counts,expected.counts);
    eq(E.csv(a).includes('收到的文件/'),false);
    eq(E.message(a).includes('.txt'),false);
    // Content corruption is deliberately outside this tool's evidence.
    for(const [a,b] of zip.spans)zip.bytes.fill(0xa5,a,b);
    eq(await read(zip),result);
  }
  const same=await read(make(['甲/0001_林杉.txt','乙/0001_林杉.txt',{name:'乙/0006_叶青.txt',body:''},
    '.DS_Store','__MACOSX/副本.txt','甲/._0002.txt','甲/Thumbs.db','甲/desktop.ini',
    '.地/0003.txt','甲/.隐藏/0004.txt','甲/',{name:'系统/子.txt'},{name:'系统/',attr:0x41ed0012},
    {name:'单项.txt',attr:0x81a40002}]));
  eq([same.files.length,same.hidden,same.directories],[3,9,2]);
  eq(same.files.map(f=>f.path),['甲/0001_林杉.txt','乙/0001_林杉.txt','乙/0006_叶青.txt']);
  const r=E.analyze({roster,files:same.files});
  eq(r.people[0].state,'check');eq(r.people[5].state,'repair');eq(r.people[5].reason,'空文件');
  const name='一组/云 舒.txt';
  const ascii=await read(make([{name:'File A.pdf',flags:0,comment:'entry notes'}]));
  eq(ascii.unmarked,0);
  const maybe=await read(make([{name,flags:0}]));
  eq(maybe.unmarked,1);eq(maybe.files[0].name,'云 舒.txt');
  const marked=await read(make([{name,flags:0,extra:unicodePath(name,name)}]));
  eq(marked.unmarked,0);
  eq((await read(make([{name:'empty',method:8,body:'',descriptor:12}]))).files[0].size,0);
  eq((await read(make([{name:'内层.zip',body:'not read'}]))).files[0].name,'内层.zip');
  eq((await read(make([{name:'=SUM(1,9).txt'}]))).files[0].name,'=SUM(1,9).txt');
  await bad([],'blank');
  await bad(['目录/','.DS_Store','__MACOSX/文件'],'blank');
  for(const odd of ['../a','/root','C:/tmp.txt','a\\b','a//b','a/./b','a/../b','a/．．/x','a／b',
    'a∕b','a\0b','a\tb','a\nb','a\u202eb','a\u2066b','a\u200bb','a\ufeffb','a\u2028b','a.',' a','a ','NUL.txt','A/CoM1.pdf','a:b','a<q>.txt','__MACOSX/../bad'])
    await bad(['ok',odd],'path');
  for(const pair of [['a','a'],['a','A'],['a','Ａ'],['a','a/'],['a','a/b'],['a/b','a'],['a/b','A/c'],
    ['e\u0301','é'],['d/','d/'],['a/b.txt','a/B.TXT'],['.hidden','.hidden']])
    await bad(pair,'conflict');
  for(const attr of [0xa1ff0000,0x21ff0000,0x41ed0010,0x400,8])await bad(['ok',{name:'link',attr}],'kind');
  for(const flags of [1,0x40,0x2000])await bad(['ok',{name:'b.txt',flags}],'protected');
  await bad(['a',{name:'b.txt',method:99}],'protected');
  await bad(['a',{name:'b.txt',method:12}],'method');
  await bad(['a',{name:'b.txt',flags:0x10}],'method');
  await bad(['a',{name:'b/',body:'x'}],'damaged');
  await bad([{name:Buffer.from([0xff,0xfe,0x41]),flags:0}],'encoding');
  await bad([{name:Buffer.from([0xd6,0xd0,0xce,0xc4,0x2e,0x70]),flags:0}],'encoding');
  await bad(['bad\ufffd.txt'],'encoding');
  await bad(['锟斤拷.pdf'],'encoding');
  await bad([{name,extra:unicodePath(name,'张三.txt')}],'conflict');
  await bad([{name,localExtra:unicodePath(name,'张三.txt')}],'conflict');
  await bad([{name,extra:unicodePath('other',name)}],'encoding');
  await bad([{name,extra:field(1,Buffer.alloc(0))}],'split');
  await bad([{name,localExtra:field(0x9901,Buffer.alloc(0))}],'protected');
  await bad([{name,extra:field(0x756e,Buffer.alloc(0))}],'kind');
  await bad([{name,extra:Buffer.alloc(3)}],'damaged');
  await bad([{name,localExtra:Buffer.from([1,1,2,0])}],'damaged');
  await bad(['a/'.repeat(32)+'b.txt'],'metadata');
  await bad(['a'.repeat(1025)],'metadata');
  await reject(()=>Z.read({name:'a.rar',size:120}),'type');
  await reject(()=>Z.read({name:'n.zip',size:Z.limits.file+1}),'size');
  await reject(()=>Z.read({name:'n.zip',size:9}),'damaged');
  await reject(()=>Z.read({name:'n.zip',size:400,slice(){return new Blob(['x'])}}),'io');
  await reject(()=>Z.read({name:'n.zip',size:400,slice(){throw Error('denied')}}),'io');
  await reject(()=>read(make(),{capacity:3}),'capacity');
  await reject(()=>read(make(),{capacity:0}),'capacity');
  eq((await read(make(),{capacity:4})).files.length,4);
  const corrupt=async(fn,code='damaged')=>{
    const z=make();fn(z.bytes,z.headers,z.offsets,z.end,z.spans);await reject(()=>read(z),code);
  };
  await corrupt((b,c,h,end)=>b[end]=0,'end');
  await corrupt((b,c,h,end)=>b.writeUInt16LE(1,end+4),'split');
  await corrupt((b,c,h,end)=>{b.writeUInt16LE(10001,end+8);b.writeUInt16LE(10001,end+10)},'count');
  await corrupt((b,c,h,end)=>b.writeUInt32LE(0xffffffff,end+16),'split');
  await corrupt((b,c,h,end)=>b.writeUInt32LE(Z.limits.center+1,end+12),'metadata');
  await corrupt((b,c,h,end)=>b.writeUInt32LE(c[0]-1,end+16));
  await corrupt((b,c,h,end)=>b.writeUInt32LE(end-c[0]-1,end+12));
  await corrupt((b,c)=>b[c[3]]=0);
  await corrupt((b,c)=>b.writeUInt16LE(1,c[2]+34),'split');
  await corrupt((b,c)=>b.writeUInt32LE(0,c[3]+42));
  await corrupt((b,c)=>b.writeUInt32LE(1,c[0]+42));
  await corrupt((b,c)=>b.writeUInt32LE(Z.limits.entry+1,c[2]+24),'large');
  await corrupt((b,c)=>{for(const i of [1,3])b.writeUInt32LE(Z.limits.entry,c[i]+24)},'large');
  await corrupt((b,c)=>b.writeUInt32LE(0xffffffff,c[1]+20),'split');
  await corrupt((b,c)=>b.writeUInt32LE(1,c[0]+20));
  await corrupt((b,c)=>b.writeUInt16LE(1600,c[3]+32));
  await corrupt((b,c,h)=>b[h[2]]=0);
  await corrupt((b,c,h)=>b[h[3]+6]|=1,'protected');
  for(const offset of [4,6,8,14,18,22,26,28,30])await corrupt((b,c,h)=>b[h[2]+offset]^=2);
  for(const index of [1,3])await corrupt((b,c,h,e,spans)=>b[spans[index][1]]^=1);
  await corrupt((b,c,h)=>b[h[1]+14]=111);
  await corrupt((b,c,h)=>b[h[2]-1]^=1);
  await corrupt((b,c,h)=>b[c[0]-1]^=1);
  const partial=make();
  await reject(()=>read({...partial,bytes:partial.bytes.subarray(0,-8)}),'end');
  const signal=new AbortController();signal.abort();
  await reject(()=>read(make(),{signal:signal.signal}),'cancel');
  const during=new AbortController();
  await reject(()=>Z.read(guarded(make(),()=>during.abort()),{signal:during.signal}),'cancel');
  const stop=new AbortController();
  await reject(()=>read(make(Array.from({length:32},(_,i)=>i+'.pdf')),{signal:stop.signal,progress(){stop.abort()}}),'cancel');
  const many=Array.from({length:5000},(_,i)=>'组/'+i+'.txt');
  eq((await read(make(many))).files.length,5000);
  await bad(many.concat('last.txt'),'capacity');
  eq(overlap,0);
  const sha256=createHash('sha256').update(JSON.stringify(transcript)).digest('hex');
  console.log(JSON.stringify({suite:'shouqi-zip',checks,refusals,reads,bodyReads:overlap,files:5000,
    before:[2,2,8],after:[4,0,8],undo:[2,2,8],sha256}));
}
run().catch(e=>{console.error(e);process.exitCode=1});
