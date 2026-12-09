/* A CENA NA MINIATURA (Mapa vivo v2, Fase 2, PR 2; cofre: 01 Empresa/Mapa vivo v2 - especificação 2026-11-21.md, "FASE 2").
   Dentro da miniatura do site dela (#o-nasce), abaixo do título, o corte arquitetônico do lugar (js/cena-tracos.js + js/cena-desenho.js), montado
   por código no aparelho (js/cena-dicionario.js) do ramo que ela tocou, dos objetivos e do que ela escreveu (só as falas DELA no estado).
   - Só com o mapa vivo ligado (o estado traz reacao: true; BZ_REACAO). Desligado: o lugar some e NADA é baixado (a página é a de hoje).
   - Ligado: o lugar é reservado na hora (aspect-ratio no CSS estático, sem empurrar a página depois) e os 7 módulos e o CSS da cena vêm sob
     demanda, uma vez, em ordem, de URL CONSTANTE (padrão de js/orcamento-reacao.js). Falhou ao baixar: o lugar some, sem novas tentativas.
   - Depoimento nunca aparece aqui: a tela não sabe se o nicho é regulado (regulado vai sem valor, e o dicionário falha fechado).
   - O desenho só se refaz quando a cena muda (não reanima a cada render); o toque novo (bz:respostas) redesenha com o último estado: o ramo
     e os objetivos já são os novos, as falas são as do render anterior; se o render seguinte mudar a cena (ex.: a equipe), ela entra de novo
     (aceito: o toque responde na hora, sem esperar o servidor).
   DESENHO SOB MEDIDA (Fase 3; cofre: 01 Empresa/Desenho sob medida do Orçamento - plano 2026-12-09.md): além do lugar de hoje, o dicionário de palavras das
   peças (js/cena-pecas-dicionario.js) escolhe na hora o lugar novo e as peças do catálogo (js/cena-pecas.js) pelo que ela escreveu; o que o dicionário
   não pegou vem da reação do servidor (reacao.pecas, a mesma chamada da anotação; pedirPecas/receberPecas), sempre conferida de novo pelo catálogo.
   O arquivo do lugar (LUGAR_INFO[lugar].arquivo) só é baixado quando a cena é daquele lugar, uma vez; enquanto ele não chega nada novo é desenhado (a
   cena de hoje não pisca), e se falhar a cena de hoje fica, sem nova tentativa. O catálogo e o dicionário são opcionais: se não chegarem, a cena é a de hoje.
   Decorativo (o SVG é aria-hidden). ES5: window.BZOrcCenaTela; nunca lança. */
