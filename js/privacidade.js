/* A página de privacidade: monta o link de WhatsApp (o número vem de js/tel.js) e, depois de a página assentar,
   devolve o deslize do toque no atalho (privacidade.css). */
(function () {
  'use strict';
  /* só depois do load e das fontes: com a rolagem suave ligada na chegada, a âncora errava o alvo */
  window.addEventListener('load', function () {
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
      document.documentElement.classList.add('rola-suave');
    });
  });
  var tel = window.BEYON_TEL;
  if (!tel) return;
  var links = document.querySelectorAll('[data-wa]');
  for (var i = 0; i < links.length; i++) {
    var assunto = links[i].getAttribute('data-wa') || 'tenho uma dúvida';
    links[i].href = 'https://wa.me/' + tel + '?text=' + encodeURIComponent('Oi! Vim pelo site da Beyon Zero e ' + assunto + '.');
    links[i].rel = 'noopener noreferrer';
    links[i].target = '_blank';
  }
})();
