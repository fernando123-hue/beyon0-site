/* O PALCO: um mini só, que viaja pela margem de um cartão ao outro, encaixa no botão e abre a cena.
   Parte das cenas do mini (prévia r10 aprovada pelo dono): o código e os tempos são os dela. Baixado sob demanda
   por js/mini-cenas.js. */
(function () {
  'use strict';
  var M = window.BZMiniCenas;
  var TAU = M.TAU, PI = M.PI, COR = M.COR, MARGEM = M.MARGEM, VAO_MIN = M.VAO_MIN, E = M.E, escala = M.escala, lim = M.lim, entre = M.entre,
    lerp = M.lerp, suave = M.suave, saida = M.saida, senoide = M.senoide, rgba = M.rgba, mola = M.mola, rigidez = M.rigidez, andar = M.andar,
    fixar = M.fixar, caminho = M.caminho, ate = M.ate, quina = M.quina, total = M.total, ponto = M.ponto, arcoPts = M.arcoPts, riscar = M.riscar,
    tracejar = M.tracejar, tracar = M.tracar, disco = M.disco, aro = M.aro, onda = M.onda, linha = M.linha, ajustar = M.ajustar, limpar = M.limpar,
    focarSemRolar = M.focarSemRolar, $ = M.$, todos = M.todos, criarMini = M.criarMini, avancar = M.avancar, pulsar = M.pulsar, zerar = M.zerar,
    medidas = M.medidas, desenharMini = M.desenharMini, soltarArcos = M.soltarArcos, forma = M.forma, arcosNaForma = M.arcosNaForma, ORC = M.ORC,
    VEZES = M.VEZES, novaCena = M.novaCena, fimDaCena = M.fimDaCena, proximoNegocio = M.proximoNegocio, moldura = M.moldura, DESENHAR = M.DESENHAR,
    animaCena = M.animaCena, cenaPronta = M.cenaPronta, mexer = M.mexer;

  /* ==================== o palco: um mini só, que passa de um cartão ao outro ====================
     Tudo é UMA conta contínua: a posição dele é uma distância (s) num caminho que liga os pontos de
     encaixe pela margem. Toque rápido, ida e volta ou toque no meio só trocam o destino dessa conta:
     ela segue de onde está, com a velocidade que tem. Nada some e nada salta. */
  var SUBIDA = 22;   /* px acima do botão onde ele se alinha antes de descer */
  var VIAGEM = { primeira: 40, passagem: 120 };   /* rigidez da mola: a 1ª chegada é a aprovada (a do site) */
  var ESPERA = 2.5;       /* s com a cena terminada e ninguém tocando antes de ele seguir sozinho */
  var CONVITE = { apos: 0.35, dura: 1.2 };   /* o toque ilustrado em cima do desenho, uma vez */
  var TOQUES_SOZINHO = 3;   /* r10: toques que o mini dá sozinho na conversa e no orçamento */
  var NEGOCIOS_A_MOSTRAR = 3;   /* depois do primeiro, os outros três, uma volta só */
  var mqDedo = window.matchMedia ? window.matchMedia('(hover: none), (pointer: coarse)') : { matches: false };

  function criarPalco(el) {
    var P = { el: el, cards: [], vis: [], mini: criarMini(true), s: mola(0, VIAGEM.primeira, 1), alvo: -1, fixo: -1, fixoY: 0, velRol: 0, yAntes: window.pageYOffset, calmo: 1, pousos: 0, rota: null, W: 0, tf: '', passeio: 0, sobre: -1, espera: false };
    todos('[data-cena]', el).forEach(function (art) {
      /* o quadro guardado: o desenho do cartão onde o mini não está, parado e apagado (pintado uma vez só) */
      var guarda = document.createElement('canvas');   /* fora da tela: depois é carimbado no canvas do próprio cartão */
      var canvas = document.createElement('canvas'); canvas.className = 'mini-cenas__camada'; canvas.setAttribute('aria-hidden', 'true'); el.appendChild(canvas);
      var toqueBtn = document.createElement('button'); toqueBtn.type = 'button'; toqueBtn.className = 'mini-cenas__alvo'; toqueBtn.setAttribute('aria-label', 'Mexer no desenho'); var tit = $('h3', art); if (tit && tit.getAttribute('id')) toqueBtn.setAttribute('aria-describedby', tit.getAttribute('id')); toqueBtn.hidden = true;
      art.insertBefore(toqueBtn, $('[data-mini-acoes]', art).nextSibling);   /* depois dos botões: quem avança com Tab chega ao desenho que acabou de abrir */
      var card = { el: art, tipo: art.getAttribute('data-cena'), canvas: canvas, guarda: guarda, gy: 0, gh: 0, gk: 0, pintado: -1, tela: null, toque: toqueBtn, c: null, vez: 0, g: mola(0, 62, 0.9), alt: mola(0, 130, 0.58), fone: mola(0, 90, 0.74),
        blocos: [0, 1, 2, 3].map(function () { return mola(0, 110, 0.72); }), solto: null, ign: -1, sai: -1, marca: 0, fora: 99, sujo: false, btn: null, dock: { x: 0, y: 0 }, s: 0, alto: 128, folga: 5, cabe: true, topo: 0, vagaY: 0,
        ocioso: 0, volta: 0, tocado: false, convite: -1, convidou: false };
      card.c = novaCena(card);
      P.cards.push(card);
    });
    if (P.cards.length > 2 && window.console && console.warn) console.warn('[beyon] o palco do mini conta com dois cartões; o terceiro e os seguintes não entram no caminho');   /* (revisão do PR 405) */
    var mc = document.createElement('canvas'); mc.className = 'mini-cenas__camada'; mc.setAttribute('aria-hidden', 'true'); mc.style.width = mc.style.height = '160px'; el.appendChild(mc);
    P.miniCanvas = mc; P.miniTela = null;
    P.cards.forEach(function (card) {
      function eu() { return P.vis.indexOf(card); }
      card.el.addEventListener('click', function (e) {
        if (e.target === card.toque) return;
        irPara(P, eu());
      });
      card.el.addEventListener('focusin', function () { if (!card.devolvendo) irPara(P, eu()); });
      var espera = 0;
      card.el.addEventListener(window.PointerEvent ? 'pointerenter' : 'mouseenter', function (e) { if (window.PointerEvent && e.pointerType !== 'mouse') return; P.sobre = eu(); clearTimeout(espera); espera = setTimeout(function () { irPara(P, eu()); }, 90); });
      card.el.addEventListener(window.PointerEvent ? 'pointerleave' : 'mouseleave', function () { if (P.sobre === eu()) P.sobre = -1; clearTimeout(espera); });
      card.toque.addEventListener('click', function (e) {
        /* no dedo e no mouse o foco não fica no desenho: quando ele fechar, não há foco para devolver */
        if (e.detail !== 0) card.toque.blur();
        if (E.reduzido) {
          if (card.tipo === 'site') { card.vez++; card.c.neg = VEZES.site[card.vez % 4]; cenaPronta(card); }
          else { mexer(card); card.c.pressa = false; card.c.toque = -9; if (card.tipo === 'conversa') card.c.t = card.c.msgs[card.c.msgs.length - 1].t + 2; else { card.c.t = fimDaCena(card); card.c.extra.t = card.c.extra.desde = card.c.t - 3; } }
          desenharPalco(P); return;
        }
        var aberto = P.alvo === eu() && card.g.v > 0.9;
        irPara(P, eu());
        if (!aberto) return;   /* no dedo: o primeiro toque num desenho guardado só chama o mini */
        card.tocado = true; card.convidou = true; card.convite = -1;
        mexer(card); P.mini.carga = 1; pulsar(P.mini, 1); acordar();
      });
    });
    return P;
  }
  function irPara(P, i) {
    if (i < 0 || E.reduzido) return;
    if (M.preferir) M.preferir(P.el);   /* com dois palcos à vista, o mini vem para o que a pessoa escolheu */
    if (i !== 0) P.passeio = 2;   /* a pessoa escolheu: ele não passa mais sozinho de um cartão ao outro */
    P.cards.forEach(function (c) { c.ocioso = 0; });
    P.fixo = i; P.fixoY = window.pageYOffset; P.chegou = true; P.calmo = 1;
    acordar();
  }
  /* a cena terminada sem ninguém tocar: o toque ilustrado e, depois, ele segue sozinho */
  function seguirSozinho(P, c, i, dt) {
    c.ocioso += dt;
    if (!c.convidou && c.ocioso >= CONVITE.apos) { c.convidou = true; c.convite = 0; }
    /* com o ponteiro em cima do cartão a pessoa está olhando: ele não sai dali (os outros negócios ainda passam) */
    var lado = P.modo === 'lado' && P.sobre !== i, passa = -1;
    if (lado && i === 0 && P.passeio === 0) passa = 1;
    else if (lado && i === 1 && P.passeio === 1 && !P.vis[0].tocado && P.vis[0].volta < NEGOCIOS_A_MOSTRAR) passa = 0;
    var outro = passa < 0 && c.tipo === 'site' && !c.tocado && c.volta < NEGOCIOS_A_MOSTRAR;
    var sozinho = passa < 0 && !outro && c.tipo !== 'site' && !c.tocado && (c.autoToques || 0) < TOQUES_SOZINHO;
    if (passa < 0 && !outro && !sozinho) return false;
    if (c.ocioso < ESPERA) return true;
    c.ocioso = 0;
    if (sozinho) { c.autoToques = (c.autoToques || 0) + 1; mexer(c); P.mini.carga = 1; pulsar(P.mini, 1); return true; }
    if (outro) { c.volta++; proximoNegocio(c); pulsar(P.mini, 0.8); }
    else { P.passeio++; P.fixo = passa; P.fixoY = window.pageYOffset; P.chegou = true; P.calmo = 1; }
    return true;
  }
  var GUARDADO = { forca: 0.45, entra: 0.32, junto: 0.35 };   /* junto: o quanto do desenho vivo ainda resta quando o guardado começa a entrar */
  var VAO_DO_TEXTO = 14, ALTO_LADO = 170;   /* lado a lado: o desenho cresce até ficar a esta distância do texto de cada cartão */
  /* o quadro guardado: o desenho do cartão já terminado, pintado uma vez numa figura fora da tela */
  function guardar(card) {
    var g = card.guarda;
    card.gh = 0; card.pintado = -1;
    if (!card.tela || !card.cabe || E.reduzido) return;
    var cima = Math.round(card.btn.y - card.folga - card.alto - 6), h = Math.round(card.btn.y - cima + 4), W = card.tela.W;
    var t = ajustar(g, W, h, 1.5), tmp = criarMini(true), vivo = card.c;
    var c = novaCena(card); c.neg = vivo.neg; c.msgs = vivo.msgs; c.toque = card.tipo === 'site' ? -9 : vivo.toque;
    if (vivo.extra) c.extra = { n: vivo.extra.n, desde: 0, t: 0 };
    var q = { tipo: card.tipo, btn: card.btn, folga: card.folga, alto: card.alto, ign: 9, convite: -1, g: mola(1, 1, 1), alt: mola(1, 1, 1), fone: mola(0, 1, 1), blocos: [0, 1, 2, 3].map(function () { return mola(0, 1, 1); }), solto: soltarArcos(tmp, PI / 2), c: c };
    cenaPronta(q);
    t.ctx.translate(0, -cima); desenharCena(t.ctx, q, card.dock.x, card.dock.y, tmp);
    card.gy = cima; card.gh = h;
  }
  /* quanto do quadro guardado aparece agora. Chegando, ele sai assim que a janela nova começa, e ela já vem com conteúdo */
  function quadroGuardado(card) {
    if (!card.gh) return 0;
    var some = card.solto && card.g.alvo ? suave((card.g.v - 0.02) / 0.17) : 0;   /* sai inteiro e depressa, antes de a janela nova crescer */
    return card.gk * (1 - some) * GUARDADO.forca;
  }
  function medirPalco(P) {
    var pr = P.el.getBoundingClientRect();
    P.W = P.el.clientWidth;
    var antes = P.alvo >= 0 ? P.vis[P.alvo] : null;
    P.vis = P.cards.filter(function (c) { return c.el.offsetWidth > 0; });
    P.cards.forEach(function (card) {
      if (P.vis.indexOf(card) < 0) { card.canvas.width = card.canvas.height = card.guarda.width = card.guarda.height = 0; card.gh = 0; card.sujo = false; return; }
      var ar = card.el.getBoundingClientRect(), b = $('[data-mini-botao]', card.el), br = b.getBoundingClientRect(), vr = $('[data-mini-vaga]', card.el).getBoundingClientRect();
      card.btn = { x: br.left - pr.left, y: br.top - pr.top, w: br.width, h: br.height, fantasma: b.getAttribute('data-mini-botao') === 'vazado' };
      card.folga = card.btn.fantasma ? -0.5 : 5;   /* botão vazado: uma linha só, o encaixe corre na própria borda */
      card.vagaY = vr.top - pr.top;
      card.cabe = card.btn.y - card.vagaY >= VAO_MIN;
      card.alto = entre(card.btn.y - 5 - card.vagaY - 8, 70, 136);
      card.dock = { x: card.btn.x + card.btn.w - 30, y: card.btn.y };
      var antesDaVaga = $('[data-mini-vaga]', card.el).previousElementSibling;
      card.fimTexto = antesDaVaga ? antesDaVaga.getBoundingClientRect().bottom - pr.top : card.vagaY;
      card.br = br; card.ar = ar;
    });
    var ladoALado = P.vis.length === 2 && Math.abs(P.vis[0].btn.y - P.vis[1].btn.y) < 60;
    P.vis.forEach(function (card) {
      if (ladoALado && card.cabe) card.alto = entre(card.btn.y - card.folga - card.fimTexto - VAO_DO_TEXTO, card.alto, ALTO_LADO);
      card.topo = Math.round(Math.min(card.vagaY - 26, card.btn.y - card.alto - 30));
      var h = Math.round(card.btn.y + card.btn.h + 56 - card.topo), br = card.br, ar = card.ar;
      card.canvas.style.top = card.topo + 'px'; card.canvas.style.width = P.W + 'px'; card.canvas.style.height = h + 'px';
      card.tela = ajustar(card.canvas, P.W, h);
      card.toque.style.left = (br.left - ar.left + 4) + 'px'; card.toque.style.width = (br.width - 8) + 'px';
      card.toque.style.top = (br.top - ar.top - 12 - card.alto) + 'px'; card.toque.style.height = (card.alto + 6) + 'px';
      guardar(card);
      if (!card.solto) card.gk = 1;   /* ao abrir ou remedir a página, o quadro já está lá */
    });
    P.miniTela = ajustar(P.miniCanvas, 160, 160);
    P.alvo = antes ? P.vis.indexOf(antes) : -1;
    if (P.fixo >= P.vis.length) P.fixo = -1;
    tracarRota(P);
    if (P.rota) fixar(P.s, P.alvo >= 0 ? P.vis[P.alvo].s : repouso(P));
    P.tf = '';
  }
  /* o caminho: encaixe de um, sobe, vai à margem, desce pela margem, entra e encaixa no outro.
     Lado a lado (computador), a travessia é reta por cima dos botões, no lugar reservado dos desenhos. */
  function tracarRota(P) {
    var v = P.vis, r = 14, gx = P.W - MARGEM, c = caminho(), A = v[0], B = v[1];
    if (!A) { P.rota = null; return; }
    var ax = A.dock.x, ay = A.dock.y - SUBIDA;
    if (!B) {
      var yr = Math.max(10, A.vagaY - 36);
      ate(c, gx, yr); ate(c, gx, ay - r); quina(c, gx, ay - r, gx, ay, gx - r, ay); ate(c, ax + r, ay); quina(c, ax + r, ay, ax, ay, ax, ay + r); ate(c, ax, A.dock.y);
      A.s = total(c); P.modo = 'um';
    } else {
      var bx = B.dock.x, by = B.dock.y - SUBIDA;
      ate(c, ax, A.dock.y); ate(c, ax, ay + r); quina(c, ax, ay + r, ax, ay, ax + r, ay);
      if (Math.abs(A.dock.y - B.dock.y) < 60) {
        ate(c, bx - r, by); quina(c, bx - r, by, bx, by, bx, by + r); P.modo = 'lado';
      } else {
        ate(c, gx - r, ay); quina(c, gx - r, ay, gx, ay, gx, ay + r); P.jA = total(c); P.jyA = ay + r;
        ate(c, gx, by - r); P.jB = total(c); P.jyB = by - r;
        quina(c, gx, by - r, gx, by, gx - r, by); ate(c, bx + r, by); quina(c, bx + r, by, bx, by, bx, by + r); P.modo = 'pilha';
      }
      ate(c, bx, B.dock.y);
      A.s = 0; B.s = total(c);
    }
    P.rota = c;
  }
  /* sem cartão escolhido ele espera na margem, na altura de quem lê */
  function repouso(P) {
    if (P.modo === 'um') return 0;
    if (P.modo === 'lado') { var ult = P.ultimo === 1 ? 1 : 0; return ult ? P.vis[1].s - SUBIDA : SUBIDA; }
    var y = window.innerHeight * 0.62 - P.el.getBoundingClientRect().top;
    return lerp(P.jA, P.jB, lim((y - P.jyA) / Math.max(1, P.jyB - P.jyA)));
  }
  /* quanto do desenho + botão de um cartão está na tela */
  function naTela(card, pr, H) {
    var topo = pr.top + card.btn.y - card.folga - card.alto, base = pr.top + card.btn.y + card.btn.h;
    return Math.max(0, Math.min(base, H) - Math.max(topo, 0)) / (base - topo);
  }
  function escolher(P, dt) {
    var y = window.pageYOffset, v = (y - P.yAntes) / Math.max(dt, 0.001); P.yAntes = y;
    P.velRol += (v - P.velRol) * Math.min(1, dt * 8);
    P.calmo = Math.abs(P.velRol) < 350 ? P.calmo + dt : 0;
    if (!P.vis.length || P.cede) return -1;   /* cedendo: o mini está no outro palco e aqui os desenhos se recolhem */
    var pr = P.el.getBoundingClientRect(), H = window.innerHeight, atual = P.alvo < P.vis.length ? P.alvo : -1, i;
    var quanto = P.vis.map(function (c) { return c.cabe ? naTela(c, pr, H) : 0; });
    /* a escolha feita com o dedo vale até a pessoa rolar para longe (levando a tela até lá, só depois de chegar) */
    if (P.fixo >= 0) { if (Math.abs(y - P.fixoY) <= 140) P.chegou = true; else if (P.chegou) P.fixo = -1; }
    if (P.fixo >= 0 && quanto[P.fixo] > 0.35) return P.fixo;
    var segura = atual >= 0 && quanto[atual] >= 0.75 ? atual : -1;
    if (Math.abs(P.velRol) > 900) return segura;   /* rolagem de arremesso: ele não abre e fecha no caminho */
    var melhor = -1, nota = 1e9;
    for (i = 0; i < P.vis.length; i++) {
      if (quanto[i] < 0.75) continue;
      var n = Math.abs(pr.top + P.vis[i].dock.y - H * 0.62) - (i === atual ? 60 : P.modo === 'lado' && i === P.ultimo ? 30 : 0);
      if (n < nota) { nota = n; melhor = i; }
    }
    return melhor !== atual && P.calmo < 0.12 ? segura : melhor;
  }
  function animaPalco(P, dt) {
    if (!P.rota) return false;
    var mexe = false, s = P.s, n = P.mini, i, j;
    i = escolher(P, dt);
    P.espera = false;
    if (i !== P.alvo) { P.alvo = i; if (i >= 0) P.ultimo = i; }
    /* enquanto o desenho do cartão onde ele está ainda se recolhe, ele não larga o botão */
    var preso = false;
    for (j = 0; j < P.vis.length; j++) if (j !== i && P.vis[j].g.v > 0.35 && Math.abs(s.v - P.vis[j].s) < 24) preso = true;
    rigidez(s, P.pousos ? VIAGEM.passagem : VIAGEM.primeira, 1);
    s.alvo = preso ? s.v : i >= 0 ? P.vis[i].s : repouso(P);
    if (preso) s.vel *= 0.8;
    if (andar(s, dt) && Math.abs(s.vel) > 6) mexe = true;
    var trava = 0;
    for (j = 0; j < P.vis.length; j++) {
      var c = P.vis[j], aqui = j === i, dist = Math.abs(s.v - c.s);
      var marca = c.marca + ((aqui ? 1 : 0) - c.marca) * Math.min(1, dt * 12);   /* as marcas no botão acendem na hora do toque */
      if (Math.abs(marca - c.marca) > 0.002) mexe = true; c.marca = marca < 0.005 ? 0 : marca;
      if (aqui && dist < 6 && Math.abs(s.vel) < 140) {
        if (c.ign < 0 || c.sai > 0.3) { c.ign = 0; c.sai = -1; P.pousos++; pulsar(n, 1); } else c.sai = -1;
      }
      if (c.ign >= 0) {
        c.ign += dt;
        if (c.sai < 0 && (!aqui || dist > 14)) c.sai = 0;
        if (c.sai >= 0) { c.sai += dt; mexe = true; if (c.sai > 0.35) { c.ign = -1; c.sai = -1; } }
        if (c.ign >= 0 && c.ign < 2) mexe = true;
        if (c.ign >= 0) trava = Math.max(trava, saida(c.ign / 0.25) * (c.sai < 0 ? 1 : 1 - lim(c.sai / 0.25)));
      }
      var quer = aqui && c.ign >= 0.25 && c.sai < 0 && c.cabe;
      if (quer && !c.g.alvo) {
        /* saiu há pouco: a cena continua de onde estava; faz tempo: conta de novo */
        if (c.fora > 6) { if (c.c.t > 2) { c.vez++; if (c.tipo === 'site' && !c.tocado) c.volta++; } c.c = novaCena(c); fixar(c.fone, 0); c.blocos.forEach(function (b) { fixar(b, 0); }); }
        if (!c.solto) c.solto = soltarArcos(n, PI / 2);
        c.ocioso = 0; c.entrou = false;
        n.carga = 1; pulsar(n, 1);
      }
      if (!quer && c.g.alvo) { c.gk = 0; c.entrou = false; }   /* começou a recolher: o guardado de antes sai da frente */
      if (!!c.aceso !== quer) { c.aceso = quer; c.el.classList.toggle('is-aceso', quer); }
      c.g.alvo = c.alt.alvo = quer ? 1 : 0;
      rigidez(c.g, quer ? 62 : 220, quer ? 0.9 : 1);   /* abre com o tempo aprovado; recolhe depressa, porque a pessoa já escolheu outro */
      if (andar(c.g, dt)) mexe = true; andar(c.alt, dt); if (andar(c.fone, dt)) mexe = true;
      for (var b = 0; b < c.blocos.length; b++) if (andar(c.blocos[b], dt)) mexe = true;
      if (quer) {
        c.fora = 0;
        if (c.g.v > 0.45 && c.c.t < fimDaCena(c)) { animaCena(c, c.c.pressa ? dt * 5 : dt, n); c.ocioso = 0; mexe = true; }
        else if (c.g.v > 0.9 && seguirSozinho(P, c, j, dt)) P.espera = true;
      } else c.fora += dt;
      if (c.convite >= 0) { c.convite += dt; mexe = true; if (c.convite > CONVITE.dura || !quer) c.convite = -1; }
      if (c.solto && !quer && !c.entrou && c.g.v < GUARDADO.junto) { guardar(c); c.gk = 0; c.entrou = true; }
      if (c.solto && !quer && c.g.v < 0.003) { fixar(c.g, 0); fixar(c.alt, 0); c.solto = null; pulsar(n, 0.6); }
      if ((!c.solto || (!quer && c.entrou)) && c.gh && c.gk < 1) { c.gk = Math.min(1, c.gk + dt / GUARDADO.entra); mexe = true; }   /* o quadro guardado entra junto com o recolhimento */
      /* no dedo, a área do desenho guardado também é do mini: o toque ali não segue o link do cartão */
      var some = !(quer && c.g.v > 0.9) && !(mqDedo.matches && c.cabe);
      if (some !== c.toque.hidden) {
        var comFoco = document.activeElement === c.toque;
        c.toque.hidden = some;
        /* o foco passa para o botão do mesmo cartão sem que isso conte como escolha da pessoa */
        if (some && comFoco) { c.devolvendo = true; focarSemRolar($('[data-mini-botao]', c.el)); c.devolvendo = false; }
      }
    }
    n.trava = trava;
    n.vgAlvo = Math.abs(s.vel) > 120 ? 4 : trava > 0.5 ? 0.12 : 0.35;
    avancar(n, dt, true);
    if (n.pulso > 0.02 || n.pk >= 0) mexe = true;
    return mexe;
  }

  /* o encaixe aprovado (js/mini-docas.js), com os mesmos tempos: marcas, duas frentes, ondas, faíscas, varredura e a luz que circula */
  function circuito(ctx, b, x0, horario, v) {
    var r = v < 0 ? 4 : 9, e = b.x - v, d = b.x + b.w + v, c = b.y - v, f = b.y + b.h + v;
    ctx.beginPath(); ctx.moveTo(x0, c);
    if (horario) { ctx.arcTo(d, c, d, f, r); ctx.arcTo(d, f, e, f, r); ctx.arcTo(e, f, e, c, r); ctx.arcTo(e, c, d, c, r); }
    else { ctx.arcTo(e, c, e, f, r); ctx.arcTo(e, f, d, f, r); ctx.arcTo(d, f, d, c, r); ctx.arcTo(d, c, e, c, r); }
    ctx.closePath();
    return 2 * (d - e - 2 * r) + 2 * (f - c - 2 * r) + TAU * r;
  }
  function trecho(ctx, tot, de, comp) { tracejar(ctx, [comp, Math.max(0.1, tot - comp)]); ctx.lineDashOffset = -de; ctx.stroke(); tracejar(ctx, []); }
  function ignicao(ctx, card) {
    var b = card.btn, v = card.folga, dock = card.dock, u = card.ign, i;
    var some = card.sai >= 0 ? 1 - lim(card.sai / 0.3) : 1, marca = u < 0 ? card.marca : some;
    if (marca > 0.02) {
      var afasta = 18 + 8 * lim(card.g.v);
      ctx.strokeStyle = rgba(COR.ac2, marca); ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(dock.x - afasta, b.y - 4); ctx.lineTo(dock.x - afasta, b.y + 4); ctx.moveTo(dock.x + afasta, b.y - 4); ctx.lineTo(dock.x + afasta, b.y + 4); ctx.stroke();
    }
    if (u < 0 || some <= 0) return;
    ctx.save(); recortarNaVaga(ctx, card);
    ctx.lineCap = 'round';
    if (u < 0.56) {
      var k = senoide((u - 0.04) / 0.52);
      for (i = 0; i < 2; i++) {
        var tot = circuito(ctx, b, dock.x, !i, v), pt = k * tot / 2, comp = Math.max(0.1, Math.min(tot * 0.09, pt));
        ctx.lineWidth = 1.5; ctx.strokeStyle = rgba(COR.t1, some); trecho(ctx, tot, Math.max(0, pt - comp), comp);
      }
    }
    if (u > 0.54) {
      circuito(ctx, b, dock.x, true, v);
      ctx.lineWidth = v < 0 ? 1.25 : 1; ctx.strokeStyle = rgba(COR.ac2, (u < 0.66 ? (u - 0.54) / 0.12 : lerp(1, 0.35, lim((u - 0.66) / 0.78))) * some); ctx.stroke();
    }
    if (u > 1.05) {
      var L = circuito(ctx, b, dock.x, true, v);
      ctx.lineWidth = v < 0 ? 2 : 1.5; ctx.strokeStyle = rgba(COR.ac, lim((u - 1.05) / 0.3) * some); trecho(ctx, L, (((u - 1.05) / 2.4) % 1) * L, L * 0.07);
    }
    ctx.lineCap = 'butt';
    onda(ctx, dock.x, dock.y, 34, u / 0.62, COR.ac2);
    onda(ctx, dock.x, dock.y, 52, (u - 0.1) / 0.74, COR.ac);
    if (u < 0.46) {
      var kf = saida(u / 0.46);
      ctx.lineWidth = 1; ctx.strokeStyle = rgba(COR.t1, (1 - kf) * some); ctx.beginPath();
      for (i = 0; i < 10; i++) {
        var a = (-170 + i * 17.8) * PI / 180, de = lerp(6, 22 + (i * 7) % 18, kf), cp = (i % 2 ? 7 : 11) * (1 - 0.8 * kf);
        ctx.moveTo(dock.x + Math.cos(a) * de, dock.y + Math.sin(a) * de); ctx.lineTo(dock.x + Math.cos(a) * (de + cp), dock.y + Math.sin(a) * (de + cp));
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  /* a varredura é um reflexo chapado e inclinado no próprio fundo do botão cheio: passa por baixo do texto e nunca
     apaga letra. No botão vazado não há */
  function reflexo(card) {
    if (!card.botao) {
      card.botao = $('[data-mini-botao]', card.el); card.rx = '-40px 0';
      if (card.botao.getAttribute('data-mini-botao') !== 'vazado') {
        var st = card.botao.style;
        st.backgroundImage = 'url("data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='32' height='10' viewBox='0 0 32 10' preserveAspectRatio='none'><path d='M0 10L14 0H32L18 10Z' fill='rgb(" + COR.t1 + ")' fill-opacity='.42'/></svg>") + '")';
        st.backgroundRepeat = 'no-repeat'; st.backgroundSize = '32px 100%'; st.backgroundOrigin = 'border-box'; st.backgroundPosition = card.rx;
      }
    }
    var u = card.ign, passa = !E.reduzido && card.btn && card.folga > 0 && u > 0.56 && u < 1.02 && !(card.sai > 0.15);
    var rx = passa ? (-32 + (card.btn.w + 32) * suave((u - 0.56) / 0.46)).toFixed(1) + 'px 0' : '-40px 0';
    if (rx !== card.rx) { card.rx = rx; card.botao.style.backgroundPosition = rx; }
  }
  /* as ondas e as faíscas do encaixe nunca passam do desenho nem pendem abaixo do botão */
  function recortarNaVaga(ctx, card) {
    var b = card.btn, v = card.folga + 1.5, topo = b.y - card.folga - card.alto - 2;
    ctx.beginPath(); ctx.rect(b.x - v, topo, b.w + v * 2, b.y + b.h + v - topo); ctx.clip();
  }
  function desenharCena(ctx, card, x, y, mini) {
    var g = lim(card.g.v), m = moldura(card), k = suave((g - 0.6) / 0.4), s = escala();
    DESENHAR[card.tipo](ctx, card, m, k, g, x, y, mini);
    arcosNaForma(ctx, mini, s, x, y, card.solto, m.alvo, g, false, lerp(2, 2.25, g), COR.t1, 1);
    /* as duas faíscas de quando os pés da moldura tocam a borda do botão */
    var u = card.ign - 0.67;
    if (u > 0 && u < 0.45 && g > 0.5) {
      /* o pouso engrossa o próprio canto da moldura e corre por ela, sem círculo solto */
      var q = u / 0.45, anda = 14 * saida(q), grosso = lerp(3.25, 2.25, q), rb = Math.max(1, m.alvo.rb);
      ctx.lineCap = 'round';
      [[m.xl, 1], [m.xr, -1]].forEach(function (p) {
        var cx = p[0] + p[1] * rb, cy = m.yb - rb;
        riscar(ctx, arcoPts(cx, cy, rb, PI / 2, p[1] > 0 ? PI : 0, 12), grosso, COR.t1, 1 - q);
        linha(ctx, p[0], cy, p[0], cy - anda, COR.t1, 1 - q, grosso); linha(ctx, cx, m.yb, cx + p[1] * anda, m.yb, COR.t1, 1 - q, grosso);
      });
      ctx.lineCap = 'butt';
    }
    /* depois que os pés tocam, o chão fecha, dos dois cantos para o meio, em cima da própria linha do encaixe (uma só).
       No botão vazado a borda dele já é o chão */
    var chao = card.folga > 0 && g > 0.9 ? (E.reduzido ? 1 : suave((card.ign - 0.7) / 0.3)) * lim((g - 0.9) / 0.1) : 0;
    if (chao > 0.01) {
      var de = m.xl + m.r - 0.5, ate2 = m.xr - m.r + 0.5, meio = (de + ate2) / 2;
      linha(ctx, de, m.yb, lerp(de, meio + 0.5, chao), m.yb, COR.t1, 1, 2.25); linha(ctx, ate2, m.yb, lerp(ate2, meio - 0.5, chao), m.yb, COR.t1, 1, 2.25);
    }
    if (card.convite >= 0 && g > 0.9) convite(ctx, card, m);
  }
  /* o toque ilustrado: o dedo encosta no desenho e solta a mesma onda branca do toque */
  function convite(ctx, card, m) {
    var v = card.convite, x = card.tipo === 'site' ? (m.xl + m.xr) / 2 : card.tipo === 'conversa' ? m.xl + m.w * 0.17 : m.xl + m.w * 0.5, y = m.yt + m.h * 0.6;
    var a = lim(v / 0.12) * (1 - lim((v - 0.85) / 0.3)), aperta = Math.sin(PI * lim((v - 0.08) / 0.24));
    disco(ctx, x, y, 7.5 - 1.8 * aperta, COR.bg, a); disco(ctx, x, y, 5 - 1.2 * aperta, COR.t1, a); aro(ctx, x, y, 7.5 - 1.8 * aperta, COR.ac, a, 1.25);
    onda(ctx, x, y, 28, (v - 0.2) / 0.5, COR.t1); onda(ctx, x, y, 28, (v - 0.55) / 0.5, COR.t1);
  }
  /* o rastro da viagem: três traços que ficam para trás no próprio caminho */
  function rastro(ctx, P) {
    var v = Math.abs(P.s.vel); if (v < 140) return;
    var k = lim((v - 140) / 700), dir = P.s.vel > 0 ? -1 : 1, T = total(P.rota);
    for (var q = 0; q < 3; q++) {
      var de = P.s.v + dir * (11 + q * (9 + 11 * k)), fim = de + dir * (6 + 12 * k), p = [];
      for (var j = 0; j < 7; j++) p.push(ponto(P.rota, entre(lerp(de, fim, j / 6), 0, T)));
      riscar(ctx, p, 3.2 - q * 0.75, q ? COR.ac : COR.t1, (1 - q * 0.22) * k);
    }
  }
  /* viajando ele cresce um pouco: os três arcos continuam à vista na margem, do encaixe de um ao do outro */
  function folgaDeViagem(P) { return 1 + 0.24 * lim((Math.abs(P.s.vel) - 150) / 700); }
  /* a moldura que se forma limpa o quadro guardado por dentro dela: fora continua o de antes, dentro só o novo.
     Nunca um desenho por cima do outro */
  function abrirLugar(ctx, card, x, y, n) {
    var g = lim(card.g.v); if (g <= 0.02) return;
    var m = moldura(card);
    ctx.save(); ctx.translate(0, -card.topo); ctx.globalCompositeOperation = 'destination-out';
    tracar(ctx, forma(x, y, medidas(n, escala()).ra, m.alvo, g, false)); ctx.fillStyle = '#000'; ctx.fill();
    ctx.restore();
  }
  function desenharPalco(P) {
    var n = P.mini, s = escala(), i, c;
    P.vis.forEach(reflexo);
    if (E.reduzido) {
      /* parado: cada cartão já com o seu desenho pronto, o núcleo pousado no botão */
      if (P.miniTela) limpar(P.miniTela);
      for (i = 0; i < P.vis.length; i++) {
        c = P.vis[i]; limpar(c.tela); c.tela.ctx.save(); c.tela.ctx.translate(0, -c.topo);
        if (c.cabe) desenharCena(c.tela.ctx, c, c.dock.x, c.dock.y, n);
        desenharMini(c.tela.ctx, c.dock.x, c.dock.y, n, s, c.cabe ? { grossos: 0, finos: 0 } : undefined);
        c.tela.ctx.restore(); c.sujo = true;
      }
      return;
    }
    if (!P.rota) { if (P.miniTela) limpar(P.miniTela); return; }
    var p = ponto(P.rota, entre(P.s.v, 0, total(P.rota))), x = p[0], y = p[1], aberto = 0;
    var solto = P.alvo < 0 || P.vis[P.alvo].ign < 0 ? 1 - lim(Math.abs(P.s.vel) / 60) : 0;
    y -= Math.abs(Math.sin(n.t * PI * 1.1)) * 2 * solto;
    for (i = 0; i < P.vis.length; i++) {
      c = P.vis[i];
      var tem = !!c.solto || c.ign >= 0 || c.marca > 0.02, parado = quadroGuardado(c);
      if (!tem && !c.sujo && c.pintado === parado) continue;   /* nada mudou neste cartão: nenhum desenho */
      limpar(c.tela);
      c.sujo = tem; c.pintado = parado;
      var ctx = c.tela.ctx;
      if (parado > 0.01) { ctx.globalAlpha = parado; ctx.drawImage(c.guarda, 0, c.gy - c.topo, c.tela.W, c.gh); ctx.globalAlpha = 1; if (c.solto && c.g.alvo) abrirLugar(ctx, c, x, y, n); }
      if (!tem) continue;
      ctx.save(); ctx.translate(0, -c.topo);
      ignicao(ctx, c);
      if (c.solto) { desenharCena(ctx, c, x, y, n); aberto = 1; }
      ctx.restore();
    }
    var ox = Math.round(x - 80), oy = Math.round(y - 80), tf = 'translate(' + ox + 'px,' + oy + 'px)', mt = P.miniTela.ctx;
    if (tf !== P.tf) { P.tf = tf; P.miniCanvas.style.webkitTransform = tf; P.miniCanvas.style.transform = tf; }
    limpar(P.miniTela);
    mt.save(); mt.translate(-ox, -oy);
    rastro(mt, P);
    desenharMini(mt, x, y, n, s * folgaDeViagem(P), aberto ? { grossos: 0, finos: 0, teto: P.W - x - 1 } : { teto: P.W - x - 1 });
    mt.restore();
  }
  function zerarPalco(P) {
    zerar(P.mini); P.alvo = P.fixo = -1; P.pousos = 0; P.velRol = 0; P.yAntes = window.pageYOffset; P.calmo = 1; P.passeio = 0; P.sobre = -1; P.espera = false; P.ultimo = 0;
    P.cards.forEach(function (c) { fixar(c.g, 0); fixar(c.alt, 0); fixar(c.fone, 0); c.blocos.forEach(function (b) { fixar(b, 0); }); c.vez = 0; c.autoToques = 0; c.aceso = false; c.el.classList.remove('is-aceso'); c.c = novaCena(c); c.solto = null; c.ign = c.sai = -1; c.marca = 0; c.fora = 99; c.toque.hidden = true; if (c.tela) limpar(c.tela); c.sujo = false; c.ocioso = 0; c.volta = 0; c.tocado = false; c.convite = -1; c.convidou = false; reflexo(c); guardar(c); c.gk = 1; });
    if (E.reduzido) P.cards.forEach(function (c) { fixar(c.g, 1); fixar(c.alt, 1); cenaPronta(c); c.solto = soltarArcos(P.mini, PI / 2); c.toque.hidden = false; });
  }

  /* um mini só na tela (js/mini-cenas-laco.js decide): quem cede esconde o seu */
  function ceder(P, sim) {
    if (!!P.cede === !!sim) return;
    P.cede = !!sim;
    P.miniCanvas.style.visibility = sim ? 'hidden' : '';
  }
  /* px do botão mais perto até a altura de quem lê */
  function distancia(P) {
    var pr = P.el.getBoundingClientRect(), y = window.innerHeight * 0.62;
    return P.vis.reduce(function (menor, c) { return Math.min(menor, Math.abs(pr.top + c.dock.y - y)); }, 1e9);
  }

  function acordar() { M.acordar(); }
  /* o que o laço (js/mini-cenas-laco.js) pede de um palco */
  M.tipos.palco = function (el) {
    var P = criarPalco(el);
    return {
      el: el,
      controle: { palco: P },
      anima: function (dt) { return animaPalco(P, dt); },
      desenha: function () { desenharPalco(P); },
      medir: function () { medirPalco(P); },
      reiniciar: function () { zerarPalco(P); medirPalco(P); desenharPalco(P); },
      esperando: function () { return P.espera; },
      ceder: function (sim) { ceder(P, sim); },
      distancia: function () { return distancia(P); },
      escolhido: function () { return P.fixo >= 0; },
      /* os passos ao lado do orçamento seguem o tempo do desenho (-1 apagado, 3 tudo feito) */
      passo: function () {
        var c = P.cards[0];
        if (!c || c.tipo !== 'medida' || !c.aceso) return -1;
        var t = c.c.t;
        return t >= ORC.pronta ? 3 : t >= ORC.vira ? 2 : t >= ORC.cal ? 1 : 0;
      },
      desmontar: function () {
        P.cards.forEach(function (c) { [c.canvas, c.toque].forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); c.el.classList.remove('is-aceso'); });
        if (P.miniCanvas.parentNode) P.miniCanvas.parentNode.removeChild(P.miniCanvas);
      }
    };
  };
})();
