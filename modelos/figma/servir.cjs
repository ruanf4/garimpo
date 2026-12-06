// Serve a prévia num Playwright como http://previa.local/, com os assets locais (/pg, /fotos-negocio, /fotos-previa).
const path = require("path");
const fs = require("fs");

const raiz = process.cwd();
const PASTAS = { "/pg/": "modelos/pg", "/fotos-negocio/": "dados/fotos-negocio", "/fotos-previa/": "public/fotos-previa" };
const TIPOS = { svg: "image/svg+xml", webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif" };

module.exports = async function servir(page, html) {
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "previa.local") {
      if (u.pathname === "/") return r.fulfill({ body: html, contentType: "text/html; charset=utf-8" });
      const pre = Object.keys(PASTAS).find((p) => u.pathname.startsWith(p));
      const rel = pre ? decodeURIComponent(u.pathname.slice(pre.length)) : "";
      if (!rel || rel.includes("..")) return r.fulfill({ status: 404, body: "" });
      try {
        return await r.fulfill({ body: fs.readFileSync(path.join(raiz, PASTAS[pre], rel)), contentType: TIPOS[rel.split(".").pop().toLowerCase()] || "application/octet-stream" });
      } catch {
        return r.fulfill({ status: 404, body: "" });
      }
    }
    if (/google\.[a-z.]+\/maps/.test(u.href)) return r.abort();
    return r.continue();
  });
};
