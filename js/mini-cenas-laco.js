/* O LAÇO das cenas do mini: um subsistema só no laço do site (B.add), que desenha apenas o que está na tela, dorme
   quando nada acontece e obedece o interruptor de movimento (B.reduced: um quadro completo e parado). É o último a
   chegar (js/mini-cenas.js); quem sabe desenhar se inscreveu em M.tipos. */
(function () {
  'use strict';
  var B = window.BEYON, M = window.BZMiniCenas;
  var E = M.E, decidirLeve = M.decidirLeve, todos = M.todos;

  var NOME = 'mini-cenas';
  var SONO = 12;       /* s sem ninguém mexer e sem nada acontecendo: ele dorme */
  var LARGO = 760;     /* em tela larga, com mais de um palco, só o mais perto do meio se move */
  var cenas = [], quadros = 0, ultimaAcao = agora(), dormindo = false, ligado = false, morto = false;
  var lentos = { n: 0, soma: 0 }, remedir = false;

  function agora() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function acordar() { ultimaAcao = agora(); dormindo = false; }
  M.acordar = acordar;

  function focoLargo() {
    if (cenas.length < 2 || window.innerWidth < LARGO) return -1;
    var H = window.innerHeight, melhor = -1, nota = 1e9;
    for (var k = 0; k < cenas.length; k++) {
      var r = cenas[k].el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H) continue;
      var n = Math.abs((r.top + r.bottom) / 2 - H * 0.5);
      if (n < nota) { nota = n; melhor = k; }
    }
    return melhor;
  }
  /* UM MINI SÓ NA TELA, mesmo com dois palcos à vista: um é o dono dele e os outros cedem. Dono: o palco que a pessoa
     acabou de tocar; senão, na tela larga o do meio (focoLargo) e na estreita o de botão mais perto de onde se lê.
     Devolve -1 quando ninguém precisa ceder */
  var preferido = null, comEle = null;
  M.preferir = function (el) { preferido = el; };
  var FOLGA = 60;      /* px de vantagem de quem já está com ele: sem vai e vem na fronteira */
  function donoDoMini(foco) {
    var vistos = [], k;
    for (k = 0; k < cenas.length; k++) if (cenas[k].visivel && cenas[k].distancia) vistos.push(k);
    if (vistos.length < 2) return foco;
    for (k = 0; k < vistos.length; k++) { var p = cenas[vistos[k]]; if (p.el === preferido && p.escolhido()) return vistos[k]; }
    if (foco >= 0) return foco;
    var melhor = -1, nota = 1e9;
    for (k = 0; k < vistos.length; k++) {
      var c = cenas[vistos[k]], n = c.distancia() - (c === comEle ? FOLGA : 0);
      if (n < nota) { nota = n; melhor = vistos[k]; }
    }
    comEle = cenas[melhor] || null;
    return melhor;
  }
  function marcarPassos(c) {
    var k = c.passo();
    if (k === c.passoAtual) return;
    c.passoAtual = k;
    c.passos.forEach(function (li, j) { li.classList.toggle('is-aqui', j === k); li.classList.toggle('is-feito', j < k); });
  }

  /* devolve: há algo se mexendo de verdade? */
  function passo(dt, forcar) {
    var mexe = false, i, c;
    quadros++;
    var calmo = quadros % (E.leve ? 3 : 2) === 0;   /* só respirando: metade (ou um terço) dos desenhos */
    var dono = donoDoMini(focoLargo()), largo = window.innerWidth >= LARGO;
    for (i = 0; i < cenas.length; i++) {
      c = cenas[i];
      marcarPassos(c);
      var cede = dono >= 0 && dono !== i, espera = cede && largo;
      if (c.ceder) c.ceder(cede);
      if (!!c.emEspera !== espera) { c.emEspera = espera; c.el.classList.toggle('is-espera', espera); }
      if (!c.visivel) continue;
      if (espera) { if (forcar || c.mexia) c.desenha(); c.mexia = false; continue; }
      var m = c.anima(dt);
      if (m) mexe = true;
      if (m || calmo || forcar || c.mexia) c.desenha();
      c.mexia = m;
    }
    return mexe;
  }
  function algumVisivel() { return cenas.some(function (c) { return c.visivel; }); }

  function quadro(S) {
    if (E.reduzido || dormindo || !algumVisivel()) return;
    try {
      var real = S.dt / 1000, mexe = passo(Math.min(0.05, real), false);
      /* o aparelho não está dando conta enquanto algo se mexe: passa para a versão leve (uma vez); os tempos não mudam */
      if (mexe && !E.fraco) {
        lentos.n++; lentos.soma += real;
        if (lentos.n >= 90) { if (lentos.soma / lentos.n > 0.028) { E.fraco = true; remedir = true; } lentos.n = lentos.soma = 0; }
      }
      if (remedir && !mexe) { remedir = false; decidirLeve(); medirTudo(); }
      var falta = cenas.some(function (c) { return c.visivel && !c.emEspera && c.esperando(); });   /* ele ainda vai seguir sozinho */
      if (!mexe && !falta && agora() - ultimaAcao > SONO * 1000) { passo(0, true); dormindo = true; }   /* o último quadro fica na tela */
    } catch (e) { desligar(e); }
  }

  /* se quebrar no meio, saem as camadas e os alvos invisíveis: a página volta a ser só a página */
  function desligar(motivo) {
    morto = true;   /* quem monta depois também recebe o lugar de volta (o carregador pega o erro) */
    B.remove(NOME);
    cenas.forEach(function (c) {
      c.el.classList.add('sem-mini-cenas');
      c.el.classList.remove('is-espera');
      try { c.desmontar(); } catch (e) { /* já quebrado */ }
    });
    cenas = [];
    avisarTela();
    if (window.console && console.warn) console.warn('[beyon] as cenas do mini foram desligadas:', motivo);
  }

  function medirTudo() { cenas.forEach(function (c) { c.medir(); c.desenha(); }); }
  function modo(reduzido) {
    E.reduzido = !!reduzido;
    cenas.forEach(function (c) { c.emEspera = false; c.el.classList.remove('is-espera'); if (c.ceder) c.ceder(false); c.reiniciar(); marcarPassos(c); });
    acordar();
  }

  /* o mini da página (js/mini.js) se recolhe enquanto houver uma cena à vista: um aviso a cada mudança */
  var naTela = false;
  function avisarTela() {
    var sim = algumVisivel();
    if (sim === naTela) return;
    naTela = sim;
    B.cenasNaTela = sim;   /* quem nasce depois do aviso (js/mini.js, na carga tardia) lê o estado de agora */
    if (B.emit) B.emit('mini-cenas:na-tela', sim);
  }

  function observar(cena) {
    if (!('IntersectionObserver' in window)) { cena.visivel = true; avisarTela(); return; }
    new IntersectionObserver(function (es) {
      es.forEach(function (e) { cena.visivel = e.isIntersecting; });
      avisarTela();
      acordar();
    }, { threshold: [0, 0.5] }).observe(cena.el);
  }

  function ligar() {
    if (ligado) return;
    ligado = true;
    var op = { passive: true }, largura = window.innerWidth, aguarda = 0;
    window.addEventListener('scroll', acordar, op);
    document.addEventListener(window.PointerEvent ? 'pointerdown' : 'touchstart', acordar, op);
    document.addEventListener('keydown', acordar);
    document.addEventListener(window.PointerEvent ? 'pointermove' : 'mousemove', function () { if (dormindo) acordar(); }, op);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) acordar(); });
    window.addEventListener('resize', function () {
      acordar();
      if (window.innerWidth === largura) return;   /* a barra do navegador do celular muda só a altura */
      largura = window.innerWidth; clearTimeout(aguarda);
      aguarda = setTimeout(function () { decidirLeve(); medirTudo(); acordar(); }, 120);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { medirTudo(); acordar(); });
    B.on('reduzir', modo);
    B.add(NOME, quadro);
    B.iniciar();   /* (páginas sem o js/pagina.js não ligam o laço; chamar de novo não faz nada) */
  }

  /* monta uma seção marcada com data-mini-cenas ('palco' ou 'zero') e devolve o controle dela */
  function montar(el, op) {
    var i;
    if (morto) throw new Error('as cenas do mini foram desligadas');
    /* a seção já montada: as opções passadas agora valem (revisão do PR 405), o controle é o mesmo */
    for (i = 0; i < cenas.length; i++) if (cenas[i].el === el) { if (op && typeof cenas[i].controle.opcoes === 'function') cenas[i].controle.opcoes(op); return cenas[i].controle; }
    var tipo = el.getAttribute('data-mini-cenas') || 'palco';
    E.reduzido = !!B.reduced;
    decidirLeve();   /* (o motor já pode estar carregado desde o ocioso: a largura e a economia de dados valem de agora, não da carga) */
    var cena = M.tipos[tipo](el, op);
    cena.visivel = false;
    cena.passos = todos('[data-mini-passos] li', el);
    cena.passoAtual = -2;
    /* falhou ao medir ou pintar: o que já foi posto na página sai, e quem chamou avisa */
    try { cena.reiniciar(); } catch (e) { try { cena.desmontar(); } catch (f) { /* já quebrado */ } throw e; }
    ligar();
    cenas.push(cena);
    observar(cena);
    acordar();
    return cena.controle;
  }
  M.montar = montar;
  M.zero = function (el, op) { el.setAttribute('data-mini-cenas', 'zero'); return montar(el, op); };
})();
