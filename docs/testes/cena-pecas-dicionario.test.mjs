/* Desenho sob medida, Fase 1 inicial: o dicionário de PALAVRAS das peças (js/cena-pecas-dicionario.js). Do ramo tocado e do que ela escreveu,
   no aparelho, sem rede: o lugar novo e as peças do catálogo (js/cena-pecas.js). O que se prova: os dois exemplos do dono casam ("clínica
   veterinária", "cães e gatos", "brownie", "doces por encomenda"); o que as palavras dizem vem na ORDEM do texto e o resto completa pelo padrão do
   lugar (3 a 5 peças); o que ela NEGA não aparece; peça de apoio (estetoscópio, mesa de exame, forno, colher...) só vale com o lugar já escolhido;
   ramo que não combina e falso amigo ("cachorro quente") não casam; sem relação nenhuma devolve null (a cena cai no lugar do ramo, como hoje);
   "reforma tributária" não vira obra; texto com < ou > é ignorado; acento e maiúscula não mudam nada; determinístico e congelado; nunca lança; o
   dicionário de hoje (js/cena-dicionario.js) continua IGUAL. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../../js/cena-pecas.js');
const DP = require('../../js/cena-pecas-dicionario.js');
const D = require('../../js/cena-dicionario.js');

const caso = (ramo, texto) => DP.pecasDoCaso({ ramo, texto });
const codigos = (ramo, texto) => { const r = caso(ramo, texto); return r && { lugar: r.lugar, pecas: [...r.pecas] }; };

test('os dois exemplos do dono casam: clínica veterinária (bicho e mesa de exame) e confeitaria de brownie (o brownie)', () => {
  assert.deepEqual(codigos('saude', 'Tenho uma clínica veterinária'), { lugar: 'consultorio_vet', pecas: ['cachorro', 'gato', 'mesa_exame'] });
  assert.deepEqual(codigos('saude', 'Atendemos cães e gatos'), { lugar: 'consultorio_vet', pecas: ['cachorro', 'gato', 'mesa_exame'] });
  assert.equal(codigos('saude', 'Sou veterinário').lugar, 'consultorio_vet');
  assert.equal(codigos('saude', 'Sou veterinária e atendo em domicílio').lugar, 'consultorio_vet');
  assert.deepEqual(codigos('alimentacao', 'Vendo brownie'), { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'caixa_presente'] });
  assert.deepEqual(codigos('alimentacao', 'Sou confeiteira'), { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'caixa_presente'] });
  assert.equal(codigos('alimentacao', 'Tenho uma confeitaria').lugar, 'confeitaria');
  assert.equal(codigos('alimentacao', 'Faço doces por encomenda').lugar, 'confeitaria');
  assert.equal(codigos('alimentacao', 'brigadeiros e doces caseiros').lugar, 'confeitaria');
  assert.equal(codigos('outro', 'brownies de pote').lugar, 'confeitaria', 'com "outro", a palavra decide');
});

test('o que ela diz vem primeiro, na ordem do texto; só se faltar (menos de 3) completa pelo padrão do lugar; nunca passa de 5', () => {
  assert.deepEqual(codigos('saude', 'Clínica veterinária: atendo gatos e cachorros'), { lugar: 'consultorio_vet', pecas: ['gato', 'cachorro', 'mesa_exame'] });
  assert.deepEqual(codigos('saude', 'Clínica veterinária com estetoscópio e patinha no logo, atendo cães e gatos'),
    { lugar: 'consultorio_vet', pecas: ['estetoscopio', 'pata', 'cachorro', 'gato'] });
  assert.deepEqual(codigos('alimentacao', 'Confeitaria: brownie na forma, caixa de presente, colher de pau e forno a lenha'),
    { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'caixa_presente', 'colher', 'forno'] });
  const longo = codigos('saude', 'clínica veterinária, cães, gatos, mesa de exame, estetoscópio, pata, patinhas, cachorro, gato');
  assert.equal(longo.pecas.length, 5);
  assert.equal(new Set(longo.pecas).size, 5, 'sem repetir');
  for (const t of ['clínica veterinária', 'brownie', 'confeitaria de doces por encomenda com forno e colher']) {
    const r = caso(t.includes('brownie') || t.includes('confeit') ? 'alimentacao' : 'saude', t);
    assert.ok(r.pecas.length >= 3 && r.pecas.length <= 5, t);
  }
});

test('toda saída passa pelo validador do catálogo (é a cena congelada), determinística; a mesma entrada, a mesma saída', () => {
  const r = caso('saude', 'Clínica veterinária, cães e gatos');
  assert.deepEqual(P.validar({ lugar: r.lugar, pecas: r.pecas }).cena, r);
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.pecas));
  assert.deepEqual(caso('saude', 'Clínica veterinária, cães e gatos'), r);
  for (const [ramo, t] of [['saude', 'clínica veterinária'], ['alimentacao', 'brownie'], ['comercio', 'brownie e doces por encomenda'], ['servicos', 'sou veterinário e cuido de cães e gatos']]) {
    const x = caso(ramo, t);
    assert.ok(x && P.validar({ lugar: x.lugar, pecas: x.pecas }).ok, t);
  }
});

test('o que ela nega não aparece, nem como peça nem como lugar', () => {
  assert.deepEqual(codigos('saude', 'Clínica veterinária, não atendemos gatos'), { lugar: 'consultorio_vet', pecas: ['cachorro', 'mesa_exame', 'estetoscopio'] });
  assert.deepEqual(codigos('saude', 'Sou veterinária e só atendo gatos'), { lugar: 'consultorio_vet', pecas: ['gato', 'mesa_exame', 'estetoscopio'] }, 'o bicho que ela disse basta: sem cachorro de enfeite');
  assert.equal(caso('alimentacao', 'Não vendo brownie'), null);
  assert.equal(caso('saude', 'Nunca atendi cães e gatos'), null);
  assert.equal(caso('alimentacao', 'Não sou confeitaria'), null);
  assert.ok(!caso('saude', 'Clínica veterinária sem cachorros').pecas.includes('cachorro'));
  assert.ok(caso('saude', 'Clínica veterinária sem cachorros').pecas.includes('gato'));
});

test('peça de apoio só vale com o lugar já escolhido por outra palavra (estetoscópio e mesa de exame também são de clínica de gente)', () => {
  for (const [ramo, t] of [['saude', 'estetoscópio'], ['saude', 'mesa de exame'], ['saude', 'tenho uma maca'], ['saude', 'pata'], ['alimentacao', 'forno'], ['alimentacao', 'colher'],
    ['alimentacao', 'forma'], ['alimentacao', 'caixa de presente'], ['comercio', 'presente para clientes'], ['saude', 'clínica médica com estetoscópio e mesa de exame']]) {
    assert.equal(caso(ramo, t), null, ramo + ' / ' + t);
  }
  assert.ok(caso('saude', 'clínica veterinária com maca').pecas.includes('mesa_exame'));
  assert.ok(caso('alimentacao', 'brownie assado no forno').pecas.includes('forno'));
});

test('ramo que não combina e falso amigo não casam', () => {
  assert.equal(caso('alimentacao', 'Vendo cachorro quente'), null);
  assert.equal(caso('comercio', 'carrinho de cachorro-quente'), null);
  assert.equal(caso('comercio', 'Vendemos cachorros quentes e gatos por lebre'), null);
  assert.equal(caso('educacao', 'Escola de brownie'), null, 'educação não é confeitaria');
  assert.equal(caso('saude', 'Nutricionista: receita de brownie fit'), null, 'saúde não é confeitaria');
  assert.equal(caso('beleza', 'Salão com cães e gatos na recepção'), null, 'beleza não é veterinária');
  assert.equal(caso('associacao', 'Protetores de cães e gatos'), null);
});

test('palavra de bicho sozinha NÃO escolhe o lugar fora do ramo saúde (nome de empresa, adestrador, pet shop): só junto de palavra de clínica', () => {
  for (const [ramo, t] of [['servicos', 'Gato Preto Consultoria'], ['servicos', 'Sou o Gato, consultor de TI'], ['comercio', 'Loja de roupas, Gatinha Moda'],
    ['servicos', 'Sou adestrador de cães'], ['servicos', 'Passeador de cachorros'], ['servicos', 'cuido de cães e gatos'],
    ['comercio', 'Pet shop e banho e tosa, vendemos ração para gatos'], ['outro', 'Cachorro feliz, gato contente'], ['saude', 'Treino cão guia'], ['saude', 'Formamos cães-guia e cachorro guia']]) {
    assert.equal(caso(ramo, t), null, ramo + ' / ' + t);
  }
  /* com palavra de clínica no texto, o bicho entra em qualquer ramo que combina */
  assert.deepEqual(codigos('servicos', 'Sou veterinário e atendo gatos'), { lugar: 'consultorio_vet', pecas: ['gato', 'mesa_exame', 'estetoscopio'] });
  assert.equal(codigos('comercio', 'Loja de ração e clínica veterinária, cães e gatos').lugar, 'consultorio_vet');
  assert.equal(codigos('outro', 'Clínica veterinária de animais de estimação').lugar, 'consultorio_vet');
  /* no ramo saúde, o bicho dito já basta (o exemplo do dono) */
  assert.deepEqual(codigos('saude', 'Atendemos cães e gatos'), { lugar: 'consultorio_vet', pecas: ['cachorro', 'gato', 'mesa_exame'] });
  assert.equal(codigos('saude', 'Atendo gatos').lugar, 'consultorio_vet');
  /* o brownie é específico: continua chamando a confeitaria em todo ramo que combina */
  assert.equal(codigos('comercio', 'Vendo brownies').lugar, 'confeitaria');
});

