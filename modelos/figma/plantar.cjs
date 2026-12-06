// gera pg/plantas.json: cada título grande (>=36px) abre uma seção; para cada seção: fundo, colunas, textos, fotos, botões
const n=require("./pg-nos.json"); const por={}; for(const x of n) (por[x.pai]??=[]).push(x);
const cat=require("./pg/catalogo.json");
const desc=(id,ox=0,oy=0,acc=[])=>{for(const c of por[id]||[]){ if(!c.vis) continue; const ax=ox+(c.x||0), ay=oy+(c.y||0); acc.push({...c,ax,ay}); desc(c.id,ax,ay,acc);} return acc;};
const limpa=s=>s.replace(/\s+/g," ").trim();
const out=[];
for(const q of cat.filter(c=>c.formato==="desktop")){
  const F=n.find(x=>x.id===q.id), W=F.w, H=F.h, todos=desc(q.id);
  const titulos=todos.filter(d=>d.texto&&(d.tam||0)>=36&&limpa(d.texto).length>3&&d.ay<H).sort((a,b)=>a.ay-b.ay);
  const cortes=[0]; for(const t of titulos) if(t.ay-80-cortes.at(-1)>260) cortes.push(Math.max(0,t.ay-80)); cortes.push(H);
  const secoes=[];
  for(let i=0;i<cortes.length-1;i++){ const y0=cortes[i],y1=cortes[i+1]; const meio=y0+Math.min(200,(y1-y0)/2);
    const dentro=todos.filter(d=>d.ay>=y0&&d.ay<y1);
    const fundo=todos.filter(d=>d.w>W*0.7&&d.ay<=meio&&d.ay+d.h>=meio&&(d.cores||[])[0]).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
    const textos=dentro.filter(d=>d.texto&&limpa(d.texto).length>2).sort((a,b)=>(b.tam||0)-(a.tam||0)||a.ay-b.ay).slice(0,6).map(t=>`${Math.round(t.tam||0)}px ${(t.fonte||"").replace(/ (Regular|Roman)$/,"")}: "${limpa(t.texto).slice(0,100)}"`);
    const fotos=dentro.filter(d=>(d.cores||[]).some(c=>c.startsWith("img:"))&&d.w>150&&d.h>150);
    const cards=dentro.filter(d=>d.w>=200&&d.w<=W*0.55&&d.h>=150&&["FRAME","RECTANGLE","INSTANCE","SYMBOL"].includes(d.tipo)&&(d.cores||[]).length);
    const linhas={}; for(const c of cards){const k=Math.round(c.ay/60); (linhas[k]??=new Set()).add(Math.round(c.ax/80));}
    const colunas=Math.max(1,...Object.values(linhas).map(s=>s.size));
    const botoes=[...new Set(dentro.filter(d=>d.texto&&limpa(d.texto).length<45&&/quero|agend|fale|compr|garant|saiba|whats|contato|inscre|baix|or[çc]amento|reserv|come[çc]|assin|cadastr/i.test(d.texto)).map(d=>limpa(d.texto)))].slice(0,2);
    const raios=[...new Set(cards.map(c=>Math.round(c.raio||0)).filter(Boolean))].slice(0,3);
    const corFundo=fundo?(fundo.cores[0].startsWith("img:")?"foto de fundo":fundo.cores[0]):"branco/transparente";
    secoes.push({altura:Math.round(y1-y0),fundo:corFundo,colunas:Math.min(colunas,6),cartoes:cards.length,fotos:fotos.length,raios,textos,botoes});
  }
  out.push({id:q.id,nome:q.nome,fontes:q.fontes,cores:q.cores,local:q.local,secoes});
}
require("fs").writeFileSync("pg/plantas.json",JSON.stringify(out,null,1));
console.log(out.length,"plantas; seções:", out.map(p=>p.secoes.length).join(","));
const p=out.find(p=>p.id==="1:6857"); for(const s of p.secoes) console.log(`- ${s.altura}px fundo ${s.fundo} | ${s.colunas} col, ${s.cartoes} cartões, ${s.fotos} fotos, raio ${s.raios} | ${s.textos[0]} | ${s.botoes.join(" / ")}`);
