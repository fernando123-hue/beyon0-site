/* TRAÇOS: contas, molas, contornos e o preparo do canvas. É o primeiro a chegar: cria window.BZMiniCenas.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var B = window.BEYON;
  var M = window.BZMiniCenas = window.BZMiniCenas || { tipos: {} };

  var TAU = Math.PI * 2, PI = Math.PI;
  var COR = { ac: '73,229,221', ac2: '166,244,239', ac3: '28,181,185', t1: '242,244,244', t3: '133,140,140', st: '101,108,108', bg: '0,0,0', s1: '11,12,13', tinta: '3,32,30' };   /* s1: o fundo do cartão */
  var MARGEM = 10;                        /* px da borda direita até o centro dele */
  var FOLEGO = { periodo: 7, inspira: 0.42 };
  var PISCA = { cada: [4, 7], dura: 0.18, duraMiudo: 0.3 };   /* no pontinho a piscada fecha mais tempo, para ser vista */
  var VAO_MIN = 140;                      /* px livres na vertical: com menos que isso o mini não abre, para não cobrir conteúdo */

  /* o que muda em tempo de execução, para todos os pedaços lerem o mesmo valor */
  var E = { leve: false, fraco: false, reduzido: !!B.reduced };

  /* ---------- a versão leve: tela estreita, pouca memória ou economia de dados ---------- */
  var nav = window.navigator || {}, conexao = nav.connection || {};
  var forcarLeve = /[?&]leve\b/.test(location.search) || (!!nav.deviceMemory && nav.deviceMemory <= 2) || !!conexao.saveData;
  function decidirLeve() { E.leve = forcarLeve || E.fraco || window.innerWidth < 360; }
  decidirLeve();
  function escala() { return E.leve ? 0.58 : 0.7; }       /* o tamanho do mini no celular (js/mini.js usa 0,7) */
  function agora() { return window.performance && performance.now ? performance.now() : Date.now(); }

  /* ---------- contas ---------- */
  function lim(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function entre(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function suave(x) { x = lim(x); return x * x * (3 - 2 * x); }
  function saida(k) { k = lim(k); return 1 - Math.pow(1 - k, 3); }
  function senoide(k) { return 0.5 - 0.5 * Math.cos(PI * lim(k)); }
  function fase(t, de, dura) { return saida((t - de) / dura); }
  /* aparece passando um pouco do ponto e assentando (peça que encaixa) */
  function salto(t, de, dura) { var k = lim((t - de) / (dura || 0.34)); return k <= 0 ? 0 : 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2); }
  function acaso(a, b) { return a + Math.random() * (b - a); }
  function resto(v) { v = v % 1; return v < 0 ? v + 1 : v; }
  function rgba(c, a) { return 'rgba(' + B.tom(c) + ',' + lim(a).toFixed(3) + ')'; }
  function folegoEm(t) {
    var x = (t / FOLEGO.periodo) % 1;
    return x < FOLEGO.inspira ? suave(x / FOLEGO.inspira) : 1 - suave((x - FOLEGO.inspira) / (1 - FOLEGO.inspira));
  }
  /* a mola: z = 1 assenta sem passar do ponto; abaixo disso passa um pouco e volta */
  function mola(v, k, z) { return { v: v, vel: 0, alvo: v, k: k, z: z, c: 2 * Math.sqrt(k) * z }; }
  function rigidez(m, k, z) { if (m.k !== k || m.z !== z) { m.k = k; m.z = z; m.c = 2 * Math.sqrt(k) * z; } }
  function andar(m, dt) {
    if (m.v === m.alvo && m.vel === 0) return false;
    var n = Math.ceil(dt / 0.008), h = dt / n;
    for (var i = 0; i < n; i++) { m.vel += (m.k * (m.alvo - m.v) - m.c * m.vel) * h; m.v += m.vel * h; }
    if (Math.abs(m.alvo - m.v) < 0.0008 && Math.abs(m.vel) < 0.008) { m.v = m.alvo; m.vel = 0; }
    return true;
  }
  function fixar(m, v) { m.v = m.alvo = v; m.vel = 0; }

  /* ---------- traços ---------- */
  function caminho() { return { x: [], y: [], l: [] }; }
  function ate(c, x, y) {
    var n = c.x.length;
    c.l.push(n ? c.l[n - 1] + Math.hypot(x - c.x[n - 1], y - c.y[n - 1]) : 0);
    c.x.push(x); c.y.push(y); return c;
  }
  function curvar(c, cx, cy, r, a0, a1, n) { n = n || 8; for (var i = 0; i <= n; i++) { var a = lerp(a0, a1, i / n); ate(c, cx + Math.cos(a) * r, cy + Math.sin(a) * r); } return c; }
  function quina(c, x0, y0, qx, qy, x1, y1) { for (var i = 0; i <= 8; i++) { var k = i / 8, m = 1 - k; ate(c, m * m * x0 + 2 * m * k * qx + k * k * x1, m * m * y0 + 2 * m * k * qy + k * k * y1); } return c; }
  function total(c) { return c.l[c.l.length - 1]; }
  function ponto(c, d) {
    var i = 1, f = c.l.length - 1;
    while (i < f) { var meio = (i + f) >> 1; if (c.l[meio] < d) i = meio + 1; else f = meio; }
    var vao = c.l[i] - c.l[i - 1], k = vao > 0 ? lim((d - c.l[i - 1]) / vao) : 0;
    return [lerp(c.x[i - 1], c.x[i], k), lerp(c.y[i - 1], c.y[i], k)];
  }
  function amostras() { return E.leve ? 28 : 40; }
  function fatia(c, de, fim, m) { var p = [], T = total(c); m = m || amostras(); for (var i = 0; i < m; i++) p.push(ponto(c, T * lerp(de, fim, i / (m - 1)))); return p; }
  function arcoPts(cx, cy, r, a0, a1, m) { var p = []; m = m || amostras(); for (var i = 0; i < m; i++) { var a = lerp(a0, a1, i / (m - 1)); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return p; }
  /* de A para B; o atraso faz a ponta chegar depois, como um chicote que se desenrola */
  function tecer(A, B, g, atraso) {
    var p = [], m = A.length;
    for (var i = 0; i < m; i++) { var u = i / (m - 1), e = suave(g * (1 + atraso) - atraso * Math.abs(u - 0.5) * 2), q = B[Math.round(u * (B.length - 1))]; p.push([lerp(A[i][0], q[0], e), lerp(A[i][1], q[1], e)]); }
    return p;
  }
  function riscar(ctx, p, esp, cor, a) {
    if (a <= 0.01) return;
    ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
    for (var i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.lineWidth = esp; ctx.strokeStyle = rgba(cor, a); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineCap = 'butt';
  }
  function tracejar(ctx, v) { if (ctx.setLineDash) ctx.setLineDash(v); }
  function tracar(ctx, c) { ctx.beginPath(); ctx.moveTo(c.x[0], c.y[0]); for (var i = 1; i < c.x.length; i++) ctx.lineTo(c.x[i], c.y[i]); }
  /* a luz que corre por um contorno */
  function correndo(ctx, c, onde, comp, esp, cor, a) {
    if (a <= 0.01) return;
    var T = total(c);
    tracar(ctx, c); tracejar(ctx, [comp * T, (1 - comp) * T]); ctx.lineDashOffset = -resto(onde) * T;
    ctx.lineWidth = esp; ctx.strokeStyle = rgba(cor, a); ctx.lineCap = 'round'; ctx.stroke(); tracejar(ctx, []); ctx.lineCap = 'butt';
  }
  function caixa(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function cheia(ctx, x, y, w, h, r, cor, a) { if (a <= 0.01 || w <= 0.4 || h <= 0.4) return; caixa(ctx, x, y, w, h, r); ctx.fillStyle = rgba(cor, a); ctx.fill(); }
  function oca(ctx, x, y, w, h, r, cor, a, esp) { if (a <= 0.01 || w <= 0.4 || h <= 0.4) return; caixa(ctx, x, y, w, h, r); ctx.lineWidth = esp || 1; ctx.strokeStyle = rgba(cor, a); ctx.stroke(); }
  function disco(ctx, x, y, r, cor, a) { if (a <= 0.01 || r <= 0.1) return; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = rgba(cor, a); ctx.fill(); }
  function aro(ctx, x, y, r, cor, a, esp) { if (a <= 0.01 || r <= 0.1) return; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.lineWidth = esp || 1; ctx.strokeStyle = rgba(cor, a); ctx.stroke(); }
  function onda(ctx, x, y, raio, k, cor) { if (k <= 0 || k >= 1) return; aro(ctx, x, y, raio * lerp(0.1, 1, saida(k)), cor, 1 - k); }
  function linha(ctx, x0, y0, x1, y1, cor, a, esp) { if (a <= 0.01) return; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineWidth = esp || 1; ctx.strokeStyle = rgba(cor, a); ctx.stroke(); }

  /* ---------- telas ---------- */
  function densidade(teto) { return Math.min(window.devicePixelRatio || 1, teto || (E.leve ? 1.5 : 2)); }
  function ajustar(canvas, w, h, teto) {
    var dpr = densidade(teto); w = w || canvas.clientWidth; h = h || canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.__dpr = dpr;
    return { ctx: ctx, W: w, H: h, dpr: dpr };
  }
  function limpar(t) { t.ctx.clearRect(0, 0, t.W, t.H); }
  /* mudar o foco nunca rola a página; navegador antigo ignora a opção, então a posição é reposta */
  function focarSemRolar(el) {
    var x = window.pageXOffset, y = window.pageYOffset;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    if (window.pageYOffset !== y || window.pageXOffset !== x) window.scrollTo(x, y);
  }
  function $(s, onde) { return (onde || document).querySelector(s); }
  function todos(s, onde) { return Array.prototype.slice.call((onde || document).querySelectorAll(s)); }

  M.TAU = TAU; M.PI = PI; M.COR = COR; M.lim = lim; M.entre = entre; M.lerp = lerp; M.fase = fase; M.salto = salto; M.rgba = rgba;
    M.tracejar = tracejar; M.caixa = caixa; M.cheia = cheia; M.oca = oca; M.disco = disco; M.aro = aro; M.linha = linha; M.PISCA = PISCA;
    M.escala = escala; M.suave = suave; M.acaso = acaso; M.resto = resto; M.folegoEm = folegoEm; M.caminho = caminho; M.ate = ate; M.curvar = curvar;
    M.total = total; M.ponto = ponto; M.amostras = amostras; M.riscar = riscar; M.E = E; M.fixar = fixar; M.saida = saida; M.senoide = senoide;
    M.onda = onda; M.MARGEM = MARGEM; M.VAO_MIN = VAO_MIN; M.mola = mola; M.rigidez = rigidez; M.andar = andar; M.quina = quina; M.arcoPts = arcoPts;
    M.tracar = tracar; M.ajustar = ajustar; M.limpar = limpar; M.focarSemRolar = focarSemRolar; M.$ = $; M.todos = todos; M.correndo = correndo;
    M.decidirLeve = decidirLeve;
})();