test('"forma" e "colher" soltas só valem com contexto de doce no texto; "forma de pagamento" e "colher dados" nunca chamam peça', () => {
  assert.equal(caso('alimentacao', 'forma e colher'), null, 'sem lugar, nada');
  assert.deepEqual(codigos('alimentacao', 'Confeitaria: brownie na forma e colher de pau'), { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'colher'] });
  for (const t of ['Doces por encomenda, forma de pagamento: pix', 'Vendo brownie e preciso colher dados dos clientes', 'Brownie, formas de contato e colher feedback']) {
    const p = caso('alimentacao', t).pecas;
    assert.ok(!p.includes('colher'), t + ' -> ' + p);
  }
  assert.deepEqual(codigos('alimentacao', 'Vendo brownie, forma de pagamento: pix'), { lugar: 'confeitaria', pecas: ['brownie', 'forma_brownie', 'caixa_presente'] }, 'só o padrão completa, não a palavra');
  assert.ok(!codigos('alimentacao', 'Vendo brownie e colher dados dos clientes').pecas.includes('colher'));
  assert.ok(!codigos('alimentacao', 'Faço doces por encomenda e colher dados').pecas.includes('colher'));
  /* a forma e a colher ditas com o contexto entram na ordem do texto */
  assert.deepEqual(codigos('alimentacao', 'Doces por encomenda: colheres e formas'), { lugar: 'confeitaria', pecas: ['colher', 'forma_brownie', 'brownie'] });
});

