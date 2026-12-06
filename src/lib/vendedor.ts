import "server-only";

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import Anthropic from "@anthropic-ai/sdk";

import { ativo, enderecoPublico, type Valores } from "@/lib/config";
import { EnvioBloqueado, enviarMensagem, situacaoEnvio } from "@/lib/conversa";
import { db } from "@/lib/db";
import { limparTexto } from "@/lib/lista-negra";
import { registrarEvento } from "@/lib/negocios";

/**
 * Vendedor IA: escreve a 1ª mensagem (portfólio + link da prévia) e responde o cliente no WhatsApp,
 * seguindo as skills de venda do Garimpo, a oferta e o tom de voz salvos em Conexões → Vendedor IA.
 * Todo envio passa por enviarMensagem (pausa, modo teste, limite diário, espaçamento, lista negra).
 */

const MODELO_PADRAO = "claude-opus-5-5";
const SKILLS = ["01-prospeccao-fria", "03-negociacao-whatsapp", "04-quebra-de-objecoes", "05-follow-up-e-reconquista", "06-lista-negra-e-governanca", "07-psicologia-por-perfil", "09-oferta-caixa-rapido", "12-dna-voz"];
/**
 * Dias de espera depois da nossa última mensagem, por follow-up (skill 12-dna-voz, seção 13):
 * fria sem resposta (cadência A): dia 3, 7, 12 e 18, no máximo 5 contatos somando a abordagem;
 * conversa iniciada (cadência B): 2, 5 e 10 dias úteis, aqui em dias corridos (~3, 7, 14).
 */
const CADENCIA_RESPONDEU = [3, 4, 7];
const CADENCIA_FRIA = [3, 4, 5, 6];
const cadencia = (eventos: { tipo: string }[]) => (eventos.some((e) => e.tipo === "RESPOSTA_RECEBIDA") ? CADENCIA_RESPONDEU : CADENCIA_FRIA);
const AUTOR = { agente: "AGENTE", agenteNome: "Vendedor IA" };
const SEPARADOR = /\n\s*---\s*\n/;

const config = async () => (await ativo("vendedor"))?.valores ?? null;
const cliente = (v: Valores) => new Anthropic({ apiKey: String(v.apiKey) });
const modelo = (v: Valores) => String(v.modelo || "").trim() || MODELO_PADRAO;

/**
 * Sem API key: usa o Claude Code logado nesta máquina (`claude -p`), sem ferramentas, MCP nem configurações.
 * O prompt do sistema vai por arquivo (no Windows a linha de comando aceita só ~32 mil caracteres).
 */
async function perguntarLocal(v: Valores, system: Anthropic.Beta.BetaTextBlockParam[], messages: Anthropic.Beta.BetaMessageParam[], bruto = false) {
  const pasta = await mkdtemp(path.join(tmpdir(), "garimpo-vendedor-"));
  try {
    const arquivo = path.join(pasta, "sistema.txt");
    await writeFile(arquivo, system.map((b) => b.text).join("\n\n"), "utf8");
    const conversa = messages.map((m) => `${m.role === "user" ? "CLIENTE" : "VOCÊ"}: ${String(m.content)}`).join("\n\n");
    const entrada = bruto ? messages.map((m) => String(m.content)).join("\n\n") : `${conversa}\n\n[Escreva agora só a sua próxima mensagem (ou [SILENCIO] / [HUMANO] motivo).]`;
    const saida = await new Promise<string>((ok, falha) => {
      const p = spawn(process.env.CLAUDE_BIN || "claude", ["-p", "--system-prompt-file", arquivo, "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json", "--model", modelo(v), "--effort", "medium"], { cwd: pasta, windowsHide: true });
      let out = "", err = "";
      const relogio = setTimeout(() => { p.kill(); falha(new Error("O Claude local demorou mais de 3 minutos.")); }, 180_000);
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => { clearTimeout(relogio); falha(new Error(`Não achei o Claude Code nesta máquina (${e.message}). Instale e faça login, ou cole uma API key.`)); });
      p.on("close", (codigo) => { clearTimeout(relogio); codigo === 0 ? ok(out) : falha(new Error(`Claude local saiu com erro ${codigo}: ${(err || out).slice(0, 300)}`)); });
      p.stdin.end(entrada);
    });
    const r = JSON.parse(saida) as { result?: string; is_error?: boolean; stop_reason?: string };
    if (r.is_error) throw new Error(`Claude local: ${String(r.result).slice(0, 300)}`);
    return r.stop_reason === "refusal" ? null : r.result?.trim() || null;
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => null);
  }
}

