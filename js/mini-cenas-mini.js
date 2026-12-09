/* O MINI: o núcleo, os arcos, a piscada e como os arcos viram o contorno de um desenho.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, PISCA = M.PISCA, escala = M.escala, lim = M.lim, lerp = M.lerp, suave = M.suave, acaso = M.acaso,
    resto = M.resto, rgba = M.rgba, folegoEm = M.folegoEm, caminho = M.caminho, ate = M.ate, curvar = M.curvar, total = M.total, ponto = M.ponto,
    amostras = M.amostras, riscar = M.riscar, disco = M.disco, aro = M.aro;

  /* ==================== o mini ==================== */
  function criarMini(miudo) { return { t: 0, giro: acaso(0, TAU), vg: 0.35, vgAlvo: 0.35, fase: 0, pulso: 0, pulsoIni: 1, carga: 0, trava: 0, pk: -1, prox: acaso(PISCA.cada[0], PISCA.cada[1]), pisca: 0, miudo: !!miudo }; }
  function avancar(n, dt, pisca) {
    n.t += dt;
    n.vg += (n.vgAlvo - n.vg) * Math.min(1, dt * 3);
    n.giro = (n.giro + dt * n.vg) % TAU;
    n.pulso = Math.max(0, n.pulso - dt * 0.9);
    n.carga = Math.max(0, n.carga - dt * 1.2);
    var dura = n.miudo ? PISCA.duraMiudo : PISCA.dura;
    if (pisca) { n.prox -= dt; if (n.prox <= 0) piscar(n); }
    if (n.pk >= 0) { n.pk += dt; if (n.pk > dura) n.pk = -1; }
    n.pisca = n.pk < 0 ? 0 : n.miudo ? Math.min(1, 1.45 * Math.sin(PI * n.pk / dura)) : Math.sin(PI * n.pk / dura);
  }
  function piscar(n) { n.pk = 0; n.prox = acaso(PISCA.cada[0], PISCA.cada[1]); }
  function pulsar(n, f) { n.pulso = n.pulsoIni = f; }
  function zerar(n) { n.pulso = n.carga = n.trava = n.pisca = n.fase = 0; n.pk = -1; n.vg = n.vgAlvo = 0.35; }
  /* o núcleo em degraus e o reflexo (cópia de js/plasma.js do site) */
  function nucleo(ctx, x, y, r, pz, es, t, v) {
    if (v <= 0.01 || r <= 0.2) return;
    function d(raio, cor, a) { disco(ctx, x, y, raio, cor, a * v); }
    var meio = Math.min(0.8, 0.64 + 0.06 * pz + 0.2 * es);
    d(r, COR.ac2, 0.6); d(r * 0.84, COR.ac, 0.95); d(r * meio, COR.ac2, 1);
    d(r * Math.min(meio - 0.06, 0.4 + 0.14 * pz + 0.3 * es), COR.t1, 1);
    var ar = t * 0.42 + 3;
    function arco(raio, esp, a, mv) { ctx.lineWidth = esp; ctx.strokeStyle = rgba(COR.t1, a * v); ctx.beginPath(); ctx.arc(x, y, raio, ar - mv, ar + mv); ctx.stroke(); }
    arco(r, 1, 0.9, PI); arco(r * 0.92, Math.max(1, r * 0.16), 0.85, 0.6); arco(r * 1.12 + 0.5, 1, 0.6, 0.5);
    ctx.lineWidth = 1;
  }
  /* as medidas dos arcos, iguais para o mini inteiro e para quando eles saem dele */
  function medidas(n, s) {
    var fol = folegoEm(n.t), rs = s * (1 + 0.14 * fol), pk = n.pisca, pz = 0.3 + 0.35 * fol + n.carga * 0.6, es = n.pulso * 0.9;
    return { fol: fol, rs: rs, pz: pz, es: es, pk: pk, ra: 7.5 * rs * (0.92 + 0.12 * pz + 0.3 * es) * (1 - (n.miudo ? 0.4 : 0.3) * pk), comp: lerp(0.95, TAU / 3, pk), fora: (11.5 - (n.miudo ? 3.6 : 2) * pk) * rs, ang: n.t * 0.9 + n.giro + n.fase };
  }
  function travas(ctx, x, y, k, raio, comp) {
    if (k <= 0.01) return;
    var rt = raio + 5 * (1 - k);
    ctx.strokeStyle = rgba(COR.t1, 0.9 * k); ctx.lineWidth = 1.5; ctx.beginPath();
    for (var q = 0; q < 3; q++) { var a = -PI / 2 + q * TAU / 3; ctx.moveTo(x + Math.cos(a) * rt, y + Math.sin(a) * rt); ctx.lineTo(x + Math.cos(a) * (rt - comp), y + Math.sin(a) * (rt - comp)); }
    ctx.stroke(); ctx.lineWidth = 1;
  }
  /* op: grossos / finos / anel / nucleo = quanto de cada parte ainda está no mini */
  function desenharMini(ctx, x, y, n, s, op) {
    op = op || {};
    var m = medidas(n, s), v = function (k) { return op[k] === undefined ? 1 : op[k]; }, q;
    /* a piscada: pequeno, os arcos fecham num anel branco inteiro e o miolo apaga; assim ela se vê num ponto de 16 px */
    var fecho = n.miudo ? m.pk : 0;
    ctx.lineCap = 'round';
    if (v('finos') > 0.01) {
      ctx.lineWidth = Math.max(1, s * 0.8) * (1 + 0.5 * fecho); ctx.strokeStyle = rgba(fecho > 0.5 ? COR.t1 : COR.ac, (0.5 + 0.4 * Math.max(n.carga, fecho)) * v('finos'));
      for (q = 0; q < 2; q++) { ctx.beginPath(); var a0 = n.giro + q * PI; ctx.arc(x, y, m.fora, a0, a0 + lerp(0.7, PI, fecho)); ctx.stroke(); }
    }
    aro(ctx, x, y, 7.5 * m.rs * (1 - 0.45 * fecho), Math.max(n.carga, fecho) > 0.5 ? COR.t1 : COR.ac2, (0.7 + 0.3 * Math.max(n.carga, fecho)) * v('anel'), Math.max(1, s * 0.65));
    if (v('grossos') > 0.01) {
      ctx.lineWidth = Math.max(2, s * 1.35) * (1 + 0.25 * fecho); ctx.strokeStyle = rgba(fecho > 0.5 ? COR.t1 : COR.ac2, (0.55 + 0.4 * Math.max(m.pz, fecho)) * v('grossos'));
      for (q = 0; q < 3; q++) { var aq = m.ang + q * TAU / 3; ctx.beginPath(); ctx.arc(x, y, m.ra, aq, aq + m.comp); ctx.stroke(); }
    }
    ctx.lineCap = 'butt';
    nucleo(ctx, x, y, 3.2 * m.rs * v('miolo') * (1 - 0.8 * fecho), m.pz, m.es, n.t, v('nucleo'));
    travas(ctx, x, y, n.trava, 15 * m.rs, 4 * m.rs);
    if (n.pulso > 0.01) aro(ctx, x, y, Math.min(op.teto || 1e4, (7.5 + 7 * n.pulsoIni * (1 - n.pulso / n.pulsoIni)) * s), COR.ac2, 0.5 * n.pulso * v('nucleo'));
  }
  /* prende o ângulo dos arcos no momento em que eles saem: cada um vai para o terço mais perto */
  function soltarArcos(n, casa) {
    var ang = n.t * 0.9 + n.giro + n.fase, vez = Math.round((ang - casa) / (TAU / 3));
    return { ang: ang, vez: vez, d: casa + vez * TAU / 3 - ang };
  }
  /* a forma no meio do caminho entre o círculo do mini e o contorno do assunto: é SEMPRE um retângulo de cantos
     redondos (o círculo é um deles), então os lados saem retos e não há a "barriga de barril" da 2ª rodada.
     O caminho começa embaixo, no meio, e gira no sentido do relógio. */
  function forma(x, y, ra, alvo, g, desce) {
    var k = suave(g / 0.85), kx = desce ? suave((g - 0.22) / 0.7) : suave(g / 0.8), ky = desce ? suave(g / 0.42) : suave((g - 0.06) / 0.82);
    var cx = lerp(x, (alvo.x0 + alvo.x1) / 2, kx), cy = lerp(y, (alvo.y0 + alvo.y1) / 2, ky), w = lerp(2 * ra, alvo.x1 - alvo.x0, kx), h = lerp(2 * ra, alvo.y1 - alvo.y0, ky);
    var teto = Math.min(w / 2, h / 2), rt = Math.min(lerp(ra, alvo.rt, k), teto), rb = Math.min(lerp(ra, alvo.rb, k), teto);
    var x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, abre = (alvo.aberto || 0) * suave((g - 0.5) / 0.5), cauda = (alvo.cauda || 0) * suave((g - 0.55) / 0.45), c = caminho();
    var ini = Math.min(cx, Math.max(x0 + rb, cx - abre * w / 2)), fim = Math.max(cx, Math.min(x1 - rb, cx + abre * w / 2));
    if (g > 0.999 && alvo.aberto) { ini = x0 + rb; fim = x1 - rb; }
    ate(c, ini, y1);
    if (cauda > 0.01) { ate(c, x0 + rb + 12, y1); ate(c, x0 + rb - 5, y1 + 10 * cauda); ate(c, x0 + rb, y1); }
    curvar(c, x0 + rb, y1 - rb, rb, PI / 2, PI);
    curvar(c, x0 + rt, y0 + rt, rt, PI, PI * 1.5);
    curvar(c, x1 - rt, y0 + rt, rt, PI * 1.5, TAU);
    curvar(c, x1 - rb, y1 - rb, rb, 0, PI / 2);
    ate(c, fim, y1);
    return c;
  }
  /* um dos três arcos grossos entre o mini (g = 0) e o contorno (g = 1), virando um terço dele */
  function arcoNaForma(c, base, len, terco, g, fechado) {
    var u0 = resto((base - PI / 2) / TAU), m = amostras(), p = [], T = total(c), i;
    if (u0 > 0.998) u0 = 0;
    if (g > 0.34) u0 = terco / 3;
    for (i = 0; i < m; i++) { var u = u0 + len / TAU * i / (m - 1); p.push(ponto(c, T * (fechado ? resto(u === 1 ? 0.99999 : u) : lim(u)))); }
    return p;
  }
  function arcosNaForma(ctx, n, s, x, y, solto, alvo, g, desce, esp, cor, a) {
    var m = medidas(n, s), e = suave(g * 3), c = forma(x, y, m.ra, alvo, g, desce), fechado = !alvo.aberto || g < 0.5;
    n.fase = solto.ang - (n.t * 0.9 + n.giro);
    for (var q = 0; q < 3; q++) {
      var base = solto.ang + q * TAU / 3 + solto.d * e, terco = (((q + solto.vez) % 3) + 3) % 3;
      riscar(ctx, arcoNaForma(c, base, lerp(m.comp, TAU / 3, e), terco, g, fechado), esp, g > 0.35 ? cor : COR.ac2, a);
    }
    return c;
  }
  /* um arco que se endireita: a curva abre, o meio viaja e o traço deita sobre a linha de destino */
  function endireitar(x, y, r, a0, len, L, g) {
    var e = suave(g), am = a0 + len / 2, t0 = am + PI / 2, t1 = Math.atan2(L[3] - L[1], L[2] - L[0]);
    /* primeiro ele vira para a direção da linha, ainda curto; só deitado é que se estica. Comprido e torto, cruzava a janela */
    var vira = suave(g * 2), estica = suave((g - 0.36) / 0.64);
    var th = t0 + (t1 + PI * Math.round((t0 - t1) / PI) - t0) * vira, comp = lerp(r * len, Math.hypot(L[2] - L[0], L[3] - L[1]), estica), k = len * (1 - vira) * (1 - vira) / Math.max(1, comp);
    var mx = lerp(x + Math.cos(am) * r, (L[0] + L[2]) / 2, e), my = lerp(y + Math.sin(am) * r, (L[1] + L[3]) / 2, e), dx = Math.cos(th), dy = Math.sin(th), p = [];
    for (var i = 0; i < 20; i++) { var u = (i / 19 - 0.5) * comp, ao = k > 1e-4 ? Math.sin(k * u) / k : u, lado = k > 1e-4 ? (1 - Math.cos(k * u)) / k : 0; p.push([mx + dx * ao - dy * lado, my + dy * ao + dx * lado]); }
    return p;
  }
  /* os dois arcos finos viram duas linhas de dentro da cena */
  function finosNasLinhas(ctx, n, x, y, g, A, B, cor, esp) {
    var s = escala(), m = medidas(n, s), linhas = [A, B];
    for (var q = 0; q < 2; q++) riscar(ctx, endireitar(x, y, m.fora, n.giro + q * PI, 0.7, linhas[q], g), lerp(1, esp[q], suave(g)), g > 0.5 ? cor[q] : COR.ac, lerp(0.5, 1, g));
  }

  M.pulsar = pulsar; M.medidas = medidas; M.forma = forma; M.finosNasLinhas = finosNasLinhas; M.criarMini = criarMini; M.avancar = avancar;
    M.zerar = zerar; M.desenharMini = desenharMini; M.soltarArcos = soltarArcos; M.arcosNaForma = arcosNaForma; M.nucleo = nucleo;
    M.arcoNaForma = arcoNaForma;
})();
