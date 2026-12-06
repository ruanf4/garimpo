import { z } from "zod";

import { autorDe, corpo, ErroApi, ok, rota } from "@/lib/api";
import { CloudflareErro, publicarPrevia, tirarPreviaDoAr } from "@/lib/cloudflare-pages";
import { db } from "@/lib/db";
import { descartarPrevia } from "@/lib/previas";

export const dynamic = "force-dynamic";

export const PATCH = rota<{ id: string }>(async (req, quem, { id }) => {
  const { status, publicar } = await corpo(req, z.object({ status: z.enum(["RASCUNHO", "ENVIADA", "APROVADA", "DESCARTADA"]).optional(), publicar: z.boolean().optional() }));
  if (!status && publicar === undefined) throw new ErroApi(400, "parametros_invalidos", "Mande status e/ou publicar.");
  // descartar apaga de vez (site na Netlify/Cloudflare, prévia e página única da IA)
  if (status === "DESCARTADA") {
    const d = await descartarPrevia(id, autorDe(quem));
    if (!d) throw new ErroApi(404, "nao_encontrado", "Prévia não encontrada.");
    return ok({ previa: d, link: null });
  }
  let p = status ? await db.previa.update({ where: { id }, data: { status } }).catch(() => null) : await db.previa.findUnique({ where: { id } });
  if (!p) throw new ErroApi(404, "nao_encontrado", "Prévia não encontrada.");
  try {
    if (publicar === true) await publicarPrevia(id);
    if (publicar === false) await tirarPreviaDoAr(id);
  } catch (e) {
    throw new ErroApi(e instanceof CloudflareErro ? 502 : 500, "cloudflare_erro", e instanceof Error ? e.message : String(e));
  }
  p = (await db.previa.findUnique({ where: { id } }))!;
  return ok({ previa: p, link: p.linkPublico });
});
