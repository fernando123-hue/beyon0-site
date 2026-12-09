/* Desenho sob medida, Fase 3: a DISTRIBUIÇÃO das peças pela quantidade (js/cena-pecas.js, compor). Peça sozinha: maior e centrada na zona livre;
   de 2 a 5: distribuídas sem cortar nada e sem se cruzar, em qualquer combinação dos dois lugares, com ou sem gente na sala (a gente fica à
   esquerda do móvel: x até 189; com gente, as peças só ocupam da direita de 194). Puro, sem DOM. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { caixa } from './_caixa-caminho.mjs';
const require = createRequire(import.meta.url);
const P = require('../../js/cena-pecas.js');
require('../../js/cena-pecas-consultorio-vet.js');
require('../../js/cena-pecas-confeitaria.js');

const VET = ['cachorro', 'gato', 'mesa_exame', 'estetoscopio', 'pata'];
const CONFEITARIA = ['brownie', 'forma_brownie', 'caixa_presente', 'colher', 'forno'];
const LIMITE_GENTE = 194;   /* a pessoa mais à direita ocupa até x 189 (js/cena-tracos.js, PESSOA_X) */
const SALA = { x0: 66, x1: 302, y0: 28, y1: 105 };
/* a regra da sala (js/cena-tracos.js): nenhuma linha a menos de 8 da parede direita (x 304) nem do teto (y 28): linha dupla empilhada é proibida */
const FOLGA_SALA = 8, MARGEM_X = 304 - FOLGA_SALA + 0.3, MARGEM_Y = 28 + FOLGA_SALA - 0.3;   /* (0,3: o arredondamento da escala a 2 casas) */

const subconjuntos = lista => { const r = []; for (let m = 1; m < 1 << lista.length; m++) r.push(lista.filter((_, i) => m & (1 << i))); return r; };
/* a caixa de um grupo na cena (cada traço, depois a escala e a posição do grupo) */
function caixaDoGrupo(g) {
  let x0 = 999, x1 = -999, y0 = 999, y1 = -999;
  for (const t of g.tracos) { const b = caixa(t.d); x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
  return { x0: g.x + x0 * g.escala, x1: g.x + x1 * g.escala, y0: g.y + y0 * g.escala, y1: g.y + y1 * g.escala };
}
const pecasDe = d => d.grupos.filter(g => g.papel === 'peca');
const cruza = (a, b) => !(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0);

test('layout: peça sozinha fica maior que em qualquer grupo e centrada na zona livre (sem gente e com gente)', () => {
  for (const [lugar, lista] of [['consultorio_vet', VET], ['confeitaria', CONFEITARIA]]) {
    for (const gente of [0, 3]) {
      const zona = gente ? [LIMITE_GENTE, 300] : [158, 300], meio = (zona[0] + zona[1]) / 2;
      for (const c of lista) {
        const d = P.compor(lugar, [c], { gente });
        const [g] = pecasDe(d), b = caixaDoGrupo(g);
        assert.equal(pecasDe(d).length, 1, c);
        assert.ok(Math.abs((b.x0 + b.x1) / 2 - meio) <= 3, `${lugar}/${c}/gente ${gente}: centrada (centro ${(b.x0 + b.x1) / 2}, zona ${meio})`);
        const junto = pecasDe(P.compor(lugar, lista, { gente }));
        assert.ok(g.escala > Math.max(...junto.map(x => x.escala)), `${lugar}/${c}: sozinha (${g.escala}) é maior que no grupo de 5 (${junto.map(x => x.escala)})`);
        assert.ok(b.x1 - b.x0 >= 28, `${lugar}/${c}: tem corpo (${(b.x1 - b.x0).toFixed(1)} de largura)`);
      }
    }
  }
});

test('layout: de 1 a 5 peças, em qualquer combinação, tudo dentro da sala e da zona, sem cruzar, com ou sem gente', () => {
  let casos = 0;
  for (const [lugar, lista] of [['consultorio_vet', VET], ['confeitaria', CONFEITARIA]]) {
    for (const gente of [0, 1, 3, 6]) {
      const x0Zona = gente ? LIMITE_GENTE : 156;
      for (const sub of subconjuntos(lista)) {
        const d = P.compor(lugar, sub, { gente });
        const caixas = pecasDe(d).map(caixaDoGrupo);
        assert.equal(caixas.length, sub.length);
        const rotulo = `${lugar} gente ${gente} [${sub}]`;
        for (const b of caixas) {
          assert.ok(b.x0 >= x0Zona - 0.5 && b.x1 <= MARGEM_X && b.y0 >= MARGEM_Y && b.y1 <= SALA.y1, `${rotulo}: dentro da zona e a 8 da parede e do teto ${JSON.stringify(b)}`);
        }
        for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) assert.ok(!cruza(caixas[i], caixas[j]), `${rotulo}: ${i} e ${j} se cruzam`);
        /* o cenário (a bancada) também fica na zona e não corta nenhuma peça que não esteja pousada nela */
        for (const g of d.grupos.filter(x => x.papel === 'movel')) for (const t of g.tracos) { const b = caixa(t.d); assert.ok(b.x0 >= x0Zona - 6 && b.x1 <= 304 && b.y1 <= 105, `${rotulo}: cenário na zona`); }
        casos++;
      }
    }
  }
  assert.equal(casos, 2 * 4 * 31);
});

