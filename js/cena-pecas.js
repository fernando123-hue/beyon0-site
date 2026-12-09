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

  /* ---------- onde a peça cabe na cena de 320 x 120 (o piso é y = 104): x e y levam o canto da grade; escala amplia a grade de 40 ---------- */
  /* apoiada: a base da peça (y = 38 da grade) pisa em "chao" */
  var apoiada = function (x, chao, escala) { return Object.freeze({ x: x, y: num(chao - BASE * escala), escala: escala }); };
  var pendurada = function (x, y, escala) { return Object.freeze({ x: x, y: y, escala: escala }); };
  var SAUDE_VET = ['saude', 'servicos', 'comercio', 'outro'];
  var DOCES = ['alimentacao', 'comercio', 'outro'];
  var BANCADA = 82;   /* o tampo da bancada da confeitaria (cenário em js/cena-pecas-confeitaria.js) */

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
    cachorro: peca('cachorro', 'bicho', SAUDE_VET, { consultorio_vet: apoiada(112, PISO_Y, 1.5) }, ['cachorr*', 'cao', 'caes', 'cadela*', 'canino*'], []),
    gato: peca('gato', 'bicho', SAUDE_VET, { consultorio_vet: apoiada(74, PISO_Y, 1.2) }, ['gato', 'gatos', 'gata', 'gatas', 'gatinh*', 'felino*'], []),
    mesa_exame: peca('mesa de exame', 'objeto', SAUDE_VET, { consultorio_vet: apoiada(206, PISO_Y, 2) }, [], ['mesa de exame', 'mesa de exames', 'mesa de consulta', 'maca']),
    estetoscopio: peca('estetoscópio', 'ferramenta', SAUDE_VET, { consultorio_vet: pendurada(164, 34, 1.2) }, [], ['estetoscopio*', 'ausculta*']),
    pata: peca('pata', 'objeto', SAUDE_VET, { consultorio_vet: pendurada(88, 36, 0.8) }, [], ['pata', 'patas', 'patinh*']),
    brownie: peca('brownie', 'produto', DOCES, { confeitaria: apoiada(120, BANCADA, 1.15) }, ['brownie*'], []),
    forma_brownie: peca('forma de brownie', 'ferramenta', DOCES, { confeitaria: apoiada(78.5, BANCADA, 1.15) }, [], ['forma de brownie', 'assadeira*'], ['forma', 'formas']),
    caixa_presente: peca('caixa de presente', 'produto', DOCES, { confeitaria: apoiada(162, BANCADA, 1.15) }, [],
      ['caixa de presente', 'caixas de presente', 'caixinha*', 'kit presente', 'embalagem*', 'presentear']),
    colher: peca('colher', 'ferramenta', DOCES, { confeitaria: apoiada(203, BANCADA, 1.15) }, [], ['colherzinha*'], ['colher', 'colheres']),
    forno: peca('forno', 'objeto', DOCES, { confeitaria: apoiada(250, PISO_Y, 1.4) }, [], ['forno', 'fornos', 'fornada*'])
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
    return Object.freeze({ papel: papel, ordem: ordem, x: x, y: y, escala: escala, tracos: tracos });
  }
  /* compor(lugar, codigos) -> { viewBox, base, grupos } congelado, ou null (lugar de hoje, cena inválida, arquivo do lugar ainda não baixado).
     grupos: o cenário do lugar (papel "movel", na grade da cena) e uma peça por código (papel "peca"), na ordem de entrada. "base" é o lugar de
     hoje cuja sala (piso, paredes, porta) fica por baixo; quem junta é a tela (js/cena-tracos.js sem o "movel"). */
  function compor(l, codigos) {
    try {
      var r = validar({ lugar: l, pecas: codigos }), reg, gs, ordem = 1, i, cod, spot;
      if (!r.ok || !naLista(LUGARES_NOVOS, l)) return null;
      reg = REGISTRO[l];
      if (!reg) return null;
      gs = [grupo('movel', 0, reg.cenario, 0, 0, 1)];
      for (i = 0; i < r.cena.pecas.length; i++) {
        cod = r.cena.pecas[i];
        if (!reg.pecas[cod]) continue;
        spot = TABELA[cod].lugares[l];
        gs.push(grupo('peca', ordem++, reg.pecas[cod], spot.x, spot.y, spot.escala));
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
