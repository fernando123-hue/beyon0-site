/* O ZERO TRABALHANDO (/orcamento): parado, pensando, montando, pronto.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js.
   DESENHO SOB MEDIDA (Fase 3): deixou de ser a padaria fixa. O que a pessoa contou (as três coisas puxadas para o núcleo) e o site que se monta (foto e
   vitrine) vêm do CASO: o lugar e as peças do catálogo (js/cena-pecas.js, que a PÁGINA baixa depois de js/orcamento-cena-forma.js e junto com o arquivo do lugar; aqui só se lê o global, nada é
   baixado), desenhadas por Path2D em tinta, sem ouro. Antes de haver um caso, ou se o catálogo, o arquivo do lugar ou o Path2D não estiverem na página,
   o conjunto é o NEUTRO (formas simples, nada de negócio algum). O caso entra por op.cena ao montar, por controle.cena() ou por controle.opcoes(). */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, E = M.E, lim = M.lim, lerp = M.lerp, suave = M.suave, saida = M.saida, senoide = M.senoide, fase = M.fase,
    salto = M.salto, rgba = M.rgba, folegoEm = M.folegoEm, mola = M.mola, andar = M.andar, fixar = M.fixar, arcoPts = M.arcoPts, riscar = M.riscar,
    tracejar = M.tracejar, correndo = M.correndo, caixa = M.caixa, cheia = M.cheia, oca = M.oca, disco = M.disco, aro = M.aro, onda = M.onda,
    linha = M.linha, ajustar = M.ajustar, limpar = M.limpar, $ = M.$, forma2 = M.forma2, peca = M.peca, certo = M.certo, sol = M.sol,
    LUGAR = M.LUGAR, parte = M.parte, miolo = M.miolo, chrome = M.chrome, criarMini = M.criarMini, avancar = M.avancar,
    pulsar = M.pulsar, zerar = M.zerar, nucleo = M.nucleo, soltarArcos = M.soltarArcos, forma = M.forma, arcoNaForma = M.arcoNaForma;

  /* ==================== 4. o Zero trabalhando ==================== */
  var ROTEIRO = [[0, 'parado'], [1.6, 'pensando'], [4.55, 'montando'], [7.75, 'pronto']];   /* pensando dura o bastante para as três coisas chegarem */
  var tres = null;   /* um por página */

  /* ---------- o caso: o lugar e as peças (o conjunto neutro vale até haver um) ---------- */
  var PECAS_MAX = 5, LIDOS_MAX = 50;
  function topoNeutro(ctx, x, y, w, h, k, a) {
    if (a <= 0.01 || k <= 0.01 || w < 6) return;
    var alt = h * Math.min(1, k), r = Math.min(4, alt / 2);
    cheia(ctx, x, y, w, alt, r, COR.ac3, 0.34 * a); oca(ctx, x + 0.5, y + 0.5, w - 1, alt - 1, r, COR.ac, a, 1.25);
  }
  function fotoNeutra(ctx, x, y, s, a) {
    sol(ctx, x + s * 0.2, y - s * 0.2, s * 0.09, COR.t1, a);
    linha(ctx, x - s * 0.42, y + s * 0.26, x + s * 0.42, y + s * 0.26, COR.t1, a, 1.5);
    linha(ctx, x - s * 0.3, y + s * 0.26, x - s * 0.08, y - s * 0.02, COR.t1, a, 1.5); linha(ctx, x - s * 0.08, y - s * 0.02, x + s * 0.12, y + s * 0.26, COR.t1, a, 1.5);
  }
  var ITENS_NEUTROS = [
    function (c, x, y, s) { c.beginPath(); c.arc(x, y, s * 0.3, 0, TAU); c.stroke(); },
    function (c, x, y, s) { c.beginPath(); c.rect(x - s * 0.28, y - s * 0.28, s * 0.56, s * 0.56); c.stroke(); },
    function (c, x, y, s) { c.beginPath(); c.moveTo(x - s * 0.3, y - s * 0.2); c.lineTo(x + s * 0.3, y - s * 0.2); c.moveTo(x - s * 0.3, y); c.lineTo(x + s * 0.3, y); c.moveTo(x - s * 0.3, y + s * 0.2); c.lineTo(x + s * 0.12, y + s * 0.2); c.stroke(); }
  ];
  function acaoNeutra(ctx, x, y, w, h, a, s) { certo(ctx, x + w / 2, y + h / 2, s * 0.9, COR.tinta, a, 1.75); }
  var NEG_NEUTRO = { id: 'neutro', topo: topoNeutro, foto: fotoNeutra, itens: ITENS_NEUTROS, acao: acaoNeutra };
  function lojaSimples(ctx, x, y, s, a) {
    oca(ctx, x - s * 0.4, y - s * 0.1, s * 0.8, s * 0.52, 1.5, COR.t1, a, 1.5);
    cheia(ctx, x - s * 0.27, y + s * 0.13, s * 0.2, s * 0.29, 1, COR.ac, a);
    oca(ctx, x + s * 0.05, y + s * 0.13, s * 0.23, s * 0.16, 1, COR.ac, a, 1.5);
    linha(ctx, x - s * 0.5, y - s * 0.1, x, y - s * 0.42, COR.t1, a, 1.5); linha(ctx, x, y - s * 0.42, x + s * 0.5, y - s * 0.1, COR.t1, a, 1.5);
  }
  function papelComCerto(ctx, x, y, s, a) {
    oca(ctx, x - s * 0.3, y - s * 0.4, s * 0.6, s * 0.8, 3, COR.t1, a, 1.5);
    certo(ctx, x, y, s * 0.32, COR.ac, a, 1.5);
  }
  function mapaComAlfinete(ctx, x, y, s, a) {
    var i, w = s * 0.34, topo = y - s * 0.06;
    for (i = 0; i < 3; i++) {
      var x0 = x - w * 1.5 + i * w, sobe = i % 2 ? s * 0.09 : 0, desce = i % 2 ? 0 : s * 0.09;
      forma2(ctx, x0, topo, 1, [[0, sobe], [w, desce], [w, s * 0.46 + desce], [0, s * 0.46 + sobe]], i % 2 ? COR.ac3 : COR.tinta, a);
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(COR.ac, a); ctx.stroke();
    }
    linha(ctx, x - w * 1.35, y + s * 0.3, x + w * 1.35, y + s * 0.17, COR.ac2, 0.8 * a, 1.5);
    peca(ctx, 'pino', x, y - s * 0.17, s * 0.66, COR.t1, a, 0, 2.25);
    disco(ctx, x, y - s * 0.26, s * 0.075, COR.t1, a);
  }
  var CASO_NEUTRO = Object.freeze({ neutro: true, lugar: null, pecas: Object.freeze([]), neg: NEG_NEUTRO, contou: [lojaSimples, mapaComAlfinete, papelComCerto] });
  /* a peça do catálogo (grade de 40, traços de path) como função de desenho da peca(): centro (x, y), lado s; a espessura na tela não muda com a escala */
  function desenhoDoCatalogo(tracos, caixa) {
    var caminhos = [], i, cx = 20, cy = 20;
    for (i = 0; i < tracos.length; i++) caminhos.push(new window.Path2D(tracos[i].d));
    /* o centro é o da CAIXA da peça (o brownie vai de y 14 a 38, o cachorro de x 3 a 40), não o da grade: assim ela não fica torta no cartão */
    if (caixa && caixa.length === 4 && isFinite(caixa[0] + caixa[1] + caixa[2] + caixa[3])) { cx = (caixa[0] + caixa[2]) / 2; cy = (caixa[1] + caixa[3]) / 2; }
    return function (ctx, x, y, s) {
      var k = s / 40;
      ctx.save(); ctx.translate(x - cx * k, y - cy * k); ctx.scale(k, k); ctx.lineWidth = ctx.lineWidth / k;
      for (var j = 0; j < caminhos.length; j++) ctx.stroke(caminhos[j]);
      ctx.restore();
    };
  }
  /* { lugar, pecas: [códigos] } -> o caso pronto; o catálogo confere cada código para o lugar; qualquer coisa fora do esperado é o caso neutro, nunca lança */
  function lerCaso(c) {
    try {
      var P = window.BZCenaPecas;
      if (!P || typeof P.validar !== 'function' || typeof P.desenho !== 'function' || typeof window.Path2D !== 'function') return CASO_NEUTRO;
      if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.lugar !== 'string' || !Array.isArray(c.pecas) || P.LUGARES_NOVOS.indexOf(c.lugar) < 0) return CASO_NEUTRO;
      var codigos = [], fns = [], i, k, t;
      for (i = 0; i < c.pecas.length && i < LIDOS_MAX && codigos.length < PECAS_MAX; i++) {
        k = c.pecas[i];
        if (typeof k !== 'string' || codigos.indexOf(k) >= 0 || !P.validar({ lugar: c.lugar, pecas: [k] }).ok) continue;
        t = P.desenho(k);
        if (t && t.length) { codigos.push(k); fns.push(desenhoDoCatalogo(t, P.TABELA && P.TABELA[k] && P.TABELA[k].lugares && P.TABELA[k].lugares[c.lugar] ? P.TABELA[k].lugares[c.lugar].caixa : null)); }
      }
      if (!codigos.length) return CASO_NEUTRO;
      var n = fns.length, itens = [], contou = [], q;
      for (q = 0; q < 3; q++) {
        itens.push(fns[(q + 1) % n]);
        contou.push((function (f) { return function (ctx, x, y, s, a) { peca(ctx, f, x, y, s, COR.t1, a, 0, 1.6); }; })(fns[q % n]));
      }
      return Object.freeze({ neutro: false, lugar: c.lugar, pecas: Object.freeze(codigos),
        neg: { id: 'caso', topo: topoNeutro, foto: function (ctx, x, y, s, a, tt) { peca(ctx, fns[0], x, y, s, COR.t1, a, tt, 1.4); }, itens: itens, acao: acaoNeutra }, contou: contou });
    } catch (e) { return CASO_NEUTRO; }
  }
  function criarZero(el, op) {
    return { caso: lerCaso(op.cena), el: el, estado: 'parado', t: 0, passo: 0, auto: false, ha: 0, mini: criarMini(), canvas: $('canvas', el), tela: null, solto: null,
      junta: mola(0, 80, 0.75), monta: mola(0, 55, 0.88), selo: mola(0, 210, 0.5), feito: 0, visto: false, manual: false, balao: null,
      fala: op.balao || null, aoMudar: op.aoMudar || null, aoPronto: op.aoPronto || null };
  }
  function medir3() {
    tres.tela = ajustar(tres.canvas);
    tres.balao = null;
    if (!tres.fala) return;
    var of = tres.el.getBoundingClientRect(), v = tres.fala.getBoundingClientRect();
    /* a beira de baixo do balão da pessoa, nas contas do desenho (o canvas sobra 8 px de cada lado) */
    tres.balao = { x: v.left - of.left + 8 + v.width * 0.5, y: v.bottom - of.top + 8 };
  }
  function estado(nome) {
    var antes = tres.estado;
    tres.estado = nome; tres.ha = 0;
    if (tres.aoMudar && antes !== nome) tres.aoMudar(nome);
    tres.junta.alvo = nome === 'pensando' ? 1 : 0;
    tres.monta.alvo = nome === 'montando' || nome === 'pronto' ? 1 : 0;
    if (E.reduzido && !tres.monta.alvo) tres.solto = null;
    if (tres.monta.alvo && !tres.solto) tres.solto = soltarArcos(tres.mini, PI / 2);
    if (nome === 'montando' && antes !== 'montando') tres.feito = 0;
    if (nome === 'pronto' && antes !== 'montando') tres.feito = Math.max(tres.feito, antes === 'pronto' ? 1 : 0.35);
    if (nome !== 'pronto') tres.selo.alvo = 0;
    if (E.reduzido) {
      fixar(tres.junta, tres.junta.alvo); fixar(tres.monta, tres.monta.alvo); fixar(tres.selo, nome === 'pronto' ? 1 : 0);
      tres.feito = nome === 'pronto' ? 1 : nome === 'montando' ? 0.7 : 0;
      tres.ha = 9; if (tres.tela) desenha3();
      if (nome === 'pronto' && antes !== 'pronto' && tres.aoPronto) tres.aoPronto();   /* (revisão do PR 405) sem movimento o aviso de pronto também sai, uma vez */
    }
  }
  function roteiro() { tres.t = 0; tres.passo = 0; tres.auto = !E.reduzido; tres.visto = true; tres.manual = false; estado(E.reduzido ? 'pensando' : 'parado'); if (!E.reduzido) M.acordar(); }
  /* as partes do site da padaria: quanto da montagem já passou quando cada uma chega */
  var EM = [0.2, 0.44, 0.66, 0.86];
  var REPETE3 = 8;   /* r10: s com o site pronto na tela antes de recomeçar sozinho */
  function anima3(dt) {
    var n = tres.mini, mexe = tres.estado !== 'parado';
    if (tres.auto) {
      mexe = true; tres.t += dt;
      var prox = ROTEIRO[tres.passo + 1];
      if (prox && tres.t >= prox[0]) { tres.passo++; estado(prox[1]); }
      if (tres.passo === ROTEIRO.length - 1) tres.auto = false;
    } else if (tres.visto && !tres.manual && !E.reduzido && tres.estado === 'pronto' && tres.ha > REPETE3) roteiro();
    var antes = tres.ha;
    tres.ha += dt;
    var antesFeito = tres.feito;
    if (tres.estado === 'montando') { tres.feito = Math.min(1, tres.feito + dt / 2.7); if (tres.feito >= 1 && tres.ha > 3.4) mexe = true; }
    if (tres.estado === 'pronto') {
      tres.feito = Math.min(1, tres.feito + dt * 2.4);
      if (antes < 0.2 && tres.ha >= 0.2) { tres.selo.alvo = 1; pulsar(n, 1.4); n.carga = 1; }
      if (antes < 0.34 && tres.ha >= 0.34 && tres.aoPronto) tres.aoPronto();
      mexe = tres.ha < 3;
    }
    for (var i = 0; i < EM.length; i++) if (tres.estado === 'montando' && antesFeito < EM[i] && tres.feito >= EM[i]) pulsar(n, 0.5);
    if (tres.estado === 'pensando' && tres.ha > CHEGA + ATRASO - 0.02 && Math.floor((antes - CHEGA - ATRASO + 0.02) / PUXA) !== Math.floor((tres.ha - CHEGA - ATRASO + 0.02) / PUXA)) pulsar(n, 0.55);   /* o que chegou entra no núcleo */
    n.vgAlvo = tres.estado === 'pensando' ? 6.5 : tres.estado === 'montando' ? 3.5 : 0.35;
    if (andar(tres.junta, dt)) mexe = true; if (andar(tres.monta, dt)) mexe = true; if (andar(tres.selo, dt)) mexe = true;
    if (tres.solto && !tres.monta.alvo && tres.monta.v < 0.001) tres.solto = null;
    avancar(n, dt, tres.estado === 'parado');
    if (n.pk >= 0 || n.pulso > 0.02) mexe = true;
    return mexe;
  }
  function desenharPrevia(ctx, card, k, feito, pronto, nx, ny) {
    if (k <= 0.01) return;
    var N = tres.caso.neg, L = LUGAR.tela, ix = card.x + 10, iy = card.y + 9, iw = card.w - 20, ih = card.h - 16, parado = E.reduzido || (tres.estado === 'pronto' && tres.ha > 3), t = parado ? 0 : tres.mini.t;
    for (var i = 0; i < 4; i++) {
      var v = fase(feito, EM[i] - 0.18, 0.18);
      if (v <= 0.001) continue;
      var px = ix + L[i][0] * iw, py = iy + L[i][1] * ih, pw = L[i][2] * iw, ph = L[i][3] * ih;
      if (v < 1 && E.reduzido) {
        /* parado, nenhuma peça fica no ar: a que ainda falta é só o lugar tracejado */
        tracejar(ctx, [3, 4]); oca(ctx, px - 1.5, py - 1.5, pw + 3, ph + 3, 6, COR.ac3, k * 0.7, 1); tracejar(ctx, []);
        continue;
      }
      if (v < 1) {
        /* a própria parte saindo do núcleo para o lugar dela */
        var e = senoide(v), ww = pw * lerp(0.2, 1, e), hh = ph * lerp(0.35, 1, e), cx = lerp(nx, px + pw / 2, e * e), cy = lerp(ny, py + ph / 2, 1 - (1 - e) * (1 - e));
        var fora = lim((cy - ny - ANEL3 * 0.6) / 14);   /* só ganha corpo abaixo do núcleo: nada se desenha dentro dele nem em cima da frase */
        if (i) cheia(ctx, cx - ww / 2, cy - hh / 2, ww, hh, 5, COR.bg, k * fora);
        parte(ctx, N, i, cx - ww / 2, cy - hh / 2, ww, hh, 1, k * lim(v * 3) * fora, t);
        continue;
      }
      /* antes de pronto é rascunho apagado; pronto, cada parte ganha cor na sua vez e assenta */
      var cor = pronto > 0.3 ? (E.reduzido ? 1 : lim((tres.ha - 0.26 - i * 0.11) / 0.26)) : 0, pulo = cor > 0 && !E.reduzido ? salto(tres.ha, 0.26 + i * 0.11, 0.34) : 1;
      var esc = cor > 0 ? lerp(0.9, 1, Math.max(0, pulo)) : 1;
      parte(ctx, N, i, px + pw * (1 - esc) / 2, py + ph * (1 - esc) / 2, pw * esc, ph * esc, 1, k * lerp(0.42, 1, cor), cor > 0.4 ? t : 0);
      if (cor <= 0) { tracejar(ctx, [3, 4]); oca(ctx, px - 1.5, py - 1.5, pw + 3, ph + 3, 6, COR.ac3, k * 0.7, 1); tracejar(ctx, []); }
    }
  }
  /* o que a pessoa contou, em três coisas grandes: as peças do caso (ou as neutras); (x, y) é o centro, s o lado. Ver lerCaso acima */
  var PUXA = 0.86, TAM_PUXADO = 30, ANEL3 = 31;   /* ANEL3: o aro de fora do núcleo; daí para dentro só o núcleo */
  /* uma coisa de cada vez: sai do balão da pessoa, fica inteira à vista, é puxada, junta-se num ponto antes de chegar
     e o ponto entra no aro. A seguinte nasce lá em cima enquanto o ponto da anterior ainda está entrando */
  var CHEGA = 1.08, ATRASO = 0.14;   /* s: quando o ponto toca o aro; a 1a coisa espera os arcos se juntarem */
  function puxadas(ctx, nx, ny, j) {
    if (!tres.balao || j <= 0.02) return;
    if (E.reduzido) { puxada(ctx, nx, ny, j, 0, 0.42); return; }
    var vez = Math.floor((tres.ha - ATRASO) / PUXA);
    var contou = tres.caso.contou;
    for (var n = Math.max(0, vez - 1); n <= vez; n++) if (!tres.auto || n < contou.length) puxada(ctx, nx, ny, j, n % contou.length, tres.ha - ATRASO - n * PUXA);   /* no passeio, as três e só */
  }
  function puxada(ctx, nx, ny, j, qual, u) {
    if (u < 0 || u > CHEGA + 0.22) return;
    var de = tres.balao, x0 = de.x, y0 = de.y + TAM_PUXADO / 2 + 20, qx = nx + 44, qy = y0 - 6;   /* nasce logo abaixo do balão, com o fio no meio */
    var dq = Math.max(1, Math.hypot(qx - nx, qy - ny)), fx = nx + (qx - nx) / dq * ANEL3, fy = ny + (qy - ny) / dq * ANEL3;
    function onde(v) { var m = 1 - v; return [m * m * x0 + 2 * m * v * qx + v * v * fx, m * m * y0 + 2 * m * v * qy + v * v * fy]; }
    function passo(t) { return 0.42 * senoide((t - 0.1) / 0.66) + 0.58 * senoide((t - 0.74) / (CHEGA - 0.74)); }
    var v = passo(u), p = onde(v);
    /* o fio de pensamento: duas bolinhas que descem do balão até o desenho e somem quando ele parte */
    var liga = j * lim(u / 0.05) * (1 - lim((u - 0.26) / 0.12));
    if (liga > 0.01) { disco(ctx, x0 + 24, de.y + 6, 1.9 * salto(u, 0, 0.1), COR.ac2, liga); disco(ctx, x0 + 18, de.y + 15, 2.8 * salto(u, 0.03, 0.12), COR.ac, liga); }
    /* inteiro e forte de 0,12 a 0,76 s; só então apaga, ainda longe do aro, e vira um ponto só, sem detalhe */
    var junta = lim((u - 0.75) / 0.13), s = TAM_PUXADO * salto(u, 0.02, 0.15) * (1 - 0.7 * suave(junta)), a = j * (1 - suave(junta));
    if (s >= 3 && a > 0.01) tres.caso.contou[qual](ctx, p[0], p[1], s, a);
    var ponto3 = j * suave((u - 0.79) / 0.1) * (1 - lim((u - CHEGA + 0.01) / 0.05));
    if (ponto3 > 0.01) {
      var atras = onde(passo(u - 0.06));
      linha(ctx, p[0], p[1], lerp(p[0], atras[0], 0.85), lerp(p[1], atras[1], 0.85), COR.ac2, 0.75 * ponto3 * (1 - lim((v - 0.9) / 0.1)), 1.75);
      disco(ctx, p[0], p[1], lerp(4.5, 3, lim((v - 0.6) / 0.4)), COR.t1, ponto3);
    }
    /* a chegada: o aro de fora acende no lado por onde o ponto entrou (o núcleo pulsa no mesmo instante) */
    var chegou = E.reduzido ? -1 : (u - CHEGA + 0.03) / 0.24;
    if (chegou >= 0 && chegou < 1) { var an = Math.atan2(fy - ny, fx - nx), ab = lerp(0.2, 1.15, saida(chegou)); ctx.lineCap = 'round'; riscar(ctx, arcoPts(nx, ny, ANEL3, an - ab, an + ab, 18), 2.25, COR.t1, j * (1 - chegou)); ctx.lineCap = 'butt'; }
  }
  var NUCLEO3 = { x: 40, y: 50, previa: 103, sobe: 88 };   /* o celular pronto fica com o mesmo vão para a frase e para a prévia */
  function desenha3() {
    var ctx = tres.tela.ctx, n = tres.mini, nome = tres.estado, q;
    var j = lim(tres.junta.v), mo = lim(tres.monta.v), se = Math.max(0, tres.selo.v), pr = lim(se), fol = E.reduzido ? 0.6 : folegoEm(n.t);
    limpar(tres.tela);
    ctx.save(); ctx.translate(0, NUCLEO3.sobe);
    var cx = NUCLEO3.x, cy = NUCLEO3.y, W = tres.tela.W;   /* o canvas sobra 8 px de cada lado e sobe até o balão da pessoa */
    var card = { x: 10, y: NUCLEO3.previa, w: W - 20, h: 114 };
    var alvoCard = { x0: card.x, y0: card.y, x1: card.x + card.w, y1: card.y + card.h, rt: 12, rb: 12, aberto: 0 };
    var parado = (1 - j) * (1 - mo);
    desenharPrevia(ctx, card, suave((mo - 0.82) / 0.18), tres.feito, se, cx, cy);   /* só com a janela já na largura dela: nada sobra para fora */
    var ra = lerp(17 * (1 + 0.07 * fol * parado), 19, j) - 4 * n.pisca, comp = lerp(lerp(0.8, 1.75, j), TAU / 3, n.pisca);
    var ang = E.reduzido ? -PI / 2 : n.t * 0.9 + n.giro + n.fase;
    if (tres.solto) {
      var e = suave(mo * 3), c = forma(cx, cy, ra, alvoCard, mo, true);
      for (q = 0; q < 3; q++) {
        var terco = (((q + tres.solto.vez) % 3) + 3) % 3, base = tres.solto.ang + q * TAU / 3 + tres.solto.d * e;
        riscar(ctx, arcoNaForma(c, base, lerp(comp, TAU / 3, e), terco, mo, true), lerp(2.5, 1.75, mo), pr > 0.5 ? COR.ac : COR.ac2, lerp(0.8, 1, mo));
      }
      n.fase = tres.solto.ang - (n.t * 0.9 + n.giro);
      if (pr > 0.3) correndo(ctx, c, E.reduzido ? 0.12 : n.t * 0.3, 0.13, 3, COR.t1, lim((pr - 0.3) * 2));
    } else {
      for (q = 0; q < 3; q++) riscar(ctx, arcoPts(cx, cy, ra, ang + q * TAU / 3, ang + q * TAU / 3 + comp, 24), lerp(1.75, 3, j), COR.ac, lerp(0.45, 1, j));
    }
    /* pensando: dois arcos de fora giram ao contrário e o que a pessoa contou é puxado para dentro, uma coisa por vez */
    var trab = Math.max(j, mo * (1 - pr));
    if (trab > 0.02) for (q = 0; q < 2; q++) { var af = -n.giro * 1.4 + q * PI; riscar(ctx, arcoPts(cx, cy, lerp(18, mo > 0.5 ? 20 : 29, trab), af, af + lerp(0.2, 1.2, trab), 20), 1.75, COR.t1, trab); }
    aro(ctx, cx, cy, 11 * (1 + 0.07 * fol * parado), COR.ac2, lerp(0.35, 0.9, Math.max(j, mo)) * (1 - pr), 1.25);
    var pz = 0.2 + 0.35 * fol + (E.reduzido ? 0 : trab * (0.3 + 0.3 * Math.sin(n.t * 9)));
    nucleo(ctx, cx, cy, lerp(5, 8, trab), pz, 0, E.reduzido ? 0 : n.t, (1 - pr) * lerp(0.75, 1, Math.max(j, mo)));
    puxadas(ctx, cx, cy, j);
    if (se > 0.01) celularPronto(ctx, cx, cy, se, pr, nome);
    ctx.restore();
  }
  /* o celular pequeno mostra só o que se lê desse tamanho: o toldo, o pão e o botão */
  var LUGAR_PEQUENO = [[0, [0, 0, 1, 0.18]], [1, [0, 0.22, 1, 0.54]], [3, [0, 0.8, 1, 0.2]]];
  function sitePequeno(ctx, N, x, y, w, h, p, a, t, branco) {
    if (a <= 0.01 || p <= 0.01) return;
    chrome(ctx, x, y, w, h, true, a * lim(p * 4));
    var m = miolo(x, y, w, h, true);
    LUGAR_PEQUENO.forEach(function (l, i) { var v = fase(p, 0.14 + i * 0.2, 0.4), r = l[1]; parte(ctx, N, l[0], m[0] + r[0] * m[2], m[1] + r[1] * m[3] + (1 - v) * (i ? 7 : 0), r[2] * m[2], r[3] * m[3], v, a, t, branco); });
  }
  /* o núcleo vira o celular com o site dentro: o que ficou pronto aparece, em vez de um selo */
  function celularPronto(ctx, cx, cy, se, pr, nome) {
    var cabe = se > 1 ? 1 + (se - 1) * 0.35 : se;   /* o salto passa um pouco do tamanho sem encostar em nada */
    var w = lerp(18, 46, cabe), h = lerp(18, 76, cabe), x = cx - w / 2, y = cy - h / 2, r = Math.min(9, w / 2, h / 2);
    var vira = E.reduzido ? 0 : Math.sin(PI * lim((tres.ha - 0.2) / 0.55)) * -0.16, encolhe = 1 - Math.abs(vira) * 0.6;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(vira); ctx.scale(encolhe, encolhe); ctx.translate(-cx, -cy);
    cheia(ctx, x, y, w, h, r, COR.bg, lim(pr * 2)); oca(ctx, x, y, w, h, r, COR.t1, lim(pr * 2), 2);
    if (pr > 0.5) {
      var k = lim((pr - 0.5) * 2), t = E.reduzido || tres.ha > 3 ? 0 : tres.mini.t;
      var aperta = E.reduzido || nome !== 'pronto' ? -1 : tres.ha - 1.35;
      sitePequeno(ctx, tres.caso.neg, x, y, w, h, E.reduzido ? 1 : lim((tres.ha - 0.26) / 0.85), k, t, aperta >= 0 && aperta < 0.24);
      /* a onda do toque fica dentro da tela do celular: solta por fora, parecia um risco sobrando */
      if (aperta >= 0 && aperta < 0.6) { ctx.save(); caixa(ctx, x + 1, y + 1, w - 2, h - 2, r); ctx.clip(); onda(ctx, cx, y + h - 11, 28, aperta / 0.6, COR.t1); ctx.restore(); }
    }
    ctx.restore();
    if (!E.reduzido && nome === 'pronto') onda(ctx, cx, cy, 39, (tres.ha - 0.3) / 0.6, COR.t1);
  }

  /* o que o laço (js/mini-cenas-laco.js) pede, e o que a página usa para ligar os estados reais */
  M.tipos.zero = function (el, op) {
    /* o motor guarda o estado de UM Zero por página (a variável tres): um segundo, em outra seção, quebraria o primeiro (revisão do PR 405) */
    if (tres && tres.el !== el) throw new Error('só um Zero por página');
    tres = criarZero(el, op || {});
    return {
      el: el,
      controle: {
        estado: function (nome) { if (!tres) return; tres.manual = true; tres.auto = false; tres.visto = true; estado(nome); M.acordar(); },
        roteiro: function () { if (tres) roteiro(); },   /* a sequência da prévia, sozinha, com os tempos aprovados */
        balao: function (fala) { if (!tres) return; tres.fala = fala; medir3(); if (tres.tela) desenha3(); },   /* (revisão do PR 405) medir apaga o canvas: com menos movimento ninguém redesenharia */
        /* o lugar e as peças do caso; o que o catálogo não confere (ou sem catálogo, arquivo do lugar ou Path2D) é o neutro */
        cena: function (c) { if (!tres) return; tres.caso = lerCaso(c); if (tres.tela) desenha3(); M.acordar(); },
        caso: function () { var c = tres ? tres.caso : CASO_NEUTRO; return { neutro: c.neutro, lugar: c.lugar, pecas: c.pecas.slice() }; },
        /* opções passadas depois da montagem (js/mini-cenas-laco.js: montar de novo a mesma seção) */
        opcoes: function (o) {
          if (!tres || !o || typeof o !== 'object') return;
          if (o.aoMudar !== undefined) tres.aoMudar = o.aoMudar || null;
          if (o.aoPronto !== undefined) tres.aoPronto = o.aoPronto || null;
          if (o.balao) { tres.fala = o.balao; medir3(); }
          if (o.cena !== undefined) tres.caso = lerCaso(o.cena);
          if (tres.tela) desenha3();
          M.acordar();
        }
      },
      anima: anima3,
      desenha: desenha3,
      medir: medir3,
      reiniciar: function () {
        zerar(tres.mini); tres.solto = null; fixar(tres.monta, 0); fixar(tres.selo, 0); fixar(tres.junta, 0);
        medir3(); estado(tres.estado); desenha3();
      },
      esperando: function () { return tres.auto; },
      passo: function () { return -1; },
      desmontar: function () { var t = tres; tres = null; if (t && t.tela) limpar(t.tela); }   /* (solta o estado ANTES de limpar: se o canvas estiver quebrado, o controle não fica meio vivo) */
    };
  };
})();
