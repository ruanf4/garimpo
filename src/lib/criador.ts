import "server-only";

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import Anthropic from "@anthropic-ai/sdk";

import { aleatorio } from "@/lib/cripto";
import { ativo, type Valores } from "@/lib/config";
import { db } from "@/lib/db";
import { valoresDoNegocio } from "@/lib/modelos";
import { registrarEvento, type Autor } from "@/lib/negocios";
import { gerarPrevia } from "@/lib/previas";
import { avancarPeloTempo, concluirProgresso, iniciarProgresso, lerProgresso, marcarProgresso } from "@/lib/progresso";
import { acabarPagina, coresDoLayout, printsDaPagina, extrairEscolhas, extrasDoLayout, faixasDoLayout, figuraComFaixas, folhaDeImagens, iconesDoLayout, imagensRelevantes, layoutsPG, lerLayout, montarPG, textosDoHtml, type Escolhas } from "@/lib/figma-pg";

/**
 * Cria uma página única para o negócio com o Claude (a conta logada nesta máquina, ou a API key de
 * Conexões → Vendedor IA): o Claude desenha do zero como designer do ramo, com as regras de modelos/regras-design.md,
 * as fotos reais do Google Maps e uma revisão pelos prints. A página vira um Modelo oculto e gera a prévia normal.
 * (paginaComFigma, montada sobre os layouts do Figma, ficou só para testes: o resultado parecia cópia do modelo.)
 */

/**
 * Regras de design fixas (modelos/regras-design.md, destiladas das skills Impeccable, Emil Kowalski e Taste):
 * entram em todo pedido de página e na revisão. Editar o arquivo muda o gerador sem mexer no código.
 */
async function comRegras(sistema: string) {
  const regras = await readFile(path.join(process.cwd(), "modelos/regras-design.md"), "utf8").catch(() => "");
  return regras.trim() ? `${sistema}

REGRAS DE DESIGN (obrigatórias; valem acima do layout de referência e, em conflito com qualquer instrução acima, valem estas):
${regras.trim()}` : sistema;
}
const MODELO_PADRAO = "claude-opus-5-5";

/** Nicho → layouts de referência (ids do PG.fig) e fotos do banco (public/fotos-previa). Alterna entre os layouts por negócio. */
// Cada ramo aponta para os layouts com o clima certo (cores, peso, tipografia), escolhidos a dedo:
// 4-2423 preto e dourado com serifa itálica (barbearia, tatuagem); 1-7990 rosé feminino; 1-2652 verde-escuro acolhedor;
// 1-6857/1-7090 marinho e creme de clínica premium; 1-1530 escuro com dourado; 1-370 marinho executivo; 1-3806/1-4408 verde claro;
// 1-1044 marinho e vermelho de arquitetura; 4-453 vermelho e branco de serviço técnico; 4-1896 azul de telecom;
// 4-2115 preto e laranja; 1-568 roxo tech; 1-7323 azul de viagem; 1-2997 creme, marinho e dourado clássico.
const NICHOS: { re: RegExp; refs: string[]; titulo?: string }[] = [
  { re: /barb|tatu|tattoo|piercing/i, refs: ["4-2423"] },
  { re: /advoc|advog|jur[ií]d|direito/i, refs: ["1-6857", "1-7090"], titulo: "Cormorant Garamond" },
  { re: /sal[aã]o|cabeleir|est[eé]t|beleza|spa\b|sobrancelh|c[ií]lio|manicure|unha|maqui|depila|noiva|casament|confeit|doce/i, refs: ["1-7990", "1-2652"] },
  { re: /dent|odonto|harmoniza|m[eé]dic|fisio|cl[ií]nic|sa[uú]de|derma|ortoped|pediatr|cardio|ginec|laborat|exame/i, refs: ["1-6857", "1-7090", "1-1530"] },
  { re: /psic|terapia|nutri|coach|yoga|medita/i, refs: ["1-2652", "1-3806"] },
  { re: /arquitet|constru|engenh|imobili|corretor|incorpora/i, refs: ["1-1044", "1-370"] },
  { re: /cont[aá]b|contador|consultori|seguro|escrit[oó]rio|despachant|financ|cr[eé]dito/i, refs: ["1-370", "1-3806", "1-4408"] },
  { re: /internet|provedor|telecom|fibra|antena/i, refs: ["4-1896"] },
  { re: /ar.condicionado|refrigera|climatiz|manuten|reforma|el[eé]tric|encanad|hidr[aá]ul|pintur|marcen|serralh|vidra|instala|conserto|assist[eê]ncia|dedetiz|desentup|gesso|limpeza/i, refs: ["4-453", "4-1896"] },
  { re: /oficina|mec[aâ]nic|pneu|funilar|academ|crossfit|muscula|treino|luta/i, refs: ["4-2115", "1-370"] },
  { re: /hamb|burg|bar\b|pub|cervej|churras|espeto/i, refs: ["4-2423", "4-2115"] },
  { re: /hotel|pousad|turis|viag|passeio/i, refs: ["1-7323"] },
  { re: /ag[eê]ncia|tecnolog|inform[aá]tica|software|design|marketing/i, refs: ["1-568", "4-2115"] },
  { re: /restaur|lanch|pizz|cozinha|caf[eé]|padar|sushi|igreja|escola|curso|livr/i, refs: ["1-2997", "1-7323"] },
  { re: /pet|vet|tosa|jardin|floric|planta|org[aâ]nic/i, refs: ["1-3806", "1-4408"] },
];
const PADRAO = ["1-370", "1-3806", "1-7323"];

