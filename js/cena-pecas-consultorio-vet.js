/* O LUGAR "CONSULTÓRIO VETERINÁRIO" (Desenho sob medida, Fase 1 inicial): o desenho por código das 5 peças (cachorro, gato, mesa de exame, estetoscópio,
   pata) e do cenário. Baixado sob demanda, só quando a cena é desse lugar (a url fica em BZCenaPecas.LUGAR_INFO.consultorio_vet.arquivo). Traço de 1 px
   numa grade de 40 x 40, a base de cada peça em y = 38, nada de preenchimento nem efeito: só caminho. O ponto é um traço de 0,2 de comprimento (a ponta
   redonda do CSS faz o círculo). ES5; registra no catálogo (js/cena-pecas.js, que vem antes) e não exporta nada. */
(function (raiz, fabrica) {
  'use strict';
  var cjs = typeof module === 'object' && module && module.exports;
  fabrica(cjs ? require('./cena-pecas.js') : raiz && raiz.BZCenaPecas);
})(typeof window !== 'undefined' ? window : null, function (P) {
  'use strict';
  if (!P || !P.PRIMITIVAS) return;
  var R = P.PRIMITIVAS.R, C = P.PRIMITIVAS.C, E = P.PRIMITIVAS.E;
  var t = function (d) { return { d: d, ac: false }; };

  var CACHORRO = [
    /* contorno de uma volta só: garupa, dorso, pescoço, cabeça, focinho, queixo, peito, pata da frente, barriga, pata de trás */
    t('M27.5 15.5L28.5 10Q30 7.5 33.5 8Q36 9 37 11.5L39 12.5V14.5Q37 15.5 34 15.5Q31 16 30.5 18.5Q30.5 21 29 23.5V37.5H25.5V26Q20 28 15 26.5L14.5 31.5L14 37.5H10L10.5 32Q6 30 6.8 22.5Q7 17 11 15.5H27.5'),
    t('M30 9Q27 10.5 27.5 15Q30 14.5 31 11.5'),   /* a orelha caída */
    t('M7 18.5Q3.5 16 4.5 10.5'),                  /* o rabo */
    t('M34 10.8h.6'),                              /* o olho */
    t('M38.2 12.8h.3')                             /* o nariz */
  ];

  var GATO = [
    t('M13 6L18.3 9Q20 8.6 21.7 9L27 6L27.5 13Q28 20 20 21Q12 20 12.5 13Z'),   /* a cabeça com as duas orelhas */
    t('M16.2 13.8h.2'), t('M23.6 13.8h.2'),                                    /* os olhos */
    t('M19.4 16.2h1.2'),                                                       /* o nariz */
    t('M11 16H6.5M11.3 18.2L7 19.8M29 16H33.5M28.7 18.2L33 19.8'),             /* os bigodes */
    t('M15.5 20.5Q11 24 11 31Q11 38 20 38Q29 38 29 31Q29 24 24.5 20.5'),      /* o corpo sentado */
    t('M17.5 29.5V37.5M22.5 29.5V37.5'),                                       /* as patas da frente */
    t('M28.8 35Q36 36 35.5 28Q35.2 24.5 32.5 25')                              /* o rabo enrolado */
  ];

  var MESA_EXAME = [
    t(R(2, 16, 36, 5, 2)),                 /* o tampo de inox */
    t('M4 16V13.5H12V16'),                 /* o apoio da cabeça */
    t(R(16, 21, 8, 10, 0)),                /* a coluna */
    t('M16 31L10 38H30L24 31')             /* o pé */
  ];

  var ESTETOSCOPIO = [
    t(C(10, 4.3, 1.3)), t(C(24, 4.3, 1.3)),          /* as olivas */
    t('M10 5.6C10 12 17 11 17 17'), t('M24 5.6C24 12 17 11 17 17'),   /* os dois tubos até a junção */
    t('M17 17V25C17 32 19 33.5 22.5 33.5'),          /* o tubo único até a campânula */
    t(C(27, 33.5, 4.5)), t(C(27, 33.5, 1.8))         /* a campânula */
  ];

  var PATA = [
    t('M20 21C25 21 30 26 30 30C30 34.5 26 35 22.5 33.5Q20 32.5 17.5 33.5C14 35 10 34.5 10 30C10 26 15 21 20 21Z'),   /* a almofada */
    t(E(8.5, 19, 2.8, 3.8, -25)), t(E(15, 11.5, 3, 4.2, -8)), t(E(25, 11.5, 3, 4.2, 8)), t(E(31.5, 19, 2.8, 3.8, 25))   /* os quatro dedos */
  ];

  /* o cenário: um armário de parede acima da mesa de exame (o móvel de hoje, a cadeira de consultório, não cabe aqui) */
  var CENARIO = [t(R(226, 30, 56, 18, 1)), t('M254 30V48'), t('M250 37V41M258 37V41')];

  P.registrar('consultorio_vet', {
    cenario: CENARIO,
    pecas: { cachorro: CACHORRO, gato: GATO, mesa_exame: MESA_EXAME, estetoscopio: ESTETOSCOPIO, pata: PATA }
  });
});
