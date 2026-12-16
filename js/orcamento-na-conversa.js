/* ==========================================================================
   OS MODELOS E OS AJUSTES DENTRO DA CONVERSA (orçamento no chat, parte 2; spec docs/superpowers/specs/2026-12-10-orcamento-no-chat-design.md).
   Com o chat limpo e a chave BZ_CHAT_MODELOS, os blocos "Três modelos para o seu site" (#o-direcoes) e "Ajuste do seu jeito" (#o-ajustes) deixam de ser
   seções soltas abaixo da conversa e passam a ser itens DELA: o Zero fala, e o cartão dos modelos (ou dos ajustes) aparece ali, na hora de cada um.
   É uma mudança de LUGAR, não de comportamento: os blocos são os mesmos nós do DOM (ids, botões, carrossel, visor, a decisão "não dá para trocar de
   modelo"), então tudo o que js/orcamento.js, orcamento-ajustes.js, orcamento-carrossel.js e orcamento-visor.js fazem continua valendo, e o preço, a
   escolha e o pedido seguem sendo do servidor.
   A parte 3 usa o mesmo mecanismo para o resumo (#o-escopo, com o aceite), atrás da chave BZ_CHAT_RESUMO, que só vale junto com a dos modelos (nível 2 em atualizar).
   O pagamento do sinal (#o-pagamento) segue onde sempre esteve: ver o comentário de GRUPOS. Depois de pago, o recibo e o que vem depois ficam como estão.
   - Cada bloco entra num <li data-toque data-toque-tardio>: quando a conversa é redesenhada (js/orcamento.js, conversa()), os itens "tardios" saem e voltam
     depois das falas, na mesma ordem, e o bloco vai junto.
   - O bloco só é levado quando está à vista (a etapa dele chegou). Se o chat limpo cair ("Seguir tocando", ou a IA falha), cada bloco volta exatamente ao
     lugar de onde saiu (um marcador escondido fica lá), e a página é a de hoje.
   - Só em tela estreita (< 900 px, onde a conversa corre com a página). No desktop, a conversa é uma caixa com rolagem própria: os blocos ficam onde sempre estiveram.
   - Sem a chave, este módulo nem se mexe. Sem JS, a página é a de sempre (os blocos já estão no HTML, no lugar de hoje).
   ES5; sem estilo inline (css/orcamento-na-conversa.css).
   ========================================================================== */
