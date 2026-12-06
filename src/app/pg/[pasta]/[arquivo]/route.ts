import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

const TIPOS: Record<string, string> = { svg: "image/svg+xml", webp: "image/webp", png: "image/png", jpg: "image/jpeg", gif: "image/gif" };

/** Assets dos layouts convertidos do Figma (modelos/pg/<pasta>/<arquivo>): SVG dos vetores e imagens. Públicos, como a prévia. */
export async function GET(_: Request, { params }: { params: Promise<{ pasta: string; arquivo: string }> }) {
  const { pasta, arquivo } = await params;
  const ext = /^[a-z0-9]+\.(svg|webp|png|jpg|gif)$/i.exec(arquivo)?.[1]?.toLowerCase();
  // só nomes simples: impede sair da pasta (../)
  if (!/^[a-z0-9-]{1,60}$/.test(pasta) || !ext) return new Response("não encontrado", { status: 404 });
  try {
    const dados = await readFile(path.join(process.cwd(), "modelos/pg", pasta, arquivo));
    return new Response(new Uint8Array(dados), { headers: { "content-type": TIPOS[ext], "cache-control": "public, max-age=86400" } });
  } catch {
    return new Response("não encontrado", { status: 404 });
  }
}
