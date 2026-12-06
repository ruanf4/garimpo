import "server-only";

import { aleatorio } from "@/lib/cripto";
import { configGeral, enderecoPublico } from "@/lib/config";
import { situacaoEnvio } from "@/lib/conversa";
import { db } from "@/lib/db";
import { aplicarTrocas, preencher, valoresDoNegocio, type Troca } from "@/lib/modelos";
import { apagarDaNetlify, publicarNaNetlify } from "@/lib/netlify";
import { avancarEtapa, registrarEvento, type Autor } from "@/lib/negocios";
import { concluirProgresso, iniciarProgresso, marcarProgresso } from "@/lib/progresso";
import { agendarVendedor } from "@/lib/vendedor";

const slugDe = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "previa";

/**
 * Qual modelo (slug de modelos/base/) combina com cada nicho, na ordem em que são testados.
 * O texto testado é "categoria do Google + nome do negócio". Sem acerto: o primeiro que existir de PADRAO.
 */
const NICHOS: { slug: string; re: RegExp }[] = [
  { slug: "premium-vinho", re: /advoc|advog|jur[ií]d|direito/i },
  { slug: "clinica-creme", re: /dent|odonto|orto[dt]ont|sorriso|implant|est[eé]tic|beleza|spa\b|harmoniza|sobrancelh|c[ií]lio|manicure|unha|depila|lentes/i },
  { slug: "saude-marinho", re: /m[eé]dic|fisio|ortoped|cardio|dermat|pediatr|ginec|psic[oó]l|sa[uú]de|hospital|laborat|exame|terapia|nutri|fonoaud|quiropra|cl[ií]nica/i },
  { slug: "escritorio-azul", re: /cont[aá]b|contador|fiscal|consultori|seguro|imobili|despachant|financ|corretor|recursos humanos|escrit[oó]rio/i },
  { slug: "servico-azul", re: /ar.condicionado|refrigera|climatiz|manuten|reforma|el[eé]tric|encanad|hidr[aá]ul|pintur|marcen|serralh|vidra[cç]|varal|instala[cç]|conserto|assist[eê]ncia t[eé]cnica|oficina|mec[aâ]nic|dedetiz|desentup|gesso|telhad|constru|limpeza|chaveiro|funilar/i },
  { slug: "moderno-escuro", re: /academ|crossfit|pilates|muscula|treino|funcional|gym|tatu|tattoo|est[uú]dio|ag[eê]ncia|inform[aá]tica|tecnolog|celular|games/i },
];
const PADRAO = ["institucional-claro", "moderno-escuro"];

/** Escolhe o modelo mais adequado ao nicho do negócio entre os que existem no banco. */
export async function escolherModelo(negocio: { categoria: string | null; nome: string }) {
  const modelos = await db.modelo.findMany({ where: { ativo: true }, select: { id: true, nome: true, slug: true }, orderBy: { criadoEm: "asc" } });
  const texto = `${negocio.categoria ?? ""} ${negocio.nome}`;
  const porSlug = (s: string) => modelos.find((m) => m.slug === s);
  return NICHOS.filter((x) => x.re.test(texto)).map((x) => porSlug(x.slug)).find(Boolean) ?? PADRAO.map(porSlug).find(Boolean) ?? modelos[0] ?? null;
}

export async function gerarPrevia(negocioId: string, modeloId: string, valores: Record<string, string>, autor: Autor) {
  if (modeloId === "auto") {
    const neg = await db.negocio.findUnique({ where: { id: negocioId }, select: { nome: true, categoria: true } });
    const escolhido = neg && (await escolherModelo(neg));
    if (!escolhido) throw new Error("Nenhum modelo cadastrado.");
    modeloId = escolhido.id;
  }
  const [n, m, geral] = await Promise.all([
    db.negocio.findUnique({ where: { id: negocioId }, select: { id: true, nome: true } }),
    db.modelo.findUnique({ where: { id: modeloId }, select: { id: true, nome: true } }),
    configGeral(),
  ]);
  if (!n) throw new Error("Negócio não encontrado.");
  if (!m) throw new Error("Modelo não encontrado.");
  const slug = `${slugDe(n.nome)}-${aleatorio(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "x"}`;
  const previa = await db.previa.create({
    data: {
      slug,
      modeloId: m.id,
      negocioId: n.id,
      valores: JSON.stringify(valores ?? {}),
      expiraEm: new Date(Date.now() + Math.max(1, geral.validadePreviaDias) * 86_400_000),
    },
  });
  await registrarEvento({ negocioId: n.id, ...autor, tipo: "PREVIA_GERADA", texto: `Prévia gerada com o modelo "${m.nome}"` });
  await avancarEtapa(n.id, "PREVIA_PRONTA", autor);
  void depoisDeGerar(previa.id, n.id, n.nome, slug);
  // Cloudflare Pages com "publicar sozinho": a prévia já nasce no ar lá (falha não impede a prévia local).
  try {
    const cf = await import("@/lib/cloudflare-pages");
    if ((await cf.configPages())?.automatico) {
      const { link } = await cf.publicarPrevia(previa.id);
      return { ...previa, linkPublico: link };
    }
  } catch (e) {
    await registrarEvento({ negocioId: n.id, ...autor, tipo: "NOTA", texto: `Não publiquei a prévia no Cloudflare: ${e instanceof Error ? e.message : String(e)}` }).catch(() => null);
  }
  return previa;
}

