/* O CARREGADOR das cenas do mini: o motor (js/mini-cenas-*.js) só é baixado depois da página pronta e quando uma seção
   marcada com data-mini-cenas ("palco" ou "zero") chega perto da tela. Sem seção marcada, não faz nada. */
(function () {
  'use strict';
  var TRACOS = '/js/mini-cenas-tracos.js', DESENHOS = '/js/mini-cenas-desenhos.js', MINI = '/js/mini-cenas-mini.js', LACO = '/js/mini-cenas-laco.js';
  var GRUPOS = {
    palco: [TRACOS, DESENHOS, MINI, '/js/mini-cenas-comum.js', '/js/mini-cenas-site.js', '/js/mini-cenas-atendente.js', '/js/mini-cenas-orcamento.js', '/js/mini-cenas-palco.js', LACO],
    zero: [TRACOS, DESENHOS, MINI, '/js/mini-cenas-zero.js', LACO]
  };
  var PERTO = '400px 0px';
  var chegou = {}, naFila = {};
  window.BZMiniCenasCarga = { GRUPOS: GRUPOS };

  /* cada arquivo é pedido uma vez só, mesmo com duas seções chegando juntas (rodar duas vezes criaria um 2º motor) */
  function um(url, aoFim) {
    if (chegou[url]) { aoFim(true); return; }
    if (naFila[url]) { naFila[url].push(aoFim); return; }
    naFila[url] = [aoFim];
    var s = document.createElement('script');
    function avisar(ok) {
      var quem = naFila[url];
      delete naFila[url];
      chegou[url] = ok;
      quem.forEach(function (f) { f(ok); });
    }
    s.src = url;
    s.onload = function () { avisar(true); };
    s.onerror = function () { avisar(false); };
    document.head.appendChild(s);
  }
  /* um de cada vez, na ordem em que um depende do outro */
  function baixar(urls, aoFim, i) {
    i = i || 0;
    if (i >= urls.length) { aoFim(true); return; }
    um(urls[i], function (ok) { if (ok) baixar(urls, aoFim, i + 1); else aoFim(false); });
  }
  function desistir(el, motivo) {
    el.classList.add('sem-mini-cenas');
    if (window.console && console.warn) console.warn('[beyon] as cenas do mini não ligaram:', motivo);
  }
  function trazer(el) {
    var urls = GRUPOS[el.getAttribute('data-mini-cenas')];
    if (!urls) { desistir(el, 'grupo desconhecido'); return; }
    baixar(urls, function (ok) {
      if (!ok) { desistir(el, 'um arquivo não chegou'); return; }
      try {
        var controle = window.BZMiniCenas.montar(el);
        if (window.BEYON.emit) window.BEYON.emit('mini-cenas:montado', { el: el, controle: controle });
      } catch (e) { desistir(el, e); }
    });
  }

  var alvos = document.querySelectorAll('[data-mini-cenas]');
  if (!alvos.length || !window.BEYON || !window.IntersectionObserver || !Math.hypot || !Element.prototype.closest) return;

  function vigiar() {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting || e.target.__miniCenas) return;
        e.target.__miniCenas = true;
        io.unobserve(e.target);
        trazer(e.target);
      });
    }, { rootMargin: PERTO });
    Array.prototype.forEach.call(alvos, function (el) { io.observe(el); });
  }
  /* ADIANTAR (medido a 4x de CPU lenta e 4G lento: 2,7 s da seção chegar perto até a cena montar; com isto, 0,25 s): os
     arquivos vêm um depois do outro, então depois da carga, em momentos ociosos e um por vez, o motor já é carregado (só
     define funções; montar() espera a seção). Sem economia de dados e sem 2G, nada muda. */
  function adiantar() {
    var rede = navigator.connection;
    if (rede && (rede.saveData || /(^|-)2g$/.test(rede.effectiveType || ''))) return;
    var grupos = [], vistos = {};
    Array.prototype.forEach.call(alvos, function (el) {
      var nome = el.getAttribute('data-mini-cenas');
      if (GRUPOS[nome] && !vistos[nome]) { vistos[nome] = 1; grupos.push(GRUPOS[nome]); }
    });
    /* grupo por grupo, cada arquivo na ordem (um depende do anterior): se um falha, o resto DESSE grupo não roda (o dependente
       quebraria) e a seção, ao chegar, tenta de novo pelo caminho de sempre */
    (function grupo(g) {
      if (g >= grupos.length) return;
      (function arquivo(i) {
        var u = grupos[g][i];
        if (!u) { grupo(g + 1); return; }
        if (chegou[u]) { arquivo(i + 1); return; }
        if (naFila[u]) { grupo(g + 1); return; }   /* (a seção já chegou e cuida do resto) */
        um(u, function (ok) { if (ok) aoOcioso(function () { arquivo(i + 1); }, 400); else grupo(g + 1); });
      })(0);
    })(0);
  }
  /* sem requestIdleCallback (Safari), a espera entre arquivos é curta: 3 s cada somaria quase meio minuto */
  function aoOcioso(f, espera) { if (window.requestIdleCallback) requestIdleCallback(f, { timeout: 5000 }); else setTimeout(f, espera || 3000); }
  function depoisDaCarga() { vigiar(); aoOcioso(adiantar); }

  if (document.readyState === 'complete') depoisDaCarga();
  else window.addEventListener('load', depoisDaCarga);
})();
