/* Desenho sob medida, Fase 3 (a geometria): js/cena-tracos.js aceita, como 2º argumento, a composição de peças de js/cena-pecas.js (compor). A sala
   do lugar de hoje (piso, paredes, porta) fica; o MÓVEL de hoje sai e o cenário/as peças entram no lugar dele, na mesma sequência de entrada
   (sala, peças, pessoas uma a uma, canais, oferta, destaque). Sem composição, ou com uma inválida, a cena é a de hoje, byte a byte. Só a oferta
   leva ouro; nenhuma peça leva. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../../js/cena-tracos.js');
const P = require('../../js/cena-pecas.js');
require('../../js/cena-pecas-consultorio-vet.js');
require('../../js/cena-pecas-confeitaria.js');

const cena = (extra = {}) => ({ lugar: 'consultorio', gente: 2, canais: ['instagram', 'whatsapp'], oferta: 'agenda', destaque: 'fotos', ...extra });
const papeis = d => d.grupos.map(g => g.papel);

test('sem composição, a cena é a de hoje, byte a byte; composição inválida também', () => {
  const hoje = JSON.stringify(T.tracosDaCena(cena()));
  assert.equal(JSON.stringify(T.tracosDaCena(cena(), undefined)), hoje);
  assert.equal(JSON.stringify(T.tracosDaCena(cena(), null)), hoje);
  for (const ruim of [{}, { grupos: 'x' }, { grupos: [] }, [], 'x', 7, { grupos: [{ papel: 'gente', ordem: 0, x: 0, y: 0, escala: 1, tracos: [{ d: 'M0 0L9 9', ac: false }] }] },
    { grupos: [{ papel: 'peca', ordem: 0, x: NaN, y: 0, escala: 1, tracos: [{ d: 'M0 0L9 9', ac: false }] }] },
    { grupos: [{ papel: 'peca', ordem: 0, x: 0, y: 0, escala: 0, tracos: [{ d: 'M0 0L9 9', ac: false }] }] },
    { grupos: [{ papel: 'peca', ordem: 0, x: 0, y: 0, escala: 1, tracos: [{ d: '<script>', ac: false }] }] },
    { grupos: [{ papel: 'peca', ordem: 0, x: 0, y: 0, escala: 1, tracos: [{ d: 'M0 0L9 9', ac: true }] }] }])
    assert.equal(JSON.stringify(T.tracosDaCena(cena(), ruim)), hoje, JSON.stringify(ruim).slice(0, 60));
});

test('com a composição: o móvel de hoje sai, a sala fica, as peças entram no lugar dele e tudo o mais segue (gente, canais, oferta, destaque)', () => {
  const comp = P.compor('consultorio_vet', ['cachorro', 'gato', 'mesa_exame'], { gente: 2 });
  const d = T.tracosDaCena(cena(), comp);
  assert.deepEqual(papeis(d), ['piso', 'sala', 'peca', 'peca', 'peca', 'gente', 'gente', 'canal', 'canal', 'oferta', 'oferta', 'destaque']);
  assert.ok(!papeis(d).includes('movel'), 'o móvel de hoje (a cadeira) não aparece');
  const ordens = d.grupos.map(g => g.ordem);
  for (let i = 1; i < ordens.length; i++) assert.ok(ordens[i] >= ordens[i - 1], 'a ordem de entrada nunca volta: ' + ordens);
  assert.deepEqual(ordens.slice(0, 5), [0, 1, 2, 3, 4], 'piso, sala e as peças, uma a uma');
  assert.deepEqual(d.grupos.filter(g => g.papel === 'gente').map(g => g.ordem), [5, 6]);
  assert.equal(d.grupos.filter(g => g.papel === 'oferta').every(g => g.tracos.every(t => t.ac === true)), true, 'o ouro é da oferta');
  assert.equal(d.grupos.filter(g => g.papel !== 'oferta').some(g => g.tracos.some(t => t.ac)), false, 'nenhuma outra peça leva ouro');
  assert.ok(Object.isFrozen(d) && d.grupos.every(g => Object.isFrozen(g) && Object.isFrozen(g.tracos)));
  /* as peças chegam com a posição e a escala que a distribuição calculou */
  const pecas = d.grupos.filter(g => g.papel === 'peca');
  comp.grupos.forEach((g, i) => { assert.equal(pecas[i].x, g.x); assert.equal(pecas[i].y, g.y); assert.equal(pecas[i].escala, g.escala); });
});

test('com a bancada da confeitaria: o grupo "movel" da composição também entra no lugar do móvel de hoje', () => {
  const comp = P.compor('confeitaria', ['brownie', 'colher', 'forno'], { gente: 0 });
  const d = T.tracosDaCena(cena({ lugar: 'cozinha', gente: 0, canais: [], oferta: null, destaque: null }), comp);
  assert.deepEqual(papeis(d), ['piso', 'sala', 'movel', 'peca', 'peca', 'peca']);
  assert.equal(d.grupos.filter(g => g.papel === 'movel').length, 1);
  assert.notEqual(JSON.stringify(d.grupos[2].tracos), JSON.stringify(T.tracosDaCena(cena({ lugar: 'cozinha' })).grupos[2].tracos), 'não é a bancada da cozinha de hoje');
});

test('o móvel de hoje só sai quando a composição é boa; a cena inválida continua nula', () => {
  assert.equal(T.tracosDaCena({ lugar: 'castelo' }, P.compor('confeitaria', ['brownie'])), null);
  assert.equal(T.tracosDaCena(null, P.compor('confeitaria', ['brownie'])), null);
  const d = T.tracosDaCena(cena(), { grupos: [{ papel: 'peca', ordem: 0, x: 0, y: 0, escala: 1, tracos: [{ d: 'M0 0L9 9', ac: false }] }] });
  assert.ok(!papeis(d).includes('movel') && papeis(d).includes('peca'), 'composição à mão, mas válida, também vale');
});