test('sem relação nenhuma, null (a cena fica no lugar do ramo, como hoje); "reforma tributária" não vira obra; entradas ruins não lançam', () => {
  for (const [ramo, t] of [['servicos', 'Escritório de contabilidade'], ['servicos', 'Consultoria em reforma tributária'], ['servicos', 'Faço reformas de casas'],
    ['saude', 'Clínica odontológica, somos 3 dentistas'], ['alimentacao', 'Padaria e marmitas'], ['comercio', 'Loja de roupas'], ['saude', ''], ['saude', '   ']]) {
    assert.equal(caso(ramo, t), null, ramo + ' / ' + t);
  }
  assert.equal(D.lugarDoCaso('servicos', 'Consultoria em reforma tributária'), 'escritorio', 'o dicionário de hoje segue sem transformar em obra');
  for (const ruim of [null, undefined, 7, 'texto', [], () => 1, {}, { ramo: 'saude' }, { texto: 'brownie' }, { ramo: 'banco', texto: 'brownie' }, { ramo: '__proto__', texto: 'brownie' },
    { ramo: 'saude', texto: 42 }, { ramo: 'saude', texto: { toString() { throw new Error('x'); } } }, { ramo: 'alimentacao', texto: ['brownie'] }]) {
    assert.equal(DP.pecasDoCaso(ruim), null, String(ruim && JSON.stringify(ruim)));
  }
  const bomba = {}; Object.defineProperty(bomba, 'texto', { enumerable: true, get() { throw new Error('boom'); } });
  assert.equal(DP.pecasDoCaso(bomba), null);
});

