/*
 * Shared ZIP directory validation for a selected submission bundle and OOXML.
 * read() has only a range reader. It never requests the bytes of an entry.
 * workbook() is a separate path for an explicitly selected in-memory .xlsx.
 */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ReceiptZip=api;
})(globalThis,()=>{
  'use strict';
  const MiB=1024*1024;
  const limits=Object.freeze({file:1024*MiB,entry:1024*MiB,total:2048*MiB,entries:10000,
    center:4*MiB,local:8*MiB,path:1024,depth:32,files:5000});
  const messages={
    damaged:'ZIP 目录损坏，或目录与文件头不一致。请重新打包。',
    end:'没有找到完整的 ZIP 结尾。请检查文件是否完整，并去掉压缩包注释后重试。',
    type:'请选择一个普通的 .zip 文件。',
    size:'ZIP 超过 1 GiB，请拆成较小的包。',
    large:'包内单份上限 1 GiB，合计上限 2 GiB。请分包核对。',
    count:'ZIP 中的文件和目录合计超过 10,000 项，请分包核对。',
    metadata:'ZIP 的目录或文件头过大，请缩短路径或分包核对。',
    capacity:'加入后会超过每批 5,000 份。请拆包，或另开一批。',
    protected:'ZIP 含加密内容，请提供未加密的副本。',
    split:'暂不支持分卷或 ZIP64，请重新打成单个普通 ZIP。',
    method:'不支持这种 ZIP 格式。请使用普通存储或 Deflate 压缩。',
    encoding:'文件名编码无法确认。请核对中文名称，用 UTF-8 重新打包。',
    path:'包内有异常路径或不可见字符。请检查目录名、文件名后重新打包。',
    conflict:'包内路径重复或冲突。请检查同一目录中的重名、大小写以及文件夹名。',
    kind:'包内有链接或特殊文件。请只打包普通文件和文件夹。',
    blank:'没有可核对的文件。请检查是否为空包，或只含目录、隐藏项和系统文件。',
    io:'无法读完 ZIP 目录。请检查文件是否仍在本机，再重新选择。',
    cancel:'已取消读取。'
  };
  class ZipError extends Error {
    constructor(code){super(messages[code]);this.name='ZipError';this.code=code}
  }
  function check(value,code='damaged'){if(!value)throw new ZipError(code)}
  function view(bytes){
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return {u16:i=>d.getUint16(i,true),u32:i=>d.getUint32(i,true)};
  }
  const table=Uint32Array.from({length:256},(_,i)=>{
    for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  function crc32(bytes){
    let value=0xffffffff;
    for(const b of bytes)value=table[(value^b)&255]^(value>>>8);
    return (value^0xffffffff)>>>0;
  }
  // Keep a BOM visible to the validation below. Never substitute invalid sequences.
  const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  function decode(bytes){
    try{return utf8.decode(bytes)}catch{throw new ZipError('encoding')}
  }
  function extras(bytes,raw,name){
    const {u16,u32}=view(bytes);
    const seen=new Set();
    let pos=0;
    while(pos<bytes.length){
      check(pos+4<=bytes.length);
      const tag=u16(pos),len=u16(pos+2);pos+=4;
      check(pos+len<=bytes.length&&!seen.has(tag));seen.add(tag);
      check(tag!==1,'split');
      check(![0x9901,0x0017,0x0018,0x0019,0x9101].includes(tag),'protected');
      // ASi Unix and the Unix variable link field can define a second entry type.
      check(tag!==0x756e&&!(tag===0x000d&&len>12),'kind');
      if(tag===0x7075){
        check(len>=6&&bytes[pos]===1&&u32(pos+1)===crc32(raw),'encoding');
        check(decode(bytes.subarray(pos+5,pos+len))===name,'conflict');
      }
      pos+=len;
    }
    return seen.has(0x7075);
  }
  function footer(bytes,offset,policy){
    const {u16,u32}=view(bytes);
    check(bytes.length>=22&&u32(0)===0x06054b50&&22+u16(20)===bytes.length,'end');
    const count=u16(10),length=u32(12),start=u32(16);
    check(!u32(4)&&count===u16(8)&&count!==0xffff&&start!==0xffffffff&&length!==0xffffffff,'split');
    check(count,'blank');
    check(count<=policy.entries,'count');
    check(length<=policy.center,'metadata');
    check(start>=31&&length>=count*47&&start+length===offset);
    return {count,length,start};
  }
  function pathParts(name,policy){
    check(!name.includes('\ufffd')&&!name.includes('锟斤拷'),'encoding');
    const folder=name.endsWith('/');
    const parts=(folder?name.slice(0,-1):name).split('/');
    check(parts.length<=policy.depth,'metadata');
    for(const part of parts){
      const value=part.normalize('NFKC');
      check(value.length&&value.length<=255&&value===value.trim()&&!value.endsWith('.')&&
        !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u2215\u2044\ufffd\\/:*?"<>|]/u.test(value)&&
        !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value),'path');
    }
    return {parts,folder};
  }
  // Track implicit parent directories too. A case/width collision or a file
  // used as a directory must fail independently of record order.
  function register(tree,parts,folder,attr){
    let parent=tree;
    for(const [i,part] of parts.entries()){
      const key=part.normalize('NFKC').toUpperCase(),last=i===parts.length-1;
      const directory=!last||folder;
      let node=parent.get(key);
      if(!node){
        const hidden=key.startsWith('.')||['__MACOSX','THUMBS.DB','DESKTOP.INI'].includes(key);
        node={part,directory,hidden,children:new Map(),defined:false};
        parent.set(key,node);
      }
      check(node.part===part&&node.directory===directory&&(!last||!node.defined),'conflict');
      if(last){node.defined=true;node.hidden||=!!(attr&6)}
      parent=node.children;
    }
  }
  function hidden(tree,parts){
    let parent=tree;
    for(const part of parts){
      const node=parent.get(part.normalize('NFKC').toUpperCase());
      if(node.hidden)return true;
      parent=node.children;
    }
    return false;
  }
  function centrallyListed(bytes,end,policy,book){
    const {u16,u32}=view(bytes);
    const records=[],tree=new Map();
    let p=0,total=0;
    for(let i=0;i<end.count;i++){
      check(p+46<=bytes.length&&u32(p)===0x02014b50);
      const version=u16(p+6),flags=u16(p+8),method=u16(p+10);
      const crc=u32(p+16),packed=u32(p+20),size=u32(p+24),len=u16(p+28);
      const ext=u16(p+30),note=u16(p+32),attr=u32(p+38),local=u32(p+42);
      check(!u16(p+34)&&![packed,size,local].includes(0xffffffff),'split');
      check(!(flags&0x2041)&&method!==99,'protected');
      check(!(flags&~0x080e)&&(method===0||method===8)&&version<=20,'method');
      check(len&&len<=policy.path,'metadata');
      total+=size;
      check(size<=policy.entry&&total<=policy.total,'large');
      check((method===0?packed===size:packed>=2)&&(size||!crc));
      const pos=p+46,next=pos+len+ext+note;
      check(next<=bytes.length&&local+30+len+packed<=end.start);
      const raw=bytes.subarray(pos,pos+len),path=decode(raw);
      const marked=extras(bytes.subarray(pos+len,pos+len+ext),raw,path);
      const {parts,folder}=pathParts(path,policy);
      const type=(attr>>>16)&0xf000;
      check((!type||type===(folder?0x4000:0x8000))&&(!(attr&16)||folder)&&!(attr&0x408),'kind');
      check(!folder||!size);
      if(book){
        check(!/[%?#]/.test(path),'path');
        check(!/(?:^|\/)(?:vbaproject|vbadata|macrosheets|intlmacrosheets|activex|embeddings|externallinks|querytables|connections\.xml)|\.(?:bin|xls[mba]?|xlsx|xlam|zip)$/i.test(path),'kind');
      }
      register(tree,parts,folder,attr);
      const unmarked=!marked&&!(flags&0x0800)&&raw.some(b=>b>127);
      records.push({path,parts,folder,local,version,flags,method,crc,packed,size,raw,unmarked});
      p=next;
    }
    check(p===bytes.length);
    const ordered=[...records].sort((a,b)=>a.local-b.local);
    check(ordered[0].local===0);
    let meta=0;
    for(const [index,r] of ordered.entries()){
      r.stop=ordered[index+1]?.local??end.start;
      const overhead=r.stop-r.local-r.packed;
      check(overhead>=30+r.raw.length+(r.flags&8?12:0));
      meta+=overhead;check(meta<=policy.local,'metadata');
      r.hidden=hidden(tree,r.parts);
    }
    return records;
  }
  function localHeader(bytes,r){
    const {u16,u32}=view(bytes);
    check(bytes.length===30&&u32(0)===0x04034b50);
    check(!(u16(6)&0x2041),'protected');
    check(u16(4)===r.version&&u16(6)===r.flags&&u16(8)===r.method&&u16(26)===r.raw.length);
    for(const [offset,value] of [[14,r.crc],[18,r.packed],[22,r.size]])
      check(u32(offset)===value||((r.flags&8)&&!u32(offset)));
    const start=r.local+30+r.raw.length+u16(28);
    const tail=r.stop-start-r.packed;
    check(r.flags&8?(tail===12||tail===16):tail===0);
    return {start,tail};
  }
  function localName(bytes,r){
    check(r.raw.every((b,i)=>bytes[i]===b));
    extras(bytes.subarray(r.raw.length),r.raw,r.path);
  }
  function descriptor(bytes,r){
    const {u32}=view(bytes),p=bytes.length-12;
    check((!p||u32(0)===0x08074b50)&&u32(p)===r.crc&&u32(p+4)===r.packed&&u32(p+8)===r.size);
  }

  // Only the workbook importer gets an in-memory byte array and compressed data.
  function workbook(bytes,policy){
    const {u16,u32}=view(bytes);
    check(bytes.length>=22&&u32(0)===0x04034b50,'type');
    let offset=bytes.length-22;
    const min=Math.max(0,bytes.length-65557);
    while(offset>=min&&(u32(offset)!==0x06054b50||offset+22+u16(offset+20)!==bytes.length))offset--;
    check(offset>=min);
    const bounds={...policy,center:policy.file,local:policy.file,path:512,depth:32};
    const end=footer(bytes.subarray(offset),offset,bounds);
    const entries=new Map();
    for(const r of centrallyListed(bytes.subarray(end.start,offset),end,bounds,true)){
      const {start,tail}=localHeader(bytes.subarray(r.local,r.local+30),r);
      localName(bytes.subarray(r.local+30,start),r);
      if(tail)descriptor(bytes.subarray(r.stop-tail,r.stop),r);
      entries.set(r.path,{method:r.method,crc:r.crc,size:r.size,data:bytes.subarray(start,start+r.packed)});
    }
    return entries;
  }

  async function read(file,{signal,capacity=limits.files,progress}={}){
    const live=()=>check(!signal?.aborted,'cancel');
    live();
    check(file&&/\.zip$/i.test(file.name)&&Number.isSafeInteger(file.size),'type');
    check(file.size<=limits.file,'size');check(file.size>=22);
    check(Number.isSafeInteger(capacity)&&capacity>0,'capacity');
    async function range(a,b){
      live();check(a>=0&&a<b&&b<=file.size);
      let bytes;
      try{bytes=new Uint8Array(await file.slice(a,b).arrayBuffer())}
      catch{live();throw new ZipError('io')}
      live();check(bytes.length===b-a,'io');return bytes;
    }
    // No 64 KiB tail scan: even a tiny archive must not pull in file contents.
    const offset=file.size-22;
    const end=footer(await range(offset,file.size),offset,limits);
    const records=centrallyListed(await range(end.start,offset),end,limits,false);
    const files=[];
    let hidden=0,directories=0,unmarked=0;
    for(const r of records){
      if(r.folder){directories++;continue}
      if(r.hidden){hidden++;continue}
      if(r.unmarked)unmarked++;
      files.push({name:r.parts.at(-1),size:r.size,path:r.path});
    }
    check(files.length<=Math.min(limits.files,capacity),'capacity');
    async function verify(r){
      const {start,tail}=localHeader(await range(r.local,r.local+30),r);
      localName(await range(r.local+30,start),r);
      if(tail)descriptor(await range(r.stop-tail,r.stop),r);
    }
    // Validate hidden items too, with bounded reads in flight. No partial results.
    for(let i=0;i<records.length;i+=12){
      await Promise.all(records.slice(i,i+12).map(verify));
      if(progress)progress(Math.min(records.length,i+12),records.length);
      live();
    }
    check(files.length,'blank');
    return {files,hidden,directories,unmarked};
  }
  return Object.freeze({read,workbook,crc32,limits,ZipError});
});
