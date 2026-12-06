import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

/** Fotos reais baixadas do Google Maps (dados/fotos-negocio/<negócio>/<n>.jpg) e o logo do site (logo.<ext>) para as prévias. Públicas, como a prévia. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; arquivo: string }> }) {
  const { id, arquivo } = await params;
  // só nomes simples: impede sair da pasta (../)
  if (!/^[a-z0-9]+$/i.test(id) || !/^(u?\d{1,2}\.jpg|logo\.(png|jpg|webp|gif))$/.test(arquivo)) return new Response("não encontrado", { status: 404 });
  try {
    const dados = await readFile(path.join(process.cwd(), "dados/fotos-negocio", id, arquivo));
    return new Response(new Uint8Array(dados), { headers: { "content-type": arquivo.startsWith("logo.") ? `image/${arquivo.split(".")[1].replace("jpg", "jpeg")}` : "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("não encontrado", { status: 404 });
  }
}