/** Fotos do banco por ramo (as mesmas de modelos/base/ramos.js). */
const FOTOS: { re: RegExp; fotos: string[] }[] = [
  { re: /barb/i, fotos: ["7m505b7myv", "06hgn8lmux", "gzp9zeqpfl", "r9yrhh2jqy"] },
  { re: /est[eé]t|beleza|spa|pele|depila|massag|sobrancelh|c[ií]lio|manicure|unha/i, fotos: ["vh22rvc5ut", "lrsat4ncls", "hiznjouvsy", "ywgbuf1qki"] },
  { re: /pet|vet|tosa|animal|c[aã]o|cachorr|gato/i, fotos: ["zo5gdp2qy1", "s2qpblptl5", "4t0bqid9gs", "11hxy2urgd"] },
  { re: /dent|odonto|orto|sorriso|implant/i, fotos: ["3j10qn5pts", "6hv52gtpo3", "n79o15bh30", "yxeej34dkf"] },
  { re: /advoc|advog|jur[ií]d|direito/i, fotos: ["3cnoezplfx", "j5lxkndrec", "skbxljoili", "up9j4ezynj"] },
  { re: /nutri|dieta|aliment/i, fotos: ["v9aog26r2w", "28vmipxpq4", "ntnydj9qxc", "skbxljoili"] },
  { re: /academ|fitness|crossfit|muscula|treino|pilates|funcional|gym/i, fotos: ["lncln1ne6k", "00rnnuwglm", "xlget53can", "3h89eh3wij"] },
  { re: /m[eé]dic|fisio|ortoped|cardio|dermat|pediatr|ginec|psic|sa[uú]de|hospital|laborat|exame|terapia/i, fotos: ["kn1ockc4y2", "7nqjs4wwqw", "5yufl6lc0e", "wtwx4bz4fd"] },
  { re: /cont[aá]b|contador|fiscal|tribut/i, fotos: ["jonmp7tpgk", "rfvhcugml3", "y2gubqipxd", "j5lxkndrec"] },
  { re: /ar.condicionado|refrigera|climatiz|manuten|reforma|el[eé]tric|encanad|hidr[aá]ul|pintur|marcen|serralh|vidra|instala|conserto|assist[eê]ncia|oficina|mec[aâ]nic|dedetiz|desentup|gesso/i, fotos: ["o8dvpxyoiy", "ejzbx7umtv", "qqvt4trecf", "uuugzveu0r"] },
  { re: /restaur|bar\b|lanch|pizz|hamb|burg|churras|cozinha|comida|caf[eé]|padar|sushi/i, fotos: ["ccf37a44ab", "47e77904cb", "0hcmit272c", "iwuaheibse"] },
];
const FOTOS_PADRAO = ["i93pw8ne0f", "cywvwt28ti", "j5lxkndrec", "8c35014ce3"];

const SISTEMA = `Você é diretor de arte e desenvolvedor front-end sênior de um estúdio que faz sites para negócios locais brasileiros. Você desenha DO ZERO a landing page deste negócio, que vai ser mostrada ao dono como PRÉVIA do site novo dele. Ela tem que parecer feita à mão por um bom designer do ramo, para ESTE negócio: nunca um modelo genérico, nunca cara de site feito por IA.

ANTES DE ESCREVER (pense, não escreva na resposta):
1. Olhe as fotos reais. Que lugar é esse, que luz, materiais e cores, que público? Resuma o clima numa linha (ex.: "consultório de nutrição feminino, vinho e madeira, acolhedor"; "loja de suplementos, energia, preto e amarelo da fachada").
2. Defina a sensação (confiança, cuidado, energia, sobriedade, delicadeza) e deixe cada decisão servir a ela.
3. Paleta: tirada do logo e das fotos reais. 1 cor de marca, neutros levemente tingidos dela, 1 acento só para ação (botões, links). Sem foto real, escolha pelo ramo com bom gosto (nada de verde-limão, roxo ou azul genérico por padrão).
4. Tipografia do Google Fonts com personalidade do ramo, no máximo 2 famílias: uma para títulos, outra para texto. Ex.: serifa elegante (Fraunces, Cormorant Garamond, Playfair Display, DM Serif Display) para estética, nutrição, advocacia, confeitaria; grotesca forte ou condensada (Archivo, Barlow Condensed, Anton, Space Grotesk) para academia, suplementos, oficina, barbearia moderna; humanista (Figtree, Plus Jakarta Sans, Outfit, Manrope) para texto. Inter, Roboto, Poppins e Montserrat como fonte única deixam a página genérica: evite.
5. Composição: escolha um conceito de topo que combine com o ramo e com a melhor foto (foto grande ao lado do título; foto emoldurada com o nome em letra grande; faixa de cor chapada com a foto recortada; tipografia gigante quando não há foto boa). Varie a composição entre as seções (texto e foto lado a lado, lista com foto, faixa de destaque com a nota, mosaico só se houver 4+ fotos boas, endereço em letra grande com o mapa). Nunca a mesma grade de três cartões em toda seção.

CONTEÚDO:
- Use só os dados fornecidos. Nunca invente depoimento, nome de pessoa, número de clientes, anos de experiência, prêmio, registro profissional (CRN, CRM, OAB), preço ou garantia. Prova social = a nota e o número de avaliações do Google (só se vierem), com link para o Maps.
- Serviços típicos do ramo podem ser citados de forma genérica e verdadeira. Textos curtos, diretos, português do Brasil, tom de negócio local. Títulos dão nome às coisas; botões são verbo + objeto ("Agendar pelo WhatsApp", "Ver no mapa").
- Proibido no texto: "transforme", "solução completa", "jornada", "experiência única", "eleve", "potencialize", "de excelência", "qualidade e compromisso", "seja bem-vindo", "não perca", "não é só X, é Y".
- Nome do negócio: se o nome do Google tem um slogan colado ("Nutricionista Fulana - ESPECIALISTA EM…"), use a parte do nome como marca e o resto, reescrito com cuidado (sem erro de digitação), como linha de apoio.
- Seções (5 a 8): topo (nome, o que faz, bairro, botão do WhatsApp e "ver no mapa"), serviços, diferenciais com fatos verdadeiros, o espaço/fotos (só com fotos reais boas), nota do Google, onde fica (endereço, horário se vier, mapa em <iframe> do Google Maps com output=embed), chamada final, rodapé. Sem preço, FAQ genérico, newsletter, blog, equipe inventada.
- Ação principal: WhatsApp com o link exato fornecido. Botão fixo de WhatsApp no celular (embaixo, sem cobrir o conteúdo final).

FOTOS:
- Fotos reais do local primeiro: a melhor vai no topo. Você vê cada uma: escolha com critério. Foto com legenda ou texto gravado, foto panorâmica 360° distorcida, foto escura, tremida ou com cliente em destaque: recorte com object-position para esconder o defeito ou não use. Nunca foto com criança.
- Fotos do banco são ilustrativas (detalhe do ramo: mãos, ferramentas, comida, produto): no máximo 2 na página, nunca apresentadas como "nosso espaço", "nossa equipe" ou "nossos clientes", nunca no lugar do rosto do profissional.
- Nunca a mesma foto duas vezes. object-fit: cover com object-position no assunto, cantos arredondados discretos, proporção pensada (4:5, 4:3, 1:1). Texto sobre foto só com fundo sólido ou véu forte; senão, ao lado.
- Sem nenhuma foto real: topo tipográfico forte (nome grande, bloco de cor da marca, ícone grande do ramo) e no máximo 1–2 fotos do banco como detalhe.

ÍCONES: Phosphor duotone por CSS (funciona sem JavaScript): <link rel="stylesheet" href="https://unpkg.com/@phosphor-icons/web@2.1.1/src/duotone/style.css"> e <i class="ph-duotone ph-fork-knife" aria-hidden="true"></i>. Nome em inglês que existe no Phosphor 2.1 (scissors, fork-knife, heartbeat, leaf, barbell, paw-print, tooth, scales, map-pin, clock, star, whatsapp-logo, calendar-check, hand-heart, flower-lotus, drop, sparkle, storefront, truck, wrench, coffee, pill, apple-logo…). Cada ícone diz o seu item; nunca o mesmo ícone em dois itens; sempre com rótulo; nunca um quadrado ou círculo vazio no lugar de ícone.

TÉCNICA:
- Um arquivo HTML só, CSS num <style>, fontes do Google Fonts (preconnect, display=swap), o CSS do Phosphor acima e nenhuma outra biblioteca. Sem React, Tailwind, Lucide ou Motion. JavaScript é opcional e mínimo: a página tem que ficar inteira, bonita e legível SEM JavaScript (é assim que ela é revisada).
- Movimento só em CSS: hover/press dos botões e cartões (150ms, cubic-bezier(.2,.8,.2,1)), uma entrada suave do topo; tudo dentro de @media (prefers-reduced-motion: no-preference). Sem carrossel automático, parallax, contador animado ou fade em toda seção.
- Responsivo de verdade: container de 1200–1320px no computador; no celular uma coluna, nada passa da tela em 320px, alvos de toque com 44px ou mais.
- <html lang="pt-BR">, <title> com nome + ramo + bairro (até 60 caracteres), meta description (até 155), og:title, og:description, og:image (a primeira foto), meta theme-color. Um só <h1>, títulos em ordem, <header>, <main>, <footer>. Foto do topo com fetchpriority="high"; as outras com loading="lazy" e decoding="async"; width e height em toda <img>. JSON-LD LocalBusiness com os dados reais.

Responda SÓ com o HTML completo, começando por <!doctype html>. Sem markdown, sem explicação.`;

