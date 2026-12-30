// In-memory synthetic ZIP writer for the tests only. The reader shares no code with it.
'use strict';
const {deflateRawSync,crc32}=require('node:zlib');
const roster='学号\t姓名\n0001\t林杉\n0002\t陈小雨\n0003\t方一\n0004\t苏文\n0005\t王明\n0006\t叶青\n0007\t周宁\n0008\t张宇\n0009\t叶青\n0010\t沈安\n0011\t刘晓南\n0012\t许星\n';
const four=['0001_林杉.txt','0006_叶青.txt','0012_许星.txt','叶青.txt'];
const synthetic=four.map((name,i)=>({name:'收到的文件/'+name,body:Buffer.alloc(53,65+i),method:i%2?8:0,descriptor:i===1?12:i===3?16:0}));
function field(tag,data){
  const h=Buffer.alloc(4);
  h.writeUInt16LE(tag);h.writeUInt16LE(data.length,2);
  return Buffer.concat([h,data]);
}
function unicodePath(raw,name){
  const h=Buffer.alloc(5);h[0]=1;h.writeUInt32LE(crc32(Buffer.from(raw)),1);
  return field(0x7075,Buffer.concat([h,Buffer.from(name)]));
}
function make(items=synthetic,options={}){
  const blocks=[],index=[],spans=[],offsets=[];
  let start=0;
  for(const entry of items){
    const e=typeof entry==='string'?{name:entry}:entry;
    const name=Buffer.from(e.name),dir=name.at(-1)===47;
    const isStream=!!e.descriptor,flags=(e.flags??0x800)|(isStream?8:0);
    const uncompressed=Buffer.from(e.body??(dir?'':'fake submission')), method=e.method||0;
    const bytes=method===8?deflateRawSync(uncompressed):uncompressed;
    const crc=crc32(uncompressed),size=uncompressed.length;
    const extra=e.extra||Buffer.alloc(0),localExtra=e.localExtra||extra;
    const h=Buffer.alloc(30),c=Buffer.alloc(46);
    const note=Buffer.from(e.comment||'');
    h.writeUInt32LE(0x04034b50);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(0x314,4);
    h.writeUInt16LE(20,4);h.writeUInt16LE(flags,6);h.writeUInt16LE(method,8);
    h.writeUInt32LE(crc,14);h.writeUInt32LE(bytes.length,18);h.writeUInt32LE(size,22);
    h.writeUInt16LE(name.length,26);h.writeUInt16LE(extra.length,28);
    h.copy(c,6,4);
    c.writeUInt16LE(note.length,32);c.writeUInt32LE(e.attr??(dir?0x41ed0010:0x81a40000),38);
    c.writeUInt32LE(start,42);
    h.writeUInt16LE(localExtra.length,28);
    const d=Buffer.alloc(e.descriptor||0);
    if(isStream){
      if(d.length===16)d.writeUInt32LE(0x08074b50);
      h.copy(d,d.length-12,14,26);h.fill(0,14,26);
    }
    const begin=start+h.length+name.length+localExtra.length;
    spans.push([begin,begin+bytes.length]);
    offsets.push(start);
    blocks.push(h,name,localExtra,bytes,d);
    start=begin+bytes.length+d.length;
    index.push(Buffer.concat([c,name,extra,note]));
  }
  if(options.reverse)index.reverse();
  const central=Buffer.concat(index),footer=Buffer.alloc(22),comment=Buffer.from(options.comment||'');
  footer.writeUInt32LE(0x06054b50);footer.writeUInt16LE(items.length,8);footer.writeUInt16LE(items.length,10);
  footer.writeUInt32LE(central.length,12);footer.writeUInt32LE(start,16);footer.writeUInt16LE(comment.length,20);
  const headers=[];
  let p=start;for(const b of index){headers.push(p);p+=b.length}
  const bytes=Buffer.concat([...blocks,central,footer,comment]);
  return {bytes,spans,offsets,headers,end:p};
}
module.exports={make,roster,synthetic,four,field,unicodePath};
