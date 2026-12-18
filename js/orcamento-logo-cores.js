/* AS CORES DO LOGO (P1a da identidade, 18/12/2026; desenho no cofre: 00 Entrada/desenho-pesquisa-identidade-antes-da-geracao-2026-12-18.md, etapa B).
   Lógica PURA, sem DOM: entra um quadro RGBA (o que o getImageData devolve, já reduzido por reduzir()) e sai uma lista de até 6 códigos #rrggbb
   com as cores do DESENHO: sem o fundo (o das bordas, ou o transparente do PNG), sem os tons de meio de caminho que a suavização das bordas cria
   entre duas cores, sem repetir cor parecida. Nunca devolve nome nem texto: só o que a lista fechada do servidor aceita (api/_vendas/respostas.mjs).
   O arquivo do logo não sai do aparelho: só estes códigos. Carregado como script clássico (window.BZOrcLogoCores) e como módulo CommonJS nos testes
   (docs/testes/logo-cores.test.mjs). ES5 sintático, como os outros módulos do orçamento. */
(function (raiz, fabrica) {
  'use strict';
  var api = fabrica();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (raiz) raiz.BZOrcLogoCores = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var LADO_MAX = 96;            /* a imagem é reduzida para caber nisto antes de contar: 9.216 pixels bastam para achar cores */
  var MAX_CORES = 6;
  var ALFA_MIN = 128;           /* abaixo disto o pixel é transparente: não é fundo nem desenho */
  var DIST_FUNDO = 40;          /* a distância (RGB) mínima do fundo para o pixel contar como desenho */
  var DIST_FUNDIR = 48;         /* cores mais próximas que isto são a mesma cor */
  var DIST_MEIO = 24;           /* um tom a esta distância da reta entre duas cores é suavização de borda, se for pouco frequente */
  var PARTE_MEIO = 0.35;        /* "pouco frequente": menos de 35% da cor menos frequente das duas pontas */
  var PARTE_MIN = 0.008;        /* a cor precisa de pelo menos 0,8% do desenho */
  var MAX_LADO_ACEITO = 512;    /* quadro maior que isto não é o que reduzir() devolve: recusa em vez de gastar CPU */

  function reduzir(w, h) {
    if (!(w > 0) || !(h > 0) || w !== Math.floor(w) || h !== Math.floor(h)) return { w: 0, h: 0 };
    var maior = Math.max(w, h);
    if (maior <= LADO_MAX) return { w: w, h: h };
    var f = LADO_MAX / maior;
    return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)) };
  }

  function dist(a, b) {
    var dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }
  /* a distância do ponto p ao segmento a-b */
  function distSegmento(p, a, b) {
    var abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    var len2 = abx * abx + aby * aby + abz * abz;
    if (len2 === 0) return dist(p, a);
    var t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
    return dist(p, [a[0] + t * abx, a[1] + t * aby, a[2] + t * abz]);
  }
  function hex(c) {
    var s = '#';
    for (var i = 0; i < 3; i++) { var v = Math.max(0, Math.min(255, Math.round(c[i]))); s += (v < 16 ? '0' : '') + v.toString(16); }
    return s;
  }

  /* os baldes: cada cor vira um balde de 5 bits por canal (32 níveis); o balde guarda a soma para tirar a média real */
  function chave(r, g, b) { return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); }
  function baldes(pixels) {
    var mapa = {}, lista = [];
    for (var i = 0; i < pixels.length; i++) {
      var p = pixels[i], k = chave(p[0], p[1], p[2]), bal = mapa[k];
      if (!bal) { bal = mapa[k] = { n: 0, r: 0, g: 0, b: 0 }; lista.push(bal); }
      bal.n++; bal.r += p[0]; bal.g += p[1]; bal.b += p[2];
    }
    for (var j = 0; j < lista.length; j++) { var x = lista[j]; x.c = [x.r / x.n, x.g / x.n, x.b / x.n]; }
    lista.sort(function (a, b) { return b.n - a.n; });
    return lista;
  }

  function quadroValido(q) {
    if (!q || typeof q !== 'object' || !q.data || typeof q.data.length !== 'number') return false;
    var w = q.width, h = q.height;
    if (!(w > 0) || !(h > 0) || w !== Math.floor(w) || h !== Math.floor(h) || w > MAX_LADO_ACEITO || h > MAX_LADO_ACEITO) return false;
    return q.data.length === w * h * 4;
  }

  /* o fundo: a cor mais frequente da moldura (a borda de 1 pixel). Se a maior parte da moldura é transparente, não há fundo a descontar: o alfa já separa */
  function fundoDe(q) {
    var w = q.width, h = q.height, d = q.data, borda = [], transparentes = 0, total = 0;
    function ler(x, y) {
      var i = (y * w + x) * 4;
      total++;
      if (d[i + 3] < ALFA_MIN) { transparentes++; return; }
      borda.push([d[i], d[i + 1], d[i + 2]]);
    }
    for (var x = 0; x < w; x++) { ler(x, 0); if (h > 1) ler(x, h - 1); }
    for (var y = 1; y < h - 1; y++) { ler(0, y); if (w > 1) ler(w - 1, y); }
    if (!borda.length || transparentes * 2 > total) return null;
    return baldes(borda)[0].c;
  }

  /* até 6 cores do desenho, da mais presente para a menos. [] se não houver desenho (imagem de uma cor só, vazia, transparente ou entrada ruim) */
  function extrair(q) {
    if (!quadroValido(q)) return [];
    var d = q.data, fundo = fundoDe(q), desenho = [];
    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] < ALFA_MIN) continue;
      var p = [d[i], d[i + 1], d[i + 2]];
      if (fundo && dist(p, fundo) < DIST_FUNDO) continue;
      desenho.push(p);
    }
    if (!desenho.length) return [];
    var lista = baldes(desenho), minimo = Math.max(2, Math.ceil(desenho.length * PARTE_MIN)), centros = [];
    for (var k = 0; k < lista.length && centros.length < MAX_CORES; k++) {
      var b = lista[k];
      if (b.n < minimo) break;   /* (a lista está ordenada: os demais são ainda menores) */
      var repetida = false, meio = false, a, c;
      for (a = 0; a < centros.length; a++) if (dist(b.c, centros[a].c) < DIST_FUNDIR) { repetida = true; break; }
      if (repetida) continue;
      /* suavização: um tom pouco frequente sobre a reta entre o fundo e uma cor, ou entre duas cores já aceitas */
      for (a = 0; a < centros.length && !meio; a++) {
        if (fundo && b.n < centros[a].n * PARTE_MEIO && distSegmento(b.c, centros[a].c, fundo) < DIST_MEIO) meio = true;
        for (c = a + 1; c < centros.length && !meio; c++)
          if (b.n < Math.min(centros[a].n, centros[c].n) * PARTE_MEIO && distSegmento(b.c, centros[a].c, centros[c].c) < DIST_MEIO) meio = true;
      }
      if (meio) continue;
      centros.push({ c: b.c, n: b.n, r: 0, g: 0, b: 0, peso: 0 });
    }
    if (!centros.length) return [];
    /* a cor final de cada centro é a média de todos os baldes que caem nele (o ruído de foto some na média) */
    for (var m = 0; m < lista.length; m++) {
      var bal = lista[m], melhor = -1, menor = DIST_FUNDIR;
      for (var n = 0; n < centros.length; n++) { var dd = dist(bal.c, centros[n].c); if (dd < menor) { menor = dd; melhor = n; } }
      if (melhor >= 0) { var ct = centros[melhor]; ct.r += bal.r; ct.g += bal.g; ct.b += bal.b; ct.peso += bal.n; }
    }
    var saida = [];
    for (var s = 0; s < centros.length; s++) {
      var z = centros[s], cor = z.peso ? [z.r / z.peso, z.g / z.peso, z.b / z.peso] : z.c, h = hex(cor);
      if (saida.indexOf(h) < 0) saida.push(h);
    }
    return saida;
  }

  /* ---------- O LOGO PARA A PRÉVIA (P1b): a conferência e o fundo liso virando transparência ----------
     Entra o recorte (RGBA, no máximo 512 px de lado). Sai { ok: true, quadro, luminancia } ou { ok: false, motivo }, com motivo em
     'quadro' | 'proporcao' | 'pequeno' | 'fundo' | 'vazio'. Só o que PASSA é desenhado na prévia; o resto fica com o nome do negócio em texto. */
  var LOGO_PROP_MIN = 0.25, LOGO_PROP_MAX = 6;   /* largura / altura */
  var LOGO_LADO_MIN = 24;
  var LOGO_BORDA_LISA = 0.9;                     /* a moldura precisa ser 90% da mesma cor (ou transparente) */
  var MATTE_FUNDO = DIST_FUNDO;                  /* até esta distância do fundo o pixel é fundo (transparente): o mesmo limiar que extrair usa */
  var LOGO_FUNDO_COLORIDO = 40;                  /* fundo com diferença entre o maior e o menor canal acima disto é COLORIDO (selo): fica como está, opaco */
  var LOGO_PARTE_MIN = 0.02, LOGO_PARTE_MAX = 0.8;
  var LOGO_ALFA_APARAR = 16, LOGO_MARGEM = 2;   /* o que tem alfa abaixo disto é fundo; fica 2 px de folga em volta do desenho */
  var canalLinear = function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };

  /* quanto do pixel é desenho (0 = fundo puro, 1 = desenho puro). Perto do fundo: 0. Perto de uma cor do desenho: 1. Sobre a reta entre o fundo e uma
     cor do desenho: a posição na reta (a borda suave). Qualquer outro tom (cor que a lista não tem): fica opaco, como é */
  function misturaComFundo(p, fundo, centros) {
    if (dist(p, fundo) <= MATTE_FUNDO) return { t: 0, c: null };
    var melhor = 1, menor = DIST_MEIO, k, mais = null;
    for (k = 0; k < centros.length; k++) if (dist(p, centros[k]) < DIST_FUNDIR / 2) return { t: 1, c: null };
    for (k = 0; k < centros.length; k++) {
      var c = centros[k], vx = c[0] - fundo[0], vy = c[1] - fundo[1], vz = c[2] - fundo[2], len2 = vx * vx + vy * vy + vz * vz;
      if (!len2) continue;
      var u = Math.max(0, Math.min(1, ((p[0] - fundo[0]) * vx + (p[1] - fundo[1]) * vy + (p[2] - fundo[2]) * vz) / len2));
      var res = dist(p, [fundo[0] + u * vx, fundo[1] + u * vy, fundo[2] + u * vz]);
      if (res < menor) { menor = res; melhor = u; mais = c; }
    }
    return { t: melhor, c: mais };
  }

  function prepararLogo(q) {
    if (!quadroValido(q)) return { ok: false, motivo: 'quadro' };
    var w = q.width, h = q.height;
    if (Math.min(w, h) < LOGO_LADO_MIN) return { ok: false, motivo: 'pequeno' };   /* (a proporção só se confere depois de aparar: um recorte folgado de um logo comprido é válido) */
    var d = q.data, fundo = fundoDe(q), n = w * h, centros = [];
    if (fundo) {   /* fundo opaco: a moldura inteira tem de ser quase só dele (senão é foto ou fundo desenhado) */
      var lisa = 0, total = 0;
      var conta = function (x, y) { var i = (y * w + x) * 4; total++; if (d[i + 3] >= ALFA_MIN && dist([d[i], d[i + 1], d[i + 2]], fundo) < DIST_FUNDO) lisa++; };
      var x, y;
      for (x = 0; x < w; x++) { conta(x, 0); conta(x, h - 1); }
      for (y = 1; y < h - 1; y++) { conta(0, y); conta(w - 1, y); }
      if (lisa / total < LOGO_BORDA_LISA) return { ok: false, motivo: 'fundo' };
    }
    if (fundo) {   /* as cores do desenho: a borda suave é uma mistura de uma delas com o fundo */
      centros = extrair(q).map(function (h6) { return [parseInt(h6.slice(1, 3), 16), parseInt(h6.slice(3, 5), 16), parseInt(h6.slice(5, 7), 16)]; });
      if (!centros.length) return { ok: false, motivo: 'vazio' };
      /* fundo COLORIDO (selo, faixa de cor): tirar o fundo mudaria o logo (sobrariam só as letras). Fica o recorte inteiro, opaco, como é */
      if (Math.max(fundo[0], fundo[1], fundo[2]) - Math.min(fundo[0], fundo[1], fundo[2]) > LOGO_FUNDO_COLORIDO) {
        var pr = w / h;
        if (pr > LOGO_PROP_MAX || pr < LOGO_PROP_MIN) return { ok: false, motivo: 'proporcao' };
        var inteiro = new Uint8ClampedArray(d), lum = 0, pes = 0;
        for (var z = 0; z < n; z++) { var o = z * 4, al = d[o + 3] / 255; lum += al * (0.2126 * canalLinear(d[o]) + 0.7152 * canalLinear(d[o + 1]) + 0.0722 * canalLinear(d[o + 2])); pes += al; }
        return { ok: true, quadro: { data: inteiro, width: w, height: h }, luminancia: pes ? lum / pes : 0, recorte: { x: 0, y: 0, w: w, h: h } };
      }
    }
    var saida = new Uint8ClampedArray(d.length), desenho = 0, somaL = 0, pesoL = 0;
    for (var p = 0; p < n; p++) {
      var i = p * 4, a = d[i + 3] / 255, r = d[i], g = d[i + 1], b = d[i + 2];
      if (fundo && a > 0) {
        var mi = misturaComFundo([r, g, b], fundo, centros), t = mi.t;
        if (t < 1 && t > 0 && mi.c) { r = mi.c[0]; g = mi.c[1]; b = mi.c[2]; }   /* a borda é uma mistura do desenho com o fundo: a cor volta a ser a do desenho (sem amplificar o ruído) e só o alfa é parcial */
        a = a * t;
      }
      saida[i] = Math.round(r); saida[i + 1] = Math.round(g); saida[i + 2] = Math.round(b); saida[i + 3] = Math.round(a * 255);
      if (a > 0.5) {
        desenho++;
        somaL += a * (0.2126 * canalLinear(r) + 0.7152 * canalLinear(g) + 0.0722 * canalLinear(b)); pesoL += a;
      }
    }
    var parte = desenho / n;
    if (parte < LOGO_PARTE_MIN || parte > LOGO_PARTE_MAX) return { ok: false, motivo: 'vazio' };
    /* apara as margens transparentes (o recorte quase nunca é justo): o logo ocupa a altura que a prévia dá a ele, não a de uma moldura vazia */
    var x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      if (saida[(yy * w + xx) * 4 + 3] < LOGO_ALFA_APARAR) continue;
      if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
    }
    x0 = Math.max(0, x0 - LOGO_MARGEM); y0 = Math.max(0, y0 - LOGO_MARGEM); x1 = Math.min(w - 1, x1 + LOGO_MARGEM); y1 = Math.min(h - 1, y1 + LOGO_MARGEM);
    var tw = x1 - x0 + 1, th = y1 - y0 + 1, propo = tw / th;
    if (propo > LOGO_PROP_MAX || propo < LOGO_PROP_MIN) return { ok: false, motivo: 'proporcao' };
    if (Math.min(tw, th) < LOGO_LADO_MIN) return { ok: false, motivo: 'pequeno' };
    var aparado = new Uint8ClampedArray(tw * th * 4);
    for (var ly = 0; ly < th; ly++) aparado.set(saida.subarray(((y0 + ly) * w + x0) * 4, ((y0 + ly) * w + x0 + tw) * 4), ly * tw * 4);
    return { ok: true, quadro: { data: aparado, width: tw, height: th }, luminancia: pesoL ? somaL / pesoL : 0, recorte: { x: x0, y: y0, w: tw, h: th } };
  }

  /* a cor do FUNDO como oferta, para o logo "selo" (fundo colorido que encosta nas bordas: o azul do selo vira "fundo" e some da lista). Só se oferece quando o fundo
     tem cor de verdade (não é branco nem quase branco, nem transparente) e nenhuma cor da lista já a representa */
  function corDoFundo(q, cores) {
    if (!quadroValido(q)) return null;
    var f = fundoDe(q);
    if (!f || (f[0] > 235 && f[1] > 235 && f[2] > 235)) return null;
    var h = hex(f), lista = cores || [];
    for (var i = 0; i < lista.length; i++) {
      var v = [parseInt(lista[i].slice(1, 3), 16), parseInt(lista[i].slice(3, 5), 16), parseInt(lista[i].slice(5, 7), 16)];
      if (dist(v, f) < DIST_FUNDIR) return null;
    }
    return h;
  }

  /* ---------- A GEOMETRIA DO RECORTE (a tela só liga o dedo a estas contas; tudo em pixels da imagem como aparece na tela) ---------- */
  function recorteInicial(W, H) { return { x: 0, y: 0, w: W, h: H }; }
  var preso = function (v, min, max) { return Math.max(min, Math.min(max, v)); };
  var numero = function (v) { return typeof v === 'number' && isFinite(v) ? v : 0; };   /* (entrada que não é número vira 0: o quadro fica onde estava) */
  /* anda sem mudar de tamanho e para na borda */
  function mover(r, dx, dy, W, H) {
    return { x: preso(r.x + numero(dx), 0, Math.max(0, W - r.w)), y: preso(r.y + numero(dy), 0, Math.max(0, H - r.h)), w: r.w, h: r.h };
  }
  /* um canto ('nw','ne','sw','se') anda; as outras duas bordas ficam. Nunca sai da imagem e nunca fica menor que o mínimo (a borda que anda trava contra a oposta) */
  function redimensionar(r, canto, dx, dy, W, H, min) {
    if (['nw', 'ne', 'sw', 'se'].indexOf(canto) < 0) return r;
    dx = numero(dx); dy = numero(dy);
    var piso = Math.min(min, W, H);   /* (numa tela menor que o mínimo, o mínimo é a própria tela) */
    var esq = r.x, dir = r.x + r.w, topo = r.y, base = r.y + r.h;
    if (canto.charAt(1) === 'w') esq = preso(esq + dx, 0, dir - piso); else dir = preso(dir + dx, esq + piso, W);
    if (canto.charAt(0) === 'n') topo = preso(topo + dy, 0, base - piso); else base = preso(base + dy, topo + piso, H);
    return { x: esq, y: topo, w: dir - esq, h: base - topo };
  }
  /* o recorte da tela nos pixels da imagem de verdade: inteiros, dentro dela, com pelo menos 1 pixel */
  function paraOrigem(r, escala, largura, altura) {
    if (!(escala > 0) || !isFinite(escala)) escala = 1;
    var sx = preso(Math.round(r.x * escala), 0, Math.max(0, largura - 1)), sy = preso(Math.round(r.y * escala), 0, Math.max(0, altura - 1));
    var sw = preso(Math.round(r.w * escala), 1, largura - sx), sh = preso(Math.round(r.h * escala), 1, altura - sy);
    return { sx: sx, sy: sy, sw: sw, sh: sh };
  }

  return Object.freeze({ extrair: extrair, corDoFundo: corDoFundo, prepararLogo: prepararLogo, reduzir: reduzir, recorteInicial: recorteInicial, mover: mover, redimensionar: redimensionar, paraOrigem: paraOrigem,
    LADO_MAX: LADO_MAX, MAX_CORES: MAX_CORES });
});
