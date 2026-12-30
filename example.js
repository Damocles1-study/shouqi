// node example.js
// A local CommonJS caller. No server, filesystem scan, file reads or clipboard.
'use strict';
const Receipt=require('./engine.js');

/**
 * Summarize a batch for another local UI. Return only counts and opaque row
 * numbers by default. For real names, filenames or a CSV use Receipt directly.
 */
function reviewBatch(input){
  const result=Receipt.analyze(input);
  const issues=result.issues.map(({line,reason})=>({line,reason}));
  const todo=result.people.filter(p=>p.state!=='ok')
    .map(({line,state,next})=>({line,state,next}));
  const unresolved=result.unmatched.map(({k,candidates,reason})=>({k,candidates,reason}));
  return {counts:result.counts,issues,todo,unresolved};
}

function example(){
  // Both duplicate versions are kept until the user chooses which to ignore.
  const batch={
    roster:'学号\t姓名\n001\t陈小雨\n002\t罗希\n003\t唐雪\n004\t林舟\n005\t林舟\n006\t莫晴',
    allow:'pdf docx',
    files:[
      {name:'001_陈小雨.pdf',size:21033},
      {name:'最后一稿.pdf',size:20651},
      {name:'003_唐雪.pdf',size:7168},
      {name:'003_唐雪(1).pdf',size:8092},
      {name:'林舟.pdf',size:32768},
      {name:'005_林舟.txt',size:1234}
    ]
  };
  const before=reviewBatch(batch);
  // Synthetic confirmations only. Never infer these choices in a real batch.
  // File indexes start at 0. Roster lines start at 1 and include the header.
  const decisions={1:3,2:'ignore',4:5};
  const after=reviewBatch({...batch,overrides:decisions});
  const checked=Receipt.analyze({...batch,overrides:decisions});
  const reminder=Receipt.message(checked,{mask:true,groups:['missing','repair']});
  const csv=Receipt.csv(checked);
  const assert=require('node:assert/strict');
  assert.deepEqual(before.counts,{ok:1,check:3,repair:0,missing:2});
  assert.deepEqual(before.unresolved.map(f=>[f.k,f.candidates]),[[1,[]],[4,[5,6]]]);
  assert.deepEqual(after.counts,{ok:4,check:0,repair:1,missing:1});
  assert.deepEqual(after.todo.map(p=>p.line),[6,7]);
  assert.equal(checked.records[1].owner,3);
  assert.equal(checked.records[2].ignored,true);
  assert.equal(checked.records[4].owner,5);
  assert.doesNotMatch(reminder,/\d|\.pdf|\.txt|林舟|莫晴/);
  assert.ok(csv.startsWith('\ufeff')&&csv.includes("\"'001\""));
  assert.deepEqual(reviewBatch(batch),before); // undo by reusing the immutable inputs
  return {before,after,reminder};
}

module.exports={reviewBatch,example};
if(require.main===module){
  const {before,after,reminder}=example();
  console.log('人工核对前',before.counts);
  console.log('人工核对后',after.counts);
  console.log(reminder);
}
