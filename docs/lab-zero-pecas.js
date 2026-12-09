/* Laboratório do Zero com peças: monta o motor real UMA vez (o motor guarda um Zero por página) e expõe window.__lab para o fotógrafo
   (docs/lab-zero-pecas-fotos.mjs) trocar o caso (neutro, clínica veterinária, confeitaria) e pôr o estado pedido. */
(function () {
  'use strict';
  var CASOS = {
    neutro: { fala: 'Conta o seu negócio para o Zero', cena: null },
    vet: { fala: 'Clínica veterinária, atendemos cães e gatos', cena: { lugar: 'consultorio_vet', pecas: ['gato', 'pata', 'estetoscopio'] } },
    brownie: { fala: 'Faço brownie por encomenda', cena: { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'caixa_presente'] } }
  };
  var raiz = document.getElementById('casos');
  var el = document.createElement('section'), fala = document.createElement('p'), canvas = document.createElement('canvas');
  el.className = 'caso'; el.id = 'caso'; fala.className = 'caso__fala'; fala.textContent = CASOS.neutro.fala;
  el.appendChild(fala); el.appendChild(canvas); raiz.appendChild(el);
  var zero = window.BZMiniCenas.zero(el, { balao: fala, cena: null });
  window.__lab = {
    zero: zero, casos: CASOS,
    caso: function (id) { fala.textContent = CASOS[id].fala; zero.cena(CASOS[id].cena); zero.balao(fala); return zero.caso(); }
  };
  document.body.setAttribute('data-pronto', '1');
})();
