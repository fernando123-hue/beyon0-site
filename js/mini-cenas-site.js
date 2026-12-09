/* CENA Sites: o site no computador, depois no celular, e o que o toque no botão faz acontecer.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, lim = M.lim, entre = M.entre, lerp = M.lerp, suave = M.suave, saida = M.saida, senoide = M.senoide,
    fase = M.fase, salto = M.salto, rgba = M.rgba, caminho = M.caminho, ate = M.ate, total = M.total, ponto = M.ponto, riscar = M.riscar,
    tracejar = M.tracejar, cheia = M.cheia, oca = M.oca, disco = M.disco, aro = M.aro, onda = M.onda, linha = M.linha, forma2 = M.forma2,
    peca = M.peca, certo = M.certo, toldo = M.toldo, buque = M.buque, banho = M.banho, furgao = M.furgao, NEG = M.NEG, LUGAR = M.LUGAR,
    parte = M.parte, cadeirinha = M.cadeirinha, fimDaCena = M.fimDaCena, abrindo = M.abrindo, entrarNaJanela = M.entrarNaJanela,
    finosAcimaDoBotao = M.finosAcimaDoBotao, DESENHAR = M.DESENHAR;

  /* --- Sites: o site de um negócio, no computador e depois no celular; no toque, o que o cliente queria acontece ao lado --- */
  var NASCE = [0.35, 0.5, 0.17, 0.64];
  function cenaSite(ctx, card, m, k, g, x, y, mini) {
    var c = card.c, N = NEG[c.neg], f = m.f, pad = lerp(11, 6, f), topo = lerp(23, 13, f);
    var parado = c.t >= fimDaCena(card), t = parado ? 0 : c.t;
    finosAcimaDoBotao(ctx, card, mini, x, y, g,
      [lerp(m.xl, m.xl + m.w / 2 - 10, f), lerp(m.yt + 16, m.yt + 6.5, f), lerp(m.xr, m.xl + m.w / 2 + 10, f), lerp(m.yt + 16, m.yt + 6.5, f)],
      [lerp(m.xl + 38, m.xr - 3, f), lerp(m.yt + 8, m.yt + 24, f), lerp(m.xl + 38 + m.w * 0.36, m.xr - 3, f), lerp(m.yt + 8, m.yt + 46, f)],
      [COR.ac2, COR.ac3], [1.25, lerp(4, 1.5, f)]);
    var nascendo = abrindo(card, g);
    if (nascendo) k = suave((g - 0.16) / 0.34);
    if (k <= 0.01) return;
    ctx.save(); if (nascendo) entrarNaJanela(ctx, m, g, x, y, mini);
    for (var d = 0; d < 3; d++) disco(ctx, m.xl + 10 + d * 7, m.yt + 8, 1.8, COR.ac, k * (1 - lim(f * 2.5)) * fase(c.t, 0.25 + d * 0.06, 0.2));
    var ix = m.xl + pad, iy = m.yt + topo, iw = m.w - pad * 2, ih = Math.max(1, m.yb - 6 - iy);
    var cta = null, batida = c.t - c.toque;
    ctx.save(); ctx.beginPath(); ctx.rect(ix - 2, iy - 2, iw + 4, ih + 5); ctx.clip();
    /* no aperto, primeiro as partes sobem ou descem, cada uma na sua coluna; só depois se alargam. A foto é a
       última a se alargar: ninguém passa através de ninguém e nada precisa sumir. A faixa de baixo desce junto
       com os produtos (nunca atrás deles): assim ela nunca passa por cima das três casas */
    var menor = Math.min(card.blocos[1].v, card.blocos[2].v);
    for (var i = 0; i < 4; i++) {
      var A = LUGAR.tela[i], B = LUGAR.fone[i], p = card.blocos[i].v, pv = suave((i === 3 ? Math.max(p, card.blocos[2].v) : p) / 0.45), ph = suave(((i === 1 ? menor : p) - 0.4) / 0.6);
      /* o topo e a foto vêm com a janela; ao trocar de negócio, os novos nunca partem do zero */
      var nasce = c.troca > 0 ? c.troca + 0.08 + i * 0.09 : NASCE[i], ent = i > 1 ? fase(c.t, nasce, 0.4) : c.troca > 0 ? lerp(0.45, 1, fase(c.t, c.troca, 0.4)) : 1;
      var bx = ix + lerp(A[0], B[0], ph) * iw, by = iy + lerp(A[1], B[1], pv) * ih + (1 - ent) * (i > 1 ? 10 : 0), bw = lerp(A[2], B[2], ph) * iw, bh = Math.max(2, lerp(A[3], B[3], pv) * ih);
      if (i === 3) { cta = [bx, by, bw, bh]; parte(ctx, N, 3, bx, by, bw, bh, ent, k, t, batida >= 0 && batida < 0.3); }
      else parte(ctx, N, i, bx, i ? by : iy - 1, bw, bh, ent, k, t);
    }
    if (cta && batida >= 0 && batida < 0.9) { onda(ctx, cta[0] + cta[2] * 0.5, cta[1] + cta[3] / 2, 34, batida / 0.55, COR.t1); onda(ctx, cta[0] + cta[2] * 0.5, cta[1] + cta[3] / 2, 20, (batida - 0.08) / 0.45, COR.t1); }
    ctx.restore();
    /* ao lado do celular, o momento do cliente daquele negócio */
    var aparece = lim((f - 0.7) / 0.3);
    if (aparece > 0.01) {
      var b = card.btn, livre = m.xl - 9 - (b.x + 3), ew = Math.min(livre, 250), ex = m.xl - 9 - ew, ey = m.yt + 3, eh = m.yb - ey - 7;
      var tocou = c.toque > 0 && c.fone === 1 ? c.t - c.toque : -1;
      if (ew > 70) {
        MOMENTOS[N.acao](ctx, ex, ey, ew, eh, tocou, k * aparece * fase(c.t, c.desde + 0.45, 0.3), t, c.t - c.desde);
        /* o toque sai do botão do celular e vai até lá */
        if (cta && tocou >= 0 && tocou < 0.42) { var u = senoide(tocou / 0.42), px = lerp(cta[0] + 6, ex + ew * 0.5, u), py = lerp(cta[1] + cta[3] / 2, ey + eh * 0.6, u) - Math.sin(PI * u) * 24; disco(ctx, px, py, 3.5, COR.t1, k); linha(ctx, px, py, lerp(px, cta[0], 0.25), lerp(py, cta[1], 0.25), COR.ac2, 0.7 * k, 1.5); }
      }
    }
    ctx.restore();
  }
  /* um relógio de mostrador, com a hora cheia: aro, ponteiro grande no doze e o pequeno na hora */
  function reloginho(ctx, x, y, r, hora, cor, a) {
    aro(ctx, x, y, r, cor, a, 1.4);
    var an = -PI / 2 + TAU * hora / 12;
    ctx.lineCap = 'round';
    linha(ctx, x, y, x, y - r * 0.64, cor, a, 1.4);
    linha(ctx, x, y, x + Math.cos(an) * r * 0.52, y + Math.sin(an) * r * 0.52, cor, a, 1.8);
    ctx.lineCap = 'butt';
  }
  /* o que acontece quando o cliente toca no botão: u = tempo desde o toque (-1: ainda não tocou) */
  var MOMENTOS = {
    /* padaria: o mapa até a porta dela */
    caminho: function (ctx, x, y, w, h, u, a, t) {
      if (a <= 0.01) return;
      var N = NEG[0], anda = u < 0 ? 0 : senoide((u - 0.25) / 1.1), fx = x + w - 54, fy = y + h * 0.3, i;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      [[0.0, 0.34, 1, 0.3], [0, 0.84, 1, 0.8]].forEach(function (r) { linha(ctx, x + w * r[0], y + h * r[1], x + w * r[2], y + h * r[3], COR.ac3, 0.32 * a, 7); });
      [0.2, 0.52].forEach(function (v) { linha(ctx, x + w * v, y, x + w * (v - 0.05), y + h, COR.ac3, 0.32 * a, 7); });
      ctx.restore();
      /* a fachada da padaria */
      cheia(ctx, fx, fy + 12, 50, h - fy + y - 12, 2, COR.bg, a); oca(ctx, fx + 3, fy + 14, 44, h - fy + y - 14, 2, COR.t1, a, 1.25);
      toldo(ctx, fx, fy + 12, 50, 15, 1, a, 5);
      cheia(ctx, fx + 9, fy + 33, 14, h - fy + y - 33, 1.5, u > 1.3 ? COR.ac : COR.ac3, a); oca(ctx, fx + 28, fy + 33, 13, 14, 1.5, COR.ac, a, 1.25);
      disco(ctx, fx + 25, fy + 1, 10, COR.bg, a); aro(ctx, fx + 25, fy + 1, 10, COR.ac, a, 1.25); peca(ctx, 'pao', fx + 25, fy + 1.5, 15, COR.t1, a, 0, 1.2);
      /* o cliente é um ponto que pulsa; o caminho sai dele pelas ruas */
      var naRua = function (px, base) { return [px, y + h * (base - 0.04 * (px - x) / w)]; };   /* as duas ruas descem 4% da largura */
      var inicio = naRua(x + 10, 0.34), x0 = inicio[0], y0 = inicio[1], pts = [inicio, [x + w * 0.504, y + h * 0.32], [x + w * 0.479, y + h * 0.821], naRua(fx + 16, 0.84)];
      disco(ctx, x0, y0, 4, COR.t1, a); aro(ctx, x0, y0, 7 + 3 * Math.abs(Math.sin(t * 3)), COR.t1, 0.6 * a, 1);
      if (anda > 0) {
        var c = caminho(); for (i = 0; i < pts.length; i++) ate(c, pts[i][0], pts[i][1]);
        var p = []; for (i = 0; i < 40; i++) p.push(ponto(c, total(c) * anda * i / 39));
        tracejar(ctx, [4, 3.5]); riscar(ctx, p, 2.5, COR.t1, a); tracejar(ctx, []);
        var ponta = p[39]; if (anda < 1) disco(ctx, ponta[0], ponta[1], 3.5, COR.ac, a);
      }
      if (u > 1.35) { var cai = salto(u, 1.35, 0.4); peca(ctx, 'pino', fx + 25, fy - 22 + (1 - Math.min(1, cai)) * -14, 22 * Math.min(1.15, cai), COR.ac, a, 0, 2); onda(ctx, fx + 25, fy - 11, 22, (u - 1.5) / 0.5, COR.t1); }
    },
    /* barbearia: um relógio grande cujos ponteiros giram e param na hora marcada; ao lado, três horários e um ganha o certo */
    hora: function (ctx, x, y, w, h, u, a, t) {
      if (a <= 0.01) return;
      var R = Math.min(h * 0.44, w * (w < 150 ? 0.235 : 0.27), 46), cx = x + R + 2, cy = y + h * 0.54, sx = cx + R + 11, sw = x + w - sx, i;
      /* parado em dez e dez; no toque, duas voltas que vão freando até as três em ponto */
      var g = u < 0 ? 0 : saida((u - 0.05) / 0.85), minuto = lerp(-PI / 2 + TAU / 6, -PI / 2 + TAU * 2, g), horas = lerp(-PI / 2 + TAU * 10.15 / 12, -PI / 2 + TAU * 15 / 12, g);
      disco(ctx, cx, cy, R, COR.tinta, a);
      if (u >= 0.9) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R - 5, -PI / 2, -PI / 2 + TAU / 4 * saida((u - 0.9) / 0.3)); ctx.closePath(); ctx.fillStyle = rgba(COR.ac3, 0.55 * a); ctx.fill(); }
      aro(ctx, cx, cy, R - 1, COR.t1, a, 2.5);
      for (i = 0; i < 12; i++) { var an = i * TAU / 12, dentro = R - (i % 3 ? 7 : 10); linha(ctx, cx + Math.cos(an) * dentro, cy + Math.sin(an) * dentro, cx + Math.cos(an) * (R - 4.5), cy + Math.sin(an) * (R - 4.5), i % 3 ? COR.ac3 : COR.ac2, a, i % 3 ? 1.25 : 2); }
      ctx.lineCap = 'round';
      linha(ctx, cx, cy, cx + Math.cos(horas) * R * 0.46, cy + Math.sin(horas) * R * 0.46, COR.ac, a, 4);
      linha(ctx, cx, cy, cx + Math.cos(minuto) * R * 0.72, cy + Math.sin(minuto) * R * 0.72, COR.t1, a, 2.5);
      ctx.lineCap = 'butt';
      disco(ctx, cx, cy, 3.2, COR.t1, a);
      if (u >= 0.9) onda(ctx, cx, cy, R + 9, (u - 0.9) / 0.55, COR.t1);
      if (sw < 22) return;
      var sh = Math.min(28, (h - 6) / 3 - 4), topo = cy - (sh * 3 + 10) / 2, vez = u < 0 || u >= 0.9 ? -1 : Math.floor(u / 0.15) % 3;
      /* cada faixa é um horário: o reloginho marca a hora dela (duas, três, quatro) e, ao lado, o que há nela:
         a tesoura (ocupado), a cadeira vazia (livre) e, no toque, o certo na das três */
      var rr = Math.min(sh * 0.31, 9, sw * 0.14), li = sh * 0.7, pm = entre(sw * 0.08, 3, 10), cad = Math.min(sh * 0.96, sw - rr * 2 - pm * 2 - 3), cabeDois = sw >= rr * 2 + li + pm * 2 + 2;   /* em 320 ainda cabem os dois */
      for (i = 0; i < 3; i++) {
        var sy = topo + i * (sh + 5), marcado = i === 1 && u >= 0.9, ym = sy + sh / 2;
        var ox = cabeDois ? sx + pm + rr : sx + sw / 2, ix = sx + sw - pm - li / 2;
        if (marcado) {
          var s = salto(u, 0.9, 0.34); cheia(ctx, sx - (s - 1) * 4, sy - (s - 1) * sh / 2, sw + (s - 1) * 8, sh * s, 5, COR.ac, a);
          reloginho(ctx, ox, ym, rr, 3, COR.tinta, a);
          if (cabeDois) certo(ctx, ix, ym, li * s, COR.tinta, a, 2.5);
          onda(ctx, sx + sw / 2, ym, 30, (u - 1.0) / 0.6, COR.t1);
        } else if (i === 0) {
          cheia(ctx, sx, sy, sw, sh, 5, COR.st, 0.42 * a);
          reloginho(ctx, ox, ym, rr, 2, COR.ac2, 0.6 * a);
          if (cabeDois) peca(ctx, 'tesoura', ix, ym, li, COR.ac2, 0.8 * a, 0, 1.25);
        } else {
          oca(ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, 5, i === vez ? COR.t1 : COR.ac, a, i === vez ? 2 : 1.25);
          reloginho(ctx, ox, ym, rr, i + 2, COR.t1, a);
          if (cabeDois) cadeirinha(ctx, sx + sw - pm - cad * 0.45, ym, cad, COR.t1, a);
        }
      }
    },
    /* floricultura: o buquê saindo para entrega e chegando na porta */
    entrega: function (ctx, x, y, w, h, u, a, t) {
      if (a <= 0.01) return;
      var chao = y + h - 5, px = x + w - 46, anda = u < 0 ? 0 : senoide((u - 0.2) / 1.2), fx = lerp(x + 25, px - 24, anda), pula = anda > 0 && anda < 1 ? Math.abs(Math.sin(u * 22)) * 1.5 : 0, i;
      linha(ctx, x, chao, x + w, chao, COR.ac3, a, 2);
      tracejar(ctx, [7, 7]); linha(ctx, x, chao + 4, x + w, chao + 4, COR.st, a, 1); tracejar(ctx, []);
      /* a casa de quem recebe */
      forma2(ctx, px, chao, 1, [[-2, -46], [22, -70], [46, -46]], COR.ac3, a);
      oca(ctx, px + 2, chao - 46, 40, 46, 1, COR.t1, a, 1.25);
      cheia(ctx, px + 13, chao - 30, 17, 30, 2, u > 1.4 ? COR.ac : COR.ac3, a);
      oca(ctx, px + 8, chao - 42, 8, 7, 1, COR.ac2, a, 1); oca(ctx, px + 28, chao - 42, 8, 7, 1, COR.ac2, a, 1);
      var sai = u < 0 ? 1 : 1 - lim((u - 1.45) / 0.25);
      furgao(ctx, fx, chao - 13 - pula, 38, a, COR.t1, COR.bg);
      /* os riscos da velocidade nascem dentro do desenho: nunca em cima da borda do cartão */
      if (anda > 0.02 && anda < 0.98) for (i = 0; i < 3; i++) if (fx - 32 - i * 3 > x + 3) linha(ctx, fx - 32 - i * 3, chao - 24 + i * 7, Math.max(x + 1, fx - 47 - i * 5), chao - 24 + i * 7, COR.ac2, a * (1 - i * 0.2), 1.5);
      if (u < 0.2) buque(ctx, x + w * 0.3, y + h * 0.28, Math.min(h * 0.46, 54), a, t);
      else if (u > 1.4) { var s = salto(u, 1.4, 0.45), bs = Math.min(h * 0.74, w * 0.52, 84), bx = Math.max(x + bs * 0.52, px - bs * 0.62 - 8); buque(ctx, lerp(px + 20, bx, Math.min(1, s)), lerp(chao - 18, y + h * 0.37, Math.min(1, s)), bs * s, a, t); onda(ctx, bx, y + h * 0.37, 52, (u - 1.65) / 0.6, COR.t1); }
      else buque(ctx, lerp(x + w * 0.3, fx - 8, lim(u / 0.2)), lerp(y + h * 0.28, chao - 18, lim(u / 0.2)), 54 * (1 - lim(u / 0.2) * 0.8), a * sai, t);
    },
    /* pet shop: o banho marcado, com a pata no dia */
    banhoMarcado: function (ctx, x, y, w, h, u, a, t) {
      if (a <= 0.01) return;
      var bs = Math.min(h * 0.86, w * 0.56, 96), cw = Math.min(w - bs - 8, 74), cx = x + w - cw, cy = y + h * 0.14, ch = h * 0.82, i;
      banho(ctx, x + bs * 0.54, y + h - bs * 0.48, bs, a, t);
      if (cw < 30) return;
      cheia(ctx, cx, cy, cw, ch, 6, COR.bg, a); oca(ctx, cx, cy, cw, ch, 6, COR.t1, a, 1.25); cheia(ctx, cx, cy, cw, 15, 5, COR.ac3, a);
      linha(ctx, cx + cw * 0.28, cy - 4, cx + cw * 0.28, cy + 6, COR.t1, a, 2.25); linha(ctx, cx + cw * 0.72, cy - 4, cx + cw * 0.72, cy + 6, COR.t1, a, 2.25);
      /* um mês: casas quadradas, vazadas e claras, o fim de semana mais apagado */
      var cols = cw < 66 ? 3 : 4, lins = cols === 3 ? 3 : 4, gx = (cw - 8) / cols, gy = (ch - 21) / lins, lado = Math.min(gx, gy) * 0.74, alvo = cols + 1 + (cols === 4 ? 1 : 0), qx, qy;
      for (i = 0; i < cols * lins; i++) { qx = cx + 4 + gx * (i % cols + 0.5); qy = cy + 18.5 + gy * (Math.floor(i / cols) + 0.5); oca(ctx, qx - lado / 2, qy - lado / 2, lado, lado, 2, i % cols === cols - 1 ? COR.ac3 : COR.ac2, a, 1.25); }
      if (u >= 0.55) { var s = salto(u, 0.55, 0.4); qx = cx + 4 + gx * (alvo % cols + 0.5); qy = cy + 18.5 + gy * (Math.floor(alvo / cols) + 0.5); disco(ctx, qx, qy, 12 * s, COR.ac, a); peca(ctx, 'pata', qx, qy + 0.5, 16.5 * s, COR.tinta, a, 0, 1); onda(ctx, qx, qy, 30, (u - 0.7) / 0.6, COR.t1); }
    }
  };
  DESENHAR.site = cenaSite;
})();
