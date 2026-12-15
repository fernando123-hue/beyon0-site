/* ==========================================================================
   CARGA TARDIA — os canvases decorativos (rede, campo, trilho, mini AI Core, estação, plasma, fundo do hero) só
   começam a rodar DEPOIS que a página termina de chegar pela travessia (js/passagem.js).

   Por quê (medido, celular 390 px com CPU 4x, Início -> Sites, produção): a chegada caía a ~38 fps com 3 a 9 tarefas
   longas porque, no mesmo instante em que a página voava para o lugar, ~10 scripts decorativos (~230 KB) eram
   executados e montavam os canvases. Sem eles a mesma chegada fica em ~50 fps com 1 a 2 tarefas longas. O voo
   (css/passagem.css) já é de transform/opacity; o que o travava era a thread principal ocupada.

   Como: no HTML esses scripts ficam como <script type="text/tardio" src="js/x.js">. O navegador ignora o tipo e não
   baixa nem executa; o ?v=<hash> da montagem (cloudflare/montar-publico.mjs) continua valendo porque o src segue lá.
   Este arquivo, `defer` como os outros, recria cada um como script comum, na MESMA ordem (async = false):
   - chegando pela passagem: espera 'passagem:chegou' e um momento ocioso do navegador (rede de segurança: 3,5 s);
     marca html.chegada-tardia para o js/rede.js seguir o caminho da chegada sem esperar um evento que já passou;
   - qualquer outra visita (link direto, recarregar): carrega já, como antes.
   Sem JS nada disso existe (os canvases são só decoração). Movimento é acréscimo: nada aqui esconde conteúdo.
   ========================================================================== */
(function () {
  'use strict';
  var html = document.documentElement;
  var B = window.BEYON || {};
  var lista = [].slice.call(document.querySelectorAll('script[type="text/tardio"][src]'));
  if (!lista.length) return;

  var feito = false;
  var chegando = html.classList.contains('passagem-chega') && !!B.on;

  function carregar() {
    if (feito) return;
    feito = true;
    /* só marca se a chegada JÁ terminou (o evento passou); pela rede de segurança, com o voo ainda em curso, o rede.js
       espera o evento de verdade */
    if (chegando && !html.classList.contains('passagem-chega')) html.classList.add('chegada-tardia');
    lista.forEach(function (molde) {
      var s = document.createElement('script');
      s.src = molde.getAttribute('src');
      s.async = false;   /* inserido por script, `async = false` mantém a ORDEM de execução */
      document.body.appendChild(s);
    });
  }

  if (!chegando) { carregar(); return; }
  var ocioso = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1); };
  B.on('passagem:chegou', function () { ocioso(carregar, { timeout: 800 }); });
  setTimeout(carregar, 3500);   /* a rede: a travessia não terminou (aba oculta, passagem.js ausente) */
})();
