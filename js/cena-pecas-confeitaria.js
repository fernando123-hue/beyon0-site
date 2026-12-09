/* O LUGAR "CONFEITARIA" (Desenho sob medida, Fase 1 inicial): o desenho por código das 5 peças (brownie, forma de brownie, caixa de presente, colher,
   forno) e do cenário (a bancada). Baixado sob demanda, só quando a cena é desse lugar (a url fica em BZCenaPecas.LUGAR_INFO.confeitaria.arquivo).
   Traço de 1 px numa grade de 40 x 40, a base de cada peça em y = 38, nada de preenchimento nem efeito: só caminho. O ponto é um traço de 0,2 de
   comprimento (a ponta redonda do CSS faz o círculo). ES5; registra no catálogo (js/cena-pecas.js, que vem antes) e não exporta nada. */
(function (raiz, fabrica) {
  'use strict';
  var cjs = typeof module === 'object' && module && module.exports;
  fabrica(cjs ? require('./cena-pecas.js') : raiz && raiz.BZCenaPecas);
})(typeof window !== 'undefined' ? window : null, function (P) {
  'use strict';
  if (!P || !P.PRIMITIVAS) return;
  var R = P.PRIMITIVAS.R, C = P.PRIMITIVAS.C, E = P.PRIMITIVAS.E;
  var t = function (d) { return { d: d, ac: false }; };

  /* o brownie: um tablete em perspectiva (frente, tampo e lado), com a camada e as pepitas */
  var BROWNIE = [
    t(R(5, 22, 22, 16, 0)), t('M5 22L13 14H35L27 22'), t('M35 14V30L27 38'),
    t('M5 30Q11 28.5 16 30Q21 31.5 27 30'), t('M27 30L35 22'),         /* a camada de recheio */
    t('M14.5 18.8Q17.5 17 20.5 18.5'),                                  /* a trinca do tampo */
    t(C(25, 17.8, 1.5)), t(C(30, 16.8, 1.2)),                           /* as nozes em cima */
    t('M11 34h.4M17 35.5h.4M23 33.5h.4')                                /* as pepitas da massa */
  ];

  /* a forma: vista de cima e de frente, o brownie cortado em seis dentro dela */
  var FORMA = [
    t('M3 32H31L37 20H9Z'), t('M3 32V38H31V32'), t('M37 20V26L31 38'),
    t('M5.5 30H28.5L33.5 22H10.5Z'),
    t('M13.2 30L18.2 22M20.8 30L25.8 22M8 26H31')
  ];

  /* a caixa de presente: tampa, corpo, a fita e o laço */
  var CAIXA = [
    t(R(4, 14, 32, 7, 1)), t('M6 21V38H34V21'), t('M18 14V38M22 14V38'),
    t('M20 14C13 7 7 4 8.5 9C9.5 12 15 14 20 14'), t('M20 14C27 7 33 4 31.5 9C30.5 12 25 14 20 14')
  ];

  /* a colher de pau na diagonal: a concha e o cabo que afina para a ponta */
  var COLHER = [
    t(E(11, 12, 6.5, 4.8, 45)),
    t('M14.5 17.3L34.2 37.8Q36.5 38 36.8 35.2L16.3 15.6')
  ];

  /* o forno de chão: comandos, puxador, a janela com a grade e os pés */
  var FORNO = [
    t(R(5, 3, 30, 32, 2)), t('M5 11H35'), t(C(11, 7, 1.6)), t(C(20, 7, 1.6)), t(C(29, 7, 1.6)),
    t('M10 15H30'), t(R(9, 19, 22, 12, 1.5)), t('M12 27H28'), t('M9 35V38M31 35V38')
  ];

  /* o cenário: a bancada de trabalho, de uma ponta à outra do forno (as peças pequenas pousam nela) */
  var CENARIO = [t('M76 82H252'), t('M82 82V104M246 82V104')];

  P.registrar('confeitaria', {
    cenario: CENARIO,
    pecas: { brownie: BROWNIE, forma_brownie: FORMA, caixa_presente: CAIXA, colher: COLHER, forno: FORNO }
  });
});
