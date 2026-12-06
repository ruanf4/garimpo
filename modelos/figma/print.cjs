// Print da prévia pronta para a revisão de designer (Playwright do Rastro):
//   node modelos/figma/print.cjs <entrada.html> <pasta-saida>
// Grava d1.jpg… (computador, 1920 de largura, em metade do tamanho) e m1.jpg… (celular, 390) em pedaços,
// no máximo 6 de cada. Os <script> não rodam: a página tem que ficar inteira sem JavaScript.
const path = require("path");
const fs = require("fs");

const raiz = process.cwd();
const { chromium } = require(path.join(raiz, "servicos/rastro/node_modules/playwright"));
const sharp = require(path.join(raiz, "node_modules/sharp"));
const servir = require("./servir.cjs");

async function pedacos(png, base, prefixo, saida) {
  const { width, height } = await sharp(png).metadata();
  const alto = Math.max(base, Math.ceil(height / 6));
  let n = 0;
  for (let y = 0; y < height; y += alto) {
    const h = Math.min(alto, height - y);
    if (h < 40) break;
    await sharp(png).extract({ left: 0, top: y, width, height: h }).resize({ width: Math.min(width, 1000) }).jpeg({ quality: 72 }).toFile(path.join(saida, `${prefixo}${++n}.jpg`));
  }
}

(async () => {
  const [ent, saida] = process.argv.slice(2);
  const html = fs.readFileSync(ent, "utf8").replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const b = await chromium.launch();
  try {
    for (const [prefixo, largura, escala, base] of [["d", 1920, 0.5, 1000], ["m", 390, 1, 1400]]) {
      const ctx = await b.newContext({ reducedMotion: "reduce", viewport: { width: largura, height: 1000 }, deviceScaleFactor: escala, isMobile: largura < 768 });
      const page = await ctx.newPage();
      await servir(page, html);
      await page.goto("http://previa.local/", { waitUntil: "load", timeout: 90000 });
      // foto com loading="lazy" abaixo da dobra não carrega no print de página inteira: força o carregamento antes
      await page.evaluate(async () => {
        const imgs = [...document.images];
        for (const i of imgs) i.loading = "eager";
        await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; setTimeout(ok, 8000); }))));
      });
      await page.waitForTimeout(800);
      await pedacos(await page.screenshot({ fullPage: true, type: "png" }), base, prefixo, saida);
      await ctx.close();
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
