/* Desenho sob medida, Fase 3: o "Zero trabalhando" (js/mini-cenas-zero.js) deixa de ser a padaria fixa. Recebe o lugar e as peças do caso (controle.cena
   ou a opção `cena` ao montar; as peças vêm do catálogo js/cena-pecas.js, que a PÁGINA baixa com o arquivo do lugar); antes de haver um caso, desenha
   o conjunto NEUTRO (sem croissant, toldo ou forno). Peça do catálogo é desenhada por Path2D, em tinta, sem ouro, sem desfoque. Também aqui, os achados
   MÉDIOS da revisão do PR 405 que cabem a este PR: opções passadas depois da montagem valem, `aoPronto` sai com menos movimento, `balao()` redesenha com
   menos movimento, e o palco avisa quando recebe mais de dois cartões. Os tempos aprovados não mudam (mini-cenas.test.mjs). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { carregado, no, cartao, palcoDeMentira } from './mini-cenas-pagina.mjs';

const ler = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

/* o catálogo REAL, com o arquivo do lugar, rodando no mesmo contexto da página de mentira; Path2D de mentira que anota o desenho recebido */
function pagina({ reduzido = false, catalogo = true, comPath2D = true, lugares = ['js/cena-pecas-consultorio-vet.js', 'js/cena-pecas-confeitaria.js'] } = {}) {
  const m = carregado('zero', { reduzido });
  m.desenhados = [];
  if (comPath2D) m.w.Path2D = function (d) { this.d = d; m.desenhados.push(d); };
  if (catalogo) { m.rodar('js/orcamento-cena-forma.js'); m.rodar('js/cena-pecas.js'); for (const l of lugares) m.rodar(l); }
  return m;
}
function zero(m, op) {
  const canvas = no('canvas', '', [0, 0, 340, 315]);
  const el = no('div', '', [0, 0, 340, 211], [canvas]);
  const z = m.w.BZMiniCenas.zero(el, op);
  return { z, canvas, el };
}
const tocarTudo = (m, z) => { m.verTudo(); for (const nome of ['pensando', 'montando', 'pronto']) { z.estado(nome); m.quadros(4); } };
const VET = { lugar: 'consultorio_vet', pecas: ['gato', 'pata', 'estetoscopio'] };

test('sem caso: o conjunto é o neutro (nada do catálogo, nada de padaria), e todos os estados tocam sem aviso', () => {
  const m = pagina();
  const { z, canvas } = zero(m);
  assert.equal(JSON.stringify(z.caso()), '{"neutro":true,"lugar":null,"pecas":[]}');
  tocarTudo(m, z);
  assert.equal(m.desenhados.length, 0, 'sem caso nenhuma peça do catálogo é desenhada');
  assert.ok((canvas.registro.stroke || 0) > 100);
  assert.deepEqual(m.avisos, []);
  const fonte = ler('js/mini-cenas-zero.js');
  assert.ok(!/NEG\[0\]/.test(fonte), 'a padaria deixou de ser a prévia fixa');
});

test('com caso: o lugar e as peças viram o que sai do núcleo e o que aparece no site; só código do lugar vale', () => {
  const m = pagina();
  const { z } = zero(m, { cena: VET });
  assert.equal(JSON.stringify(z.caso()), '{"neutro":false,"lugar":"consultorio_vet","pecas":["gato","pata","estetoscopio"]}');
  tocarTudo(m, z);
  const P = m.w.BZCenaPecas;
  for (const c of VET.pecas) for (const t of P.desenho(c)) assert.ok(m.desenhados.includes(t.d), 'peça ' + c + ' desenhada');
  assert.deepEqual(m.avisos, []);
});

test('controle.cena troca o caso depois da montagem; caso ruim ou sem catálogo cai no neutro, nunca lança', () => {
  const m = pagina();
  const { z } = zero(m);
  z.cena(VET);
  assert.equal(z.caso().neutro, false);
  z.cena({ lugar: 'consultorio_vet', pecas: ['gato', 'brownie', 'dragao', 7, null] });
  assert.equal(JSON.stringify(z.caso().pecas), '["gato"]', 'só as que o catálogo confere para o lugar');
  for (const ruim of [null, undefined, 'x', 7, [], {}, { lugar: 'padaria', pecas: ['gato'] }, { lugar: 'consultorio_vet', pecas: [] }, { lugar: 'consultorio_vet', pecas: 'gato' }, { lugar: 'consultorio_vet', pecas: ['brownie'] }, { lugar: ['consultorio_vet'], pecas: ['gato'] }]) {
    z.cena(VET);
    assert.doesNotThrow(() => z.cena(ruim));
    assert.equal(z.caso().neutro, true, JSON.stringify(ruim));
  }
  const semCatalogo = pagina({ catalogo: false }), a = zero(semCatalogo, { cena: VET });
  assert.equal(a.z.caso().neutro, true, 'sem o catálogo na página');
  const semPath = pagina({ comPath2D: false }), b = zero(semPath, { cena: VET });
  assert.equal(b.z.caso().neutro, true, 'sem Path2D no navegador');
  const semArquivo = pagina({ lugares: [] }), c = zero(semArquivo, { cena: VET });
  assert.equal(c.z.caso().neutro, true, 'o arquivo do lugar ainda não chegou: neutro até chegar');
  semArquivo.rodar('js/cena-pecas-consultorio-vet.js');
  c.z.cena(VET);
  assert.equal(c.z.caso().neutro, false, 'chegou: a página repete controle.cena e vale');
});

