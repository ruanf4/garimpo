// Acabamento da prévia num navegador de verdade (Playwright do Rastro):
//   node modelos/figma/acabamento.cjs <entrada.html> <saida.html> '{"faixas":[[ini,fim]],"ids":["t5","i7"]}'
// 1) tira as faixas que o Claude escondeu (desktop: fecha o espaço; celular: some o bloco e o que ficou vazio)
// 2) troca ícones Phosphor com nome que não existe por um genérico
// 3) mede o fundo real atrás de cada texto (print sem os textos) e corrige a cor do que ficou sem contraste
// Os <script> da página não rodam aqui: saem antes de abrir e voltam no fim, no mesmo lugar.
const path = require("path");
const fs = require("fs");

const raiz = process.cwd();
const { chromium } = require(path.join(raiz, "servicos/rastro/node_modules/playwright"));
const sharp = require(path.join(raiz, "node_modules/sharp"));
const servir = require("./servir.cjs");


// luminância relativa (WCAG) e razão de contraste
const canal = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (r, g, b) => 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
const razao = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const CLARO = [255, 255, 255], ESCURO = [21, 21, 21];

(async () => {
  const [ent, sai, arg] = process.argv.slice(2);
  const { faixas = [], ids = [] } = JSON.parse(arg || "{}");
  const scripts = [];
  const semScripts = fs.readFileSync(ent, "utf8").replace(/<script\b[\s\S]*?<\/script>/gi, (m) => `<!--fx-script-${scripts.push(m) - 1}-->`);

  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ reducedMotion: "reduce", viewport: { width: 1920, height: 1000 }, deviceScaleFactor: 0.5 });
    const page = await ctx.newPage();
    await servir(page, semScripts);
    await page.goto("http://previa.local/", { waitUntil: "load", timeout: 90000 });

    // 1) faixas escondidas
    const tirarFaixas = ({ faixas, ids }) => {
      const px = (st, p) => {
        const m = new RegExp(`(?:^|;)\\s*${p}:\\s*([\\d.-]+)px`).exec(st);
        return m ? Number(m[1]) : null;
      };
      const antes = (y) => faixas.reduce((s, [a, b]) => s + Math.max(0, Math.min(y, b) - a), 0);
      const pg = document.querySelector(".pg");
      if (pg && faixas.length) {
        for (const el of [...pg.children]) {
          const st = el.getAttribute("style") || "";
          const top = px(st, "top"), alt = px(st, "height") ?? 0;
          if (top === null) continue;
          if (faixas.some(([a, b]) => top >= a && top + alt <= b + 2)) { el.remove(); continue; }
          const t2 = top - antes(top), b2 = top + alt - antes(top + alt);
          let st2 = st.replace(/(^|;)(\s*)top:\s*[\d.-]+px/, `$1$2top:${t2}px`);
          if (px(st, "height") !== null) st2 = st2.replace(/(^|;)(\s*)height:\s*[\d.]+px/, `$1$2height:${b2 - t2}px`);
          el.setAttribute("style", st2);
        }
        const total = faixas.reduce((s, [a, b]) => s + (b - a), 0);
        pg.setAttribute("style", `height:${pg.offsetHeight - total}px`);
      }
      const quer = new Set(ids);
      const id = (e) => (e.dataset.t ? "t" + e.dataset.t : e.dataset.i ? "i" + e.dataset.i : e.dataset.r ? "i" + e.dataset.r : "");
      const m = document.querySelector(".pgm");
      if (m && quer.size) {
        const pais = new Set();
        for (const el of [...m.querySelectorAll("[data-t],[data-i],[data-r]")]) {
          if (!el.isConnected || !quer.has(id(el))) continue;
          pais.add(el.parentElement);
          el.remove();
        }
        // o que ficou sem nenhum texto depois de perder itens some junto (cartão vazio, seção só com o fundo)
        for (let mudou = true; mudou; ) {
          mudou = false;
          for (const p of [...pais]) {
            pais.delete(p);
            if (!p || !p.isConnected || p === m) continue;
            if (!p.querySelector("[data-t]")) { pais.add(p.parentElement); p.remove(); mudou = true; }
          }
        }
      }
    };
    await page.evaluate(tirarFaixas, { faixas, ids });

    // 1b) vão que ficou onde havia imagem escondida (ex.: render 3D tirado do meio da seção): fecha, deixando 140px
    const vaos = await page.evaluate(() => {
      const pg = document.querySelector(".pg");
      if (!pg) return [];
      const base = pg.getBoundingClientRect(), largo = base.width * 0.85;
      const visivel = (e) => { const c = getComputedStyle(e); return c.visibility === "visible" && c.display !== "none" && Number(c.opacity) > 0.05; };
      const blocos = [];
      for (const e of pg.querySelectorAll("*")) {
        const r = e.getBoundingClientRect();
        if (r.height < 4 || r.width < 4 || !visivel(e)) continue;
        const imagem = /^(IMG|SVG|VIDEO|CANVAS|IFRAME)$/i.test(e.tagName) || getComputedStyle(e).backgroundImage.includes("url(");
        // caixa larga sem imagem é fundo de seção, não conteúdo; foto larga (banner) conta
        const conteudo = imagem || (r.width < largo && (e.tagName === "I" || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())));
        if (conteudo) blocos.push([r.top - base.top, r.bottom - base.top]);
      }
      blocos.sort((x, y) => x[0] - y[0]);
      const vaos = [];
      let fim = blocos[0]?.[1] ?? 0;
      for (const [a, b] of blocos) {
        if (a - fim > 400) vaos.push([Math.round(fim + 70), Math.round(a - 70)]);
        fim = Math.max(fim, b);
      }
      return vaos;
    });
    if (vaos.length) await page.evaluate(tirarFaixas, { faixas: vaos, ids: [] });

    // 1c) foto grande do topo (computador): não encosta no menu, não invade o texto nem passa por baixo da faixa que corre;
    // ganha respiro, canto arredondado e o recorte no assunto
    await page.evaluate(() => {
      const pg = document.querySelector(".pg");
      if (!pg) return;
      const B = pg.getBoundingClientRect();
      const rel = (r) => ({ l: r.left - B.left, t: r.top - B.top, r: r.right - B.left, b: r.bottom - B.top, w: r.width, h: r.height });
      const ehFoto = (e) => { const c = getComputedStyle(e); return c.visibility === "visible" && (e.tagName === "IMG" || c.backgroundImage.includes("url(")) && !e.closest(".fx-fileira"); };
      const fotos = [...pg.querySelectorAll("img,div")].filter(ehFoto).map((e) => ({ e, r: rel(e.getBoundingClientRect()) })).filter(({ r }) => r.w >= 300 && r.h >= 300 && r.t < 400);
      const faixas = [...pg.querySelectorAll(".fx-fileira")].map((e) => rel(e.getBoundingClientRect()));
      const textos = [...pg.querySelectorAll("[data-t]")].filter((t) => t.textContent.trim() && !t.closest(".fx-fileira")).map((t) => rel(t.getBoundingClientRect()));
      const caixas = [...pg.querySelectorAll("*")].map((x) => ({ x, r: rel(x.getBoundingClientRect()) }));
      for (const { e, r } of fotos) {
        let l = r.l, t = r.t, rr = r.r, b = r.b;
        // texto ao lado invadindo a foto: a foto começa 48px depois dele (até 30% da largura)
        const invade = textos.filter((x) => x.t < b && x.b > t && x.l < l && x.r > l - 48).reduce((m, x) => Math.max(m, x.r + 48 - l), 0);
        if (invade > 0 && invade <= r.w * 0.3) l += invade;
        // menu logo acima, encostado: 40px de respiro
        const menu = caixas.filter(({ x, r: q }) => x !== e && !x.contains(e) && !e.contains(x) && q.h < 200 && q.w > 300 && q.b >= t - 12 && q.b <= t + 40 && q.l < rr && q.r > l).reduce((m, { r: q }) => Math.max(m, q.b), -1);
        if (menu > 0) t = menu + 40;
        // faixa que corre cruzando a foto: a foto termina 40px antes dela
        const faixa = faixas.find((f) => f.t > t + 200 && f.t < b);
        if (faixa) b = faixa.t - 40;
        if (l === r.l && t === r.t && b === r.b) continue;
        const st = e.style;
        const px = (v) => parseFloat(v) || 0;
        if (st.left) st.left = `${px(st.left) + (l - r.l)}px`;
        if (st.top) st.top = `${px(st.top) + (t - r.t)}px`;
        st.width = `${rr - l}px`;
        st.height = `${b - t}px`;
        st.aspectRatio = "auto";
        st.borderRadius = "28px";
        st.overflow = "hidden";
        if (e.tagName === "IMG") { st.objectFit = "cover"; st.objectPosition = "50% 30%"; } else st.backgroundPosition = "50% 30%";
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    // celular: menu do topo empilhado (4+ itens curtos um embaixo do outro) sai; no topo ficam o nome e o botão do WhatsApp.
    // a foto grande do topo ganha canto arredondado, como no computador
    await page.evaluate(() => {
      const m = document.querySelector(".pgm");
      if (!m) return;
      const B = m.getBoundingClientRect();
      const itens = [...m.querySelectorAll("[data-t]")].filter((t) => { const r = t.getBoundingClientRect(), x = t.textContent.trim(); return x && x.length <= 20 && !x.includes("\n") && r.top - B.top < 700 && !t.closest("a,button"); });
      const porColuna = new Map();
      for (const t of itens) { const k = Math.round(t.getBoundingClientRect().left / 6); porColuna.set(k, [...(porColuna.get(k) ?? []), t]); }
      for (const grupo of porColuna.values()) {
        if (grupo.length < 4) continue;
        const rs = grupo.map((t) => t.getBoundingClientRect()).sort((a, b) => a.top - b.top);
        const seguidos = rs.every((r, i) => i === 0 || r.top - rs[i - 1].bottom < 40);
        if (!seguidos) continue;
        for (const t of grupo) t.style.display = "none";
        // a caixa dos links ficou vazia (e ainda abria vão): sai também
        let barra = grupo[0].parentElement;
        while (barra && barra !== m && [...barra.children].every((c) => getComputedStyle(c).display === "none")) { barra.style.display = "none"; barra = barra.parentElement; }
        // sobrou nome + botão empilhados numa pílula alta: vira uma linha só (nome à esquerda, botão à direita)
        const vis = barra && barra !== m ? [...barra.children].filter((c) => getComputedStyle(c).display !== "none") : [];
        const rb = barra?.getBoundingClientRect();
        if (vis.length !== 2 || rb.top - B.top > 300 || rb.height < 100) continue;
        const [nome, botao] = vis;
        Object.assign(barra.style, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px 8px 8px 20px", height: "auto" });
        Object.assign(nome.style, { flex: "1 1 auto", minWidth: "0" });
        Object.assign(botao.style, { flex: "0 0 auto", width: "auto", padding: "13px 16px" });
        for (const t of botao.querySelectorAll("*")) Object.assign(t.style, { width: "auto", fontSize: "14px", whiteSpace: "nowrap" });
        // não coube na linha: volta a empilhar, mas sem o vão
        if (botao.getBoundingClientRect().right > barra.getBoundingClientRect().right - 4) Object.assign(barra.style, { flexDirection: "column", alignItems: "stretch", gap: "12px", padding: "16px" });
      }
      const foto = [...m.querySelectorAll("img,[data-r],[data-i]")].find((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return (e.tagName === "IMG" || c.backgroundImage.includes("url(")) && r.width >= 300 && r.height >= 250 && r.top - B.top < 900 && c.visibility === "visible"; });
      if (foto) {
        // a foto costuma estar dentro de uma moldura do mesmo tamanho: arredonda as duas e dá respiro embaixo
        const r0 = foto.getBoundingClientRect();
        let fora = foto;
        for (let p = foto.parentElement; p && p !== m; p = p.parentElement) {
          const r = p.getBoundingClientRect();
          if (Math.abs(r.width - r0.width) > 4 || Math.abs(r.height - r0.height) > 4) break;
          fora = p;
        }
        for (let e = foto; e; e = e === fora ? null : e.parentElement) { e.style.borderRadius = "20px"; e.style.overflow = "hidden"; }
        fora.style.marginBottom = "28px";
      }
    });
    // celular: cartão de vidro (degradê + brilho interno) que só guarda imagem escondida vira mancha vazia: sai
    // (no computador ele some junto com o vão; no celular ficava a mancha laranja borrada)
    await page.evaluate(() => {
      const m = document.querySelector(".pgm");
      if (!m) return;
      const visivel = (x) => { const c = getComputedStyle(x), r = x.getBoundingClientRect(); return c.visibility === "visible" && c.display !== "none" && r.width > 2 && r.height > 2; };
      for (const e of [...m.querySelectorAll("div")]) {
        const c = getComputedStyle(e);
        if (!(/gradient\(/.test(c.backgroundImage) && /inset/.test(c.boxShadow))) continue;
        const vazio = ![...e.querySelectorAll("img,svg,i")].some(visivel) && !e.textContent.trim();
        if (vazio) e.remove();
      }
    });
    // computador e celular: pílula ou caixa cujo texto o designer tirou ("") e que não guarda ícone nem imagem fica vazia: sai
    await page.evaluate(() => {
      const temFundo = (c) => (c.backgroundColor !== "rgba(0, 0, 0, 0)" && c.backgroundColor !== "transparent") || c.backgroundImage !== "none" || parseFloat(c.borderTopWidth) > 0;
      for (const e of [...document.querySelectorAll(".pg div, .pgm div")]) {
        if (!e.querySelector("[data-t]") || e.textContent.trim() || !temFundo(getComputedStyle(e))) continue;
        const desenho = [...e.querySelectorAll("img,svg,i,iframe,[data-r]")].some((x) => !/visibility:\s*hidden|display:\s*none/.test(x.getAttribute("style") || ""));
        if (!desenho) e.style.display = "none";
      }
    });
    // celular: texto que o conversor perdeu (título absoluto entre ornamentos) volta para perto dos vizinhos dele,
    // e 3+ molduras de foto em pilha viram um trilho que anda sozinho (galeria comprida demais no celular)
    await page.evaluate(() => {
      const m = document.querySelector(".pgm"), pg = document.querySelector(".pg");
      if (!m || !pg) return;
      const noCelular = new Set([...m.querySelectorAll("[data-t]")].map((e) => e.dataset.t));
      for (const t of pg.querySelectorAll("[data-t]")) {
        if (noCelular.has(t.dataset.t) || !t.textContent.trim()) continue;
        const vizinho = [...t.parentElement.querySelectorAll("[data-i]")].map((x) => m.querySelector(`[data-i="${x.dataset.i}"]`)).find(Boolean);
        if (!vizinho) continue;
        const st = t.getAttribute("style") || "";
        const fs = Number(/font-size:([\d.]+)px/.exec(st)?.[1] || 20);
        const novo = t.cloneNode(true);
        novo.setAttribute("style", st.replace(/(^|;)\s*(position|left|top|right|bottom|width|height|line-height|font-size):[^;]*/g, "") + `;position:relative;width:auto;max-width:100%;align-self:stretch;z-index:1;text-wrap:balance;line-height:1.15;font-size:${Math.max(16, Math.round(fs > 28 ? fs * 0.7 : fs * 0.95))}px`);
        vizinho.after(novo);
        const pai = vizinho.parentElement, gap = parseFloat(getComputedStyle(pai).rowGap) || 0;
        if (gap > 40) pai.style.gap = "14px";
      }
      const moldura = (e) => !e.querySelector("[data-t]") && e.getBoundingClientRect().height >= 150 && (e.matches("[data-r]") || !!e.querySelector("[data-r],img:not([src$='.svg']):not([src^='data:'])") || /url\(/.test(getComputedStyle(e).backgroundImage));
      for (const pai of [...m.querySelectorAll("section, section div")]) {
        if (pai.classList.contains("m-trilho") || pai.closest(".m-trilho")) continue;
        const filhos = [...pai.children];
        for (let i = 0; i < filhos.length; ) {
          let j = i;
          while (j < filhos.length && moldura(filhos[j])) j++;
          if (j - i >= 3) {
            const trilho = document.createElement("div");
            trilho.className = "m-trilho";
            trilho.setAttribute("style", "display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;width:calc(100% + 40px);margin:0 -20px;padding:0 20px 8px;position:relative;z-index:1;align-self:stretch");
            filhos[i].before(trilho);
            for (const f of filhos.slice(i, j)) {
              f.setAttribute("style", (f.getAttribute("style") || "") + ";flex:0 0 78%;scroll-snap-align:center;max-width:none");
              trilho.append(f);
            }
          }
          i = Math.max(j, i + 1);
        }
      }
    });

    await page.setViewportSize({ width: 1920, height: 1000 });

    // fotos fora da tela também precisam carregar para o print
    await page.evaluate(() => document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.dataset.fxLazy = "1"; i.loading = "eager"; }));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 30000 }).catch(() => null);
    await page.evaluate(() => document.fonts.ready);

    // 2) ícone com nome que não existe no Phosphor fica vazio: vira um genérico
    await page.evaluate(() => {
      for (const i of document.querySelectorAll('i[class*="ph-"]')) {
        const c = getComputedStyle(i, "::before").content;
        if (!c || c === "none" || c === "normal" || c === '""') i.className = "ph-duotone ph-seal-check";
      }
    });

    // 3) contraste
    const regras = [];
    for (const [escopo, largura, altura] of [[".pg", 1920, 1000], [".pgm", 390, 844]]) {
      await page.setViewportSize({ width: largura, height: altura });
      await page.waitForTimeout(400);
      const caixas = await page.evaluate((escopo) => {
        const cor = (c) => {
          const m = /rgba?\(([^)]+)\)/.exec(c);
          if (!m) return null;
          const p = m[1].split(",").map(Number);
          return p.length === 4 && p[3] < 0.5 ? null : p.slice(0, 3);
        };
        return [...document.querySelectorAll(`${escopo} [data-t]`)]
          .map((el) => {
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return null;
            const comTexto = [el, ...el.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
            const cores = comTexto
              .map((e) => getComputedStyle(e))
              .filter((s) => !/text/.test(s.webkitBackgroundClip || s.backgroundClip || ""))
              .map((s) => cor(s.color))
              .filter(Boolean);
            const st = getComputedStyle(el);
            const fs = parseFloat(st.fontSize), peso = Number(st.fontWeight) || 400;
            return { id: el.dataset.t, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, cores, grande: fs >= 24 || (fs >= 18.6 && peso >= 700) };
          })
          .filter(Boolean);
      }, escopo);
      // celular: decoração do layout (asset do Figma, sem texto) que no fundo real vira mancha lisa e só abre buraco
      const decor = escopo !== ".pgm" ? [] : await page.evaluate(() =>
        [...document.querySelectorAll(".pgm [data-i]:not([data-r]):not(iframe)")]
          .filter((e) => !e.closest(".m-trilho") && !e.querySelector("[data-t]") && /\/pg\//.test((e.getAttribute("src") || "") + getComputedStyle(e).backgroundImage))
          .map((e, k) => {
            const r = e.getBoundingClientRect();
            e.dataset.fxDecor = String(k);
            return { k, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
          })
          .filter((c) => c.h >= 120 && c.w >= 120),
      );
      const esconde = await page.addStyleTag({ content: "[data-t]{visibility:hidden!important}*{animation:none!important;transition:none!important}" });
      await page.waitForTimeout(150);
      const png = await page.screenshot({ fullPage: true, type: "png" });
      await esconde.evaluate((e) => e.remove());
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const k = info.width / largura;
      const espalhamento = (c) => {
        const x0 = Math.max(0, Math.floor(c.x * k)), y0 = Math.max(0, Math.floor(c.y * k));
        const x1 = Math.min(info.width, Math.ceil((c.x + c.w) * k)), y1 = Math.min(info.height, Math.ceil((c.y + c.h) * k));
        const ls = [];
        for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * info.width + x) * 3; ls.push(lum(data[i], data[i + 1], data[i + 2])); }
        ls.sort((a, b) => a - b);
        return ls.length ? ls[Math.floor(ls.length * 0.9)] - ls[Math.floor(ls.length * 0.1)] : 1;
      };
      const mortas = decor.filter((c) => espalhamento(c) < 0.1).map((c) => String(c.k));
      if (mortas.length) await page.evaluate((mortas) => {
        for (const k of mortas) {
          let el = document.querySelector(`[data-fx-decor="${k}"]`);
          // sobe enquanto o que sobra em volta não tem conteúdo (moldura com borda só para a decoração)
          while (el && el.parentElement && !el.parentElement.matches(".pgm") && ![...el.parentElement.children].some((x) => x !== el && x.querySelector?.("[data-t],img,iframe,[data-r],i") || (x !== el && x.matches?.("[data-t],img,iframe,[data-r],i")))) el = el.parentElement;
          el?.remove();
        }
      }, mortas);
      await page.evaluate(() => document.querySelectorAll("[data-fx-decor]").forEach((e) => e.removeAttribute("data-fx-decor")));
      for (const c of caixas) {
        if (!c.cores.length) continue;
        const x0 = Math.max(0, Math.floor(c.x * k)), y0 = Math.max(0, Math.floor(c.y * k));
        const x1 = Math.min(info.width, Math.ceil((c.x + c.w) * k)), y1 = Math.min(info.height, Math.ceil((c.y + c.h) * k));
        if (x1 <= x0 || y1 <= y0) continue;
        const ls = [];
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * info.width + x) * 3; ls.push(lum(data[i], data[i + 1], data[i + 2])); }
        ls.sort((a, b) => a - b);
        const meio = ls[Math.floor(ls.length / 2)], p10 = ls[Math.floor(ls.length * 0.1)], p90 = ls[Math.floor(ls.length * 0.9)];
        const minimo = c.grande ? 3 : 4.5;
        const agitado = p90 - p10 > 0.25; // foto com muita variação atrás do texto
        const pior = Math.min(...c.cores.map((cc) => razao(lum(...cc), meio)));
        const piorExtremo = Math.min(...c.cores.map((cc) => Math.min(razao(lum(...cc), p10), razao(lum(...cc), p90))));
        const sel = `${escopo} [data-t="${c.id}"],${escopo} [data-t="${c.id}"] *`;
        if (pior >= minimo && !(agitado && piorExtremo < 1.8)) continue;
        if (pior >= minimo) {
          // a cor serve, mas a foto atrás é agitada: só uma sombra para separar
          const claro = lum(...c.cores[0]) > 0.4;
          regras.push(`${sel}{text-shadow:${claro ? "0 1px 3px rgba(0,0,0,.55),0 2px 16px rgba(0,0,0,.55)" : "0 0 10px rgba(255,255,255,.7)"}!important}`);
          continue;
        }
        const usaClaro = razao(lum(...CLARO), meio) >= razao(lum(...ESCURO), meio);
        const nova = usaClaro ? CLARO : ESCURO;
        const sombra = agitado || razao(lum(...nova), meio) < minimo ? (usaClaro ? ";text-shadow:0 1px 3px rgba(0,0,0,.6),0 2px 18px rgba(0,0,0,.6)!important" : ";text-shadow:0 0 12px rgba(255,255,255,.8)!important") : "";
        regras.push(`${sel}{color:rgb(${nova.join(",")})!important${sombra}}`);
      }
    }

    await page.evaluate(() => document.querySelectorAll("img[data-fx-lazy]").forEach((i) => { i.loading = "lazy"; i.removeAttribute("data-fx-lazy"); }));
    let html = "<!doctype html>\n" + (await page.evaluate(() => document.documentElement.outerHTML));
    html = html.replace(/<!--fx-script-(\d+)-->/g, (_, n) => scripts[Number(n)] ?? "");
    if (regras.length) html = html.replace(/<\/head>/i, `<style data-fx="contraste">\n${regras.join("\n")}\n</style>\n</head>`);
    fs.writeFileSync(sai, html);
    console.log(JSON.stringify({ contraste: regras.length, faixas: faixas.length }));
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
