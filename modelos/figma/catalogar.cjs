const n=require("./nos.json"); const por={}; for(const x of n) (por[x.pai]??=[]).push(x);
const doc=n.find(x=>x.tipo==="DOCUMENT"); const pagina=por[doc.id][0];
const quadros=(por[pagina.id]||[]).filter(f=>f.tipo==="FRAME"&&f.w>=300&&f.h>=900);
const desc=(id,acc=[])=>{for(const c of por[id]||[]){acc.push(c);desc(c.id,acc);}return acc;};
const top=(o,k)=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,k).map(x=>x[0]);
const tipoDe=(nome,txt)=>/obrigad/i.test(nome)?"obrigado":/link|bio/i.test(nome)?"links":/captura|\[pc\]/i.test(nome)?"captura":/institu|quem somos|site/i.test(nome)?"institucional":/vend|\[pv\]|checkout|oferta/i.test(nome+txt)?"vendas":"landing";
const cat=quadros.map(f=>{
  const ds=desc(f.id).filter(d=>d.vis); const fontes={},cores={}; let imgs=0;
  for(const d of ds){ if(d.fonte) fontes[d.fonte.replace(/ (Regular|Medium|SemiBold|Bold|Light|ExtraBold|Black|Thin|ExtraLight)$/,"")]=(fontes[d.fonte]||0)+1;
    for(const c of d.cores||[]){ if(c.startsWith("img:")) imgs++; else if(c.startsWith("#")) cores[c]=(cores[c]||0)+1; } }
  const textos=ds.filter(d=>d.texto&&d.texto.trim().length>12).sort((a,b)=>(b.tam||0)-(a.tam||0)||(a.y||0)-(b.y||0));
  const titulos=[...new Set(textos.slice(0,4).map(t=>t.texto.replace(/\s+/g," ").trim().slice(0,110)))];
  const corpo=textos.map(t=>t.texto).join(" ").slice(0,4000);
  const leitura=ds.filter(d=>d.texto&&d.texto.trim().length>3).sort((a,b)=>(a.y||0)-(b.y||0)).map(t=>t.texto.replace(/\s+/g," ").trim()).join(" · ").slice(0,320);
  const conta=(re)=>(corpo.match(re)||[]).length;
  const local=conta(/atendiment|agend|consult|cl[ií]nic|escrit[óo]rio|endere[çc]o|or[çc]amento|whatsapp|servi[çc]o|clientes|equipe|transfer|ve[ií]culo|unidade|loja|franquia/gi)-conta(/curso|aula|m[óo]dulo|mentoria|b[ôo]nus|ebook|e-book|acesso vital|turma|alunos|treinamento|pack|assinatura/gi);
  return {id:f.id,nome:f.nome.trim(),formato:f.w<800?"mobile":"desktop",w:Math.round(f.w),h:Math.round(f.h),secoes:(por[f.id]||[]).length,fotos:imgs,
    tipo:tipoDe(f.nome,corpo),local,fontes:top(fontes,3),cores:top(cores,6),titulos,leitura};
});
require("fs").writeFileSync("catalogo.json",JSON.stringify(cat,null,1));
const c=(k)=>cat.reduce((a,x)=>(a[x[k]]=(a[x[k]]||0)+1,a),{});
console.log(cat.length,"quadros", c("formato"), c("tipo"));
for(const x of cat.filter(x=>x.formato==="desktop").slice(0,12)) console.log(x.id,x.tipo,"|",x.nome,"|",x.fontes.join(","),"|",x.cores.slice(0,4).join(" "),"|",x.titulos[0]);