/** Modo Figma: o layout já está pronto (convertido do Figma com todos os assets). O Claude só decide o conteúdo. */
const SISTEMA_PG = `Você é um designer sênior adaptando uma landing page para um negócio local brasileiro. O layout do Figma é a ESTRUTURA: grade, ritmo, composição e assets prontos. Não é para copiar o modelo idêntico: pense como designer para que a página fique bonita e pareça feita para ESTE negócio, conversando com o ambiente real dele (as fotos). A página vai ser mostrada ao dono do negócio como prévia do site novo dele.

Você recebe: o layout inteiro com as faixas (seções) marcadas em vermelho (F1, F2…), uma folha com as imagens do layout numeradas (#id), as fotos do negócio numeradas, a paleta do layout, os ícones do layout com o texto ao lado de cada um, a lista de textos e os dados do negócio.

PENSE ANTES COMO DESIGNER (não escreva isso na resposta):
- Que clima o ambiente das fotos passa (cores, materiais, luz, público)? A página tem que ter esse clima.
- O que um designer deste ramo faria? Uma página de pet shop não tem o mesmo clima de um escritório de advocacia. Nada no site pode parecer sobra do layout original.
- Quais seções do layout servem a um negócio local? Uma página de negócio local tem: topo com a promessa e o botão do WhatsApp, diferenciais, serviços, o espaço e as fotos, a nota do Google, onde fica e uma chamada final.

SEÇÕES ("esconder_faixas"): esconda as faixas que não fazem sentido para este negócio ou que ficariam vazias ou falsas: preço, parcelamento, bônus, módulos, garantia em dias, "o que dizem nossos alunos" sem depoimento real, galeria de vídeos sem vídeo, galeria com mais quadros do que fotos boas do negócio, contagem regressiva, autor ou instrutor do layout original, rodapé com direitos de outra marca (rodapé que dá para reescrever pode ficar). Mantenha o topo e pelo menos 4 seções. As faixas escondidas somem e a página fecha o espaço.

CORES ("cores"): a paleta do layout vem com os usos. Se as cores do layout brigam com o ambiente do negócio (ex.: azul de farmácia para uma barbearia de madeira escura e preto), troque cada cor de destaque por uma que combine com as fotos e com o ramo, mantendo o papel dela (fundo escuro continua escuro, fundo claro continua claro, destaque continua destaque). Se o layout já combina, devolva {} ou só ajustes finos. Nunca deixe texto claro em fundo claro ou escuro em escuro.

ÍCONES ("imagens" com "icone"): cada ícone da lista que fala de um item (serviço, diferencial, contato, endereço, horário, nota) vira um ícone do assunto daquele item, da biblioteca Phosphor (nome em inglês, minúsculas, com hífen, que existe no Phosphor 2.1), ex.: scissors, map-pin, star, calendar-check, clock, whatsapp-logo, phone, chat-circle-text, user, users-three, sparkle, medal, seal-check, shield-check, heart, hand-heart, coffee, beer-bottle, storefront, credit-card, money, gift, tag, drop, leaf, flame, lightning, wrench, hammer, paint-brush, broom, house, buildings, briefcase, scales, gavel, certificate, graduation-cap, book-open, tooth, first-aid, heartbeat, stethoscope, baby, dog, paw-print, fork-knife, hamburger, pizza, cake, barbell, car, motorcycle, truck, airplane, camera, eye, magic-wand, crown, diamond, hourglass, timer, thumbs-up, handshake, snowflake, thermometer, wifi-high, laptop, globe, instagram-logo, envelope, armchair, flower-lotus, smiley, music-notes, plant. Ícones iguais em itens diferentes são um erro: cada item com o seu. Check de lista, seta e ornamento ficam como estão ("manter"). Diga em "cor_icones" o hex do destaque da paleta final.

TEXTOS (um para cada id da lista):
- Mesmo papel do original: título continua título, subtítulo continua subtítulo, item de menu continua item de menu de uma ou duas palavras, botão continua botão curto (verbo + objeto, ex.: "Agendar pelo WhatsApp", "Chamar no WhatsApp", "Ver no mapa").
- Mesmo tamanho: entre 70% e 105% do número de caracteres do original, e no máximo o mesmo número de quebras de linha (\\n). O layout tem posições fixas: texto maior que o original quebra o design.
- Quando o original tem um título curto na primeira linha e a descrição embaixo (uma \\n depois do título), escreva igual: "Corte na tesoura\\nDescrição…". A primeira linha vira o título do item, em negrito.
- Português do Brasil, direto, no tom de um negócio local; títulos dão nome às coisas. Sem "transforme", "solução completa", "jornada", "experiência única", "eleve", "potencialize", "de excelência", "não perca".
- Use só os dados fornecidos. Nunca invente depoimento, nome de pessoa, número de clientes, anos de experiência, prêmio, certificação, registro profissional (CRO, CRM, OAB), preço ou garantia. Onde o layout traz um fato que o negócio não tem (ex.: "+ de 09 anos de experiência", "500 cirurgias"), troque por um benefício verdadeiro e genérico do ramo, ou pela nota do Google se vier.
- Depoimentos do layout: nunca invente depoimento nem nome de cliente. Repurpose o bloco: o nome vira o nome de um serviço ou diferencial, o texto vira a descrição dele. Se vier nota do Google, um deles pode dizer a nota e o número de avaliações.
- Tudo que é do negócio original do layout (nome do médico, da empresa, do curso, endereço, e-mail, Instagram, "Lorem ipsum", "Fulana de Tal") vira conteúdo DESTE negócio. Endereço e telefone: os reais; se faltar, troque por algo verdadeiro ("Atendimento pelo WhatsApp").
- Texto que não deve aparecer (sobra do layout original, texto de faixa escondida): devolva "" e ele some da página.
- Pode marcar UMA palavra ou expressão curta de destaque num título com **assim** (ela ganha a cor de destaque do layout).

IMAGENS (só os #id da folha; o que não estiver na folha fica como está):
- Itens "vaga" na folha são quadros lisos do layout feitos para receber foto (galeria, antes e depois): use "foto" com fotos diferentes em cada um; se não houver fotos para todos, esconda a faixa.
- "foto" + o número da foto do negócio: toda foto do layout que mostra pessoa, ambiente, produto ou resultado do negócio ORIGINAL tem que ser trocada (nunca deixe o rosto de outra pessoa no site deste negócio). Prefira as fotos reais do local para o topo e para o "sobre"; complete com as do banco. A foto entra cortada para preencher a moldura: escolha para cada moldura uma foto que funcione cortada nesse formato. Nunca foto com criança. Não repita a mesma foto em blocos vizinhos quando houver opção.
- "retrato" + o número da foto: só para a foto de fundo do topo que ocupa a largura toda, quando a melhor foto real é vertical, de pessoa ou pequena (esticada no fundo ficaria borrada ou cortaria o rosto). No computador o fundo fica liso e a foto entra emoldurada no lado vazio do topo; no celular ela ocupa a faixa de cima. O topo nunca fica sem foto real quando houver uma: use "retrato" em vez de "esconder". A mesma foto não se repete em outra seção.
- "logo": logo ou assinatura do negócio original, quando veio o logo real deste negócio.
- "nome": logo ou assinatura do negócio original quando NÃO veio logo real (vira o nome deste negócio escrito na fonte do layout). Diga em "cor_nome" a cor (hex) que fica legível onde o logo está.
- "mapa": print ou imagem de mapa (vira o mapa real do endereço).
- "icone" com "icone": o nome do Phosphor (veja ÍCONES).
- "manter": ornamentos, formas, texturas e fundos sem marca nem pessoa QUE COMBINEM com este negócio.
- "esconder" também para decoração que não tem nada a ver com o ramo: render 3D, mockup de celular ou de app, cartões de vidro, gráfico, ilustração de outro assunto, produto do negócio original. Se a faixa fica sem sentido sem ela, esconda a faixa inteira.
- "esconder": selo, emblema ou qualquer imagem com nome ou marca de outro negócio que não faça sentido trocar pelo nome.

Responda SÓ com um JSON, sem markdown, sem explicação:
{"esconder_faixas":[7,8],"cores":{"#3AB5F0":"#C9A25A"},"cor_icones":"#C9A25A","textos":{"1":"...","2":"..."},"imagens":{"5":{"usar":"foto","foto":1},"8":{"usar":"nome"},"9":{"usar":"manter"},"12":{"usar":"icone","icone":"scissors"}},"cor_nome":"#ffffff","titulo_seo":"Nome · ramo em Bairro (até 60 caracteres)","descricao_seo":"até 155 caracteres"}`;

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Layout convertido do Figma (modelos/pg) para o negócio: um dos do nicho que já foi convertido; senão os padrão; senão qualquer um. */
export async function escolherLayoutPG(n: { id: string; nome: string; categoria: string | null }) {
  const prontos = await layoutsPG();
  const texto = `${n.categoria ?? ""} ${n.nome}`;
  const daLista = (refs: string[]) => refs.map((r) => prontos.find((p) => p.endsWith(`-${r}`))).filter((p): p is string => !!p);
  const opcoes = [daLista(NICHOS.find((x) => x.re.test(texto))?.refs ?? []), daLista(PADRAO), prontos].find((l) => l.length) ?? [];
  return opcoes.length ? opcoes[hash(n.id) % opcoes.length] : null;
}