test('com mais de 5 peças só as 5 primeiras entram; repetidas contam uma vez', () => {
  const m = pagina();
  const { z } = zero(m);
  z.cena({ lugar: 'consultorio_vet', pecas: ['gato', 'gato', 'pata', 'cachorro', 'estetoscopio', 'gato', 'pata'] });
  assert.ok(z.caso().pecas.length <= 5);
  assert.equal(new Set(z.caso().pecas).size, z.caso().pecas.length);
});

test('montar de novo a mesma seção aplica as opções novas (achado do PR 405)', () => {
  const m = pagina();
  const { z, el } = zero(m);
  const de = m.w.BZMiniCenas.montar(el, { cena: VET, aoMudar: () => {} });
  assert.equal(de, z, 'o mesmo controle');
  assert.equal(z.caso().neutro, false);
  let prontos = 0;
  m.w.BZMiniCenas.montar(el, { aoPronto: () => prontos++ });
  m.verTudo(); z.estado('pronto'); m.quadros(2);
  assert.equal(prontos, 1, 'o aoPronto passado depois vale');
});

test('com menos movimento: aoPronto sai, uma vez, e balao() redesenha o quadro (achado do PR 405)', () => {
  const m = pagina({ reduzido: true });
  let prontos = 0;
  const { z, canvas } = zero(m, { aoPronto: () => prontos++ });
  z.estado('pronto');
  assert.equal(prontos, 1);
  z.estado('pronto');
  assert.equal(prontos, 1, 'uma vez só');
  const antes = canvas.registro.clearRect || 0;
  z.balao(no('p', '', [10, 10, 200, 40]));
  assert.ok((canvas.registro.clearRect || 0) > antes, 'o desenho não fica apagado depois de medir');
  assert.ok((canvas.registro.stroke || 0) > 20);
});

test('o palco avisa quando recebe mais de dois cartões (o terceiro não participa do caminho); com dois, nenhum aviso', () => {
  const m = carregado('palco');
  const { el } = palcoDeMentira();
  m.w.BZMiniCenas.montar(el);
  assert.deepEqual(m.avisos, [], 'dois cartões: sem aviso');
  const m2 = carregado('palco');
  const p2 = palcoDeMentira().el;
  p2.appendChild(cartao('medida', 880, false));
  m2.w.BZMiniCenas.montar(p2);
  assert.equal(m2.avisos.length, 1);
  assert.match(m2.avisos[0], /dois cart/);
});

test('um Zero por página: o segundo, em outra seção, é recusado e o primeiro segue inteiro (achado do PR 405)', () => {
  const m = pagina();
  const a = zero(m, { cena: VET });
  assert.throws(() => zero(m), /um Zero por p/);
  assert.equal(a.z.caso().neutro, false);
  m.verTudo(); a.z.estado('pronto'); m.quadros(2);
  assert.deepEqual(m.avisos, []);
});

test('depois de desmontar (o laço se desligou) o controle não lança, e caso() devolve o neutro', () => {
  const m = pagina();
  const canvas = no('canvas', '', [0, 0, 340, 315]), el = no('div', '', [0, 0, 340, 211], [canvas]);
  const original = canvas.getContext.bind(canvas);
  let armado = false;
  canvas.getContext = () => new Proxy(original(), { get: (t, k) => (k === 'clearRect' && armado ? () => { throw new Error('quebrou'); } : t[k]), set: (t, k, v) => { t[k] = v; return true; } });
  const z = m.w.BZMiniCenas.zero(el, { cena: VET });
  m.verTudo();
  armado = true;
  m.quadros(1);
  assert.ok(m.avisos.some(a => /desligadas/.test(a)), 'o laço se desligou: ' + m.avisos.join('|'));
  for (const f of [() => z.estado('pronto'), () => z.roteiro(), () => z.balao(null), () => z.cena(VET), () => z.opcoes({ cena: VET }), () => z.caso()]) assert.doesNotThrow(f);
});

test('regras do site na parte nova: sem desfoque, sem sombra, sem ouro de peça, sem texto no canvas', () => {
  const js = ler('js/mini-cenas-zero.js').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(js, /shadowBlur|shadowColor|filter|fillText|innerHTML/);
  assert.match(js, /Path2D/);
  assert.doesNotMatch(js, /=>|\blet\b|\bconst\b|`/);
});
