/* DESENHOS: o site de cada negócio (topo, foto, produtos, botão).
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, lim = M.lim, entre = M.entre, lerp = M.lerp, fase = M.fase, salto = M.salto, rgba = M.rgba,
    tracejar = M.tracejar, caixa = M.caixa, cheia = M.cheia, oca = M.oca, disco = M.disco, aro = M.aro, linha = M.linha;

  /* ==================== o desenho das coisas ====================
     Nada de ícone solto: cada coisa é parte do site de um negócio de verdade (o topo da loja, a foto do
     que ela faz, os produtos e o botão do que o cliente quer fazer). (x, y) é o centro, s o lado. */
  function pena(ctx, cor, a, esp) { ctx.strokeStyle = rgba(cor, a); ctx.lineWidth = esp || 1.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  /* uma forma cheia a partir de pontos em fração de s: [x, y] é reta, [cx, cy, x, y] é curva */
  function forma2(c, x, y, s, p, cor, a) {
    c.beginPath(); c.moveTo(x + p[0][0] * s, y + p[0][1] * s);
    for (var i = 1; i < p.length; i++) { var q = p[i]; if (q.length > 2) c.quadraticCurveTo(x + q[0] * s, y + q[1] * s, x + q[2] * s, y + q[3] * s); else c.lineTo(x + q[0] * s, y + q[1] * s); }
    c.closePath(); if (cor) { c.fillStyle = rgba(cor, a); c.fill(); }
  }
  function traco(c, x, y, s, p, cor, a, esp) {
    pena(c, cor, a, esp); c.beginPath(); c.moveTo(x + p[0][0] * s, y + p[0][1] * s);
    for (var i = 1; i < p.length; i++) { var q = p[i]; if (q.length > 2) c.quadraticCurveTo(x + q[0] * s, y + q[1] * s, x + q[2] * s, y + q[3] * s); else c.lineTo(x + q[0] * s, y + q[1] * s); }
    c.stroke(); c.lineCap = 'butt'; c.lineJoin = 'miter';
  }
  /* os gomos do croissant, em fração do lado: as duas pontas finas, os dois do lado e o meio (par: espelhado) */
  var GOMOS = [
    { par: true, cheio: 0.84, p: [[0.55, 0.02], [0.74, 0.14, 0.67, 0.34], [0.59, 0.5, 0.33, 0.53], [0.53, 0.4, 0.46, 0.25]] },
    { par: true, cheio: 0.77, p: [[0.2, -0.27], [0.48, -0.3, 0.62, 0.01], [0.58, 0.17, 0.43, 0.28], [0.26, 0.2, 0.14, 0.22]] },
    { par: false, cheio: 0.85, p: [[-0.27, -0.28], [0, -0.48, 0.27, -0.28], [0.25, 0.08, 0.13, 0.3], [0, 0.34, -0.13, 0.3], [-0.25, 0.08, -0.27, -0.28]] }
  ];
  /* os pontos de um gomo, do lado l (1 direita, -1 esquerda) */
  function pontosDoGomo(g, l) { return g.p.map(function (q) { var r = [], i; for (i = 0; i < q.length; i += 2) r.push(l * q[i], q[i + 1]); return r; }); }
  /* os pontos prontos uma vez, para o croissant grande do pensamento */
  function prontosDoCroissant() { var l = []; GOMOS.forEach(function (g, j) { (g.par ? [-1, 1] : [1]).forEach(function (lado) { l.push({ tom: j, p: pontosDoGomo(g, lado) }); }); }); return l; }
  var CROISSANT = prontosDoCroissant();
  var DESENHOS = {
    pao: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.5, y + s * 0.2);
      c.bezierCurveTo(x - s * 0.58, y - s * 0.18, x - s * 0.28, y - s * 0.34, x, y - s * 0.34);
      c.bezierCurveTo(x + s * 0.28, y - s * 0.34, x + s * 0.58, y - s * 0.18, x + s * 0.5, y + s * 0.2);
      c.quadraticCurveTo(x, y + s * 0.34, x - s * 0.5, y + s * 0.2); c.closePath();
      for (var i = -1; i <= 1; i++) { var px = x + i * s * 0.23; c.moveTo(px - s * 0.08, y - s * 0.02); c.quadraticCurveTo(px - s * 0.02, y - s * 0.2, px + s * 0.12, y - s * 0.21); }
      c.stroke();
    },
    /* o croissant em traço, como o bolo e a xícara: a meia-lua de gomos e as dobras entre eles */
    croissant: function (c, x, y, s) {
      c.save(); c.translate(x, y); c.rotate(-0.28); c.scale(s, s); c.lineWidth = c.lineWidth / s;
      c.beginPath(); c.moveTo(-0.48, 0.28);
      [[-0.5, 0, -0.32, -0.06], [-0.28, -0.27, -0.13, -0.23], [0, -0.4, 0.13, -0.23], [0.28, -0.27, 0.32, -0.06], [0.5, 0, 0.48, 0.28], [0.34, 0.26, 0.24, 0.15], [0, 0.31, -0.24, 0.15], [-0.34, 0.26, -0.48, 0.28]].forEach(function (q) { c.quadraticCurveTo(q[0], q[1], q[2], q[3]); });
      c.closePath();
      [-1, 1].forEach(function (l) {
        c.moveTo(l * 0.13, -0.23); c.quadraticCurveTo(l * 0.2, 0, l * 0.1, 0.21);
        c.moveTo(l * 0.32, -0.06); c.quadraticCurveTo(l * 0.31, 0.07, l * 0.24, 0.15);
      });
      c.stroke(); c.restore();
    },
    /* academia: o halter, o peso de alça, a garrafa e o tênis */
    halter: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.2, y); c.lineTo(x + s * 0.2, y); c.stroke(); c.fillStyle = c.strokeStyle;
      [-1, 1].forEach(function (l) { caixa(c, x + l * s * 0.26 - s * 0.065, y - s * 0.28, s * 0.13, s * 0.56, s * 0.04); c.fill(); caixa(c, x + l * s * 0.41 - s * 0.045, y - s * 0.16, s * 0.09, s * 0.32, s * 0.03); c.fill(); });
    },
    kettlebell: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.19, y - s * 0.02); c.bezierCurveTo(x - s * 0.3, y - s * 0.52, x + s * 0.3, y - s * 0.52, x + s * 0.19, y - s * 0.02); c.stroke();
      c.beginPath(); c.moveTo(x - s * 0.21, y - s * 0.07); c.quadraticCurveTo(x - s * 0.42, y + s * 0.12, x - s * 0.24, y + s * 0.42); c.lineTo(x + s * 0.24, y + s * 0.42); c.quadraticCurveTo(x + s * 0.42, y + s * 0.12, x + s * 0.21, y - s * 0.07); c.closePath(); c.fillStyle = c.strokeStyle; c.fill();
    },
    garrafa: function (c, x, y, s) {
      c.fillStyle = c.strokeStyle; caixa(c, x - s * 0.1, y - s * 0.46, s * 0.2, s * 0.11, s * 0.03); c.fill();
      c.beginPath(); c.moveTo(x - s * 0.09, y - s * 0.35); c.lineTo(x - s * 0.09, y - s * 0.27); c.quadraticCurveTo(x - s * 0.21, y - s * 0.22, x - s * 0.21, y - s * 0.08); c.lineTo(x - s * 0.21, y + s * 0.37); c.quadraticCurveTo(x - s * 0.21, y + s * 0.44, x - s * 0.13, y + s * 0.44); c.lineTo(x + s * 0.13, y + s * 0.44); c.quadraticCurveTo(x + s * 0.21, y + s * 0.44, x + s * 0.21, y + s * 0.37); c.lineTo(x + s * 0.21, y - s * 0.08); c.quadraticCurveTo(x + s * 0.21, y - s * 0.22, x + s * 0.09, y - s * 0.27); c.lineTo(x + s * 0.09, y - s * 0.35); c.stroke();
      caixa(c, x - s * 0.2, y + s * 0.03, s * 0.4, s * 0.18, 1); c.fill();
    },
    tenis: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.44, y + s * 0.16); c.lineTo(x - s * 0.42, y - s * 0.22); c.quadraticCurveTo(x - s * 0.24, y - s * 0.08, x - s * 0.12, y - s * 0.16); c.quadraticCurveTo(x + s * 0.1, y + s * 0.04, x + s * 0.3, y + s * 0.04); c.quadraticCurveTo(x + s * 0.48, y + s * 0.05, x + s * 0.47, y + s * 0.16); c.closePath();
      c.moveTo(x - s * 0.04, y - s * 0.08); c.lineTo(x - s * 0.13, y + s * 0.01); c.moveTo(x + s * 0.09, y - s * 0.01); c.lineTo(x, y + s * 0.08); c.stroke();
      c.fillStyle = c.strokeStyle; caixa(c, x - s * 0.46, y + s * 0.22, s * 0.94, s * 0.12, s * 0.06); c.fill();
    },
    bolo: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.44, y + s * 0.06); c.lineTo(x + s * 0.42, y - s * 0.16); c.lineTo(x + s * 0.42, y + s * 0.34); c.lineTo(x - s * 0.44, y + s * 0.34); c.closePath();
      c.moveTo(x - s * 0.44, y + s * 0.2); c.quadraticCurveTo(x - s * 0.22, y + s * 0.26, x, y + s * 0.15); c.quadraticCurveTo(x + s * 0.2, y + s * 0.06, x + s * 0.42, y + s * 0.09);
      c.moveTo(x + s * 0.3, y - s * 0.28); c.arc(x + s * 0.2, y - s * 0.22, s * 0.1, -0.5, TAU - 0.5);
      c.moveTo(x + s * 0.22, y - s * 0.32); c.quadraticCurveTo(x + s * 0.24, y - s * 0.43, x + s * 0.35, y - s * 0.44);
      c.stroke();
    },
    xicara: function (c, x, y, s, t) {
      c.beginPath(); c.moveTo(x - s * 0.34, y - s * 0.06); c.lineTo(x + s * 0.22, y - s * 0.06); c.lineTo(x + s * 0.16, y + s * 0.24); c.quadraticCurveTo(x - s * 0.06, y + s * 0.32, x - s * 0.28, y + s * 0.24); c.closePath();
      c.moveTo(x + s * 0.21, y); c.arc(x + s * 0.24, y + s * 0.08, s * 0.11, -1.45, 1.6);
      c.moveTo(x - s * 0.46, y + s * 0.38); c.lineTo(x + s * 0.36, y + s * 0.38);
      var v = Math.sin((t || 0) * 4) * s * 0.04;
      c.moveTo(x - s * 0.17, y - s * 0.16); c.quadraticCurveTo(x - s * 0.1 + v, y - s * 0.25, x - s * 0.17, y - s * 0.38);
      c.moveTo(x + s * 0.05, y - s * 0.16); c.quadraticCurveTo(x + s * 0.12 - v, y - s * 0.25, x + s * 0.05, y - s * 0.38);
      c.stroke();
    },
    pata: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.26, y + s * 0.28); c.quadraticCurveTo(x - s * 0.3, y + s * 0.04, x - s * 0.08, y); c.quadraticCurveTo(x, y - s * 0.02, x + s * 0.08, y); c.quadraticCurveTo(x + s * 0.3, y + s * 0.04, x + s * 0.26, y + s * 0.28); c.quadraticCurveTo(x + s * 0.13, y + s * 0.39, x, y + s * 0.29); c.quadraticCurveTo(x - s * 0.13, y + s * 0.39, x - s * 0.26, y + s * 0.28); c.fillStyle = c.strokeStyle; c.fill();
      [[-0.35, -0.04], [-0.15, -0.27], [0.15, -0.27], [0.35, -0.04]].forEach(function (d) { c.beginPath(); c.arc(x + d[0] * s, y + d[1] * s, s * 0.105, 0, TAU); c.fill(); });
    },
    tesoura: function (c, x, y, s) {
      c.beginPath(); c.arc(x - s * 0.27, y + s * 0.24, s * 0.13, 0, TAU); c.moveTo(x + s * 0.4, y + s * 0.24); c.arc(x + s * 0.27, y + s * 0.24, s * 0.13, 0, TAU);
      c.moveTo(x - s * 0.18, y + s * 0.14); c.lineTo(x + s * 0.3, y - s * 0.4); c.moveTo(x + s * 0.18, y + s * 0.14); c.lineTo(x - s * 0.3, y - s * 0.4); c.stroke();
    },
    /* o bigode: o sinal de barbearia que se lê até miúdo */
    bigode: function (c, x, y, s) {
      c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = c.strokeStyle;
      c.beginPath(); c.moveTo(0, -0.1);
      c.bezierCurveTo(0.1, -0.28, 0.28, -0.2, 0.31, -0.03); c.quadraticCurveTo(0.38, 0.1, 0.48, -0.12); c.bezierCurveTo(0.53, 0.17, 0.34, 0.31, 0.18, 0.24); c.quadraticCurveTo(0.06, 0.19, 0, 0.09);
      c.quadraticCurveTo(-0.06, 0.19, -0.18, 0.24); c.bezierCurveTo(-0.34, 0.31, -0.53, 0.17, -0.48, -0.12); c.quadraticCurveTo(-0.38, 0.1, -0.31, -0.03); c.bezierCurveTo(-0.28, -0.2, -0.1, -0.28, 0, -0.1);
      c.closePath(); c.fill(); c.restore();
    },
    pente: function (c, x, y, s) {
      caixa(c, x - s * 0.44, y - s * 0.22, s * 0.88, s * 0.2, s * 0.08); c.fillStyle = c.strokeStyle; c.fill();
      c.beginPath(); for (var i = 0; i < 7; i++) { var px = x - s * 0.36 + i * s * 0.12; c.moveTo(px, y - s * 0.02); c.lineTo(px, y + s * 0.3); } c.stroke();
    },
    tulipa: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.22, y - s * 0.4); c.lineTo(x - s * 0.08, y - s * 0.24); c.lineTo(x, y - s * 0.42); c.lineTo(x + s * 0.08, y - s * 0.24); c.lineTo(x + s * 0.22, y - s * 0.4); c.quadraticCurveTo(x + s * 0.28, y + s * 0.02, x, y + s * 0.02); c.quadraticCurveTo(x - s * 0.28, y + s * 0.02, x - s * 0.22, y - s * 0.4); c.closePath(); c.fillStyle = c.strokeStyle; c.fill();
      c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + s * 0.42); c.moveTo(x, y + s * 0.34); c.quadraticCurveTo(x + s * 0.3, y + s * 0.34, x + s * 0.32, y + s * 0.1); c.quadraticCurveTo(x + s * 0.08, y + s * 0.14, x, y + s * 0.34); c.stroke();
    },
    vaso: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.26, y + s * 0.1); c.lineTo(x + s * 0.26, y + s * 0.1); c.lineTo(x + s * 0.18, y + s * 0.42); c.lineTo(x - s * 0.18, y + s * 0.42); c.closePath(); c.fillStyle = c.strokeStyle; c.fill();
      [[-0.34, -0.2], [0.34, -0.24], [0.02, -0.42]].forEach(function (f) { c.beginPath(); c.moveTo(x, y + s * 0.08); c.quadraticCurveTo(x + f[0] * s * 1.1, y + s * 0.02, x + f[0] * s, y + f[1] * s); c.quadraticCurveTo(x + f[0] * s * 0.1, y + (f[1] + 0.02) * s, x, y + s * 0.08); c.stroke(); });
    },
    regador: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.18, y - s * 0.1); c.lineTo(x + s * 0.24, y - s * 0.1); c.lineTo(x + s * 0.2, y + s * 0.34); c.lineTo(x - s * 0.14, y + s * 0.34); c.closePath(); c.fillStyle = c.strokeStyle; c.fill();
      c.beginPath(); c.moveTo(x + s * 0.22, y); c.quadraticCurveTo(x + s * 0.52, y - s * 0.02, x + s * 0.22, y + s * 0.24);
      c.moveTo(x - s * 0.14, y + s * 0.18); c.lineTo(x - s * 0.44, y - s * 0.16); c.moveTo(x - s * 0.5, y - s * 0.08); c.lineTo(x - s * 0.34, y - s * 0.28);
      c.moveTo(x - s * 0.08, y - s * 0.12); c.quadraticCurveTo(x + s * 0.03, y - s * 0.38, x + s * 0.18, y - s * 0.12); c.stroke();
    },
    osso: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.24, y - s * 0.08); c.lineTo(x + s * 0.24, y - s * 0.08);
      c.arc(x + s * 0.32, y - s * 0.12, s * 0.12, 2.9, 1.3); c.arc(x + s * 0.32, y + s * 0.12, s * 0.12, -1.3, -2.9 + TAU);
      c.lineTo(x - s * 0.24, y + s * 0.08); c.arc(x - s * 0.32, y + s * 0.12, s * 0.12, -0.25, 4.45); c.arc(x - s * 0.32, y - s * 0.12, s * 0.12, 1.85, 6.5); c.closePath(); c.fillStyle = c.strokeStyle; c.fill();
    },
    coleira: function (c, x, y, s) {
      c.save(); c.translate(x, y - s * 0.12); c.scale(1, 0.52); c.beginPath(); c.arc(0, 0, s * 0.42, 0, TAU); c.restore(); c.stroke();
      c.beginPath(); c.arc(x, y + s * 0.26, s * 0.14, 0, TAU); c.fillStyle = c.strokeStyle; c.fill();
      c.beginPath(); c.moveTo(x, y + s * 0.08); c.lineTo(x, y + s * 0.14); c.moveTo(x - s * 0.1, y - s * 0.38); c.lineTo(x + s * 0.1, y - s * 0.38); c.stroke();
    },
    racao: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x - s * 0.3, y - s * 0.26); c.lineTo(x + s * 0.3, y - s * 0.26); c.lineTo(x + s * 0.34, y + s * 0.42); c.lineTo(x - s * 0.34, y + s * 0.42); c.closePath();
      c.moveTo(x - s * 0.3, y - s * 0.26); c.lineTo(x - s * 0.24, y - s * 0.42); c.lineTo(x + s * 0.24, y - s * 0.42); c.lineTo(x + s * 0.3, y - s * 0.26); c.stroke();
      DESENHOS.pata(c, x, y + s * 0.08, s * 0.5);
    },
    pino: function (c, x, y, s) {
      c.beginPath(); c.moveTo(x, y + s * 0.44); c.bezierCurveTo(x - s * 0.12, y + s * 0.22, x - s * 0.34, y + s * 0.06, x - s * 0.31, y - s * 0.16); c.arc(x, y - s * 0.14, s * 0.31, PI + 0.06, TAU - 0.06); c.bezierCurveTo(x + s * 0.34, y + s * 0.06, x + s * 0.12, y + s * 0.22, x, y + s * 0.44); c.closePath();
      c.moveTo(x + s * 0.11, y - s * 0.14); c.arc(x, y - s * 0.14, s * 0.11, 0, TAU); c.stroke();
    },
    relogio: function (c, x, y, s, t) {
      var h = t || 0;
      c.beginPath(); c.arc(x, y, s * 0.4, 0, TAU);
      c.moveTo(x, y); c.lineTo(x + Math.cos(h) * s * 0.2, y + Math.sin(h) * s * 0.2);
      c.moveTo(x, y); c.lineTo(x + Math.cos(h * 12 - PI / 2) * s * 0.29, y + Math.sin(h * 12 - PI / 2) * s * 0.29); c.stroke();
    }
  };
  /* uma peça no lugar: nome, centro, lado, cor, força e, se for o caso, o relógio dela */
  function peca(ctx, nome, x, y, s, cor, a, t, esp) {
    if (a <= 0.01 || s <= 1) return;
    pena(ctx, cor, a, esp || entre(s / 18, 1.1, 1.8));
    (typeof nome === 'function' ? nome : DESENHOS[nome])(ctx, x, y, s, t);   /* (função: a peça do catálogo do caso, js/mini-cenas-zero.js) */
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  }
  function sol(ctx, x, y, r, cor, a) { aro(ctx, x, y, r, cor, a, 1.4); for (var q = 0; q < 8; q++) { var an = q * TAU / 8; linha(ctx, x + Math.cos(an) * r * 1.6, y + Math.sin(an) * r * 1.6, x + Math.cos(an) * r * 2.2, y + Math.sin(an) * r * 2.2, cor, a, 1.2); } }
  function lua(ctx, x, y, r, cor, a) { if (a <= 0.01) return; ctx.beginPath(); ctx.arc(x, y, r, -1.15, 2.3); ctx.quadraticCurveTo(x + r * 0.45, y + r * 0.28, x + r * 0.41, y - r * 0.91); pena(ctx, cor, a, 1.4); ctx.stroke(); ctx.lineCap = 'butt'; }
  function certo(ctx, x, y, s, cor, a, esp) { traco(ctx, x, y, s, [[-0.4, 0.02], [-0.1, 0.3], [0.42, -0.28]], cor, a, esp || 2); }

  /* ---------- os topos: cada negócio tem uma silhueta própria ---------- */
  /* padaria: o toldo listrado com a barra recortada, que desce de cima (k) */
  function toldo(ctx, x, y, w, h, k, a, listras) {
    if (a <= 0.01 || k <= 0.01 || w < 6) return;
    var n = listras || Math.max(4, Math.round(w / 22)), lw = w / n, alt = h * Math.max(0, k), recorte = Math.min(lw / 2, h * 0.36);
    for (var i = 0; i < n; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * lw, y); ctx.lineTo(x + (i + 1) * lw, y); ctx.lineTo(x + (i + 1) * lw, y + alt - recorte);
      ctx.quadraticCurveTo(x + (i + 0.5) * lw, y + alt + recorte * 0.9, x + i * lw, y + alt - recorte); ctx.closePath();
      ctx.fillStyle = rgba(i % 2 ? COR.bg : COR.ac3, a); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(i % 2 ? COR.ac3 : COR.ac, a); ctx.stroke();
    }
  }
  var ESTRELA = (function () { var p = [], i; for (i = 0; i < 10; i++) { var an = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 0.46 : 1; p.push([Math.cos(an) * q, Math.sin(an) * q]); } return p; })();
  function juntarEstrela(ctx, x, y, r) { ctx.moveTo(x + ESTRELA[0][0] * r, y + ESTRELA[0][1] * r); for (var i = 1; i < ESTRELA.length; i++) ctx.lineTo(x + ESTRELA[i][0] * r, y + ESTRELA[i][1] * r); ctx.closePath(); }
  /* barbearia: o letreiro com a tesoura no meio e um poste de barbeiro em pé em cada ponta, com as listras subindo */
  function posteEmPe(ctx, x, y, w, h, a, t) {
    var tampa = Math.max(1.5, h * 0.14), y0 = y + tampa, alt = h - tampa * 2, passo = Math.max(5, w * 1.25), i;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y0, w, alt); ctx.clip();
    ctx.fillStyle = rgba(COR.bg, a); ctx.fillRect(x, y0, w, alt);
    var anda = ((t || 0) * 7) % passo;
    for (i = -2; i * passo < alt + passo * 2; i++) { var py = y0 + i * passo - anda + passo; forma2(ctx, x, py, 1, [[0, w * 0.75], [w, -w * 0.25], [w, -w * 0.25 + passo * 0.48], [0, w * 0.75 + passo * 0.48]], COR.ac, a); }
    ctx.restore();
    oca(ctx, x + 0.5, y0, w - 1, alt, 1, COR.t1, a, 1);
    cheia(ctx, x - 1, y, w + 2, tampa + 0.5, tampa * 0.6, COR.t1, a); cheia(ctx, x - 1, y + h - tampa - 0.5, w + 2, tampa + 0.5, tampa * 0.6, COR.t1, a);
  }
  function letreiro(ctx, x, y, w, h, k, a, t) {
    if (a <= 0.01 || k <= 0.01 || w < 10) return;
    var q = Math.min(1.1, k), alt = h * q, cy = y + h / 2, pw = entre(h * 0.46, 4, 10), alto = alt * 1.14, i;
    var sx = x + pw + 5, sw = w - (pw + 5) * 2, sh = alt * 0.78;
    cheia(ctx, sx, cy - sh / 2, sw, sh, Math.min(5, sh * 0.35), COR.ac3, 0.34 * a); oca(ctx, sx + 0.5, cy - sh / 2 + 0.5, sw - 1, sh - 1, Math.min(5, sh * 0.35), COR.ac, a, 1.25);
    /* a tesoura no meio, num medalhão que passa um pouco do letreiro */
    var meio = x + w / 2, r = Math.min(alt * 0.56, sw * 0.3);
    disco(ctx, meio, cy, r, COR.t1, a); peca(ctx, 'tesoura', meio, cy + r * 0.04, r * 1.55, COR.tinta, a, 0, entre(r / 6, 1.1, 2));
    /* dos dois lados do emblema, as estrelas de placa antiga. Onde não cabem, fica só o emblema: nunca risco fingindo texto */
    var livre = sw / 2 - r, raio = Math.min(sh * 0.34, 7);
    if (livre > raio * 3 + 4) {
      ctx.beginPath();
      for (i = -1; i <= 1; i += 2) {
        var longe = r + Math.min(livre * 0.42, raio * 4);
        juntarEstrela(ctx, meio + i * longe, cy, raio);
        if (livre > raio * 8) juntarEstrela(ctx, meio + i * (longe + raio * 2.5), cy, raio * 0.62);
      }
      ctx.fillStyle = rgba(COR.t1, a); ctx.fill();
    }
    posteEmPe(ctx, x + 1, cy - alto / 2, pw, alto, a, t); posteEmPe(ctx, x + w - pw - 1, cy - alto / 2, pw, alto, a, t);
  }
  function folha(ctx, x, y, r, ang, cor, a) { var dx = Math.cos(ang) * r, dy = Math.sin(ang) * r; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + dx * 0.5 - dy * 0.6, y + dy * 0.5 + dx * 0.6, x + dx, y + dy); ctx.quadraticCurveTo(x + dx * 0.5 + dy * 0.6, y + dy * 0.5 - dx * 0.6, x, y); ctx.fillStyle = rgba(cor, a); ctx.fill(); }
  function florzinha(ctx, x, y, r, cor, a) { for (var i = 0; i < 5; i++) { var an = i * TAU / 5 - 1.57; disco(ctx, x + Math.cos(an) * r * 0.62, y + Math.sin(an) * r * 0.62, r * 0.48, cor, a); } disco(ctx, x, y, r * 0.34, COR.bg, a); }
  /* floricultura: a guirlanda de folhas e flores pendurada em dois arcos */
  function guirlanda(ctx, x, y, w, h, k, a) {
    if (a <= 0.01 || k <= 0.01 || w < 10) return;
    var vaos = w > 90 ? 3 : 2, lv = w / vaos, y0 = y + h * 0.2, fundo = h * 0.78 * Math.min(1.1, k), r = entre(h * 0.34, 2.5, 8.5), i, j;
    for (i = 0; i < vaos; i++) {
      var x0 = x + i * lv;
      pena(ctx, COR.ac3, a, 1.25); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + lv / 2, y0 + fundo * 1.5, x0 + lv, y0); ctx.stroke(); ctx.lineCap = 'butt';
      for (j = 1; j < 6; j++) { var u = j / 6, px = x0 + lv * u, py = y0 + fundo * 3 * u * (1 - u); folha(ctx, px, py, r * 1.25 * k, (j % 2 ? 2.2 : 0.9) + (u - 0.5), j % 2 ? COR.ac3 : COR.ac, a); }
      florzinha(ctx, x0 + lv / 2, y0 + fundo * 0.75, r * 1.15 * k, COR.t1, a);
    }
    for (i = 0; i <= vaos; i++) florzinha(ctx, entre(x + i * lv, x + r, x + w - r), y0 + 1, r * 0.9 * k, COR.ac2, a);
  }
  /* pet shop: o varal de bandeirinhas com o osso no meio */
  function varal(ctx, x, y, w, h, k, a) {
    if (a <= 0.01 || k <= 0.01 || w < 10) return;
    var n = Math.max(5, Math.round(w / 17)), lw = w / n, alt = h * 0.82 * Math.min(1.12, k), meio = x + w / 2, larg = Math.min(w * 0.3, h * 2.1);
    for (var i = 0; i < n; i++) {
      var u = (i + 0.5) / n, cai = h * 0.22 * 4 * u * (1 - u), px = x + i * lw;
      if (Math.abs(px + lw / 2 - meio) < larg / 2 + lw * 0.3) continue;
      forma2(ctx, px, y + cai, 1, [[lw * 0.08, 0], [lw * 0.92, 0], [lw * 0.5, alt - cai * 0.5]], i % 2 ? COR.ac3 : COR.ac, a);
    }
    pena(ctx, COR.t1, a, 1); ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(meio, y + h * 0.44, x + w, y); ctx.stroke(); ctx.lineCap = 'butt';
    peca(ctx, 'osso', meio, y + h * 0.54, larg * Math.min(1.1, k), COR.t1, a, 0, 1);
  }

  /* academia: a faixa cheia, de barra recortada em pontas, com o halter no meio e as setas de ritmo */
  function placar(ctx, x, y, w, h, k, a) {
    if (a <= 0.01 || k <= 0.01 || w < 10) return;
    var alt = h * Math.min(1.1, k), n = Math.max(4, Math.round(w / 15)), lw = w / n, dente = alt * 0.24, i;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + alt - dente);
    for (i = n - 1; i >= 0; i--) { ctx.lineTo(x + (i + 0.5) * lw, y + alt); ctx.lineTo(x + i * lw, y + alt - dente); }
    ctx.closePath(); ctx.fillStyle = rgba(COR.ac, a); ctx.fill();
    var meio = x + w / 2, cy = y + (alt - dente) * 0.52, hs = Math.min((alt - dente) * 1.45, w * 0.36);
    peca(ctx, 'halter', meio, cy, hs, COR.tinta, a, 0, entre(hs / 11, 1.5, 2.5));
    var p = (alt - dente) * 0.24;
    if (w / 2 - hs / 2 > p * 5) for (i = -1; i <= 1; i += 2) [0, 1].forEach(function (j) { var px = meio + i * (hs / 2 + p * (1.9 + j * 1.7)); traco(ctx, px, cy, p, [[i * 0.5, -1], [-i * 0.5, 0], [i * 0.5, 1]], COR.tinta, a * (1 - j * 0.35), 1.5); });
  }
  /* academia: o banco com a barra carregada no suporte */
  function supino(ctx, x, y, s, a, t) {
    var sobe = Math.sin((t || 0) * 2.4) * s * 0.012, by = y - s * 0.17 + sobe;
    linha(ctx, x - s * 0.48, y + s * 0.41, x + s * 0.48, y + s * 0.41, COR.ac3, a, 2);
    [-1, 1].forEach(function (l) { linha(ctx, x + l * s * 0.2, y - s * 0.2, x + l * s * 0.2, y + s * 0.4, COR.ac2, a, Math.max(1.5, s * 0.04)); });
    cheia(ctx, x - s * 0.13, y + s * 0.12, s * 0.26, s * 0.1, s * 0.04, COR.t1, a);
    [-1, 1].forEach(function (l) { linha(ctx, x + l * s * 0.08, y + s * 0.22, x + l * s * 0.1, y + s * 0.4, COR.t1, a, Math.max(1.25, s * 0.032)); });
    linha(ctx, x - s * 0.49, by, x + s * 0.49, by, COR.t1, a, Math.max(1.5, s * 0.038));
    [-1, 1].forEach(function (l) { cheia(ctx, x + l * s * 0.32 - s * 0.05, by - s * 0.23, s * 0.1, s * 0.46, s * 0.035, COR.ac, a); cheia(ctx, x + l * s * 0.43 - s * 0.036, by - s * 0.15, s * 0.072, s * 0.3, s * 0.025, COR.ac3, a); });
  }

  /* ---------- as fotos: o que cada negócio faz ---------- */
  /* o vapor: três fios que sobem; parado, ficam desenhados */
  function vapor(ctx, x, y, s, t, a) {
    if (a <= 0.01) return;
    pena(ctx, COR.ac2, a, 1.2);
    for (var i = -1; i <= 1; i++) {
      var d = Math.sin(t * 3.2 + i * 2) * s * 0.07, px = x + i * s * 0.2;
      ctx.beginPath(); ctx.moveTo(px, y); ctx.bezierCurveTo(px + s * 0.09 + d, y - s * 0.09, px - s * 0.09 - d, y - s * 0.17, px + d * 0.5, y - s * (i ? 0.2 : 0.26)); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
  /* padaria: o pão saindo do forno de tijolo, na pá, soltando vapor */
  function forno(ctx, x, y, s, a, t) {
    var b = y + s * 0.24, i;
    function boca(r, cor) { ctx.beginPath(); ctx.moveTo(x - r, b); ctx.lineTo(x - r, b - s * 0.2); ctx.arc(x, b - s * 0.2, r, PI, TAU); ctx.lineTo(x + r, b); ctx.closePath(); ctx.fillStyle = rgba(cor, a); ctx.fill(); }
    boca(s * 0.5, COR.ac3); boca(s * 0.37, COR.bg);
    for (i = 1; i < 7; i++) { var an = PI + i * PI / 7; linha(ctx, x + Math.cos(an) * s * 0.37, b - s * 0.2 + Math.sin(an) * s * 0.37, x + Math.cos(an) * s * 0.5, b - s * 0.2 + Math.sin(an) * s * 0.5, COR.bg, a, 1.25); }
    linha(ctx, x - s * 0.5, b - s * 0.08, x - s * 0.37, b - s * 0.08, COR.bg, a, 1.25); linha(ctx, x + s * 0.37, b - s * 0.08, x + s * 0.5, b - s * 0.08, COR.bg, a, 1.25);
    for (i = -2; i <= 2; i++) { var alt = 0.17 + (i % 2 ? 0.08 : 0) + 0.04 * Math.sin((t || 0) * 9 + i * 2.1); forma2(ctx, x + i * s * 0.13, b - s * 0.1, s, [[-0.07, 0], [-0.08, -alt * 0.5, 0.01, -alt], [0, -alt * 0.45, 0.07, 0]], i % 2 ? COR.ac : COR.ac3, a); }
    traco(ctx, x, y, s, [[0.2, 0.35], [0.6, 0.45]], COR.t1, a, Math.max(1.5, s * 0.05));
    forma2(ctx, x, y, s, [[-0.42, 0.3], [-0.42, 0.24, -0.3, 0.24], [0.27, 0.24], [0.38, 0.31, 0.27, 0.38], [-0.3, 0.38], [-0.42, 0.37, -0.42, 0.3]], COR.t1, a);
    forma2(ctx, x, y, s, [[-0.34, 0.27], [-0.4, -0.04, -0.06, -0.05], [0.28, -0.04, 0.23, 0.27], [-0.06, 0.33, -0.34, 0.27]], COR.ac2, a);
    for (i = -1; i <= 1; i++) traco(ctx, x + (i * 0.155 - 0.06) * s, y, s, [[-0.045, 0.14], [-0.01, 0.025, 0.08, 0.015]], COR.tinta, a, Math.max(1, s * 0.032));
    vapor(ctx, x - s * 0.06, y - s * 0.1, s * 0.95, t || 0, a);
  }
  /* barbearia: a cadeira de barbeiro, com o apoio de cabeça e o de pés, e o poste girando na parede (no balão, só a cadeira) */
  function cadeira(ctx, x, y, s, a, t, semPoste) {
    var px = x - s * 0.5, i;
    if (!semPoste) {
      ctx.save(); ctx.beginPath(); ctx.rect(px, y - s * 0.34, s * 0.12, s * 0.4); ctx.clip();
      for (i = -2; i < 6; i++) { var sy = y - s * 0.34 + i * s * 0.13 + (((t || 0) * 0.16) % 0.13) * s; forma2(ctx, px, sy, s, [[0, 0.08], [0.12, 0], [0.12, 0.06], [0, 0.14]], i % 2 ? COR.ac : COR.ac3, a); }
      ctx.restore();
      oca(ctx, px, y - s * 0.34, s * 0.12, s * 0.4, 0.5, COR.t1, a, 1);
      cheia(ctx, px - s * 0.025, y - s * 0.4, s * 0.17, s * 0.06, 2, COR.t1, a); cheia(ctx, px - s * 0.025, y + s * 0.06, s * 0.17, s * 0.06, 2, COR.t1, a);
    }
    x += semPoste ? s * 0.02 : s * 0.1;
    ctx.save(); ctx.translate(x, y + s * 0.43); ctx.scale(1, 0.24); ctx.beginPath(); ctx.arc(0, 0, s * 0.27, 0, TAU); ctx.restore(); ctx.fillStyle = rgba(COR.ac3, a); ctx.fill();
    cheia(ctx, x - s * 0.055, y + s * 0.16, s * 0.11, s * 0.26, 1, COR.ac2, a);
    traco(ctx, x, y, s, [[0.05, 0.31], [0.21, 0.35]], COR.ac2, a, Math.max(1, s * 0.035)); disco(ctx, x + s * 0.23, y + s * 0.355, s * 0.035, COR.t1, a);
    forma2(ctx, x, y, s, [[0.08, 0.06], [0.2, -0.34], [0.23, -0.4, 0.31, -0.37], [0.38, -0.34, 0.36, -0.28], [0.24, 0.12]], COR.t1, a);
    forma2(ctx, x, y, s, [[-0.27, 0.04], [0.2, 0.04], [0.27, 0.05, 0.26, 0.13], [0.25, 0.19, 0.18, 0.19], [-0.24, 0.19], [-0.31, 0.18, -0.3, 0.1], [-0.3, 0.05, -0.27, 0.04]], COR.t1, a);
    linha(ctx, x - s * 0.25, y + s * 0.125, x + s * 0.2, y + s * 0.125, COR.ac3, a, 1);
    forma2(ctx, x, y, s, [[0.22, -0.5], [0.4, -0.45], [0.43, -0.43, 0.41, -0.38], [0.39, -0.35, 0.36, -0.36], [0.2, -0.41], [0.17, -0.43, 0.18, -0.47], [0.19, -0.51, 0.22, -0.5]], COR.ac, a);
    traco(ctx, x, y, s, [[-0.17, 0.04], [-0.17, -0.09]], COR.ac2, a, Math.max(1.5, s * 0.04));
    traco(ctx, x, y, s, [[-0.23, -0.1], [0.13, -0.1]], COR.ac, a, Math.max(2, s * 0.065));
    traco(ctx, x, y, s, [[-0.26, 0.17], [-0.39, 0.35]], COR.ac2, a, Math.max(1.5, s * 0.045));
    traco(ctx, x, y, s, [[-0.47, 0.36], [-0.31, 0.36]], COR.ac, a, Math.max(2, s * 0.06));
  }
  function tulipaCheia(ctx, x, y, s, cor, a) { forma2(ctx, x, y, s, [[-0.1, -0.1], [-0.04, -0.03], [0, -0.12], [0.04, -0.03], [0.1, -0.1], [0.13, 0.09, 0, 0.09], [-0.13, 0.09, -0.1, -0.1]], cor, a); }
  /* floricultura: o buquê embrulhado, com o laço */
  function buque(ctx, x, y, s, a, t) {
    var v = Math.sin((t || 0) * 2.2) * 0.012;
    /* três tulipas grandes e nada redondo com miolo escuro: duas margaridas lado a lado viravam um par de olhos */
    [[-0.27, -0.22], [0.01, -0.33], [0.28, -0.2]].forEach(function (p) { traco(ctx, x, y, s, [[0, 0.2], [p[0] + v, p[1]]], COR.ac3, a, Math.max(1.25, s * 0.028)); });
    folha(ctx, x - s * 0.12, y + s * 0.04, s * 0.34, 3.75, COR.ac3, a); folha(ctx, x + s * 0.12, y + s * 0.04, s * 0.35, -0.62, COR.ac3, a); folha(ctx, x, y - s * 0.01, s * 0.2, -1.95, COR.ac3, a);
    tulipaCheia(ctx, x + (-0.27 + v) * s, y - s * 0.23, s * 1.18, COR.ac, a); tulipaCheia(ctx, x + (0.01 + v) * s, y - s * 0.34, s * 1.3, COR.t1, a); tulipaCheia(ctx, x + (0.28 + v) * s, y - s * 0.2, s * 1.14, COR.ac2, a);
    forma2(ctx, x, y, s, [[-0.37, -0.07], [-0.12, 0.05, 0.05, 0.03], [0.2, 0.02, 0.4, -0.08], [0.07, 0.47], [-0.07, 0.47]], COR.ac2, a);
    forma2(ctx, x, y, s, [[-0.37, -0.07], [-0.14, 0.08, 0.11, 0.2], [-0.02, 0.47], [-0.07, 0.47]], COR.ac3, a);
    forma2(ctx, x, y, s, [[0, 0.24], [-0.22, 0.1, -0.2, 0.25], [-0.18, 0.36, 0, 0.24]], COR.t1, a); forma2(ctx, x, y, s, [[0, 0.24], [0.22, 0.1, 0.2, 0.25], [0.18, 0.36, 0, 0.24]], COR.t1, a);
    traco(ctx, x, y, s, [[0, 0.25], [-0.04, 0.34, -0.15, 0.42]], COR.t1, a, 1.5); traco(ctx, x, y, s, [[0, 0.25], [0.06, 0.34, 0.17, 0.4]], COR.t1, a, 1.5);
    disco(ctx, x, y + s * 0.245, s * 0.035, COR.ac, a);
  }
  /* a cabeça do cachorro em perfil: focinho, nariz, boca e a orelha caída (sem olhos) */
  function cachorro(ctx, x, y, s, a) {
    forma2(ctx, x, y, s, [[-0.17, 0.04], [-0.13, -0.08, -0.2, -0.13], [-0.32, -0.125], [-0.43, -0.13, -0.46, -0.19], [-0.475, -0.28, -0.39, -0.29], [-0.26, -0.3], [-0.2, -0.31, -0.19, -0.37], [-0.15, -0.49, -0.01, -0.47], [0.11, -0.45, 0.09, -0.3], [0.06, -0.14, 0.09, 0.04]], COR.t1, a);
    disco(ctx, x - s * 0.437, y - s * 0.252, s * 0.05, COR.tinta, a);
    traco(ctx, x, y, s, [[-0.43, -0.172], [-0.34, -0.135, -0.25, -0.19]], COR.tinta, a, Math.max(1, s * 0.028));
    forma2(ctx, x, y, s, [[-0.07, -0.43], [0.07, -0.49, 0.14, -0.37], [0.25, -0.23, 0.22, -0.14], [0.18, -0.05, 0.1, -0.1], [0.03, -0.16, 0.01, -0.27], [-0.01, -0.37, -0.07, -0.43]], COR.ac3, a);
    ctx.lineWidth = Math.max(1, s * 0.022); ctx.strokeStyle = rgba(COR.bg, a); ctx.stroke(); ctx.lineWidth = 1;
  }
  /* pet shop: o cachorro saindo da espuma, na banheira, debaixo do chuveiro */
  function banho(ctx, x, y, s, a, t) {
    t = t || 0;
    var i;
    traco(ctx, x, y, s, [[0.47, 0.06], [0.47, -0.36], [0.47, -0.44, 0.32, -0.43]], COR.ac2, a, Math.max(1.25, s * 0.035));
    forma2(ctx, x, y, s, [[0.22, -0.34], [0.23, -0.45, 0.32, -0.44], [0.41, -0.44, 0.41, -0.34]], COR.t1, a);
    for (i = 0; i < 4; i++) { var u = (t * 1.3 + i * 0.27) % 1, gx = x + s * (0.23 + i * 0.058 - u * 0.04), gy = y + s * (-0.3 + u * 0.2); linha(ctx, gx, gy, gx - s * 0.008, gy + s * 0.05, COR.ac2, a * (1 - u * 0.5), 1.25); }
    cachorro(ctx, x, y + Math.sin(t * 3) * s * 0.008, s, a);
    [[-0.34, 0.03, 0.09], [-0.19, 0.03, 0.11], [-0.03, 0.0, 0.11], [0.14, -0.01, 0.12], [0.29, 0.01, 0.1], [0.4, 0.04, 0.07]].forEach(function (b) { disco(ctx, x + b[0] * s, y + b[1] * s, b[2] * s, COR.ac2, a); aro(ctx, x + b[0] * s, y + b[1] * s, b[2] * s, COR.bg, a * 0.55, 1); });
    for (i = 0; i < 3; i++) { var v = (t * 0.4 + i * 0.37) % 1; aro(ctx, x + s * (0.17 + i * 0.08 + Math.sin(v * 6 + i) * 0.025), y + s * (-0.15 - v * 0.14), s * (0.024 + i * 0.007), COR.t1, a * (1 - v), 1); }
    forma2(ctx, x, y, s, [[-0.47, 0.08], [0.47, 0.08], [0.45, 0.35, 0.22, 0.36], [-0.22, 0.36], [-0.45, 0.35, -0.47, 0.08]], COR.ac3, a);
    cheia(ctx, x - s * 0.52, y + s * 0.035, s * 1.04, s * 0.085, s * 0.04, COR.t1, a);
    forma2(ctx, x, y, s, [[-0.31, 0.35], [-0.2, 0.35], [-0.23, 0.46, -0.33, 0.46], [-0.27, 0.41, -0.31, 0.35]], COR.t1, a); forma2(ctx, x, y, s, [[0.31, 0.35], [0.2, 0.35], [0.23, 0.46, 0.33, 0.46], [0.27, 0.41, 0.31, 0.35]], COR.t1, a);
  }
  /* o pão do balão: grande, com os três cortes e o vapor */
  function paoCheio(ctx, x, y, s, a, t) {
    forma2(ctx, x, y, s, [[-0.46, 0.34], [-0.6, -0.02, -0.28, -0.13], [0, -0.22, 0.28, -0.13], [0.6, -0.02, 0.46, 0.34], [0, 0.41, -0.46, 0.34]], COR.ac2, a);
    for (var i = -1; i <= 1; i++) traco(ctx, x + i * s * 0.25 - s * 0.02, y, s, [[-0.07, 0.15], [-0.04, -0.04, 0.1, -0.05]], COR.tinta, a, Math.max(2, s * 0.075));
    vapor(ctx, x, y - s * 0.21, s * 1.05, t || 0, a);
  }

  /* ---------- os botões: o que o cliente de cada negócio quer fazer, em desenho ---------- */
  function caminhoAte(ctx, x0, x1, ym, h, a) { pena(ctx, COR.tinta, a, 1.5); tracejar(ctx, [3, 4]); ctx.beginPath(); ctx.moveTo(x0, ym); ctx.bezierCurveTo(lerp(x0, x1, 0.35), ym - h * 0.3, lerp(x0, x1, 0.65), ym + h * 0.3, x1, ym); ctx.stroke(); tracejar(ctx, []); ctx.lineCap = 'butt'; }
  function furgao(ctx, x, y, s, a, cor, fundo) {
    cheia(ctx, x - s * 0.6, y - s * 0.42, s * 0.78, s * 0.64, s * 0.08, cor, a);
    forma2(ctx, x, y, s, [[0.22, -0.2], [0.42, -0.2], [0.6, 0.02], [0.6, 0.22], [0.22, 0.22]], cor, a);
    forma2(ctx, x, y, s, [[0.28, -0.12], [0.39, -0.12], [0.5, 0.03], [0.28, 0.03]], fundo, a);
    [-0.34, 0.34].forEach(function (d) { disco(ctx, x + d * s, y + s * 0.24, s * 0.15, cor, a); aro(ctx, x + d * s, y + s * 0.24, s * 0.15, fundo, a, 1.25); disco(ctx, x + d * s, y + s * 0.24, s * 0.05, fundo, a); });
    peca(ctx, 'tulipa', x - s * 0.21, y - s * 0.11, s * 0.5, fundo, a, 0, 1);
  }
  /* o buquê em uma cor só, para caber no botão, e a seta do caminho dele */
  function buqueDeBotao(ctx, x, y, s, a) {
    forma2(ctx, x, y, s, [[-0.32, -0.04], [0.32, -0.04], [0.04, 0.48], [-0.04, 0.48]], COR.tinta, a);
    tulipaCheia(ctx, x - s * 0.29, y - s * 0.22, s * 1.35, COR.tinta, a); tulipaCheia(ctx, x, y - s * 0.34, s * 1.35, COR.tinta, a); tulipaCheia(ctx, x + s * 0.29, y - s * 0.22, s * 1.35, COR.tinta, a);
  }
  function seta(ctx, x0, x1, y, p, cor, a) { linha(ctx, x0, y, x1 - 1, y, cor, a, 2); pena(ctx, cor, a, 2); ctx.beginPath(); ctx.moveTo(x1 - p, y - p); ctx.lineTo(x1, y); ctx.lineTo(x1 - p, y + p); ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; }
  function folhinha(ctx, x, y, s, cor, a, fundo) {
    cheia(ctx, x - s * 0.42, y - s * 0.36, s * 0.84, s * 0.76, s * 0.12, cor, a);
    linha(ctx, x - s * 0.36, y - s * 0.12, x + s * 0.36, y - s * 0.12, fundo, a, 1);
    linha(ctx, x - s * 0.2, y - s * 0.46, x - s * 0.2, y - s * 0.28, cor, a, 1.5); linha(ctx, x + s * 0.2, y - s * 0.46, x + s * 0.2, y - s * 0.28, cor, a, 1.5);
    certo(ctx, x, y + s * 0.13, s * 0.44, fundo, a, 1.5);
  }
  var ACOES = {
    caminho: function (ctx, x, y, w, h, a, s) { var largo = w > 62; peca(ctx, 'pino', largo ? x + w * 0.19 : x + w / 2, y + h / 2, s, COR.tinta, a, 0, 1.6); if (largo) { caminhoAte(ctx, x + w * 0.31, x + w * 0.68, y + h / 2, h, a); toldo(ctx, x + w * 0.72, y + h * 0.2, w * 0.18, h * 0.3, 1, a, 3); oca(ctx, x + w * 0.745, y + h * 0.5, w * 0.13, h * 0.32, 0.5, COR.tinta, a, 1.25); } },
    /* a agenda e os horários dela: a hora (relógio), o marcado (tesoura) e a cadeira livre. Nenhuma casa vazia */
    hora: function (ctx, x, y, w, h, a, s) {
      var largo = w > 62, tres = w >= 108, cy = y + h / 2;
      folhinha(ctx, largo ? x + w * 0.17 : x + w / 2, cy, s, COR.tinta, a, COR.ac);
      if (!largo) return;
      var bw = w * (tres ? 0.19 : 0.27), bh = Math.min(h * 0.82, h - 3), x0 = x + w * (tres ? 0.33 : 0.36), passo = bw + w * (tres ? 0.025 : 0.04), lado = Math.min(bw - 2, bh - 1);
      var casas = tres ? ['hora', 'marcado', 'livre'] : ['marcado', 'livre'];
      casas.forEach(function (q, i) {
        var bx = x0 + i * passo, cx = bx + bw / 2;
        if (q === 'marcado') { cheia(ctx, bx, cy - bh / 2, bw, bh, 3, COR.tinta, a); peca(ctx, 'tesoura', cx, cy, lado * 0.92, COR.ac, a, 0, 1.25); return; }
        oca(ctx, bx + 0.5, cy - bh / 2 + 0.5, bw - 1, bh - 1, 3, COR.tinta, a, 1);
        if (q === 'hora') { var rr = lado * 0.38; pena(ctx, COR.tinta, a, 1.4); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.moveTo(cx, cy - rr * 0.62); ctx.lineTo(cx, cy); ctx.lineTo(cx + rr * 0.55, cy); ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; }
        else cadeirinha(ctx, cx + lado * 0.04, cy, lado, COR.tinta, a);
      });
    },
    entrega: function (ctx, x, y, w, h, a, s) { var largo = w > 62; furgao(ctx, largo ? x + w * 0.72 : x + w / 2, y + h * 0.47, Math.min(s * 1.05, w * 0.6), a, COR.tinta, COR.ac); if (largo) { buqueDeBotao(ctx, x + w * 0.2, y + h / 2, Math.min(h * 0.9, 22), a); seta(ctx, x + w * 0.35, x + w * 0.52, y + h / 2, Math.min(h * 0.2, 4), COR.tinta, a); } },
    banhoMarcado: function (ctx, x, y, w, h, a, s) { var largo = w > 62; peca(ctx, 'pata', largo ? x + w * 0.22 : x + w / 2, y + h / 2, s * 1.05, COR.tinta, a, 0, 1); if (largo) { folhinha(ctx, x + w * 0.72, y + h / 2, s, COR.tinta, a, COR.ac); caminhoAte(ctx, x + w * 0.36, x + w * 0.58, y + h / 2, h * 0.6, a); } },
    treino: function (ctx, x, y, w, h, a, s) { var largo = w > 62; peca(ctx, 'halter', largo ? x + w * 0.22 : x + w / 2, y + h / 2, s * 1.25, COR.tinta, a, 0, 2); if (largo) { seta(ctx, x + w * 0.4, x + w * 0.57, y + h / 2, Math.min(h * 0.2, 4), COR.tinta, a); folhinha(ctx, x + w * 0.76, y + h / 2, s, COR.tinta, a, COR.ac); } }
  };

  /* ---------- os negócios e o site de cada um: quatro nas cenas; a academia só ocupa a 4a vaga da onda no computador ---------- */
  var NEG = [
    { id: 'padaria', topo: toldo, foto: forno, itens: ['croissant', 'bolo', 'xicara'], marca: 'pao', acao: 'caminho' },
    { id: 'barbearia', topo: letreiro, foto: cadeira, itens: ['bigode', 'tesoura', 'pente'], marca: 'tesoura', acao: 'hora' },
    { id: 'flores', topo: guirlanda, foto: buque, itens: ['tulipa', 'vaso', 'regador'], marca: 'tulipa', acao: 'entrega' },
    { id: 'pet', topo: varal, foto: banho, itens: ['coleira', 'racao', 'osso'], marca: 'pata', acao: 'banhoMarcado' },
    { id: 'academia', topo: placar, foto: supino, itens: ['kettlebell', 'garrafa', 'tenis'], marca: 'halter', acao: 'treino' }
  ];
  var NAS_CENAS = 4;   /* os negócios do balão, das cenas e da carga */
  function topoDo(ctx, N, x, y, w, h, k, a, t, listras) { if (N.topo === toldo) toldo(ctx, x, y, w, h, k, a, listras); else N.topo(ctx, x, y, w, h, k, a, t); }
  /* a foto na moldura dela */
  function foto(ctx, N, x, y, w, h, k, a, t, borda) {
    if (a <= 0.01 || w < 8 || h < 8) return;
    var recorta = k < 1;   /* recortar é caro de pintar: só enquanto a foto entra e passa um pouco do tamanho */
    if (recorta) { ctx.save(); caixa(ctx, x, y, w, h, 5); ctx.clip(); }
    cheia(ctx, x, y, w, h, 5, COR.ac3, 0.13 * a);
    var s = Math.min(w * 0.83, h * 1.0) * salto(k, 0, 1);
    if (s > 3) N.foto(ctx, x + w / 2, y + h * 0.515, s, a, t);
    if (recorta) ctx.restore();
    if (borda !== false) oca(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 5, COR.ac, a, 1.25);
  }
  /* um produto na vitrine do site */
  function produto(ctx, N, j, x, y, w, h, k, a, t) {
    if (a <= 0.01 || w < 5) return;
    cheia(ctx, x, y, w, h, 4, COR.ac3, 0.24 * a);
    var s = Math.min(w * 0.86, h * 0.94) * Math.max(0, k);
    peca(ctx, N.itens[j], x + w / 2, y + h / 2, s, COR.t1, a, t, entre(s / 17, 1, 1.8));
  }
  function produtos(ctx, N, x, y, w, h, k, a, t) { var g = Math.max(2, w * 0.035), lw = (w - g * 2) / 3; for (var j = 0; j < 3; j++) produto(ctx, N, j, x + j * (lw + g), y, lw, h, salto(k, j * 0.16, 0.6), a * lim(k * 3 - j * 0.4), t); }
  /* o botão do site, com o desenho da ação daquele negócio */
  function botaoDoSite(ctx, N, x, y, w, h, a, branco) {
    if (a <= 0.01 || w < 8 || h < 4) return;
    cheia(ctx, x, y, w, h, Math.min(4, h / 2), branco ? COR.t1 : COR.ac, a);
    (typeof N.acao === 'function' ? N.acao : ACOES[N.acao])(ctx, x, y, w, h, a, Math.min(h * 0.92, 21));
  }
  /* os lugares das 4 partes (0 topo, 1 foto, 2 produtos, 3 botão) em fração do miolo: tela larga ou celular */
  var LUGAR = {
    tela: [[0, 0, 1, 0.2], [0.6, 0.27, 0.4, 0.73], [0, 0.27, 0.565, 0.4], [0, 0.73, 0.565, 0.27]],
    fone: [[0, 0, 1, 0.15], [0, 0.18, 1, 0.43], [0, 0.64, 1, 0.19], [0, 0.855, 1, 0.145]]
  };
  function parte(ctx, N, i, x, y, w, h, k, a, t, branco) {
    if (a <= 0.01 || k <= 0.01) return;
    if (i === 0) topoDo(ctx, N, x, y, w, h, salto(k, 0, 1), a * lim(k * 3), t, w < 60 ? 5 : 0);
    else if (i === 1) foto(ctx, N, x, y, w, h, k, a * lim(k * 2.5), t);
    else if (i === 2) produtos(ctx, N, x, y, w, h, k, a, t);
    else botaoDoSite(ctx, N, x + w * (1 - lim(salto(k, 0, 1))) / 2, y, w * Math.min(1, salto(k, 0, 1)), h, a * lim(k * 3), branco);
  }
  /* o miolo de uma janela (computador) ou de um celular */
  function miolo(x, y, w, h, fone) { var p = fone ? Math.max(3, w * 0.065) : 8, topo = fone ? Math.max(6, h * 0.085) : 16; return [x + p, y + topo, w - p * 2, h - topo - p]; }
  function chrome(ctx, x, y, w, h, fone, a) {
    if (fone) linha(ctx, x + w * 0.4, y + Math.max(3, h * 0.042), x + w * 0.6, y + Math.max(3, h * 0.042), COR.ac, a, 1.5);
    else { for (var d = 0; d < 3; d++) disco(ctx, x + 10 + d * 7, y + 8.5, 1.8, COR.ac, a); linha(ctx, x + 38, y + 8.5, x + Math.min(w - 12, 38 + w * 0.34), y + 8.5, COR.ac3, a, 3.5); }
  }
  /* o site inteiro de um negócio se montando (p de 0 a 1): a janela, depois topo, foto, produtos e botão */
  function siteInteiro(ctx, N, x, y, w, h, fone, p, a, t, moldura, branco) {
    if (a <= 0.01 || p <= 0.01) return;
    var m = miolo(x, y, w, h, fone), L = LUGAR[fone ? 'fone' : 'tela'], k = 1, i;
    function uma(i, v, desce) { var r2 = L[i]; parte(ctx, N, i, m[0] + r2[0] * m[2], m[1] + r2[1] * m[3] + desce, r2[2] * m[2], r2[3] * m[3], v, a, t, branco); }
    if (moldura) {
      /* a moldura nasce já com o topo e a foto dentro: nunca aparece vazia */
      k = salto(p, 0, 0.3);
      var ww = w * k, hh = h * k, xx = x + (w - ww) / 2, yy = y + (h - hh) / 2, r = fone ? Math.min(11, ww * 0.16) : 10;
      cheia(ctx, xx, yy, ww, hh, r, COR.bg, a); oca(ctx, xx, yy, ww, hh, r, COR.t1, a, fone ? 1.5 : 1.75);
      if (k < 0.05) return;
      ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.scale(k, k); ctx.translate(-x - w / 2, -y - h / 2);
      uma(0, 1, 0); uma(1, 1, 0); chrome(ctx, x, y, w, h, fone, a);
      ctx.restore();
      if (k < 0.98) return;
      for (i = 2; i < 4; i++) { var v2 = fase(p, 0.14 + i * 0.15, 0.4); uma(i, v2, (1 - v2) * 7); }
      return;
    }
    chrome(ctx, x, y, w, h, fone, a * lim(p * 4));
    for (i = 0; i < 4; i++) { var v = fase(p, 0.14 + i * 0.15, 0.4); uma(i, v, (1 - v) * (i ? 7 : 0)); }
  }

  /* a cadeira de barbeiro em miniatura, de lado e cheia: apoio de cabeça, encosto, assento, braço, coluna, base e pés.
     Os pedaços são um desenho só (uma pintura por quadro), todos no mesmo sentido para se somarem */
  var CADEIRA = (function () {
    function r(x0, y0, x1, y1) { return [x0, y0, x1, y0, x1, y1, x0, y1]; }
    return [[0.364, -0.217, 0.254, 0.093, 0.066, 0.027, 0.176, -0.283], [0.245, -0.508, 0.435, -0.458, 0.405, -0.342, 0.215, -0.392], r(-0.33, 0.01, 0.25, 0.2),
      r(-0.25, -0.18, 0.07, -0.1), r(-0.25, -0.12, -0.17, 0.02), r(-0.09, 0.18, 0.06, 0.4), r(-0.29, 0.37, 0.26, 0.49), [-0.356, 0.098, -0.284, 0.142, -0.394, 0.322, -0.466, 0.278], r(-0.54, 0.26, -0.41, 0.34)]
      .map(function (p) {
        var area = 0, i, n = p.length, volta = [];
        for (i = 0; i < n; i += 2) area += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1];
        if (area >= 0) return p;
        for (i = n - 2; i >= 0; i -= 2) volta.push(p[i], p[i + 1]);
        return volta;
      });
  })();
  function cadeirinha(ctx, x, y, s, cor, a) {
    if (a <= 0.01) return;
    ctx.beginPath();
    for (var i = 0; i < CADEIRA.length; i++) { var p = CADEIRA[i]; ctx.moveTo(x + p[0] * s, y + p[1] * s); for (var j = 2; j < p.length; j += 2) ctx.lineTo(x + p[j] * s, y + p[j + 1] * s); ctx.closePath(); }
    ctx.fillStyle = rgba(cor, a); ctx.fill();
  }

  M.forma2 = forma2; M.peca = peca; M.certo = certo; M.toldo = toldo; M.buque = buque; M.banho = banho; M.furgao = furgao; M.NEG = NEG;
    M.LUGAR = LUGAR; M.parte = parte; M.cadeirinha = cadeirinha; M.pena = pena; M.sol = sol; M.lua = lua; M.ACOES = ACOES; M.foto = foto;
    M.botaoDoSite = botaoDoSite; M.CROISSANT = CROISSANT; M.miolo = miolo; M.chrome = chrome;
})();
