import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import sharp from "sharp";

/**
 * Layouts do Figma "PG" convertidos em HTML (modelos/pg/<pasta>/, gerados por modelos/figma/conversor-navegador.js).
 * O layout é a estrutura (grade, ritmo, assets). Aqui entra o conteúdo do negócio (textos, fotos, logo, mapa, WhatsApp)
 * e o acabamento de designer que o Claude decide: cores do ambiente, ícones por assunto e seções que não servem ao negócio.
 */

const PASTA = path.join(process.cwd(), "modelos/pg");

export type TextoPG = { id: number; nome: string; texto: string; tamanho: number; peso: number; largura: number; maiusculas: boolean };
export type ImagemPG = { id: number; nome: string; arquivo: string; tipo: "vetor" | "raster" | "fundo" | "vaga"; w: number; h: number; foto?: { x: number; y: number; w: number; h: number } };
export type ConteudoPG = { figmaId: string; nome: string; largura: number; altura: number; textos: TextoPG[]; imagens: ImagemPG[]; fontes: string[] };
export type UsoImagem = { usar: "foto" | "retrato" | "logo" | "nome" | "mapa" | "manter" | "esconder" | "icone"; foto?: number; icone?: string };
export type Escolhas = {
  textos: Record<string, string>;
  imagens: Record<string, UsoImagem>;
  cor_nome?: string;
  titulo_seo?: string;
  descricao_seo?: string;
  /** troca de paleta: cor do layout → cor que combina com o ambiente do negócio */
  cores?: Record<string, string>;
  /** cor dos ícones Phosphor que entram no lugar dos ícones do layout */
  cor_icones?: string;
  /** faixas do layout (numeradas na imagem) que não servem a este negócio: saem e a página fecha o espaço */
  esconder_faixas?: number[];
};

const nomeValido = (p: string) => /^[a-z0-9-]{1,60}$/.test(p);

/**
 * Nome comprido vira marca + linha pequena, como um designer faria o logotipo:
 * "Pata Feliz Petshop&Veterinária" → ["Pata Feliz", "Petshop & Veterinária"]; "Ana Reis - Nutricionista" → ["Ana Reis", "Nutricionista"].
 */
export function partesDoNome(nome: string): [string, string] {
  // corta em palavra inteira e sem conectivo pendurado no fim ("… DA MULHER E")
  const curta = (t: string) => (t.length <= 34 ? t : t.slice(0, 34).replace(/\s+\S*$/, "").replace(/(\s+(e|de|da|do|das|dos|na|no|nas|nos|em|para|com|&|·))+$/i, ""));
  const limpa = (t: string) => t.replace(/\s*&\s*/g, " & ").trim();
  const sep = nome.split(/\s+[-–|·:]\s+/);
  if (sep.length > 1 && sep[0].length >= 3) return [sep[0].trim(), curta(limpa(sep.slice(1).join(" · ")))];
  if (nome.length <= 20) return [nome, ""];
  const m = /\s(pet\s?shop|veterin|cl[ií]nica|consult[oó]rio|est[uú]dio|studio|sal[aã]o|barbearia|odonto|advocacia|ltda|eireli)/i.exec(nome);
  if (m && nome.slice(0, m.index).trim().split(/\s+/).length >= 2) return [nome.slice(0, m.index).trim(), curta(limpa(nome.slice(m.index)))];
  return [nome, ""];
}

/** Layouts convertidos disponíveis (pastas com index.html e conteudo.json). */
export async function layoutsPG(): Promise<string[]> {
  const pastas = await readdir(PASTA).catch(() => [] as string[]);
  const ok: string[] = [];
  for (const p of pastas) if (nomeValido(p) && (await readFile(path.join(PASTA, p, "conteudo.json")).catch(() => null))) ok.push(p);
  return ok;
}

export async function lerLayout(pasta: string) {
  if (!nomeValido(pasta)) throw new Error("Layout inválido.");
  const dir = path.join(PASTA, pasta);
  const [html, conteudo, figma] = await Promise.all([readFile(path.join(dir, "index.html"), "utf8"), readFile(path.join(dir, "conteudo.json"), "utf8"), readFile(path.join(dir, "figma.jpg"))]);
  return { html, conteudo: JSON.parse(conteudo) as ConteudoPG, figma };
}

/** Ícone do layout (pode virar um ícone Phosphor do assunto do item): vetor pequeno e quase quadrado. */
const ehIcone = (i: ImagemPG) => (i.tipo === "vetor" || i.tipo === "fundo") && Math.max(i.w, i.h) <= 72 && Math.min(i.w, i.h) >= 16 && i.w / i.h > 0.6 && i.w / i.h < 1.7;

/** Imagens que o Claude precisa classificar: as que não são miúdas, mais os ícones (o resto fica como está). */
export const imagensRelevantes = (c: ConteudoPG) => c.imagens.filter((i) => i.w >= 60 || i.h >= 60 || ehIcone(i));

