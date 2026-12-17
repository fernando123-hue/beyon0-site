/* ==========================================================================
   O CLIENTE DA API do orçamento (/api/vendas). Guarda a sessão do visitante
   anônimo no aparelho (localStorage 'bz-orcamento': token curto, token de
   renovação e o id da conversa) para quem sai e volta continuar de onde
   parou. O token só abre a conversa deste visitante; não há preço, regra ou
   chave aqui: tudo isso fica no servidor.
   A sessão nasce no 1º toque da conversa (js/orcamento-toques.js pede a conta; ou na primeira mensagem
   ao consultor), não a cada visita: sem visitante anônimo criado à toa.
   ========================================================================== */
(function () {
  'use strict';
  var CHAVE = 'bz-orcamento';
  var MARGEM_S = 60;   /* renova o token um minuto antes de vencer */
  var MENSAGEM_MS = 90e3;   /* tempo limite de um turno com a IA (a conversa; auditoria 2026-10-09, F2): sem ele, a rede caída deixava a página esperando para sempre */
  var configDaSessao = null;   /* a resposta de sessao-config, uma por página: o consultor e o microfone leem a mesma (cada GET a mais gasta o freio de 90 por minuto do IP) */
  var ESTADO_MS = 15e3;     /* a leitura do estado: curta, para a releitura depois de uma falha não pendurar a tela */
  var REAGIR_MS = 6e3;      /* a anotação da IA (mapa vivo 1b): o servidor espera o Haiku até 4 s; depois disso a linha já não serve */
  var DESISTIR_MS = 70e3;   /* a desistência: o servidor consulta o Mercado Pago, devolve a entrada e consulta de novo (até 15 s cada) */
  var ESQUECIDA = 'bz-orcamento-esquecida';   /* a conversa que a pessoa mandou recomeçar: nenhuma aba a grava de novo */

  function ler() { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (e) { return null; } }
  var sessao = ler();
  var perdida = false;   /* a sessão existia e o servidor a recusou de vez: a página avisa em vez de abrir conversa nova em silêncio */
  var RECADO_MAX = 1000;   /* o mesmo MAX_RECADO de api/_vendas/fluxo-recado.mjs e o MAX de js/recado.js */
  var codigoPerdido = null;   /* a referência curta do pedido da sessão perdida: o recado a leva sozinho (ela saiu do aparelho junto com a sessão) */
  var falhaDaRenovacao = null;   /* a renovação não concluiu por rede ou servidor instável (503 recuperável): a sessão fica e o erro sobe */
  var esquecida = function () { try { return localStorage.getItem(ESQUECIDA); } catch (e) { return null; } };
  function gravar(s) {
    if (s && s.conversa_id && s.conversa_id === esquecida()) s = null;   /* (outra aba ainda com a sessão na memória: não ressuscita) */
    sessao = s;
    try { if (s) localStorage.setItem(CHAVE, JSON.stringify(s)); else localStorage.removeItem(CHAVE); } catch (e) { /* sem armazenamento: vale só nesta aba */ }
  }
  if (sessao && sessao.conversa_id && sessao.conversa_id === esquecida()) gravar(null);   /* (gravada por outra aba depois do Recomeçar) */
  function perder() {
    if (sessao && sessao.conversa_id) codigoPerdido = String(sessao.conversa_id).slice(0, 8);
    gravar(null);
    perdida = true;
  }
  /* outra aba apagou a sessão (Recomeçar, ou a renovação recusada lá): esta também para e avisa já (a página ouve
     'bz-orcamento:perdida': para a espera e o pagamento e mostra o aviso quieto) */
  window.addEventListener('storage', function (ev) {
    if (ev.key === CHAVE && ev.newValue === null && sessao && sessao.conversa_id) {
      codigoPerdido = String(sessao.conversa_id).slice(0, 8); sessao = null; perdida = true;
      try { document.dispatchEvent(new CustomEvent('bz-orcamento:perdida')); } catch (e) { /* navegador muito antigo: avisa na próxima ação */ }
    }
  });

  /* a origem da visita (js/metricas.js, sessionStorage): só meio, fonte, campanha, termo e o código curto */
  function origem() {
    var v = null;
    try { v = JSON.parse(sessionStorage.getItem('bz-visita') || 'null'); } catch (e) { v = null; }
    if (!v) return {};
    return { meio: v.meio, fonte: v.fonte, campanha: v.campanha, termo: v.termo, codigo: v.codigo };
  }

  function Falha(status, dados) {
    this.name = 'Falha';
    this.status = status;
    this.dados = dados || {};
    this.message = (dados && dados.erro) || 'Não foi possível concluir agora.';
  }
  Falha.prototype = Object.create(Error.prototype);

  /* limiteMs: tempo limite (AbortController); estourado, vira Falha(0) com dados.tempo = true */
  async function http(metodo, acao, corpo, query, token, limiteMs) {
    var cab = {};
    var cru = typeof Blob === 'function' && corpo instanceof Blob;   /* (o microfone manda o ÁUDIO como está, com o tipo dele) */
    if (cru) cab['content-type'] = corpo.type || 'audio/webm';
    else if (corpo !== undefined) cab['content-type'] = 'application/json';
    if (token) cab.authorization = 'Bearer ' + token;
    var ctrl = limiteMs && typeof AbortController === 'function' ? new AbortController() : null;
    var relogio = ctrl ? setTimeout(function () { ctrl.abort(); }, limiteMs) : null;
    var r;
    try {
      r = await fetch('/api/vendas?acao=' + encodeURIComponent(acao) + (query || ''), { method: metodo, headers: cab, body: corpo === undefined ? undefined : cru ? corpo : JSON.stringify(corpo), cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    } catch (e) {
      if (ctrl && ctrl.signal.aborted) throw new Falha(0, { erro: 'A resposta demorou mais que o normal.', tempo: true });
      throw new Falha(0, { erro: 'Sem conexão. Confira a internet e tente de novo.' });
    } finally { clearTimeout(relogio); }
    var dados = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Falha(r.status, dados);
    return dados;
  }

  /* UMA renovação por vez nesta aba (duas com o mesmo refresh: a 2ª levaria 401 e apagaria a sessão boa).
     Outra aba pode ter renovado antes: relê o aparelho antes de concluir que a sessão morreu. */
  var renovando = null;
  function renovar() {
    if (renovando) return renovando;
    renovando = (async function () {
      falhaDaRenovacao = null;   /* (no início: uma saída antecipada não pode deixar um 503 velho para trás) */
      var guardada = ler();
      if (guardada && sessao && guardada.refresh !== sessao.refresh && guardada.conversa_id === sessao.conversa_id) { sessao = guardada; return true; }
      if (!sessao || !sessao.refresh) return false;
      var usado = sessao.refresh;
      try {
        var s = await http('POST', 'renovar', { refresh: usado }, undefined, undefined, ESTADO_MS);   /* (com limite: a renovação vem antes de toda chamada) */
        gravar(Object.assign({}, sessao, { token: s.token, refresh: s.refresh, expira_em: s.expira_em }));
        return true;
      } catch (e) {
        /* rede ou servidor instável (o servidor responde 503 recuperável quando o Auth oscila): a sessão FICA,
           e quem chamou recebe esse erro (frase do servidor + "Tentar de novo"), não "Sua sessão terminou" */
        if (e.status !== 401) { falhaDaRenovacao = e; return false; }
        var agora = ler();
        if (agora && agora.refresh !== usado) { sessao = agora; return true; }   /* outra aba renovou */
        perder();   /* só o 401 de verdade: a página avisa ("Sua sessão terminou") e oferece recomeçar */
        return false;
      }
    })().finally(function () { renovando = null; });
    return renovando;
  }

  /* o corpo do pedido da reação: texto e seq; mapa só como booleano verdadeiro; pecas só com o ramo (um texto, o código do ramo): nada da frase dela */
  function corpoDaReacao(texto, seq, mapa, pecas) {
    var c = { texto: texto, seq: seq };
    if (mapa === true) c.mapa = true;
    if (pecas && typeof pecas === 'object' && !Array.isArray(pecas) && typeof pecas.ramo === 'string') c.pecas = { ramo: pecas.ramo };
    return c;
  }
  async function chamar(metodo, acao, corpo, query, limiteMs) {
    if (sessao && sessao.expira_em && sessao.expira_em - Date.now() / 1000 < MARGEM_S) await renovar();
    try {
      return await http(metodo, acao, corpo, query, sessao && sessao.token, limiteMs);
    } catch (e) {
      if (e.status !== 401) throw e;
      if (await renovar()) {
        if (!sessao) throw e;   /* (renovou, mas a sessão foi esquecida no meio: Recomeçar em outra aba) */
        return http(metodo, acao, corpo, query, sessao.token, limiteMs);
      }
      if (sessao && falhaDaRenovacao) throw falhaDaRenovacao;   /* (a sessão segue: o erro passageiro é o que vale) */
      throw e;
    }
  }

  /* uma criação de sessão por vez: duas chamadas juntas esperam a mesma (não abrem dois desafios) */
  var criando = null;
  function garantirSessao() {
    if (sessao && sessao.conversa_id) return Promise.resolve(sessao);
    if (perdida) return Promise.reject(new Falha(401, { erro: 'Sua sessão terminou.' }));   /* (não abre conversa nova sem a pessoa saber) */
    if (!criando) criando = criarSessao().finally(function () { criando = null; });
    return criando;
  }
  /* anti-robô (js/orcamento-turnstile.js): o token entra no corpo de quem cria um visitante (sessão nova ou retomada).
     Sem chave configurada, não há token e o servidor não exige */
  async function comAntiRobo(corpo, semSaida) {
    if (!window.BZTurnstile) return corpo;
    var t;
    try { t = await window.BZTurnstile.token(); }
    catch (e) {
      /* (o recado é a própria saída: sem a verificação ele só pede para tentar de novo, sem apontar para si mesmo) */
      if (e && e.tipo === 'carga') throw new Falha(503, semSaida ? { erro: 'A verificação de segurança não carregou. Tente de novo em instantes.' } : { erro: 'A verificação de segurança não carregou. Tente de novo em instantes ou deixe um recado.', recado: true });
      throw new Falha(403, { erro: 'Não foi possível confirmar que você não é um robô. Recarregue a página e tente de novo.' });
    }
    return t ? Object.assign({}, corpo, { turnstile: t }) : corpo;
  }
  async function criarSessao() {
    var s = await http('POST', 'sessao', await comAntiRobo(origem()));
    gravar({ token: s.token, refresh: s.refresh, expira_em: s.expira_em, conversa_id: s.conversa_id });
    return sessao;
  }

  /* js/recado.js (o único lugar de feedback do site) entra sob demanda: a página do orçamento não precisa linkar o script */
  var carregandoRecado = null;
  function carregarRecado() {
    if (window.BZRecado) return Promise.resolve(window.BZRecado);
    if (!carregandoRecado) {
      carregandoRecado = new Promise(function (ok, falha) {
        var s = document.createElement('script');
        s.src = '/js/recado.js'; s.async = true;
        s.onload = function () { if (window.BZRecado) ok(window.BZRecado); else { carregandoRecado = null; falha(new Falha(0, { erro: 'Não consegui abrir o recado agora. Recarregue a página.' })); } };
        s.onerror = function () { carregandoRecado = null; falha(new Falha(0, { erro: 'Não consegui abrir o recado agora. Recarregue a página.' })); };
        document.head.appendChild(s);
      });
    }
    return carregandoRecado;
  }

  var comConversa = function (corpo) { return Object.assign({ conversa_id: sessao && sessao.conversa_id }, corpo || {}); };

  window.BZOrcamento = {
    Falha: Falha,
    temSessao: function () { return !!(sessao && sessao.conversa_id); },
    /* a sessão existia e terminou (a renovação foi recusada): a página mostra "Sua sessão terminou" + Recomeçar */
    perdeuSessao: function () { return perdida; },
    /* o código do pedido: os 8 primeiros caracteres da conversa (o mesmo id curto do painel) */
    codigo: function () { return sessao && sessao.conversa_id ? String(sessao.conversa_id).slice(0, 8) : null; },
    codigoPerdido: function () { return codigoPerdido; },
    /* o LINK DE RETOMADA (PR 2b-2): troca o código do aviso por uma sessão deste aparelho para o pedido. A conversa
       pode ser uma que este aparelho mandou recomeçar: o link é uma volta pedida, então ela deixa de ser "esquecida" */
    retomar: async function (codigo, acao) {
      var s = await http('POST', acao || 'retomar', await comAntiRobo({ codigo: codigo }), undefined, undefined, ESTADO_MS);
      /* (PR 3b-2, M4) quem abriu PELO link do pedido já o tem: este aparelho o guardou */
      if (acao === 'abrir-pedido') { try { localStorage.setItem('bz-link-guardado', s.conversa_id); } catch (e) { /* sem armazenamento: o cartão apenas aparece */ } }
      try { if (localStorage.getItem(ESQUECIDA) === s.conversa_id) localStorage.removeItem(ESQUECIDA); } catch (e) { /* sem armazenamento */ }
      perdida = false; codigoPerdido = null;
      gravar({ token: s.token, refresh: s.refresh, expira_em: s.expira_em, conversa_id: s.conversa_id });
    },
    /* (PR 3b-2) o link do pedido, a volta ao pedido e o material. O código do link só aparece na resposta da CRIAÇÃO */
    linkPedido: function (novo) { return chamar('POST', 'link-pedido', comConversa(novo ? { novo: true } : {}), undefined, ESTADO_MS); },
    sairDoAparelho: function () { return chamar('POST', 'sair-do-aparelho', comConversa(), undefined, ESTADO_MS); },
    outroAparelho: function () { return chamar('POST', 'outro-aparelho', comConversa(), undefined, ESTADO_MS); },
    materialSalvar: function (campo, valor, extra) { return chamar('POST', 'material-salvar', comConversa(Object.assign({ campo: campo, valor: valor }, extra || {})), undefined, ESTADO_MS); },
    materialReservar: function (papel, tipo, tamanho) { return chamar('POST', 'material-reservar', comConversa({ papel: papel, tipo: tipo, tamanho: tamanho }), undefined, ESTADO_MS); },
    materialConferir: function (id) { return chamar('POST', 'material-conferir', comConversa({ arquivo_id: id }), undefined, ESTADO_MS); },
    materialRemover: function (id) { return chamar('POST', 'material-remover', comConversa({ arquivo_id: id }), undefined, ESTADO_MS); },
    avisoEmail: function (email) { return chamar('POST', 'aviso-email', comConversa({ email: email }), undefined, ESTADO_MS); },   /* (avisos automáticos) null tira o e-mail */
    materialEnviar: function () { return chamar('POST', 'material-enviar', comConversa(), undefined, ESTADO_MS); },
    /* (PR 3b-3) a prévia: a lista de ajustes (a rodada que a tela viu entra no corpo; o servidor confere) e a aprovação */
    previaAjustes: function (texto, rodadaBase, contato) {   /* (M3, 22/10) `contato` = { whatsapp, email, autorizo } ou null: só vai o que foi preenchido */
      var corpo = { texto: texto, rodada_base: rodadaBase };
      if (contato) { if (contato.whatsapp) corpo.whatsapp = contato.whatsapp; if (contato.email) corpo.email = contato.email; corpo.autorizo = contato.autorizo === true; }
      return chamar('POST', 'previa-ajustes', comConversa(corpo), undefined, ESTADO_MS);
    },
    /* (B1) aprovar diz QUAL prévia a pessoa viu (a mesma `rodada_base` da lista de ajustes): numa aba velha o servidor recusa em vez de aprovar a prévia nova */
    previaAprovar: function (rodadaBase) { return chamar('POST', 'previa-aprovar', comConversa({ rodada_base: rodadaBase }), undefined, ESTADO_MS); },
    /* (20/11) a desistência dentro dos 7 dias: SÓ o segundo toque (o painel de confirmação) chama; o corpo leva a conversa e o confirmo, nunca valor, order ou prazo. O servidor leva mais que uma leitura (consulta, estorno, consulta): tempo maior */
    desistir: function () { return chamar('POST', 'desistir', comConversa({ confirmo: true }), undefined, DESISTIR_MS); },
    /* Recomeçar: apaga a sessão e marca a conversa como esquecida (outra aba aberta não a grava de volta) */
    esquecer: function () {
      try { if (sessao && sessao.conversa_id) localStorage.setItem(ESQUECIDA, sessao.conversa_id); } catch (e) { /* sem armazenamento */ }
      gravar(null); perdida = false; codigoPerdido = null;
    },
    estado: function () {
      if (!sessao || !sessao.conversa_id) return Promise.reject(new Falha(401, { erro: 'Sessão encerrada.' }));
      return chamar('GET', 'estado', undefined, '&conversa=' + encodeURIComponent(sessao.conversa_id), ESTADO_MS);
    },
    /* (orçamento como conversa) as respostas tocadas seguem junto, quando houver (js/orcamento-toques.js) */
    /* (mapa vivo, Fase 3, PR 3b) rascunho: o esboço firme do Enter ({ acao, peca }); o servidor confere e só o usa como dica ao Zero */
    mensagem: async function (texto, respostas, rascunho) {
      await garantirSessao();
      var corpo = respostas ? { texto: texto, respostas: respostas } : { texto: texto };
      if (rascunho && typeof rascunho === 'object') corpo.rascunho = { acao: rascunho.acao, peca: rascunho.peca };
      return chamar('POST', 'mensagem', comConversa(corpo), undefined, MENSAGEM_MS);
    },
    /* (mapa vivo 1b) a anotação curta da IA enquanto a pessoa escreve (js/orcamento-anotacao.js): nunca abre sessão; sem ela, não chama */
    /* (Fase 3, PR 3a) mapa: o aparelho não soube ajustar o mapa na tela: a mesma chamada pede a peça (api/_vendas/reacao.mjs) */
    /* (Desenho sob medida, Fase 3) pecas: { ramo }, o aparelho não soube escolher as peças da cena; só o ramo (um código) viaja */
    reagir: function (texto, seq, mapa, pecas) { if (!sessao || !sessao.conversa_id) return Promise.reject(new Falha(0, { erro: 'Sem sessão.' })); return chamar('POST', 'reagir', comConversa(corpoDaReacao(texto, seq, mapa, pecas)), undefined, REAGIR_MS); },
    /* os detalhes do negócio (PR 2a): viram o pedido com código; o servidor redige e confere tudo de novo */
    detalhes: function (dados) { return chamar('POST', 'detalhes', comConversa(dados), undefined, ESTADO_MS); },
    gerar: function () { return chamar('POST', 'gerar', comConversa()); },
    gerarDirecao: function (id) { return chamar('POST', 'gerar-direcao', comConversa({ direcao_id: id })); },
    escolher: function (id) { return chamar('POST', 'escolher', comConversa({ direcao_id: id })); },
    /* (PR 3a) os ajustes sem IA: uma opção pronta por vez, desfazer o último e o pedido livre (até 3, vai para a fila do dono) */
    ajustar: function (opcao) { return chamar('POST', 'ajustar', comConversa({ opcao: opcao }), undefined, ESTADO_MS); },
    desfazer: function () { return chamar('POST', 'desfazer', comConversa(), undefined, ESTADO_MS); },
    pedidoLivre: function (texto) { return chamar('POST', 'pedido-livre', comConversa({ texto: texto }), undefined, ESTADO_MS); },
    escopo: function () { return chamar('POST', 'escopo', comConversa()); },
    /* (17/12) a versão das condições que a tela mostrou (js/orcamento-rotulos.js): o servidor só aceita a vigente e grava a versão e o hash */
    confirmar: function (propostaId, inicioImediato) {
      var R = window.BZOrcRotulos;
      return chamar('POST', 'confirmar', comConversa({ proposta_id: propostaId, confirmo: true, inicio_imediato: inicioImediato, condicoes_versao: R && R.CONDICOES ? R.CONDICOES.versao : null }));
    },
    /* o valor NUNCA vai daqui: o servidor tira da proposta aceita */
    pagar: function (metodo, pagador, cartao) { return chamar('POST', 'pagar', comConversa({ metodo: metodo, pagador: pagador, cartao: cartao })); },
    pagamento: function () {
      if (!sessao || !sessao.conversa_id) return Promise.reject(new Falha(401, { erro: 'Sessão encerrada.' }));   /* (sem sessão: erro, não TypeError) */
      return chamar('GET', 'pagamento', undefined, '&conversa=' + encodeURIComponent(sessao.conversa_id));
    },
    pagamentoConfig: function () { return http('GET', 'pagamento-config'); },
    /* o orçamento sem IA (spec 2026-10-11): se há consultor; o catálogo da tabela ativa; o preço ao vivo (simular,
       que NÃO grava) e o pacote gravado uma vez (confirmar-pacote, com a versão da tabela que a pessoa viu) */
    /* o microfone: o áudio (Blob) vira texto no servidor e nada fica guardado; 30 s de limite (a gravação tem até 90 s) */
    transcrever: async function (audio) { await garantirSessao(); return chamar('POST', 'transcrever', audio, undefined, 30000); },
    sessaoConfig: function () {
      if (!configDaSessao) configDaSessao = http('GET', 'sessao-config', undefined, undefined, undefined, ESTADO_MS).catch(function (e) { configDaSessao = null; throw e; });   /* (falhou: a próxima leitura tenta de novo) */
      return configDaSessao;
    },
    catalogo: async function (formato, ramo) {
      await garantirSessao();
      return chamar('GET', 'catalogo', undefined, '&conversa=' + encodeURIComponent(sessao.conversa_id) + '&formato=' + encodeURIComponent(formato || '') + '&ramo=' + encodeURIComponent(ramo || ''), ESTADO_MS);
    },
    /* o RECADO: leva a conversa só como referência (se houver sessão) e passa pelo anti-robô desta página; o servidor decide o resto */
    recado: async function (corpo) {
      var base = Object.assign({}, corpo, sessao && sessao.conversa_id ? { conversa_id: sessao.conversa_id } : {});
      /* (dono, 19/11: o cliente não cita código) sessão perdida: o servidor não liga o recado ao pedido sem a sessão (ninguém anexa a
         conversa de outra pessoa), então a página põe no texto a referência curta do pedido que saiu daqui, a mesma que antes o cliente
         teria de digitar. É informada pela página, não verificada, e o dono a vê assim */
      if (!base.conversa_id && codigoPerdido && typeof base.texto === 'string') {
        /* só se couber no limite do recado (1.000 caracteres, contados pelo servidor depois de juntar): um recado longo nunca deixa de sair
           por causa da referência (achado da revisão de segurança, 19/11) */
        var ref = '\n\n(referência do pedido anterior, informada pela página: ' + codigoPerdido + ')';
        if (Array.from(base.texto.trim()).length + Array.from(ref).length <= RECADO_MAX) base.texto = base.texto.trim() + ref;
      }
      return chamar('POST', 'recado', await comAntiRobo(base, true), undefined, ESTADO_MS);
    },
    abrirRecado: function (opcoes) { return carregarRecado().then(function (R) { return R.abrir(Object.assign({ origem: 'orcamento' }, opcoes)); }); },
    simular: async function (dados) { await garantirSessao(); return chamar('POST', 'simular', comConversa(dados), undefined, ESTADO_MS); },
    confirmarPacote: function (dados) { return chamar('POST', 'confirmar-pacote', comConversa(dados), undefined, ESTADO_MS); },
    /* (24/11) os extras na conversa com o Zero (js/orcamento-extras-zero.js): as sugestões com o peso de cada uma, e incluir ou tirar uma
       (só a chave, o sim ou não e a versão da tabela; o servidor recalcula e regrava a estimativa) */
    extrasSugeridos: function () { return chamar('POST', 'extras-sugeridos', comConversa({}), undefined, ESTADO_MS); },
    alternarExtra: function (dados) { return chamar('POST', 'alternar-extra', comConversa(dados), undefined, ESTADO_MS); }
  };
})();
