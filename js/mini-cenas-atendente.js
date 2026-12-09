/* CENA Atendente: a loja baixa a porta à noite e as perguntas continuam respondidas.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var B = window.BEYON;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, E = M.E, lim = M.lim, entre = M.entre, lerp = M.lerp, suave = M.suave, saida = M.saida,
    senoide = M.senoide, fase = M.fase, salto = M.salto, rgba = M.rgba, tracejar = M.tracejar, caixa = M.caixa, cheia = M.cheia, oca = M.oca,
    disco = M.disco, linha = M.linha, pena = M.pena, forma2 = M.forma2, peca = M.peca, sol = M.sol, lua = M.lua, certo = M.certo, toldo = M.toldo,
    banho = M.banho, finosNasLinhas = M.finosNasLinhas, PERGUNTAS = M.PERGUNTAS, fimDaCena = M.fimDaCena, abrindo = M.abrindo,
    entrarNaJanela = M.entrarNaJanela, DESENHAR = M.DESENHAR;

  /* --- Atendente: a porta da loja desce à noite e as perguntas continuam sendo respondidas --- */
  function fachada(ctx, x, y, w, h, c, k, parado, comJanela) {
    /* o céu: lua e estrelas; no fim o sol nasce no lugar dela */
    var manha = suave((c.t - 6.1) / 0.8), lx = x + w * 0.2, ly = y + 15;
    if (manha < 1) {
      lua(ctx, lx, ly + manha * 10, 8, COR.t1, k * (1 - manha) * fase(c.t, 0.35, 0.4));
      [[0.42, 8], [0.74, 22], [0.9, 8]].forEach(function (e, i) { disco(ctx, x + w * e[0], y + e[1], 1.2, COR.ac2, k * (1 - manha) * fase(c.t, 0.5 + i * 0.15, 0.3)); });
    }
    if (manha > 0) sol(ctx, lx + 1, ly + 10 * (1 - manha), 5, COR.t1, k * manha);
    /* a loja: paredes, o telhado com a placa da pata, o toldo e a porta de enrolar descendo */
    var chao = y + h, topo = y + 36, pw = w - 6, px = x + 3, nasce = comJanela ? 1 : fase(c.t, 0.15, 0.35);
    pena(ctx, COR.ac2, k * nasce, 1.25); ctx.beginPath(); ctx.moveTo(px + 2, chao); ctx.lineTo(px + 2, topo); ctx.lineTo(px + pw / 2, topo - 20); ctx.lineTo(px + pw - 2, topo); ctx.lineTo(px + pw - 2, chao); ctx.stroke(); ctx.lineCap = 'butt';
    disco(ctx, px + pw / 2, topo - 5, 10, COR.ac, k * nasce);
    peca(ctx, 'pata', px + pw / 2, topo - 4.5, 15, COR.tinta, k * nasce, 0, 1);
    toldo(ctx, px - 1, topo + 8, pw + 2, 13, comJanela ? 1 : salto(c.t, 0.25, 0.4), k * nasce, 5);
    var vy = topo + 25, vh = chao - vy, vx = px + 9, vw = pw - 18, desce = suave((c.t - 0.55) / 0.7) * (1 - manha);
    oca(ctx, vx, vy, vw, vh, 2, COR.ac3, k * nasce, 1);
    if (desce < 0.98) banho(ctx, vx + vw * 0.5, vy + vh * 0.52, Math.min(vw * 0.82, vh * 1.02), k * nasce * (1 - desce), manha > 0.5 && !parado ? c.t : 0);
    if (desce > 0.01) {
      var fundo = vy + vh * desce;
      cheia(ctx, vx + 0.5, vy, vw - 1, fundo - vy, 0, COR.bg, k);
      for (var ly2 = fundo; ly2 > vy + 1; ly2 -= 5) linha(ctx, vx + 1, ly2, vx + vw - 1, ly2, COR.ac2, k * 0.75, 1);
      linha(ctx, vx, fundo, vx + vw, fundo, COR.t1, k, 2);
      disco(ctx, vx + vw / 2, fundo - 3, 1.8, COR.t1, k);
    }
  }
  /* o texto vai por B.texto/B.largura (js/core.js): fillText num canvas da página força o estilo da página inteira */
  function fonteDe(corpo, peso) { return (peso || 500) + ' ' + corpo + 'px Sora, Segoe UI, sans-serif'; }
  function escrever(ctx, texto, x, y, corpo, cor, a, peso, meio) { if (a <= 0.01) return; B.texto(ctx, texto, fonteDe(corpo, peso), rgba(cor, a), x, y, meio ? 'center' : 'left', 'middle'); }
  /* uma folhinha com o dia da semana */
  function dia(ctx, x, y, w, h, nome, a) { cheia(ctx, x, y, w, h, 5, COR.tinta, a); cheia(ctx, x + 2.5, y + 9, w - 5, h - 11.5, 3, COR.t1, a); linha(ctx, x + w * 0.3, y - 2, x + w * 0.3, y + 5, COR.tinta, a, 2.5); linha(ctx, x + w * 0.7, y - 2, x + w * 0.7, y + 5, COR.tinta, a, 2.5); escrever(ctx, nome, x + w / 2, y + 9 + (h - 11.5) / 2 + 0.5, 14, COR.tinta, a, 700, true); }
  function resposta(ctx, tema, x, y, w, h, c, pronta, k) {
    var cy = y + h / 2, a = k * lim(pronta * 8), s = salto(pronta, 0, 0.65);
    if (a <= 0.01) return;
    var r = Math.min(w < 180 ? 11.5 : 14, h * 0.25), sim = x + w - r - 9, fim = sim - r - 8;   /* o certo mora à direita nas três respostas */
    if (tema === 0) {
      /* sábado: o dia, o sol alto e a porta da loja que se abre, com a luz de dentro. De dia, aberto */
      var dw = Math.min(38, w * 0.23), e0 = x + dw + 12, vago = fim - e0, sr2 = entre(vago * 0.11, 5, 7), pw = Math.min(30, vago - (sr2 + 5.5) * 2 - 6), px = e0 + vago - pw - 1, abre = suave((pronta - 0.12) / 0.55);
      dia(ctx, x + 8, y + 9, dw, h - 16, 'sáb', a * lim((pronta - 0.27) / 0.1));   /* só com a placa já inteira sobre ele: a palavra nunca aparece cortada */
      var sx = e0 + (px - 4 - e0) / 2, sy2 = lerp(cy + 4, cy - 5, abre), q2;
      /* um disco cheio com os raios soltos: nunca um aro com miolo, que lia como alvo */
      disco(ctx, sx, sy2, sr2, COR.tinta, a);
      for (q2 = 0; q2 < 8; q2++) { var ar = q2 * TAU / 8; linha(ctx, sx + Math.cos(ar) * (sr2 + 2.4), sy2 + Math.sin(ar) * (sr2 + 2.4), sx + Math.cos(ar) * (sr2 + 5.4), sy2 + Math.sin(ar) * (sr2 + 5.4), COR.tinta, a, 2); }
      var py = y + h * 0.31, chao = y + h - 6;
      toldoDaPlaca(ctx, px - 4, y + 6, pw + 8, py - y - 6, 4, a);
      cheia(ctx, px, py, pw, chao - py, 1.5, COR.tinta, a);
      cheia(ctx, px + 2.5, py + 2.5, pw - 5, chao - py - 2.5, 1, COR.t1, a * lim(abre * 3));
      /* a folha da porta gira na dobradiça: fechada tapa o vão; aberta fica de lado */
      var folhaW = (pw - 5) * lerp(1, 0.34, abre), recuo = 3.5 * abre, hx = px + 2.5;
      forma2(ctx, 0, 0, 1, [[hx, py + 2.5], [hx + folhaW, py + 2.5 + recuo], [hx + folhaW, chao - recuo], [hx, chao]], COR.ac3, a);
      disco(ctx, hx + folhaW - 2.5, (py + chao) / 2 + 1, 1.5, COR.tinta, a);
      linha(ctx, e0 - 1, chao + 0.5, px + pw + 4, chao + 0.5, COR.tinta, a, 1.5);
    } else if (tema === 1) {
      /* o endereço: as ruas, o caminho andando e o alfinete na porta */
      ctx.save(); caixa(ctx, x, y, w, h, 12); ctx.clip();
      [0.22, 0.52].forEach(function (u) { linha(ctx, x + w * u, y, x + w * (u - 0.07), y + h, COR.ac3, a, 6); });
      linha(ctx, x, y + h * 0.74, x + w, y + h * 0.62, COR.ac3, a, 6);
      var anda = lim((pronta - 0.1) / 0.62), larga = fim - x, mx = x + 13, m1 = x + larga * 0.32, y0 = y + h * 0.36;
      /* a loja primeiro; o alfinete fica sempre antes dela, com folga, por mais estreito que seja */
      var lx = fim - Math.min(24, larga * 0.24), lw = fim - lx, pinoX = Math.min(x + larga * 0.64 + 9, lx - 15), m2 = pinoX - 9;
      m1 = Math.min(m1, m2 - 8);
      pena(ctx, COR.tinta, a, 2.25); tracejar(ctx, [4, 4]); ctx.beginPath(); ctx.moveTo(mx, y + h * 0.73);
      ctx.lineTo(lerp(mx, m1, lim(anda * 3)), y + h * 0.71);
      if (anda > 0.33) ctx.lineTo(m1, lerp(y + h * 0.71, y0 + 3, lim(anda * 3 - 1)));
      if (anda > 0.66) ctx.lineTo(lerp(m1, m2, lim(anda * 3 - 2)), y0 + 2);
      ctx.stroke(); tracejar(ctx, []); ctx.restore();
      disco(ctx, mx, y + h * 0.73, 3.5, COR.tinta, a);
      /* o destino aparece junto com a placa (a loja e o alfinete); o caminho anda até ele e, na chegada, o alfinete pulsa */
      peca(ctx, 'pino', pinoX, cy - 3, 28 * salto(pronta, 0, 0.32) * (1 + 0.14 * Math.sin(PI * lim((pronta - 0.7) / 0.22))), COR.tinta, a, 0, 2.25);
      var tt = y + h * 0.29; oca(ctx, lx + 2, tt + 11, lw - 4, h * 0.38, 0.5, COR.tinta, a, 2); cheia(ctx, lx + lw / 2 - 3.5, tt + 11 + h * 0.15, 7, h * 0.23, 1, COR.tinta, a);
      toldoDaPlaca(ctx, lx - 2, tt, lw + 4, 14, 3, a);
    } else {
      /* banho e tosa: o cachorro na banheira e a tesoura */
      var bw = Math.min(h * 1.2, (fim - x - 8) * 0.64), bx = x + 6 + bw / 2, resto2 = fim - (x + 6 + bw), tr = Math.max(8, Math.min(h / 2 - 7, resto2 / 2 - 2)), tx = x + 6 + bw + resto2 / 2 + 1;
      cheia(ctx, x + 6, y + 4, bw, h - 8, 9, COR.tinta, a); banho(ctx, bx, cy + 1, Math.min(bw * 0.9, (h - 8) * 1.04) * Math.min(1.04, s), a, 0);
      var s2 = salto(pronta, 0.12, 0.65);
      disco(ctx, tx, cy, tr * s2, COR.tinta, a); peca(ctx, 'tesoura', tx, cy, tr * 1.35 * s2, COR.t1, a, 0, 1.75);
    }
    var q = salto(pronta, 0.68, 0.32);
    if (q > 0.02) { disco(ctx, sim, cy, r * q, COR.tinta, a); certo(ctx, sim, cy, r * 1.35 * q, COR.ac, a, 2.75); }
  }
  /* o toldo sobre a placa turquesa: gomos escuros e claros, barra recortada e um contorno escuro que o separa do fundo */
  function toldoDaPlaca(ctx, x, y, w, alt, n, a) {
    var lg = w / n;
    for (var i = 0; i < n; i++) {
      forma2(ctx, x + i * lg, y, 1, [[0, 0], [lg, 0], [lg, alt - 3], [lg / 2, alt + 3, 0, alt - 3]], i % 2 ? COR.t1 : COR.tinta, a);
      ctx.lineWidth = 1.25; ctx.strokeStyle = rgba(COR.tinta, a); ctx.stroke();
    }
    linha(ctx, x - 0.5, y, x + w + 0.5, y, COR.tinta, a, 2);
  }
  /* o balão da pergunta: um contorno só, com o canto de baixo à esquerda em ponta (quem fala é o cliente) */
  function balaoDoCliente(ctx, x, y, w, h) {
    var r = Math.min(12, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, 1.5); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  var PAR = { sai: 0.26, dura: 0.22 };   /* o par anterior sai inteiro antes de a pergunta seguinte aparecer */
  function pares(msgs) {
    var lista = [], i;
    for (i = 0; i < msgs.length; i++) {
      if (msgs[i].zero) continue;
      var resp = msgs[i + 1] && msgs[i + 1].zero && msgs[i + 1].tema === msgs[i].tema ? msgs[i + 1] : null;
      lista.push({ q: msgs[i], r: resp });
    }
    return lista;
  }
  function cenaConversa(ctx, card, m, k, g, x, y, mini) {
    var c = card.c, cw = Math.min(m.w - Math.max(64, m.w * 0.29) - 25, 230), lw = m.w - cw - 25;   /* a conversa tem largura de leitura; a loja fica com o resto */
    var fx = m.xl + 6, cx0 = fx + lw + 12, cx1 = cx0 + cw - 2, chao = m.yb - 8;
    var parado = c.t >= fimDaCena(card);
    finosNasLinhas(ctx, mini, x, y, g, [m.xl + 7, chao + 0.5, m.xr - 7, chao + 0.5], [cx0 - 6, m.yt + 12, cx0 - 6, chao], [COR.ac3, COR.st], [1.25, 1]);
    var nascendo = abrindo(card, g);
    if (nascendo) k = suave((g - 0.16) / 0.34);
    if (k <= 0.01) return;
    ctx.save(); if (nascendo) entrarNaJanela(ctx, m, g, x, y, mini);
    fachada(ctx, fx, m.yt + 3, lw, chao - m.yt - 3, c, k, parado, !E.reduzido && card.g.alvo === 1);
    var util = chao - (m.yt + 8) - 2, qh = Math.min(34, util * 0.33), vao = 8, rh = Math.min(58, util - qh - vao - 4);
    var qy = m.yt + 8 + (util - qh - vao - rh) / 2, ry = qy + qh + vao, rw = Math.min(cw - 10, 204), rx = cx1 - rw;
    var lista = pares(c.msgs), p;
    ctx.save(); ctx.beginPath(); ctx.rect(cx0 - 3, m.yt + 3, cw + 7, chao - m.yt - 3); ctx.clip();
    for (p = 0; p < lista.length; p++) {
      var par = lista[p], chega = fase(c.t, par.q.t, 0.28), prox = lista[p + 1];
      if (chega <= 0) continue;
      var sai = prox ? lim((c.t - (prox.q.t - PAR.sai)) / PAR.dura) : 0;
      if (sai >= 1) continue;
      var kk = k * (1 - sai), desloca = (1 - chega) * 8 - suave(sai) * 16;
      /* a pergunta do cliente, curta, do jeito que ele escreveria */
      var texto = PERGUNTAS[par.q.tema], corpo = cw < 170 ? 12 : 14;
      if (B.largura(ctx, texto, fonteDe(corpo)) + 22 > cw - 2) corpo -= 1;
      var w0 = Math.min(cw - 2, B.largura(ctx, texto, fonteDe(corpo)) + 24) * lerp(0.6, 1, chega);
      balaoDoCliente(ctx, cx0 + 0.5, qy + desloca, w0, qh); ctx.lineWidth = 1.5; ctx.strokeStyle = rgba(COR.t1, 0.9 * kk * chega); ctx.stroke();
      ctx.save(); balaoDoCliente(ctx, cx0 + 0.5, qy + desloca, w0, qh); ctx.clip();
      escrever(ctx, texto, cx0 + 12, qy + desloca + qh / 2 + 0.5, corpo, COR.t1, kk * fase(c.t, par.q.t + 0.06, 0.22), 500);
      ctx.restore();
      if (!par.r) continue;
      var escreve = fase(c.t, par.q.t + 0.12, 0.22);   /* os três pontinhos vêm logo atrás da pergunta */
      if (escreve <= 0) continue;
      var pronta = lim((c.t - par.r.t) / 0.65), w1 = lerp(50, rw, saida(pronta * 1.8)), dx = cx1 - w1, yy = ry + desloca;
      if (pronta <= 0.001) {
        oca(ctx, dx, yy + rh / 2 - 15, w1, 30, 12, COR.ac, kk * escreve, 1.5);
        var vez = Math.floor(c.t / 0.11) % 3;
        for (var d = 0; d < 3; d++) disco(ctx, dx + 15 + d * 10, yy + rh / 2, vez === d ? 3.2 : 2.2, vez === d ? COR.t1 : COR.ac3, kk * escreve);
      } else {
        var alto = lerp(30, rh, saida(pronta * 2));
        cheia(ctx, dx, yy + (rh - alto) / 2, w1, alto, 12, COR.ac, kk);
        /* o que vai dentro já está no lugar final e aparece junto com a placa que se abre */
        ctx.save(); caixa(ctx, dx, yy + (rh - alto) / 2, w1, alto, 12); ctx.clip();
        resposta(ctx, par.r.tema, cx1 - rw, yy, rw, rh, c, pronta, kk);
        ctx.restore();
      }
    }
    ctx.restore();
    /* a faísca: do núcleo até a resposta que vai nascer */
    for (var f = 0; f < c.msgs.length; f++) {
      var mm = c.msgs[f]; if (!mm.zero) continue;
      var s = (c.t - (mm.t - 0.62)) / 0.24;
      if (s > 0 && s < 1) { var e = senoide(s), px = lerp(x, cx1 - 26, e), py = lerp(y, ry + rh / 2, e); disco(ctx, px, py, 3, COR.t1, k); linha(ctx, px, py, lerp(px, x, 0.3), lerp(py, y, 0.3), COR.ac2, 0.8 * k, 1.5); }
    }
    ctx.restore();
  }
  DESENHAR.conversa = cenaConversa;
})();
