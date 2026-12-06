// Print de uma URL em uma largura: node print-url.cjs <url> <largura> <saida.png>
const { chromium } = require(require("path").resolve("servicos/rastro/node_modules/playwright"));
(async () => {
  const [url, largura, saida] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: Number(largura), height: 900 } });
  await p.goto(url, { waitUntil: "networkidle", timeout: 120000 });
  for (let y = 0; y < (await p.evaluate(() => document.body.scrollHeight)); y += 700) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(120); }
  await p.evaluate(() => scrollTo(0, 0));
  await p.waitForTimeout(2000);
  await p.screenshot({ path: saida, fullPage: true });
  await b.close();
})();
