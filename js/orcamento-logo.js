/* O LOGO DO CLIENTE NA CONVERSA (P1a da identidade, 18/12/2026; desenho no cofre: 00 Entrada/desenho-pesquisa-identidade-antes-da-geracao-2026-12-18.md, etapa B).
   Só com o interruptor da identidade ligado no servidor (sessao-config: identidade) e o chat limpo: aparece "Enviar o logo" embaixo da caixa. A pessoa escolhe um
   arquivo OU um print/foto do logo, recorta só o desenho (um quadro com alças, que também anda pelo teclado), vê as cores que o navegador achou e tira as que
   não são do logo. O ARQUIVO NÃO SAI DO APARELHO: só os códigos #rrggbb seguem, junto da próxima mensagem, em respostas.cores (js/orcamento.js, enviar).
   P1b: o mesmo recorte vira um PNG pequeno (se passar na conferência) que fica só neste aparelho, em sessionStorage, para a prévia desenhá-lo; nada dele
   vai para a rede. As contas (cores, recorte) moram em js/orcamento-logo-cores.js, testadas sem navegador. Texto da pessoa e do arquivo só entram por textContent;
   a imagem é decodificada pelo próprio navegador e descartada ao fechar. ES5 sintático, como os outros módulos do orçamento. */
(function (raiz, fabrica) {
  'use strict';
  var api = fabrica(raiz);
  if (raiz) raiz.BZOrcLogo = api;
})(typeof window !== 'undefined' ? window : null, function (raiz) {
  'use strict';

  var TIPOS = ['image/png', 'image/jpeg', 'image/webp'];
  var MAX_BYTES = 5 * 1024 * 1024;        /* o mesmo limite do logo do material (js/orcamento-material-esquema.js) */
  var MAX_PIXELS = 36e6;                  /* acima disto o navegador gasta memória demais só para olhar um logo */
  var MIN_RECORTE = 24;                   /* o menor quadro, em pixels da tela */
  var PASSO_TECLA = 8;
  var ETAPAS = ['descoberta', 'estimativa'];
  var CHAVE_LOGO = 'bz-logo-previa';       /* sessionStorage: o PNG pequeno do logo, só neste aparelho e só nesta aba */
  var LADOS_LOGO = [320, 200, 120];        /* tenta o maior que cabe em LOGO_MAX_CHARS */
  var LOGO_MAX_CHARS = 150000;
  var TEXTO = 'Enviei o logo da minha empresa. Pode usar as cores dele nos modelos.';
  var FRASES = {
    tipo: 'Esse arquivo não serve. Use uma imagem JPG, PNG ou WebP de até 5 MB.',
    grande: 'Essa imagem é grande demais para abrir aqui. Mande uma menor ou um print dela.',
    abrir: 'Não consegui abrir essa imagem. Tente outra.',
    vazio: 'Não achei cores nesse recorte. Chegue o quadro mais perto do logo.',
    tudoTirado: 'Você tirou todas as cores. Volte ao recorte ou cancele.',
    logoVai: 'O seu logo vai no topo dos modelos.',
    logoNao: 'Esse logo não dá para desenhar nos modelos (fundo com várias cores ou formato muito comprido). Eles usam o nome da empresa, nas cores que você escolheu.'
  };
  var s = { ligado: false, bitmap: null, rect: null, cores: [], fundo: null, logoPrevio: null, pendentes: null, gesto: null, aberto: false, seq: 0 };
  var C = function () { return raiz && raiz.BZOrcLogoCores; };
  var $ = function (id) { return raiz && raiz.document ? raiz.document.getElementById(id) : null; };

  function erro(txt) { var e = $('o-logo-erro'); if (e) e.textContent = txt || ''; }
  function passo(n) {
    var d = $('o-logo-dialogo');
    if (!d) return;
    $('o-logo-palco').hidden = n !== 1;
    $('o-logo-cores').hidden = n !== 2;
    $('o-logo-ver').hidden = n !== 1;
    $('o-logo-usar').hidden = n !== 2;
    $('o-logo-voltar').hidden = n !== 2;
    $('o-logo-titulo').textContent = n === 1 ? 'Recorte só o logo' : 'As cores do seu logo';
    $('o-logo-ajuda').textContent = n === 1
      ? 'Arraste o quadro e os cantos até o logo ficar dentro, sem o resto do print. Pelo teclado: setas movem; Shift com as setas muda o tamanho.'
      : 'Toque no x para tirar uma cor que não é do logo.';
    erro('');
  }

  /* ---- o quadro de recorte ---- */
  function pintarRecorte() {
    var el = $('o-logo-recorte'), r = s.rect;
    if (!el || !r) return;
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px'; el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
  }
  function tamanhoDaTela() { var t = $('o-logo-tela'); return { W: t ? t.clientWidth : 0, H: t ? t.clientHeight : 0 }; }
  function aoApertar(ev) {
    if (!s.rect || (ev.button !== undefined && ev.button !== 0)) return;
    var alvo = ev.target, canto = alvo && alvo.getAttribute ? alvo.getAttribute('data-canto') : null;
    s.gesto = { canto: canto, x: ev.clientX, y: ev.clientY, rect: s.rect };
    try { $('o-logo-recorte').setPointerCapture(ev.pointerId); } catch (e) { /* (sem captura, o gesto vale só dentro do quadro) */ }
    ev.preventDefault();
  }
  function aoMover(ev) {
    var g = s.gesto, t = tamanhoDaTela();
    if (!g || !C()) return;
    var dx = ev.clientX - g.x, dy = ev.clientY - g.y;
    s.rect = g.canto ? C().redimensionar(g.rect, g.canto, dx, dy, t.W, t.H, MIN_RECORTE) : C().mover(g.rect, dx, dy, t.W, t.H);
    pintarRecorte();
  }
  function aoSoltar() { s.gesto = null; }
  function aoTeclar(ev) {
    var t = tamanhoDaTela(), dx = 0, dy = 0;
    if (ev.key === 'ArrowLeft') dx = -PASSO_TECLA; else if (ev.key === 'ArrowRight') dx = PASSO_TECLA;
    else if (ev.key === 'ArrowUp') dy = -PASSO_TECLA; else if (ev.key === 'ArrowDown') dy = PASSO_TECLA;
    else return;
    ev.preventDefault();
    s.rect = ev.shiftKey ? C().redimensionar(s.rect, 'se', dx, dy, t.W, t.H, MIN_RECORTE) : C().mover(s.rect, dx, dy, t.W, t.H);
    pintarRecorte();
  }

  /* ---- abrir a imagem ---- */
  function abrirBitmap(arquivo) {
    if (typeof raiz.createImageBitmap === 'function') return raiz.createImageBitmap(arquivo);
    return new Promise(function (ok, no) {
      var url = raiz.URL.createObjectURL(arquivo), img = new raiz.Image();
      img.onload = function () { raiz.URL.revokeObjectURL(url); ok(img); };
      img.onerror = function () { raiz.URL.revokeObjectURL(url); no(new Error('imagem')); };
      img.src = url;
    });
  }
  function soltarImagem() { if (s.bitmap && typeof s.bitmap.close === 'function') { try { s.bitmap.close(); } catch (e) { /* (já fechada) */ } } s.bitmap = null; s.rect = null; }
  function larguraDe(b) { return b.width || b.naturalWidth || 0; }
  function alturaDe(b) { return b.height || b.naturalHeight || 0; }

  function desenharNaTela() {
    var d = $('o-logo-dialogo'), palco = $('o-logo-palco'), tela = $('o-logo-tela'), b = s.bitmap;
    if (!d || !palco || !tela || !b) return;
    var w = larguraDe(b), h = alturaDe(b);
    var maxW = Math.max(120, (palco.clientWidth || 282) - 2), maxH = Math.max(120, Math.round((raiz.innerHeight || 600) * 0.5));
    var f = Math.min(maxW / w, maxH / h, 1), cw = Math.max(1, Math.round(w * f)), ch = Math.max(1, Math.round(h * f));
    tela.width = cw; tela.height = ch;
    tela.getContext('2d').drawImage(b, 0, 0, cw, ch);
    s.rect = C().recorteInicial(cw, ch);
    pintarRecorte();
  }

  function aoEscolher(ev) {
    var campo = ev.target, arquivo = campo.files && campo.files[0];
    campo.value = '';   /* (escolher o mesmo arquivo de novo também dispara) */
    if (!arquivo || !C()) return;
    erro('');
    var minha = ++s.seq;   /* (dois arquivos em sequência: só vale o último escolhido, não o que resolver por último) */
    if (TIPOS.indexOf(arquivo.type) < 0 || arquivo.size > MAX_BYTES) { semImagem(FRASES.tipo); return; }
    abrirBitmap(arquivo).then(function (bm) {
      if (minha !== s.seq) { if (bm.close) bm.close(); return; }
      if (larguraDe(bm) * alturaDe(bm) > MAX_PIXELS || !larguraDe(bm) || !alturaDe(bm)) { if (bm.close) bm.close(); throw new Error('grande'); }
      soltarImagem();
      s.bitmap = bm;
      abrirDialogo();
      passo(1);
      desenharNaTela();
      $('o-logo-recorte').focus();
    }).catch(function (e) {
      if (minha !== s.seq) return;
      semImagem(e && e.message === 'grande' ? FRASES.grande : FRASES.abrir);
    });
  }
  /* sem imagem para recortar: a janela mostra só o motivo (sem a instrução de arrastar o quadro) */
  function semImagem(motivo) {
    abrirDialogo(); passo(1);
    $('o-logo-palco').hidden = true; $('o-logo-ver').hidden = true; $('o-logo-ajuda').textContent = '';
    erro(motivo);
  }
  function abrirDialogo() {
    var d = $('o-logo-dialogo');
    if (d && !d.open && typeof d.showModal === 'function') { d.showModal(); s.aberto = true; }
  }
  function fecharDialogo() {
    var d = $('o-logo-dialogo');
    if (d && d.open) d.close();
  }

  /* ---- as cores ---- */
  function tirarCores() {
    var b = s.bitmap, r = s.rect, tela = $('o-logo-tela');
    if (!b || !r || !tela || !C()) return { cores: [], fundo: null };
    var escala = larguraDe(b) / (tela.clientWidth || tela.width || 1);   /* (a escala é a de AGORA: girar o aparelho com a janela aberta não desalinha o recorte) */
    var o = C().paraOrigem(r, escala, larguraDe(b), alturaDe(b)), red = C().reduzir(o.sw, o.sh);
    if (!red.w || !red.h) return { cores: [], fundo: null };
    var c = raiz.document.createElement('canvas');
    c.width = red.w; c.height = red.h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(b, o.sx, o.sy, o.sw, o.sh, 0, 0, red.w, red.h);
    var quadro = ctx.getImageData(0, 0, red.w, red.h), cores = C().extrair(quadro);
    return { cores: cores, fundo: cores.length ? C().corDoFundo(quadro, cores) : null };
  }
  function pintarCores() {
    var lista = $('o-logo-lista'), doc = raiz.document;
    if (!lista) return;
    while (lista.firstChild) lista.removeChild(lista.firstChild);
    s.cores.forEach(function (hex, i) {
      var li = doc.createElement('li'), amostra = doc.createElement('span'), nome = doc.createElement('span'), x = doc.createElement('button');
      li.className = 'orc-logo__cor';
      amostra.className = 'orc-logo__amostra'; amostra.style.backgroundColor = hex; amostra.setAttribute('aria-hidden', 'true');
      nome.className = 'orc-logo__codigo'; nome.textContent = hex;
      x.type = 'button'; x.className = 'orc-logo__tirar'; x.textContent = '×';
      x.setAttribute('aria-label', 'Tirar a cor ' + hex);
      x.addEventListener('click', function () {
        s.cores = s.cores.filter(function (_, j) { return j !== i; });
        pintarCores();
        var proximo = $('o-logo-lista').querySelector('button');
        (proximo || $('o-logo-voltar')).focus();
      });
      li.appendChild(amostra); li.appendChild(nome); li.appendChild(x);
      lista.appendChild(li);
    });
    var fundo = $('o-logo-fundo');
    if (fundo) {
      var oferecer = !!s.fundo && s.cores.length < C().MAX_CORES && s.cores.indexOf(s.fundo) < 0;
      fundo.hidden = !oferecer;
      if (oferecer) fundo.textContent = 'Incluir a cor do fundo ' + s.fundo;
    }
    erro(s.cores.length ? '' : FRASES.tudoTirado);
    $('o-logo-usar').disabled = !s.cores.length;
  }
  function verCores() {
    var t = tirarCores();
    s.cores = t.cores; s.fundo = t.fundo;
    if (!s.cores.length) { erro(FRASES.vazio); return; }
    s.logoPrevio = logoParaPrevia();   /* (já aqui, com a imagem aberta: a pessoa sabe se o logo vai para os modelos) */
    passo(2);
    pintarCores();
    var nota = $('o-logo-nota');
    if (nota) nota.textContent = s.logoPrevio ? FRASES.logoVai : FRASES.logoNao;
    $('o-logo-lista').querySelector('button').focus();
  }
  /* O LOGO PARA A PRÉVIA (P1b): o mesmo recorte vira um PNG pequeno, com o fundo liso transparente, SE passar na conferência (js/orcamento-logo-cores.js,
     prepararLogo). Fica só neste aparelho (a prévia o desenha daqui) e nunca vai para a rede. Não passou: a prévia usa o nome do negócio em texto. */
  function logoParaPrevia() {
    try { return montarLogo(); } catch (e) { return null; }   /* (canvas sem memória no celular, por exemplo: a prévia usa o nome; as cores seguem) */
  }
  function montarLogo() {
    var b = s.bitmap, r = s.rect, tela = $('o-logo-tela');
    if (!b || !r || !tela || !C()) return null;
    var escala = larguraDe(b) / (tela.clientWidth || tela.width || 1);
    var o = C().paraOrigem(r, escala, larguraDe(b), alturaDe(b));
    for (var i = 0; i < LADOS_LOGO.length; i++) {
      var f = Math.min(1, LADOS_LOGO[i] / Math.max(o.sw, o.sh)), w = Math.max(1, Math.round(o.sw * f)), h = Math.max(1, Math.round(o.sh * f));
      var c = raiz.document.createElement('canvas');
      c.width = w; c.height = h;
      var ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(b, o.sx, o.sy, o.sw, o.sh, 0, 0, w, h);
      var pronto = C().prepararLogo(ctx.getImageData(0, 0, w, h));
      c.width = 0; c.height = 0;   /* (devolve a memória do canvas de trabalho) */
      if (!pronto.ok) return null;
      /* (o quadro pronto vem APARADO: outro tamanho, canvas novo do tamanho dele) */
      var qw = pronto.quadro.width, qh = pronto.quadro.height, c2 = raiz.document.createElement('canvas');
      c2.width = qw; c2.height = qh;
      var ctx2 = c2.getContext('2d'), saida = ctx2.createImageData(qw, qh);
      saida.data.set(pronto.quadro.data);
      ctx2.putImageData(saida, 0, 0);
      var url = c2.toDataURL('image/png');
      c2.width = 0; c2.height = 0;
      if (url.length <= LOGO_MAX_CHARS) return { url: url, lum: pronto.luminancia };
    }
    return null;
  }
  function guardarLogo(logo) {
    var previa = raiz.BZPrevia;
    if (previa && typeof previa.definirLogo === 'function') previa.definirLogo(logo ? logo.url : null, logo ? logo.lum : 0);
    try {
      if (logo) raiz.sessionStorage.setItem(CHAVE_LOGO, JSON.stringify(logo)); else raiz.sessionStorage.removeItem(CHAVE_LOGO);
    } catch (e) {   /* (aba privada ou sem espaço: o logo vale só até recarregar; e o antigo não pode voltar no lugar dele) */
      try { raiz.sessionStorage.removeItem(CHAVE_LOGO); } catch (e2) { /* (sem armazenamento) */ }
    }
  }
  function esquecerLogo() {
    s.logoPrevio = null;
    var previa = raiz.BZPrevia;
    if (previa && typeof previa.definirLogo === 'function') previa.definirLogo(null, 0);
    try { raiz.sessionStorage.removeItem(CHAVE_LOGO); } catch (e) { /* (sem armazenamento) */ }
  }
  function lembrarLogo() {
    try {
      var guardado = JSON.parse(raiz.sessionStorage.getItem(CHAVE_LOGO) || 'null');
      if (guardado && typeof guardado.url === 'string' && raiz.BZPrevia) raiz.BZPrevia.definirLogo(guardado.url, guardado.lum);
    } catch (e) { /* (guardado ruim: some sozinho na próxima vez) */ }
  }

  function usarCores() {
    if (!s.cores.length) return;
    s.pendentes = { cores: s.cores.slice() };
    guardarLogo(s.logoPrevio);   /* (calculado com a imagem aberta: o diálogo a solta ao fechar) */
    fecharDialogo();
    var conversa = raiz.BZOrcConversa;
    if (!conversa || typeof conversa.enviar !== 'function') return;
    /* a conversa estava ocupada (enviar devolve false sem avisar): o texto vai para a caixa e as cores seguem junto do que ela mandar */
    Promise.resolve(conversa.enviar(TEXTO)).then(function (entrou) {
      var caixa = $('o-texto');
      if (entrou === false && caixa && !caixa.value) caixa.value = TEXTO;
    });
  }

  function ligar() {
    var abrir = $('o-logo-abrir'), arquivo = $('o-logo-arquivo'), d = $('o-logo-dialogo'), rec = $('o-logo-recorte');
    if (!abrir || !arquivo || !d || !rec || !$('o-logo-fundo')) return false;
    abrir.addEventListener('click', function () { arquivo.click(); });
    arquivo.addEventListener('change', aoEscolher);
    rec.addEventListener('pointerdown', aoApertar);
    rec.addEventListener('pointermove', aoMover);
    rec.addEventListener('pointerup', aoSoltar);
    rec.addEventListener('pointercancel', aoSoltar);
    rec.addEventListener('keydown', aoTeclar);
    $('o-logo-ver').addEventListener('click', verCores);
    $('o-logo-usar').addEventListener('click', usarCores);
    /* (voltar guarda o recorte que ela já fez: a imagem e o quadro seguem como estavam) */
    $('o-logo-fundo').addEventListener('click', function () {
      if (s.fundo && s.cores.indexOf(s.fundo) < 0 && s.cores.length < C().MAX_CORES) s.cores.push(s.fundo);
      pintarCores();
      $('o-logo-lista').querySelector('button').focus();
    });
    $('o-logo-voltar').addEventListener('click', function () { passo(1); pintarRecorte(); $('o-logo-recorte').focus(); });
    $('o-logo-cancelar').addEventListener('click', fecharDialogo);
    d.addEventListener('close', function () { s.aberto = false; s.gesto = null; soltarImagem(); var a = $('o-logo-abrir'); if (a && !$('o-logo').hidden) a.focus(); });
    return true;
  }

  function mostrar(sim) { var bloco = $('o-logo'); if (bloco) bloco.hidden = !sim; }

  return Object.freeze({
    /* a configuração do servidor chegou (js/orcamento.js): só com a identidade ligada E o chat limpo o botão existe */
    configurar: function (o) {
      s.ligado = !!(o && o.identidade === true && o.chatLimpo === true && raiz && raiz.document && !!C());
      if (s.ligado && !ligar()) s.ligado = false;
      if (s.ligado) lembrarLogo();
      mostrar(s.ligado);
    },
    /* o estado chegou: o botão só vale enquanto o preço está aberto (o servidor recusa cores depois do pedido) */
    atualizar: function (E) {
      if (!s.ligado) return;
      var etapa = E && E.conversa && typeof E.conversa.etapa === 'string' ? E.conversa.etapa : 'descoberta';
      mostrar(ETAPAS.indexOf(etapa) >= 0 && !(E && E.pedido));
    },
    /* o que segue junto da próxima mensagem (null: nada) */
    pendentes: function () { return s.pendentes ? { cores: s.pendentes.cores.slice() } : null; },
    entregues: function () { s.pendentes = null; },
    /* a conversa recomeçou (js/orcamento.js, recomecar): nem o logo nem as cores de antes podem ir para a conversa nova */
    esquecer: function () { s.pendentes = null; esquecerLogo(); },
    TEXTO: TEXTO
  });
});