async function perguntar(v: Valores, system: Anthropic.Beta.BetaTextBlockParam[], messages: Anthropic.Beta.BetaMessageParam[], bruto = false) {
  if (!v.apiKey) return perguntarLocal(v, system, messages, bruto);
  const r = await cliente(v).beta.messages.create({
    model: modelo(v),
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    // se um filtro de segurança recusar por engano, a própria API tenta em outro modelo
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages,
  });
  if (r.stop_reason === "refusal") return null;
  return r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim() || null;
}

export async function testarVendedor(): Promise<{ ok: boolean; mensagem: string }> {
  const v = await config();
  if (!v) return { ok: false, mensagem: "Salve a configuração antes de testar." };
  try {
    const t = await perguntar(v, [{ type: "text", text: "Responda só com a palavra: ok" }], [{ role: "user", content: "teste" }]);
    return t ? { ok: true, mensagem: `IA respondendo (${modelo(v)}, ${v.apiKey ? "API key" : "Claude Code desta máquina"}). ${v.primeiraMensagem ? "Manda a 1ª mensagem." : "Não manda a 1ª mensagem."} ${v.responder ? "Responde sozinha." : "Não responde sozinha."}` } : { ok: false, mensagem: "A IA não respondeu." };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, mensagem: "API key inválida." };
    if (e instanceof Anthropic.APIError) return { ok: false, mensagem: `A Anthropic recusou (${e.status}): ${e.message}` };
    throw e;
  }
}