test('texto com < ou > é ignorado por inteiro: nada do que vem em marcação vira peça', () => {
  for (const t of ['<b>brownie</b>', 'brownie <script>', 'clínica veterinária > cães', '<img src=x onerror=alert(1)> confeitaria', 'brownie<']) {
    assert.equal(caso('alimentacao', t), null, t);
    assert.equal(caso('saude', t), null, t);
  }
});

test('acento, maiúscula e espaço sobrando não mudam nada; texto enorme termina rápido', () => {
  const a = codigos('saude', 'CLÍNICA VETERINÁRIA, CÃES E GATOS');
  assert.deepEqual(a, codigos('saude', 'clinica veterinaria, caes e gatos'));
  assert.deepEqual(a, codigos('saude', '  Clínica   veterinária ,  cães e gatos '.replace(/ {2,}/g, ' ')));
  const t0 = Date.now();
  assert.equal(caso('saude', 'a '.repeat(500) + 'clínica veterinária').lugar, 'consultorio_vet');
  assert.equal(caso('alimentacao', 'brownie '.repeat(5000)).lugar, 'confeitaria');
  assert.equal(caso('alimentacao', 'x'.repeat(100000)), null);
  assert.ok(Date.now() - t0 < 1500, 'sem explosão de regex');
});

test('as palavras do catálogo: sem acento, minúsculas, só letras e espaço (e * no fim); nenhuma palavra é só uma letra ou duas', () => {
  for (const c of P.PECAS) for (const w of [...P.TABELA[c].palavras, ...P.TABELA[c].apoio]) assert.ok(w.replace('*', '').length >= 3, c + ': ' + w);
  for (const l of P.LUGARES_NOVOS) for (const w of P.LUGAR_INFO[l].palavras) assert.match(w, /^[a-z0-9]+(?: [a-z0-9]+)*\*?$/, l + ': ' + w);
  assert.ok(Object.isFrozen(DP));
});

test('o dicionário de hoje continua IGUAL: "clínica veterinária" cai em consultório e "brownie" em cozinha; nada do que já havia mudou', () => {
  assert.equal(D.lugarDoCaso('saude', 'Tenho uma clínica veterinária'), 'consultorio');
  assert.equal(D.lugarDoCaso('alimentacao', 'Vendo brownie'), 'cozinha');
  assert.equal(D.lugarDoCaso('outro', 'uma confeitaria'), 'cozinha');
  const base = D.cenaDoCaso({ ramo: 'saude', texto: 'Clínica veterinária, somos 3', canais: ['instagram'], objetivos: [], regulado: true });
  assert.equal(base.lugar, 'consultorio');
  assert.equal(base.gente, 3);
  assert.equal(Object.keys(base).sort().join(), 'canais,destaque,gente,lugar,oferta', 'a cena de hoje não ganhou campo nenhum');
});

test('a fonte é ES5, sem DOM', () => {
  const src = fs.readFileSync(new URL('../../js/cena-pecas-dicionario.js', import.meta.url), 'utf8');
  assert.ok(!/\blet\b|\bconst\b|=>|`|document\.|innerHTML/.test(src));
});
