/* CENAS, a parte comum: os tempos, a moldura, o relógio de cada cena e o toque no desenho.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var E = M.E, escala = M.escala, lim = M.lim, entre = M.entre, lerp = M.lerp, suave = M.suave, fixar = M.fixar, pulsar = M.pulsar,
    medidas = M.medidas, forma = M.forma, finosNasLinhas = M.finosNasLinhas;

  /* ==================== as três cenas ==================== */
  var CENAS = {
    site: { fim: 6.6 },
    conversa: { fim: 7.2 },
    medida: { fim: 6.0 }
  };
  /* os tempos do orçamento (s): as partes, o site que encolhe, o calendário, a folha, o carimbo */
  var ORC = { chega: [0.2, 0.35, 0.3, 0.75], voo: 0.45, encolhe: 1.85, cal: 1.95, conta: 2.3, circula: 2.9, vira: 4.0, faisca: 4.72, bate: 4.96, carimbo: 5.18, pronta: 5.35 };
  var VIRA_MEIO = 0.42;   /* em fração da virada: quando o calendário acaba de fechar e a folha começa a abrir */
  /* de quem é o site: cada vez que a cena começa de novo, outro negócio */
  var VEZES = { site: [0, 1, 2, 3], conversa: [3], medida: [2, 1, 3, 0] };
  var PERGUNTAS = ['Abre sábado?', 'Onde fica?', 'Tem banho e tosa?'];
  function conversaInicial() {
    return [[0.5, false, 0], [1.25, true, 0], [2.9, false, 1], [3.65, true, 1], [4.8, false, 2], [5.55, true, 2]]
      .map(function (v) { return { t: v[0], zero: v[1], tema: v[2] }; });
  }
  function novaCena(card) { var l = card ? VEZES[card.tipo] : [0]; return { t: 0, fone: 0, desde: 0, manual: false, toque: -9, troca: -9, aperta: -9, pressa: false, msgs: conversaInicial(), extra: null, tema: 0, neg: l[(card ? card.vez : 0) % l.length] }; }
  function fimDaCena(card) {
    var c = card.c, fim = CENAS[card.tipo].fim;
    if (c.toque > 0) fim = Math.max(fim, c.toque + 2.6);
    if (c.troca > 0) fim = Math.max(fim, c.troca + 1.5);
    if (c.aperta > 0) fim = Math.max(fim, c.aperta + APERTA_TOQUE + 2.6);
    if (c.extra) fim = Math.max(fim, c.extra.t + 1.8);
    return fim;
  }
  var APERTA_APOS = 1.45, APERTA_TOQUE = 0.75;   /* depois de trocar de negócio ele se aperta sozinho e o botão é tocado */
  /* Sites: volta ao computador com o próximo negócio; o resto da história acontece sozinho */
  function proximoNegocio(card) {
    var c = card.c;
    card.vez++; c.neg = VEZES.site[card.vez % 4];
    c.manual = true; c.fone = 0; c.desde = c.t; c.troca = c.t; c.toque = -9; c.aperta = c.t + APERTA_APOS; card.fone.alvo = 0;
  }

  /* a geometria da moldura: um capuz que nasce da borda do botão (a borda é o chão dele) */
  function moldura(card) {
    var b = card.btn, v = card.folga, base = b.y - v, h = card.alto * lerp(0.65, 1, card.alt.v);
    var f = card.tipo === 'site' ? card.fone.v : 0;
    var esq = b.x + (v < 0 ? 4 : 2), dir = b.x + b.w - (v < 0 ? 4 : 2);
    var fw = entre(card.alto * 0.82, 84, 112), fcx = b.x + b.w - 4 - fw / 2;
    var xl = lerp(esq, fcx - fw / 2, f), xr = lerp(dir, fcx + fw / 2, f), r = Math.min(lerp(12, 15, lim(f)), h / 2);
    return { xl: xl, xr: xr, yt: base - h, yb: base, w: xr - xl, h: h, r: r, f: lim(f), alvo: { x0: xl, y0: base - h, x1: xr, y1: base, rt: r, rb: v > 0 ? r : 0, aberto: 1 } };
  }

  /* enquanto a janela se abre, o que vai nela nasce dentro dela, do tamanho que ela tem naquele instante:
     ela cresce a partir do mini já com o conteúdo, nunca vazia */
  function abrindo(card, g) { return !E.reduzido && card.g.alvo === 1 && g < 0.995; }
  function entrarNaJanela(ctx, m, g, x, y, mini) {
    var c = forma(x, y, medidas(mini, escala()).ra, m.alvo, g, false), x0 = Math.min.apply(null, c.x), x1 = Math.max.apply(null, c.x), y0 = Math.min.apply(null, c.y), y1 = Math.max.apply(null, c.y);
    var e = Math.min(1, (x1 - x0) / m.w, (y1 - y0) / m.h);
    ctx.translate((x0 + x1) / 2, (y0 + y1) / 2); ctx.scale(e, e); ctx.translate(-(m.xl + m.w / 2), -(m.yt + m.h / 2));
  }
  /* no botão cheio, os arcos finos que viram linhas da cena não entram no botão depois que partem */
  function finosAcimaDoBotao(ctx, card, n, x, y, g, A, B, cor, esp) {
    ctx.save();
    if (card.folga > 0) { ctx.beginPath(); ctx.rect(-2000, -4000, 8000, 4000 + card.btn.y - 1.5 + 40 * (1 - suave(g * 3))); ctx.clip(); }
    finosNasLinhas(ctx, n, x, y, g, A, B, cor, esp);
    ctx.restore();
  }

  /* quem desenha cada cena se inscreve aqui (um arquivo por cena) */
  var DESENHAR = {};

  /* o relógio de cada cena: o que dispara no tempo */
  function animaCena(card, dt, mini) {
    var c = card.c, antes = c.t, i;
    c.t = Math.min(c.t + dt, fimDaCena(card) + 0.001);
    function passou(q) { return antes < q && c.t >= q; }
    if (card.tipo === 'site') {
      if (!c.manual && passou(2.05)) { c.fone = 1; c.desde = c.t; pulsar(mini, 0.8); }
      if (!c.manual && passou(3.5)) { c.toque = c.t; pulsar(mini, 0.8); }
      if (c.aperta > 0 && c.t >= c.aperta) { c.aperta = -9; c.fone = 1; c.desde = c.t; c.toque = c.t + APERTA_TOQUE; pulsar(mini, 0.8); }
      else if (c.manual && c.toque > 0 && passou(c.toque)) pulsar(mini, 0.8);
      card.fone.alvo = c.fone;
      for (i = 0; i < card.blocos.length; i++) if (c.t - c.desde >= 0.07 + i * 0.06) card.blocos[i].alvo = c.fone;
    } else if (card.tipo === 'conversa') {
      for (i = 0; i < c.msgs.length; i++) if (c.msgs[i].zero && passou(c.msgs[i].t - 0.38)) pulsar(mini, 0.7);
    } else {
      for (i = 0; i < ORC.chega.length; i++) if (passou(ORC.chega[i])) pulsar(mini, 0.6);
      if (passou(ORC.cal) || passou(ORC.vira)) pulsar(mini, 0.6);
      if (passou(ORC.faisca)) { pulsar(mini, 1); mini.carga = 1; }
      if (c.extra && passou(c.extra.t + 0.74)) { pulsar(mini, 0.9); mini.carga = 1; }
      if (c.pressa && c.t >= ORC.pronta) c.pressa = false;
    }
  }
  /* a cena já terminada, de uma vez (movimento reduzido e o quadro guardado) */
  function cenaPronta(card) {
    var c = card.c;
    if (card.tipo === 'site') { c.fone = 1; c.manual = true; c.toque = 3.5; c.troca = c.aperta = -9; fixar(card.fone, 1); card.blocos.forEach(function (b) { fixar(b, 1); }); }
    c.t = fimDaCena(card);
    if (card.tipo === 'site') c.desde = c.t - 3;   /* sem isto o momento ao lado do celular não aparece */
    if (c.extra) c.extra.t = c.extra.desde = c.t - 3;
  }
  /* o toque no desenho. Em Sites, um toque conta a história inteira: no celular, volta ao computador com outro
     negócio, que se aperta sozinho; no computador, aperta já */
  function mexer(card) {
    var c = card.c;
    if (card.tipo === 'site') {
      if (c.fone) proximoNegocio(card);
      else { c.manual = true; c.aperta = -9; c.fone = 1; c.desde = c.t; card.fone.alvo = 1; c.toque = c.t + APERTA_TOQUE; }
    } else if (card.tipo === 'conversa') {
      var tema = c.tema % 3; c.tema++; c.toque = c.t;
      c.msgs = c.msgs.filter(function (m) { return m.t <= c.t; }).slice(-5).concat([{ t: c.t + 0.3, zero: false, tema: tema }, { t: c.t + 1.05, zero: true, tema: tema }]);
    } else {
      /* tocou antes da folha ficar pronta: a história corre até lá e a linha nova entra em seguida */
      var quando = Math.max(c.t, ORC.pronta);
      c.pressa = c.t < ORC.pronta; c.toque = quando;
      c.extra = { n: c.extra ? c.extra.n + 1 : 1, desde: c.extra ? c.extra.desde : quando, t: quando };   /* o item fica; cada toque rebate o carimbo e anda o dia */
    }
  }

  M.fimDaCena = fimDaCena; M.abrindo = abrindo; M.entrarNaJanela = entrarNaJanela; M.finosAcimaDoBotao = finosAcimaDoBotao; M.DESENHAR = DESENHAR;
    M.PERGUNTAS = PERGUNTAS; M.ORC = ORC; M.VIRA_MEIO = VIRA_MEIO; M.VEZES = VEZES; M.novaCena = novaCena; M.proximoNegocio = proximoNegocio;
    M.moldura = moldura; M.animaCena = animaCena; M.cenaPronta = cenaPronta; M.mexer = mexer;
})();
