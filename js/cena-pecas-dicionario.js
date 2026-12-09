/* QUEM ESCOLHE AS PEÇAS PELAS PALAVRAS, NO APARELHO (Desenho sob medida, Fase 1 inicial; plano 2026-12-09 do cofre). Do ramo tocado e do que ela
   escreveu: o lugar novo e as peças do catálogo (js/cena-pecas.js). 0 ms, sem rede, determinístico. Só acrescenta: sem palavra que case, devolve null
   e a cena fica no lugar do ramo, como hoje (js/cena-dicionario.js não muda). Convenção do dicionário de hoje: minúsculas e sem acento (js/oracao.js),
   a negação vale na mesma oração. Na dúvida, nada: "apoio" (estetoscópio, mesa de exame, forno...) só chama a peça com o lugar já escolhido; o ramo
   precisa combinar; falso amigo ("cachorro quente") sai antes; texto com < ou > é ignorado por inteiro.
   Usa js/oracao.js e js/cena-pecas.js. PURO, ES5: window.BZCenaPecasDicionario (os dois antes), CommonJS no Node. Nunca lança; nenhum texto dela
   sai daqui, só códigos do catálogo. */
(function (raiz, fabrica) {
  'use strict';
  var cjs = typeof module === 'object' && module && module.exports;
  var api = fabrica(cjs ? require('./oracao.js') : raiz && raiz.BZOracao, cjs ? require('./cena-pecas.js') : raiz && raiz.BZCenaPecas);
  if (cjs) module.exports = api;
  if (raiz) raiz.BZCenaPecasDicionario = api;
})(typeof window !== 'undefined' ? window : null, function (O, P) {
  'use strict';

  if (!O || !P || !P.TABELA) return Object.freeze({ pecasDoCaso: function () { return null; } });

  var MINIMO = 3;
  var ESCAPAR = /[.*+?^${}()|[\]\\]/g;
  /* palavras que parecem uma peça e não são ("cachorro quente" é lanche) saem do texto antes de casar */
  var FALSOS_AMIGOS = new RegExp('\\b(?:cachorros? ?-? ?quentes?|gatos? por lebre|gato escaldado|gato do mato|(?:cao|caes|cachorros?) ?-? ?guia' +
    '|formas? de (?:pagamento|contato|entrega|trabalho|envio)|colher (?:dados|informacoes|opinioes|feedback|depoimentos|avaliacoes|resultados))\\b', 'g');

  /* a lista de palavras vira UMA expressão: "*" no fim = qualquer terminação; cada palavra inteira, só letras, números e espaço */
  function expressao(palavras) {
    var partes = palavras.map(function (w) {
      var curinga = w.charAt(w.length - 1) === '*', base = curinga ? w.slice(0, -1) : w;
      return base.replace(ESCAPAR, '\\$&') + (curinga ? '\\w*' : '');
    });
    return new RegExp('\\b(?:' + partes.join('|') + ')\\b', 'g');
  }
  /* o que olhar em cada lugar novo, montado uma vez */
  var LUGARES = P.LUGARES_NOVOS.map(function (lugar) {
    var info = P.LUGAR_INFO[lugar];
    return {
      lugar: lugar, ramos: info.ramos, ramosDaPeca: info.ramosDaPeca, padrao: info.padrao, palavras: expressao(info.palavras),
      contexto: info.contexto.length ? expressao(info.contexto) : null,
      pecas: P.pecasDoLugar(lugar).map(function (codigo) {
        var p = P.TABELA[codigo];
        return {
          codigo: codigo, ramos: p.ramos, proprias: p.palavras.length ? expressao(p.palavras) : null, apoio: p.apoio.length ? expressao(p.apoio) : null,
          fraco: p.fraco.length ? expressao(p.fraco) : null
        };
      })
    };
  });

  /* citada(t, re): 'dita' se alguma ocorrência vale (com o índice da 1ª), 'negada' se só há ocorrências negadas, senão 'nada'. t: já passado por semAcento */
  function citada(t, re) {
    var m = O.achaSemNegar(t, re);
    if (m) return { estado: 'dita', indice: m.index };
    return { estado: t.search(re) >= 0 ? 'negada' : 'nada', indice: -1 };
  }

  /* o que um lugar achou no texto: { lugar, pontos, ditas: [{codigo, indice}], negadas: [codigo] } ou null (nada casou ou o ramo não combina).
     Quem escolhe o lugar: palavra DO lugar (clínica, confeitaria) em qualquer ramo que combina; palavra de uma peça só nos "ramosDaPeca" do lugar.
     Fora deles, a palavra da peça (um "gato" no nome da empresa) só vale com o lugar já escolhido por palavra de lugar. */
  function olhar(L, ramo, t) {
    if (L.ramos.indexOf(ramo) < 0) return null;
    var pontos = 0, ditas = [], negadas = [], i, c, a, ap, achouLugar = citada(t, L.palavras).estado === 'dita', soando = L.ramosDaPeca.indexOf(ramo) >= 0;
    var jaDita = function (codigo) { return ditas.some(function (d) { return d.codigo === codigo; }); };
    if (achouLugar) pontos++;
    for (i = 0; i < L.pecas.length; i++) {
      c = L.pecas[i];
      if (c.ramos.indexOf(ramo) < 0) continue;
      a = c.proprias ? citada(t, c.proprias) : { estado: 'nada', indice: -1 };
      if (a.estado === 'dita' && (soando || achouLugar)) { pontos++; ditas.push({ codigo: c.codigo, indice: a.indice }); }
      else if (a.estado === 'negada') negadas.push(c.codigo);
    }
    if (!pontos) return null;
    var contexto = !L.contexto || citada(t, L.contexto).estado === 'dita';
    for (i = 0; i < L.pecas.length; i++) {
      c = L.pecas[i];
      if (c.ramos.indexOf(ramo) < 0 || jaDita(c.codigo)) continue;
      ap = c.apoio ? citada(t, c.apoio) : { estado: 'nada', indice: -1 };
      if (ap.estado !== 'dita' && c.fraco && contexto) ap = citada(t, c.fraco);
      if (ap.estado === 'dita') ditas.push({ codigo: c.codigo, indice: ap.indice });
      else if (ap.estado === 'negada') negadas.push(c.codigo);
    }
    return { lugar: L.lugar, padrao: L.padrao, pontos: pontos, ditas: ditas, negadas: negadas };
  }

  var ehBicho = function (codigo) { return P.TABELA[codigo].tipo === 'bicho'; };
  /* as peças da cena: as ditas, na ordem do texto (até 5); se forem menos de 3, completa pelo padrão do lugar e depois pela ordem do catálogo,
     sempre sem o que ela negou, e sem outro bicho quando ela já disse qual atende ("só atendo gatos" não ganha cachorro) */
  function escolher(a) {
    var lista = a.ditas.slice().sort(function (x, y) { return x.indice - y.indice; }).map(function (d) { return d.codigo; }).slice(0, P.PECAS_MAX);
    var fontes = [a.padrao, P.pecasDoLugar(a.lugar)], disseBicho = lista.some(ehBicho), i, j, c;
    for (i = 0; i < fontes.length && lista.length < MINIMO; i++) {
      for (j = 0; j < fontes[i].length && lista.length < MINIMO; j++) {
        c = fontes[i][j];
        if (lista.indexOf(c) < 0 && a.negadas.indexOf(c) < 0 && !(disseBicho && ehBicho(c))) lista.push(c);
      }
    }
    return lista;
  }

  /* pecasDoCaso({ ramo, texto }) -> { lugar, pecas } congelado (já conferido pelo catálogo) ou null */
  function pecasDoCaso(caso) {
    try {
      if (!caso || typeof caso !== 'object' || Array.isArray(caso)) return null;
      var ramo = caso.ramo, texto = caso.texto;
      if (P.RAMOS.indexOf(ramo) < 0 || typeof texto !== 'string' || /[<>]/.test(texto)) return null;
      var t = O.semAcento(texto).replace(FALSOS_AMIGOS, ' '), melhor = null, i, a;
      if (!t) return null;
      for (i = 0; i < LUGARES.length; i++) {
        a = olhar(LUGARES[i], ramo, t);
        if (a && (!melhor || a.pontos > melhor.pontos)) melhor = a;
      }
      if (!melhor) return null;
      var r = P.validar({ lugar: melhor.lugar, pecas: escolher(melhor) });
      return r.ok ? r.cena : null;
    } catch (x) { return null; }
  }

  return Object.freeze({ pecasDoCaso: pecasDoCaso });
});
