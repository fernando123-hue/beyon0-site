/* O CATÁLOGO FECHADO DE PEÇAS DA CENA (Desenho sob medida do Orçamento, Fase 0 + 1; cofre: 01 Empresa/Desenho sob medida do Orçamento - plano
   2026-12-09.md; arquitetura em docs/specs/2026-12-09-desenho-sob-medida-pecas.md). UM arquivo para a tela e os testes, no molde de
   js/orcamento-cena-forma.js: script clássico (window.BZCenaPecas), CommonJS no Node. ES5, sem DOM. Nunca lança; validar() devolve CÓPIA congelada.
   A pessoa conta o negócio; quem escolhe só ESCOLHE CÓDIGOS desta lista (o dicionário de palavras, depois o consultor). Ninguém desenha livre,
   ninguém escreve caminho: o desenho de cada peça é código nosso, num arquivo por lugar baixado sob demanda (js/cena-pecas-<lugar>.js, que chama
   registrar()). Os 10 lugares de hoje (js/orcamento-cena-forma.js) NÃO mudam: os lugares novos ficam aqui e cada um aponta para o lugar de hoje em
   que a cena cai quando nada casa. Grade de cada peça: 40 x 40, traço de 1 px, só caminho; a base da peça (onde ela pisa) é sempre y = 38. */
