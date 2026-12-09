/* laboratório das peças (fora do deploy): o dicionário real escolhe, o catálogo real compõe, a geometria e o desenho reais da cena montam.
   Baixa o arquivo do lugar sob demanda, como a tela vai fazer na Fase 3. */
(function () {
  'use strict';
  var P = window.BZCenaPecas, D = window.BZCenaPecasDicionario, T = window.BZCenaTracos, Desenho = window.BZCenaDesenho, NS = 'http://www.w3.org/2000/svg';
  var CASOS = [
    ['saude', 'Clínica veterinária, atendemos cães e gatos'],
    ['saude', 'Clínica veterinária, cães e gatos, estetoscópio, patinha, mesa de exame'],
    ['saude', 'Sou veterinária e só atendo gatos'],
    ['alimentacao', 'Vendo brownie'],
    ['alimentacao', 'Confeitaria: brownie na forma, caixa de presente, colher de pau e forno'],
    ['alimentacao', 'Faço doces por encomenda'],
    ['servicos', 'Escritório de contabilidade']
  ];
  var QUADROS = [['consultorio_vet', ['cachorro', 'gato', 'mesa_exame', 'estetoscopio', 'pata']], ['confeitaria', ['brownie', 'forma_brownie', 'caixa_presente', 'colher', 'forno']]];

  function carregar(lugar, depois) {
    var s = document.createElement('script');
    s.src = '..' + P.LUGAR_INFO[lugar].arquivo;
    s.onload = depois;
    s.onerror = function () { document.body.setAttribute('data-erro', lugar); depois(); };
    document.head.appendChild(s);
  }
  function el(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto) e.textContent = texto;
    return e;
  }
  function pecaSozinha(codigo) {
    var fig = el('figure', 'peca'), svg = document.createElementNS(NS, 'svg'), tr = P.desenho(codigo), i, p;
    svg.setAttribute('viewBox', '0 0 40 40');
    svg.setAttribute('aria-hidden', 'true');
    for (i = 0; tr && i < tr.length; i++) { p = document.createElementNS(NS, 'path'); p.setAttribute('d', tr[i].d); svg.appendChild(p); }
    fig.appendChild(svg);
    fig.appendChild(el('figcaption', '', P.TABELA[codigo].nome));
    return fig;
  }
  /* a cena: a sala do lugar de hoje (sem o móvel) por baixo, o cenário e as peças do lugar novo por cima */
  function cena(lugar, codigos) {
    var c = P.compor(lugar, codigos), base = T.tracosDaCena({ lugar: c.base, gente: 0, canais: [], oferta: null, destaque: null });
    var sala = base.grupos.filter(function (g) { return g.papel !== 'movel'; });
    return { grupos: sala.concat(c.grupos.map(function (g) { return Object.freeze({ papel: g.papel, ordem: g.ordem + sala.length, x: g.x, y: g.y, escala: g.escala, tracos: g.tracos }); })) };
  }
  function quadro(legenda, desenho) {
    var caso = el('section', 'caso'), vitrine = el('div', 'caso__vitrine'), nasce = el('div', 'caso__nasce'), alvo = el('div');
    caso.appendChild(el('p', 'lab__legenda', legenda));
    nasce.appendChild(alvo); vitrine.appendChild(nasce); caso.appendChild(vitrine);
    document.getElementById('cenas').appendChild(caso);
    Desenho.desenhar(document, alvo, desenho);
  }
  function montar() {
    var grade = el('div', 'pecas'), i;
    for (i = 0; i < P.PECAS.length; i++) grade.appendChild(pecaSozinha(P.PECAS[i]));
    document.getElementById('pecas').appendChild(grade);
    QUADROS.forEach(function (q) { quadro(q[0] + ' (as 5 peças)', cena(q[0], q[1])); });
    CASOS.forEach(function (c) {
      var r = D.pecasDoCaso({ ramo: c[0], texto: c[1] });
      if (r) { quadro(c[1] + ' -> ' + r.lugar + ': ' + r.pecas.join(', '), cena(r.lugar, r.pecas)); return; }
      /* nada casou: a cena de hoje, no lugar do ramo */
      quadro(c[1] + ' -> null (a cena de hoje, sem peça)', T.tracosDaCena({ lugar: c[0] === 'servicos' ? 'escritorio' : 'cozinha', gente: 0, canais: [], oferta: null, destaque: null }));
    });
    document.body.setAttribute('data-pronto', '1');
  }
  /* os dois arquivos de lugar, um depois do outro; só então desenha */
  carregar('consultorio_vet', function () { carregar('confeitaria', montar); });
})();
