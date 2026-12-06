// Tira print do HTML convertido (modelos/pg/<pasta>/index.html) na largura pedida: node comparar.cjs <pasta> [largura]
const { chromium } = require(require("path").resolve("servicos/rastro/node_modules/playwright"));
const path = require("path");
(async () => {
  const [pasta, largura = "1920"] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: Number(largura), height: 1000 } });
  await p.goto(require("url").pathToFileURL(path.resolve("modelos/pg", pasta, "index.html")).href, { waitUntil: "networkidle", timeout: 120000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: path.resolve("modelos/pg", pasta, `print-${largura}.png`), fullPage: true });
  await b.close();
  console.log("ok");
})();
