/* 收齐 · pure local rules. No file handles, browser state or I/O. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.Receipt=api;
})(globalThis,()=>{
  'use strict';
  const limits=Object.freeze({people:2000,roster:200000,files:5000,filename:1024});
  const labels=Object.freeze({missing:'缺交',repair:'需补交',check:'待核对',ok:'已对上'});
  const hidden=/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
  const clean=s=>String(s??'').trim().normalize('NFKC').replace(/ +/g,' ');
  const fold=s=>clean(s).toLowerCase();
  const ID=/^(?=.{1,48}$)(?=.*[0-9])[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
  const num=x=>clean(x).replace(/^'/,'');
  const letter=c=>!!c&&/\p{L}/u.test(c);
  const CJK=/^\p{Script=Han}{2,4}$/u;
  // Only whole, conventional labels may accompany a number on its own. Limiting
  // a possible name to 2–4 characters misses names joined to 作业 or 实验报告.
  const fileLabels=new Set((
    '作业 实验 实验报告 报告 论文 附件 文件 终稿 定稿 初稿 修订版 副本 重传 补交 提交 任务书 文档 表格 截图 照片 答卷 练习 练习册 简历 '+
    'hw lab assignment coursework homework final draft report paper test work presentation project task copy rev '+
    'submission submit document doc pdf docx ppt pptx file version new old group team class student id zip'
  ).split(' '));
  // A period is also a common separator between ID and name. Keep an unknown
  // ending in the match unless the user explicitly listed it as a file format.
  const extensions=new Set((
    'doc docx docm odt rtf txt pdf md xls xlsx xlsm csv tsv ods ppt pptx pptm odp key pages numbers wps et dps '+
    'png jpg jpeg heif heic bmp webp tif tiff gif svg psd ai eps dwg dxf cad mp3 wav flac m4a mp4 mov webm avi mkv '+
    'zip rar 7z tar gz bz2 xz tgz bin dat tex py java c cpp h cs js ts ipynb html css json sql mat m r exe'
  ).split(' '));
  const scientific=x=>/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(x);
  const validID=x=>ID.test(num(x))&&!scientific(num(x));
  const head=x=>fold(x).replace(/[\s_-]/gu,'');
  const nameHeads=new Set(['姓名','名字','学生姓名','成员姓名','员工姓名','组员姓名','学生名字','name','fullname','studentname']);
  const idHeads=new Set(['学号','工号','编号','员工号','学生编号','成员编号','id','studentid','studentno','员工编号','学号/工号','工号/学号']);
  const push=(map,k,v)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(v)};
  function splitLine(row){
    if(row.includes('\t'))return row.split('\t').map(clean);
    if(/[,，;；|]/.test(row)){
      const cells=[];let s='',quote=false;
      for(let i=0;i<row.length;i++){
        const c=row[i];
        if(c==='"'&&(quote||!s.trim())){
          if(quote&&row[i+1]==='"'){s+='"';i++}else quote=!quote;
        }else if(!quote&&/[,，;；|]/.test(c)){cells.push(clean(s));s=''}
        else s+=c;
      }
      if(quote)return [];
      cells.push(clean(s));return cells;
    }
    const normal=clean(row), words=normal.split(/\s+/);
    if(words.length<2){
      const merged=/^(\d{2,48})([\p{Script=Han}·]{1,50})$/u.exec(normal)||/^([\p{Script=Han}·]{1,50})(\d{2,48})$/u.exec(normal);
      return merged?merged.slice(1):[normal];
    }
    if(validID(words[0])||scientific(words[0]))return [words.shift(),words.join(' ')];
    if(validID(words[words.length-1])||scientific(words[words.length-1]))return [words.pop(),words.join(' ')];
    if(words.some(w=>idHeads.has(head(w))||nameHeads.has(head(w))))return words;
    if(words.length===2&&words.every(w=>CJK.test(w)))return words;
    return [normal];
  }
  function parseRoster(input){
    const raw=String(input??'');
    if(raw.length>limits.roster)throw Error('名单超过 20 万字符，请分批核对。');
    const people=[],issues=[],names=new Map(),ids=new Map();
    let columns=null,total=0;
    const lines=raw.replace(/^\ufeff/,'').split(/\r\n?|\n/);
    for(let i=0;i<lines.length;i++){
      const source=lines[i];if(!source.trim())continue;
      const line=i+1,cells=splitLine(source),fail=reason=>issues.push({line,reason,source});
      if(!total&&!columns){
        const n=cells.findIndex(c=>nameHeads.has(head(c))),id=cells.findIndex(c=>idHeads.has(head(c)));
        if(n>=0&&(id>=0||cells.length===1||cells.length>1&&source.includes('\t'))){
          columns={n,id,spaced:!source.includes('\t')&&!/[,，;；|]/.test(source)};
          continue;
        }
      }
      if(++total>limits.people)throw Error('每批最多 2,000 人，请拆成几批。');
      if(!cells.length){fail('引号没有配对');continue}
      let name='',id='';
      if(columns&&!columns.spaced){
        name=cells[columns.n]||'';id=columns.id<0?'':cells[columns.id]||'';
      }else{
        const nonempty=cells.filter(Boolean);
        if(nonempty.length===1)name=nonempty[0];
        else if(nonempty.length===2){
          const [a,b]=nonempty;
          if(validID(a)||scientific(a)){id=a;name=b}
          else if(validID(b)||scientific(b)){id=b;name=a}
          else{fail('请把姓名和可选的编号分为两列');continue}
        }else{fail('多列名单请在首行标明姓名、学号');continue}
      }
      id=num(id);name=clean(name);
      if(!name||validID(name)||scientific(name)){fail('请补姓名，纯编号不能当姓名');continue}
      if(name.length>80||hidden.test(name)){fail('姓名过长或含隐藏字符');continue}
      if(id&&!validID(id)){fail('编号需保留原文，支持数字、字母和连字符');continue}
      const p={key:line,line,id,name,n:fold(name),code:fold(id),flags:[],files:[],doubts:[]};
      people.push(p);push(names,p.n,p);if(id)push(ids,p.code,p);
    }
    for(const p of people){
      p.sameName=names.get(p.n).length>1;
      if(p.code&&ids.get(p.code).length>1)p.flags.push('名单编号重复');
      if(!p.code&&names.get(p.n).filter(x=>!x.code).length>1)p.flags.push('同名且都没有编号');
    }
    return {people,issues,names,ids};
  }
  function formats(input){
    const a=fold(input).split(/[\s,;、|/]+/).filter(Boolean).map(t=>t.replace(/^\*?\./,''));
    if(a.length>32||a.some(s=>s.length>24||!/^[a-z0-9]+(?:\.[a-z0-9]+)*$/.test(s)))
      throw Error('格式只填扩展名，用空格或逗号分开，例如 pdf docx。');
    return Array.from(new Set(a));
  }
  function fileRecord(name,size){
    let value=String(name??'').trim();
    if(value.startsWith('"')&&value.endsWith('"'))value=value.slice(1,-1);
    const plain=value.split(/[\\/]/).pop().trim();
    if(!plain||plain.length>limits.filename)throw Error('文件名为空或过长，请检查后再加。');
    return {name:plain,size:Number.isSafeInteger(size)&&size>=0?size:null};
  }
  function namesFromText(text){
    const rows=[];
    const source=String(text??'');
    if(source.length>5250000)throw Error('粘贴内容过长。');
    for(const m of source.matchAll(/[^\r\n]+/g)){
      if(!m[0].trim())continue;
      if(rows.length>=limits.files)throw Error('每批最多 5,000 份文件，请分批核对。');
      rows.push(fileRecord(m[0]));
    }
    return rows;
  }
  function index(roster){
    const heads=new Map(),composite=new Map(),zeroes=new Map();
    // Prefixes follow the same UTF-16 offsets as startsWith/slice below.
    for(const name of roster.names.keys()){
      let branch=heads;
      for(let i=0;i<name.length;i++){
        const c=name[i];
        if(!branch.has(c))branch.set(c,new Map());
        branch=branch.get(c);
      }
      branch.set(null,name);
    }
    for(const code of roster.ids.keys()){
      if(code.includes('-'))push(composite,code.split('-')[0],code);
      if(/^\d+$/.test(code)){
        push(zeroes,code.replace(/^0+(?=\d)/,''),code);
      }
    }
    return {...roster,heads,composite,zeroes};
  }
  function detect(stem,ix){
    const ids=new Set(),hits=new Set(),weak=new Set(),uncertain=new Set(),extra=[];
    const tokenized=stem.replace(/[（(\[]\s*(\d{1,2})\s*[）)\]]$/u,(whole,word,start)=>
      start&&!ix.ids.has(word)?' ':whole).replace(/(?:^|[ ._-])((?:v|ver|version|副本|重传|第)\s*\d{1,3}(?:次|版)?)(?=$|[ ._-])/gi,
        (whole,token)=>ix.ids.has(token)?whole:' ');
    const used=new Set();
    for(const m of tokenized.matchAll(/[a-z0-9]+/g)){
      const word=m[0],start=m.index;
      for(const compound of ix.composite.get(word)||[]){
        if(tokenized.startsWith(compound,start)&&!/[a-z0-9]/.test(tokenized[start+compound.length]||'')){
          ids.add(compound);
          for(let k=start;k<start+compound.length;k++)used.add(k);
        }
      }
      if(ix.ids.has(word)){ids.add(word);continue}
      if(used.has(start)||!/\d/.test(word))continue;
      if(/^\d+$/.test(word)){
        const zero=ix.zeroes.get(word.replace(/^0+(?=\d)/,''));
        if(zero)for(const id of zero)for(const p of ix.ids.get(id))uncertain.add(p.key);
        extra.push(word);
      }else extra.push(word);
    }
    // A short name embedded inside a longer letter sequence is not an exact name.
    const ranges=[];
    for(let i=0;i<stem.length;i++){
      let branch=ix.heads;
      for(let j=i;j<stem.length;j++){
        branch=branch.get(stem[j]);
        if(!branch)break;
        const n=branch.get(null);
        if(!n)continue;
        const end=j+1,after=stem.slice(end);
        const suffix=/^(?:的)?(?:作业|实验报告|报告|论文|补交|重传|终稿|定稿|初稿|第\d+次)(?:$|[^a-z\p{L}])/u.test(after);
        const exact=!letter(stem[i-1])&&(!letter(stem[end])||suffix);
        ranges.push({n,i,end,exact});
      }
    }
    let covered=-1;
    const matches=new Map();
    for(const r of ranges.sort((a,b)=>a.i-b.i||b.end-a.end)){
      if(covered>=r.end)continue;
      if(r.exact)covered=r.end;
      matches.set(r.n,matches.get(r.n)||r.exact);
    }
    // A single name with no number has one ordered candidate list for this
    // whole batch, including different filenames and archive directories.
    if(ix.shared&&matches.size===1&&!ids.size&&!extra.length&&!uncertain.size){
      const [n,exact]=matches.entries().next().value,group=ix.names.get(n);
      if(group.length>1){
        if(!ix.shared.has(n))ix.shared.set(n,Object.freeze(group.map(p=>p.key)));
        return {owner:null,candidates:ix.shared.get(n),reason:exact?'同名，缺少可区分的编号':'姓名边界不清'};
      }
    }
    let exactNames=0;
    for(const [n,exact] of matches){
      if(exact)exactNames++;
      for(const p of ix.names.get(n))(exact?hits:weak).add(p.key);
    }
    const idRows=new Set();
    for(const code of ids)for(const p of ix.ids.get(code))idRows.add(p.key);
    const everyone=()=>Array.from(new Set([...idRows,...hits,...weak,...uncertain]));
    const conflict=reason=>({owner:null,candidates:everyone(),reason});
    const match=(owner,reason)=>({owner,candidates:[],reason});
    if(ids.size>1)return conflict('出现多个名单编号');
    if(idRows.size>1)return conflict('名单中编号重复');
    if(uncertain.size)return conflict('编号可能少了或多了前导零');
    if(!ix.ids.size&&new Set(extra).size>1&&(hits.size||weak.size))return conflict('出现多个可疑编号');
    if(extra.length&&ix.ids.size&&(ids.size||hits.size||weak.size))return conflict('还有无法确认的编号');
    if(idRows.size){
      const owner=[...idRows][0];
      if((hits.size&&!hits.has(owner))||(weak.size&&!weak.has(owner)))return conflict('姓名与编号不一致');
      if(exactNames>1)return conflict('出现多个人名');
      if(weak.size)return conflict('姓名边界不清');
      if(!hits.size){
        const spare=tokenized.replace([...ids][0],' ');
        const words=spare.match(/[\p{L}\p{M}]+/gu)||[];
        if(words.some(word=>!fileLabels.has(word)))
          return conflict('请核对编号旁的人名');
      }
      return match(owner,hits.size?'编号和姓名相符':'编号相符');
    }
    if(hits.size===1&&!weak.size)return match([...hits][0],'唯一姓名相符');
    if(hits.size>1){
      const same=exactNames===1;
      return conflict(same?'同名，缺少可区分的编号':'出现多个人名');
    }
    if(weak.size)return conflict('姓名边界不清');
    return conflict(extra.length?'编号不在名单中':'没有匹配到姓名或编号');
  }
  function isTemporary(name){
    return /^(?:~\$|\.~lock\.|\._|\.ds_store$|thumbs\.db$|desktop\.ini$)|(?:\.tmp|\.temp|\.part|\.crdownload|\.download|~)$/i.test(fold(name));
  }
  function inspect(file,k,ix,allow,manual){
    const {name,size}=file,normalized=fold(name),dot=normalized.lastIndexOf('.');
    const format=allow.find(ext=>normalized.length>ext.length+1&&normalized.endsWith('.'+ext));
    const stem=format?normalized.slice(0,-format.length-1):
      dot>0&&extensions.has(normalized.slice(dot+1))?normalized.slice(0,dot):normalized;
    const temporary=isTemporary(name);
    const repeat=/(?:\(\d{1,4}\)|副本|重传|补交|修订|(?:^|[ ._-])v\d+(?:$|[ ._-]))/i.test(stem);
    const fail=[];
    if(size===0)fail.push('空文件');
    if(hidden.test(name))fail.push('文件名含隐藏字符');
    if(allow.length&&!format)
      fail.push(dot<1||dot===normalized.length-1?'缺少扩展名':'格式不符');
    let assignment;
    if(temporary||manual==='ignore')
      assignment={owner:null,candidates:[],reason:temporary?'临时或系统文件':'手动忽略'};
    else if(Number.isInteger(manual)&&ix.rows.has(manual))
      assignment={owner:manual,candidates:[],reason:'手动关联'};
    else if(ix.memo?.has(stem))assignment=ix.memo.get(stem);
    else{
      assignment=detect(stem,ix);
      // Only detection depends solely on the normalized stem. Never cache
      // size, extension failures, manual choices or the original file index.
      if(ix.memo&&assignment.candidates.length>1){
        ix.memo.set(stem,assignment);
        ix.lists.add(assignment.candidates);
      }
    }
    return {k,name,size,temporary,repeat,fail,ignored:temporary||manual==='ignore',manual:manual!==undefined,...assignment};
  }
  function analyze({roster='',files=[],allow='',overrides={}},{compact=false}={}){
    if(files.length>limits.files)throw Error('每批最多 5,000 个文件，请分批核对。');
    const ix=index(parseRoster(roster)),accepted=formats(allow),rows=new Map(ix.people.map(p=>[p.key,p]));
    ix.rows=rows;
    if(compact){ix.shared=new Map();ix.memo=new Map();ix.lists=new Set()}
    if(!Array.isArray(files)||!overrides||typeof overrides!=='object')throw Error('文件清单或手动归属无效。');
    for(const [k,value] of Object.entries(overrides)){
      if(!/^(?:0|[1-9]\d*)$/.test(k)||+k>=files.length||value!=='ignore'&&!rows.has(value))
        throw Error('手动归属与当前名单或文件不一致，请重新核对。');
    }
    const records=files.map((file,k)=>{
      const meta=typeof file==='string'?fileRecord(file):fileRecord(file.name,file.size);
      return inspect(meta,k,ix,accepted,Object.prototype.hasOwnProperty.call(overrides,k)?overrides[k]:undefined);
    });
    const unmatched=[],ignored=[],groups=new Map();
    for(const f of records){
      if(f.ignored){ignored.push(f);continue}
      if(f.owner!==null)rows.get(f.owner).files.push(f);
      else{
        unmatched.push(f);
        if(compact&&ix.lists.has(f.candidates))push(groups,f.candidates,f);
        else for(const key of f.candidates)rows.get(key).doubts.push(f);
      }
    }
    if(groups.size){
      // Each distinct multi-person list is expanded once. Combine repeated
      // group memberships by their full file sequence, preserving input order.
      const memberships=new Map(),merged=new Map();
      for(const [keys,batch] of groups){
        Object.freeze(keys);Object.freeze(batch);
        for(const key of keys)push(memberships,key,batch);
      }
      for(const [key,batches] of memberships){
        const p=rows.get(key);
        if(batches.length===1&&!p.doubts.length){p.doubts=batches[0];continue}
        // Each file belongs to exactly one batch, so first indices are unique.
        const label=batches.map(b=>b[0].k).join(',')+'|'+p.doubts.map(f=>f.k).join(',');
        if(!merged.has(label)){
          const ordered=p.doubts.concat(...batches).sort((a,b)=>a.k-b.k);
          merged.set(label,Object.freeze(ordered));
        }
        p.doubts=merged.get(label);
      }
    }
    const counts={missing:0,repair:0,check:0,ok:0};
    for(const p of ix.people){
      const reasons=[...p.flags],good=p.files.filter(f=>!f.fail.length);
      if(p.doubts.length)reasons.push('有 '+p.doubts.length+' 份归属不明');
      if(p.files.length>1)reasons.push('重复 '+p.files.length+' 份'+(p.files.some(f=>f.repeat)?'，可能有重传':''));
      if(reasons.length){
        p.state='check';p.reason=reasons.join(' · ');
        p.next=p.flags.length?'先修正名单':p.doubts.length?'核对文件归属':'确认要保留的版本';
      }else if(!p.files.length){
        p.state='missing';p.reason='没有对应文件';p.next='确认是否已交';
      }else if(!good.length){
        p.state='repair';p.reason=p.files[0].fail.join(' · ');
        p.next=p.files[0].fail.some(t=>t.includes('格式')||t.includes('扩展名'))?'请按指定格式补交':'请补交可用文件';
      }else{
        p.state='ok';p.reason=good[0].reason;p.next=good[0].size===null?'另查大小和内容':'另查文件内容';
      }
      counts[p.state]++;
    }
    return {people:ix.people,issues:ix.issues,rows,records,unmatched,ignored,counts,accepted};
  }
  function displayName(p,mask){
    const units=Array.from(p.name.replace(/[\p{Number}\u0000-\u001f\u007f-\u009f\p{Cf}]/gu,'').trim());
    if(!units.length)return '同学';
    if(!mask)return units.join('');
    if(units.length===1)return '＊';
    return units[0]+'＊'+(units.length>=3?units[units.length-1]:'');
  }
  function message(result,{groups=['missing','repair'],mask=true,omit=[]}={}){
    if(!result.records.some(f=>f.owner!==null))return '';
    const skip=new Set(omit),seen=new Map(),sections=[];
    for(const p of result.people){
      const n=displayName(p,mask);seen.set(n,(seen.get(n)||0)+1);
    }
    const heads={missing:'暂未对上，请确认是否已交',repair:'文件需要补交，请检查格式和大小',check:'归属或版本待核，请私聊确认'};
    let ambiguous=false;
    for(const state of Object.keys(heads)){
      if(!groups.includes(state))continue;
      const list=[];
      for(const p of result.people){
        if(p.state!==state||skip.has(p.key))continue;
        const n=displayName(p,mask);if(seen.get(n)>1)ambiguous=true;
        list.push(n);
      }
      if(list.length)sections.push(heads[state]+'\n'+list.join('、'));
    }
    if(!sections.length)return '';
    return sections.join('\n\n')+'\n\n'+(ambiguous?'有重名或简称相同，请私聊核对。':'')+'已经提交的同学请告诉我，方便核对。谢谢！';
  }
  function cell(value,forceText=false){
    let s=String(value??'');
    const control=/^[\t\r\n]/.test(s);
    s=s.replace(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/gu,' ');
    const suspicious=/^\s*[=+@-]/u.test(s.normalize('NFKC'))||control;
    if(s&&(forceText||suspicious))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  function csv(result){
    const lines=[];
    const add=fields=>lines.push(fields.map((v,k)=>cell(v,k===2&&lines.length>0)).join(','));
    add(['名单行','姓名','编号','状态','文件名','字节数','判定依据','下一步']);
    for(const p of result.people){
      for(const f of p.files.length?p.files:[null]){
        const reason=[p.reason,...(f?[f.reason,...f.fail]:[])];
        add([p.line,p.name,p.id,labels[p.state],f?.name||'',f?(f.size??'未知'):'',Array.from(new Set(reason)).join(' · '),p.next]);
      }
    }
    for(const f of [...result.unmatched,...result.ignored]){
      add(['','','',f.ignored?'已忽略':'待认领',f.name,f.size??'未知',[f.reason,...f.fail].join(' · '),f.ignored?'不计作提交':'人工确认归属']);
    }
    for(const issue of result.issues)add([issue.line,'','','名单需修正','','',issue.reason,'请核对原始名单']);
    return '\ufeff'+lines.join('\r\n')+'\r\n';
  }
  return Object.freeze({limits,labels,parseRoster,formats,fileRecord,namesFromText,isTemporary,analyze,message,csv});
});