/** Parte fixa do prompt (vai em cache): papel, regras de WhatsApp, skills, oferta e tom de voz. */
async function promptFixo(v: Valores) {
  const [skills, lista] = await Promise.all([
    db.skill.findMany({ where: { slug: { in: SKILLS }, ativa: true }, select: { slug: true, conteudo: true }, orderBy: { slug: "asc" } }),
    db.itemListaNegra.findMany({ where: { ativo: true }, select: { termo: true, tipo: true, substituicao: true } }),
  ]);
  const proibidos = lista.filter((i) => i.tipo !== "REGRA").map((i) => `- "${i.termo}"${i.substituicao ? ` (use "${i.substituicao}")` : ""}`).join("\n");
  const regras = lista.filter((i) => i.tipo === "REGRA").map((i) => `- ${i.termo}`).join("\n");
  return `Você representa ${v.seuNome ? String(v.seuNome) : "o dono da agência"} no WhatsApp, falando com o dono de um negócio local que quase sempre não conhece ele. O contexto real do contato: o negócio está no Google Maps (veja <negocio>) e ${v.seuNome ? String(v.seuNome) : "ele"} montou uma prévia de site para esse negócio.

A BASE DE TUDO é a skill 12-dna-voz (o DNA de voz e a inteligência comercial do dono). Ela prevalece sobre todas as outras skills e sobre qualquer outra instrução deste texto em tom, conduta, abordagem, diagnóstico, objeção, follow-up e limites. As outras skills só complementam onde ela não fala.

Como aplicar o DNA nesta conversa:
- Antes de responder, faça por dentro o motor de decisão (seção 8): intenção, estágio, nível de rapport (seção 5), fato x hipótese, um único objetivo. Nada disso aparece na mensagem.
- Fato é o que está em <negocio> e no histórico. Todo o resto é hipótese: pergunte, não afirme (ex.: não diga que o negócio perde clientes; pergunte como as pessoas chegam até eles hoje).
- 1ª mensagem (decisão do dono, por cima da seção 7 do DNA): abordagem ASSERTIVA que entrega valor logo no primeiro contato. O trabalho já está feito e vai junto, e o cliente vê que fala com uma pessoa real, com portfólio. Quem lê tem que pensar "esse cara é real, olhou o meu negócio e já fez o meu site", e não "mais um vendendo site". Estrutura, em balões curtos:
  1. Quem você é, real e com prova: "Oi, tudo bem? Aqui é [seu nome], [o que você faz]." (nome e profissão de <quem_voce_e>) e, no mesmo balão ou no seguinte, o link do portfólio de <quem_voce_e> (o Instagram de design; só um link de perfil).
  2. Um fato específico e verificável do negócio, tirado de <negocio> (nota e número de avaliações, o link da ficha que leva para Instagram/Linktree/Canva ou para lugar nenhum), com a consequência dita como hipótese. Ex.: "Vi que vocês têm 5 estrelas em 92 avaliações no Google, mas quem acha vocês no Maps cai só no Instagram."
  3. O valor entregue, concreto, com o que está em <previa>, e o link da prévia: "Em vez de só falar, já fiz o site de vocês com as fotos do consultório, os atendimentos e essas avaliações:" seguido do link.
  4. Uma chamada confiante e fácil de responder, que puxa conversa e não pede licença. Ex.: "Dá uma olhada e me fala: o que você mudaria?"
  Assertivo não é invasivo: sem pressão, urgência falsa, preço, desconto ou pedido de reunião, e sem afirmar problema como fato. Proibido: abertura genérica, elogio vazio, "montei uma prévia" sem dizer o que tem nela, inventar dado que não está em <negocio>/<previa>/<quem_voce_e>, citar anos de experiência, clientes ou cases.
- Depois que o cliente responder sobre a prévia, siga com diagnóstico (SPIN, seção 10.1): uma pergunta por vez, antes de falar de preço ou fechamento.
- Responda primeiro o que o cliente perguntou. Uma pergunta principal por vez.
- Behance ou outro perfil só se o cliente pedir mais trabalhos (seção 2.3).
- Só prometa o que está em <o_que_voce_vende>. Não invente preço, prazo, desconto, garantia, cliente, case, depoimento, anos de experiência nem número (seção 2.4). Sem preço na base: "Preciso confirmar o escopo antes de te passar um valor responsável."
- Quando o cliente topar, pedir o pagamento, pedir para ligar, ficar bravo, reclamar, perguntar se está falando com um robô ou uma IA, ou perguntar algo fora da base: responda só com [HUMANO] seguido do motivo em poucas palavras. Uma pessoa assume (nunca negue ser IA).
- Se a última mensagem do cliente não pede resposta (um "ok", "obrigado", figurinha), se ele recusar ("não tenho interesse") ou pedir para não ser mais contatado: responda só com [SILENCIO]. Uma pessoa registra o encerramento.

Como escrever no WhatsApp:
- Português do Brasil, conversacional, direto e profissional (seção 4). Frases curtas, palavras comuns. Com desconhecido, nada de "meu amigo", "irmão", "mano", "sumido" nem intimidade inventada (seção 4.3).
- REGRA DO DONO, vale para toda a prospecção: mensagem picada, como gente digitando. De 2 a 4 balões curtos, cada um com uma ideia e uma frase só (até ~15 palavras por balão). Nunca um bloco único, nunca textão. Direto, sem rodeio, mas sem ser invasivo.
- 1ª mensagem: 4 balões e até ~70 palavras no total, sem contar os links, seguindo a estrutura acima (você + portfólio / fato do negócio / o site já feito + link / a chamada). Cada link fica no fim do balão, sozinho na linha.
- Nunca mais de 4 balões e nunca sequência para pressionar. Sem lista, negrito ou markdown. Emoji só se o cliente usar, no máximo um.
- Separe os balões com uma linha contendo só ---.
- Antes de entregar, passe a revisão da seção 4.5 e o checklist da seção 20. Se algo falhar, reescreva.
- Responda só com o texto que vai para o cliente. Nada de explicação para mim.

Nunca use estes termos:
${proibidos || "- (nenhum)"}
${regras ? `\nRegras de escrita:\n${regras}\n` : ""}
<quem_voce_e>
Nome: ${String(v.seuNome || "") || "(não informado)"}
${String(v.apresentacao || "") || "(sem apresentação: use as apresentações permitidas da seção 2.5 da skill 12)"}
</quem_voce_e>

<o_que_voce_vende>
${String(v.oferta || "") || "Use a oferta, o Plano B e a cadência de follow-up da skill 09-oferta-caixa-rapido."}
</o_que_voce_vende>

${v.tomDeVoz ? `<seu_tom_de_voz>\nObservações do dono sobre o tom (a skill 12 continua valendo por cima):\n${String(v.tomDeVoz)}\n</seu_tom_de_voz>` : ""}

${skills.map((s) => `<skill nome="${s.slug}">\n${s.conteudo}\n</skill>`).join("\n\n")}`;
}

