// Conversor Figma → HTML. Roda DENTRO do Figma (aba logada), com a API de plugin (`figma`).
// Carregado por /api/figma-receber (GET) e grava os arquivos por /api/figma-receber (POST) em modelos/pg/<pasta>/.
// Fidelidade: posições, tamanhos, auto-layout (flex), CSS do Dev Mode, textos com estilos, vetores em SVG e as imagens originais.
// Cada texto ganha data-t, cada imagem data-i, para o Claude trocar só o conteúdo depois.
(() => {
  const CHAVE = "__CHAVE_FIGMA__"; // trocada por /api/figma-receber (GET) pela chave de dados/figma-chave.txt
  const URL_REC = "http://localhost:3000/api/figma-receber";
  const VETOR = new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON", "ELLIPSE", "REGULAR_POLYGON"]);
  const CONTAINER = new Set(["FRAME", "GROUP", "INSTANCE", "COMPONENT", "COMPONENT_SET", "SECTION"]);
  const TIRAR = new Set(["width", "height", "position", "left", "top", "right", "bottom", "transform", "flex", "flex-grow", "flex-shrink", "flex-basis", "align-self", "leading-trim", "text-edge", "transform-origin"]);

  const enviar = async (pasta, arquivo, conteudo, base64 = false) => {
    for (let i = 0; i < 3; i++) {
      const r = await fetch(URL_REC, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ chave: CHAVE, pasta, arquivo, conteudo, base64 }) }).catch((e) => ({ ok: false, status: String(e) }));
      if (r.ok) return;
      if (i === 2) throw new Error(`${arquivo}: ${r.status}`);
    }
  };
  const b64 = (u8) => {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const ext = (u8) => (u8[0] === 0x89 ? "png" : u8[0] === 0xff ? "jpg" : u8[0] === 0x47 ? "gif" : u8[0] === 0x52 ? "webp" : "png");
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const px = (v) => `${Math.round(v * 100) / 100}px`;
  const cor = (c, a = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${Math.round(a * 1000) / 1000})`;

  // matriz afim 2x3 [[a,c,tx],[b,d,ty]] → posição relativa ao container
  const inv = ([[a, c, e], [b, d, f]]) => {
    const det = a * d - b * c;
    return [[d / det, -c / det, (c * f - d * e) / det], [-b / det, a / det, (b * e - a * f) / det]];
  };
  const mul = ([[a1, c1, e1], [b1, d1, f1]], [[a2, c2, e2], [b2, d2, f2]]) => [
    [a1 * a2 + c1 * b2, a1 * c2 + c1 * d2, a1 * e2 + c1 * f2 + e1],
    [b1 * a2 + d1 * b2, b1 * c2 + d1 * d2, b1 * e2 + d1 * f2 + f1],
  ];

  // fontes pagas/locais do Figma → a mais parecida que carrega na web (Google Fonts; Satoshi vem da Fontshare)
  const TROCA_FONTE = {
    "Codec Warm Trial": "Nunito",
    "SF Pro Display": "Inter",
    "SF Pro": "Inter",
    "SF Pro Text": "Inter",
    "Gilroy-SemiBold": "Plus Jakarta Sans|600",
    Gilroy: "Plus Jakarta Sans",
    "Roobert PRO": "Manrope",
    "Neue Haas Grotesk Display Pro": "Inter Tight",
    Aeonik: "Inter",
    "Richmond Display": "Playfair Display",
    "Helvetica Neue": "Inter",
    Helvetica: "Inter",
  };
  const SISTEMA_FONTE = new Set(["Times New Roman", "Arial", "Georgia"]);
  const SERIF = /serif|times|georgia|playfair|richmond/i;
  function fonte(fam) {
    const [web, peso] = (TROCA_FONTE[fam] || fam).split("|");
    const generica = SERIF.test(web) && !/sans/i.test(web) ? "serif" : "sans-serif";
    const apple = /^SF Pro/.test(fam) ? "-apple-system,BlinkMacSystemFont," : "";
    return { web, peso: peso ? Number(peso) : 0, google: !SISTEMA_FONTE.has(web) && web !== "Satoshi", css: `${apple}'${web}',${generica}` };
  }
  const ehVaga = (n) =>
    n.type === "RECTANGLE" && n.width >= 150 && n.height >= 150 && n.parent && "children" in n.parent &&
    n.parent.children.filter((c) => c.visible && c.type === "RECTANGLE" && Math.abs(c.width - n.width) < 3 && Math.abs(c.height - n.height) < 3).length >= 3;
  const temImagem = (n) => "fills" in n && Array.isArray(n.fills) && n.fills.some((p) => p.type === "IMAGE" && p.visible !== false);
  const soVetor = (n) => {
    if (VETOR.has(n.type)) return !temImagem(n);
    if (!CONTAINER.has(n.type) || !("children" in n) || !n.children.length) return false;
    if (temImagem(n)) return false;
    return n.children.every((c) => !c.visible || soVetor(c));
  };
  const temMascara = (n) => "children" in n && n.children.some((c) => c.visible && c.isMask);
  // botão: auto-layout pintado, baixo, com 1 ou 2 textos curtos (vira link do WhatsApp na prévia)
  const ehBotao = (n) => "layoutMode" in n && n.layoutMode !== "NONE" && n.height <= 120 && n.width <= 700 && ((Array.isArray(n.fills) && n.fills.some((f) => f.visible !== false && (f.opacity ?? 1) > 0.05)) || (Array.isArray(n.strokes) && n.strokes.some((f) => f.visible !== false))) && (() => { const ts = n.findAll((x) => x.type === "TEXT" && x.visible); return ts.length >= 1 && ts.length <= 2 && ts.reduce((s, t) => s + t.characters.length, 0) <= 45; })();

  async function converter(no, pasta) {
    const ctx = { pasta, nImg: 0, nTxt: 0, imgs: new Map(), arquivos: [], textos: [], imagens: [], fontes: new Map(), avisos: [] };

    async function urlImagem(hash) {
      if (ctx.imgs.has(hash)) return ctx.imgs.get(hash);
      const img = figma.getImageByHash(hash);
      const u8 = img ? await img.getBytesAsync() : null;
      if (!u8) return "";
      const nome = `f${ctx.imgs.size + 1}.${ext(u8)}`;
      await enviar(pasta, nome, b64(u8), true);
      ctx.imgs.set(hash, nome);
      return nome;
    }

    const memoCss = new Map();
    async function cssDe(n) {
      if (!memoCss.has(n.id)) memoCss.set(n.id, await cssDe0(n));
      return { ...memoCss.get(n.id) };
    }
    async function cssDe0(n) {
      let css = {};
      try {
        css = await n.getCSSAsync();
      } catch {
        /* nós sem CSS */
      }
      const out = {};
      for (const [k, v] of Object.entries(css)) if (!TIRAR.has(k)) out[k] = v.replace(/\s*\/\*.*?\*\//g, "");
      // "leading trim" do Figma (caixa do texto cortada na altura das maiúsculas) = text-box do CSS
      if (css["leading-trim"]) out["text-box"] = "trim-both cap alphabetic";
      if (out["font-family"]) {
        const f = fonte(out["font-family"].replace(/^var\([^,]+,\s*(.+)\)$/, "$1").replace(/["']/g, "").trim());
        out["font-family"] = f.css;
        if (f.peso && (!out["font-weight"] || out["font-weight"] === "400")) out["font-weight"] = String(f.peso);
      }
      const comImagem = Object.keys(out).filter((k) => out[k].includes("<path-to-image>"));
      if (comImagem.length) {
        const hashes = n.fills.filter((p) => p.type === "IMAGE" && p.visible !== false).map((p) => p.imageHash);
        let i = 0;
        const urls = [];
        for (const h of hashes) urls.push(await urlImagem(h));
        for (const k of comImagem) out[k] = out[k].replace(/url\(<path-to-image>\)/g, () => `url(${urls[i++] ?? ""})`).replace(/ lightgray /g, " ");
      }
      return out;
    }

    // posição/tamanho do nó dentro do pai
    function caixa(n, pai, origemPai, exportado) {
      const st = {};
      const fluxo = pai && "layoutMode" in pai && pai.layoutMode !== "NONE" && n.layoutPositioning !== "ABSOLUTE";
      if (fluxo) {
        st.position = "relative";
        const horiz = pai.layoutMode === "HORIZONTAL";
        const sh = n.layoutSizingHorizontal, sv = n.layoutSizingVertical;
        if (sh === "FILL") Object.assign(st, horiz ? { flex: "1 1 0", "min-width": "0" } : { "align-self": "stretch" });
        else if (sh === "FIXED" || exportado || n.type !== "TEXT") st.width = px(n.width);
        if (sv === "FILL") Object.assign(st, horiz ? { "align-self": "stretch" } : { flex: "1 1 0", "min-height": "0" });
        else if (sv === "FIXED" || exportado || (n.type !== "TEXT" && !(n.layoutMode && n.layoutMode !== "NONE"))) st.height = px(n.height);
        if (n.layoutMode && n.layoutMode !== "NONE") {
          if (sh === "HUG") delete st.width;
          if (sv === "HUG") delete st.height;
        }
        if (n.type === "LINE") {
          const em_pe = Math.abs(Math.abs(n.rotation) - 90) < 1;
          st.width = px(em_pe ? Math.max(1, n.strokeWeight || 1) : n.width);
          st.height = px(em_pe ? n.width : Math.max(1, n.strokeWeight || 1));
        }
        st["flex-shrink"] = st.flex ? undefined : "0";
        return st;
      }
      st.position = "absolute";
      if (exportado) {
        const rb = (exportado === "render" && n.absoluteRenderBounds) || n.absoluteBoundingBox;
        Object.assign(st, { left: px(rb.x - origemPai[0][2]), top: px(rb.y - origemPai[1][2]), width: px(rb.width), height: px(rb.height) });
        return st;
      }
      const rel = mul(inv(origemPai), n.absoluteTransform);
      st.left = px(rel[0][2]);
      st.top = px(rel[1][2]);
      const [[a, c], [b, d]] = rel;
      if (Math.abs(a - 1) > 1e-3 || Math.abs(d - 1) > 1e-3 || Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3) {
        st.transform = `matrix(${[a, b, c, d].map((v) => Math.round(v * 1e4) / 1e4).join(",")},0,0)`;
        st["transform-origin"] = "0 0";
      }
      if (n.type === "TEXT") {
        if (n.textAutoResize === "WIDTH_AND_HEIGHT") st["white-space"] = "nowrap";
        else st.width = px(n.width);
        if (n.textAutoResize === "NONE" || n.textAutoResize === "TRUNCATE") st.height = px(n.height);
      } else {
        st.width = px(n.width);
        st.height = px(n.type === "LINE" ? Math.max(1, n.strokeWeight || 1) : n.height);
      }
      return st;
    }

    const estilo = (o) =>
      Object.entries(o)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => `${k}:${String(v).replace(/"/g, "'")}`)
        .join(";");

    const idTexto = new Map();
    async function texto(n, st, tam = (v) => v) {
      const css = await cssDe(n);
      delete css.color;
      const segs = n.getStyledTextSegments(["fontName", "fontSize", "fills", "textDecoration", "textCase", "letterSpacing", "lineHeight", "fontWeight"]);
      const base = segs[0];
      const spanCss = (s) => {
        const o = {};
        if (s.fontName.family !== base.fontName.family) o["font-family"] = fonte(s.fontName.family).css;
        if (s.fontWeight !== base.fontWeight || s.fontName.family !== base.fontName.family) o["font-weight"] = s.fontWeight;
        if (/italic/i.test(s.fontName.style)) o["font-style"] = "italic";
        if (s.fontSize !== base.fontSize) o["font-size"] = px(tam(s.fontSize));
        const f = s.fills.find((p) => p.visible !== false);
        if (f && f.type === "SOLID") o.color = cor(f.color, f.opacity ?? 1);
        else if (f && f.type.startsWith("GRADIENT")) o.color = cor(f.gradientStops[0].color, f.gradientStops[0].color.a);
        if (s.textDecoration === "UNDERLINE") o["text-decoration"] = "underline";
        if (s.textDecoration === "STRIKETHROUGH") o["text-decoration"] = "line-through";
        if (s.textCase === "UPPER") o["text-transform"] = "uppercase";
        if (s.textCase === "LOWER") o["text-transform"] = "lowercase";
        return o;
      };
      for (const s of segs) {
        const fo = fonte(s.fontName.family);
        if (!ctx.fontes.has(fo.web)) ctx.fontes.set(fo.web, new Set());
        ctx.fontes.get(fo.web).add(`${/italic/i.test(s.fontName.style) ? 1 : 0},${fo.peso || s.fontWeight}`);
      }
      const bf = base.fills.find((p) => p.visible !== false);
      const corBase = bf && bf.type === "SOLID" ? cor(bf.color, bf.opacity ?? 1) : bf ? cor(bf.gradientStops[0].color, 1) : "inherit";
      const html = segs
        .map((s) => {
          const t = esc(s.characters).split(String.fromCharCode(8232)).join("<br>").split(String.fromCharCode(10)).join("<br>");
          const o = spanCss(s);
          delete o.color;
          const c = spanCss(s).color;
          if (c && c !== corBase) o.color = c;
          return Object.keys(o).length ? `<span style="${estilo(o)}">${t}</span>` : t;
        })
        .join("");
      if (tam(base.fontSize) !== base.fontSize) {
        css["font-size"] = px(tam(base.fontSize));
        const lh = /^([0-9.]+)px$/.exec(css["line-height"] || "");
        if (lh) css["line-height"] = String(Math.min(1.55, Math.round((Number(lh[1]) / base.fontSize) * 100) / 100));
      }
      if (idTexto.has(n.id)) return `<div data-t="${idTexto.get(n.id)}" style="${estilo({ ...css, color: corBase, margin: "0", ...st })}">${html}</div>`;
      const id = ++ctx.nTxt;
      idTexto.set(n.id, id);
      ctx.textos.push({ id, nome: n.name, texto: n.characters, tamanho: base.fontSize, peso: base.fontWeight, largura: Math.round(n.width), maiusculas: base.textCase === "UPPER" });
      const alV = { TOP: "flex-start", CENTER: "center", BOTTOM: "flex-end" }[n.textAlignVertical];
      const extra = n.textAutoResize === "NONE" && alV !== "flex-start" ? { display: "flex", "flex-direction": "column", "justify-content": alV } : {};
      const inner = extra.display ? `<span>${html}</span>` : html;
      return `<div data-t="${id}" style="${estilo({ ...css, color: corBase, margin: "0", ...st, ...extra })}">${inner}</div>`;
    }

    const exportados = new Map();
    async function exportar(n, st, comoPng) {
      const ja = exportados.get(n.id);
      if (ja) return `<img data-i="${ja.id}" src="${ja.nome}" alt="" loading="lazy" style="${estilo({ display: "block", "max-width": st.position === "absolute" ? "none" : "100%", ...st })}">`;
      const id = ++ctx.nImg;
      let nome;
      if (comoPng) {
        const u8 = await n.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 }, useAbsoluteBounds: st.position !== "absolute" });
        nome = `n${id}.png`;
        await enviar(pasta, nome, b64(u8), true);
      } else {
        const svg = await n.exportAsync({ format: "SVG_STRING", svgIdAttribute: false, useAbsoluteBounds: st.position !== "absolute" });
        nome = `v${id}.svg`;
        await enviar(pasta, nome, svg);
      }
      exportados.set(n.id, { id, nome });
      // recorte com máscara: onde fica a foto dentro dele (em %), para trocar só a foto e manter o resto do desenho
      let foto;
      if (comoPng && n.findAll) {
        const rb = (st.position === "absolute" && n.absoluteRenderBounds) || n.absoluteBoundingBox;
        const fs = n.findAll((x) => x.visible && temImagem(x)).map((x) => ({ x, b: x.absoluteBoundingBox })).filter((q) => q.b);
        const m = fs.sort((a, b) => b.b.width * b.b.height - a.b.width * a.b.height)[0];
        if (m) {
          const x1 = Math.max(m.b.x, rb.x), y1 = Math.max(m.b.y, rb.y), x2 = Math.min(m.b.x + m.b.width, rb.x + rb.width), y2 = Math.min(m.b.y + m.b.height, rb.y + rb.height);
          const pct = (v) => Math.round(v * 1000) / 10;
          if (x2 > x1 && y2 > y1) foto = { x: pct((x1 - rb.x) / rb.width), y: pct((y1 - rb.y) / rb.height), w: pct((x2 - x1) / rb.width), h: pct((y2 - y1) / rb.height) };
        }
      }
      ctx.imagens.push({ id, nome: n.name, arquivo: nome, tipo: comoPng ? "raster" : "vetor", w: Math.round(n.width), h: Math.round(n.height), ...(foto ? { foto } : {}) });
      return `<img data-i="${id}" src="${nome}" alt="" style="${estilo({ ...st, display: "block", "max-width": "none" })}">`;
    }

    const idFundo = new Map();
    async function render(n, pai, origemPai) {
      if (!n.visible) return "";
      if (n.isMask) return ""; // a máscara entra no PNG do grupo pai
      // ícones/vetores e grupos com máscara viram arquivo; o resto vira HTML
      const vira = soVetor(n) ? "svg" : temMascara(n) ? "png" : null;
      if (vira) {
        if (!n.absoluteRenderBounds) return ""; // nada visível para desenhar
        const st = caixa(n, pai, origemPai, "render");
        try {
          return await exportar(n, st, vira === "png");
        } catch (e) {
          ctx.avisos.push(`${n.id} ${n.name}: ${e.message}`);
          return "";
        }
      }
      const st = caixa(n, pai, origemPai, null);
      if (n.type === "TEXT") return texto(n, st);
      const css = await cssDe(n);
      if ("clipsContent" in n && n.clipsContent) css.overflow = "hidden";
      if ("opacity" in n && n.opacity < 1) css.opacity = String(Math.round(n.opacity * 1000) / 1000);
      const filhos = [];
      if ("children" in n) for (const c of n.children) filhos.push(await render(c, n, n.absoluteTransform));
      const auto = "layoutMode" in n && n.layoutMode !== "NONE";
      if (auto && !css.display) css.display = "flex";
      if (auto && n.layoutMode === "VERTICAL") css["flex-direction"] = "column";
      if (auto && n.layoutWrap === "WRAP") css["flex-wrap"] = "wrap";
      // vaga de foto: retângulo liso repetido lado a lado (ex.: galeria de resultados vazia no layout)
      const vaga = !temImagem(n) && ehVaga(n);
      if (vaga) {
        idFundo.set(n.id, ++ctx.nImg);
        ctx.imagens.push({ id: ctx.nImg, nome: n.name, arquivo: "", tipo: "vaga", w: Math.round(n.width), h: Math.round(n.height) });
      }
      const fig = vaga ? ` data-i="${ctx.nImg}"` : temImagem(n) ? ` data-i="${++ctx.nImg}"` : "";
      if (fig && !vaga) idFundo.set(n.id, ctx.nImg);
      if (fig && !vaga) ctx.imagens.push({ id: ctx.nImg, nome: n.name, arquivo: ((css.background || css["background-image"] || "").match(/url\(([^)]+)\)/) || [])[1], tipo: "fundo", w: Math.round(n.width), h: Math.round(n.height) });
      const tag = n.type === "RECTANGLE" ? "div" : "div";
      return `<${tag} data-n="${esc(n.name).replace(/"/g, "&quot;").slice(0, 40)}"${fig}${ehBotao(n) ? ' data-b="1"' : ""} style="${estilo({ ...css, ...st })}">${filhos.join("")}</${tag}>`;
    }

    // ---------- versão celular: mesmos assets, blocos reorganizados em coluna ----------
    const MW = 350; // largura útil do celular (390 - margens)
    const tamM = (v) => (v <= 18 ? v : Math.round(18 + (v - 18) * 0.55));
    const encolher = (v, lim, fator, min) => (v > lim ? Math.max(min, Math.round(v * fator)) : v);
    const ehForma = (c) => c.type !== "TEXT" && (!("children" in c) || !c.children.some((x) => x.visible));
    const caixaAbs = (c) => c.absoluteBoundingBox || { x: 0, y: 0, width: c.width, height: c.height };
    const visiveis = (n) => ("children" in n ? n.children.filter((c) => c.visible && !c.isMask && caixaAbs(c).width > 0) : []);
    const ehAuto = (n) => "layoutMode" in n && n.layoutMode !== "NONE";
    const pinta = (n) =>
      (Array.isArray(n.fills) && n.fills.some((f) => f.visible !== false && (f.opacity ?? 1) > 0.02)) ||
      (Array.isArray(n.strokes) && n.strokes.some((f) => f.visible !== false)) ||
      (Array.isArray(n.effects) && n.effects.some((e) => e.visible !== false));
    const dentro = (a, b) => {
      // centro de a dentro da caixa de b
      const A = caixaAbs(a), B = caixaAbs(b), cx = A.x + A.width / 2, cy = A.y + A.height / 2;
      return cx >= B.x && cx <= B.x + B.width && cy >= B.y && cy <= B.y + B.height;
    };
    const cruza = (a, b) => {
      const A = caixaAbs(a), B = caixaAbs(b);
      const w = Math.min(A.x + A.width, B.x + B.width) - Math.max(A.x, B.x), h = Math.min(A.y + A.height, B.y + B.height) - Math.max(A.y, B.y);
      return w > 0 && h > 0 ? (w * h) / Math.min(A.width * A.height, B.width * B.height) : 0;
    };
    const pequeno = (n) => caixaAbs(n).width <= MW && caixaAbs(n).height <= 400;
    const corFundoPagina = () => {
      const f = Array.isArray(no.fills) && no.fills.find((p) => p.type === "SOLID" && p.visible !== false);
      return f ? cor(f.color, 1) : "rgba(0,0,0,1)";
    };

    function tamanhoM(c) {
      const w = caixaAbs(c).width;
      return w >= 300 ? { width: "100%" } : { width: px(w), "max-width": "100%" };
    }

    async function exportarOuNada(c, st) {
      if (!c.absoluteRenderBounds) return "";
      try {
        return await exportar(c, st, !soVetor(c));
      } catch {
        return "";
      }
    }

    // grupos e molduras sem pintura própria não existem no celular: os filhos sobem para o pai
    function achatar(itens) {
      const out = [];
      for (const c of itens) {
        const transparente = c.type === "GROUP" || (["FRAME", "INSTANCE", "COMPONENT"].includes(c.type) && !ehAuto(c) && !pinta(c));
        if (transparente && !soVetor(c) && !temMascara(c) && !pequeno(c) && "children" in c) out.push(...achatar(visiveis(c)));
        else out.push(c);
      }
      return out;
    }

    // forma/imagem que vira fundo do bloco no celular (cobre o bloco inteiro)
    async function camadaFundo(c, posicao) {
      const base = { position: "absolute", inset: "0", width: "100%", height: "100%", "z-index": "0", "pointer-events": "none" };
      if (soVetor(c) || temMascara(c)) {
        const h = await exportarOuNada(c, {});
        return h.replace(/style="[^"]*"/, `style="${estilo({ ...base, "object-fit": "cover", opacity: c.opacity < 1 ? String(c.opacity) : undefined })}"`);
      }
      const css = await cssDe(c);
      const fig = idFundo.has(c.id) ? ` data-i="${idFundo.get(c.id)}"` : "";
      delete css["box-shadow"];
      return `<div${fig} style="${estilo({ ...css, ...base, "border-radius": "0", "background-position": posicao })}"></div>`;
    }

    // desenho decorativo por cima/atrás do texto: fica no mesmo lugar relativo, sem empurrar nada
    async function decoracao(c, caixa) {
      const A = caixaAbs(c), B = caixa;
      const st = { position: "absolute", left: `${((A.x - B.x) / B.width) * 100}%`, top: `${((A.y - B.y) / B.height) * 100}%`, width: `${(A.width / B.width) * 100}%`, height: "auto", "z-index": "0", "pointer-events": "none" };
      return exportarOuNada(c, st);
    }

    // composição pequena (ícone com número, selo, avatar): mantém o desenho do Figma, posições exatas
    async function composicao(n, extras = []) {
      const b = caixaAbs(n);
      const ori = [[1, 0, b.x], [0, 1, b.y]];
      let h = await render(n, null, ori);
      for (const e of extras) h += await render(e, null, ori);
      return `<div style="position:relative;width:${px(b.width)};height:${px(b.height)};flex-shrink:0;max-width:100%;z-index:1">${h}</div>`;
    }

    // filhos posicionados à mão: cartões (forma + o que está dentro), linhas lado a lado, coluna no resto
    async function blocoM(itens, caixa) {
      itens = achatar(itens);
      // decorações (vetores grandes que cruzam texto)
      const decor = itens.filter((c) => soVetor(c) && caixaAbs(c).width > 150 && itens.some((o) => o !== c && !ehForma(o) && !soVetor(o) && cruza(c, o) > 0.3));
      itens = itens.filter((c) => !decor.includes(c));
      // cartões: forma que contém outros itens
      const formas = itens.filter((c) => ehForma(c) && c.type !== "LINE" && caixaAbs(c).width >= 120).sort((a, b) => caixaAbs(a).width * caixaAbs(a).height - caixaAbs(b).width * caixaAbs(b).height);
      const usados = new Set(), cartoes = [];
      for (const f of formas) {
        if (usados.has(f)) continue;
        const area = caixaAbs(f).width * caixaAbs(f).height;
        const de = itens.filter((c) => c !== f && !usados.has(c) && dentro(c, f) && caixaAbs(c).width * caixaAbs(c).height < area * 0.9);
        if (!de.length) continue;
        de.forEach((c) => usados.add(c));
        usados.add(f);
        cartoes.push({ cartao: true, f, de, caixa: caixaAbs(f) });
      }
      // vetor pequeno por cima de uma composição pequena (ex.: símbolo sobre o círculo): desenhados juntos
      const sobre = new Map();
      for (const v of itens.filter((c) => !usados.has(c) && soVetor(c) && caixaAbs(c).width <= 160)) {
        const p = itens.find((c) => c !== v && !usados.has(c) && !ehAuto(c) && !ehForma(c) && pequeno(c) && dentro(v, c));
        if (p) {
          if (!sobre.has(p)) sobre.set(p, []);
          sobre.get(p).push(v);
          usados.add(v);
        }
      }
      const soltos = itens.filter((c) => !usados.has(c)).map((c) => ({ c, caixa: caixaAbs(c), sobre: sobre.get(c) }));
      const tudo = [...cartoes, ...soltos];
      const out = [];
      for (const d of decor) out.push(await decoracao(d, caixa));
      out.push(await linhasM(tudo));
      return out.join("");
    }

    async function cartaoM(k) {
      const css = await cssDe(k.f);
      const fig = idFundo.has(k.f.id) ? ` data-i="${idFundo.get(k.f.id)}"` : "";
      const miolo = await blocoM(k.de, k.caixa);
      return `<div${fig} style="${estilo({ ...css, position: "relative", width: "100%", display: "flex", "flex-direction": "column", "align-items": "center", gap: "16px", padding: "28px 20px", overflow: "hidden", "z-index": "1" })}">${miolo}</div>`;
    }

    async function linhasM(blocos) {
      const ord = [...blocos].sort((a, b) => a.caixa.y - b.caixa.y || a.caixa.x - b.caixa.x);
      const linhas = [];
      for (const k of ord) {
        const b = k.caixa;
        const l = linhas.find(
          (L) =>
            (Math.min(L.y2, b.y + b.height) - Math.max(L.y1, b.y) > 0.5 * Math.min(L.y2 - L.y1, b.height) || (b.height < 4 && b.y >= L.y1 && b.y <= L.y2)) &&
            L.itens.every((o) => Math.min(o.caixa.x + o.caixa.width, b.x + b.width) - Math.max(o.caixa.x, b.x) < 0.1 * Math.min(o.caixa.width, b.width)),
        );
        if (l) {
          l.itens.push(k);
          l.y1 = Math.min(l.y1, b.y);
          l.y2 = Math.max(l.y2, b.y + b.height);
        } else linhas.push({ y1: b.y, y2: b.y + b.height, itens: [k] });
      }
      const out = [];
      for (const L of linhas) {
        L.itens.sort((a, b) => a.caixa.x - b.caixa.x);
        out.push(await linhaM(L.itens));
      }
      return out.join("");
    }

    const umM = (k, compacto) => (k.cartao ? cartaoM(k) : k.sobre ? composicao(k.c, k.sobre) : renderM(k.c, compacto));
    const ehCartao = (k) => k.cartao || pinta(k.c) || temImagem(k.c) || (k.c.findOne && k.c.findOne((x) => temImagem(x)));

    async function linhaM(itens) {
      if (itens.length === 1) return umM(itens[0]);
      const ws = itens.map((k) => k.caixa.width);
      const soma = ws.reduce((a, b) => a + b, 0);
      if (itens.length >= 3 && Math.min(...ws) >= 180 && itens.every(ehCartao)) return carrossel(itens);
      const linhas = itens.filter((k) => !k.cartao && k.c.type === "LINE");
      if (linhas.length && itens.length <= 4) {
        // divisor: linha ─ selo ─ linha
        const filhos = [];
        for (const k of itens) filhos.push(k.c && k.c.type === "LINE" ? `<div style="${estilo({ ...(await cssDe(k.c)), flex: "1 1 0", height: "1px", "min-width": "24px" })}"></div>` : await umM(k, true));
        return `<div style="display:flex;align-items:center;gap:12px;width:100%;position:relative;z-index:1">${filhos.join("")}</div>`;
      }
      const filhos = [];
      const chips = soma <= 560 && Math.max(...ws) <= 180;
      for (const k of itens) filhos.push(await umM(k, chips));
      if (chips) return `<div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:12px;width:100%;position:relative;z-index:1">${filhos.join("")}</div>`;
      return filhos.join("");
    }

    async function carrossel(itens) {
      const filhos = [];
      for (const k of itens) filhos.push(`<div style="flex:0 0 80%;scroll-snap-align:center;display:flex;flex-direction:column">${await umM(k, true)}</div>`);
      return `<div class="m-trilho" style="display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;width:calc(100% + 40px);margin:0 -20px;padding:0 20px 8px;position:relative;z-index:1">${filhos.join("")}</div>`;
    }

    async function cabecalhoM(n) {
      const todos = n.findAll ? n.findAll((x) => x.visible) : [];
      const b0 = caixaAbs(n);
      const logo = todos.find((x) => (soVetor(x) || temImagem(x) || temMascara(x)) && caixaAbs(x).x - b0.x < b0.width * 0.35 && caixaAbs(x).width < b0.width * 0.5 && caixaAbs(x).height < b0.height * 0.9);
      const botoes = todos.filter((x) => ehAuto(x) && Array.isArray(x.fills) && x.fills.some((f) => f.visible !== false) && x.findOne((t) => t.type === "TEXT"));
      const botao = botoes[botoes.length - 1];
      const fundos = visiveis(n).filter((c) => ehForma(c) && c.width >= 0.9 * n.width);
      const camadas = [];
      for (const f of fundos) camadas.push(await camadaFundo(f));
      const css = await cssDe(n);
      const lg = logo ? (await exportarOuNada(logo, {})).replace(/style="[^"]*"/, `style="height:28px;width:auto;max-width:55%;display:block;position:relative;z-index:1"`) : "";
      const bt = botao ? `<div style="position:relative;z-index:1;zoom:0.72;white-space:nowrap">${(await render(botao, null, botao.absoluteTransform)).replace("position:absolute", "position:relative").replace(/width:[\d.]+px;?/, "")}</div>` : "";
      return `<header style="${estilo({ background: css.background, position: "relative", display: "flex", "justify-content": "space-between", "align-items": "center", gap: "12px", padding: "12px 16px" })}">${camadas.join("")}${lg}${bt}</header>`;
    }

    async function renderM(n, compacto = false) {
      if (!n.visible || n.isMask) return "";
      const b = caixaAbs(n);
      const vira = soVetor(n) ? "svg" : temMascara(n) ? "png" : null;
      if (vira) {
        if (b.width > 700 && b.height > 500 && vira === "svg") return ""; // desenho decorativo gigante: some no celular
        return exportarOuNada(n, { ...tamanhoM(n), height: "auto", "aspect-ratio": `${Math.round(b.width)}/${Math.round(b.height)}`, "flex-shrink": "0", position: "relative", "z-index": "1", "align-self": b.width >= 300 ? "stretch" : "center" });
      }
      if (n.type === "TEXT") {
        const st = { width: "auto", "max-width": "100%", position: "relative", "z-index": "1", "text-wrap": "pretty", "align-self": compacto ? "auto" : "stretch" };
        return texto(n, st, tamM);
      }
      const css = await cssDe(n);
      const kids = visiveis(n);
      const fig = idFundo.has(n.id) ? ` data-i="${idFundo.get(n.id)}"` : "";
      if (ehForma(n)) {
        // retângulo/imagem sem filhos: mantém a proporção
        const st = { ...tamanhoM(n), position: "relative", "flex-shrink": "0", "z-index": "1" };
        if (n.type === "LINE") Object.assign(st, { height: "1px", width: px(Math.min(b.width, MW)) });
        else Object.assign(st, { "aspect-ratio": `${Math.round(b.width)}/${Math.max(1, Math.round(b.height))}`, height: "auto" });
        return `<div${fig} style="${estilo({ ...css, ...st, "align-self": b.width >= 300 ? "stretch" : "center" })}"></div>`;
      }
      if (!ehAuto(n) && pequeno(n)) return composicao(n);
      if (css.padding) css.padding = css.padding.replace(/[\d.]+px/g, (m) => px(encolher(parseFloat(m), 24, 0.45, 16)));
      if (css.gap) css.gap = css.gap.replace(/[\d.]+px/g, (m) => px(encolher(parseFloat(m), 24, 0.5, 12)));
      const base = { position: "relative", "min-width": "0", "max-width": "100%", "z-index": "1" };
      const larg = b.width >= 300 ? { width: "100%" } : { width: compacto ? "auto" : px(b.width) };
      if (ehAuto(n)) {
        const emFluxo = kids.filter((c) => c.layoutPositioning !== "ABSOLUTE");
        const ws = emFluxo.map((c) => caixaAbs(c).width);
        const soma = ws.reduce((a, c) => a + c, 0) + (n.itemSpacing || 0) * Math.max(0, ws.length - 1);
        if (n.layoutMode === "HORIZONTAL" && soma > MW) {
          const ks = emFluxo.map((c) => ({ c, caixa: caixaAbs(c) }));
          if (ks.length >= 3 && Math.min(...ws) >= 180 && ks.every(ehCartao)) return `<div style="${estilo({ ...css, ...base, display: "block", width: "100%", padding: "0", background: "none", "box-shadow": "none", border: "none" })}">${await carrossel(ks)}</div>`;
          const chips = soma <= 560 && Math.max(...ws) <= 180;
          const filhos = [];
          for (const c of emFluxo) filhos.push(await renderM(c, chips));
          const al = { MIN: "flex-start", CENTER: "center", MAX: "flex-end", SPACE_BETWEEN: "center" }[n.primaryAxisAlignItems] || "center";
          const dir = chips ? { "flex-direction": "row", "flex-wrap": "wrap", "justify-content": "center" } : { "flex-direction": "column", "align-items": al, "justify-content": "flex-start" };
          return `<div${fig}${ehBotao(n) ? ' data-b="1"' : ""} style="${estilo({ ...css, ...base, ...larg, display: "flex", ...dir })}">${filhos.join("")}</div>`;
        }
        const filhos = [];
        for (const c of emFluxo) filhos.push(await renderM(c, n.layoutMode === "HORIZONTAL"));
        const dirV = n.layoutMode === "VERTICAL" ? { "flex-direction": "column" } : {};
        return `<div${fig}${ehBotao(n) ? ' data-b="1"' : ""} style="${estilo({ ...css, display: "flex", ...dirV, ...base, ...larg })}">${filhos.join("")}</div>`;
      }
      // posicionado à mão: formas que cobrem o bloco viram fundo, o resto vira coluna
      const fundos = kids.filter((c) => ehForma(c) && c.width >= 0.85 * b.width && c.height >= 0.6 * b.height);
      const conteudo = kids.filter((c) => !fundos.includes(c));
      const camadas = [];
      for (const f of fundos) camadas.push(await camadaFundo(f));
      // moldura só com foto/forma dentro: bloco na proporção do desenho
      if (!conteudo.length) return `<div${fig} style="${estilo({ ...css, ...base, width: b.width >= 300 ? "100%" : px(b.width), "aspect-ratio": `${Math.round(b.width)}/${Math.max(1, Math.round(b.height))}`, padding: "0", overflow: "hidden", "flex-shrink": "0" })}">${camadas.join("")}</div>`;
      // moldura com foto de fundo e texto por cima: foto em cima, texto embaixo
      if (temImagem(n) && conteudo.some(temTexto)) return heroM((css.background || css["background-image"] || "").match(/url\([^)]*\)/)?.[0] ?? "", fig, conteudo, b);
      const temFundo = fundos.length || pinta(n);
      return `<div${fig} style="${estilo({ ...css, ...base, width: "100%", display: "flex", "flex-direction": "column", "align-items": "center", gap: "16px", padding: temFundo ? "28px 20px" : "0", overflow: "hidden" })}">${camadas.join("")}${await blocoM(conteudo, b)}</div>`;
    }

    const temTexto = (c) => c.type === "TEXT" || (c.findOne && !!c.findOne((x) => x.type === "TEXT" && x.visible));

    // foto com texto por cima (topo): a foto fica em cima, do lado oposto ao texto, e desbota na cor da página
    async function heroM(url, fig, itens, caixa) {
      const cx = itens.reduce((s, c) => s + caixaAbs(c).x + caixaAbs(c).width / 2, 0) / itens.length - caixa.x;
      const pos = cx < caixa.width * 0.45 ? "78% 0%" : cx > caixa.width * 0.55 ? "22% 0%" : "50% 0%";
      const fundoPg = corFundoPagina();
      return (
        `<div style="position:relative;width:100%;padding:58vw 0 8px;display:flex;flex-direction:column;align-items:flex-start;gap:20px">` +
        `<div${fig} style="position:absolute;left:-20px;right:-20px;top:-28px;height:calc(78vw + 28px);background:${url} ${pos} / cover no-repeat;z-index:0"></div>` +
        `<div style="position:absolute;left:-20px;right:-20px;top:30vw;height:calc(48vw + 2px);background:linear-gradient(180deg,transparent,${fundoPg});z-index:0"></div>` +
        `${await blocoM(itens, caixa)}</div>`
      );
    }

    async function paginaM(no) {
      const kids = visiveis(no);
      const topo = kids.filter((c) => c.y < 10 && c.height <= 160 && c.width >= 0.8 * no.width);
      const fundos = kids.filter((c) => !topo.includes(c) && ehForma(c) && c.type !== "LINE" && c.width >= 0.9 * no.width && c.height >= 60);
      // linhas soltas na página são conectores do desenho desktop: somem
      const conteudo = achatar(kids.filter((c) => !topo.includes(c) && !fundos.includes(c) && c.type !== "LINE"));
      // cada conteúdo vai para a faixa de fundo que contém o seu centro (a menor)
      const faixas = fundos.map((f) => ({ f, y: f.y, y2: f.y + f.height, itens: [] }));
      const soltos = [];
      const yRel = (c) => caixaAbs(c).y - no.absoluteTransform[1][2];
      for (const c of conteudo) {
        const cy = yRel(c) + caixaAbs(c).height / 2;
        const menor = (L) => L.sort((a, b) => a.y2 - a.y - (b.y2 - b.y))[0];
        // pelo centro; texto que começa dentro de uma foto de topo também vai com ela
        const fx = menor(faixas.filter((F) => cy >= F.y && cy <= F.y2)) || menor(faixas.filter((F) => temImagem(F.f) && yRel(c) >= F.y && yRel(c) < F.y2 - 40));
        if (fx) fx.itens.push(c);
        else soltos.push(c);
      }
      // faixa de foto sem nada em cima continua aparecendo (como foto)
      const blocos = [...faixas.filter((F) => F.itens.length || temImagem(F.f)).map((F) => ({ y: Math.min(F.y, ...F.itens.map(yRel)), F })), ...soltos.map((c) => ({ y: yRel(c), c }))].sort((a, b) => a.y - b.y);
      const out = [];
      for (const t of topo) out.push(await cabecalhoM(t));
      const fundoPg = corFundoPagina();
      // soltos seguidos entram na mesma seção: assim cartão e o que fica dentro dele se encontram
      const juntos = [];
      for (const B of blocos) {
        const ult = juntos[juntos.length - 1];
        if (B.c && ult && ult.cs) ult.cs.push(B.c);
        else juntos.push(B.c ? { cs: [B.c] } : B);
      }
      for (const B of juntos) {
        if (B.cs) {
          const xs = B.cs.map(caixaAbs), x1 = Math.min(...xs.map((q) => q.x)), y1 = Math.min(...xs.map((q) => q.y));
          const caixa = { x: x1, y: y1, width: Math.max(...xs.map((q) => q.x + q.width)) - x1, height: Math.max(...xs.map((q) => q.y + q.height)) - y1 };
          out.push(`<section style="position:relative;padding:28px 20px;display:flex;flex-direction:column;align-items:center;gap:20px">${await blocoM(B.cs, caixa)}</section>`);
          continue;
        }
        if (!B.F.itens.length) {
          out.push(`<section style="position:relative;padding:0">${await renderM(B.F.f)}</section>`);
          continue;
        }
        const f = B.F.f, caixa = caixaAbs(f);
        if (temImagem(f) && B.F.itens.some((c) => c.type === "TEXT" || (c.findOne && c.findOne((x) => x.type === "TEXT")))) {
          // faixa com foto e texto: a foto aparece em cima (do lado oposto ao texto) e desbota na cor da página
          const cx = B.F.itens.reduce((s, c) => s + caixaAbs(c).x + c.width / 2, 0) / B.F.itens.length - caixa.x;
          const pos = cx < caixa.width * 0.45 ? "78% 0%" : cx > caixa.width * 0.55 ? "22% 0%" : "50% 0%";
          const camada = (await camadaFundo(f, pos)).replace('inset:0;width:100%;height:100%', "inset:0 0 auto 0;width:100%;height:78vw").replace("background-position", "background-size:cover;background-position");
          out.push(`<section style="position:relative;padding:58vw 20px 40px;display:flex;flex-direction:column;align-items:flex-start;gap:20px;overflow:hidden">${camada}<div style="position:absolute;left:0;right:0;top:30vw;height:48vw;background:linear-gradient(180deg,transparent,${fundoPg});z-index:0"></div>${await blocoM(B.F.itens, caixa)}</section>`);
          continue;
        }
        out.push(`<section style="position:relative;padding:40px 20px;display:flex;flex-direction:column;align-items:center;gap:20px;overflow:hidden">${await camadaFundo(f)}${await blocoM(B.F.itens, caixa)}</section>`);
      }
      return out.join("\n");
    }

    const W = no.width, H = no.height;
    const cssRaiz = await cssDe(no);
    const filhos = [];
    for (const c of no.children) filhos.push(await render(c, no, no.absoluteTransform));
    const celular = await paginaM(no);
    const fontes = [...ctx.fontes].map(([fam, set]) => {
      const pares = [...set].map((x) => x.split(",").map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      if (SISTEMA_FONTE.has(fam)) return "";
      if (fam === "Satoshi") return `<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@${[...new Set(pares.map((p) => p[1]))].join(",")}&display=swap">`;
      const temItal = pares.some((p) => p[0]);
      const eixo = temItal ? `ital,wght@${pares.map((p) => p.join(",")).join(";")}` : `wght@${[...new Set(pares.map((p) => p[1]))].join(";")}`;
      return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam).replace(/%20/g, "+")}:${eixo}&display=swap">`;
    });
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(no.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${fontes.join("\n")}
<style>
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:${(cssRaiz.background || "#fff").replace(/url\([^)]*\)[^,]*/, "#fff")};overflow-x:hidden}
.pg{position:relative;width:${W}px;height:${H}px;margin:0 auto;overflow:hidden;${estilo(cssRaiz)}}
.pg div{margin:0}
.pg img{user-select:none}
.pgm{display:none;${estilo({ background: cssRaiz.background })};overflow:hidden}
.pgm section>*{max-width:100%}
.m-trilho{scrollbar-width:none}
@media (max-width:767px){.pg{display:none}.pgm{display:block}}
</style>
</head>
<body>
<div class="pg" data-w="${W}">
${filhos.join("\n")}
</div>
<main class="pgm">
${celular}
</main>
<script>
(function(){var pg=document.querySelector('.pg');function z(){var w=document.documentElement.clientWidth;pg.style.zoom=w<768?1:Math.min(1,w/${W});}z();addEventListener('resize',z);})();
</script>
</body>
</html>`;
    await enviar(pasta, "index.html", html);
    const shot = await no.exportAsync({ format: "JPG", constraint: { type: "WIDTH", value: 960 } });
    await enviar(pasta, "figma.jpg", b64(shot), true);
    await enviar(pasta, "conteudo.json", JSON.stringify({ figmaId: no.id, nome: no.name, largura: W, altura: H, textos: ctx.textos, imagens: ctx.imagens, fontes: [...ctx.fontes.keys()] }, null, 1));
    return { avisos: ctx.avisos, textos: ctx.textos.length, imagens: ctx.imagens.length, arquivosImg: ctx.imgs.size, fontes: [...ctx.fontes.keys()] };
  }

  window.__conv = { versao: 1, converter };
})();