(function () {
  'use strict';
  var doc = document, log = doc.getElementById('o-log');
  if (!log) return;
  /* na ordem em que a pessoa os vê, em dois grupos (cada um atrás da sua chave): 1 = os modelos e os ajustes (parte 2); 2 = o resumo e o pagamento (parte 3) */
  /* O PAGAMENTO (#o-pagamento) FICA DE FORA, de propósito (revisão da parte 3): (1) o restante é o mesmo bloco, que js/orcamento-restante.js realoca para junto do
     #o-noar; levá-lo para a conversa o deixaria visível por dentro de um item escondido; (2) os campos de cartão do Mercado Pago são iframes, e tirar o item do DOM
     (a conversa é redesenhada a cada fala) os recarrega e perde o que a pessoa digitou. Só entra aqui com prova no navegador, com o SDK de verdade. */
  var GRUPOS = [['o-direcoes', 'o-ajustes'], ['o-escopo']];
  var BLOCOS = GRUPOS[0].concat(GRUPOS[1]);
  function grupoDe(id) { return GRUPOS[0].indexOf(id) >= 0 ? 1 : 2; }
  /* só no celular e na tela estreita (< 900 px): lá a conversa corre com a página. No desktop a conversa é uma caixa com rolagem própria (css/orcamento-palco.css)
     e os modelos ficariam espremidos nela; ali os blocos seguem como sempre, até alguém desenhar o desktop. */
  var mq = window.matchMedia ? window.matchMedia('(max-width: 899px)') : null;
  var pedido = 0;   /* o último nível pedido por js/orcamento.js, para refazer o lugar quando a largura da janela muda */
  var casas = {};   /* id → { li, marca }: o item da conversa que guarda o bloco e o marcador escondido do lugar de onde ele veio */

  function fim() { var u = log.lastElementChild; return u && u.hasAttribute('data-fica') ? u : null; }   /* (o cartão da planta fica sempre por último) */

  function levar(bloco) {
    var li = doc.createElement('li'), marca = doc.createElement('span');
    li.className = 'orc-na-conversa';
    li.setAttribute('data-toque', '');
    li.setAttribute('data-toque-tardio', '');   /* (volta depois das falas quando a conversa é redesenhada) */
    li.setAttribute('data-bloco', bloco.id);
    /* um marcador escondido fica no lugar de origem: a volta não depende de quem mais já saiu dali (um nó "seguinte" guardado podia ter sido levado também) */
    marca.hidden = true;
    marca.setAttribute('data-lugar-de', bloco.id);
    bloco.parentNode.insertBefore(marca, bloco);
    casas[bloco.id] = { li: li, marca: marca };
    log.insertBefore(li, fim());
    li.appendChild(bloco);
  }
  function devolver(id) {
    var c = casas[id], bloco = doc.getElementById(id);
    if (!c) return;
    if (bloco && c.marca.parentNode) c.marca.parentNode.insertBefore(bloco, c.marca);
    if (c.marca.parentNode) c.marca.parentNode.removeChild(c.marca);
    if (c.li.parentNode) c.li.parentNode.removeChild(c.li);
    delete casas[id];
  }

  /* o item some junto com o bloco escondido (sem depender de :has no CSS: o navegador antigo deixaria um vão vazio na conversa) */
  function espelharEscondido(id) { var c = casas[id], bloco = doc.getElementById(id); if (c && bloco) c.li.hidden = bloco.hidden; }

  /* quem redesenha a conversa (js/orcamento.js, conversa()) tira os itens tardios do DOM e os põe de volta depois das falas: tirar um nó do DOM
     perde o foco dele e zera a rolagem lateral do carrossel. guardar() anota os dois; a função devolvida os restaura depois do reencaixe */
  function guardar() {
    var a = doc.activeElement, dentro = !!a && a !== doc.body && !!a.closest && !!a.closest('.orc-na-conversa');
    var dirs = doc.getElementById('o-dirs'), esq = dirs ? dirs.scrollLeft : 0;
    return function () {
      if (dentro && a.isConnected && doc.activeElement !== a) a.focus({ preventScroll: true });
      if (dirs && dirs.isConnected && esq && Math.abs(dirs.scrollLeft - esq) > 1) {
        if (dirs.scrollTo) dirs.scrollTo({ left: esq, behavior: 'instant' }); else dirs.scrollLeft = esq;
      }
    };
  }

  /* nivel: 0 nada (sem a chave ou o chat limpo caiu), 1 os modelos e os ajustes, 2 também o resumo e o pagamento. `true` vale 1 (a parte 2 sozinha).
     Chamado a cada desenho da tela (js/orcamento.js, render) */
  function atualizar(quer) {
    pedido = quer === true ? 1 : Number(quer) || 0;
    var nivel = !mq || mq.matches ? pedido : 0;
    var ativo = nivel > 0;
    BLOCOS.forEach(function (id) {
      var bloco = doc.getElementById(id);
      if (!bloco) return;
      if (grupoDe(id) > nivel) { if (casas[id]) devolver(id); return; }
      if (!casas[id] && !bloco.hidden) levar(bloco);
      espelharEscondido(id);
    });
    /* a ordem do que já está na conversa segue a dos blocos (um bloco levado antes do outro não troca de lugar com o desenho seguinte) */
    if (ativo) {
      var anterior = null;
      BLOCOS.forEach(function (id) {
        var c = casas[id];
        if (!c) return;
        if (anterior && anterior.li.parentNode === log && c.li.parentNode === log && anterior.li.compareDocumentPosition(c.li) & 2) log.insertBefore(c.li, anterior.li.nextSibling);
        anterior = c;
      });
    }
  }

  if (mq && mq.addEventListener) mq.addEventListener('change', function () { atualizar(pedido); });

  window.BZNaConversa = { atualizar: atualizar, guardar: guardar, _casas: function () { return casas; } };
})();
