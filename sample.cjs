'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const E=require('./engine.js'),Z=require('./zip.js'),fixtures=require('./zip-fixtures.cjs');
const base=path.join(__dirname,'示例');
const roster=fs.readFileSync(path.join(base,'名单.tsv'),'utf8');
assert.equal(roster,fixtures.roster);
const files=fixtures.four.map(name=>{
  const stat=fs.lstatSync(path.join(base,'收到的文件',name));
  assert.ok(stat.isFile()&&stat.size===53);return {name,size:stat.size};
});
function verify(list){
  const input={roster,files:list},first=E.analyze(input);
  assert.deepEqual(first.counts,{ok:2,missing:8,repair:0,check:2});
  assert.equal(first.unmatched.length,1);
  const unknown=first.unmatched[0];
  assert.equal(unknown.name,'叶青.txt');
  const target=first.people.find(p=>p.id==='0009');
  assert.equal(target.name,'叶青');
  const reviewed=E.analyze({...input,overrides:{[unknown.k]:target.line}});
  assert.deepEqual(reviewed.counts,{ok:4,missing:8,repair:0,check:0});
  assert.deepEqual(E.analyze(input).counts,first.counts);
  return [E.csv(first),E.csv(reviewed)];
}
async function read(name){
  const p=path.join(base,name);
  assert.ok(fs.lstatSync(p).isFile());
  const blob=await fs.openAsBlob(p);
  return Z.read({name,size:blob.size,slice:(a,b)=>blob.slice(a,b)});
}
(async()=>{
  const zip=await read('收到的文件.zip');
  assert.deepEqual(zip.files.map(({name,size})=>({name,size})),files);
  const expected=verify(files);
  for(const list of [[...files].reverse(),zip.files,[...zip.files].reverse()])assert.deepEqual(verify(list),expected);
  await assert.rejects(()=>read('反例-只有系统文件.zip'),e=>e.code==='blank');
  console.log('目录和 ZIP 两种顺序的初判与复核 CSV 一致。2 已对上、2 待核、8 缺交，确认 0009 后 4 已对上，撤销后还原。拒收只有系统文件的 ZIP。');
})().catch(e=>{console.error(e);process.exitCode=1});
