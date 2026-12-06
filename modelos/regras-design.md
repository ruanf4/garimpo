# Regras de design — páginas de negócio local

## 1. Olhar de designer antes de montar
- Olhe as fotos reais antes de tudo: luz, materiais, cores, público. Escreva numa linha o clima (ex.: "barbearia escura, couro e madeira"; "nutricionista clara, verde e branco").
- O layout do Figma é estrutura, não modelo: mude cor, peso, fotos e ritmo até a página parecer feita para ESTE negócio.
- Defina a sensação (confiança, cuidado, energia, sobriedade) e deixe cada escolha servir a ela.

## 2. Tipografia e hierarquia
- Desktop 1920: H1 64–88px; H2 44–56px; H3/nomes 24–30px; texto 18–20px; nada abaixo de 15px.
- Mobile 390: H1 32–40px; H2 26–30px; H3 20–22px; texto 16px; nada abaixo de 13px.
- Cada nível ≥1,25× o seguinte (1,2× no mobile). Se dois papéis têm tamanho parecido, separe ou junte.
- Altura de linha: texto 1,5–1,65; títulos 1,05–1,2. Tracking de títulos −0,01 a −0,03em, nunca abaixo de −0,04em.
- Linha de texto com 45–70 caracteres (max-width ~65ch); nunca parágrafo cruzando o canvas.
- Contraste de peso: título 600–700 contra texto 400. No máximo 2 famílias e 4 arquivos de fonte.

## 3. Espaço e ritmo
- Padding vertical de seção: 120–160px no desktop, 64–96px no mobile.
- Escala base 8 (8/16/24/32/48/64/96/128). Dentro do grupo 8–16px, entre grupos 32–48px, entre seções 120+.
- Mais espaço acima do título que abaixo (ex.: 48 acima, 16–24 abaixo).
- Conteúdo ocupa ≥55% da altura da seção. Seção com pouco conteúdo: junte com a vizinha ou dê a ela uma foto, nunca centralize um bloco pequeno num canvas vazio.
- Container de 1200–1320px no 1920, mesmas bordas esquerda/direita na página toda.
- Separe seções por troca de fundo ou espaço, não por linhas.

## 4. Cor e contraste
- Tire a paleta do logo e das fotos: 1 cor de marca, neutros levemente tingidos dela, 1 acento só para ações (CTA, links).
- Proporção aproximada 60 neutro / 30 marca / 10 acento. O acento não vira decoração.
- WCAG AA: texto ≥4,5:1; texto grande (≥24px, ou ≥19px bold) e ícones/controles ≥3:1.
- Em fundo colorido, texto secundário é um tom da própria cor, nunca cinza.
- Escuro ou claro pelo ambiente (barbearia, tatuagem: escuro cabe; clínica, nutrição, pet: claro).
- Saturação contida; sem roxo/lilás se a marca não tem.

## 5. Fotos e imagens
- Fotos reais do negócio primeiro; a melhor (fachada, ambiente, trabalho) vai no hero.
- `object-fit: cover` com `object-position` no assunto; uma proporção por linha (4:5, 4:3, 1:1).
- Nunca a mesma foto duas vezes, nem recorte dela.
- Proibido: renders 3D, cards de vidro, blobs, mockups e qualquer arte do Figma que não seja do nicho. Arte que não combina sai, não fica "de enfeite".
- Sem filtro, duotone ou granulado. Texto sobre foto só em área calma, com fundo sólido; senão, abaixo dela.
- Poucas fotos (1–3): hero + uma seção; o resto com tipografia, blocos de cor e ícones. Esconda a galeria. Banco de imagem só para detalhe do nicho (mãos, ferramentas), no máximo 1 em 3.

## 6. Ícones
- Phosphor duotone, um só peso; 28–40px em cards, 20–24px inline; cor = marca/acento.
- Cada ícone diz o item: tesoura → corte; pata → banho e tosa; balança → consulta jurídica.
- Nunca o mesmo ícone em dois itens, nem genérico (check, estrela, raio) para tudo.
- Sem emoji; ícone sempre com rótulo.

## 7. Seções que fazem sentido
- Base: hero (nome + o que faz + bairro + CTA), serviços reais, diferenciais com fatos, avaliações reais do Google (texto literal, nota), horário + endereço + mapa, CTA final, rodapé.
- Galeria só com ≥4 fotos boas; equipe só com fotos e nomes reais.
- Esconda: preços/planos sem dados, números inventados, depoimentos inventados, FAQ genérico, newsletter, blog, logos de clientes, app.
- CTA principal: WhatsApp (`wa.me` com mensagem pronta), verbo + objeto ("Agendar pelo WhatsApp"). Máx. 2 ações no hero; botão fixo de WhatsApp no mobile.
- Formulário: troque por botão de WhatsApp. Se ficar, precisa de título, rótulos visíveis e motivo claro dentro de um card. Campo solto é proibido.
- Saúde e advocacia: tom sóbrio, sem promessa de resultado nem "antes e depois".

## 8. Movimento e interação
- Só resposta a hover/toque e uma entrada do hero (≤1,1s, uma vez).
- Hover 150ms entrando, 120ms saindo; `cubic-bezier(.2,.8,.2,1)`; nunca ease-in, bounce ou overshoot.
- Botão: escurece um passo e sobe 1px; no clique, `scale(.97–.985)`. Card com link sobe 2px. Foto em link: zoom 1,02–1,03 em 500–600ms dentro de `overflow:hidden`.
- Anime só transform, opacity e cor. Hover dentro de `@media (hover:hover) and (pointer:fine)`.
- `prefers-reduced-motion`: tira deslocamento, mantém só cor/opacidade; nada fica escondido.
- Sem fade-in a cada seção no scroll, parallax em texto, carrossel automático, brilho ou tilt.
- Foco visível: anel de 2px na cor de ação; alvos de toque ≥44px.

## Sinais de página genérica (proibido)
- Rótulo pequeno (eyebrow) em cima de todo título; numeração 01/02/03 sem sequência real.
- Três cards iguais ícone+título+texto como estrutura da página inteira.
- Faixa de números inventados ("+500 clientes", "98% satisfeitos").
- Texto em gradiente, glassmorphism, blobs, renders 3D, sombra brilhante sem deslocamento.
- Card com barra colorida num lado só.
- Tudo centralizado; texto minúsculo flutuando em canvas enorme; seção meio vazia.
- Frases de modelo: "soluções", "excelência", "experiência única", "qualidade e compromisso", "transforme sua vida", "seja bem-vindo", "não é só X, é Y".
- Lorem ipsum, "[Nome da Empresa]", placeholders, pessoas/depoimentos inventados.
- Mesma foto repetida, banco de imagem genérico, roxo por padrão.

## 9. Checklist final (passe tudo antes de entregar)
- Em 5 s dá para saber o que é, onde fica e como chamar no WhatsApp?
- Os tamanhos mínimos da seção 2 e o contraste AA batem em 1920 e 390?
- Nenhuma seção vazia, apertada ou sem sentido para o nicho?
- Toda imagem é do negócio ou do nicho; nada decorativo sobrou do Figma?
- Cada ícone corresponde ao item e nenhum se repete?
- Paleta vem da marca/fotos, com um acento só para ação?
- Nenhum sinal da lista de proibidos?
- Um designer deste nicho assinaria esta página? Se não, refaça.
