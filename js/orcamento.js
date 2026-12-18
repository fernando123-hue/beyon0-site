/* ==========================================================================
   ORÇAMENTO COM IA — a página (/orcamento). A tela segue o ESTADO que o
   servidor devolve (etapa, mensagens, estimativa, direções, escolha,
   alterações, proposta, pagamentos): recarregar, sair e voltar ou abrir em
   outra aba dá no mesmo lugar. Os números (valor, sinal, prazo) vêm sempre
   do motor de preço pelo servidor; aqui só se formata.
   Todo texto entra por textContent (nada de innerHTML com dado de fora).
   Regras da revisão (2026-10-07): nada é redesenhado se não mudou (foco e
   rolagem ficam); um pedido por vez; respostas velhas são descartadas; a
   espera não morre em silêncio; o aviso de erro vai para onde a pessoa vê.
   ========================================================================== */
(function () {
  'use strict';
  var API = window.BZOrcamento, PV = window.BZPrevia;
  var $ = function (id) { return document.getElementById(id); };
  /* as perguntas da 1ª pintura (html.orc-nova, js/ancoras.js): daqui em diante quem as mostra e esconde é este script. Sai antes da guarda: sem um
     módulo, as perguntas (sem botão funcionando) não ficam à vista. Numa visita nova o retomar() abaixo as abre na mesma tarefa: nenhum quadro sem elas */
  document.documentElement.classList.remove('orc-nova');
  /* um script não chegou (rede, bloqueador): sem isso a página ficava morta sem dizer nada (auditoria 2026-10-09, F19) */
  if (!API || !PV || !window.BZVisor || !window.BZPerguntas || !window.BZToques || !window.BZDetalhes || !window.BZEspera || !window.BZAjustes) { semScripts(); return; }
  var Toques = window.BZToques;
  function semScripts() {
    var aviso = $('o-aviso');
    if (!aviso) return;
    $('o-aviso-texto').textContent = 'Parte desta página não carregou. Recarregue para tentar de novo.';
    $('o-tentar').textContent = 'Recarregar';
    $('o-tentar').addEventListener('click', function () { location.reload(); });
    $('o-form').hidden = true;
    $('o-atalhos').hidden = true;
    aviso.hidden = false;
  }
  var RECUPERACAO = 'Não consegui concluir a análise neste momento. Suas informações foram preservadas. Vamos continuar de onde paramos.';
  /* (dono, 15/11) o nome de cada modelo pelo que ele faz, para quem não é do meio (= api/_vendas/recomendacao.mjs) */
  var NOMES = { conversao: 'Para vender mais', autoridade: 'Para passar confiança', experiencia: 'Para encantar' };
  /* até o sinal; no escopo e no sinal, só para dúvidas (api/_vendas/consultor.mjs, ETAPAS_SO_DUVIDAS) */
  var CONVERSA_ABERTA = ['descoberta', 'estimativa', 'contato', 'direcoes', 'escolhida', 'alteracoes', 'escopo', 'aguardando_pagamento'];
  /* (perto do pagamento, o lembrete de não colar dados do cartão vai na própria caixa: revisão de segurança do PR 34) */
  var DICA_DUVIDA = { escopo: 'Ex.: o domínio já vem incluído? (não escreva dados de cartão)', aguardando_pagamento: 'Ex.: quando eu pago o restante? (não escreva dados de cartão)' };
  var REPEDIR_MS = 60e3;
  var E = null;                 /* o último estado do servidor */
  var seq = 0, emVoo = null;    /* respostas fora de ordem: só a mais nova vale */
  var pedindo = {};             /* direção → até quando NÃO pedir de novo (posse de outro pedido) */
  var inicioGeracao = {};
  var assinaturas = {};         /* bloco → o que foi desenhado (não refaz o que não mudou) */
  var ultimaAcao = null, relogio = null, enviando = false, retomando = false;

  /* ---------- o orçamento como conversa (spec docs/superpowers/specs/2026-11-13-orcamento-conversa-design.md) ----------
     A conversa É a página: está sempre à vista. Numa conversa nova, os passos fixos (js/orcamento-toques.js) começam quando a configuração
     diz se há consultor; sem ele (sem chave, ou a configuração não veio), a caixa de texto some e tudo vai por toques */
  var temConsultor = false, perguntasIniciadas = false;
  /* (orçamento no chat, parte 1, spec 2026-12-10) o chat limpo: com a chave e o consultor, só a conversa (sem botões, barra de etapas nem radar).
     A classe fica enquanto houver consultor; "Seguir tocando" a tira e devolve tudo */
  var chatLimpo = false;
  var chatModelos = false, chatResumo = false;   /* (parte 2) os modelos e os ajustes DENTRO da conversa: só com o chat limpo e a chave BZ_CHAT_MODELOS (js/orcamento-na-conversa.js) */
  /* o que vai para dentro da conversa: 0 nada, 1 modelos e ajustes (parte 2), 2 e também o resumo e o pagamento (parte 3) */
  function nivelNaConversa() { return chatModelos ? (chatResumo ? 2 : 1) : 0; }
  var identidadeLigada = false;
  var configPronta = API.sessaoConfig().then(function (cfg) { identidadeLigada = !!(cfg && cfg.consultor && cfg.identidade === true); temConsultor = !!(cfg && cfg.consultor); chatLimpo = temConsultor && !!(cfg && cfg.chat_limpo === true); chatModelos = chatLimpo && cfg.chat_modelos === true; chatResumo = chatModelos && cfg.chat_resumo === true; }, function () { temConsultor = false; chatLimpo = false; chatModelos = false; chatResumo = false; })
    .then(function () {
      Toques.configurar({ consultor: temConsultor, chatLimpo: chatLimpo });
      if (window.BZOrcLogo) window.BZOrcLogo.configurar({ identidade: identidadeLigada, chatLimpo: chatLimpo });   /* (P1a da identidade, js/orcamento-logo.js) */
      verConversa();
      /* a conversa retomada pode ter chegado antes desta resposta: o desenho de cima e o bloco do total entram agora */
      if (chatLimpo && E) { Toques.atualizar(E); extrasNaConversa(); }
      if (window.BZOrcLogo && E) window.BZOrcLogo.atualizar(E);   /* (o botão do logo também só vale na etapa certa quando o estado chegou antes da configuração) */
    });
  function limpoAtivo() { return chatLimpo && Toques.comConsultor(); }
  /* a classe (css/orcamento-chat-limpo.css esconde botões, barra e radar), o recado de "sem valor automático" no fim da conversa e os detalhes do
     preço no bloco do total (js/orcamento-extras-zero.js). Sem o chat limpo, tudo volta ao lugar */
  var diagNaConversa = null;
  /* a dica da caixa começa em "Ou conte" porque há opções acima; no chat limpo não há, então o "Ou" sai */
  var dicaComOpcoes = $('o-texto').getAttribute('placeholder') || '';
  /* a dica da caixa num lugar só: a da etapa (dúvida no resumo e no pagamento) vence; no chat limpo, sem o "Ou" */
  function arrumarDica() {
    var et = E && E.conversa && E.conversa.etapa;
    $('o-texto').placeholder = Object.prototype.hasOwnProperty.call(DICA_DUVIDA, et) ? DICA_DUVIDA[et] : limpoAtivo() ? dicaComOpcoes.replace(/^Ou conte/, 'Conte') : dicaComOpcoes;
  }
  function arrumarChatLimpo() {
    if (!chatLimpo) return;   /* (chave desligada: a tela de hoje, sem tocar em nada) */
    var limpo = limpoAtivo(), diag = $('o-diagnostico');
    document.documentElement.classList.toggle('is-chat-limpo', limpo);
    if (chatLimpo) arrumarDica();
    if (chatLimpo && !limpo && Toques.ativo()) $('o-atalhos').hidden = true;   /* ("Seguir tocando": os atalhos de exemplo dão lugar às opções, como no começo dos toques) */
    if (limpo && !diag.hidden && !diagNaConversa) {
      diagNaConversa = el('li', 'orc-diag-conversa');
      diagNaConversa.setAttribute('data-toque', '');
      diagNaConversa.setAttribute('data-toque-tardio', '');   /* (volta depois das falas quando a conversa é redesenhada) */
      $('o-log').insertBefore(diagNaConversa, ficaNoFim());
      diagNaConversa.appendChild(diag);
    } else if ((!limpo || diag.hidden) && diagNaConversa) {
      $('o-est').parentNode.insertBefore(diag, $('o-est'));
      diagNaConversa.remove();
      diagNaConversa = null;
    }
    if (window.BZExtrasZero && typeof window.BZExtrasZero.arrumar === 'function') window.BZExtrasZero.arrumar();
    if (window.BZNaConversa) window.BZNaConversa.atualizar(limpo ? nivelNaConversa() : 0);   /* (parte 2) "Seguir tocando" derruba o chat limpo: os blocos voltam ao lugar */
  }
  function verConversa() {
    var aberta = !E || CONVERSA_ABERTA.indexOf(E.conversa.etapa) >= 0;
    arrumarChatLimpo();
    mostrar('o-conversa', true);
    mostrar('o-form', aberta && temConsultor && Toques.comConsultor());
    [].forEach.call(document.querySelectorAll('.orc-perguntar'), function (p) { p.hidden = !temConsultor; });
  }
  /* uma conversa nova (sem mensagens nem preço gravado) começa pelos toques, uma vez */
  function iniciarPerguntas() {
    if (perguntasIniciadas) return;
    perguntasIniciadas = true;
    configPronta.then(function () {
      window.BZPerguntas.iniciar();
      /* (chat limpo) nenhum toque no começo: a pessoa escreve; a caixa de texto já está à vista */
      if (limpoAtivo()) { verConversa(); return; }
      Toques.iniciar({ consultor: temConsultor });
      verConversa();
      $('o-atalhos').hidden = true;   /* (os atalhos de exemplo dão lugar às opções da conversa) */
    });
  }
  /* o preço ao vivo (js/orcamento-perguntas.js) usa o mesmo cartão; a voz anuncia o valor novo. Enquanto o valor espera o caso (Toques.reterValor),
     a conta só alimenta o radar: o número não aparece */
  var ultimaSim = null;
  var SEM_VALOR = 'Esse pacote precisa de uma conversa.';
  var ESPERA_VALOR_MS = 1200, PLANTA_MAX_MS = 20000, PLANTA_TETO_MS = 90000, PASSO_MS = 500;
  /* (teste com a IA real, 15/11) o prazo de segurança do valor conta só com o mapa À VISTA: fora da tela o mapa fica parado (de propósito) e o valor
     passava à frente dele. O teto absoluto garante que o valor nunca fica preso (quem nunca olha o mapa vê o valor em 90 s) */
  function aVista(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect(), topo = 0, base = window.innerHeight, caixa = document.getElementById('o-log-caixa');
    if (caixa && caixa.contains(el)) { var c = caixa.getBoundingClientRect(); topo = Math.max(topo, c.top); base = Math.min(base, c.bottom); }
    return r.height > 0 && r.bottom > topo && r.top < base;
  }
  /* (revisão) os dois lugares do mapa: o cartão da conversa (celular) e a faixa (computador); um cartão vazio que sobrou não esconde a faixa */
  function mapaAVista() { return !document.hidden && (aVista(document.querySelector('#o-log .lv-item')) || aVista(document.querySelector('#o-planta:not([hidden])'))); }
  function mostrarSim(d) {
    if (d.estimativa) {
      var valorNovo = investimento(d.estimativa, true);
      if (valorNovo) anunciar('Preço: ' + valorNovo + '.');
    } else if (d.diagnostico) semValorAutomatico();
    mostrar('o-diagnostico', !!d.diagnostico);
  }
  document.addEventListener('bz:preco', function (ev) {
    ultimaSim = ev.detail;
    if (Toques.reterValor(E)) { mostrar('o-diagnostico', false); return; }
    mostrarSim(ev.detail);
  });
  /* o valor foi liberado: com o consultor, o da estimativa que o Zero gravou; sem ele, o da última conta */
  document.addEventListener('bz:valor-liberado', function () {
    if (E && E.estimativa) {
      var v = investimento(E.estimativa, true);
      jaVemNoPacote(E.estimativa);
      if (v) anunciar('Investimento estimado: ' + v + '.');
      extrasNaConversa();
    } else if (ultimaSim && !Toques.comConsultor()) mostrarSim(ultimaSim);
  });
  /* (dono, 24/11, opção A) com o Zero, logo depois do preço, 2 ou 3 extras como cartões na conversa (js/orcamento-extras-zero.js; sem o módulo a
     tela segue igual). Um toque que muda o preço relê o estado: o cartão do investimento e o radar acompanham a estimativa regravada */
  var ganchosExtras = { reler: function () { return recarregar().catch(function () { /* a estimativa já está gravada; a próxima leitura acerta o cartão */ }); }, limpo: function () { return limpoAtivo(); } };
  function extrasNaConversa() { if (window.BZExtrasZero) window.BZExtrasZero.atualizar(E, ganchosExtras); }
  /* a coreografia do turno do valor (spec §2): a fala já entrou; com a planta, o valor espera ela consagrar (js/planta-desenho.js avisa); sem ela, um respiro */
  /* em dois tempos: ESCUTA já (o aviso da planta pode vir durante a releitura do estado) e devolve armar(), que põe o prazo quando o estado novo
     diz se há planta (com ela, até PLANTA_MAX_MS; sem ela, o respiro) */
  /* a planta já consagrou nesta página? (o aviso pode chegar antes de alguém escutar: uma releitura do estado desenha a planta, e ela termina antes
     de a coreografia armar o prazo; revisão do PR 2) */
  var plantaJaPronta = false;
  document.addEventListener('bz:planta-pronta', function () { plantaJaPronta = true; });
  function coreografiaDoValor() {
    var feito = false, t = null, iv = null;
    function fim() {
      if (feito) return;
      feito = true;
      document.removeEventListener('bz:planta-pronta', fim);
      clearTimeout(t);
      clearInterval(iv);
      Toques.liberarValor();
    }
    document.addEventListener('bz:planta-pronta', fim);
    return function armar() {
      if (feito) return;
      if (E && E.planta && plantaJaPronta) { fim(); return; }
      clearTimeout(t); clearInterval(iv);
      if (!(E && E.planta)) { t = setTimeout(fim, ESPERA_VALOR_MS); return; }
      var visto = 0;
      t = setTimeout(fim, PLANTA_TETO_MS);
      iv = setInterval(function () { if (mapaAVista()) visto += PASSO_MS; if (visto >= PLANTA_MAX_MS) fim(); }, PASSO_MS);
    };
  }
  /* "Quero os três modelos" (com o consultor, o pacote é a estimativa do Zero): os passos do pedido abrem na conversa
     (js/orcamento-pedido.js, PR 3); sem o módulo, o contato de antes */
  function abrirPedido() {
    /* só com o preço gravado e sem contato nem pedido (o mesmo que fazia o contato de antes aparecer): um "Quero" que sobrou, um pedir_contato repetido
       ou o toque entre o envio e a releitura não abrem um segundo pedido */
    if (!E || !E.estimativa || E.conversa.tem_contato || E.pedido) return;
    if (window.BZPedido) window.BZPedido.iniciar(); else if (!$('o-contato').hidden) irPara('o-contato');
  }
  /* (lapidação 25/11, auditoria da tela) o toque em "Quero" é um pedido explícito: a página vai até o passo aberto (que nasce lá em cima, na
     conversa) e o foco entra nele; antes ela ficava parada no cartão e só o "Zero respondeu" avisava */
  document.addEventListener('bz:quero-com-zero', function () {
    abrirPedido();
    if (!(window.BZPedido && window.BZPedido.emCurso && window.BZPedido.emCurso())) return;   /* (revisão de segurança do #252: nada abriu, nada rola) */
    var li = document.querySelector('#o-log [data-pedido]:not([data-feito])');
    if (!li) return;
    var alvo = li.querySelector('input, button');
    var bloco = li.previousElementSibling && li.previousElementSibling.classList.contains('msg--agente') ? li.previousElementSibling : li;
    if (typeof bloco.scrollIntoView === 'function') bloco.scrollIntoView({ block: 'start', behavior: document.documentElement.classList.contains('menos-movimento') ? 'auto' : 'smooth' });
    if (alvo && typeof alvo.focus === 'function') alvo.focus({ preventScroll: true });
  });
  /* (lapidação 25/11, auditoria da tela) com um passo do pedido aberto, a pergunta da vez é a dele: a caixa livre recolhe num "Escrever
     para o Zero" (um toque a devolve), o "Quero os três modelos" e o "Mudar as respostas" saem (o pedido já começou) e a pergunta do mapa deixa
     de pedir resposta. Nada é apagado da conversa */
  var escreverAberto = false;
  function passoNaTela() { return !!(window.BZPedido && window.BZPedido.temPassoAberto && window.BZPedido.temPassoAberto()); }
  function arrumarParaOPasso() {
    var recolhe = passoNaTela() && !escreverAberto && !$('o-form').hidden;
    $('o-form').classList.toggle('is-recolhido', recolhe);
    $('o-escrever').hidden = !recolhe;
    if (window.BZPedido && window.BZPedido.emCurso && window.BZPedido.emCurso()) { $('o-quero-modelos').hidden = true; $('o-p-refazer').hidden = true; $('o-est-acoes').hidden = true; }
  }
  document.addEventListener('bz:passo-aberto', function () {
    /* (revisão técnica do #252) cada passo novo recolhe a caixa de novo, menos com a pessoa escrevendo nela agora */
    escreverAberto = document.activeElement === $('o-texto');
    [].forEach.call(document.querySelectorAll('#o-log .mpc-acoes'), function (a) { a.hidden = true; });
    arrumarParaOPasso();
  });
  $('o-escrever').addEventListener('click', function () { escreverAberto = true; arrumarParaOPasso(); $('o-texto').focus(); });
  window.BZOrcConversa = { enviar: function (texto) { return enviar(texto); }, anunciar: function (texto) { anunciar(texto); } };
  /* o pacote pede conversa (fora do automático ou acima do limite): nada do preço anterior (valor, prazo, itens) fica
     na tela, e a voz avisa uma vez */
  function semValorAutomatico() {
    var jaAvisou = !$('o-est-vazio').hidden && $('o-est-vazio').textContent === SEM_VALOR;
    assinaturas.investimento = null;   /* (se o mesmo preço de antes voltar, o cartão é desenhado de novo) */
    mostrar('o-est-cheio', false);
    $('o-est-vazio').textContent = SEM_VALOR;
    mostrar('o-est-vazio', true);
    if (!jaAvisou) anunciar(SEM_VALOR + ' Deixe um recado.');
  }

  /* o pacote foi gravado: a tela segue o servidor e os passos do pedido abrem na conversa */
  document.addEventListener('bz:pacote-confirmado', function seguir() {
    recarregar().then(abrirPedido)
      .catch(function (e) { falhou(e, function () { seguir(); }); });
  });
  /* os detalhes viraram pedido (PR 2a): a tela segue o servidor e leva a pessoa até o pedido recebido do pedido recebido */
  document.addEventListener('bz:detalhes-enviados', function seguir() {
    recarregar().then(function () { if (!$('o-confirmar').hidden) irPara('o-confirmar'); })
      .catch(function (e) { falhou(e, function () { seguir(); }); });
  });

  var dinheiro = function (n) { return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 2 }); };
  function el(tag, classe, texto) { var e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
  function mostrar(id, sim) { $(id).hidden = !sim; }
  function mudou(bloco, dados) { var s = JSON.stringify(dados); if (assinaturas[bloco] === s) return false; assinaturas[bloco] = s; return true; }

  /* ---------- aviso (falha, limite, recuperação): vai para a vista e recebe o foco ----------
     quieto: o aviso nasceu na carga (retomada), sem a pessoa ter feito nada: aparece no lugar, sem rolar nem
     tirar o foco (role=alert já o anuncia) */
  function avisar(msg, acao, rotulo, quieto) {
    ultimaAcao = acao || null;
    $('o-aviso-texto').textContent = msg;
    $('o-tentar').textContent = rotulo || 'Tentar de novo';
    $('o-tentar').hidden = !acao;
    mostrar('o-seguir-tocando', false);
    mostrar('o-aviso', true);
    if (quieto) return;
    $('o-aviso').scrollIntoView({ block: 'center' });
    $('o-aviso').focus({ preventScroll: true });
  }
  function limparAviso() { mostrar('o-aviso', false); ultimaAcao = null; }
  /* "Seguir tocando nas opções" (spec §4): a IA está fora; a conversa segue só por toques, do ponto em que está, e o texto escrito fica na caixa */
  $('o-seguir-tocando').addEventListener('click', function () {
    limparAviso();
    Toques.semConsultor();
    verConversa();
  });

  /* ---------- a voz (A2): o leitor de tela ouve só o que importa ("Analisando…", a resposta, o investimento,
     a direção pronta), não a própria fala nem o histórico inteiro na retomada. Limpa e escreve no tique seguinte:
     a mesma frase duas vezes também é lida ---------- */
  var vozAdiada = null;
  function anunciar(texto) {
    var v = $('o-voz');
    clearTimeout(vozAdiada);
    v.textContent = '';
    if (texto) vozAdiada = setTimeout(function () { v.textContent = texto; }, 80);
  }
  /* uma etapa nova: rola até ela e o foco vai para o título (A3), sem anel no clique */
  function irPara(id) {
    var bloco = $(id);
    bloco.scrollIntoView({ block: 'start' });
    var h = bloco.querySelector('h2');
    if (!h) return;
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
  }
  function mensagemDe(e) {
    if (e && e.status === 0) return e.dados && e.dados.tempo ? e.message + ' Tente de novo em instantes.' : e.message;
    /* instabilidade passageira (IA, Auth do Supabase): a frase do servidor, que já é humana; a sessão continua */
    if (e && e.status === 503 && e.dados && e.dados.recuperavel) return e.dados.erro || RECUPERACAO;
    /* erro do servidor: nunca o "Erro interno." cru; o código do ERRO (o request id, não o do pedido) deixa a
       equipe achar o caso no log (F7) */
    if (e && e.status === 500) {
      var cod = e.dados && typeof e.dados.pedido === 'string' ? e.dados.pedido.slice(0, 8) : '';
      return 'Não consegui concluir agora.' + (cod ? ' Código do erro: ' + cod + '.' : '') + ' Tente de novo em instantes ou deixe um recado.';
    }
    return (e && e.message) || RECUPERACAO;
  }
  /* rede ou servidor: vale oferecer "Tentar de novo" (recusa de regra, não) */
  var repetivel = function (e) { return !!e && (e.status === 0 || e.status >= 500); };
  /* a sessão existia e o servidor a recusou DE VERDADE (401; F5): "Recomeçar" em vez de um laço de "Tentar de
     novo". O 503 recuperável (Auth instável) não entra aqui: a sessão fica e o aviso oferece tentar de novo */
  var sessaoTerminou = function (e) { return API.perdeuSessao() || (!!E && !!e && e.status === 401 && !API.temSessao()); };
  function avisarSessao(quieto) {
    vigia.parar();
    if (telaPagamento) telaPagamento.parar();
    /* (dono, 19/11) sem código para o cliente citar: o recado desta página leva sozinho a referência do pedido (js/orcamento-api.js, recado) */
    avisar('Sua sessão terminou. Recomece o orçamento por aqui ou deixe um recado: ele chega junto com o seu pedido.', recomecar, 'Recomeçar', quieto);
  }
  /* Recomeçar: esquece a sessão (nenhuma outra aba a grava de volta) e limpa os dados digitados antes de
     recarregar, para o navegador não os restaurar num aparelho compartilhado */
  var CAMPOS_PESSOAIS = ['o-texto', 'o-livre-texto', 'o-nome', 'o-tel', 'o-d-negocio', 'o-d-vende', 'o-d-publico', 'o-d-diferencial', 'o-d-instagram',
    'o-d-facebook', 'o-d-tiktok', 'o-d-youtube', 'o-d-linkedin', 'o-d-admira', 'o-pag-nome', 'o-pag-sobrenome', 'o-pag-email', 'o-pag-doc', 'o-titular', 'o-pix-codigo'];
  function recomecar() {
    API.esquecer();
    if (window.BZOrcLogo) window.BZOrcLogo.esquecer();   /* (o logo da conversa anterior não pode aparecer nas prévias da nova) */
    CAMPOS_PESSOAIS.forEach(function (id) { if ($(id)) $(id).value = ''; });
    ['o-aceite', 'o-d-redes-ok', 'o-confirmo', 'o-inicio'].forEach(function (id) { if ($(id)) $(id).checked = false; });
    location.reload();
  }
  $('o-pedido-recomecar').addEventListener('click', recomecar);   /* (pedido vencido ou encerrado: um orçamento novo) */
  /* outra aba esqueceu a sessão (js/orcamento-api.js): avisa já, quieto, em vez de esperar a próxima ação */
  document.addEventListener('bz-orcamento:perdida', function () { avisarSessao(true); });
  /* A SAÍDA É O RECADO (decisão do dono, 28/10: o site não tem WhatsApp nem acesso direto). Os links [data-recado-abrir] do HTML abrem o
     recado POR AQUI (e não pelo js/recado.js solto), para ele levar a conversa e o anti-robô desta página. */
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[data-recado-abrir]') : null;
    if (!a) return;
    ev.preventDefault(); ev.stopPropagation();
    API.abrirRecado({ quem: a }).catch(function (e) { avisar((e && e.message) || 'Não consegui abrir o recado agora. Recarregue a página.', null, null); });
  }, true);
  function falhou(e, acao) {
    if (sessaoTerminou(e)) return avisarSessao();
    avisar(mensagemDe(e), acao);
  }
  $('o-tentar').addEventListener('click', function () { var a = ultimaAcao; limparAviso(); if (a) a(); });
  /* o formulário de detalhes trata a sessão recusada como o contato antigo tratava (PR 2a) */
  window.BZDetalhes.iniciar({ sessaoTerminou: sessaoTerminou, avisarSessao: avisarSessao });
  if (window.BZPedido) window.BZPedido.configurar({ sessaoTerminou: sessaoTerminou, avisarSessao: avisarSessao, estado: function () { return E; },
    reler: function () { recarregar().catch(function (e) { falhou(e, function () { recarregar(); }); }); } });

  /* ---------- o código do pedido (F1, F6) ---------- */
  /* (dono, 19/11: "o cliente não tem que se preocupar com nenhum código; isso é do nosso sistema") o código continua guardado na
     página, num elemento SEMPRE escondido, para o sistema e os testes; o cliente nunca o vê. Ele volta ao pedido pela própria página
     (o navegador lembra) e o recado daqui leva a conversa junto */
  var codigoMostrado = null;
  function identificar() {
    /* o código do pedido (BZ-XXXXX) depois dos detalhes; antes, o id curto da conversa */
    var c = E && E.pedido && E.pedido.codigo ? E.pedido.codigo : API.codigo();
    if (!c || c === codigoMostrado) return;
    codigoMostrado = c;
    $('o-codigo-v').textContent = c;
  }

  /* ---------- a conversa ---------- */
  /* um item com data-fica (o cartão da planta, js/orcamento-planta.js) fica sempre por último: as falas entram antes dele */
  var FOLGA_FALA = 8;
  function ficaNoFim() { var u = $('o-log').lastElementChild; return u && u.hasAttribute('data-fica') ? u : null; }
  /* (lapidação 25/11, auditoria da tela) no celular "R$" ficava numa linha e o número na outra ("entrada de R$ / 3.160"), e "Beyon / Zero":
     espaço fixo só nesses pares; o resto da fala quebra como sempre */
  var NBSP = ' ';
  function semQuebraRuim(texto) {
    return String(texto == null ? '' : texto)
      .replace(/R\$ (?=\d)/g, 'R$' + NBSP)
      .replace(/(\d+) (dias? úte(?:is|l))/g, function (_, n, d) { return n + NBSP + d.replace(' ', NBSP); })
      .replace(/Beyon Zero/g, 'Beyon' + NBSP + 'Zero');
  }
  function msg(papel, texto, semRolar) {
    var li = el('li', 'msg msg--' + papel);
    li.appendChild(el('p', '', papel === 'agente' ? semQuebraRuim(texto) : texto));
    $('o-log').insertBefore(li, ficaNoFim());
    if (!semRolar) rolarConversa(li);
    return li;
  }
  /* quem rola é a caixa da conversa, não a lista. Sem o cartão, até o fim, como sempre. Com ele (a caixa não comporta a fala e o cartão
     inteiros: 472 px contra 526 em 390x844, medido em 12/11) a fala nova fica no topo da caixa e o cartão logo abaixo dela */
  function rolarConversa(li, quieto) {
    var caixa = $('o-log-caixa');
    if (window.BZOrcPalco && window.BZOrcPalco.ajustarFolga) window.BZOrcPalco.ajustarFolga();   /* (a folga embaixo da lista antes da conta: a fala alcança o topo, js/orcamento-palco.js) */
    /* no celular a conversa não é uma caixa com rolagem própria (css/orcamento-palco.css, dono 25/11): quem se move é a PÁGINA (js/orcamento-rolagem.js) */
    if (window.BZOrcRolagem && window.BZOrcRolagem.levar(li, li, quieto)) return;
    if (!li || !ficaNoFim()) {
      /* sem o cartão: até o fim, mas a fala do Zero maior que a caixa começa no topo dela, nunca cortada em cima (achado da revisão de 19/11) */
      if (li && li.classList.contains('msg--agente')) caixa.scrollTop = Math.max(0, Math.min(caixa.scrollHeight - caixa.clientHeight, caixa.scrollTop + li.getBoundingClientRect().top - caixa.getBoundingClientRect().top - FOLGA_FALA));
      else caixa.scrollTop = caixa.scrollHeight;
      return;
    }
    caixa.scrollTop = Math.max(0, caixa.scrollTop + li.getBoundingClientRect().top - caixa.getBoundingClientRect().top - FOLGA_FALA);
  }
  /* (aria-disabled, não disabled: o botão desligado com o foco nele jogava o foco no body, A3; o "enviando" já protege) */
  function ocupado(sim) {
    enviando = sim; mostrar('o-pensando', sim); $('o-form').setAttribute('aria-busy', String(sim));
    document.dispatchEvent(new CustomEvent('bz:pensando', { detail: { ativo: sim } }));   /* (o radar do escopo varre só enquanto o Zero pensa de verdade) */
    if (sim) $('o-enviar').setAttribute('aria-disabled', 'true'); else $('o-enviar').removeAttribute('aria-disabled');
  }
  /* o chip de atalho some depois da 1ª mensagem: se o foco estava nele, passa antes para outro lugar (A3).
     Com mouse/teclado, a caixa de texto; no toque, a conversa (focar a caixa subiria o teclado por cima do
     "Analisando…") */
  var ponteiroFino = function () { return !!(window.matchMedia && matchMedia('(pointer: fine)').matches); };
  function esconderAtalhos() {
    if ($('o-atalhos').contains(document.activeElement)) {
      if (ponteiroFino() && !$('o-form').hidden) $('o-texto').focus({ preventScroll: true });
      else $('o-log-caixa').focus({ preventScroll: true });
    }
    $('o-atalhos').hidden = true;
  }
  var ultimaDoAgente = function () { var a = E ? E.mensagens.filter(function (m) { return m.papel === 'agente'; }) : []; return a.length ? a[a.length - 1].conteudo : ''; };

  var visitantesNoServidor = function () { return E ? E.mensagens.filter(function (m) { return m.papel !== 'agente'; }).length : 0; };

  /* o último envio que falhou sem a tela saber se o turno entrou: { texto, antes } (antes = quantas falas do visitante o estado tinha). O MESMO texto, mandado de novo (pela caixa, por
     "Tentar de novo" ou por "Está certo"), relê antes e só dá o turno por entrado se o servidor tem, depois desse ponto, uma fala do visitante com o mesmo texto: a contagem sozinha não
     basta (outra aba ou aparelho também escreve). Outro texto desarma a dúvida. Releitura que falha de novo: não reenvia (avisa e guarda o texto) */
  var incerta = null;
  var AVISO_INCERTO = 'Não consegui confirmar se a sua mensagem foi. Confira a conversa antes de mandar de novo.';
  /* O servidor grava a fala REDIGIDA, não o texto enviado (api/_vendas/seguranca.mjs: limparMensagem + redigir): tira bytes de controle e invisíveis, troca dígitos de outros alfabetos pelos
     comuns e troca e-mail, telefone, documento, número longo e dados de cartão por marcadores. A conferência tolera exatamente isso: igualdade simples, ou, se a fala guardada tem marcador,
     o texto enviado tem de bater com o resto E ter, no lugar de cada marcador, algo do tipo que o marcador esconde (uma fala só de "[telefone]" não casa qualquer texto).
     Sem regex com quantificador aninhado: busca por pedaços literais, com teto de passos (a mensagem tem até 2.000 caracteres). */
  var MARCADOR = /\[(?:e-mail|telefone|documento|número|cartão)\]/g;
  var DIGITOS_DE_FORA = [0x660, 0x6f0, 0x966, 0x9e6, 0xff10];
  function normalizarFala(t) {
    return String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ue000-\uf8ff]/g, '')
      .replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\uff10-\uff19\uff20]/g, function (c) {
        var n = c.charCodeAt(0), i;
        if (n === 0xff20) return '@';
        for (i = 0; i < DIGITOS_DE_FORA.length; i++) if (n >= DIGITOS_DE_FORA[i] && n <= DIGITOS_DE_FORA[i] + 9) return String(n - DIGITOS_DE_FORA[i]);
        return c;
      }).trim();
  }
  function comDigitos(minimo) { return function (trecho) { return trecho.replace(/\D/g, '').length >= minimo; }; }
  var ESCONDE = { '[e-mail]': function (trecho) { return /@|arroba|\bat\b/i.test(trecho); }, '[telefone]': comDigitos(9), '[documento]': comDigitos(11), '[número]': comDigitos(10), '[cartão]': comDigitos(2) };
  function falaConfere(guardada, enviada) {
    var g = normalizarFala(guardada), e = normalizarFala(enviada), marcas = g.match(MARCADOR), pedacos, i, passos = 0, visto = {};
    if (g === e) return true;
    if (!marcas || marcas.length > 20) return false;
    pedacos = g.split(MARCADOR);
    for (i = 0; i < marcas.length; i++) if (marcas[i] === '[cartão]' && /\s$/.test(pedacos[i])) pedacos[i] = pedacos[i].slice(0, -1);   /* (o servidor põe um espaço antes do marcador do cartão) */
    if (e.indexOf(pedacos[0]) !== 0) return false;
    function casa(j, pos) {   /* o marcador j cobre e[pos..fim), com pelo menos 1 caractere, e o pedaço j+1 vem logo depois */
      var p = pedacos[j + 1], fim;
      if (visto[j + ':' + pos]) return false;
      visto[j + ':' + pos] = true;
      if (j === marcas.length - 1) {
        fim = e.length - p.length;
        return fim > pos && e.slice(fim) === p && ESCONDE[marcas[j]](e.slice(pos, fim));
      }
      for (fim = e.indexOf(p, pos + 1); fim >= 0; fim = e.indexOf(p, fim + 1)) {
        if (++passos > 20000) return false;
        if (ESCONDE[marcas[j]](e.slice(pos, fim)) && casa(j + 1, fim + p.length)) return true;
      }
      return false;
    }
    return casa(0, pedacos[0].length);
  }
  function entrouComTexto(velha) {
    return !!E && E.mensagens.filter(function (m) { return m.papel !== 'agente'; }).slice(velha.antes).some(function (m) { return falaConfere(m.conteudo, velha.texto); });
  }
  /* (mapa vivo, Fase 3, PR 3b) o esboço que a tela firmou no Enter vai como dica (js/orcamento-reacao.js; ouvido antes deste envio) */
  function rascunhoDoEnvio(texto) {
    try { var R = window.BZOrcReacao; return R && typeof R.rascunhoDoEnvio === 'function' ? R.rascunhoDoEnvio(texto) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); }
  }
  function rascunhoFirme(texto) {
    try { var R = window.BZOrcReacao; return R && typeof R.rascunhoFirme === 'function' ? R.rascunhoFirme(texto) : null; } catch (e) { return null; }
  }
  /* (P1a da identidade) as cores do logo, tiradas no aparelho, seguem junto da mensagem em respostas.cores (nada mais do logo sai daqui) */
  function comCoresDoLogo(respostas) {
    var logo = window.BZOrcLogo ? window.BZOrcLogo.pendentes() : null;
    if (!logo) return respostas;
    var r = {}, k;
    for (k in (respostas || {})) if (Object.prototype.hasOwnProperty.call(respostas, k)) r[k] = respostas[k];
    r.cores = logo.cores;
    return r;
  }
  async function enviar(texto) {
    if (enviando) return false;   /* (Enter repetido não manda dois turnos) */
    limparAviso();
    if (incerta && incerta.texto !== texto) incerta = null;
    if (incerta) {
      var velha = incerta, leu = true;
      ocupado(true);
      try { await recarregar(); } catch (x) { leu = false; /* a rede ainda não voltou */ }
      ocupado(false);
      if (!leu) {   /* não dá para saber se entrou: não manda de novo, e o texto não se perde */
        if (!$('o-texto').value) $('o-texto').value = texto;
        document.dispatchEvent(new CustomEvent('bz:envio-nao-entrou'));
        avisar(AVISO_INCERTO, function () { reenviar(texto); });
        return false;
      }
      incerta = null;
      if (entrouComTexto(velha)) { Toques.entregues(); if (window.BZOrcLogo) window.BZOrcLogo.entregues(); if ($('o-texto').value === texto) $('o-texto').value = ''; return true; }   /* (o render já redesenhou a conversa com o turno) */
    }
    var antes = visitantesNoServidor(), totalAntes = E ? E.mensagens.length : 0;
    var minha = msg('visitante', texto);
    esconderAtalhos();
    ocupado(true);
    anunciar('Analisando…');
    var r;
    /* (Mapa vivo, Enter rápido, 29/11) sem esboço firme, a reação desta frase ainda pode chegar: espera até 1,5 s (js/orcamento-reacao.js) */
    var rasc = rascunhoFirme(texto);
    if (!rasc) rasc = await rascunhoDoEnvio(texto);
    try { r = await API.mensagem(texto, comCoresDoLogo(Toques.pendentes()), rasc); }
    catch (e) { return await falhaNoEnvio(e, texto, minha, antes); }
    ocupado(false);
    Toques.entregues();   /* (os toques foram junto: as perguntas fixas que faltavam saem de cena) */
    if (window.BZOrcLogo) window.BZOrcLogo.entregues();   /* (as cores do logo foram junto) */
    /* a conversa no servidor agora tem +2 mensagens; se uma leitura de fundo já a redesenhou, não repete a resposta */
    var esperado = JSON.stringify(totalAntes + 2);
    if (assinaturas.conversa !== esperado) { assinaturas.conversa = esperado; msg('agente', r.resposta || 'Entendi.'); }
    if (window.BZPedido) window.BZPedido.trazerAoFim();   /* (ela escreveu no meio do pedido: o passo aberto segue no fim, logo abaixo da resposta) */
    var reter = !!r.estimativa && Toques.reterValor(E);
    var valorNovo = r.estimativa && !reter ? investimento(r.estimativa, true) : '';
    anunciar((r.resposta || 'Entendi.') + (valorNovo ? ' Investimento estimado: ' + valorNovo + '.' : ''));
    if (r.sugestoes_ia && r.sugestoes_ia.length) sugestao(r.sugestoes_ia[0]);
    if (r.diagnostico) { mostrar('o-diagnostico', true); arrumarChatLimpo(); }
    else if (chatLimpo && r.estimativa) { mostrar('o-diagnostico', false); arrumarChatLimpo(); }   /* (veio preço: o "sem valor automático" deixa de valer) */
    /* (a coreografia escuta a planta ANTES da releitura: é o render dela que desenha a planta, e o aviso de pronta não pode passar antes do ouvido) */
    var armar = reter ? coreografiaDoValor() : null;
    try { await recarregar(); } catch (e) { /* o turno já está gravado; a espera ou a próxima ação atualizam */ }
    if (armar) armar();
    if (r.pedir_contato) abrirPedido();   /* (o Zero ofereceu os modelos e ela quer: os passos do pedido abrem na conversa) */
    return true;
  }
  /* enviar() devolve se o turno ENTROU (true) ou não (false: a conversa estava ocupada, ou o envio falhou sem gravar): quem manda por fora, como "Está certo" da planta
     (js/orcamento-planta.js), só dá a ação por feita quando entrou. falhaNoEnvio devolve o mesmo.
     A rede caiu ou o tempo estourou com a IA respondendo (F2): o turno pode ter sido gravado mesmo assim. A tela
     segue o servidor: relê o estado (render redesenha a conversa se ela mudou) e só devolve o texto à caixa se o
     turno NÃO entrou */
  async function falhaNoEnvio(e, texto, minha, antes) {
    /* a tela segue ocupada DURANTE a releitura (que tem limite de 15 s, js/orcamento-api.js): um segundo envio
       nesse meio tempo poderia duplicar o turno se o primeiro tinha entrado */
    try { await recarregar(); } catch (x) { /* sem conexão: decide pelo que já se sabe */ }
    ocupado(false);
    var gravada = visitantesNoServidor() > antes;
    var respondendo = e.status === 409 && /respondendo/i.test(e.message || '');   /* (a mensagem anterior ainda está com a IA) */
    incerta = !gravada && (repetivel(e) || respondendo) ? { texto: texto, antes: antes } : null;
    /* o servidor recusou de vez as cores do logo (interruptor desligado ou etapa fechada): elas não podem prender as mensagens seguintes */
    if (!gravada && window.BZOrcLogo && ((e.status === 400 && /fora da lista/i.test(e.message || '')) || (e.status === 409 && !respondendo))) window.BZOrcLogo.entregues();
    if (!gravada) {
      if (minha.isConnected) minha.remove();
      if (!$('o-texto').value) $('o-texto').value = texto;
      document.dispatchEvent(new CustomEvent('bz:envio-nao-entrou'));   /* (o mapa vivo desfaz o esboço firmado no Enter: js/orcamento-reacao.js) */
    }
    if (sessaoTerminou(e)) { anunciar(''); avisarSessao(); return gravada; }
    if (gravada) {
      /* a resposta já está na conversa: nada a refazer. Os toques foram junto, e um valor que veio nesse turno segue a coreografia */
      Toques.entregues();
      if (window.BZOrcLogo) window.BZOrcLogo.entregues();
      if (E && E.estimativa && Toques.reterValor(E)) coreografiaDoValor()();
      anunciar(ultimaDoAgente());
      return gravada;
    }
    /* o sinal caiu enquanto o consultor respondia: a tela já mostra o projeto em produção; um erro ali só assustaria
       (revisões do PR 34) */
    if (E && CONVERSA_ABERTA.indexOf(E.conversa.etapa) < 0) { anunciar(''); return gravada; }
    anunciar('');
    avisar(mensagemDe(e), repetivel(e) || respondendo ? function () { reenviar(texto); } : null);
    /* a IA está fora (recado, limite do dia, freio por IP): a 3ª saída, seguir só por toques (spec §4) */
    if ((Toques.ativo() || (limpoAtivo() && !(E && E.estimativa))) && Toques.comConsultor() && ((e.dados && e.dados.recado) || e.status === 429 || e.status === 503)) mostrar('o-seguir-tocando', true);
    return gravada;
  }
  /* "Tentar de novo": o enviar() acima já confere se o turno anterior chegou nesse meio-tempo (senão entraria duas vezes), com uma releitura só */
  async function reenviar(texto) {
    if (enviando) return false;   /* (a conversa está ocupada: não mexe na caixa, o que a pessoa escreve fica) */
    if ($('o-texto').value === texto) $('o-texto').value = '';
    return enviar(texto);
  }
  /* Safari < 16 não tem requestSubmit (F14): o clique no botão de envio faz o mesmo caminho */
  function submeter(form, botaoEnvio) { if (typeof form.requestSubmit === 'function') form.requestSubmit(); else botaoEnvio.click(); }
  $('o-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var t = $('o-texto').value.trim();
    if (!t || enviando) return;
    $('o-texto').value = '';
    enviar(t.slice(0, 2000));
  });
  $('o-texto').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!enviando) submeter($('o-form'), $('o-enviar')); }
  });
  [].forEach.call(document.querySelectorAll('[data-atalho]'), function (b) {
    b.addEventListener('click', function () { enviar(b.getAttribute('data-atalho')); });
  });
  /* "Pergunte ao consultor" no escopo e no sinal: leva à caixa da conversa, que fica lá em cima */
  [].forEach.call(document.querySelectorAll('[data-perguntar]'), function (a) {
    a.addEventListener('click', function (ev) {
      ev.preventDefault();
      /* (o link só aparece quando há consultor; a conversa está sempre à vista) */
      $('o-form').scrollIntoView({ block: 'center' });
      $('o-texto').focus({ preventScroll: true });
    });
  });

  /* ---------- o investimento (o cartão do motor de preço) ---------- */
  function cartaoDe(est) {
    var d = est.detalhes || est;
    return { formato: d.formato && d.formato.nome ? d.formato.nome : d.formato, valor_total: d.valor_total, sinal: d.sinal, prazo_dias: d.prazo_dias, itens: d.itens || [], fase_seguinte: d.fase_seguinte || null };
  }
  function lista(ul, itens) {
    ul.textContent = '';
    itens.forEach(function (i) { ul.appendChild(el('li', '', i.nome + (i.qtd > 1 ? ' × ' + i.qtd : ''))); });
  }
  /* devolve o valor formatado quando o cartão mudou (a voz anuncia), '' quando não */
  function investimento(est, novo) {
    var c = cartaoDe(est);
    if (c.valor_total == null || !mudou('investimento', c)) return '';
    mostrar('o-est-vazio', false);
    mostrar('o-est-cheio', true);
    $('o-est-formato').textContent = c.formato || '';
    var v = $('o-est-valor');
    if (novo) { v.classList.remove('is-novo'); void v.offsetWidth; v.classList.add('is-novo'); }
    v.textContent = dinheiro(c.valor_total);
    $('o-est-prazo').textContent = dias(c.prazo_dias);
    $('o-est-sinal').textContent = dinheiro(c.sinal);
    $('o-est-resto').textContent = dinheiro(Number(c.valor_total) - Number(c.sinal));
    lista($('o-est-itens'), c.itens);
    var f = c.fase_seguinte;
    mostrar('o-est-fase', !!(f && f.itens && f.itens.length));
    if (f && f.itens) {
      lista($('o-est-fase-itens'), f.itens);
      $('o-est-fase-valor').textContent = 'Estimativa da fase seguinte: ' + dinheiro(f.valor_estimado) + '.';
    }
    return dinheiro(c.valor_total);
  }
  /* "Já vem no pacote" do pedido salvo: com as perguntas abertas quem enche é o js/orcamento-perguntas.js (pelo catálogo); depois de recarregar
     não há catálogo, e a fonte é a estimativa gravada (detalhes.formato.no_pacote, api/_vendas/precos.mjs listaDoPacote: a lista da tabela, em todo
     formato; a estimativa gravada antes dela só tem formato.inclui, e só no Atelier). Sem a lista, não mexe em nada (nada inventado); só texto vira item */
  function jaVemNoPacote(est) {
    var d = est.detalhes || est, f = d && d.formato;
    var fonte = f ? (Array.isArray(f.no_pacote) && f.no_pacote.length ? f.no_pacote : f.inclui) : null;
    var inclui = Array.isArray(fonte) ? fonte.filter(function (t) { return typeof t === 'string' && t.trim() !== ''; }).map(function (t) { return t.trim(); }) : [];
    if (!inclui.length || !mudou('inclui', inclui)) return;
    var ul = $('o-est-inclui');
    ul.textContent = '';
    inclui.forEach(function (t) { ul.appendChild(el('li', '', t)); });
    mostrar('o-est-inclui-caixa', true);
  }
  function sugestao(s) {
    $('o-sugestao-ideia').textContent = s.ideia;
    $('o-sugestao-motivo').textContent = s.motivo || '';
    mostrar('o-sugestao', true);
  }

  /* ---------- o erro ligado ao campo (A7) ----------
     Só o campo com erro ganha aria-invalid e aria-describedby (apontando para a mensagem); ao ser corrigido
     (input/change), ele perde os dois */
  function marcarCampo(id, saidaId) { $(id).setAttribute('aria-invalid', 'true'); $(id).setAttribute('aria-describedby', saidaId); }
  function desmarcarCampo(id) { $(id).removeAttribute('aria-invalid'); $(id).removeAttribute('aria-describedby'); }
  function erroNoCampo(campos, saida, id, texto) {
    saida.textContent = texto;
    campos.forEach(function (c) { if (c === id) marcarCampo(c, saida.id); else desmarcarCampo(c); });
  }
  function soltarAoCorrigir(campos) {
    campos.forEach(function (c) {
      var soltar = function () { if ($(c).getAttribute('aria-invalid') === 'true') desmarcarCampo(c); };
      $(c).addEventListener('input', soltar);
      $(c).addEventListener('change', soltar);
    });
  }

  /* ---------- os detalhes e a confirmação pelo WhatsApp: js/orcamento-detalhes.js (PR 2a) ---------- */
  soltarAoCorrigir(['o-confirmo']);

  /* ---------- ações que mudam a etapa: uma por vez, botões desligados em voo (F10: duplo toque gerava 2 escopos) ---------- */
  var acaoEmVoo = false;
  function travarAcoes(sim) {
    acaoEmVoo = sim;
    [].forEach.call(document.querySelectorAll('[data-acao]'), function (b) { if (sim) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); });
  }
  async function umaAcao(fn) {
    if (acaoEmVoo) return;
    travarAcoes(true);
    try { await fn(); } finally { travarAcoes(false); }
  }

  /* ---------- as três direções ---------- */
  function gerarTodas() {
    return umaAcao(async function () {
      limparAviso();
      try {
        await API.gerar();
        await recarregar();
        irPara('o-direcoes');
      } catch (e) { falhou(e, e.status === 409 || e.status === 429 ? null : gerarTodas); }
    });
  }
  /* pede UMA direção. "em_andamento" = outro pedido tem a posse: não insiste (a espera de 5 s acompanha);
     tenta de novo só depois de um minuto, caso a posse tenha caído */
  async function pedirDirecao(id) {
    if (pedindo[id] && pedindo[id] > Date.now()) return;
    pedindo[id] = Infinity;
    inicioGeracao[id] = inicioGeracao[id] || Date.now();
    try {
      var r = await API.gerarDirecao(id);
      if (r.status === 'em_andamento') { pedindo[id] = Date.now() + REPEDIR_MS; vigia.esperar(); return; }
      pedindo[id] = 0;
      await recarregar().catch(function () {});
    } catch (e) {
      pedindo[id] = Date.now() + REPEDIR_MS;
      if (sessaoTerminou(e)) { avisarSessao(); return; }
      if (e.status === 429 || e.status === 503) avisar(mensagemDe(e));
      vigia.esperar();
    }
  }
  function tempo(id) {
    var s = Math.max(0, Math.round((Date.now() - (inicioGeracao[id] || Date.now())) / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  /* FILA MANUAL (decisão do dono, 2026-10-08): as direções são feitas pela Beyon Zero em até 24 horas úteis e o aviso
     vai pelo WhatsApp; a página não pede a geração nem fica consultando: confere de novo quando a pessoa volta */
  var manual = function () { return !!E && E.modo_direcoes === 'manual'; };
  /* (dono, 15/11) a regra dos ajustes, clara antes de escolher: um modelo só, e trazer algo de outro conta como um ajuste.
     (dono, 24/11: "toda essa parte que envolve as prévias devem ser reformuladas em questão de texto, espaçamento e copy") A seção diz
     cada coisa UMA vez e curta, uma frase por linha (o "\n" vira quebra pelo sentido: white-space: pre-line em css/orcamento-modelos.css);
     a prévia é a estrela. Teto de palavras e a regra presas em docs/testes/orcamento-nasce.test.mjs */
  var REGRA_DOS_MODELOS = 'Escolha um e ajuste dentro dele.\nTrazer cores ou uma seção de outro modelo conta como um ajuste.';
  var TEXTO_GERANDO = 'Ficam prontos em alguns minutos.\nPode sair: o pedido fica salvo.';
  var TEXTOS_MANUAL = {
    direcoes: 'Prontos em até 24 horas úteis.\nO pedido fica salvo neste aparelho.',
    prontas: REGRA_DOS_MODELOS
  };
  /* (PR 2a) descartado pelo dono: o pedido acabou e o servidor recusa escolher, ajustar e seguir (api/_vendas/fluxo.mjs) */
  var descartado = function () { return !!(E && E.pedido && E.pedido.status === 'descartado'); };
  var podeEscolher = function () { return E && !descartado() && (E.conversa.etapa === 'direcoes' || E.conversa.etapa === 'escolhida'); };   /* (o servidor trava a troca depois do 1º ajuste) */
  var podeGerar = function () { return E && ['contato', 'estimativa', 'direcoes', 'escolhida'].indexOf(E.conversa.etapa) >= 0; };   /* (= app.vendas_iniciar_geracao) */
  var escolhidaId = function () { return E && E.escolha ? E.escolha.direcao_id : null; };
  /* (dono, 15/11) o modelo que o Zero recomenda: o servidor calcula (pelo objetivo do briefing) e manda pronto, com o motivo */
  var recomendadaId = function () { return E && E.recomendacao && typeof E.recomendacao.direcao_id === 'string' ? E.recomendacao.direcao_id : null; };

  function botao(classe, texto, aoClicar) { var b = el('button', classe, texto); b.type = 'button'; b.addEventListener('click', aoClicar); return b; }
  /* botão de uma ação que muda a etapa (escolher, gerar): nasce desligado se outra está em voo */
  function botaoAcao(classe, texto, aoClicar) { var b = botao(classe, texto, aoClicar); b.setAttribute('data-acao', ''); if (acaoEmVoo) b.setAttribute('aria-disabled', 'true'); return b; }
  function cartaoDirecao(d) {
    var li = el('li', 'dir');
    li.setAttribute('data-id', d.id);
    var escolhida = escolhidaId() === d.id;
    if (escolhida) li.classList.add('is-escolhida');
    var mini = el('div', 'dir__mini');
    var corpo = el('div', 'dir__corpo');
    corpo.appendChild(el('p', 'dir__estrategia', String(d.numero).padStart(2, '0') + ' · ' + (NOMES[d.estrategia] || d.estrategia)));
    if (d.status === 'pronta' && d.conteudo) {
      var tela = el('div', 'pv-tela');
      tela.appendChild(PV.desenhar(d.conteudo));
      mini.appendChild(tela);
      mini.setAttribute('aria-hidden', 'true');
      mini.addEventListener('click', function () { visor.abrir(d.id); });
      if (recomendadaId() === d.id) { li.classList.add('is-recomendada'); corpo.insertBefore(el('p', 'dir__recomendado', 'Recomendado pelo Zero'), corpo.firstChild); }   /* (em cima do número, na ordem do DOM: a mesma que se vê) */
      corpo.appendChild(el('h3', 'dir__nome', d.conteudo.nome_conceito));
      corpo.appendChild(el('p', 'dir__resumo sr-only', d.conteudo.resumo));   /* (a miniatura é aria-hidden: quem não vê ouve a descrição; na tela, a prévia fala por ela) */
      var acoes = el('div', 'dir__acoes');
      var abrir = botao('btn btn--sm', 'Abrir prévia', function () { visor.abrir(d.id); });
      abrir.setAttribute('data-abrir', d.id);
      /* (a ação principal vem PRIMEIRO no DOM: é a ordem do Tab e do leitor de tela, e a que se vê, css/orcamento-modelos.css) */
      if (escolhida) acoes.appendChild(el('span', 'dir__selo', 'Escolhida'));
      else if (podeEscolher()) acoes.appendChild(botaoAcao('btn btn--sm btn--primary', 'Escolher este', function () { escolher(d.id); }));
      acoes.appendChild(abrir);
      corpo.appendChild(acoes);
    } else if (manual()) {
      var f = el('div', 'dir__progresso');
      f.appendChild(el('p', '', 'Na fila'));   /* (o prazo e o "fica salvo" estão uma vez só, no texto da seção) */
      mini.appendChild(f);
      var conf = botao('btn btn--sm', 'Conferir agora', function () { conferir(conf); });   /* (sem consulta automática: a pessoa confere quando quiser) */
      conf.setAttribute('data-conferir', '');
      corpo.appendChild(conf);
    } else {
      var g = el('div', 'dir__progresso');
      g.appendChild(el('p', '', 'Desenhando o modelo ' + d.numero + ' (' + (NOMES[d.estrategia] || '').toLowerCase() + ')…'));
      g.appendChild(el('span', 'orc-pensando__fio'));
      var t = el('p', 'dir__tempo', tempo(d.id));
      t.setAttribute('data-tempo', d.id);
      g.appendChild(t);
      mini.appendChild(g);   /* (o "pode sair" está uma vez só, no texto da seção: TEXTO_GERANDO) */
    }
    li.appendChild(mini);
    li.appendChild(corpo);
    return li;
  }
  /* (17/11, dono: "nunca, em nenhuma hipótese um cliente deverá se deparar com isso") o servidor já não deixa uma direção falhar (reserva em 3 degraus), mas o que caiu antes ou pelo
     banco (varredura, posse perdida) nunca aparece como falha: sai da lista; se não sobrou nenhum, esta tela de espera e uma nova geração sozinha, uma vez */
  function cartaoPreparando(semMaisTentativas) {
    var li = el('li', 'dir');
    var mini = el('div', 'dir__mini');
    var g = el('div', 'dir__progresso');
    g.appendChild(el('p', '', semMaisTentativas ? 'Os seus modelos estão levando mais tempo' : 'Preparando os seus modelos…'));
    if (!semMaisTentativas) g.appendChild(el('span', 'orc-pensando__fio'));
    mini.appendChild(g);
    var corpo = el('div', 'dir__corpo');
    if (semMaisTentativas) {
      /* a regeração sozinha já foi feita e o servidor não gera mais: não prometer preparo que não existe; a saída é o recado (a equipe responde) */
      var p = el('p', 'dir__resumo', 'Não vamos deixar você sem os modelos. ');
      var a = el('a', '', 'Deixe um recado');
      a.setAttribute('href', '#'); a.setAttribute('data-recado-abrir', '');
      p.appendChild(a);
      p.appendChild(document.createTextNode(' e a gente envia por aqui.'));
      corpo.appendChild(p);
    } else corpo.appendChild(el('p', 'dir__resumo', 'Pode sair: ao voltar a esta página, eles continuam sendo preparados.'));
    li.appendChild(mini);
    li.appendChild(corpo);
    return li;
  }
  var regerouSozinho = false, regeracaoTerminou = false;
  function encaixarMinis() { [].forEach.call(document.querySelectorAll('.dir__mini'), function (m) { var t = m.querySelector('.pv-tela'); if (t) PV.encaixar(m, t, 390); }); }
  var adiado = null;
  window.addEventListener('resize', function () { clearTimeout(adiado); adiado = setTimeout(encaixarMinis, 150); });
  /* o relógio dos cartões em geração: só roda enquanto há geração */
  function relogioDosCartoes(ligar) {
    if (vigia.desistiu()) ligar = false;   /* (a espera desistiu: o relógio para junto, não conta um tempo que ninguém acompanha) */
    if (ligar && !relogio) relogio = setInterval(function () { [].forEach.call(document.querySelectorAll('[data-tempo]'), function (t) { t.textContent = tempo(t.getAttribute('data-tempo')); }); }, 1000);
    if (!ligar && relogio) { clearInterval(relogio); relogio = null; }
  }

  /* fila manual: "Conferir agora" mostra que está conferindo e não engole o erro (F13) */
  async function conferir(b) {
    if (b.getAttribute('aria-disabled') === 'true') return;
    b.textContent = 'Conferindo…';
    b.setAttribute('aria-disabled', 'true');
    try { await recarregar(); }
    catch (e) { falhou(e, function () { var nb = document.querySelector('[data-conferir]'); if (nb) conferir(nb); }); }
    finally { if (b.isConnected) { b.textContent = 'Conferir agora'; b.removeAttribute('aria-disabled'); } }
  }

  function escolher(id) {
    return umaAcao(async function () {
      limparAviso();
      try { await API.escolher(id); visor.fechar(); await recarregar(); irPara('o-ajustes'); }
      catch (e) { visor.fechar(); falhou(e, e.status === 409 ? null : function () { escolher(id); }); }   /* (o aviso não fica atrás do fundo inerte do visor) */
    });
  }

  var visor = window.BZVisor.criar({
    lista: function () {
      var l = E ? E.direcoes.filter(function (d) { return d.status === 'pronta' && d.conteudo; }) : [];
      if (E && E.versao_final) l = l.concat([{ id: 'final', numero: 0, estrategia: 'final', conteudo: E.versao_final }]);
      return l;
    },
    podeEscolher: podeEscolher,
    escolhida: escolhidaId,
    aoEscolher: escolher
  });

  /* ---------- ajustes: opções prontas, desfazer e o pedido livre (js/orcamento-ajustes.js, PR 3a; sem IA) ---------- */
  var ajustes = window.BZAjustes.criar({ API: API, recarregar: recarregar, falhou: falhou, limparAviso: limparAviso, umaAcao: umaAcao, abrirVersao: function () { visor.abrir('final'); } });
  function fecharEscopo() {
    return umaAcao(async function () {
      limparAviso();
      try { await API.escopo(); await recarregar(); irPara('o-escopo'); }
      catch (e) { falhou(e, e.status === 409 || repetivel(e) ? fecharEscopo : null); }
    });
  }
  $('o-fechar-escopo').addEventListener('click', fecharEscopo);
  $('o-fechar-escopo-topo').addEventListener('click', fecharEscopo);   /* (o mesmo botão no começo da lista: no celular o do fim fica longe) */

  /* ---------- escopo e confirmação ---------- */
  $('o-esc-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var form = this, erro = $('o-esc-erro');
    if (form.getAttribute('aria-busy') === 'true') return;
    if (!$('o-confirmo').checked) { erroNoCampo(['o-confirmo'], erro, 'o-confirmo', 'Marque a confirmação do escopo.'); $('o-confirmo').focus(); return; }
    erroNoCampo(['o-confirmo'], erro, null, '');
    form.setAttribute('aria-busy', 'true');
    try { await API.confirmar(E.proposta.id, $('o-inicio').checked); await recarregar(); irPara('o-pagamento'); }
    catch (e) { if (sessaoTerminou(e)) avisarSessao(); else erro.textContent = mensagemDe(e); }
    finally { form.removeAttribute('aria-busy'); }
  });

  /* ---------- pagamento do sinal (js/orcamento-pagamento.js: Pix e cartão no próprio site) ---------- */
  var telaPagamento = window.BZPagamentoTela ? window.BZPagamentoTela.criar({ API: API, dinheiro: dinheiro, aoPagar: function () { recarregar().catch(function () {}); } }) : null;
  var recibo = window.BZRecibo ? window.BZRecibo.criar({ API: API, dinheiro: dinheiro }) : null;
  var entrega = window.BZEntrega ? window.BZEntrega.criar({ API: API, dinheiro: dinheiro, telaPagamento: telaPagamento }) : null;   /* (PR 3b-2: Seu pedido e o material) */
  window.BZMaterialRecarregar = recarregar;
  var viuAguardando = false;   /* a etapa "aguardando pagamento" foi vista nesta tela: a confirmação chega ao vivo e o recibo anima */
  function dias(n) { return n + (Number(n) === 1 ? ' dia útil' : ' dias úteis'); }   /* (úteis: decisão do dono de 21/10; é o que o escopo diz) */
  /* (PR 3b-1) as contas da entrada (js/orcamento-pix.js). Sem o módulo (não carregou), o mesmo caminho fechado de uma
     proposta sem percentual: a tela não cobra, e o resto da página segue (como as guardas de telaPagamento e recibo) */
  var PIX = window.BZPix || null;
  /* a entrada: o registro PAGO quando houver; senão o último criado; sem nenhum, a da proposta (sem o percentual na
     proposta, null, e a tela não cobra) */
  function valorDoSinal(pr) {
    var sinais = E.pagamentos.filter(function (p) { return p.parcela === 'sinal'; });
    var pagos = sinais.filter(function (p) { return p.status === 'pago'; });
    var ultimo = pagos[pagos.length - 1] || sinais[sinais.length - 1];
    return ultimo ? Number(ultimo.valor) : (PIX ? PIX.valorDaEntrada(pr) : null);
  }
  function pagamento() {
    var pr = E.proposta;
    if (!pr) return;
    var pct = PIX ? PIX.percentuais(pr) : null, sinal = valorDoSinal(pr);
    if (!mudou('pagamento', [pr, sinal])) return;
    $('o-pag-escopo').textContent = pr.escopo || '';
    $('o-pag-titulo').textContent = 'Destravar o seu site';   /* (o restante, js/orcamento-restante.js, troca o título: a entrada o devolve) */
    var lead = 'Escopo confirmado: ' + dinheiro(pr.valor_total) + ' em até ' + dias(pr.prazo_dias) + '.';   /* (o texto de falha fechada; com o percentual, o lead abaixo é mais curto) */
    /* falha fechada (PR 3b-1): sem o percentual da proposta, a tela não cobra nem chuta um número (o banco também recusa) */
    if (!pct || sinal == null) {
      $('o-pag-lead').textContent = lead;
      mostrar('o-pag-form', false);
      mostrar('o-pag-indisponivel', true);
      return;
    }
    /* (lapidação 25/11) o restante com o valor, junto da entrada: a mesma frase do cartão do preço e do recibo */
    var resto = Math.max(0, Math.round((Number(pr.valor_total) - Number(sinal)) * 100) / 100);
    $('o-pag-lead').textContent = lead + ' Para destravar, a entrada de ' + pct.entrada + '%: ' + dinheiro(sinal) + '.' +
      (resto > 0 ? ' O restante, ' + dinheiro(resto) + ', só quando o site estiver pronto, antes de ir ao ar.' : '');
    if (telaPagamento) telaPagamento.mostrar(sinal, pct.entrada, {});   /* ({}: solta o "só Pix" que o restante tenha pedido) */
  }

  /* ---------- o estado manda na tela ---------- */
  function passoAtual() {
    var et = E.conversa.etapa;
    if (et === 'aguardando_pagamento' || et === 'em_producao' || (et === 'encerrada' && E.entrega)) return 'pagamento';   /* (a barra do topo não volta atrás depois do pedido concluído ou encerrado) */
    if (et === 'escopo') return 'escopo';
    if (et === 'escolhida' || et === 'alteracoes') return 'ajustes';
    if (et === 'gerando' || et === 'direcoes' || E.conversa.tem_contato) return 'direcoes';
    if (E.estimativa) return 'estimativa';
    return 'conversa';
  }
  /* (3b-3c) as duas decisões do passo 4 moram em js/orcamento-restante.js (puras, testadas): o restante está aberto? e onde cai quem volta ao pedido? */
  function restanteAberto() { return !!window.BZRestante && window.BZRestante.restanteAberto(E); }
  function alvoDoPagamento() { return window.BZRestante ? window.BZRestante.alvoDaRetomada(E) : E.conversa.etapa === 'em_producao' ? 'o-pronto' : 'o-pagamento'; }
  function etapas() {
    var atual = E ? passoAtual() : 'conversa', passou = true;
    if (atual === 'estimativa') atual = 'conversa';   /* (o preço mora na conversa: a etapa "Preço" saiu da barra) */
    if (!mudou('etapas', atual)) return;
    var ordem = 0, nomeAtual = '';
    [].forEach.call(document.querySelectorAll('#o-etapas li'), function (li, i) {
      var eh = li.getAttribute('data-passo') === atual;
      if (eh) { passou = false; ordem = i + 1; nomeAtual = (li.querySelector('.orc-etapas__nome') || li).textContent; }
      li.classList.toggle('is-feita', passou);
      if (eh) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    var ol = $('o-etapas'), cur = ol.querySelector('[aria-current]');
    ol.setAttribute('data-n', String(ordem || 1)); ol.setAttribute('data-nome', nomeAtual);   /* (o "3 de 5 · Ajustes" da barra de progresso, css/orcamento-casca.css) */
    if (cur && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = Math.max(0, cur.offsetLeft - ol.offsetLeft - 16);   /* celular: a etapa atual à vista */
  }
  function conversa() {
    var log = $('o-log'), fica = ficaNoFim(), ultima = null;
    /* refaz as falas; a abertura fixa (o 1º item) e o cartão da planta ficam onde estão (tirá-lo do DOM reiniciaria o desenho) */
    /* os toques do começo ficam onde estão (antes das falas do servidor); os TARDIOS (nascidos depois de a conversa ir ao servidor: o "Mudar", uma falha)
       saem e voltam depois das falas, na ordem em que estavam */
    var tardios = [].slice.call(log.children).filter(function (c) { return c.hasAttribute('data-toque-tardio'); });
    var restaurar = window.BZNaConversa ? window.BZNaConversa.guardar() : null;   /* (os modelos/ajustes na conversa perdem foco e rolagem ao sair do DOM) */
    [].slice.call(log.children).forEach(function (c, i) { if (i > 0 && c !== fica && (!c.hasAttribute('data-toque') || c.hasAttribute('data-toque-tardio'))) log.removeChild(c); });
    E.mensagens.forEach(function (m) { ultima = msg(m.papel === 'agente' ? 'agente' : 'visitante', m.conteudo, true); });
    tardios.forEach(function (c) { log.insertBefore(c, ficaNoFim()); });
    if (restaurar) restaurar();
    rolarConversa(ultima, retomando);   /* (só a chegada com a conversa salva fica quieta; uma conversa refeita por mensagem nova leva a página, ou mostra o botão "Zero respondeu", js/orcamento-rolagem.js) */
    if (E.mensagens.length > 0) esconderAtalhos(); else $('o-atalhos').hidden = Toques.ativo();
  }
  function direcoes() {
    var et = E.conversa.etapa;
    var visiveis = E.direcoes.filter(function (d) { return d.status !== 'falhou'; });
    var temDirecoes = visiveis.length > 0;
    var soFalhas = E.direcoes.length > 0 && !temDirecoes;
    /* (PR 2a) com o pedido vencido, encerrado ou arquivado: nada de "Gerar" (o servidor recusaria) */
    var pendente = window.BZDetalhes.pendente(E);
    mostrar('o-direcoes', E.direcoes.length > 0 || (E.conversa.tem_contato && et === 'contato' && !pendente));
    var resumo = E.direcoes.map(function (d) { return [d.id, d.status, d.conteudo]; });
    anunciarProntas();
    recomendacao();
    if (mudou('direcoes', [resumo, escolhidaId(), recomendadaId(), podeEscolher(), podeGerar(), E.conversa.tem_contato, pendente, regeracaoTerminou])) {
      var ul = $('o-dirs');
      var foco = focoNaLista(ul);
      ul.textContent = '';
      if (temDirecoes) { visiveis.forEach(function (d) { ul.appendChild(cartaoDirecao(d)); }); encaixarMinis(); }
      else if (soFalhas && !pendente) ul.appendChild(cartaoPreparando(regeracaoTerminou));
      else if (E.conversa.tem_contato && podeGerar() && !pendente) ul.appendChild(botaoAcao('btn btn--primary', 'Gerar os três modelos', gerarTodas));   /* (F20: só na etapa que gera) */
      devolverFocoNaLista(ul, foco);
    }
    /* a regeração sozinha só conta quando de fato dispara (com outra ação em voo, o pedido seria ignorado e a flag travaria a tentativa);
       ao terminar, se ainda só há falhas, a tela troca a promessa de "preparando" pela saída do recado */
    if (soFalhas && !pendente && !manual() && !regerouSozinho && podeGerar() && !acaoEmVoo) {
      regerouSozinho = true;
      gerarTodas().then(function () { regeracaoTerminou = true; direcoes(); });
    }
    var gerandoAlgum = E.direcoes.some(function (d) { return d.status === 'gerando'; });
    if (manual()) $('o-dir-lead').textContent = gerandoAlgum || !temDirecoes ? TEXTOS_MANUAL.direcoes : TEXTOS_MANUAL.prontas;
    else $('o-dir-lead').textContent = gerandoAlgum ? TEXTO_GERANDO : REGRA_DOS_MODELOS;
    if (window.BZPreparo) window.BZPreparo.atualizar(E);   /* a espera útil: o prazo e o que separar (js/orcamento-preparo.js); sem o módulo, o resto da tela segue */
    var emGeracao = manual() ? [] : E.direcoes.filter(function (d) { return d.status === 'gerando'; });   /* (fila manual: nada a pedir) */
    relogioDosCartoes(emGeracao.length > 0);
    emGeracao.forEach(function (d) { pedirDirecao(d.id); });
  }
  /* a recomendação do Zero, acima dos três: enquanto a pessoa escolhe (depois de escolher, o selo no cartão basta) */
  /* (achado 14 dos modelos) só com o modelo recomendado PRONTO e com conteúdo (o mesmo que o cartão pede para desenhar): "Eu iria no 1"
     com o 1 ainda em produção apontava para um cartão vazio. Função pura: docs/testes/modelos-recomendacao.test.mjs a roda */
  function recomendacaoVisivel(r, direcoes, recId, escolhida, pode) {
    var pronta = (direcoes || []).some(function (d) { return d.id === recId && d.status === 'pronta' && !!d.conteudo; });
    return !!(r && typeof r.texto === 'string' && recId && pronta && !escolhida && pode);
  }
  function recomendacao() {
    var caixa = $('o-recomenda');
    if (!caixa) return;
    var r = E.recomendacao;
    var mostra = recomendacaoVisivel(E.recomendacao, E.direcoes, recomendadaId(), escolhidaId(), podeEscolher());
    if (!mudou('recomenda', [mostra, mostra ? r.texto : ''])) return;
    caixa.textContent = '';
    caixa.hidden = !mostra;
    if (!mostra) return;
    caixa.appendChild(el('p', 'orc-recomenda__quem', 'O Zero recomenda'));
    caixa.appendChild(el('p', 'orc-recomenda__texto', r.texto));   /* (sem botão: o cartão do modelo, logo abaixo, já abre a prévia e leva o selo) */
  }
  /* o foco estava num botão da lista que vai ser refeita: guarda qual (cartão + texto) para devolver depois */
  function focoNaLista(ul) {
    var a = document.activeElement;
    if (!a || !ul.contains(a)) return null;
    var li = a.closest('li[data-id]');
    return { id: li ? li.getAttribute('data-id') : null, texto: a.textContent };
  }
  function devolverFocoNaLista(ul, foco) {
    if (!foco) return;
    var li = foco.id ? ul.querySelector('li[data-id="' + foco.id + '"]') : null;
    var botoes = [].slice.call((li || ul).querySelectorAll('button'));
    var alvo = botoes.filter(function (b) { return b.textContent === foco.texto; })[0] || botoes[0];
    if (alvo) { alvo.focus({ preventScroll: true }); return; }
    var h = $('o-dir-titulo');
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
  }
  /* "Direção N pronta" só para o que ficou pronto COM a pessoa na página (a retomada não anuncia o que já estava) */
  var statusVisto = null;
  function anunciarProntas() {
    var agora = {}, prontas = [];
    E.direcoes.forEach(function (d) {
      agora[d.id] = d.status;
      if (statusVisto && statusVisto[d.id] && statusVisto[d.id] !== 'pronta' && d.status === 'pronta') prontas.push('Modelo ' + d.numero + ' pronto.');
    });
    statusVisto = agora;
    if (prontas.length) anunciar(prontas.join(' '));
  }
  function render() {
    var et = E.conversa.etapa;
    identificar();
    if (incerta && entrouComTexto(incerta)) incerta = null;   /* (o estado já mostra o turno: a dúvida acabou) */
    etapas();
    /* a conversa segue o servidor: redesenha quando o número de mensagens mudou (F2: resposta gravada com a rede caída) */
    if (mudou('conversa', E.mensagens.length)) conversa();
    verConversa();
    /* as perguntas: só numa conversa nova; com o preço gravado (ou a conversa já andando), ficam escondidas */
    Toques.atualizar(E);
    /* quem volta com o valor já dado o vê na hora, sem coreografia */
    if (retomando && E.estimativa) Toques.liberarValor();
    if (!E.estimativa && E.mensagens.length === 0) iniciarPerguntas();
    if (E.estimativa && !Toques.reterValor(E)) { investimento(E.estimativa, false); jaVemNoPacote(E.estimativa); }
    var aberta = CONVERSA_ABERTA.indexOf(et) >= 0;
    mostrar('o-form', aberta && temConsultor && Toques.comConsultor());
    arrumarDica();
    mostrar('o-conversa-fechada', !aberta);
    if (!aberta) $('o-atalhos').hidden = true;
    arrumarParaOPasso();
    window.BZDetalhes.atualizar(E);   /* os detalhes, o pedido recebido ou o pedido encerrado (js/orcamento-detalhes.js) */
    if (window.BZOrcPlanta) window.BZOrcPlanta.atualizar(E, { rolarAte: rolarAte, enviar: enviar });   /* a planta do site (js/orcamento-planta.js): só age com E.planta (flag BZ_PLANTA); sem o módulo a tela segue igual */
    if (window.BZOrcEsboco) window.BZOrcEsboco.atualizar(E);   /* a planta viva v2, o esboço que cresce na conversa (js/orcamento-planta-esboco.js): só age com a flag BZ_PLANTA; sem o módulo a tela segue igual */
    if (window.BZOrcReacao) window.BZOrcReacao.atualizar(E);   /* o mapa vivo, fase 1a (js/orcamento-reacao.js): as peças acendem ao digitar; só com a flag BZ_PLANTA e com as peças do esboço já na página */
    if (window.BZOrcAnotacao) window.BZOrcAnotacao.atualizar(E);   /* o mapa vivo, fase 1b (js/orcamento-anotacao.js): a linha "O Zero (IA) anotou"; só com reacao: true no estado (BZ_REACAO) */
    if (window.BZOrcCenaTela) window.BZOrcCenaTela.atualizar(E);   /* o mapa vivo, fase 2 (js/orcamento-cena-tela.js): a cena do lugar na miniatura; só com reacao: true (os módulos vêm sob demanda) */
    var perguntou = window.BZOrcCoerenciaTela ? window.BZOrcCoerenciaTela.atualizar(E) : false;   /* o mapa vivo, fase 4 (js/orcamento-coerencia-tela.js): uma pergunta se o ramo tocado não bate com o texto; só com reacao: true e coerencia no estado */
    if (window.BZOrcIdentidade && !perguntou) window.BZOrcIdentidade.atualizar(E);   /* o mapa vivo, fase 5a (js/orcamento-identidade.js): "É este o seu?" com o endereço que ela escreveu, sem rede; nunca no mesmo render da pergunta de coerência */
    if (window.BZOrcLogo) window.BZOrcLogo.atualizar(E);   /* o botão do logo só vale enquanto o preço está aberto (P1a da identidade, js/orcamento-logo.js) */
    if (window.BZOrcEscopo) window.BZOrcEscopo.atualizar(E);   /* o radar do escopo (js/orcamento-escopo.js): só lê o estado; sem o módulo a tela segue igual */
    if (window.BZPainel) window.BZPainel.atualizar(E.painel);   /* as peças da conversa: notas, ficha e caso (js/orcamento-painel.js); sem o módulo a tela segue igual */
    extrasNaConversa();
    direcoes();
    mostrar('o-ajustes', (et === 'escolhida' || et === 'alteracoes') && !descartado());
    ajustes.atualizar(E);
    var temProposta = !!(E.proposta && et === 'escopo');
    mostrar('o-escopo', temProposta);
    if (temProposta && mudou('escopo', E.proposta.escopo)) $('o-esc-texto').textContent = E.proposta.escopo;
    if (temProposta && window.BZOrcResumo && mudou('resumo', E.proposta)) window.BZOrcResumo.atualizar(E.proposta, PIX, dinheiro);   /* o número do resumo (js/orcamento-resumo.js); sem o módulo a tela segue igual */
    if (et === 'aguardando_pagamento' && $('o-pagamento').hidden) delete assinaturas.pagamento;   /* (reapareceu: a tela de pagamento confere de novo, inclusive a configuração) */
    mostrar('o-pagamento', et === 'aguardando_pagamento');
    mostrar('o-antes', temProposta || et === 'aguardando_pagamento');   /* (PR 3b-1) as perguntas antes de pagar: no resumo e na entrada */
    /* (partes 2 e 3) o lugar dos blocos de modelos, ajustes, resumo e pagamento: DEPOIS de todos os `mostrar` acima (o módulo só leva o bloco que já está à vista); sem o módulo ou sem a chave, nada muda */
    if (window.BZNaConversa) window.BZNaConversa.atualizar(limpoAtivo() ? nivelNaConversa() : 0);
    if (et === 'aguardando_pagamento') { viuAguardando = true; pagamento(); }
    var pronto = et === 'em_producao', chegou = pronto && $('o-pronto').hidden && viuAguardando;
    mostrar('o-pronto', pronto);
    if (pronto) {
      vigia.parar(); if (telaPagamento && !restanteAberto()) telaPagamento.parar();   /* (com o restante a pagar, o Pix é o mesmo e segue esperando) */
      var pr = E.proposta;
      /* (revisão do 3b-1) sem a entrada conhecida, o recibo não mostra valores (nada de "0%"): só o selo e o título */
      if (recibo) recibo.desenhar(pr && PIX ? PIX.dadosDoRecibo(pr, valorDoSinal(pr)) : null, chegou);
    }
    if (entrega) entrega.atualizar(E);   /* (vale em toda etapa: ela mesma esconde o que não é da etapa) */
    visor.atualizar();
  }
  /* uma leitura por vez; resposta de uma leitura mais velha que a última desenhada é descartada */
  async function recarregar() {
    if (!API.temSessao()) return null;
    var minha = ++seq;
    var p = API.estado();
    emVoo = p;
    var novo;
    try { novo = await p; } finally { if (emVoo === p) emVoo = null; }
    if (minha !== seq) return E;
    E = novo;
    render();
    if (E.conversa.etapa === 'gerando' && !manual()) vigia.esperar();   /* (no pagamento, quem consulta é js/orcamento-pagamento.js; na fila manual, só ao voltar à aba) */
    return E;
  }

  /* a espera pelo que acontece fora desta aba e a volta à aba: js/orcamento-espera.js (saiu daqui no PR 2a) */
  var vigia = window.BZEspera.criar({ recarregar: recarregar, estado: function () { return E; }, emVoo: function () { return !!emVoo; },
    temSessao: API.temSessao, relogioDosCartoes: relogioDosCartoes, avisar: avisar, falhou: falhou,
    sessaoTerminou: sessaoTerminou, avisarSessao: avisarSessao });

  /* chegando pela passagem (js/passagem.js), <main> ainda está se movendo: o scrollIntoView mediria a caixa em
     movimento e a rolagem pararia fora do lugar. Rola quando ela assenta ('passagem:chegou') */
  function rolarAte(el, aindaVale) {
    var Bp = window.BEYON, rolar = function () { if (!aindaVale || aindaVale()) el.scrollIntoView({ block: 'start' }); };
    if (document.documentElement.classList.contains('passagem-chega') && Bp && Bp.on) {
      var feito = false;
      var uma = function () { if (feito) return; feito = true; Bp.off('passagem:chegou', uma); rolar(); };
      Bp.on('passagem:chegou', uma);
      setTimeout(uma, 3000);   /* a rede: o js/passagem.js não carregou (o evento não viria) */
    } else rolar();
  }

  /* ---------- começo: retoma a conversa salva neste aparelho ---------- */
  async function retomar() {
    /* chegou pelo link do aviso (js/orcamento-retomada.js): primeiro abre o pedido neste aparelho, depois segue daqui */
    if (window.BZRetomada && window.BZRetomada.pendente()) { window.BZRetomada.mostrar(retomar, { mensagemDe: mensagemDe, rolarAte: rolarAte }); return; }
    if (!API.temSessao()) { iniciarPerguntas(); return; }   /* (primeira visita: os toques; a sessão nasce no 1º toque) */
    try {
      retomando = true;
      if (telaPagamento) telaPagamento.chegarNoPix(rolarAte);   /* (com o Pix pendente, a chegada vai até ele quando o código aparecer) */
      try { await recarregar(); } finally { retomando = false; }   /* (o render desenha a conversa salva) */
      /* o pacote já gravado (a estimativa no servidor) e o pedido por fazer: os passos do pedido reabrem, como o formulário de antes aparecia
         (nada digitado ficou guardado; sem consultor o "Quero" já saiu de cena) */
      if (passoAtual() === 'estimativa' && CONVERSA_ABERTA.indexOf(E.conversa.etapa) >= 0 && !E.pedido && !E.fila_cheia) abrirPedido();
      var BLOCOS = { direcoes: 'o-direcoes', ajustes: 'o-ajustes', escopo: 'o-escopo', pagamento: alvoDoPagamento() };
      var alvo = BLOCOS[passoAtual()];
      if (alvo && !$(alvo).hidden) { rolarAte($(alvo)); if (window.BZRetomada) window.BZRetomada.focar($(alvo)); }   /* quem volta cai na etapa em que parou */
    } catch (e) {
      /* conversa que não existe mais: começa limpo. Sessão que o servidor recusou de vez: avisa e oferece
         recomeçar (F5). Falha de rede ou do servidor: a sessão fica, e o aviso oferece tentar de novo */
      if (e.status === 404 || e.status === 400) { API.esquecer(); iniciarPerguntas(); return; }
      if (sessaoTerminou(e) || !API.temSessao()) { avisarSessao(true); return; }
      avisar(mensagemDe(e), retomar, null, true);
    }
  }
  retomar();
})();