/** Folha numerada com as imagens do layout (cacheada em folha.jpg), para o Claude ver o que é foto, logo, ícone ou selo. */
export async function folhaDeImagens(pasta: string, c: ConteudoPG): Promise<Buffer> {
  const dir = path.join(PASTA, pasta);
  const cache = await readFile(path.join(dir, "folha2.jpg")).catch(() => null);
  if (cache) return cache;
  const itens = imagensRelevantes(c);
  const W = 230, H = 190, cols = 6;
  const partes: NonNullable<Parameters<ReturnType<typeof sharp>["composite"]>[0]> = [];
  for (const [k, i] of itens.entries()) {
    const x = (k % cols) * W, y = Math.floor(k / cols) * H;
    const img = await (i.arquivo ? sharp(path.join(dir, i.arquivo), { density: 96 }) : sharp({ create: { width: 200, height: 150, channels: 3, background: "#e6ddd0" } }))
      .resize({ width: W - 16, height: H - 40, fit: "contain", background: "#9aa0a6" })
      .flatten({ background: "#9aa0a6" })
      .png()
      .toBuffer()
      .catch(() => null);
    if (img) partes.push({ input: img, left: x + 8, top: y + 32 });
    const rot = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="30"><rect width="${W}" height="30" fill="#111"/><text x="8" y="21" font-family="Arial" font-size="17" font-weight="bold" fill="#ffd400">#${i.id}</text><text x="70" y="21" font-family="Arial" font-size="12" fill="#ddd">${i.tipo} ${i.w}x${i.h}</text></svg>`);
    partes.push({ input: rot, left: x, top: y });
  }
  const linhas = Math.max(1, Math.ceil(itens.length / cols));
  const folha = await sharp({ create: { width: cols * W, height: linhas * H, channels: 3, background: "#cfd3d7" } }).composite(partes).jpeg({ quality: 82 }).toBuffer();
  await writeFile(path.join(dir, "folha2.jpg"), folha).catch(() => null);
  return folha;
}

/** Texto de cada data-t como está no layout, com as quebras de linha do Figma (o conteudo.json perde as quebras). */
export function textosDoHtml(html: string): Record<string, string> {
  const r: Record<string, string> = {};
  for (const m of html.matchAll(/<div data-t="(\d+)"[^>]*>([\s\S]*?)<\/div>/g)) {
    if (r[m[1]] !== undefined) continue;
    r[m[1]] = m[2].replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
  }
  return r;
}

export type Faixa = { n: number; ini: number; fim: number; ids: string[] };

/**
 * Faixas horizontais do desktop: os elementos de primeiro nível que se sobrepõem na vertical formam uma seção.
 * Cada faixa vai até o começo da próxima (o respiro sai junto quando ela é escondida).
 */
export function faixasDoLayout(html: string): Faixa[] {
  const a = html.indexOf('<div class="pg"');
  if (a < 0) return [];
  const altura = Number(/\.pg\{[^}]*height:(\d+)px/.exec(html)?.[1] ?? 0);
  const filhos: { top: number; fim: number; ids: string[] }[] = [];
  let i = html.indexOf(">", a) + 1;
  for (;;) {
    while (/\s/.test(html[i] ?? "")) i++;
    if (html[i] !== "<" || html.startsWith("</", i)) break;
    const b = html.startsWith("<div", i) ? fimDoElemento(html, i) : html.indexOf(">", i) + 1;
    if (b <= i) break;
    const abre = html.slice(i, html.indexOf(">", i));
    const top = Number(/[;"]top:([\d.-]+)px/.exec(abre)?.[1]), alt = Number(/[;"]height:([\d.]+)px/.exec(abre)?.[1]);
    // fundo que cobre meia página não define seção (juntaria tudo numa faixa só)
    if (Number.isFinite(top) && Number.isFinite(alt) && alt > 0 && alt <= 2500) filhos.push({ top, fim: top + alt, ids: [...html.slice(i, b).matchAll(/data-([ti])="(\d+)"/g)].map((m) => m[1] + m[2]) });
    i = b;
  }
  filhos.sort((x, y) => x.top - y.top);
  const faixas: Faixa[] = [];
  for (const f of filhos) {
    const ult = faixas.at(-1);
    if (ult && f.top < ult.fim - 4) {
      ult.fim = Math.max(ult.fim, f.fim);
      ult.ids.push(...f.ids);
    } else faixas.push({ n: faixas.length + 1, ini: f.top, fim: f.fim, ids: [...f.ids] });
  }
  faixas.forEach((f, k) => (f.fim = faixas[k + 1]?.ini ?? Math.max(f.fim, altura)));
  return faixas;
}

