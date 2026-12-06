import { lerProgresso } from "@/lib/progresso";
import { usuarioAtual } from "@/lib/sessao";

export const dynamic = "force-dynamic";

/** Andamento da criação da página com o Claude (só para quem está no painel). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await usuarioAtual())) return Response.json({ erro: "entre no painel" }, { status: 401 });
  const { id } = await params;
  return Response.json(lerProgresso(id), { headers: { "cache-control": "no-store" } });
}