test('layout: quanto menos peças, maior cada uma (a escala das peças de chão e de bancada nunca cresce quando entra mais uma; a da parede pode ser outra)', () => {
  const apoio = (lugar, g) => P.TABELA[P.PECAS.find(c => P.desenho(c) === g.tracos)].lugares[lugar].apoio;
  for (const [lugar, lista] of [['consultorio_vet', VET], ['confeitaria', CONFEITARIA]]) {
    for (const gente of [0, 3]) {
      let anterior = Infinity;
      for (let n = 1; n <= 5; n++) {
        const baixas = pecasDe(P.compor(lugar, lista.slice(0, n), { gente })).filter(g => apoio(lugar, g) !== 'parede').map(g => g.escala);
        if (!baixas.length) continue;
        const maior = Math.max(...baixas);
        assert.ok(maior <= anterior + 1e-9, lugar + ' gente ' + gente + ': com ' + n + ' peças a maior escala de baixo é ' + maior + ', com menos era ' + anterior);
        anterior = maior;
      }
    }
  }
});

test('layout: o que é da parede fica no alto, o que é de chão pisa o piso (y 104) e o que é de bancada pousa nela (y 82) com a bancada desenhada', () => {
  const vet = P.compor('consultorio_vet', VET, { gente: 0 });
  const por = c => vet.grupos.find(g => g.tracos === P.desenho(c));
  for (const c of ['cachorro', 'gato', 'mesa_exame']) assert.ok(Math.abs(por(c).y + 38 * por(c).escala - 104) < 0.6, c + ' pisa o piso');
  for (const c of ['estetoscopio', 'pata']) assert.ok(caixaDoGrupo(por(c)).y1 < 66, c + ' pendurada acima das peças de chão');
  const conf = P.compor('confeitaria', CONFEITARIA, { gente: 0 });
  const doc = c => conf.grupos.find(g => g.tracos === P.desenho(c));
  for (const c of ['brownie', 'forma_brownie', 'caixa_presente', 'colher']) assert.ok(Math.abs(doc(c).y + 38 * doc(c).escala - P.BANCADA) < 0.6, c + ' pousa na bancada');
  assert.ok(Math.abs(doc('forno').y + 38 * doc('forno').escala - 104) < 0.6, 'o forno pisa o piso');
  const bancada = conf.grupos.find(g => g.papel === 'movel');
  assert.ok(bancada && bancada.tracos.length >= 2, 'a bancada vem do código, de ponta a ponta das peças que pousam nela');
  const tampo = caixa(bancada.tracos[0].d);
  for (const c of ['brownie', 'colher']) { const b = caixaDoGrupo(doc(c)); assert.ok(b.x0 >= tampo.x0 && b.x1 <= tampo.x1, c + ' dentro do tampo'); }
  /* sem peça de bancada, nada de bancada */
  assert.equal(P.compor('confeitaria', ['forno'], { gente: 0 }).grupos.filter(g => g.papel === 'movel').length, 0);
});

test('layout: determinístico, congelado, e a mesma chamada sem opções vale como "sem gente"', () => {
  const a = P.compor('confeitaria', CONFEITARIA, { gente: 2 }), b = P.compor('confeitaria', CONFEITARIA, { gente: 2 });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.grupos) && a.grupos.every(g => Object.isFrozen(g)));
  assert.equal(JSON.stringify(P.compor('confeitaria', CONFEITARIA)), JSON.stringify(P.compor('confeitaria', CONFEITARIA, { gente: 0 })));
  /* gente fora do que existe (negativo, texto, NaN) não quebra nem estreita a zona */
  for (const lixo of [-1, '3', NaN, null, {}, [], 99]) assert.ok(P.compor('confeitaria', ['brownie', 'colher'], { gente: lixo }), String(lixo));
  assert.ok(P.compor('confeitaria', ['brownie'], 5) && P.compor('confeitaria', ['brownie'], null));
});