/** O layout inteiro com as faixas marcadas (F1, F2…), em pedaços que o Claude enxerga sem reduzir demais. */
export async function figuraComFaixas(figma: Buffer, largura: number, faixas: Faixa[]): Promise<Buffer[]> {
  const m = await sharp(figma).metadata();
  const W = m.width ?? 960, H = m.height ?? 960, k = W / largura;
  const marcas = faixas
    .map((f) => {
      const y = Math.round(f.ini * k);
      return `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#ff2d55" stroke-width="3" stroke-dasharray="12 6"/><rect x="0" y="${y}" width="70" height="32" fill="#ff2d55"/><text x="8" y="${y + 24}" font-family="Arial" font-size="22" font-weight="bold" fill="#fff">F${f.n}</text>`;
    })
    .join("");
  const marcada = await sharp(figma).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${marcas}</svg>`), left: 0, top: 0 }]).jpeg({ quality: 80 }).toBuffer();
  const partes: Buffer[] = [];
  for (let y = 0; y < H; y += W * 2) partes.push(await sharp(marcada).extract({ left: 0, top: y, width: W, height: Math.min(W * 2, H - y) }).jpeg({ quality: 80 }).toBuffer());
  return partes;
}

const hexDe = (r: number | string, g: number | string, b: number | string) => "#" + [r, g, b].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase();
const rgbDe = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Paleta do layout (cores mais usadas no desktop e nos vetores), para o Claude trocar pelas do ambiente do negócio. */
export function coresDoLayout(html: string, svgs: Record<string, string>) {
  const conta = new Map<string, number>();
  const somar = (t: string) => {
    for (const m of t.matchAll(/#([0-9a-f]{6})(?![0-9a-f])/gi)) conta.set("#" + m[1].toUpperCase(), (conta.get("#" + m[1].toUpperCase()) ?? 0) + 1);
    for (const m of t.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)) conta.set(hexDe(m[1], m[2], m[3]), (conta.get(hexDe(m[1], m[2], m[3])) ?? 0) + 1);
  };
  somar(html.slice(html.indexOf('<div class="pg"'), html.indexOf('<main class="pgm">')));
  Object.values(svgs).forEach(somar);
  return [...conta].map(([cor, usos]) => ({ cor, usos })).sort((a, b) => b.usos - a.usos).slice(0, 16);
}

/** Troca as cores de uma vez só (sem encadear A→B→C), em hex e em rgb()/rgba(). */
function trocarCores(t: string, mapa: Map<string, string>) {
  if (!mapa.size) return t;
  return t
    .replace(/#([0-9a-f]{6})(?![0-9a-f])/gi, (m, x: string) => mapa.get("#" + x.toUpperCase()) ?? m)
    .replace(/(rgba?\()(\d+),\s*(\d+),\s*(\d+)(?=\s*[,)])/g, (m, p: string, r: string, g: string, b: string) => {
      const n = mapa.get(hexDe(r, g, b));
      return n ? `${p}${rgbDe(n).join(",")}` : m;
    });
}

/** Ícones do layout com o texto ao lado de cada um (o Claude escolhe um ícone do assunto daquele item). */
export function iconesDoLayout(html: string, c: ConteudoPG) {
  const fim = html.indexOf('<main class="pgm">');
  const desenhados = c.imagens
    .filter(ehIcone)
    .map((i) => {
      const p = html.indexOf(`data-i="${i.id}"`);
      const t = p >= 0 && p < fim ? /data-t="(\d+)"/.exec(html.slice(p, p + 3000))?.[1] : undefined;
      return t ? { id: i.id, w: i.w, h: i.h, texto: Number(t) } : null;
    })
    .filter((x): x is { id: number; w: number; h: number; texto: number } => !!x);
  return [...desenhados, ...vagasDeIcone(html)];
}

/** Posição da abertura do <div> que contém a tag que começa em `pos` (conta as tags de div para trás). */
export function inicioDoPai(html: string, pos: number) {
  let fundo = 0;
  const tags = [...html.slice(0, pos).matchAll(/<\/?div\b/g)].reverse();
  for (const t of tags) {
    if (t[0] === "</div") fundo++;
    else if (fundo === 0) return t.index!;
    else fundo--;
  }
  return 0;
}

/** Vaga de ícone sem desenho no Figma (quadrado chamado "icone aqui"): ganha o id 1001, 1002… para o Claude escolher o ícone. */
const VAGA = /<div data-n="[^"]*[ií]cone?s?[ _-]*aqui[^"]*" style="([^"]*)"><\/div>/gi;
const VAGA_ID = 1001;
export function vagasDeIcone(html: string) {
  const fim = html.indexOf('<main class="pgm">');
  return [...html.slice(0, fim < 0 ? html.length : fim).matchAll(VAGA)]
    .map((m, k) => {
      // o texto do card é o primeiro data-t dentro do pai da vaga (a vaga costuma vir depois do texto no HTML)
      const pai = inicioDoPai(html, m.index!);
      const t = /data-t="(\d+)"/.exec(html.slice(pai, pai + 4000))?.[1];
      return t ? { id: VAGA_ID + k, w: numero(m[1], "width"), h: numero(m[1], "height"), texto: Number(t) } : null;
    })
    .filter((x): x is { id: number; w: number; h: number; texto: number } => !!x);
}

const PHOSPHOR = `<link rel="stylesheet" href="https://unpkg.com/@phosphor-icons/web@2.1.1/src/duotone/style.css">`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto novo no lugar do antigo, mantendo o estilo do trecho; **assim** vira o destaque (cor/peso) que o layout usava. */
function trocarTexto(inner: string, novo: string): string {
  // o destaque herda cor e peso do trecho do layout, nunca o risco de "preço antigo"
  const destaque = inner.match(/<span style="([^"]*(?:color|font-weight)[^"]*)">/)?.[1]?.replace(/text-decoration(-line)?:line-through;?/g, "");
  const unico = inner.match(/^<span style="([^"]*)">[\s\S]*<\/span>$/)?.[1];
  let h = esc(novo).replace(/\r?\n/g, "<br>");
  // título + descrição no mesmo bloco (como no Figma): a primeira linha curta vira o título do item, em negrito
  const linhas = novo.split(/\r?\n/);
  if (/<br>/.test(inner) && linhas.length > 1 && linhas[0].length <= 42 && !linhas[0].includes("**") && linhas.slice(1).join(" ").length > linhas[0].length * 1.5) h = h.replace(/^([^<]*?)<br>/, '<b style="font-weight:800">$1</b><br>');
  h = h.replace(/\*\*(.+?)\*\*/g, (_, t) => (destaque ? `<span style="${destaque}">${t}</span>` : t));
  if (unico && !unico.includes("color")) h = `<span style="${unico}">${h}</span>`;
  else if (/^<span>/.test(inner)) h = `<span>${h}</span>`; // texto centralizado na vertical
  return h;
}

const numero = (st: string, prop: string) => Number(new RegExp(`(?:^|;)${prop}:([\\d.-]+)px`).exec(st)?.[1] ?? NaN);

/** Pessoa sem foto (depoimento sem foto do Google): silhueta neutra nas cores do layout. */
const AVATAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><circle cx="44" cy="44" r="44" fill="#e9dfcf"/><circle cx="44" cy="35" r="15" fill="#a8977a"/><path d="M15 76c5-15 16-23 29-23s24 8 29 23a44 44 0 0 1-58 0z" fill="#a8977a"/></svg>')}`;

/** Acha o fim do elemento que começa em `ini` (conta <div ...> e </div>). */
function fimDoElemento(h: string, ini: number): number {
  const re = /<div\b|<\/div>/g;
  re.lastIndex = ini;
  let nivel = 0;
  for (let m = re.exec(h); m; m = re.exec(h)) {
    nivel += m[0] === "</div>" ? -1 : 1;
    if (nivel === 0) return m.index + 6;
  }
  return -1;
}

/**
 * Fileiras de cartões que passam da largura da página (carrossel parado no desenho do Figma) andam sozinhas:
 * a fileira é duplicada lado a lado e desliza sem fim. Só no desktop (no celular os trilhos rolam por script).
 */
function animarFileiras(h: string, larguraPagina: number): string {
  const ini = h.indexOf('<div class="pg"'), fim = h.indexOf('<main class="pgm">');
  if (ini < 0 || fim < 0) return h;
  let desk = h.slice(ini, fim);
  const alvos: { a: number; b: number; left: number; top: number; w: number; hh: number }[] = [];
  for (const m of desk.matchAll(/<div data-n="[^"]*"[^>]*style="([^"]*)"/g)) {
    const st = m[1];
    if (!/position:absolute/.test(st)) continue;
    const left = numero(st, "left"), top = numero(st, "top"), w = numero(st, "width"), hh = numero(st, "height");
    if (![left, top, w, hh].every(Number.isFinite) || w < larguraPagina * 1.08 || hh > 1400) continue;
    const a = m.index!, b = fimDoElemento(desk, a);
    if (b < 0 || alvos.some((x) => a > x.a && a < x.b)) continue; // só a mais de fora
    alvos.push({ a, b, left, top, w, hh });
  }
  for (const t of alvos.reverse()) {
    const el = desk.slice(t.a, t.b).replace(/left:[\d.-]+px;top:[\d.-]+px/, "left:0px;top:0px");
    const gap = 24, passo = t.w + gap, dur = Math.round(passo / 70);
    const copia = el.replace(/left:0px;top:0px/, `left:${passo}px;top:0px`).replace(/^<div /, '<div aria-hidden="true" ');
    desk = `${desk.slice(0, t.a)}<div class="fx-fileira" style="position:absolute;left:${t.left}px;top:${t.top}px;width:${t.w}px;height:${t.hh}px"><div class="fx-faixa" style="position:absolute;left:0;top:0;width:${passo * 2}px;height:100%;--passo:-${passo}px;animation-duration:${dur}s">${el}${copia}</div></div>${desk.slice(t.b)}`;
  }
  return h.slice(0, ini) + desk + h.slice(fim);
}

/** Movimento (Motion, estilo Framer Motion): blocos surgem ao rolar, botões respondem ao toque, trilhos do celular andam sozinhos. */
const MOVIMENTO = `<style>
.fx-faixa{animation-name:fxFaixa;animation-timing-function:linear;animation-iteration-count:infinite}
.fx-fileira:hover .fx-faixa{animation-play-state:paused}
@keyframes fxFaixa{to{transform:translateX(var(--passo))}}
@media (prefers-reduced-motion:reduce){.fx-faixa{animation:none}}
</style>
<script src="https://cdn.jsdelivr.net/npm/motion@11.15.0/dist/motion.js" defer></script>
<script>
document.addEventListener('DOMContentLoaded',function(){
  var calmo=matchMedia('(prefers-reduced-motion: reduce)').matches;
  // trilhos do celular: andam sozinhos e param quando a pessoa encosta
  document.querySelectorAll('.m-trilho').forEach(function(t){
    if(calmo)return;var parado=0;['pointerdown','touchstart','wheel'].forEach(function(ev){t.addEventListener(ev,function(){parado=Date.now()+3500},{passive:true})});
    (function passo(){if(Date.now()>parado&&t.scrollWidth>t.clientWidth){t.scrollLeft+=0.7;if(t.scrollLeft+t.clientWidth>=t.scrollWidth-1)t.scrollLeft=0}requestAnimationFrame(passo)})();
  });
  var M=window.Motion;if(!M||calmo)return;
  var visivel=function(el){var r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0};
  var blocos=[].slice.call(document.querySelectorAll('.pg > *:not(.fx-fileira), .pgm > header, .pgm section > *'));
  blocos.forEach(function(el,i){
    if(visivel(el)){M.animate(el,{opacity:[0,1],y:[18,0]},{type:'spring',stiffness:120,damping:18,delay:Math.min(i,6)*0.06});return}
    M.animate(el,{opacity:0,y:36},{duration:0});
    M.inView(el,function(){M.animate(el,{opacity:1,y:0},{type:'spring',stiffness:110,damping:17})},{amount:0.12});
  });
  document.querySelectorAll('[data-b]').forEach(function(b){
    b.addEventListener('pointerenter',function(){M.animate(b,{scale:1.04},{type:'spring',stiffness:400,damping:15})});
    b.addEventListener('pointerleave',function(){M.animate(b,{scale:1},{type:'spring',stiffness:400,damping:20})});
    b.addEventListener('pointerdown',function(){M.animate(b,{scale:0.96},{type:'spring',stiffness:500,damping:20})});
  });
});
</script>`;

/** Monta a página final: layout do Figma + conteúdo do negócio. */
export function montarPG(
  pasta: string,
  html: string,
  e: Escolhas,
  d: {
    nome: string;
    fotos: string[];
    logo: string | null;
    whatsapp: string;
    enderecoMapa: string;
    fonte: string;
    fonteTitulo?: string;
    titulos?: Set<string>;
    textos?: TextoPG[];
    grandes?: Set<string>;
    imagens?: ImagemPG[];
    /** conteúdo dos vetores do layout (arquivo → svg), para recolorir junto com a paleta */
    svgs?: Record<string, string>;
    /** vetores que são "pessoa sem foto" (círculo liso de avatar) */
    avatares?: Set<string>;
    /** cor original de cada logo do layout (o nome do negócio entra na mesma cor) */
    coresLogo?: Record<string, string>;
  },
): string {
  const base = `/pg/${pasta}/`;
  // paleta do ambiente do negócio: troca as cores do layout no CSS e nos vetores (vetor recolorido vai embutido)
  const paleta = new Map(Object.entries(e.cores ?? {}).filter(([de, para]) => /^#[0-9a-f]{6}$/i.test(de) && /^#[0-9a-f]{6}$/i.test(para)).map(([de, para]) => [de.toUpperCase(), para.toUpperCase()]));
  let h = trocarCores(html, paleta);
  const arquivo = (a: string) => {
    const svg = paleta.size && a.endsWith(".svg") && d.svgs?.[a];
    const novo = svg ? trocarCores(svg, paleta) : "";
    return novo && novo !== svg ? `data:image/svg+xml;base64,${Buffer.from(novo).toString("base64")}` : `${base}${a}`;
  };
  h = h.replace(/(src=")([a-z0-9]+\.(?:svg|webp|png|jpg|gif))"/g, (_, s: string, a: string) => `${s}${arquivo(a)}"`).replace(/url\(([a-z0-9]+\.(?:svg|webp|png|jpg|gif))\)/g, (_, a: string) => `url(${arquivo(a)})`);

  // textos (versão desktop e versão celular têm o mesmo data-t)
  h = h.replace(/<div data-t="(\d+)"([^>]*)>([\s\S]*?)<\/div>/g, (todo, id: string, attrs: string, inner: string) => {
    const novo = e.textos[id];
    if (typeof novo !== "string") return todo;
    // "" = o designer tirou o texto (sobra do layout original, como um parágrafo de ESG num pet shop)
    if (!novo.trim()) return `<div data-t="${id}"${attrs.replace(/style="/, 'style="display:none;')}></div>`;
    // texto mais comprido que o do layout: a letra encolhe um pouco para caber na caixa do desenho
    const orig = d.textos?.find((t) => String(t.id) === id)?.texto.length ?? 0;
    const k = orig && novo.trim().length > orig * 1.05 ? Math.max(0.8, Math.sqrt(orig / novo.trim().length)) : 1;
    const a1 = attrs.replace(/text-decoration(-line)?:line-through;?/g, "");
    const a2 = k < 1 ? a1.replace(/font-size:([\d.]+)px/, (_, v: string) => `font-size:${Math.round(Number(v) * k * 10) / 10}px`) : a1;
    return `<div data-t="${id}"${a2}>${trocarTexto(inner, novo.trim())}</div>`;
  });

  const foto = (u: UsoImagem) => (u.foto && d.fotos[u.foto - 1]) || d.fotos[0] || "";
  const mapa = `https://www.google.com/maps?q=${encodeURIComponent(d.enderecoMapa)}&output=embed`;
  const info = (id: string) => d.imagens?.find((i) => String(i.id) === id);
  // ícone do layout trocado por um ícone Phosphor do assunto do item, na cor de destaque
  let usouIcone = false;
  const nomeIcone = (u?: UsoImagem) => (u?.usar === "icone" && u.icone && /^[a-z0-9-]{2,40}$/.test(u.icone) ? u.icone : "");
  const icone = (id: string, st: string, nome: string, max = Infinity) => {
    usouIcone = true;
    const w = numero(st, "width"), alt = numero(st, "height");
    const lado = Number.isFinite(w) ? (Number.isFinite(alt) ? Math.min(w, alt) : w) : 32;
    const st2 = st.replace(/background(-image)?:[^;]*;?/g, "").replace(/display:[^;]*;?/g, "");
    return `<i data-i="${id}" class="ph-duotone ph-${nome}" aria-hidden="true" style="${st2};display:flex;align-items:center;justify-content:center;font-size:${Math.round(Math.min(lado * 0.92, max))}px;line-height:1;font-style:normal;color:${/^#[0-9a-f]{6}$/i.test(e.cor_icones ?? "") ? e.cor_icones : "currentColor"}"></i>`;
  };

  // o nome do negócio em texto, no lugar e no tamanho do logo do layout (em duas linhas quando o logo é alto)
  const escreverNome = (id: string, st: string) => {
    const w = numero(st, "width"), alt = numero(st, "height");
    // no celular a altura vem do aspect-ratio (height:auto)
    const ar = /aspect-ratio:([\d.]+)\/([\d.]+)/.exec(st);
    const W = Number.isFinite(w) ? w : 220, A = Number.isFinite(alt) ? alt : ar ? (W * Number(ar[2])) / Number(ar[1]) : 40;
    const [marca, nomeLinha] = partesDoNome(d.nome);
    const uma = Math.min(A * 0.55, W / (marca.length * 0.58)), duas = Math.min(A * 0.36, W / (Math.ceil(marca.length / 2) * 0.58));
    const quebra = duas > uma * 1.3, base = Math.max(17, quebra ? duas : uma);
    // a linha pequena (ramo) só entra se couber na largura do logo; em menu apertado fica só o nome, maior
    const linha = nomeLinha && nomeLinha.length * 0.72 * Math.max(9, base * 0.8 * 0.38) <= W * 1.15 ? nomeLinha : "";
    const fs = linha ? Math.max(17, base * 0.8) : base;
    // no celular o bloco fica da altura do nome (a proporção do logo antigo deixaria um vão)
    const st2 = st.replace(/height:auto;?/, "").replace(/aspect-ratio:[^;]*;?/, "").replace(/background(-image)?:[^;]*;?/g, "");
    const fam = d.fonteTitulo ? `'${d.fonteTitulo}',serif` : `'${d.fonte}',sans-serif`;
    return `<div data-i="${id}" style="${st2};display:flex;align-items:center;font-family:${fam};font-weight:700;font-size:${Math.round(fs)}px;line-height:1.05;letter-spacing:.02em;color:${d.coresLogo?.[id] || e.cor_nome || "currentColor"};white-space:${quebra ? "normal" : "nowrap"};${quebra ? `min-width:${Math.ceil(fs * 0.6 * Math.ceil(marca.length / 2))}px;` : ""}text-wrap:balance;overflow:visible${linha ? ";flex-direction:column;align-items:flex-start;justify-content:center" : ""}">${esc(marca)}${linha ? `<span style="display:block;margin-top:.3em;font-size:max(9px,.38em);font-weight:600;letter-spacing:.14em;text-transform:uppercase;white-space:normal;text-wrap:balance;line-height:1.35;max-width:100%;opacity:.78">${esc(linha)}</span>` : ""}</div>`;
  };

  // lugar de foto do Figma (retângulo liso com o ícone de imagem no meio): a foto vai no retângulo, o ícone sai
  h = h.replace(/<div( data-n="[^"]*")? style="([^"]*)"><\/div>(<img data-i="(\d+)"[^>]*>)/g, (todo, dn: string | undefined, st: string, _img: string, id: string) => {
    const u = e.imagens[id], im = info(id);
    if (u?.usar !== "foto" || !foto(u) || !im || Math.max(im.w, im.h) > 72 || !/background:/.test(st)) return todo;
    return `<div${dn ?? ""} data-r="${id}" style="${st};background:url(${foto(u)}) center / cover no-repeat"></div>`;
  });

  // imagens soltas (vetores e recortes exportados)
  h = h.replace(/<img data-i="(\d+)"([^>]*?)style="([^"]*)"([^>]*)>/g, (todo, id: string, a1: string, st: string, a2: string) => {
    const u0 = e.imagens[id], u = u0?.usar === "retrato" ? { ...u0, usar: "foto" as const } : u0; // retrato só muda o fundo do topo
    if (nomeIcone(u)) return icone(id, st, nomeIcone(u));
    // círculo liso de depoimento (sem foto da pessoa): silhueta neutra
    if (d.avatares?.has(id) && u?.usar !== "foto" && u?.usar !== "esconder") return `<img data-i="${id}"${a1.replace(/src="[^"]*"/, `src="${AVATAR}"`)}style="${st}"${a2.replace(/src="[^"]*"/, `src="${AVATAR}"`)}>`;
    if (!u || u.usar === "manter") return todo;
    if (u.usar === "esconder") return `<img data-i="${id}"${a1}style="${st};visibility:hidden"${a2}>`;
    const im = info(id), box = im?.foto;
    if (u.usar === "foto" && foto(u) && box && im) {
      // recorte com máscara: o desenho fica, só a área da foto recebe a foto nova
      const cx = `position:absolute;left:${box.x}%;top:${box.y}%;width:${box.w}%;height:${box.h}%;border-radius:inherit`;
      const nova = `<img src="${foto(u)}" alt="" loading="lazy" style="${cx};object-fit:cover;display:block">`;
      return `<div data-r="${id}" style="${st.replace(/object-fit:[^;]*;?/, "")};overflow:visible"><img${a1.replace(/data-i="\d+"/, "")}style="position:absolute;inset:0;width:100%;height:100%;display:block"${a2}>${nova}</div>`;
    }
    if (u.usar === "foto" && foto(u)) return `<img data-i="${id}"${a1.replace(/src="[^"]*"/, `src="${foto(u)}"`)}style="${st};object-fit:cover"${a2.replace(/src="[^"]*"/, `src="${foto(u)}"`)}>`;
    if (u.usar === "logo" && d.logo) return `<img data-i="${id}"${a1.replace(/src="[^"]*"/, `src="${d.logo}"`)}style="${st};object-fit:contain"${a2.replace(/src="[^"]*"/, `src="${d.logo}"`)}>`;
    if (u.usar === "mapa") return `<iframe data-i="${id}" src="${mapa}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mapa" style="${st.replace(/background(-image)?:[^;]*;?/g, "")};border:0"></iframe>`;
    // "nome" (ou logo pedido sem logo real)
    return escreverNome(id, st);
  });

  // vagas "icone aqui" do Figma: o ícone escolhido para o card (até 40px); sem escolha, a vaga some (quadrado vazio é proibido).
  // No celular a vaga vem sem nome: é o quadrado vazio com o mesmo fundo, na mesma ordem.
  const comIcone = (id: number, st: string) => {
    const nome = nomeIcone(e.imagens[String(id)]);
    return nome ? icone(String(id), st, nome, 40) : `<div style="${st};visibility:hidden"></div>`;
  };
  const fundo = (st: string) => /background:([^;]*)/.exec(st)?.[1] ?? "";
  const vagas: string[] = [];
  const fimD = h.indexOf('<main class="pgm">');
  if (fimD > 0) {
    h = h.slice(0, fimD).replace(VAGA, (_, st: string) => comIcone(VAGA_ID + vagas.push(fundo(st)) - 1, st)) + h.slice(fimD);
    let j = 0;
    const iniM = h.indexOf('<main class="pgm">');
    if (vagas.length) h = h.slice(0, iniM) + h.slice(iniM).replace(/<div(?: data-n="[^"]*")? style="([^"]*)"><\/div>/g, (todo, st: string) => (j < vagas.length && fundo(st) === vagas[j] && /aspect-ratio/.test(st) ? comIcone(VAGA_ID + j++, st) : todo));
  }

  // círculo branco vazio (lugar da foto da pessoa no depoimento): silhueta neutra
  h = h.replace(/<div( data-n="[^"]*")? style="([^"]*)"><\/div>/g, (todo, dn: string | undefined, st: string) => {
    const redondo = /border-radius:(\d{3,}px|50%)/.test(st), branco = /background:#(fff|ffffff)(;|$)/i.test(st);
    const w = numero(st, "width"), alt = numero(st, "height"), quadrado = (Number.isFinite(w) && Math.abs(w - alt) <= 3) || /aspect-ratio:(\d+)\/\1(;|$)/.test(st);
    const tamanho = Number.isFinite(w) ? w >= 40 && w <= 160 : true;
    return redondo && branco && quadrado && tamanho ? `<div${dn ?? ""} style="${st}"><img src="${AVATAR}" alt="" style="width:100%;height:100%;display:block"></div>` : todo;
  });

  // imagens de fundo (retângulos e molduras com foto)
  const iniCel = h.indexOf('<main class="pgm">');
  h = h.replace(/<div( data-n="[^"]*")? data-i="(\d+)"([^>]*?)style="([^"]*)"([^>]*)>(<\/div>)?/g, (todo, dn: string | undefined, id: string, a1: string, st: string, a2: string, fecha: string | undefined, pos: number) => {
    const u = e.imagens[id];
    // retrato no topo: no computador o fundo fica liso e a foto entra emoldurada no lado direito (o acabamento acerta o encaixe);
    // no celular ela vira a faixa de cima, com o rosto no quadro
    if (u?.usar === "retrato" && foto(u) && fecha) {
      const liso = st.replace(/url\([^)]*\)[^;,]*/, "none");
      if (iniCel < 0 || pos < iniCel)
        return `<div${dn ?? ""} data-i="${id}"${a1}style="${liso}"${a2}><img data-r="${id}" src="${foto(u)}" alt="" fetchpriority="high" style="position:absolute;right:16.7%;top:12%;height:76%;width:auto;aspect-ratio:4/5;object-fit:cover;object-position:50% 20%;border-radius:28px;display:block"></div>`;
      return `<div${dn ?? ""} data-i="${id}"${a1}style="${liso.replace(/background-position:[^;]*;?/, "")};background-image:url(${foto(u)});background-size:cover;background-position:50% 18%"${a2}></div>`;
    }
    if (nomeIcone(u) && fecha) return icone(id, st, nomeIcone(u));
    if (fecha && (u?.usar === "nome" || (u?.usar === "logo" && !d.logo))) return escreverNome(id, st);
    if (!u || u.usar === "manter" || u.usar === "nome" || u.usar === "icone") return todo;
    if (u.usar === "mapa" && fecha) return `<iframe data-i="${id}" src="${mapa}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mapa" style="${st.replace(/background(-image)?:[^;]*;?/g, "")};border:0"></iframe>`;
    const url = u.usar === "logo" && d.logo ? d.logo : u.usar === "esconder" || u.usar === "mapa" ? "" : foto(u);
    // foto grande de fundo (topo) leva um véu escuro: o texto do layout continua legível sobre qualquer foto
    const veu = u.usar === "foto" && d.grandes?.has(id) ? "linear-gradient(90deg,rgba(9,17,22,.82),rgba(9,17,22,.45)), " : "";
    const st2 = !url
      ? st.replace(/url\([^)]*\)[^;,]*/, "none")
      : /url\(/.test(st)
          ? st.replace(/url\([^)]*\)/, `${veu}url(${url})`)
          : `${st};background:${veu}url(${url}) center / cover no-repeat`; // vaga lisa: ganha a foto
    return `<div${dn ?? ""} data-i="${id}"${a1}style="${st2}"${a2}>${fecha ?? ""}`;
  });

  // títulos (os de 28px ou mais no desktop) em outra família quando o nicho pede (ex.: serifa clássica no jurídico)
  if (d.fonteTitulo) {
    // números ficam na fonte do layout (a serifa antiga desenha "1" como "I")
    const soNumero = (id: string) => /^\s*[\d.,+%]+\s*$/.test(e.textos[id] ?? d.textos?.find((t) => String(t.id) === id)?.texto ?? "");
    // frase longa em maiúsculas fica na fonte do layout: a serifa em caixa-alta é bem mais larga e estoura a moldura
    const caixaAltaLonga = (id: string) => {
      const t = d.textos?.find((x) => String(x.id) === id);
      return !!t?.maiusculas && (e.textos[id] ?? t.texto).length > 30;
    };
    h = h.replace(/<div data-t="(\d+)" style="([^"]*)"/g, (todo, id: string, st: string) =>
      d.titulos?.has(id) && !soNumero(id) && !caixaAltaLonga(id)
        ? `<div data-t="${id}" style="${st.replace(/font-family:[^;]*/, `font-family:'${d.fonteTitulo}',serif`).replace(/line-height:[^;]*/, "line-height:1.12")};letter-spacing:0"`
        : todo,
    );
    h = h.replace(/<\/head>/i, `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(d.fonteTitulo).replace(/%20/g, "+")}:wght@500;600;700&display=swap">\n</head>`);
  }

  // botões do layout levam ao WhatsApp
  const zap = JSON.stringify(d.whatsapp);
  const script = `<script>document.querySelectorAll('[data-b]').forEach(function(b){b.style.cursor='pointer';b.setAttribute('role','link');b.tabIndex=0;var ir=function(){window.open(${zap},'_blank')};b.addEventListener('click',ir);b.addEventListener('keydown',function(ev){if(ev.key==='Enter')ir()})});</script>`;
  h = animarFileiras(h, Number(/class="pg" data-w="(\d+)"/.exec(h)?.[1] ?? 1920));
  h = h.replace(/<\/body>/i, `${script}\n${MOVIMENTO}\n</body>`);
  if (usouIcone) h = h.replace(/<\/head>/i, `${PHOSPHOR}\n</head>`);
  h = h.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(e.titulo_seo || d.nome)}</title>`);
  if (e.descricao_seo) h = h.replace(/<\/title>/i, `</title>\n<meta name="description" content="${esc(e.descricao_seo)}">`);
  return h;
}

/** Foto local pequena (ex.: print do Google ou do WhatsApp) é ampliada uma vez, com nitidez, para não ficar borrada no site. */
async function ampliar(arq: string) {
  const orig = await readFile(arq); // em buffer: no Windows o sharp prende o arquivo e a gravação falharia
  const m = await sharp(orig).metadata().catch(() => null);
  if (!m?.width || m.width >= 1200) return;
  const alvo = Math.min(1600, m.width * 2);
  const buf = await sharp(orig).resize({ width: alvo, kernel: "lanczos3" }).median(1).sharpen({ sigma: 0.9, m1: 0.6, m2: 2.2 }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  await writeFile(arq, buf);
}

/** O que a montagem precisa saber das fotos e dos vetores do layout: fotos reais ampliadas, avatares lisos, cor dos logos e os svgs. */
export async function extrasDoLayout(pasta: string, c: ConteudoPG, fotos: string[]) {
  for (const f of fotos.filter((x) => x.startsWith("/fotos-negocio/"))) await ampliar(path.join(process.cwd(), "dados", f)).catch((e) => console.error("[ampliar]", e));
  const avatares = new Set<string>(), coresLogo: Record<string, string> = {}, svgs: Record<string, string> = {};
  for (const i of c.imagens.filter((x) => x.tipo === "vetor" && x.arquivo.endsWith(".svg"))) {
    const svg = await readFile(path.join(PASTA, pasta, i.arquivo), "utf8").catch(() => "");
    if (svg) svgs[i.arquivo] = svg;
    const formas = (svg.match(/<(path|circle|ellipse|rect)\b/g) ?? []).length;
    // círculo liso e claro, do tamanho de uma foto de perfil: é a "foto" de um depoimento
    if (Math.abs(i.w - i.h) <= 3 && i.w >= 40 && i.w <= 160 && formas === 1 && !/Gradient|<image/.test(svg) && /fill="(white|#fff(fff)?|#f[0-9a-f]{5})"/i.test(svg)) avatares.add(String(i.id));
    const cor = svg.match(/fill="(#[0-9a-fA-F]{6})"/)?.[1];
    if (cor) coresLogo[String(i.id)] = cor;
  }
  return { avatares, coresLogo, svgs };
}

/** Lê o JSON da resposta do Claude (tolera cerca de markdown e texto em volta). */
export function extrairEscolhas(resposta: string): Escolhas {
  const ini = resposta.indexOf("{"), fim = resposta.lastIndexOf("}");
  if (ini < 0 || fim < ini) throw new Error("O Claude não devolveu o conteúdo em JSON.");
  const e = JSON.parse(resposta.slice(ini, fim + 1)) as Escolhas;
  if (!e || typeof e.textos !== "object" || typeof e.imagens !== "object") throw new Error("Resposta do Claude sem textos/imagens.");
  return e;
}

const rodar = promisify(execFile);

/**
 * Acabamento num navegador de verdade (modelos/figma/acabamento.cjs, com o Playwright do Rastro): tira as faixas escondidas
 * e corrige a cor de todo texto que ficou sem contraste sobre o fundo real (foto, gradiente, forma).
 * shortcut: sem o navegador do Rastro a página volta sem acabamento (as faixas ficam), só com aviso no log.
 */
export async function acabarPagina(html: string, faixas: Faixa[], esconder: number[]): Promise<string> {
  const fora = faixas.filter((f) => esconder.includes(f.n));
  const dir = await mkdtemp(path.join(os.tmpdir(), "garimpo-acabar-"));
  try {
    const ent = path.join(dir, "entrada.html"), sai = path.join(dir, "saida.html");
    await writeFile(ent, html);
    const arg = JSON.stringify({ faixas: fora.map((f) => [f.ini, f.fim]), ids: fora.flatMap((f) => f.ids) });
    await rodar(process.execPath, [path.join(process.cwd(), "modelos/figma/acabamento.cjs"), ent, sai, arg], { cwd: process.cwd(), timeout: 240_000, maxBuffer: 16 << 20 });
    return await readFile(sai, "utf8");
  } catch (e) {
    console.error("[acabamento]", e);
    return html;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}

/** Prints da página pronta (computador e celular, em pedaços) para a revisão de designer. Falhou: listas vazias. */
export async function printsDaPagina(html: string): Promise<{ desktop: Buffer[]; mobile: Buffer[] }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "garimpo-print-"));
  try {
    const ent = path.join(dir, "pagina.html");
    await writeFile(ent, html);
    await rodar(process.execPath, [path.join(process.cwd(), "modelos/figma/print.cjs"), ent, dir], { cwd: process.cwd(), timeout: 180_000, maxBuffer: 16 << 20 });
    const nomes = (await readdir(dir)).filter((f) => /^[dm]\d+\.jpg$/.test(f)).sort((a, b) => Number(a.slice(1, -4)) - Number(b.slice(1, -4)));
    const ler = (p: string) => Promise.all(nomes.filter((f) => f[0] === p).map((f) => readFile(path.join(dir, f))));
    return { desktop: await ler("d"), mobile: await ler("m") };
  } catch (e) {
    console.error("[print]", e);
    return { desktop: [], mobile: [] };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}
