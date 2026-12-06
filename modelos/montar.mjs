// node modelos/montar.mjs [--teste]
// Junta modelos/base/*.html com modelos/base/ramos.js e grava (ou atualiza) cada um como Modelo no banco SQLite.
// --teste: também gera public/_teste-<modelo>-<negocio>.html com os negócios do banco (apague depois; --limpar apaga).
// shortcut: grava direto no SQLite (dados/garimpo.db); com Postgres, importe os .html pelo painel.
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const Database = createRequire(import.meta.url)(path.join(raiz, "node_modules/better-sqlite3"));
const base = path.join(raiz, "modelos/base");
const NOMES = { "institucional-claro": "Institucional Claro (Figma)", "premium-vinho": "Premium Vinho (Figma)", "moderno-escuro": "Moderno Escuro (Figma)", "clinica-creme": "Clínica Creme (Figma)", "servico-azul": "Serviço Azul (Figma)", "escritorio-azul": "Escritório Azul (Figma)", "saude-marinho": "Saúde Marinho (Figma)" };

if (process.argv.includes("--limpar")) {
  for (const f of readdirSync(path.join(raiz, "public"))) if (f.startsWith("_teste-")) unlinkSync(path.join(raiz, "public", f));
  console.log("páginas de teste apagadas"); process.exit(0);
}

const ramos = readFileSync(path.join(base, "ramos.js"), "utf8");
if (/\{\{\s*\w+\s*\}\}/.test(ramos)) throw new Error("ramos.js não pode ter {{variáveis}}");
const db = new Database(path.join(raiz, "dados/garimpo.db"));
const agora = new Date().toISOString().replace("Z", "+00:00");

const modelos = readdirSync(base).filter((f) => f.endsWith(".html")).map((f) => {
  const slug = f.replace(/\.html$/, "");
  const fonte = readFileSync(path.join(base, f), "utf8");
  if (!fonte.includes("<!--RAMOS-->")) throw new Error(`${f} sem <!--RAMOS-->`);
  return { slug, nome: NOMES[slug] ?? slug, html: fonte.replace("<html ", '<html data-foto="{{foto}}" ').replace("<!--RAMOS-->", `<script>\n${ramos}</script>`) };
});

for (const m of modelos) {
  const ja = db.prepare("select id from Modelo where slug = ?").get(m.slug);
  if (ja) db.prepare("update Modelo set html = ?, nome = ?, atualizadoEm = ? where id = ?").run(m.html, m.nome, agora, ja.id);
  else db.prepare("insert into Modelo (id, nome, slug, html, trocas, ativo, criadoEm, atualizadoEm) values (?, ?, ?, ?, '[]', 1, ?, ?)")
    .run("c" + randomBytes(12).toString("hex"), m.nome, m.slug, m.html, agora, agora);
  console.log(`${ja ? "atualizado" : "criado"}: ${m.nome}`);
}

if (process.argv.includes("--teste")) {
  // mesmo preenchimento de src/lib/modelos.ts (preencher + valoresDoNegocio), só para conferir no navegador
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  for (const n of db.prepare("select * from Negocio").all()) {
    const fone = (n.whatsapp || n.telefone || "").replace(/\D/g, "");
    const v = { nome: n.nome, cidade: n.cidade || "", categoria: n.categoria || "", endereco: n.endereco || "", telefone: n.telefone || "",
      whatsapp_link: fone ? `https://wa.me/${fone}` : "", nota: n.nota ? n.nota.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "",
      avaliacoes: n.avaliacoes ? String(n.avaliacoes) : "", maps_link: n.linkMaps || "", foto: n.foto || "", ano: String(new Date().getFullYear()),
      iniciais: n.nome.split(/\s+/).filter((p) => p.length > 2).slice(0, 2).map((p) => p[0].toUpperCase()).join("") };
    for (const m of modelos) {
      const f = `_teste-${m.slug}-${n.id.slice(-5)}.html`;
      writeFileSync(path.join(raiz, "public", f), m.html.replace(/\{\{\s*([a-zA-Z_]\w*)\s*\}\}/g, (_, k) => esc(v[k] ?? "")));
      console.log(`  http://localhost:3000/${f}  (${n.nome})`);
    }
  }
}
