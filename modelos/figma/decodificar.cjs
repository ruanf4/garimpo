// node decod.cjs <arquivo.fig> <saida.json> : decodifica o canvas (fig-kiwi) e salva a árvore de nós
const fs=require("fs"),zlib=require("zlib"),{unzipSync}=require("zlib");
const kiwi=require("kiwi-schema"),{decompress}=require("fzstd");
const AdmZipLess=(p)=>{ // lê canvas.fig de dentro do zip com python já usado antes? não: usa o central directory via zlib
  const b=fs.readFileSync(p); const eocd=b.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
  let off=b.readUInt32LE(eocd+16), n=b.readUInt16LE(eocd+10);
  for(let i=0;i<n;i++){ const nl=b.readUInt16LE(off+28),el=b.readUInt16LE(off+30),cl=b.readUInt16LE(off+32);
    const nome=b.slice(off+46,off+46+nl).toString(), lo=b.readUInt32LE(off+42), met=b.readUInt16LE(off+10), cs=b.readUInt32LE(off+20);
    if(nome==="canvas.fig"){ const ln=b.readUInt16LE(lo+26),le=b.readUInt16LE(lo+28); const raw=b.slice(lo+30+ln+le,lo+30+ln+le+cs); return met===0?raw:zlib.inflateRawSync(raw); }
    off+=46+nl+el+cl; } throw new Error("sem canvas.fig"); };
const d=AdmZipLess(process.argv[2]);
const chunks=[]; let o=12; while(o<d.length){ const n=d.readUInt32LE(o); chunks.push(d.slice(o+4,o+4+n)); o+=4+n; }
const abrir=(c)=> c[0]===0x28&&c[1]===0xb5 ? Buffer.from(decompress(c)) : zlib.inflateRawSync(c);
const schema=kiwi.compileSchema(kiwi.decodeBinarySchema(abrir(chunks[0])));
const msg=schema.decodeMessage(abrir(chunks[1]));
fs.writeFileSync(process.argv[3], JSON.stringify(msg.nodeChanges.map(n=>({
  id:`${n.guid.sessionID}:${n.guid.localID}`, pai:n.parentIndex?`${n.parentIndex.guid.sessionID}:${n.parentIndex.guid.localID}`:null, pos:n.parentIndex?.position,
  tipo:n.type, nome:n.name, w:n.size?.x, h:n.size?.y, x:n.transform?.m02, y:n.transform?.m12, vis:n.visible!==false,
  texto:n.textData?.characters, fonte:n.fontName?`${n.fontName.family} ${n.fontName.style}`:undefined, tam:n.fontSize,
  cores:(n.fillPaints||[]).filter(f=>f.visible!==false).map(f=>f.type==="SOLID"&&f.color?"#"+[f.color.r,f.color.g,f.color.b].map(v=>Math.round(v*255).toString(16).padStart(2,"0")).join(""):f.type==="IMAGE"&&f.image?.hash?"img:"+Buffer.from(f.image.hash).toString("hex"):f.type),
  raio:n.cornerRadius
}))));
console.log("nós:",msg.nodeChanges.length);