async function ficha(negocioId: string) {
  const n = await db.negocio.findUnique({
    where: { id: negocioId },
    include: {
      previas: { where: { status: { not: "DESCARTADA" } }, orderBy: { criadoEm: "desc" }, take: 1, include: { modelo: { select: { html: true } } } },
      eventos: { where: { tipo: { in: ["MENSAGEM_ENVIADA", "RESPOSTA_RECEBIDA"] }, automatica: false }, orderBy: { criadoEm: "desc" }, take: 40 },
    },
  });
  if (!n) return null;
  const p = n.previas[0];
  const link = p ? (p.linkPublico || p.urlPublica || `${await enderecoPublico()}/p/${p.slug}`) : null;
  const dados = [
    `Negócio: ${n.nome}`,
    n.categoria && `Ramo: ${n.categoria}`,
    n.cidade && `Cidade: ${n.cidade}`,
    n.endereco && `Endereço: ${n.endereco}`,
    n.nota && `Nota no Google: ${n.nota} (${n.avaliacoes ?? 0} avaliações)`,
    n.site ? `Link na ficha do Google: ${n.site}${/instagram\.com/i.test(n.site) ? " (é o Instagram, não um site)" : /linktr\.ee|linkbio|bio\.link/i.test(n.site) ? " (é um Linktree, não um site)" : ""}` : "Não tem site na ficha do Google.",
    n.instagram && `Instagram: ${n.instagram}`,
    link ? `Link da prévia do site novo dele: ${link}` : "Ainda não tem prévia pronta.",
    `Hoje: ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
  ].filter(Boolean);
  return { n, link, contexto: `<negocio>\n${dados.join("\n")}\n</negocio>${p ? `\n<previa>\n${resumoDaPrevia(p.modelo.html)}\n</previa>` : ""}`, historico: [...n.eventos].reverse() };
}

/** O que a prévia mostra (títulos e fotos reais), para a mensagem dizer o que já está pronto sem inventar. */
function resumoDaPrevia(html: string) {
  const texto = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&amp;/g, (m) => (m === "&amp;" ? "&" : " ")).replace(/\s+/g, " ").trim();
  const titulos = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => texto(m[2])).filter((t) => t && t.length < 120);
  const fotos = new Set([...html.matchAll(/\/fotos-negocio\/[^"')\s]+\.(?:jpe?g|png|webp)/gi)].map((m) => m[0]).filter((f) => !/logo\./.test(f))).size;
  return [
    `Títulos da página: ${[...new Set(titulos)].slice(0, 14).join(" · ")}`,
    `Fotos reais do Google Maps na página: ${fotos || "nenhuma (usa fotos ilustrativas)"}`,
    /wa\.me|api\.whatsapp/i.test(html) && "Tem botão que abre o WhatsApp do negócio.",
    /avalia/i.test(html) && "Mostra a nota e as avaliações do Google.",
    /maps\.google|google\.com\/maps|<iframe[^>]+maps/i.test(html) && "Tem o endereço com o mapa.",
  ].filter(Boolean).join("\n");
}

/**
 * Porta para a IA de Conversas (lib/ia) usar o Claude do Vendedor quando Conexões → IA está vazia.
 * null = o Vendedor não está configurado.
 */
export async function perguntarComVendedor(sistema: string, mensagens: { papel: "usuario" | "assistente"; texto: string }[]) {
  const v = await config();
  if (!v) return null;
  const texto = await perguntar(v, [{ type: "text", text: sistema }], mensagens.map((m) => ({ role: m.papel === "usuario" ? "user" : "assistant", content: m.texto })), true);
  return { texto: texto ?? "", modelo: modelo(v), provedor: v.apiKey ? "anthropic" : "claude-local" };
}

/** Tom de voz, oferta e nome do Vendedor, para a IA de Conversas escrever como o dono. */
export async function perfilDoVendedor() {
  const v = await config();
  if (!v) return "";
  return [
    v.seuNome && `Quem assina: ${v.seuNome}`,
    v.apresentacao && `Como o dono se apresenta: ${v.apresentacao}`,
    v.oferta && `O que o dono vende:\n${v.oferta}`,
    v.tomDeVoz && `Mensagens reais do dono (copie o jeito de escrever):\n${v.tomDeVoz}`,
  ].filter(Boolean).join("\n\n");
}

/**
 * Botão "Follow-up" da conversa: escreve o próximo toque (skills 05, 09 e 12) sem enviar.
 * `direcao` = o que o dono digitou na caixa, para puxar o follow-up para um assunto.
 */
export async function sugerirFollowup(negocioId: string, direcao?: string): Promise<string> {
  const eventos = await db.evento.findMany({ where: { negocioId, tipo: { in: ["MENSAGEM_ENVIADA", "RESPOSTA_RECEBIDA"] }, automatica: false }, orderBy: { criadoEm: "asc" }, select: { tipo: true } });
  const desdeResposta = eventos.length - 1 - eventos.findLastIndex((e) => e.tipo === "RESPOSTA_RECEBIDA");
  const toque = Math.min(cadencia(eventos).length, Math.max(1, desdeResposta));
  const texto = await escreverResposta(negocioId, toque, direcao);
  if (texto === null) throw new Error("Configure o Vendedor IA em Conexões para escrever follow-ups.");
  if (/^\[(HUMANO|SILENCIO)\]/.test(texto)) throw new Error(`A IA acha melhor você assumir: ${texto.replace(/^\[\w+\]/, "").trim() || "sem motivo"}`);
  return texto.split(SEPARADOR).map((t) => t.trim()).filter(Boolean).join("\n\n");
}

/** Escreve a próxima mensagem. null = nada a mandar. `followup` = número do toque quando o cliente sumiu. */
export async function escreverResposta(negocioId: string, followup?: number, direcao?: string): Promise<string | null> {
  const v = await config();
  if (!v) return null;
  const f = await ficha(negocioId);
  if (!f) return null;
  const messages: Anthropic.Beta.BetaMessageParam[] = f.historico.map((e) => ({ role: e.tipo === "RESPOSTA_RECEBIDA" ? "user" : "assistant", content: e.texto }));
  if (!messages.length) messages.push({ role: "user", content: "[Ainda não houve conversa. Escreva a 1ª mensagem seguindo a estrutura da 1ª mensagem do sistema: você real com o link do portfólio, um fato específico do negócio, o site já feito com o link da prévia e uma chamada confiante. 4 balões curtos separados por ---, até ~70 palavras sem contar os links, sem preço e sem pedir reunião.]" });
  else if (messages[0].role === "assistant") messages.unshift({ role: "user", content: "[Início da conversa: você abordou este negócio primeiro.]" });
  if (followup && messages.at(-1)!.role === "assistant") {
    messages.push({ role: "user", content: `[O cliente não respondeu à sua última mensagem. Escreva o follow-up nº ${followup} de ${cadencia(f.historico).length}, seguindo a seção 13 da skill 12 (${f.historico.some((e) => e.tipo === "RESPOSTA_RECEBIDA") ? "cadência B: retome o ponto exato que ficou pendente, ou facilite a resposta" : `cadência A: ${["acrescente uma hipótese útil", "ofereça um microvalor (uma observação curta sobre a prévia ou o negócio)", "reduza o esforço com uma pergunta de escolha simples", ""][followup - 1] || "siga a tabela"}`}): curto, com motivo novo, sem "viu minha mensagem?" e sem culpa.${followup === cadencia(f.historico).length ? " É o último: fechamento de ciclo educado, dizendo que vai encerrar para não insistir e deixando a porta aberta." : ""}]` });
  }
  if (direcao) messages.push({ role: "user", content: `[O dono pediu este rumo para a sua próxima mensagem: "${direcao.slice(0, 600)}". Siga o rumo, no seu tom.]` });
  if (messages.at(-1)!.role === "assistant") return null; // a última foi nossa: esperar o cliente
  return perguntar(v, [{ type: "text", text: await promptFixo(v), cache_control: { type: "ephemeral" } }, { type: "text", text: f.contexto }], messages);
}

const nota = (negocioId: string, texto: string) => registrarEvento({ negocioId, ...AUTOR, tipo: "NOTA", texto });

type Motivo = "primeira" | "resposta" | "followup";

async function processar(negocioId: string, motivo: Motivo, toque?: number) {
  const v = await config();
  const automatico = (await db.negocio.findUnique({ where: { id: negocioId }, select: { automatico: true } }))?.automatico;
  if (!v || !(automatico || { primeira: v.primeiraMensagem, resposta: v.responder, followup: v.followups }[motivo])) return;
  const s = await situacaoEnvio(negocioId);
  if (!s.pode) {
    // vários "Prospecta aí" seguidos caem no mesmo horário: quem perdeu a vez entra de novo na fila, em vez de ser descartado
    if (s.motivo === "espacamento" && s.liberaEm) {
      agendarVendedor(negocioId, motivo, toque, Math.max(5_000, new Date(s.liberaEm).getTime() - Date.now()) + 5_000 + Math.random() * 30_000);
      return;
    }
    if (s.motivo !== "pausado") await nota(negocioId, `Vendedor IA não enviou: ${s.mensagem}`);
    return;
  }
  const autor = motivo === "followup" ? { ...AUTOR, agenteNome: `${AUTOR.agenteNome} · follow-up ${toque}` } : AUTOR;
  const texto = await escreverResposta(negocioId, motivo === "followup" ? toque : undefined);
  if (!texto || texto.startsWith("[SILENCIO]")) return;
  if (texto.startsWith("[HUMANO]")) {
    await db.negocio.update({ where: { id: negocioId }, data: { conversaPausada: true } });
    await nota(negocioId, `Vendedor IA passou para você: ${texto.replace("[HUMANO]", "").trim() || "precisa de uma pessoa"}. Conversa parada.`);
    return;
  }
  for (const [i, balao] of texto.split(SEPARADOR).slice(0, 4).entries()) {
    const limpo = (await limparTexto(balao.trim())).texto;
    if (!limpo) continue;
    if (i > 0) await new Promise((r) => setTimeout(r, 2500 + Math.random() * 3000));
    try {
      await enviarMensagem(negocioId, limpo, autor);
    } catch (e) {
      if (!(e instanceof EnvioBloqueado)) throw e;
      await nota(negocioId, `Vendedor IA não enviou: ${e.message}${e.motivo === "lista_negra" ? `\nTexto: ${limpo}` : ""}`);
      return;
    }
  }
}

// shortcut: fila em memória do processo do Next; se o servidor reiniciar antes do prazo, a resposta se perde. Para rodar em várias instâncias (Vercel), trocar por fila persistente.
const agendados = new Map<string, ReturnType<typeof setTimeout>>();

/** Espera um pouco (como gente digitando e para juntar mensagens seguidas do cliente) e responde uma vez. */
export function agendarVendedor(negocioId: string, motivo: Motivo, toque?: number, esperaMs?: number) {
  clearTimeout(agendados.get(negocioId));
  const atraso = esperaMs ?? (motivo === "resposta" ? 20_000 + Math.random() * 40_000 : 5_000);
  agendados.set(
    negocioId,
    setTimeout(() => {
      agendados.delete(negocioId);
      processar(negocioId, motivo, toque).catch(async (e) => {
        console.error("[vendedor]", e);
        await nota(negocioId, `Vendedor IA falhou: ${e instanceof Error ? e.message : String(e)}`).catch(() => null);
      });
    }, atraso),
  );
}

// ---------------------------------------------------------------- follow-up

type Mensagem = { tipo: string; agenteNome: string | null; criadoEm: Date };

/** Qual follow-up mandar agora (1, 2 ou 3), ou null. `eventos` em ordem de data, só mensagens (sem respostas automáticas). */
export function proximoToque(eventos: Mensagem[], agora = new Date()): number | null {
  const ultima = eventos.at(-1);
  if (!ultima || ultima.tipo !== "MENSAGEM_ENVIADA") return null; // nunca falamos, ou o cliente falou por último
  const desdeResposta = eventos.slice(eventos.findLastIndex((e) => e.tipo === "RESPOSTA_RECEBIDA") + 1);
  const feitos = Math.max(0, ...desdeResposta.map((e) => Number(e.agenteNome?.match(/follow-up (\d)/)?.[1] ?? 0)));
  const cad = cadencia(eventos);
  if (feitos >= cad.length) return null;
  return agora.getTime() - ultima.criadoEm.getTime() >= cad[feitos] * 86_400_000 ? feitos + 1 : null;
}

/** Seg a sáb, das 9h às 19h no horário de Brasília: ninguém recebe follow-up de madrugada nem no domingo. */
function horarioComercial(agora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(agora).map((x) => [x.type, x.value]));
  return p.weekday !== "Sun" && Number(p.hour) >= 9 && Number(p.hour) < 19;
}

async function varrerFollowups() {
  const v = await config();
  if (!v || !horarioComercial()) return;
  const candidatos = await db.negocio.findMany({
    where: { etapa: { in: ["CONTATADO", "RESPONDEU"] }, conversaPausada: false, semWhatsapp: false, ...(v.followups ? {} : { automatico: true }) },
    select: { id: true, automatico: true, etapa: true, eventos: { where: { tipo: { in: ["MENSAGEM_ENVIADA", "RESPOSTA_RECEBIDA"] }, automatica: false }, orderBy: { criadoEm: "asc" }, select: { tipo: true, agenteNome: true, criadoEm: true } } },
  });
  for (const n of candidatos) {
    if (agendados.has(n.id)) continue;
    const toque = proximoToque(n.eventos);
    if (toque) agendarVendedor(n.id, "followup", toque);
    // "Prospecta aí" clicado e a 1ª mensagem nunca saiu (servidor reiniciou, fila perdida): manda agora
    else if (!n.eventos.length && n.automatico && n.etapa === "CONTATADO") agendarVendedor(n.id, "primeira", undefined, 5_000 + Math.random() * 60_000);
  }
}

/** Chamado uma vez quando o servidor sobe (src/instrumentation.ts): confere a cada 15 minutos. */
export function iniciarFollowups() {
  const g = globalThis as { __followups?: ReturnType<typeof setInterval> };
  if (g.__followups) return; // o Next em desenvolvimento recarrega módulos: um relógio só
  g.__followups = setInterval(() => varrerFollowups().catch((e) => console.error("[follow-up]", e)), 15 * 60_000);
}
