/* ==========================================================================
   A VITRINE RESPONDE (dono, 15/12: "a parte branca deve ser muito interativa"). A janela branca do topo do /orcamento
   (o site da pessoa nascendo, js/orcamento-nasce.js) agora reage a quem mexe nela:
   • o mouse (ou o dedo, arrastando de lado) INCLINA a janela, até 3,2 graus, com uma faixa de luz de borda reta que
     escorrega por ela; soltar a devolve ao lugar;
   • o toque (ou o clique) TROCA A COR do site (petróleo, verde, vinho, grafite, ferrugem): a marca, as peças e a barra
     de progresso mudam juntas, e as peças dão um "recuo" em cascata. É desenho: nenhum texto, nenhum dado.
   É decoração (a janela inteira é aria-hidden): nada aqui é o único caminho para uma ação, e o teclado não perde nada.
   Desempenho: só `transform` (e `opacity` via classe) no compositor; um rAF por vez, só enquanto o ponteiro se move;
   a medida da janela é lida uma vez por toque, não por quadro; `will-change` só vale enquanto a classe `is-toque` está
   posta (css/orcamento-palco.css). Movimento reduzido (sistema ou interruptor): nada disto liga.
   ========================================================================== */
(function () {
  'use strict';
  var html = document.documentElement;
  var vit = document.querySelector('.orc-vitrine');
  if (!vit || typeof window.requestAnimationFrame !== 'function') return;

  var INCLINA = 3.2;        /* graus no canto da janela */
  var TONS = 5;             /* 0 = o petróleo de sempre; 1 a 4 em css/orcamento-palco.css (data-tom) */
  var TOQUE_MAX = 10;       /* px: arrastou mais que isso, não é um toque que troca a cor */
  var RECUO_MS = 150;

  var reduzSistema = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function livre() { return !reduzSistema.matches && !html.classList.contains('menos-movimento'); }

  var caixa = document.createElement('span');   /* recorta a faixa pela janela branca; fica parada */
  caixa.className = 'orc-vitrine__luz';
  caixa.setAttribute('aria-hidden', 'true');
  var luz = document.createElement('i');          /* a faixa: só ela se move */
  caixa.appendChild(luz);
  vit.appendChild(caixa);

  var rect = null, x = 0, y = 0, quadro = 0, apertado = false, tom = 0, saida = 0, partida = null;

  function medir() { rect = vit.getBoundingClientRect(); }
  function pintar() {
    quadro = 0;
    var rx = (-y * INCLINA * 2).toFixed(2), ry = (x * INCLINA * 2).toFixed(2);
    vit.style.transform = 'perspective(900px) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)' + (apertado ? ' scale(.985)' : '');
    luz.style.transform = 'translateX(' + (x * 400).toFixed(1) + '%) skewX(-18deg)';
  }
  function agendar() { if (!quadro) quadro = window.requestAnimationFrame(pintar); }
  function soltar() {
    apertado = false;
    if (quadro) { window.cancelAnimationFrame(quadro); quadro = 0; }
    vit.classList.remove('is-toque');
    vit.style.transform = '';
    luz.style.transform = '';
  }
  function seguir(e) {
    if (!rect) medir();
    if (!rect.width || !rect.height) return;
    x = Math.max(-0.5, Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5));
    y = Math.max(-0.5, Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5));
    agendar();
  }
  function comecar(e) {
    if (!livre()) return;
    medir();
    vit.classList.add('is-toque');
    seguir(e);
  }

  vit.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'touch') comecar(e); });
  vit.addEventListener('pointerdown', function (e) {
    if (!livre()) return;
    partida = { x: e.clientX, y: e.clientY };
    apertado = true;
    comecar(e);
  });
  vit.addEventListener('pointermove', function (e) {
    if (!livre() || !vit.classList.contains('is-toque')) return;
    seguir(e);
  }, { passive: true });
  ['pointerleave', 'pointercancel'].forEach(function (nome) { vit.addEventListener(nome, soltar); });
  vit.addEventListener('pointerup', function (e) {
    apertado = false;
    if (e.pointerType === 'touch') soltar(); else agendar();
  });
  window.addEventListener('scroll', function () { rect = null; }, { passive: true });

  /* o toque troca a cor (e só ele: arrastar para inclinar não troca) */
  vit.addEventListener('click', function (e) {
    if (!livre()) return;
    if (partida && (Math.abs(e.clientX - partida.x) > TOQUE_MAX || Math.abs(e.clientY - partida.y) > TOQUE_MAX)) return;
    tom = (tom + 1) % TONS;
    if (tom) vit.setAttribute('data-tom', String(tom)); else vit.removeAttribute('data-tom');
    vit.classList.add('is-troca');
    clearTimeout(saida);
    saida = setTimeout(function () { vit.classList.remove('is-troca'); }, RECUO_MS);
  });
})();