// relativas: valem na prévia do Garimpo e no site da Netlify (que recebe /fotos-previa junto)
function fotosDoNegocio(n: { id: string; nome: string; categoria: string | null; foto: string | null; fotos: string }) {
  const texto = `${n.categoria ?? ""} ${n.nome}`;
  // a ordem do banco gira por negócio: páginas do mesmo ramo não abrem todas com a mesma foto
  const lista = FOTOS.find((x) => x.re.test(texto))?.fotos ?? FOTOS_PADRAO, k = hash(n.id) % lista.length;
  const banco = [...lista.slice(k), ...lista.slice(0, k)].map((f) => `/fotos-previa/${f}.jpg`);
  let extras: string[] = [];
  try { extras = JSON.parse(n.fotos); } catch { /* sem fotos extras */ }
  const reais = [...new Set([n.foto, ...extras].filter((f): f is string => !!f && (f.startsWith("https://") || f.startsWith("/fotos-negocio/"))))];
  return { reais, banco };
}

/** Roda o Claude com uma imagem e um texto; devolve o texto da resposta. */
async function rodarClaude(v: Valores, conteudo: Anthropic.ContentBlockParam[], sistemaTexto = SISTEMA): Promise<string> {
  const modelo = String(v.modelo || "").trim() || MODELO_PADRAO;
  if (v.apiKey) {
    const msg = await new Anthropic({ apiKey: String(v.apiKey) }).messages
      .stream({
        model: modelo,
        max_tokens: 64000,
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        system: sistemaTexto,
        messages: [{ role: "user", content: conteudo }],
      })
      .finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("O Claude recusou criar esta página.");
    return msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  }
  // sem API key: Claude Code desta máquina; imagem e texto vão por stdin em stream-json
  const pasta = await mkdtemp(path.join(tmpdir(), "garimpo-criador-"));
  try {
    const sistema = path.join(pasta, "sistema.txt");
    await writeFile(sistema, sistemaTexto, "utf8");
    const entrada = JSON.stringify({ type: "user", message: { role: "user", content: conteudo } });
    const saida = await new Promise<string>((ok, falha) => {
      const p = spawn(process.env.CLAUDE_BIN || "claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--system-prompt-file", sistema, "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--model", modelo, "--effort", "high"], { cwd: pasta, windowsHide: true });
      let out = "", err = "";
      const relogio = setTimeout(() => { p.kill(); falha(new Error("O Claude local demorou mais de 15 minutos.")); }, 900_000);
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => { clearTimeout(relogio); falha(new Error(`Não achei o Claude Code nesta máquina (${e.message}).`)); });
      p.on("close", (c) => { clearTimeout(relogio); c === 0 ? ok(out) : falha(new Error(`Claude local saiu com erro ${c}: ${(err || out).slice(-400)}`)); });
      p.stdin.end(entrada + "\n");
    });
    const fim = saida.trim().split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x?.type === "result").at(-1);
    if (!fim || fim.is_error) throw new Error(`Claude local: ${String(fim?.result ?? "sem resposta").slice(0, 300)}`);
    return String(fim.result);
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => null);
  }
}