(function (raiz, fabrica) {
  'use strict';
  var api = fabrica(raiz);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (raiz) raiz.BZOrcCenaTela = api;
})(typeof window !== 'undefined' ? window : null, function (raiz) {
  'use strict';

  var CSS = 'css/orcamento-cena.css';
  /* [URL constante, o global que o arquivo define], na ordem em que um depende do outro */
  var MODULOS = [
    ['js/oracao.js', 'BZOracao'], ['js/orcamento-cena-forma.js', 'BZCenaForma'], ['js/cena-dicionario.js', 'BZCenaDicionario'],
    ['js/cena-pecas.js', 'BZCenaPecas', true], ['js/cena-pecas-dicionario.js', 'BZCenaPecasDicionario', true],
    ['js/planta-pecas.js', 'BZPlantaPecas'], ['js/mapa-saber.js', 'BZMapaSaber'], ['js/cena-tracos.js', 'BZCenaTracos'], ['js/cena-desenho.js', 'BZCenaDesenho']
  ];   /* (o 3º item, true: opcional; se não chegar, a cena segue sem as peças) */
  var TEXTO_MAX = 2000, TEXTO_PECAS_MAX = 400, PRAZO_LUGAR_MS = 6000;
  var st = { carga: 'nao', cssPedido: false, ligado: false, ultimoE: null, assinatura: null, ouvindo: false, faltam: {}, lugares: {}, servidor: null, conversa: null };
  var ehObjeto = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };

  function janela() { return raiz || {}; }
  /* tudo o que a cena precisa chegou (um módulo opcional que não chegou, falhando, conta como resolvido) */
  function prontos(w) { for (var i = 0; i < MODULOS.length; i++) if (!w[MODULOS[i][1]] && !(MODULOS[i][2] && st.faltam[MODULOS[i][1]])) return false; return true; }

  /* o CSS da cena, uma vez (mesmo que os módulos já estejam na página); sem ele a cena é traço sem tinta: falha como os scripts */
  function pedirCss(doc, aoFalhar) {
    if (st.cssPedido) return;
    st.cssPedido = true;
    var link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS;
    link.onerror = aoFalhar;
    doc.head.appendChild(link);
  }
  /* baixa, um de cada vez, o que ainda falta; aoFim(true) com tudo pronto, aoFim(false) se algum falhou */
  function baixar(w, doc, aoFim) {
    var i = 0;
    function proximo() {
      if (st.carga === 'falhou') return;   /* (o CSS falhou no meio: não pede o resto) */
      while (i < MODULOS.length && (w[MODULOS[i][1]] || st.faltam[MODULOS[i][1]])) i++;
      if (i >= MODULOS.length) { aoFim(prontos(w)); return; }
      var s = doc.createElement('script'), k = i;
      s.src = MODULOS[k][0];
      s.async = false;
      s.onload = function () { if (MODULOS[k][2] && !w[MODULOS[k][1]]) st.faltam[MODULOS[k][1]] = true; i++; proximo(); };   /* (opcional que chegou mas não definiu o global: conta como ausente, a cena de hoje fica) */
      s.onerror = function () { if (MODULOS[k][2]) { st.faltam[MODULOS[k][1]] = true; i++; proximo(); } else aoFim(false); };
      doc.head.appendChild(s);
    }
    proximo();
  }
  function falhou(alvo) { st.carga = 'falhou'; st.ligado = false; alvo.hidden = true; }
  function carregar(w, doc, alvo) {
    if (st.carga !== 'nao') return;
    st.carga = 'baixando';
    baixar(w, doc, function (ok) {
      if (st.carga === 'falhou') return;
      if (!ok) { falhou(alvo); return; }
      st.carga = 'pronta';
      if (st.ligado) desenhar(w, doc, alvo, st.ultimoE);   /* (desligado enquanto baixava: só fica pronta) */
    });
  }

  /* o que ela escreveu: só as falas DELA (o que o Zero disse não conta), as últimas TEXTO_MAX letras */
  function falasDela(E) {
    /* de trás para frente, parando ao juntar TEXTO_MAX letras (o custo não cresce com a conversa) */
    var m = Array.isArray(E.mensagens) ? E.mensagens : [], partes = [], total = 0, i;
    for (i = m.length - 1; i >= 0 && total < TEXTO_MAX + 2; i--) {   /* (+2: o '. ' da junção) */
      if (ehObjeto(m[i]) && m[i].papel === 'visitante' && typeof m[i].conteudo === 'string') { partes.unshift(m[i].conteudo); total += m[i].conteudo.length + 2; }
    }
    var t = partes.join('. ');
    return t.length > TEXTO_MAX ? t.slice(t.length - TEXTO_MAX) : t;
  }
  function respostasDoToque(w) {
    var r = w.BZToques && typeof w.BZToques.respostas === 'function' ? w.BZToques.respostas() : null;
    return ehObjeto(r) ? r : null;
  }
  function cenaDoEstado(w, E, r, texto) {
    return w.BZCenaDicionario.cenaDoCaso({
      ramo: r.ramo, texto: texto, canais: w.BZMapaSaber.origensDoCaso(texto), objetivos: r.objetivos, equipe: r.equipe,
      regulado: undefined   /* (a tela não sabe o nicho: depoimento nunca na tela) */
    });
  }

  /* ---------- as peças (Desenho sob medida, Fase 3) ---------- */
  var comPecas = function (w) { return !!(w.BZCenaPecas && w.BZCenaPecasDicionario && w.BZCenaPecas.LUGAR_INFO); };
  var idDaConversa = function (E) { return ehObjeto(E) && ehObjeto(E.conversa) && E.conversa.id ? String(E.conversa.id) : null; };
  /* o ramo tem algum lugar novo? (sem ele, perguntar ao servidor não leva a nada) */
  function ramoTemLugar(P, ramo) {
    for (var i = 0; i < P.LUGARES_NOVOS.length; i++) if (P.LUGAR_INFO[P.LUGARES_NOVOS[i]].ramos.indexOf(ramo) >= 0) return true;
    return false;
  }
  /* o lugar e as peças da cena: o dicionário no aparelho; senão a reação do servidor guardada (só se for do mesmo ramo e da mesma conversa, e se a
     frase em que ela se baseou foi ENVIADA); senão null (a cena de hoje) */
  function escolhaDePecas(w, E, ramo, texto) {
    if (!comPecas(w)) return null;
    var achou = w.BZCenaPecasDicionario.pecasDoCaso({ ramo: ramo, texto: texto });
    if (achou) return achou;
    var s = st.servidor;
    if (s && s.ramo === ramo && s.conversa === idDaConversa(E) && texto.indexOf(s.texto) >= 0) return { lugar: s.lugar, pecas: s.pecas };
    return null;
  }
  /* o arquivo do lugar: 'pronto', 'baixando' ou 'falhou'; pede uma vez só, de URL constante (a do catálogo) */
  function estadoDoLugar(w, doc, alvo, lugar) {
    var P = w.BZCenaPecas, atual = st.lugares[lugar];
    if (atual) return atual;
    if (P.pecasDoLugar(lugar).length && P.desenho(P.pecasDoLugar(lugar)[0])) return (st.lugares[lugar] = 'pronto');
    st.lugares[lugar] = 'baixando';
    var redesenhar = function () { try { if (st.ligado && st.carga === 'pronta') desenhar(w, doc, alvo, st.ultimoE); } catch (x) { /* a cena é enfeite: o desenho que lança não vira erro solto */ } };
    var s = doc.createElement('script');
    s.src = P.LUGAR_INFO[lugar].arquivo;
    s.async = true;
    s.onload = function () {
      if (st.lugares[lugar] !== 'baixando') return;   /* (chegou depois do prazo: a cena de hoje já valeu, sem nova tentativa) */
      st.lugares[lugar] = P.pecasDoLugar(lugar).length && P.desenho(P.pecasDoLugar(lugar)[0]) ? 'pronto' : 'falhou';
      redesenhar();
    };
    s.onerror = function () { st.lugares[lugar] = 'falhou'; redesenhar(); };
    doc.head.appendChild(s);
    /* conexão pendurada (nem load nem error): passado o prazo a cena de hoje aparece, e o arquivo, se chegar depois, não é mais esperado */
    if (typeof w.setTimeout === 'function') w.setTimeout(function () {
      if (st.lugares[lugar] !== 'baixando') return;
      st.lugares[lugar] = 'falhou';
      redesenhar();
    }, PRAZO_LUGAR_MS);
    return 'baixando';
  }
  /* o que a tela manda à reação do servidor: só o ramo (um código), e só se o aparelho não soube e o ramo tem lugar novo; senão null */
  function pedirPecas(texto) {
    try {
      var w = janela();
      if (!st.ligado || st.carga !== 'pronta' || !comPecas(w) || typeof texto !== 'string' || !texto.trim()) return null;
      var r = respostasDoToque(w), ramo = r ? r.ramo : null;
      if (typeof ramo !== 'string' || w.BZCenaPecas.RAMOS.indexOf(ramo) < 0 || !ramoTemLugar(w.BZCenaPecas, ramo)) return null;
      var antes = st.ultimoE ? falasDela(st.ultimoE) : '';
      if (w.BZCenaPecasDicionario.pecasDoCaso({ ramo: ramo, texto: antes + '. ' + texto })) return null;
      return Object.freeze({ ramo: ramo });
    } catch (x) { return null; }
  }
  /* a reação do servidor para a frase "texto" (a que a tela mandou com pedirPecas): só o que o catálogo confere (o lugar combina com o ramo, cada
     código existe e é do lugar) entra, o resto é descartado em silêncio; vale na cena depois do envio dessa frase. true se algo foi guardado */
  function receberPecas(reacao, pedido, texto) {
    try {
      var w = janela(), P = w.BZCenaPecas;
      if (!st.ligado || !comPecas(w) || !ehObjeto(reacao) || !ehObjeto(pedido) || typeof texto !== 'string' || !texto.trim()) return false;
      var r = respostasDoToque(w), lugar = reacao.lugar_pecas, lista = reacao.pecas, ok = [], i;
      if (!r || typeof pedido.ramo !== 'string' || r.ramo !== pedido.ramo) return false;
      if (typeof lugar !== 'string' || P.LUGARES_NOVOS.indexOf(lugar) < 0 || P.LUGAR_INFO[lugar].ramos.indexOf(pedido.ramo) < 0 || !Array.isArray(lista)) return false;
      for (i = 0; i < lista.length && i < 50 && ok.length < P.PECAS_MAX; i++) {
        if (typeof lista[i] === 'string' && ok.indexOf(lista[i]) < 0 && P.validar({ lugar: lugar, pecas: [lista[i]] }).ok) ok.push(lista[i]);
      }
      if (!ok.length) return false;
      st.servidor = { ramo: pedido.ramo, texto: texto.trim().slice(-TEXTO_PECAS_MAX), lugar: lugar, pecas: ok, conversa: st.conversa };
      return true;
    } catch (x) { return false; }
  }
  /* sem cena (sem ramo ainda), o lugar se esconde: nada de vão em branco na miniatura */
  function desenhar(w, doc, alvo, E) {
    if (!E || !prontos(w)) return false;
    var r = respostasDoToque(w), texto = r ? falasDela(E) : '', cena = r ? cenaDoEstado(w, E, r, texto) : null, escolha = null, composicao = null, desenhada = cena;
    if (cena) escolha = escolhaDePecas(w, E, r.ramo, texto);
    if (escolha) {
      var lugar = estadoDoLugar(w, doc, alvo, escolha.lugar);
      if (lugar === 'baixando') { alvo.hidden = false; return false; }   /* (o arquivo do lugar ainda vem: nada novo se desenha, a cena de hoje não pisca) */
      if (lugar === 'pronto') {
        composicao = w.BZCenaPecas.compor(escolha.lugar, escolha.pecas, { gente: cena.gente });
        if (composicao) desenhada = { lugar: w.BZCenaPecas.LUGAR_INFO[escolha.lugar].base, gente: cena.gente, canais: cena.canais, oferta: cena.oferta, destaque: cena.destaque };
      }
    }
    var assinatura = JSON.stringify([desenhada, composicao ? escolha : null]);
    alvo.hidden = !cena;
    if (assinatura === st.assinatura) return !!cena;
    st.assinatura = assinatura;
    if (!cena) { while (alvo.firstChild) alvo.removeChild(alvo.firstChild); return false; }
    return !!w.BZCenaDesenho.desenhar(doc, alvo, w.BZCenaTracos.tracosDaCena(desenhada, composicao));
  }

  /* o estado chegou (js/orcamento.js, a cada render) */
  function atualizar(E) {
    try {
      var w = janela(), doc = w.document, alvo = doc && doc.getElementById ? doc.getElementById('o-nasce-cena') : null;
      if (!alvo) return false;
      st.ligado = ehObjeto(E) && E.reacao === true && st.carga !== 'falhou';
      if (ehObjeto(E) && idDaConversa(E) !== st.conversa) { st.servidor = null; st.conversa = idDaConversa(E); }   /* (outra conversa: a reação guardada era da velha) */
      if (!st.ligado) { alvo.hidden = true; return false; }
      alvo.hidden = false;
      st.ultimoE = E;
      if (!st.ouvindo && typeof doc.addEventListener === 'function') {
        st.ouvindo = true;
        doc.addEventListener('bz:respostas', function () { try { if (st.ligado && st.carga === 'pronta') desenhar(w, doc, alvo, st.ultimoE); } catch (x) { /* a cena é enfeite */ } });
      }
      pedirCss(doc, function () { falhou(alvo); });
      if (prontos(w)) { st.carga = 'pronta'; return desenhar(w, doc, alvo, E); }
      carregar(w, doc, alvo);
      return false;
    } catch (x) { return false; }
  }

  return Object.freeze({ atualizar: atualizar, pedirPecas: pedirPecas, receberPecas: receberPecas, MODULOS: MODULOS, CSS: CSS });
});
