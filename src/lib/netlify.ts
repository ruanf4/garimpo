import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { ativo } from "@/lib/config";

/**
 * Publica o HTML de uma prévia num site próprio da Netlify: nome-do-negocio.netlify.app.
 * Deploy por "file digest" (manda os SHA1, sobe só o que a Netlify pedir), sem zip nem dependência.
 * As fotos dos modelos (public/fotos-previa) vão junto, porque o HTML as chama por /fotos-previa/….
 */

const API = "https://api.netlify.com/api/v1";

export const nomeDeSite = (nome: string, sufixo = "") =>
  [nome, sufixo]
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 55) || "previa";

async function pedir(token: string, metodo: string, caminho: string, corpo?: unknown) {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(30_000),
  });
  const dados = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, status: r.status, dados };
}

/** Cria o site com o nome do negócio; se o nome já for de outra pessoa, tenta com um final curto. */
async function criarSite(token: string, base: string) {
  for (let i = 0; i < 4; i++) {
    const nome = i === 0 ? base : `${base.slice(0, 50)}-${randomBytes(2).toString("hex")}`;
    const r = await pedir(token, "POST", "/sites", { name: nome });
    if (r.ok) return { id: String(r.dados.id), url: String(r.dados.ssl_url || r.dados.url) };
    if (r.status !== 422) throw new Error(`A Netlify recusou criar o site (${r.status}).`);
  }
  throw new Error("A Netlify não aceitou nenhum nome para o site.");
}

/** Arquivos locais que a página chama (fotos do banco, fotos reais do negócio, imagens do layout), por caminho público. Usado também pelo Cloudflare. */
export async function arquivosDasFotos(html: string): Promise<Record<string, Buffer>> {
  const saida: Record<string, Buffer> = {};
  // só as fotos do banco que a página usa
  for (const [caminho, arq] of html.matchAll(/\/fotos-previa\/([a-z0-9_-]+\.(?:jpe?g|png|webp))/gi)) {
    const dados = await readFile(path.join(process.cwd(), "public/fotos-previa", arq)).catch(() => null);
    if (dados) saida[caminho] = dados;
  }
  // fotos reais do negócio que a página usa (guardadas pelo criador em dados/fotos-negocio)
  for (const [caminho, id, arq] of html.matchAll(/\/fotos-negocio\/([a-z0-9]+)\/(u?\d{1,2}\.jpg|logo\.(?:png|jpg|webp|gif))/gi)) {
    const dados = await readFile(path.join(process.cwd(), "dados/fotos-negocio", id, arq)).catch(() => null);
    if (dados) saida[caminho] = dados;
  }
  // vetores e imagens do layout do Figma (modelos/pg/<layout>)
  for (const [caminho, pasta, arq] of html.matchAll(/\/pg\/([a-z0-9-]{1,60})\/([a-z0-9]+\.(?:svg|webp|png|jpg|gif))/gi)) {
    const dados = await readFile(path.join(process.cwd(), "modelos/pg", pasta, arq)).catch(() => null);
    if (dados) saida[caminho] = dados;
  }
  return saida;
}

/**
 * Devolve a URL pública, ou null quando a hospedagem não está ligada. Erros sobem para quem chamou.
 * Com `urlExistente` (um *.netlify.app já publicado), atualiza aquele site no mesmo endereço em vez de criar outro.
 */
export async function publicarNaNetlify(nomeNegocio: string, html: string, urlExistente?: string): Promise<string | null> {
  const cfg = await ativo("hospedagem");
  const token = String(cfg?.valores.token ?? "");
  if (!token) return null;

  const dominio = urlExistente ? new URL(urlExistente).hostname : "";
  if (urlExistente && !dominio.endsWith(".netlify.app")) throw new Error(`Endereço fora da Netlify: ${dominio}`);
  // a API aceita o domínio no lugar do id do site
  const site = dominio ? { id: dominio, url: `https://${dominio}` } : await criarSite(token, nomeDeSite(nomeNegocio, String(cfg?.valores.sufixo ?? "")));
  // contas novas da Netlify pedem login para abrir sites novos; a prévia precisa ser pública para o cliente
  await pedir(token, "PATCH", `/sites/${site.id}`, { sso_login: false });
  const arquivos: Record<string, Buffer> = { "/index.html": Buffer.from(html, "utf8"), ...(await arquivosDasFotos(html)) };
  const sha = (b: Buffer) => createHash("sha1").update(b).digest("hex");
  const digest = Object.fromEntries(Object.entries(arquivos).map(([p, b]) => [p, sha(b)]));

  const deploy = await pedir(token, "POST", `/sites/${site.id}/deploys`, { files: digest });
  if (!deploy.ok) throw new Error(`A Netlify recusou o deploy (${deploy.status}): ${JSON.stringify(deploy.dados).slice(0, 300)}`);
  const pedidos = new Set((deploy.dados.required as string[] | undefined) ?? []);
  for (const [p, b] of Object.entries(arquivos)) {
    if (!pedidos.has(digest[p])) continue;
    const r = await fetch(`${API}/deploys/${deploy.dados.id}/files${encodeURI(p)}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(b),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`Falhou ao enviar ${p} para a Netlify (${r.status}).`);
  }
  return site.url;
}

/** Apaga o site da prévia na Netlify. Aceita a URL pública (a API aceita o domínio no lugar do id). Site já apagado não é erro. */
export async function apagarDaNetlify(url: string): Promise<void> {
  const token = String((await ativo("hospedagem"))?.valores.token ?? "");
  if (!token) throw new Error("A hospedagem Netlify não está ligada: apague o site à mão no painel da Netlify.");
  const dominio = new URL(url).hostname;
  if (!dominio.endsWith(".netlify.app")) throw new Error(`Endereço fora da Netlify: ${dominio}`);
  const r = await pedir(token, "DELETE", `/sites/${dominio}`);
  if (!r.ok && r.status !== 404) throw new Error(`A Netlify recusou apagar o site (${r.status}).`);
}