/** Em segundo plano: publica no Cloudflare (ou, sem ele, na Netlify) e chama o vendedor IA para a 1ª mensagem. */
async function depoisDeGerar(previaId: string, negocioId: string, nome: string, slug: string, esperaMs?: number) {
  const cf = await import("@/lib/cloudflare-pages"); // import dinâmico: cloudflare-pages importa este arquivo
  if (await cf.configPages()) {
    try {
      const p = await db.previa.findUnique({ where: { id: previaId }, select: { linkPublico: true } });
      if (!p?.linkPublico) {
        marcarProgresso(negocioId, 95, "Publicando no Cloudflare");
        const { link } = await cf.publicarPrevia(previaId);
        await registrarEvento({ negocioId, agente: "PREVIAS", tipo: "NOTA", texto: `Prévia publicada em ${link}` });
      }
    } catch (e) {
      console.error("[cloudflare]", e);
      await registrarEvento({ negocioId, agente: "PREVIAS", tipo: "NOTA", texto: `Não publiquei no Cloudflare: ${e instanceof Error ? e.message : String(e)}.` }).catch(() => null);
    }
    concluirProgresso(negocioId);
    agendarVendedor(negocioId, "primeira", undefined, esperaMs);
    return;
  }
  try {
    const ja = (await db.previa.findUnique({ where: { id: previaId }, select: { urlPublica: true } }))?.urlPublica;
    if (!ja) marcarProgresso(negocioId, 95, "Publicando na Netlify");
    const html = ja ? null : await renderizarPrevia(slug);
    if (typeof html === "string") {
      const url = await publicarNaNetlify(nome, html);
      if (url) {
        await db.previa.update({ where: { id: previaId }, data: { urlPublica: url } });
        await registrarEvento({ negocioId, agente: "PREVIAS", tipo: "NOTA", texto: `Prévia publicada em ${url}` });
      }
    }
  } catch (e) {
    console.error("[netlify]", e);
    await registrarEvento({ negocioId, agente: "PREVIAS", tipo: "NOTA", texto: `Não publiquei na Netlify: ${e instanceof Error ? e.message : String(e)}. O link do Garimpo continua valendo.` }).catch(() => null);
  }
  concluirProgresso(negocioId);
  agendarVendedor(negocioId, "primeira", undefined, esperaMs);
}

/**
 * Botão "Prospecta aí": liga o automático deste negócio e, em segundo plano, cria a prévia com o Claude
 * (se não houver), publica na Netlify (se faltar) e manda a 1ª mensagem no tom do DNA.
 * Respeita as travas de Conversas; se só falta o espaçamento entre 1ªs mensagens, agenda para quando liberar.
 */
