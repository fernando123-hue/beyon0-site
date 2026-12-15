/* ==========================================================================
   OS CARTÕES ENTRAM UM A UM (dono, 15/12: "conforme descemos pela página essa parte toda pode ter uns efeitos a mais").
   Antes, o bloco inteiro ("Padrão de entrega", o laudo, os passos) entrava de uma vez, com o `is-in` da seção: no celular
   os cartões de baixo animavam fora da tela, sem ninguém ver. Aqui cada cartão ganha o seu `is-vista` quando chega perto
   do pé da tela, e o CSS (css/motion.css, "AS LETRAS DOS CARTÕES") faz a entrada dele: a régua de luz na aresta, as letras
   que secam e a marca que gira.
   • Um IntersectionObserver só, sem medir layout e sem laço por quadro; cada cartão é solto do observador ao entrar.
   • O que já ficou para cima da tela (recarregou no meio da página) entra sem esperar.
   • O movimento é acréscimo: sem IntersectionObserver, ou com movimento reduzido, a classe `com-vista` nem é posta e
     tudo fica visível e parado. O estado "escondido" do CSS só vale com `com-vista`.
   ========================================================================== */
(function () {
  'use strict';
  var html = document.documentElement;
  var B = window.BEYON || {};
  var CARTOES = '.spec__item, .laudo__row, .passo';
  if (!('IntersectionObserver' in window)) return;
  if (B.reduced || html.classList.contains('menos-movimento')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cartoes = [].slice.call(document.querySelectorAll(CARTOES));
  if (!cartoes.length) return;

  html.classList.add('com-vista');
  try {
    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (!e.isIntersecting && e.boundingClientRect.top >= 0) return;   /* (abaixo da tela: espera) */
        e.target.classList.add('is-vista');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    cartoes.forEach(function (c) { io.observe(c); });
  } catch (err) {
    /* sem o observador, nada fica escondido */
    html.classList.remove('com-vista');
  }
})();