(function (raiz, fabrica) {
  'use strict';
  var cjs = typeof module === 'object' && module && module.exports;
  var api = fabrica(cjs ? require('./orcamento-cena-forma.js') : raiz && raiz.BZCenaForma);
  if (cjs) module.exports = api;
  if (raiz) raiz.BZCenaPecas = api;
})(typeof window !== 'undefined' ? window : null, function (F) {
  'use strict';

  /* sem js/orcamento-cena-forma.js antes: carrega sem lançar e nunca desenha */
  if (!F) {
    var nada = function () { return null; };
    return Object.freeze({ validar: function () { return { ok: false, erros: [{ caminho: '', codigo: 'objeto' }] }; }, registrar: function () { return 0; }, desenho: nada, cenario: nada, compor: nada });
  }

  var tem = function (o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); };
  var congelar = function (l) { return Object.freeze(l.slice()); };
  var ehObjeto = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
  var naLista = function (lista, v) { return typeof v === 'string' && lista.indexOf(v) >= 0; };

  var GRADE = 40, BASE = 38, PECAS_MAX = 5, TRACOS_MAX = 24, CENARIO_TRACOS_MAX = 12, CAMINHO_MAX = 700;
  var VIEWBOX = '0 0 320 120', PISO_Y = 104;
  var CAMINHO = /^[MLHVCSQTAZmlhvcsqtaz0-9 .,-]+$/;
  var PROIBIDO = /[<>]/;
  var RAMOS = congelar(['servicos', 'saude', 'beleza', 'alimentacao', 'comercio', 'educacao', 'associacao', 'outro']);
  var LUGARES_NOVOS = congelar(['consultorio_vet', 'confeitaria']);
  var LUGARES = congelar(F.LUGARES.concat(LUGARES_NOVOS));
  var PECAS = congelar(['cachorro', 'gato', 'mesa_exame', 'estetoscopio', 'pata', 'brownie', 'forma_brownie', 'caixa_presente', 'colher', 'forno']);
  var CAMPOS = congelar(['lugar', 'pecas']);

  /* ---------- as primitivas do traço (as mesmas de js/planta-pecas.js: R = retângulo com canto, C = círculo; E, G e L são o que faltava) ---------- */
  var num = function (v) { return Math.round(v * 100) / 100; };
  var R = function (x, y, w, h, r) {
    r = r || 0;
    if (!r) return 'M' + x + ' ' + y + 'H' + (x + w) + 'V' + (y + h) + 'H' + x + 'Z';
    return 'M' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w) + ' ' + (y + r) +
      'V' + (y + h - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + w - r) + ' ' + (y + h) + 'H' + (x + r) +
      'A' + r + ' ' + r + ' 0 0 1 ' + x + ' ' + (y + h - r) + 'V' + (y + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x + r) + ' ' + y + 'Z';
  };
  var C = function (cx, cy, r) {
    return 'M' + (cx - r) + ' ' + cy + 'A' + r + ' ' + r + ' 0 1 0 ' + (cx + r) + ' ' + cy + 'A' + r + ' ' + r + ' 0 1 0 ' + (cx - r) + ' ' + cy + 'Z';
  };
  /* elipse com eixo maior inclinado (graus) */
  var E = function (cx, cy, rx, ry, graus) {
    var g = graus || 0, a = g * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    var x1 = num(cx - rx * ca), y1 = num(cy - rx * sa), x2 = num(cx + rx * ca), y2 = num(cy + rx * sa);
    return 'M' + x1 + ' ' + y1 + 'A' + rx + ' ' + ry + ' ' + g + ' 1 0 ' + x2 + ' ' + y2 + 'A' + rx + ' ' + ry + ' ' + g + ' 1 0 ' + x1 + ' ' + y1 + 'Z';
  };
  /* gira uma lista de pontos [x, y] em torno de (cx, cy) */
  var G = function (pontos, graus, cx, cy) {
    var a = graus * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    return pontos.map(function (p) { var dx = p[0] - cx, dy = p[1] - cy; return [num(cx + dx * ca - dy * sa), num(cy + dx * sa + dy * ca)]; });
  };
  /* linha quebrada pelos pontos (fechada se fechar for verdadeiro) */
  var L = function (pontos, fechar) {
    return pontos.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join('') + (fechar ? 'Z' : '');
  };
  var PRIMITIVAS = Object.freeze({ R: R, C: C, E: E, G: G, L: L });

  /* ---------- onde a peça cabe: o APOIO (o chão pisa o piso, a bancada pousa nela, a parede pendura no alto) e a CAIXA do desenho na grade de 40
     ([x0, y0, x1, y1], medida dos próprios desenhos; o teste confere). A posição e o tamanho na cena NÃO são fixos: dependem de QUANTAS peças há e
     de haver gente na sala (distribuir, mais abaixo). ---------- */
  var encaixe = function (apoio, caixa) { return Object.freeze({ apoio: apoio, caixa: congelar(caixa) }); };
  var SAUDE_VET = ['saude', 'servicos', 'comercio', 'outro'];
  var DOCES = ['alimentacao', 'comercio', 'outro'];
  var BANCADA = 82;   /* o tampo da bancada da confeitaria (desenhada por distribuir, só quando há peça pousada nela) */

  var peca = function (nome, tipo, ramos, lugares, palavras, apoio, fraco) {
    return Object.freeze({
      nome: nome, tipo: tipo, ramos: congelar(ramos), lugares: Object.freeze(lugares), palavras: congelar(palavras), apoio: congelar(apoio), fraco: congelar(fraco || [])
    });
  };
  /* palavras: minúsculas, sem acento; "*" no fim = qualquer terminação. "palavras" chamam a peça E o lugar, mas só nos ramos de "ramosDaPeca" do lugar
     (bicho sozinho em "serviços" é nome de empresa, adestrador, pet shop: não é clínica); nos outros ramos precisam de palavra de lugar no texto.
     "apoio" só chama a peça quando o lugar já foi escolhido por outra palavra (estetoscópio e mesa de exame também são de clínica de gente; "forno" é
     de qualquer cozinha). "fraco" é apoio ambíguo ("forma de pagamento", "colher dados"): só vale se o texto também trouxer uma palavra do "contexto" do lugar */
  var TABELA = Object.freeze({
    cachorro: peca('cachorro', 'bicho', SAUDE_VET, { consultorio_vet: encaixe('chao', [3, 7, 40, 38]) }, ['cachorr*', 'cao', 'caes', 'cadela*', 'canino*'], []),
    gato: peca('gato', 'bicho', SAUDE_VET, { consultorio_vet: encaixe('chao', [6, 6, 37, 38]) }, ['gato', 'gatos', 'gata', 'gatas', 'gatinh*', 'felino*'], []),
    mesa_exame: peca('mesa de exame', 'objeto', SAUDE_VET, { consultorio_vet: encaixe('chao', [2, 13, 38, 38]) }, [], ['mesa de exame', 'mesa de exames', 'mesa de consulta', 'maca']),
    estetoscopio: peca('estetoscópio', 'ferramenta', SAUDE_VET, { consultorio_vet: encaixe('parede', [8, 3, 32, 38]) }, [], ['estetoscopio*', 'ausculta*']),
    pata: peca('pata', 'objeto', SAUDE_VET, { consultorio_vet: encaixe('parede', [5, 7, 35, 35]) }, [], ['pata', 'patas', 'patinh*']),
    brownie: peca('brownie', 'produto', DOCES, { confeitaria: encaixe('bancada', [5, 14, 35, 38]) }, ['brownie*'], []),
    forma_brownie: peca('forma de brownie', 'ferramenta', DOCES, { confeitaria: encaixe('bancada', [3, 20, 37, 38]) }, [], ['forma de brownie', 'assadeira*'], ['forma', 'formas']),
    caixa_presente: peca('caixa de presente', 'produto', DOCES, { confeitaria: encaixe('bancada', [4, 4, 36, 38]) }, [],
      ['caixa de presente', 'caixas de presente', 'caixinha*', 'kit presente', 'embalagem*', 'presentear']),
    colher: peca('colher', 'ferramenta', DOCES, { confeitaria: encaixe('bancada', [5, 6, 37, 38]) }, [], ['colherzinha*'], ['colher', 'colheres']),
    forno: peca('forno', 'objeto', DOCES, { confeitaria: encaixe('chao', [5, 3, 35, 38]) }, [], ['forno', 'fornos', 'fornada*'])
  });
  var lugar = function (base, ramos, ramosDaPeca, palavras, contexto, padrao, arquivo) {
    return Object.freeze({
      base: base, ramos: congelar(ramos), ramosDaPeca: congelar(ramosDaPeca), palavras: congelar(palavras), contexto: congelar(contexto), padrao: congelar(padrao), arquivo: arquivo
    });
  };
  /* base: o lugar de hoje em que a cena cai quando nada casa; ramosDaPeca: os ramos em que a palavra de uma peça sozinha já escolhe o lugar (o resto
     pede palavra de lugar); palavras: as que escolhem o lugar em qualquer ramo que combina (clínica, não bicho); contexto: o assunto do lugar, que
     libera as palavras "fracas" das peças; padrao: as peças de um lugar escolhido sem nenhuma peça dita (3 a 5) */
  var LUGAR_INFO = Object.freeze({
    consultorio_vet: lugar('consultorio', SAUDE_VET, ['saude'],
      ['clinica veterinaria', 'hospital veterinario', 'consultorio veterinario', 'veterinari*', 'animais de estimacao'], [],
      ['cachorro', 'gato', 'mesa_exame'], '/js/cena-pecas-consultorio-vet.js'),
    confeitaria: lugar('cozinha', DOCES, DOCES,
      ['confeitaria', 'confeiteir*', 'doceria', 'doces por encomenda', 'doces sob encomenda', 'doces caseiros', 'doces finos', 'docinhos', 'bolos e doces', 'brigadeir*'],
      ['brownie*', 'doce*', 'docinh*', 'bolo*', 'brigadeir*', 'confeit*', 'chocolate', 'cacau'],
      ['brownie', 'forma_brownie', 'caixa_presente'], '/js/cena-pecas-confeitaria.js')
  });

  /* as peças de um lugar novo, na ordem do catálogo; lugar de hoje ou fora da lista: nenhuma */
  function pecasDoLugar(l) {
    var r = [], i;
    if (!naLista(LUGARES_NOVOS, l)) return Object.freeze(r);
    for (i = 0; i < PECAS.length; i++) if (tem(TABELA[PECAS[i]].lugares, l)) r.push(PECAS[i]);
    return Object.freeze(r);
  }

  /* ---------- o validador ---------- */
  /* um código de lista: '' se bom, senão o código do erro */
  function conferirCodigo(lista, v, obrigatorio) {
    if (v === null || v === undefined) return obrigatorio ? 'obrigatorio' : '';
    if (typeof v !== 'string') return 'tipo';
    if (PROIBIDO.test(v)) return 'caractere_proibido';
    return naLista(lista, v) ? '' : 'fora_da_lista';
  }
  /* cada campo PRÓPRIO lido uma vez só (getter que muda ou campo herdado não enganam a validação) */
  function copiar(c) {
    var d = {}, i, v;
    for (i = 0; i < CAMPOS.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(c, CAMPOS[i])) continue;
      v = c[CAMPOS[i]];
      d[CAMPOS[i]] = Array.isArray(v) ? v.slice() : v;
    }
    return d;
  }
  function conferirPecas(d, erros, lugarBom) {
    var v = d.pecas, i, e;
    if (v === undefined || v === null) return;
    if (!Array.isArray(v)) { erros.push({ caminho: 'pecas', codigo: 'tipo' }); return; }
    if (v.length > PECAS_MAX) { erros.push({ caminho: 'pecas', codigo: 'fora_do_limite' }); return; }
    for (i = 0; i < v.length; i++) {
      e = conferirCodigo(PECAS, v[i], true);
      if (!e && v.indexOf(v[i]) !== i) e = 'repetido';
      if (!e && lugarBom && !tem(TABELA[v[i]].lugares, d.lugar)) e = 'peca_de_outro_lugar';
      if (e) erros.push({ caminho: 'pecas.' + i, codigo: e });
    }
  }
  /* original: só para achar campo desconhecido; d: a cópia, que é o que se confere */
  function conferir(original, d) {
    var erros = [], k, e;
    for (k in original) if (Object.prototype.hasOwnProperty.call(original, k) && CAMPOS.indexOf(k) < 0) erros.push({ caminho: k, codigo: 'campo_desconhecido' });
    e = conferirCodigo(LUGARES, d.lugar, true);
    if (e) erros.push({ caminho: 'lugar', codigo: e });
    conferirPecas(d, erros, !e);
    return erros;
  }
  /* validar(c) -> { ok: true, cena: { lugar, pecas } } | { ok: false, erros }. Nunca lança */
  function validar(c) {
    try {
      if (!ehObjeto(c)) return { ok: false, erros: [{ caminho: '', codigo: 'objeto' }] };
      var d = copiar(c), erros = conferir(c, d);
      if (erros.length) return { ok: false, erros: erros };
      return { ok: true, cena: Object.freeze({ lugar: d.lugar, pecas: Object.freeze(d.pecas ? d.pecas.slice() : []) }) };
    } catch (x) {
      return { ok: false, erros: [{ caminho: '', codigo: 'objeto' }] };
    }
  }

  /* ---------- o registro dos desenhos (um arquivo por lugar chama registrar uma vez só) ---------- */
  var REGISTRO = Object.create(null);
  /* a lista de traços { d, ac } confirmada e congelada, ou null: só caminho, nenhum ouro (o ouro é do objetivo, quem decide é a cena) */
  function tracosBons(lista, max) {
    var r = [], i, t, d, ac;
    if (!Array.isArray(lista) || !lista.length || lista.length > max) return null;
    for (i = 0; i < lista.length; i++) {
      t = lista[i];
      if (!ehObjeto(t)) return null;
      d = t.d; ac = t.ac;
      if (typeof d !== 'string' || d.length > CAMINHO_MAX || !CAMINHO.test(d) || (ac !== undefined && ac !== false)) return null;
      r.push(Object.freeze({ d: d, ac: false }));
    }
    return Object.freeze(r);
  }
  /* registrar(lugar, { cenario: [traços], pecas: { codigo: [traços] } }) -> quantas peças entraram; 0 se algo estiver errado (nada entra pela
     metade) ou se o lugar já foi registrado (vale a 1ª vez; ninguém troca o desenho depois) */
  function registrar(l, tabela) {
    try {
      if (!naLista(LUGARES_NOVOS, l) || REGISTRO[l] || !ehObjeto(tabela)) return 0;
      var cen = tabela.cenario, pc = tabela.pecas, cenario = [], feitas = Object.create(null), n = 0, k, t;
      if (cen !== undefined) { cenario = tracosBons(cen, CENARIO_TRACOS_MAX); if (!cenario) return 0; }
      if (!ehObjeto(pc)) return 0;
      for (k in pc) {
        if (!Object.prototype.hasOwnProperty.call(pc, k)) continue;
        if (!naLista(PECAS, k) || !tem(TABELA[k].lugares, l)) return 0;
        t = tracosBons(pc[k], TRACOS_MAX);
        if (!t) return 0;
        feitas[k] = t; n++;
      }
      if (!n) return 0;
      REGISTRO[l] = Object.freeze({ cenario: cenario, pecas: feitas });
      return n;
    } catch (x) { return 0; }
  }
  /* o desenho de uma peça (traços congelados) ou null se o código for fora da lista ou o arquivo do lugar ainda não chegou */
  function desenho(codigo) {
    try {
      if (!naLista(PECAS, codigo)) return null;
      var i, r;
      for (i = 0; i < LUGARES_NOVOS.length; i++) {
        r = REGISTRO[LUGARES_NOVOS[i]];
        if (r && r.pecas[codigo]) return r.pecas[codigo];
      }
      return null;
    } catch (x) { return null; }
  }
  function cenario(l) {
    try { return naLista(LUGARES_NOVOS, l) && REGISTRO[l] ? REGISTRO[l].cenario : null; } catch (x) { return null; }
  }

  /* ---------- a composição: o que js/cena-desenho.js desenha ---------- */
  function grupo(papel, ordem, tracos, x, y, escala) {
    return Object.freeze({ papel: papel, ordem: ordem, x: num(x), y: num(y), escala: num(escala), tracos: tracos });
  }
  /* a zona onde as peças ficam, na cena de 320 x 120: sem gente, da direita da moldura da oferta (x 120 a 150) até a parede; com gente, da direita
     da pessoa mais à direita (ela ocupa até x 189, js/cena-tracos.js) */
  var ZONA_SEM_GENTE = 158, ZONA_COM_GENTE = 196, ZONA_FIM = 296;   /* (a regra da sala, js/cena-tracos.js: nenhuma linha a menos de 8 da parede, x 304, nem do teto, y 28) */
  var TOPO_LIVRE = 32, TOPO_COM_PAREDE = 68, PAREDE_ALTA = 50, PAREDE_SOZINHA = 62, PAREDE_MAX_COM_CHAO = 28, PAREDE_MAX_SOZINHA = 52;
  var VAO = 7, VAO_GRUPO = 12, MARGEM_BANCADA = 5, PERNA_BANCADA = 4;
  var ESCALA_MAX = [0, 2.6, 2.1, 1.7, 1.5, 1.4];   /* por quantidade de peças: sozinha, é a maior */
  var comGente = function (o) { return ehObjeto(o) && typeof o.gente === 'number' && isFinite(o.gente) && o.gente > 0; };

  /* uma faixa de peças lado a lado, centrada na zona, todas na MESMA escala: a que cabe na largura, na altura e no teto da quantidade.
     itens: [{ codigo, caixa, ordem, alturaMax (acima do apoio, na cena) }]; fixos = o que a faixa gasta fora das peças (vãos e margens) */
  function escalaDaFaixa(itens, larguraDaZona, fixos, teto) {
    var soma = 0, s = teto, i, it, h;
    for (i = 0; i < itens.length; i++) {
      it = itens[i]; soma += it.caixa[2] - it.caixa[0];
      h = it.altura * 1;   /* altura do desenho na grade */
      if (h > 0) s = Math.min(s, it.alturaMax / h);
    }
    return soma > 0 ? Math.min(s, (larguraDaZona - fixos) / soma) : teto;
  }
  /* distribuir(lugar, codigos, gente) -> { grupos } (peças em ordem de entrada; a bancada, se houver peça nela, antes) */
  function distribuir(l, codigos, gente) {
    var x0 = gente ? ZONA_COM_GENTE : ZONA_SEM_GENTE, larg = ZONA_FIM - x0, meio = (x0 + ZONA_FIM) / 2, n = codigos.length, teto = ESCALA_MAX[n] || ESCALA_MAX[ESCALA_MAX.length - 1];
    var baixas = [], altas = [], i, c, e, it, colocadas = [], bancada = [];
    for (i = 0; i < n; i++) {
      c = codigos[i]; e = TABELA[c].lugares[l];
      it = { codigo: c, caixa: e.caixa, apoio: e.apoio, ordem: i };
      (e.apoio === 'parede' ? altas : baixas).push(it);
    }
    /* de baixo: a bancada primeiro (da esquerda), o chão depois; a ordem da pessoa vale dentro de cada grupo */
    baixas.sort(function (a, b) { return (a.apoio === 'bancada' ? 0 : 1) - (b.apoio === 'bancada' ? 0 : 1) || a.ordem - b.ordem; });
    var topoBaixo = altas.length ? TOPO_COM_PAREDE : TOPO_LIVRE + 4;
    var nBancada = 0, nChao;
    for (i = 0; i < baixas.length; i++) if (baixas[i].apoio === 'bancada') nBancada++;
    nChao = baixas.length - nBancada;
    var fixos = Math.max(0, baixas.length - 1) * VAO + (nBancada && nChao ? VAO_GRUPO - VAO : 0) + (nBancada ? 2 * MARGEM_BANCADA : 0);
    for (i = 0; i < baixas.length; i++) {
      it = baixas[i]; it.altura = BASE - it.caixa[1]; it.alturaMax = (it.apoio === 'bancada' ? BANCADA : PISO_Y) - topoBaixo;
    }
    var s = baixas.length ? escalaDaFaixa(baixas, larg, fixos, teto) : 0, total, cursor, anterior = null;
    if (baixas.length) {
      total = 0;
      for (i = 0; i < baixas.length; i++) total += (baixas[i].caixa[2] - baixas[i].caixa[0]) * s;
      total += fixos;
      cursor = meio - total / 2 + (nBancada ? MARGEM_BANCADA : 0);
      var bx0 = cursor - (nBancada ? MARGEM_BANCADA : 0), bx1 = bx0;
      for (i = 0; i < baixas.length; i++) {
        it = baixas[i];
        if (anterior) cursor += anterior.apoio !== it.apoio ? VAO_GRUPO : VAO;
        var apoioY = it.apoio === 'bancada' ? BANCADA : PISO_Y;
        colocadas.push({ ordem: it.ordem, codigo: it.codigo, x: cursor - it.caixa[0] * s, y: apoioY - BASE * s, escala: s });
        cursor += (it.caixa[2] - it.caixa[0]) * s;
        if (it.apoio === 'bancada') bx1 = cursor + MARGEM_BANCADA;
        anterior = it;
      }
      if (nBancada) {
        bancada = [{ d: 'M' + num(bx0) + ' ' + BANCADA + 'H' + num(bx1), ac: false },
          { d: 'M' + num(bx0 + PERNA_BANCADA) + ' ' + BANCADA + 'V' + PISO_Y + 'M' + num(bx1 - PERNA_BANCADA) + ' ' + BANCADA + 'V' + PISO_Y, ac: false }];
      }
    }
    if (altas.length) {
      var hMax = baixas.length ? PAREDE_MAX_COM_CHAO : PAREDE_MAX_SOZINHA, yc = baixas.length ? PAREDE_ALTA : PAREDE_SOZINHA, soma = 0;
      for (i = 0; i < altas.length; i++) { it = altas[i]; it.altura = it.caixa[3] - it.caixa[1]; it.alturaMax = hMax; soma += it.caixa[2] - it.caixa[0]; }
      var sa = escalaDaFaixa(altas, larg, (altas.length - 1) * VAO, teto);
      cursor = meio - (soma * sa + (altas.length - 1) * VAO) / 2;
      for (i = 0; i < altas.length; i++) {
        it = altas[i];
        colocadas.push({ ordem: it.ordem, codigo: it.codigo, x: cursor - it.caixa[0] * sa, y: yc - (it.caixa[1] + it.caixa[3]) / 2 * sa, escala: sa });
        cursor += (it.caixa[2] - it.caixa[0]) * sa + VAO;
      }
    }
    colocadas.sort(function (a, b) { return a.ordem - b.ordem; });
    return { colocadas: colocadas, bancada: bancada };
  }

  /* compor(lugar, codigos, { gente }) -> { viewBox, base, grupos } congelado, ou null (lugar de hoje, cena inválida, arquivo do lugar ainda não baixado).
     grupos: o cenário do lugar e a bancada, se houver peça pousada nela (papel "movel", na grade da cena), e uma peça por código (papel "peca"), na ordem
     de entrada; a posição e a escala vêm de QUANTAS peças são e de haver gente na sala. "base" é o lugar de hoje cuja sala (piso, paredes, porta)
     fica por baixo; quem junta é a tela (js/cena-tracos.js, que troca o móvel por estes grupos). */
  function compor(l, codigos, opcoes) {
    try {
      var r = validar({ lugar: l, pecas: codigos }), reg, gs = [], ordem = 0, i, cod, d, fixo, moveis;
      if (!r.ok || !naLista(LUGARES_NOVOS, l)) return null;
      reg = REGISTRO[l];
      if (!reg) return null;
      for (i = 0; i < r.cena.pecas.length; i++) if (!reg.pecas[r.cena.pecas[i]]) return null;
      d = distribuir(l, r.cena.pecas, comGente(opcoes));
      moveis = reg.cenario.concat(d.bancada.map(function (t) { return Object.freeze(t); }));
      if (moveis.length) gs.push(grupo('movel', ordem++, Object.freeze(moveis), 0, 0, 1));
      for (i = 0; i < d.colocadas.length; i++) {
        fixo = d.colocadas[i]; cod = fixo.codigo;
        gs.push(grupo('peca', ordem++, reg.pecas[cod], fixo.x, fixo.y, fixo.escala));
      }
      return Object.freeze({ viewBox: VIEWBOX, base: LUGAR_INFO[l].base, grupos: Object.freeze(gs) });
    } catch (x) { return null; }
  }

  return Object.freeze({
    GRADE: GRADE, BASE: BASE, PECAS_MAX: PECAS_MAX, RAMOS: RAMOS, LUGARES_NOVOS: LUGARES_NOVOS, LUGARES: LUGARES, PECAS: PECAS, TABELA: TABELA,
    LUGAR_INFO: LUGAR_INFO, PRIMITIVAS: PRIMITIVAS, BANCADA: BANCADA, validar: validar, pecasDoLugar: pecasDoLugar, registrar: registrar,
    desenho: desenho, cenario: cenario, compor: compor
  });
});
