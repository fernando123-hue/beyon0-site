/* CENA Orçamento: as partes montam o site, o prazo entra no calendário e vira a folha carimbada.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, lim = M.lim, entre = M.entre, lerp = M.lerp, suave = M.suave, saida = M.saida, senoide = M.senoide,
    fase = M.fase, salto = M.salto, rgba = M.rgba, tracejar = M.tracejar, cheia = M.cheia, oca = M.oca, disco = M.disco, aro = M.aro, onda = M.onda,
    linha = M.linha, forma2 = M.forma2, peca = M.peca, certo = M.certo, ACOES = M.ACOES, NEG = M.NEG, foto = M.foto, botaoDoSite = M.botaoDoSite,
    LUGAR = M.LUGAR, parte = M.parte, ORC = M.ORC, VIRA_MEIO = M.VIRA_MEIO, fimDaCena = M.fimDaCena, abrindo = M.abrindo,
    entrarNaJanela = M.entrarNaJanela, finosAcimaDoBotao = M.finosAcimaDoBotao, DESENHAR = M.DESENHAR;

  /* --- Orçamento, em três tempos e nunca mais que dois objetos grandes: as partes montam o site na largura toda;
     o site encolhe e entra a folha do calendário; o calendário vira a folha do orçamento e o mini carimba --- */
  /* o selo do mini como carimbo redondo, inclinado: aro grosso, serrilha, os três arcos e o ponto dele */
  function selo(ctx, x, y, r, a, giro) {
    if (a <= 0.01 || r <= 1) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.24); ctx.scale(1, 0.9);
    disco(ctx, 0, 0, r, COR.tinta, a); aro(ctx, 0, 0, r - 1.5, COR.ac, a, 3);
    tracejar(ctx, [2.5, 3]); aro(ctx, 0, 0, r * 0.72, COR.ac2, a, 1.25); tracejar(ctx, []);
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, r * 0.15); ctx.strokeStyle = rgba(COR.ac, a);
    for (var q = 0; q < 3; q++) { var an = giro + q * TAU / 3; ctx.beginPath(); ctx.arc(0, 0, r * 0.46, an, an + 1.55); ctx.stroke(); }
    ctx.lineCap = 'butt'; disco(ctx, 0, 0, r * 0.18, COR.t1, a);
    ctx.restore();
  }
  /* a folha do calendário: argolas, sete colunas de casas quadradas, o fim de semana vazado e o dia marcado */
  var MARCADO = 17, PRIMEIRO = 2, ULTIMO = 31;   /* casas da grade 7 x 5 */
  function calendario(ctx, x, y, w, h, t, a) {
    if (a <= 0.01 || w < 40) return;
    var g = 2.5, topo = 18, c = Math.min((w - 10 - 6 * g) / 7, (h - topo - 8 - 4 * g) / 5), gx = x + (w - c * 7 - g * 6) / 2, gy = y + topo + (h - topo - c * 5 - g * 4) / 2, i;
    cheia(ctx, x, y + 1, w, topo - 1, 6, COR.ac3, a);
    [0.2, 0.4, 0.6, 0.8].forEach(function (u) { cheia(ctx, x + w * u - 2.5, y - 4.5, 5, 12, 2.5, COR.bg, a); oca(ctx, x + w * u - 2.5, y - 4.5, 5, 12, 2.5, COR.t1, a, 1.5); });
    var conta = lim((t - ORC.conta) / 0.55) * (MARCADO - PRIMEIRO + 1), mx = 0, my = 0;
    for (i = PRIMEIRO; i <= ULTIMO; i++) {
      var col = i % 7, qx = gx + col * (c + g), qy = gy + Math.floor(i / 7) * (c + g);
      if (i === MARCADO) { mx = qx + c / 2; my = qy + c / 2; }
      if (col > 4) oca(ctx, qx + 0.6, qy + 0.6, c - 1.2, c - 1.2, 2, COR.st, a, 1.2);
      else cheia(ctx, qx, qy, c, c, 2, i - PRIMEIRO < conta && i <= MARCADO ? COR.ac : COR.ac3, (i - PRIMEIRO < conta && i <= MARCADO ? 1 : 0.34) * a);
    }
    if (t > ORC.circula - 0.05) {
      var s = salto(t, ORC.circula - 0.05, 0.35), lado = c * 1.45 * s, rr = c * 1.2, volta = senoide((t - ORC.circula) / 0.35);
      cheia(ctx, mx - lado / 2, my - lado / 2, lado, lado, 3, COR.t1, a);
      certo(ctx, mx, my, lado * 0.8, COR.tinta, a, 2.25);
      if (volta > 0) {
        ctx.beginPath(); ctx.arc(mx, my, rr, -2.3, -2.3 + TAU * 1.07 * volta); ctx.lineCap = 'round';
        ctx.lineWidth = 5; ctx.strokeStyle = rgba(COR.bg, a); ctx.stroke(); ctx.lineWidth = 2.25; ctx.strokeStyle = rgba(COR.t1, a); ctx.stroke(); ctx.lineCap = 'butt';
      }
      onda(ctx, mx, my, c * 2.6, (t - ORC.circula - 0.22) / 0.5, COR.t1);
    }
  }
  /* o site do orçamento: a janela e as quatro partes dentro dela, em qualquer tamanho */
  function janelaDoSite(ctx, N, x, y, w, h, a, t, pontos) {
    if (a <= 0.01) return;
    cheia(ctx, x, y, w, h, 7, COR.bg, a); oca(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 7, COR.t1, 0.85 * a, 1.25);
    if (pontos) for (var d = 0; d < 3; d++) disco(ctx, x + 8 + d * 6, y + 7, 1.5, COR.ac, a * pontos);
  }
  /* a folha do orçamento: página em pé com o canto dobrado, o site no topo, os itens com certo e o dia no rodapé */
  function paginaDoOrcamento(ctx, x, y, w, h, a) {
    var d = 14;
    forma2(ctx, x, y, 1, [[5, 0], [w - d, 0], [w, d], [w, h - 5], [w, h, w - 5, h], [5, h], [0, h, 0, h - 5], [0, 5], [0, 0, 5, 0]], COR.t1, a);
  }
  function conteudoDoOrcamento(ctx, N, F, c, extra, a, t) {
    if (a <= 0.01) return;
    var x = F.x, y = F.y, w = F.w, h = F.h, k = h / 125, i;
    forma2(ctx, x, y, 1, [[w - 14, 0], [w - 14, 14], [w, 14]], COR.ac3, a);
    var bx = x + 6, by = y + 5 * k, bw = w - 23, bh = lerp(34, 24, extra) * k;
    /* o topo da folha em duas coisas grandes: a foto do negócio e o botão do site */
    cheia(ctx, bx, by, bw, bh, 4, COR.tinta, a);
    foto(ctx, N, bx + 2.5, by + 1.5, bw * 0.5, bh - 3, 1, a, t, false);
    botaoDoSite(ctx, N, bx + bw * 0.56, by + bh * 0.24, bw * 0.4, bh * 0.52, a);
    /* os três itens do pedido: o desenho em cima e o certo embaixo dele, sem tapar nada; o toque põe o quarto, o do horário */
    var vao = 3, lw = (w - 12 - vao * 2) / 3, th = lerp(34, 29, extra) * k, ty = by + bh + 3 * k;
    for (i = 0; i < 3; i++) {
      var tx = x + 6 + i * (lw + vao), q = salto(c.t, ORC.vira + 0.42 + i * 0.13, 0.3);
      cheia(ctx, tx, ty, lw, th, 4, COR.st, 0.2 * a);
      peca(ctx, N.itens[i], tx + lw / 2, ty + th * 0.35, Math.min(lw * 0.76, th * 0.6), COR.tinta, a, 0, 1.4);
      if (q > 0.02) { var cr = 4.8 * k * q; disco(ctx, tx + lw / 2, ty + th - 5.8 * k, cr, COR.tinta, a); certo(ctx, tx + lw / 2, ty + th - 5.8 * k, cr * 1.5, COR.ac, a, 1.5); }
    }
    if (extra > 0.02) {
      /* o item novo: a hora marcada para o que aquele negócio faz */
      var eh = 15 * k, ey = ty + th + 2.5 * k, vem = (1 - extra) * 12, ex = x + 28 - vem;
      relogioDoItem(ctx, x + 15 - vem, ey + eh / 2, Math.min(9.5, eh * 0.58), c.extra ? lim((c.t - c.extra.desde) / 0.9) : 1, a * extra);
      cheia(ctx, ex, ey, w - 34, eh, 4, COR.ac, a * extra);
      ACOES[N.acao](ctx, ex, ey, w - 34, eh, a * extra, eh * 0.92);
    }
    /* o rodapé: um calendário de argolas, com cabeçalho colorido e duas semanas, com o dia marcado. A cada toque o dia
       anda uma casa (no fim, volta à primeira) e a casa de onde saiu fica tracejada, para o pulo se ver */
    var d = 11.5 * k, g = 2.5, largo = CASAS * d + (CASAS - 1) * g + 8, altoCal = 9 * k + LINHAS * d + (LINHAS - 1) * g + 5.5 * k;
    var kx = x + 6, ky = y + h - 3.5 * k - altoCal, x0 = kx + 4, y0 = ky + 9 * k + 2.5 * k;
    oca(ctx, kx + 0.5, ky + 0.5, largo - 1, altoCal - 1, 4, COR.ac3, a, 1.25);
    cheia(ctx, kx, ky, largo, 9 * k, 3, COR.ac3, a);
    [0.24, 0.76].forEach(function (u) { cheia(ctx, kx + largo * u - 1.75, ky - 2.5 * k, 3.5, 7 * k, 1.75, COR.tinta, a); });
    function casa(n) { return [x0 + (n % CASAS) * (d + g), y0 + Math.floor(n / CASAS) * (d + g)]; }
    for (i = 0; i < CASAS * LINHAS; i++) { var p = casa(i); cheia(ctx, p[0], p[1], d, d, 2.5, i % CASAS === CASAS - 1 ? COR.ac2 : COR.st, (i % CASAS === CASAS - 1 ? 0.75 : 0.34) * a); }
    var vezes = c.extra ? c.extra.n : 0, anda = c.extra ? senoide((c.t - c.extra.t - 0.6) / 0.28) : 0, quantas = CASAS * LINHAS;
    var de = casa(vezes ? (PRIMEIRA + vezes - 1) % quantas : PRIMEIRA), para = casa(vezes ? (PRIMEIRA + vezes) % quantas : PRIMEIRA);
    if (vezes && anda > 0) { tracejar(ctx, [2.5, 2]); oca(ctx, de[0] + 0.75, de[1] + 0.75, d - 1.5, d - 1.5, 2.5, COR.tinta, a * anda, 1.5); tracejar(ctx, []); }
    var px = lerp(de[0], para[0], anda) + d / 2, py = lerp(de[1], para[1], anda) + d / 2 - Math.sin(PI * anda) * 13, cresce = 1 + 0.3 * Math.sin(PI * anda);
    var mk = salto(c.t, ORC.vira + 0.35, 0.35) * cresce, lm = d * 1.34 * mk;
    if (mk > 0.02) { cheia(ctx, px - lm / 2, py - lm / 2, lm, lm, 3.5, COR.tinta, a); certo(ctx, px, py, lm * 0.82, COR.ac, a, 2.25); }
    if (c.extra) { var o = (c.t - c.extra.t - 0.86) / 0.45; if (o > 0 && o < 1) onda(ctx, para[0] + d / 2, para[1] + d / 2, 19, o, COR.tinta); }
  }
  var CASAS = 5, LINHAS = 2, PRIMEIRA = 1;
  /* o relógio do item novo: o ponteiro pequeno fica parado nas quatro; só o grande dá uma volta e para no doze */
  function relogioDoItem(ctx, x, y, r, u, a) {
    if (a <= 0.01) return;
    disco(ctx, x, y, r, COR.tinta, a); aro(ctx, x, y, r - 2.25, COR.ac, a, 1.5);
    var grande = -PI / 2 + TAU * saida(u);
    ctx.lineCap = 'round';
    linha(ctx, x, y, x + Math.cos(PI / 6) * r * 0.4, y + Math.sin(PI / 6) * r * 0.4, COR.t1, a, 2.25);
    linha(ctx, x, y, x + Math.cos(grande) * r * 0.62, y + Math.sin(grande) * r * 0.62, COR.ac, a, 1.75);
    ctx.lineCap = 'butt';
  }
  function cenaMedida(ctx, card, m, k, g, x, y, mini) {
    var c = card.c, N = NEG[c.neg];
    var extra = c.extra ? fase(c.t, c.extra.desde, 0.4) : 0;   /* o item entra uma vez e fica */
    var parado = c.t >= fimDaCena(card), t = parado ? 0 : c.t;
    var enc = senoide((c.t - ORC.encolhe) / 0.45), entra = senoide((c.t - ORC.cal) / 0.42), vira = senoide((c.t - ORC.vira) / 0.46);
    var vao = 10, meia = (m.w - 16 - vao) / 2, alt = m.yb - m.yt;
    /* os três lugares: o site na largura toda, os dois lado a lado e a folha */
    var cheio = { x: m.xl, y: m.yt, w: m.w, h: alt }, esq = { x: m.xl + 7, y: m.yt + 13, w: meia, h: alt - 21 }, dir = { x: m.xl + 9 + meia + vao, y: m.yt + 11, w: meia, h: alt - 17 };
    var fw = entre(m.w * 0.44, 112, 132), F = { x: m.xl + (m.w - fw - 34) / 2 + 1, y: m.yt + 6, w: fw, h: alt - 11 };
    var bloco = { x: F.x + 6, y: F.y + 5, w: F.w - 23, h: 34 * F.h / 125 };
    function entreDois(A, B, v) { return { x: lerp(A.x, B.x, v), y: lerp(A.y, B.y, v), w: lerp(A.w, B.w, v), h: lerp(A.h, B.h, v) }; }
    var sobe = lim(vira / 0.76);   /* o site chega ao topo da folha antes de o conteúdo dela aparecer */
    var S = vira > 0 ? entreDois(esq, bloco, sobe) : entreDois(cheio, esq, enc);
    finosAcimaDoBotao(ctx, card, mini, x, y, g,
      [lerp(m.xl + 38, esq.x + 28, enc), lerp(m.yt + 8, esq.y + 7, enc), lerp(m.xl + 38 + m.w * 0.36, esq.x + esq.w - 12, enc), lerp(m.yt + 8, esq.y + 7, enc)],
      [m.xl + m.r, m.yb, m.xr - m.r, m.yb], [COR.ac3, COR.st], [lerp(3.5, 2.5, enc) * (1 - lim(vira * 2.5)) + 0.01, 1]);
    var nascendo = abrindo(card, g);
    if (nascendo) k = suave((g - 0.16) / 0.34);
    if (k <= 0.01) return;
    ctx.save(); if (nascendo) entrarNaJanela(ctx, m, g, x, y, mini);
    var nasce = fase(c.t, 0.25, 0.35);
    for (var d = 0; d < 3; d++) disco(ctx, m.xl + 10 + d * 7, m.yt + 8, 1.8, COR.ac, k * (1 - enc) * fase(c.t, 0.25 + d * 0.06, 0.2));
    /* a folha do calendário entra e depois vira a folha do orçamento */
    if (entra > 0.01) {
      var C = { x: dir.x + (1 - entra) * 22, y: dir.y, w: dir.w, h: dir.h }, P = entreDois(C, F, lim(vira / 0.8));
      /* a virada: o calendário se fecha de lado e a folha branca, opaca, se abre no lugar. Nunca uma placa meio transparente */
      var verso = vira > VIRA_MEIO, face = verso ? lim((vira - VIRA_MEIO) / (1 - VIRA_MEIO) * 1.7) : 1 - vira / VIRA_MEIO;
      if (face > 0.03) {
        ctx.save();
        ctx.beginPath(); ctx.rect(m.xl + 1.5, m.yt - 8, m.w - 3, m.h + 16); ctx.clip();   /* entra por dentro da moldura: nunca passa dela */
        if (vira <= 0 && enc < 1) { ctx.beginPath(); ctx.rect(S.x + S.w + 3, m.yt - 8, m.xr + 30, m.h + 16); ctx.clip(); }   /* só no espaço que o site já liberou: nunca por trás dele */
        if (face < 1) { ctx.translate(P.x + P.w / 2, 0); ctx.scale(face, 1); ctx.translate(-P.x - P.w / 2, 0); }
        if (verso) paginaDoOrcamento(ctx, P.x, P.y, P.w, P.h, k);
        else {
          cheia(ctx, P.x, P.y, P.w, P.h, 6, COR.bg, k * entra); oca(ctx, P.x + 0.5, P.y + 0.5, P.w - 1, P.h - 1, 6, COR.t1, k * entra, 1.5);
          calendario(ctx, P.x, P.y, P.w, P.h, c.t, k * entra);
        }
        ctx.restore();
      }
    }
    /* o site: as partes saem do mini; depois a janela inteira encolhe e, no fim, sobe para o topo da folha */
    var doSite = 1 - lim((vira - 0.97) / 0.03);   /* o site sobe inteiro e opaco; a folha o cobre quando ele chega */
    if (doSite > 0.01) {
      if (enc > 0.01) janelaDoSite(ctx, N, S.x, S.y, S.w, S.h, k * lim(enc * 2) * doSite, t, 1 - lim(vira * 2));
      var ix = lerp(m.xl + 11, esq.x + 6, enc), iy = lerp(m.yt + 23, esq.y + 15, enc), iw = lerp(m.w - 22, esq.w - 12, enc), ih = lerp(alt - 29, esq.h - 21, enc);
      if (vira > 0) { ix = lerp(esq.x + 6, bloco.x + 3, sobe); iy = lerp(esq.y + 15, bloco.y + 3, sobe); iw = lerp(esq.w - 12, bloco.w - 6, sobe); ih = lerp(esq.h - 21, bloco.h - 6, sobe); }
      /* o topo e a foto vêm com a janela, desde que ela nasce no mini; a vitrine e o botão crescem depois, cada um
         dentro do próprio lugar, já inteiros: nada voa por cima de nada */
      for (var i = 0; i < 4; i++) {
        var r = LUGAR.tela[i], px = ix + r[0] * iw, py = iy + r[1] * ih, pw = r[2] * iw, ph = r[3] * ih, voo = i < 2 ? 1 : lim((c.t - ORC.chega[i]) / ORC.voo);
        if (voo <= 0) continue;
        var assenta = i < 2 ? (c.t - 0.42 - i * 0.08) / 0.3 : (c.t - ORC.chega[i] - ORC.voo) / 0.3;
        parte(ctx, N, i, px, py + (i === 2 ? (1 - saida(voo)) * ph * 0.3 : 0), pw, ph, voo, k * lim(voo * 3) * doSite, t);
        if (voo >= 1 && assenta < 1 && assenta > 0) oca(ctx, px - 2, py - 2, pw + 4, ph + 4, 5, COR.t1, k * (1 - assenta), 1.5);
      }
    }
    if (vira > 0.76) conteudoDoOrcamento(ctx, N, F, c, extra, k * lim((vira - 0.78) / 0.2), t);   /* só com a folha já aberta */
    /* o combinado: o mini carimba, passando da borda da folha */
    var bate = lim((c.t - ORC.bate) / 0.22);
    var reabre = c.extra ? 1 - Math.sin(PI * lim((c.t - c.extra.t) / 0.75)) : 1;
    var alto2 = (1 - senoide(bate)) + (1 - reabre), sr = Math.min(F.h * 0.22, 27), scx = F.x + F.w + 8, scy = F.y + F.h - sr + 1;   /* no pé da folha, como assinatura: não tapa item nem dia */
    if (bate > 0) {
      ctx.save(); ctx.beginPath(); ctx.rect(m.xl + 2, m.yt + 2, m.w - 4, m.h - 3); ctx.clip();
      selo(ctx, scx, scy - alto2 * 13, sr * (1 + 0.55 * alto2), k * lim(bate * 3), alto2 * 2.6 - PI / 2);
      var bateu = c.extra && c.t >= c.extra.t ? c.t - c.extra.t - 0.74 : c.t - ORC.carimbo;
      if (bateu > 0 && bateu < 0.6) onda(ctx, scx, scy, 46, bateu / 0.6, COR.t1);
      ctx.restore();
    }
    /* a faísca do núcleo que leva o carimbo */
    var fa = (c.t - ORC.faisca) / 0.26;
    if (fa > 0 && fa < 1) { var fe = senoide(fa), qx = lerp(x, scx, fe), qy = lerp(y, scy - 13, fe); disco(ctx, qx, qy, 3, COR.t1, k); linha(ctx, qx, qy, lerp(qx, x, 0.3), lerp(qy, y, 0.3), COR.ac2, 0.8 * k, 1.5); }
    ctx.restore();
  }
  DESENHAR.medida = cenaMedida;
})();
