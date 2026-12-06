// Compartilhado pelos modelos de modelos/base/: identifica o ramo pela categoria + nome do negócio
// e preenche fotos, textos, serviços, bairro e WhatsApp. Sem variáveis do Garimpo aqui dentro (ele as escaparia).
(function () {
  var F = "/fotos-previa/";
  var RAMOS = [
    { re:/barb/i, fotos:["7m505b7myv","06hgn8lmux","gzp9zeqpfl","r9yrhh2jqy"],
      cta:"Agendar horário", lead:"Corte, barba e acabamento na navalha. Escolha o horário pelo WhatsApp e chegue na hora certa.",
      sobre:"Aqui o atendimento é com hora marcada, no capricho e sem pressa. Você chega, senta e sai do jeito que pediu.",
      itens:[["Corte","Máquina, tesoura e acabamento no detalhe."],["Barba","Toalha quente, navalha e alinhamento."],["Corte e barba","Os dois na mesma cadeira, no mesmo horário."],["Sobrancelha","Acabamento rápido para fechar o visual."]] },
    { re:/est[eé]t|beleza|spa|pele|depila|massag|sobrancelh|cílio|cilio|manicure|unha/i, fotos:["vh22rvc5ut","lrsat4ncls","hiznjouvsy","ywgbuf1qki"],
      cta:"Marcar avaliação", lead:"Tratamentos de pele e corpo, com avaliação antes de começar. Marque o seu horário pelo WhatsApp.",
      sobre:"Cada tratamento começa com uma conversa: entendemos o que você quer e indicamos o caminho certo para a sua pele.",
      itens:[["Avaliação","A primeira conversa, para entender o que você quer."],["Limpeza de pele","Pele limpa, hidratada e sem agressão."],["Tratamentos faciais","Protocolos indicados para o seu tipo de pele."],["Massagem e drenagem","Para relaxar e cuidar do corpo."]] },
    { re:/pet|vet|banho e tosa|tosa|animal|cão|cao|cachorr|gato/i, fotos:["zo5gdp2qy1","s2qpblptl5","4t0bqid9gs","11hxy2urgd"],
      cta:"Agendar banho", lead:"Banho e tosa com cuidado e sem pressa. Agende o horário do seu pet pelo WhatsApp.",
      sobre:"Seu pet é tratado com calma, do banho à tosa. Você agenda pelo WhatsApp e busca no horário combinado.",
      itens:[["Banho","Produtos para o tipo de pelo de cada animal."],["Tosa","Na máquina ou na tesoura, do jeito que você pedir."],["Hidratação","Pelo macio e sem nós."],["Unhas e ouvidos","Os cuidados que fazem diferença no dia a dia."]] },
    { re:/dent|odonto|orto|sorriso|implant/i, fotos:["3j10qn5pts","6hv52gtpo3","n79o15bh30","yxeej34dkf"],
      cta:"Agendar avaliação", lead:"Da limpeza ao tratamento completo, com horário marcado. Agende a sua avaliação pelo WhatsApp.",
      sobre:"Antes de qualquer tratamento, uma avaliação explicada sem pressa: você entende o que precisa e decide com calma.",
      itens:[["Avaliação e limpeza","O ponto de partida de qualquer tratamento."],["Clareamento","Dentes mais claros com acompanhamento."],["Ortodontia","Aparelho e alinhadores para cada caso."],["Implantes e próteses","Para voltar a mastigar e sorrir com segurança."]] },
    { re:/advoc|advog|jur[ií]d|direito/i, fotos:["3cnoezplfx","j5lxkndrec","skbxljoili","up9j4ezynj"],
      cta:"Falar com o escritório", lead:"Conte o seu caso e entenda quais são os seus direitos. A primeira conversa começa pelo WhatsApp.",
      sobre:"Você fala direto com quem cuida do seu caso. A gente explica cada passo em palavras simples, sem juridiquês.",
      titulo:"Como podemos ajudar", sec:"Atuação",
      itens:[["Primeira conversa","Você conta o caso e sai sabendo os próximos passos."],["Análise de documentos","Contratos, notificações e o que mais você tiver em mãos."],["Acompanhamento do processo","Você sabe em que pé está, sem precisar correr atrás."],["Acordos","Quando dá para resolver sem processo, a gente tenta primeiro."]] },
    { re:/nutri|dieta|aliment/i, fotos:["v9aog26r2w","28vmipxpq4","ntnydj9qxc","skbxljoili"],
      cta:"Marcar consulta", lead:"Um plano alimentar feito para a sua rotina, com acompanhamento de perto. Marque a consulta pelo WhatsApp.",
      sobre:"Nada de dieta impossível: o plano parte da sua rotina e do que você gosta de comer, com retornos para ajustar.",
      itens:[["Consulta e avaliação","Seu histórico, sua rotina e o seu objetivo."],["Plano alimentar","Comida de verdade, que cabe no seu dia."],["Acompanhamento","Retornos para ajustar o que for preciso."],["Objetivos específicos","Emagrecimento, ganho de massa ou saúde."]] },
    { re:/academ|fitness|crossfit|muscula|treino|pilates|funcional|gym/i, fotos:["lncln1ne6k","00rnnuwglm","xlget53can","3h89eh3wij"],
      cta:"Agendar aula experimental", lead:"Musculação, treino funcional e aulas com orientação de quem entende. Venha conhecer: chame no WhatsApp.",
      sobre:"Treino com orientação do primeiro dia em diante. Você chega, faz a avaliação e sai com o seu plano.",
      itens:[["Musculação","Aparelhos e pesos livres, com orientação."],["Treino funcional","Força, fôlego e mobilidade."],["Aulas coletivas","Para treinar em grupo e manter o ritmo."],["Avaliação física","Para começar sabendo onde você está."]] },
    { re:/m[eé]dic|fisio|ortoped|cardio|dermat|pediatr|ginec|psic[oó]l|sa[uú]de|hospital|laborat|exame|terapia|quiropra|fonoaud/i, fotos:["kn1ockc4y2","7nqjs4wwqw","5yufl6lc0e","wtwx4bz4fd"],
      cta:"Agendar consulta", lead:"Atendimento com calma, do primeiro contato ao acompanhamento. Agende a sua consulta pelo WhatsApp.",
      sobre:"Cada paciente é ouvido com atenção antes de qualquer conduta. Você entende o tratamento e decide com segurança.",
      titulo:"Como cuidamos de você", sec:"Atendimento",
      itens:[["Consulta","Escuta, avaliação e plano para o seu caso."],["Exames e avaliação","O que for preciso para um diagnóstico claro."],["Tratamento","Acompanhamento de perto, passo a passo."],["Retorno","Para ver a evolução e ajustar o que for preciso."]] },
    { re:/cont[aá]b|contador|fiscal|tribut|imposto|abertura de empresa/i, fotos:["jonmp7tpgk","rfvhcugml3","y2gubqipxd","j5lxkndrec"],
      cta:"Falar com o contador", lead:"A burocracia fica com a gente: impostos, folha e abertura de empresa. Fale com um contador pelo WhatsApp.",
      sobre:"Você cuida do negócio e a gente cuida dos números, com tudo explicado em palavras simples e prazos em dia.",
      titulo:"Como podemos ajudar", sec:"Serviços",
      itens:[["Abertura de empresa","Do CNPJ ao alvará, sem dor de cabeça."],["Impostos em dia","Apuração, guias e o regime mais vantajoso."],["Folha de pagamento","Funcionários, pró-labore e encargos certinhos."],["Consultoria","Para decidir com números na mão."]] },
    { re:/ar.condicionado|refrigera|climatiz|manuten|reforma|el[eé]tric|encanad|hidr[aá]ul|pintur|marcen|serralh|vidra[cç]|varal|instala[cç]|conserto|assist[eê]ncia t[eé]cnica|oficina|mec[aâ]nic|dedetiz|desentup|gesso|telhad/i, fotos:["o8dvpxyoiy","ejzbx7umtv","qqvt4trecf","uuugzveu0r"],
      cta:"Pedir orçamento", lead:"Serviço bem feito, no prazo combinado e com garantia. Peça o seu orçamento pelo WhatsApp.",
      sobre:"Você manda uma foto ou conta o que precisa, a gente passa o orçamento e combina o melhor dia para ir até você.",
      titulo:"O que a gente resolve", sec:"Serviços",
      itens:[["Orçamento rápido","Mande uma foto pelo WhatsApp e receba o valor."],["Instalação","Feita por quem entende, com acabamento caprichado."],["Manutenção","Para evitar dor de cabeça e gasto maior depois."],["Garantia","Você fica tranquilo depois do serviço."]] },
    { re:/restaur|bar\b|lanch|pizz|hamb|burg|churras|cozinha|comida|bistr|cantina|trattoria|sushi|japon|padaria|caf[eé]|espetaria|gastronom|self service/i, fotos:["ccf37a44ab","47e77904cb","0hcmit272c","iwuaheibse"],
      cta:"Reservar mesa", lead:"Comida feita na hora e mesa para a família e os amigos. Faça a sua reserva pelo WhatsApp.",
      sobre:"Cozinha aberta, receitas da casa e mesa para ficar mais um pouco. Reserve pelo WhatsApp e chegue com lugar garantido.",
      titulo:"O que sai da nossa cozinha", sec:"Cardápio",
      itens:[["Pratos da casa","As receitas que trazem gente de volta."],["Almoço","Para a pausa do dia a dia."],["Jantar","Mesa posta para ficar mais tempo."],["Grupos e reservas","Aniversários e encontros, com mesa garantida."]] }
  ];
  var PADRAO = { fotos:["i93pw8ne0f","cywvwt28ti","j5lxkndrec","8c35014ce3"],
      cta:"Chamar no WhatsApp", lead:null,
      sobre:"Atendimento de perto, de quem conhece a cidade e os clientes pelo nome. Mande a sua dúvida pelo WhatsApp.",
      itens:[["Atendimento de perto","Quem atende conhece você e a cidade."],["Orçamento pelo WhatsApp","Mande a sua dúvida e receba a resposta por lá."],["Horário combinado","Você escolhe a melhor hora para vir."],["Endereço fácil","Veja o mapa e chegue sem erro."]] };

  var d = document.documentElement.dataset;
  var r = RAMOS.filter(function (x) { return x.re.test(d.cat || ""); })[0] || PADRAO;
  var $ = function (s) { return document.querySelectorAll(s); };
  var txt = function (sel, v) { if (v) $(sel).forEach(function (e) { e.textContent = v; }); };

  // a foto real do negócio (Google Maps) entra no topo; as outras vêm do banco de imagens do ramo
  var fotos = r.fotos.map(function (f) { return F + f + ".jpg"; });
  if (/^https:\/\//.test(d.foto || "")) fotos[0] = d.foto;
  $(".js-foto").forEach(function (img) { img.src = fotos[+img.dataset.i]; });
  $(".js-fundo").forEach(function (e) { e.style.backgroundImage = "url(\"" + fotos[+e.dataset.i] + "\")"; });
  txt('[data-t="cta"]', r.cta); txt('[data-t="lead"]', r.lead); txt('[data-t="sobre"]', r.sobre);
  txt('[data-t="titulo-servicos"]', r.titulo); txt('[data-t="sec-servicos"]', r.sec);

  // listas: cada .js-lista tem um <template> filho; [data-s=n|t|d] recebem número, título e descrição
  $(".js-lista").forEach(function (ul) {
    var tpl = ul.querySelector("template"), max = +(ul.dataset.max || 4);
    r.itens.slice(0, max).forEach(function (it, i) {
      var c = tpl.content.cloneNode(true);
      c.querySelectorAll('[data-s="n"]').forEach(function (e) { e.textContent = "0" + (i + 1); });
      c.querySelectorAll('[data-s="t"]').forEach(function (e) { e.textContent = it[0]; });
      c.querySelectorAll('[data-s="d"]').forEach(function (e) { e.textContent = it[1]; });
      c.querySelectorAll(".js-foto-item").forEach(function (e) { e.src = fotos[i % 4]; });
      ul.appendChild(c);
    });
  });
  // faixa corrida com os serviços
  $(".js-marquee").forEach(function (m) {
    var s = r.itens.map(function (it) { return it[0]; }), html = "";
    for (var k = 0; k < 4; k++) s.forEach(function (x) { var sp = document.createElement("span"); sp.textContent = x; html += sp.outerHTML + "<i>✦</i>"; });
    m.innerHTML = html + html;
  });

  // bairro: formato do Google "… - Bairro, Cidade - UF, CEP"; sem esse formato, só a cidade
  var partes = (d.end || "").split(" - "), bairro = "";
  for (var i = partes.length - 1; i > 0; i--) { if (/^\s*[A-Z]{2}\b/.test(partes[i])) { bairro = partes[i - 1].split(",")[0].trim(); break; } }
  var cidade = (d.cidade || "").split(",")[0].trim();
  if (bairro === cidade || bairro.length > 40) bairro = "";
  txt(".js-bairro", bairro || cidade);
  txt(".js-local", bairro ? bairro + ", " + cidade : cidade);

  // WhatsApp com mensagem pronta; telefone clicável
  $(".js-zap").forEach(function (a) {
    var h = a.getAttribute("href"); if (h) a.href = h + (h.indexOf("?") < 0 ? "?" : "&") + "text=" + encodeURIComponent("Olá! Vi o site de vocês e queria mais informações.");
  });
  $(".js-tel").forEach(function (a) { var n = (a.textContent || "").replace(/\D/g, ""); a.href = n ? "tel:+55" + n : "#"; });

  // topo muda ao rolar; revelação única ao entrar na tela
  var nav = document.querySelector(".nav");
  if (nav) addEventListener("scroll", function () { nav.classList.toggle("rolou", scrollY > 40); }, { passive:true });
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("vis"); io.unobserve(e.target); } }); }, { rootMargin:"0px 0px -8% 0px" });
    $(".revela").forEach(function (e) { io.observe(e); });
  } else { $(".revela").forEach(function (e) { e.classList.add("vis"); }); }
})();