/**
 * Guarda as fotos reais do Maps em dados/fotos-negocio/<negócio>/ (servidas por /fotos-negocio/… e enviadas à Netlify
 * junto com a prévia): o site não depende do Google, que às vezes falha e muda os endereços. Falhou o download: fica a URL original.
 */
async function guardarFotosReais(negocioId: string, urls: string[]): Promise<string[]> {
  const pasta = path.join(process.cwd(), "dados/fotos-negocio", negocioId);
  await mkdir(pasta, { recursive: true });
  return Promise.all(urls.map(async (u, i) => {
    if (u.startsWith("/fotos-negocio/")) return u; // já guardada (ex.: foto que você mandou)
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) return u;
      await writeFile(path.join(pasta, `${i + 1}.jpg`), Buffer.from(await r.arrayBuffer()));
      return `/fotos-negocio/${negocioId}/${i + 1}.jpg`;
    } catch { return u; }
  }));
}

/** Baixa as fotos reais em tamanho pequeno (o Google entrega no tamanho pedido) para o Claude ver o que tem nelas. */
async function miniaturas(urls: string[]): Promise<(Buffer | null)[]> {
  return Promise.all(urls.map(async (u) => {
    try {
      const local = u.startsWith("/fotos-negocio/") ? path.join(process.cwd(), "dados", u) : u.startsWith("/fotos-previa/") ? path.join(process.cwd(), "public", u) : "";
      if (local) return await (await import("sharp")).default(local).resize({ width: 480 }).jpeg({ quality: 75 }).toBuffer();
      const r = await fetch(u.replace(/=w\d+-h\d+[^&]*$/, "=w480-h360-k-no"), { signal: AbortSignal.timeout(15_000) });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    } catch { return null; }
  }));
}

