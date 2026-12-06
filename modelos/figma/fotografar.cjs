const { chromium } = require(process.argv[2]);
const fs = require("fs"), path = require("path");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1000, height: 1200 } });
  for (const f of fs.readdirSync("pg/ver").filter((x) => x.endsWith(".html"))) {
    await p.goto(require("url").pathToFileURL(path.resolve("pg/ver", f)).href, { waitUntil: "load", timeout: 120000 });
    await p.waitForTimeout(800);
    await p.screenshot({ path: `pg/ver/${f.replace(".html", ".png")}`, fullPage: true });
    console.log("ok", f);
  }
  await b.close();
})();
