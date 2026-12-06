import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

const CORS = { "access-control-allow-origin": "https://www.figma.com" };

/**
 * Recebe os arquivos que o conversor (rodando dentro do Figma, no navegador) gera: HTML, SVG e imagens dos modelos PG.
 * Pedido "simples" (text/plain) vindo de figma.com, com a chave de dados/figma-chave.txt no corpo.
 * Grava só em modelos/pg/<pasta>/<arquivo>, com nomes conferidos. Desligado em produção.
 */
export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const chave = (await readFile(path.join(process.cwd(), "dados/figma-chave.txt"), "utf8").catch(() => "")).trim();
  const { chave: veio, pasta, arquivo, conteudo, base64 } = JSON.parse(await req.text()) as { chave: string; pasta: string; arquivo: string; conteudo: string; base64?: boolean };
  if (!chave || veio !== chave) return Response.json({ erro: "chave" }, { status: 401, headers: CORS });
  if (!/^[a-z0-9-]{1,60}$/.test(pasta) || !/^[a-z0-9._-]{1,80}$/i.test(arquivo) || arquivo.startsWith(".")) return Response.json({ erro: "nome inválido" }, { status: 400, headers: CORS });
  const dir = path.join(process.cwd(), "modelos/pg", pasta);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, arquivo), base64 ? Buffer.from(conteudo, "base64") : conteudo);
  return Response.json({ ok: true }, { headers: CORS });
}

/** Entrega o script do conversor para o Figma carregar (só em desenvolvimento). */
export async function GET() {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const chave = (await readFile(path.join(process.cwd(), "dados/figma-chave.txt"), "utf8").catch(() => "")).trim();
  const js = (await readFile(path.join(process.cwd(), "modelos/figma/conversor-navegador.js"), "utf8")).replace("__CHAVE_FIGMA__", chave);
  return new Response(js, { headers: { ...CORS, "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } });
}