/** Logo real no site do negócio (img com "logo" no src/alt/class, ou apple-touch-icon). null quando não acha. */
export async function logoDoSite(site: string | null): Promise<{ url: string; data: Buffer; tipo: "image/png" | "image/jpeg" | "image/webp" | "image/gif" } | null> {
  if (!site || !/^https?:\/\//i.test(site)) return null;
  try {
    const html = await (await fetch(site, { signal: AbortSignal.timeout(8_000), headers: { "user-agent": "Mozilla/5.0" } })).text();
    const candidatos = [
      ...[...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /logo/i.test(t)).map((t) => t.match(/\ssrc=["']([^"']+)/i)?.[1]),
      html.match(/<link[^>]+rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)/i)?.[1],
    ].filter((u): u is string => !!u && !u.startsWith("data:"));
    for (const c of candidatos) {
      const url = new URL(c, site).href;
      const r = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      const tipo = r.headers.get("content-type")?.split(";")[0] ?? "";
      if (r.ok && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(tipo)) return { url, data: Buffer.from(await r.arrayBuffer()), tipo: tipo as "image/png" };
    }
  } catch { /* site fora do ar: segue sem logo */ }
  return null;
}

/** Tira cercas de markdown e confere que é uma página HTML. */
export function extrairHtml(resposta: string): string {
  const semCerca = resposta.replace(/^[\s\S]*?```(?:html)?\s*/i, (m) => (m.includes("```") ? "" : m)).replace(/```[\s\S]*$/, "");
  const inicio = semCerca.search(/<!doctype html|<html/i);
  const html = inicio >= 0 ? semCerca.slice(inicio).trim() : "";
  if (!/<\/html>\s*$/i.test(html) || html.length < 2000) throw new Error("O Claude não devolveu uma página HTML completa.");
  return html;
}

type DadosSeo = { nome: string; categoria: string | null; endereco: string | null; telefone: string; linkMaps: string | null; nota: number | null; avaliacoes: number | null };

/** Garante o básico de SEO e velocidade mesmo se o Claude esquecer: lang, viewport, fotos preguiçosas, JSON-LD e og. */
export function otimizarHtml(html: string, n: DadosSeo): string {
  let h = html;
  if (!/<html[^>]*\blang=/i.test(h)) h = h.replace(/<html/i, '<html lang="pt-BR"');
  const cabeca: string[] = [];
  if (!/name=["']viewport/i.test(h)) cabeca.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  let i = 0;
  h = h.replace(/<img\b[^>]*>/gi, (tag) => {
    const primeira = i++ === 0;
    let t = tag;
    if (primeira) {
      t = t.replace(/\sloading=["']lazy["']/i, "");
      if (!/fetchpriority=/i.test(t)) t = t.replace(/<img/i, '<img fetchpriority="high"');
    } else {
      if (!/loading=/i.test(t)) t = t.replace(/<img/i, '<img loading="lazy"');
      if (!/decoding=/i.test(t)) t = t.replace(/<img/i, '<img decoding="async"');
    }
    return t;
  });
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const descricao = h.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i)?.[1] ?? `${n.nome}${n.categoria ? `, ${n.categoria}` : ""}. Fale pelo WhatsApp.`;
  if (!/property=["']og:title/i.test(h)) cabeca.push(`<meta property="og:title" content="${esc(n.nome)}">`, `<meta property="og:description" content="${esc(descricao)}">`, '<meta property="og:type" content="website">');
  const foto = h.match(/<img[^>]+src=["'](https:\/\/[^"']+)/i)?.[1];
  if (foto && !/property=["']og:image/i.test(h)) cabeca.push(`<meta property="og:image" content="${esc(foto)}">`);
  if (!/application\/ld\+json/i.test(h)) {
    const ld = { "@context": "https://schema.org", "@type": "LocalBusiness", name: n.nome, ...(n.endereco ? { address: n.endereco } : {}), ...(n.telefone ? { telephone: n.telefone } : {}), ...(n.linkMaps ? { hasMap: n.linkMaps } : {}), ...(n.nota && n.avaliacoes ? { aggregateRating: { "@type": "AggregateRating", ratingValue: n.nota, reviewCount: n.avaliacoes } } : {}) };
    cabeca.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`);
  }
  return cabeca.length ? h.replace(/<\/head>/i, `${cabeca.join("\n")}\n</head>`) : h;
}

/** Cria a página com o Claude e gera a prévia. Demora de 1 a 4 minutos: chame sem esperar. O andamento fica em lerProgresso(negocioId). */
export async function criarPreviaComIA(negocioId: string, autor: Autor) {
  if (!lerProgresso(negocioId) || lerProgresso(negocioId)?.fim) iniciarProgresso(negocioId);
  try {
    return await criar(negocioId, autor);
  } catch (e) {
    concluirProgresso(negocioId, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

async function criar(negocioId: string, autor: Autor) {
  const v = (await ativo("vendedor"))?.valores ?? {};
  const n0 = await db.negocio.findUnique({ where: { id: negocioId } });
  if (!n0) throw new Error("Negócio não encontrado.");
  const html = await paginaLivre(v, n0);
  const modelo = await db.modelo.create({
    data: { nome: `IA · ${n0.nome}`, slug: `ia-${n0.id}-${aleatorio(4).toLowerCase().replace(/[^a-z0-9]/g, "")}`, html, ativo: false },
  });
  marcarProgresso(negocioId, 96, "Salvando a prévia");
  await registrarEvento({ negocioId, ...autor, tipo: "NOTA", texto: "Página desenhada pelo Claude para este negócio (regras de design + revisão pelos prints)." });
  return gerarPrevia(negocioId, modelo.id, {}, autor);
}

/**
 * Refaz a página de uma prévia que já existe (mesmo link): cria um Modelo novo e aponta a prévia para ele.
 * O Modelo antigo fica guardado. Não publica: o site público só muda quando a prévia for republicada.
 */
export async function refazerPrevia(previaId: string) {
  const v = (await ativo("vendedor"))?.valores ?? {};
  const p = await db.previa.findUniqueOrThrow({ where: { id: previaId }, include: { negocio: true } });
  if (!lerProgresso(p.negocioId) || lerProgresso(p.negocioId)?.fim) iniciarProgresso(p.negocioId);
  try {
    const html = await paginaLivre(v, p.negocio);
    const modelo = await db.modelo.create({ data: { nome: `IA · ${p.negocio.nome}`, slug: `ia-${p.negocioId}-${aleatorio(4).toLowerCase().replace(/[^a-z0-9]/g, "")}`, html, ativo: false } });
    await db.previa.update({ where: { id: p.id }, data: { modeloId: modelo.id } });
    concluirProgresso(p.negocioId);
    return modelo.id;
  } catch (e) {
    concluirProgresso(p.negocioId, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Negócio sem foto: o Rastro abre o link do lugar no Google Maps (a busca por nome volta em lista, sem fotos) e guarda as fotos no cadastro. */
async function completarFotos(n: Negocio): Promise<Negocio> {
  let extras: string[] = [];
  try { extras = JSON.parse(n.fotos); } catch { /* vazio */ }
  if (n.foto || extras.length || !n.linkMaps?.startsWith("https://www.google.com/maps/")) return n;
  try {
    const { fotosDoLugar } = await import("@/lib/rastro");
    const [foto, ...resto] = await fotosDoLugar(n.linkMaps);
    if (!foto) return n;
    return await db.negocio.update({ where: { id: n.id }, data: { foto, fotos: JSON.stringify(resto) } });
  } catch (e) {
    console.error("[fotos do Maps]", e);
    return n;
  }
}

/** A página desenhada do zero pelo Claude (sem layout fixo), com as regras de design e uma revisão pelos prints. Só o HTML. */
export async function paginaLivre(v: Valores, n0: Negocio): Promise<string> {
  marcarProgresso(n0.id, 5, "Buscando as fotos reais do Google Maps");
  const n = await completarFotos(n0);
  const d = valoresDoNegocio(n);
  const fotos = fotosDoNegocio(n);
  const locais = await guardarFotosReais(n.id, fotos.reais);
  const zap = d.whatsapp_link ? `${d.whatsapp_link}?text=${encodeURIComponent("Olá! Vi o site de vocês e queria mais informações.")}` : "";
  const texto = `<negocio>
Nome no Google: ${n.nome}
Ramo (Google): ${n.categoria ?? "não informado"}
Cidade: ${n.cidade ?? ""}
Endereço: ${n.endereco ?? "não informado"}
Telefone: ${d.telefone || "não informado"}
Link do WhatsApp (use exatamente): ${zap || "não tem: use o link do mapa no botão principal"}
Link do Google Maps: ${n.linkMaps ?? ""}
Nota no Google: ${d.nota || "sem nota"}${d.avaliacoes ? ` (${d.avaliacoes} avaliações)` : ""}
Site atual: ${n.site ?? "não tem"}
Instagram: ${n.instagram ?? "não informado"}
Ano: ${d.ano}
</negocio>

<fotos_reais_do_local fonte="Google Maps">
${locais.map((u, i) => `Foto real ${i + 1}: ${u}`).join("\n") || "(nenhuma)"}
</fotos_reais_do_local>
<fotos_do_banco fonte="ilustrativas">
${fotos.banco.map((u, i) => `Banco ${i + 1}: ${u}`).join("\n")}
</fotos_do_banco>
Use os endereços exatamente como estão (caminhos relativos). Você vê cada foto acima, com o mesmo número.

Desenhe a página da ${n.nome}.`;
  const imagem = (data: Buffer): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: data.toString("base64") } });
  const vistas: Anthropic.ContentBlockParam[] = [];
  marcarProgresso(n.id, 10, "Olhando as fotos do negócio");
  for (const [i, b] of (await miniaturas(locais)).entries()) if (b) vistas.push({ type: "text", text: `Foto real ${i + 1}:` }, imagem(b));
  for (const [i, b] of (await miniaturas(fotos.banco)).entries()) if (b) vistas.push({ type: "text", text: `Banco ${i + 1}:` }, imagem(b));
  const logo = await logoDoSite(n.site);
  if (logo) vistas.push({ type: "text", text: `Logo real do site do negócio: ${logo.url}` }, { type: "image", source: { type: "base64", media_type: logo.tipo, data: logo.data.toString("base64") } });
  const contexto: Anthropic.ContentBlockParam[] = [...vistas, { type: "text", text: texto }];
  const parar = avancarPeloTempo(n.id, 15, 70, "Claude desenhando a página", 300_000);
  let html: string;
  try { html = otimizarHtml(extrairHtml(await rodarClaude(v, contexto, await comRegras(SISTEMA))), { ...n, telefone: d.telefone }); } finally { parar(); }
  // olhar de diretor de arte: vê a página pronta (computador e celular) e devolve a versão corrigida
  marcarProgresso(n.id, 75, "Revisão de designer (computador e celular)");
  const revista = await revisarHtml(v, n, html, contexto).catch((e) => { console.error("[revisão]", e); return null; });
  if (revista) html = otimizarHtml(revista, { ...n, telefone: d.telefone });
  return html;
}

const SISTEMA_REVISAO_HTML = `Você é o diretor de arte que aprova a prévia antes de ela ir para o dono do negócio. Recebe os prints da página PRONTA (computador 1920 em metade do tamanho, e celular 390), as fotos do negócio, os dados e o HTML.

Olhe como um designer exigente deste ramo: a página parece feita à mão para ESTE negócio? Confira contra as REGRAS DE DESIGN abaixo, uma por uma, e procure: texto pequeno ou ilegível, contraste fraco, foto repetida, foto ruim ou mal recortada (legenda gravada, panorama distorcido, rosto cortado), foto de banco fingindo ser do local, ícone faltando ou repetido, quadrado vazio, seção vazia ou apertada, textos sobrepostos, tudo centralizado, grade de três cartões repetida, paleta sem relação com as fotos, cara de modelo genérico, quebra no celular, espaço sobrando.

Responda:
- se está bonita de verdade e sem defeito: só {"ok":true}
- senão: a página inteira corrigida (HTML completo, começando por <!doctype html>), sem markdown e sem explicação. Corrija de verdade, inclusive refazendo a composição de uma seção se for o caso; mantenha os dados, os links e as fotos fornecidas.`;

/** Revisão pelos prints: devolve o HTML corrigido, ou null se está bom (ou se não deu para revisar). */
async function revisarHtml(v: Valores, n: Negocio, html: string, contexto: Anthropic.ContentBlockParam[]): Promise<string | null> {
  const prints = await printsDaPagina(html);
  if (!prints.desktop.length) return null;
  const jpg = (data: Buffer): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: data.toString("base64") } });
  const conteudo: Anthropic.ContentBlockParam[] = [
    { type: "text", text: `Página pronta da ${n.nome} no computador (de cima para baixo):` },
    ...prints.desktop.map(jpg),
    { type: "text", text: "A mesma página no celular:" },
    ...prints.mobile.map(jpg),
    ...contexto,
    { type: "text", text: `HTML da página:\n${html}\n\nRevise e responda.` },
  ];
  const resposta = await rodarClaude(v, conteudo, await comRegras(SISTEMA_REVISAO_HTML));
  if (!/<!doctype html|<html/i.test(resposta)) return null;
  console.log(`[revisão] ${n.nome}: página corrigida pelo diretor de arte`);
  return extrairHtml(resposta);
}

export type Negocio = NonNullable<Awaited<ReturnType<typeof db.negocio.findUnique>>>;

/** Só o HTML (sem salvar nem publicar): também serve para testar um layout com um negócio. */
/** `prontas`: escolhas já feitas (refazer a montagem sem chamar o Claude de novo). */
export async function paginaComFigma(v: Valores, n: Negocio, pasta: string, prontas?: Escolhas) {
  marcarProgresso(n.id, 6, "Abrindo o layout do Figma");
  const { html, conteudo: c, figma } = await lerLayout(pasta);
  const d = valoresDoNegocio(n);
  const fotos = fotosDoNegocio(n);
  marcarProgresso(n.id, 9, "Baixando as fotos reais do Google Maps");
  const locais = await guardarFotosReais(n.id, fotos.reais);
  const lista = [...locais, ...fotos.banco];
  const zap = d.whatsapp_link ? `${d.whatsapp_link}?text=${encodeURIComponent("Olá! Vi o site de vocês e queria mais informações.")}` : "";
  const logo = await logoDoSite(n.site);
  let logoUrl: string | null = null;
  if (logo) {
    const ext = logo.tipo.split("/")[1].replace("jpeg", "jpg");
    await mkdir(path.join(process.cwd(), "dados/fotos-negocio", n.id), { recursive: true });
    await writeFile(path.join(process.cwd(), "dados/fotos-negocio", n.id, `logo.${ext}`), logo.data);
    logoUrl = `/fotos-negocio/${n.id}/logo.${ext}`;
  }
  marcarProgresso(n.id, 12, "Separando as imagens do layout");
  const folha = await folhaDeImagens(pasta, c);
  const extras = await extrasDoLayout(pasta, c, lista);
  const jpg = (data: Buffer): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: data.toString("base64") } });
  const faixas = faixasDoLayout(html);
  const pedacos = await figuraComFaixas(figma, c.largura, faixas);
  const conteudo: Anthropic.ContentBlockParam[] = [
    { type: "text", text: `Layout do Figma "${c.nome}" (página inteira, de cima para baixo em ${pedacos.length} partes; faixas marcadas em vermelho):` },
    ...pedacos.map(jpg),
    { type: "text", text: "Folha com as imagens do layout (#id em amarelo):" },
    jpg(folha),
  ];
  const minis = await miniaturas(fotos.reais);
  for (const [i, m] of minis.entries()) if (m) conteudo.push({ type: "text", text: `Foto ${i + 1} (real, do Google Maps):` }, jpg(m));
  const sharp = (await import("sharp")).default;
  for (const [k, f] of fotos.banco.entries()) {
    const b = await sharp(path.join(process.cwd(), "public", f)).resize({ width: 360 }).jpeg({ quality: 70 }).toBuffer().catch(() => null);
    if (b) conteudo.push({ type: "text", text: `Foto ${locais.length + k + 1} (banco de imagens, ilustrativa):` }, jpg(b));
  }
  if (logo) conteudo.push({ type: "text", text: "Logo real do negócio (veio do site dele):" }, { type: "image", source: { type: "base64", media_type: logo.tipo, data: logo.data.toString("base64") } });
  const relevantes = imagensRelevantes(c).map((i) => i.id);
  const originais = textosDoHtml(html);
  const paleta = coresDoLayout(html, extras.svgs);
  const icones = iconesDoLayout(html, c);
  conteudo.push({
    type: "text",
    text: `<negocio>
Nome: ${n.nome}
Ramo (Google): ${n.categoria ?? "não informado"}
Cidade: ${n.cidade ?? ""}
Endereço: ${n.endereco ?? "não informado"}
Telefone: ${d.telefone || "não informado"}
Nota no Google: ${d.nota || "sem nota"}${d.avaliacoes ? ` (${d.avaliacoes} avaliações)` : ""}
Instagram: ${n.instagram ?? "não informado"}
Logo real: ${logo ? "sim (imagem acima)" : "não tem"}
Fotos do negócio: ${lista.length} (numeradas acima)
</negocio>

<textos_do_layout formato="id | tamanho da fonte | largura da caixa | caracteres | texto original">
${c.textos.map((t) => { const o = originais[t.id] ?? t.texto; return `${t.id} | ${Math.round(t.tamanho)}px | ${t.largura}px | ${o.length} | ${JSON.stringify(o)}`; }).join("\n")}
</textos_do_layout>

<faixas formato="faixa | altura em px | ids dos textos dentro">
${faixas.map((f) => `F${f.n} | ${Math.round(f.fim - f.ini)}px | ${f.ids.filter((x) => x[0] === "t").map((x) => x.slice(1)).join(", ") || "sem texto"}`).join("\n")}
</faixas>

<paleta_do_layout formato="cor | usos">
${paleta.map((p) => `${p.cor} | ${p.usos}`).join("\n")}
</paleta_do_layout>

<icones_do_layout formato="#id | tamanho | texto ao lado">
${icones.map((i) => `#${i.id} | ${i.w}x${i.h} | texto ${i.texto}: ${JSON.stringify((originais[i.texto] ?? "").slice(0, 70))}`).join("\n") || "nenhum"}
</icones_do_layout>

<imagens_da_folha>${relevantes.join(", ")}</imagens_da_folha>

Preencha o layout para a ${n.nome}. Responda só o JSON.`,
  });
  const parar = avancarPeloTempo(n.id, 15, 85, "Claude escrevendo o conteúdo no layout do seu Figma", 240_000);
  let resposta = "";
  if (!prontas) try { resposta = await rodarClaude(v, conteudo, await comRegras(SISTEMA_PG)); } finally { parar(); }
  else parar();
  marcarProgresso(n.id, 88, "Montando a página com os assets do Figma");
  const montar = async (esc: Escolhas) => {
    const pagina = montarPG(pasta, html, esc, { ...extras, nome: n.nome, fotos: lista, logo: logoUrl, whatsapp: zap || n.linkMaps || "", enderecoMapa: n.endereco || `${n.nome} ${n.cidade ?? ""}`, fonte: c.fontes[0] ?? "sans-serif", fonteTitulo: NICHOS.find((x) => x.re.test(`${n.categoria ?? ""} ${n.nome}`))?.titulo, titulos: new Set(c.textos.filter((t) => t.tamanho >= 28).map((t) => String(t.id))), grandes: new Set(c.imagens.filter((i) => i.tipo === "fundo" && i.w >= 1200).map((i) => String(i.id))), imagens: c.imagens, textos: c.textos });
    const acabada = await acabarPagina(pagina, faixas, (esc.esconder_faixas ?? []).filter((x) => Number.isInteger(x) && x > 1));
    return otimizarHtml(acabada, { ...n, telefone: d.telefone });
  };
  let escolhas = prontas ?? extrairEscolhas(resposta);
  marcarProgresso(n.id, 90, "Acabamento: seções, contraste e ícones");
  let final = await montar(escolhas);
  if (!prontas) {
    // olhar de designer: o Claude vê a página pronta e corrige o que um designer do ramo não assinaria
    marcarProgresso(n.id, 91, "Revisão de designer (computador e celular)");
    const revisao = await revisarComoDesigner(v, n, final, escolhas, conteudo.slice(1 + pedacos.length)).catch((e) => { console.error("[revisão]", e); return null; });
    if (revisao) {
      escolhas = revisao;
      final = await montar(escolhas);
    }
  }
  return { final, escolhas, nomeLayout: c.nome };
}

const SISTEMA_REVISAO = `Você é o diretor de arte que aprova a prévia antes de ela ir para o dono do negócio. Você recebe os prints da página PRONTA (computador e celular), a folha de imagens do layout, as fotos do negócio, os dados e as escolhas que montaram a página (JSON).

Olhe como um designer do ramo deste negócio olharia: a página conversa com o ambiente das fotos? Tem algo genérico, sobrando do layout original, sem sentido para o ramo, ilegível, vazio, apertado, repetido ou feio? Confira contra as REGRAS DE DESIGN abaixo, uma por uma.

Você só pode mexer no que as escolhas controlam: esconder_faixas (faixas inteiras), cores (troca de paleta), cor_icones, textos (mesmo tamanho do original), imagens (foto, retrato, logo, nome, mapa, icone, manter, esconder) e cor_nome.

Responda SÓ um JSON:
- se está bom de verdade: {"ok":true}
- se não: {"problemas":["…","…"], …e só as chaves que mudam, no mesmo formato das escolhas…}. Em "textos" e "imagens" mande só os ids que mudam. "esconder_faixas" e "cores", se mandar, vão completos (substituem os anteriores).`;

/** Segunda passada: o Claude vê os prints da página montada e devolve as escolhas corrigidas (null = está bom ou não deu). */
async function revisarComoDesigner(v: Valores, n: Negocio, html: string, escolhas: Escolhas, contexto: Anthropic.ContentBlockParam[]): Promise<Escolhas | null> {
  const prints = await printsDaPagina(html);
  if (!prints.desktop.length) return null;
  const jpg = (data: Buffer): Anthropic.ImageBlockParam => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: data.toString("base64") } });
  const conteudo: Anthropic.ContentBlockParam[] = [
    { type: "text", text: `Página pronta da ${n.nome} no computador (de cima para baixo):` },
    ...prints.desktop.map(jpg),
    { type: "text", text: "A mesma página no celular:" },
    ...prints.mobile.map(jpg),
    ...contexto,
    { type: "text", text: `Escolhas que montaram esta página:
${JSON.stringify(escolhas)}

Revise e responda só o JSON.` },
  ];
  const resposta = await rodarClaude(v, conteudo, await comRegras(SISTEMA_REVISAO));
  const ini = resposta.indexOf("{"), fim = resposta.lastIndexOf("}");
  if (ini < 0) return null;
  const r = JSON.parse(resposta.slice(ini, fim + 1)) as Partial<Escolhas> & { ok?: boolean; problemas?: string[] };
  if (r.ok || !r.problemas?.length) return null;
  console.log(`[revisão] ${n.nome}: ${r.problemas.join(" | ")}`);
  return {
    ...escolhas,
    ...r,
    textos: { ...escolhas.textos, ...(r.textos ?? {}) },
    imagens: { ...escolhas.imagens, ...(r.imagens ?? {}) },
  };
}