export async function prospectar(negocioId: string, autor: Autor): Promise<string> {
  const n = await db.negocio.findUnique({ where: { id: negocioId }, select: { id: true, nome: true, _count: { select: { eventos: { where: { tipo: "MENSAGEM_ENVIADA" } } } } } });
  if (!n) throw new Error("Negócio não encontrado.");
  if (n._count.eventos > 0) throw new Error("Este negócio já recebeu mensagem. A conversa segue em Conversas.");
  // sem nenhuma mensagem trocada, a pausa só pode ter sido manual: o clique em "Prospecta aí" libera
  const respondeu = await db.evento.count({ where: { negocioId, tipo: "RESPOSTA_RECEBIDA" } });
  if (!respondeu) await db.negocio.update({ where: { id: negocioId }, data: { conversaPausada: false } });
  const s = await situacaoEnvio(negocioId);
  if (!s.pode && s.motivo !== "espacamento") throw new Error(s.mensagem ?? "Envio bloqueado pelas travas de Conversas.");
  const espera = s.motivo === "espacamento" && s.liberaEm ? Math.max(5_000, new Date(s.liberaEm).getTime() - Date.now() + 5_000) : undefined;
  await db.negocio.update({ where: { id: negocioId }, data: { automatico: true, conversaPausada: false } });
  await registrarEvento({ negocioId, ...autor, tipo: "NOTA", texto: "Prospecta aí: vendedor IA no automático para este negócio." });
  // o clique já é a decisão de abordar: vai para Contatado na hora, sem esperar a 1ª mensagem sair
  await avancarEtapa(negocioId, "CONTATADO", autor);
  const p = await db.previa.findFirst({ where: { negocioId, status: { not: "DESCARTADA" }, expiraEm: { gt: new Date() } }, orderBy: { criadoEm: "desc" } });
  if (p) {
    void depoisDeGerar(p.id, negocioId, n.nome, p.slug, espera);
    return espera ? `Prévia pronta. A 1ª mensagem sai às ${new Date(Date.now() + espera).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} (espaçamento entre abordagens).` : "Prévia pronta. A 1ª mensagem sai em instantes.";
  }
  iniciarProgresso(negocioId);
  // import dinâmico: criador.ts importa este arquivo
  void import("@/lib/criador").then(({ criarPreviaComIA }) =>
    criarPreviaComIA(negocioId, autor).catch((e) => registrarEvento({ negocioId, ...autor, tipo: "NOTA", texto: `Prospecta aí parou: não consegui criar a prévia (${e instanceof Error ? e.message : String(e)}).` })),
  );
  return "O Claude está desenhando a prévia. Em 5 a 8 minutos ela sobe para o Cloudflare e a 1ª mensagem sai sozinha.";
}

/**
 * Descartar = apagar de vez: o site na Netlify (se publicado), a prévia e a página única da IA (modelo "ia-…")
 * quando nenhuma outra prévia usa. Se a Netlify falhar, nada é apagado aqui (o erro sobe para quem chamou).
 */
export async function descartarPrevia(id: string, autor: Autor) {
  const p = await db.previa.findUnique({ where: { id }, include: { modelo: { select: { id: true, slug: true, _count: { select: { previas: true } } } } } });
  if (!p) return null;
  if (p.urlPublica) await apagarDaNetlify(p.urlPublica);
  if (p.linkPublico) await (await import("@/lib/cloudflare-pages")).tirarPreviaDoAr(id); // import dinâmico: cloudflare-pages importa este arquivo
  await db.previa.delete({ where: { id } });
  if (p.modelo.slug.startsWith("ia-") && p.modelo._count.previas <= 1) await db.modelo.delete({ where: { id: p.modelo.id } }).catch(() => null);
  await registrarEvento({ negocioId: p.negocioId, ...autor, tipo: "NOTA", texto: `Prévia descartada e apagada${p.urlPublica ? ` (site ${new URL(p.urlPublica).hostname} removido da Netlify)` : ""}.` });
  return p;
}

export async function linkDaPrevia(slug: string, req?: Request) {
  // Publicada (Netlify ou Cloudflare Pages): o cliente recebe o link de lá.
  const p = await db.previa.findUnique({ where: { slug }, select: { urlPublica: true, linkPublico: true } });
  return p?.linkPublico || p?.urlPublica || `${await enderecoPublico(req)}/p/${slug}`;
}

/** HTML final da prévia (null se não existe; "expirada" depois do prazo). */
export async function renderizarPrevia(slug: string, contarVisita = false): Promise<string | null | "expirada"> {
  const p = await db.previa.findUnique({ where: { slug }, include: { modelo: true, negocio: true } });
  if (!p || p.status === "DESCARTADA") return null;
  if (p.expiraEm < new Date()) return "expirada";
  if (contarVisita) await db.previa.update({ where: { id: p.id }, data: { visitas: { increment: 1 }, vistaEm: new Date() } }).catch(() => null);
  let extra: Record<string, string> = {};
  try {
    extra = JSON.parse(p.valores);
  } catch {
    /* valores inválidos: só os do negócio */
  }
  let trocas: Troca[] = [];
  try {
    trocas = JSON.parse(p.modelo.trocas);
  } catch {
    /* sem trocas */
  }
  const base = valoresDoNegocio(p.negocio);
  const valores = { ...base, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== "")) };
  return preencher(aplicarTrocas(p.modelo.html, trocas), valores);
}
