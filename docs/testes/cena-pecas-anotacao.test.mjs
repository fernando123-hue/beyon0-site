/* Desenho sob medida, Fase 3 (a ligação com a reação): a mesma chamada `reagir` da anotação (js/orcamento-anotacao.js) leva o ramo (um código) quando o
   aparelho não soube escolher as peças (BZOrcCenaTela.pedirPecas) e entrega a resposta à tela (receberPecas), que confere de novo pelo catálogo.
   Sem a tela da cena, ou quando o aparelho já sabe, o pedido é o de hoje byte a byte. Nenhuma chamada nova, nenhum texto novo no corpo. A API da tela
   (js/orcamento-api.js) só põe `pecas: { ramo }` no corpo quando ele vem como texto. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { criarJanela } from './planta-dom-falso.mjs';

const require = createRequire(import.meta.url);
const Anotacao = require('../../js/orcamento-anotacao.js');
const lerFonte = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LIGADA = { reacao: true, planta_editavel: true, mensagens: [], conversa: { id: 'c1' } };
const TEXTO = 'Atendemos pets com muito carinho há dez anos, aqui em Niterói';

function ambiente({ cena } = {}) {
  const w = criarJanela({ largura: 390 });
  const doc = w.document, ids = {};
  const novo = (tag, id) => { const n = doc.createElement(tag); if (id) { n.id = id; ids[id] = n; } return n; };
  doc.getElementById = id => ids[id] || null;
  const coluna = novo('div');
  coluna.appendChild(novo('p', 'o-pensando'));
  const form = novo('form', 'o-form'); coluna.appendChild(form);
  const campo = novo('textarea', 'o-texto'); form.appendChild(campo);
  campo.value = '';
  const loja = {};
  w.localStorage = { getItem: k => (k in loja ? loja[k] : null), setItem: (k, v) => { loja[k] = String(v); }, removeItem: k => { delete loja[k]; } };
  w.console = { warn() {} };
  const chamadas = [];
  w.BZOrcamento = { temSessao: () => true, reagir: (texto, seq, mapa, pecas) => new Promise(resolver => { chamadas.push({ texto, seq, mapa, pecas, resolver }); }) };
  if (cena) w.BZOrcCenaTela = cena;
  const api = Anotacao.criar(w);
  const digitar = t => { campo.value = t; campo.disparar('input'); };
  const abrir = () => { api.atualizar(LIGADA); campo.disparar('focus'); };
  return { w, doc, campo, api, chamadas, digitar, abrir };
}
const esvaziar = () => new Promise(r => setImmediate(r));

test('o aparelho não soube: a chamada leva o ramo como 4º argumento e a resposta vai à tela, com o texto que o servidor viu', async () => {
  const recebidas = [];
  const cena = { pedirPecas: t => (t === TEXTO ? Object.freeze({ ramo: 'saude' }) : null), receberPecas: (r, pedido, texto) => { recebidas.push({ r, pedido, texto }); return true; } };
  const a = ambiente({ cena });
  a.abrir(); a.digitar(TEXTO); a.w.avancar(800);
  assert.equal(a.chamadas.length, 1, 'a MESMA chamada: nenhuma a mais');
  assert.equal(JSON.stringify(a.chamadas[0].pecas), '{"ramo":"saude"}');
  assert.equal(a.chamadas[0].texto, TEXTO);
  const reacao = { anotacao: 'Clínica de atendimento a bichos', pecas: ['gato', 'cachorro'], lugar_pecas: 'consultorio_vet' };
  a.chamadas[0].resolver({ reacao, seq: 1 });
  await esvaziar();
  assert.equal(recebidas.length, 1);
  assert.equal(recebidas[0].r, reacao);
  assert.equal(recebidas[0].pedido.ramo, 'saude');
  assert.equal(recebidas[0].texto, TEXTO, 'a frase que o servidor viu (os últimos 400 caracteres)');
});

test('só pecas (sem anotação) também chega à tela: a conferência da anotação não decide sobre as peças', async () => {
  const recebidas = [];
  const a = ambiente({ cena: { pedirPecas: () => ({ ramo: 'saude' }), receberPecas: (r) => { recebidas.push(r); return true; } } });
  a.abrir(); a.digitar(TEXTO); a.w.avancar(800);
  a.chamadas[0].resolver({ reacao: { pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, seq: 1, motivo: 'pecas' });
  await esvaziar();
  assert.equal(recebidas.length, 1);
});

test('o aparelho já sabe (pedirPecas devolve null), ou não há tela da cena: o pedido é o de hoje, sem o 4º argumento', async () => {
  for (const cena of [{ pedirPecas: () => null, receberPecas: () => assert.fail('nada foi pedido') }, undefined, {}, { pedirPecas: 'x' }, { pedirPecas: () => { throw new Error('boom'); } }]) {
    const a = ambiente({ cena });
    a.abrir(); a.digitar(TEXTO); a.w.avancar(800);
    assert.equal(a.chamadas.length, 1);
    assert.equal(a.chamadas[0].pecas, undefined);
    a.chamadas[0].resolver({ reacao: { anotacao: 'Clínica de atendimento a bichos', pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, seq: 1 });
    await esvaziar();
  }
});

test('reação que não vale (resposta velha, depois do envio, sem reação, desligada): a tela não recebe nada; erro da tela não derruba a anotação', async () => {
  const recebidas = [];
  const cena = { pedirPecas: () => ({ ramo: 'saude' }), receberPecas: r => { recebidas.push(r); throw new Error('erro da tela'); } };
  const a = ambiente({ cena });
  a.abrir(); a.digitar(TEXTO); a.w.avancar(800);
  a.chamadas[0].resolver({ reacao: null, seq: 1, motivo: 'vazio' });
  await esvaziar();
  assert.equal(recebidas.length, 1, 'sem reação: a tela é avisada com null (a reação velha sai)');
  assert.equal(recebidas[0], null);
  a.digitar(TEXTO + ' e também filhotes e gatinhos da vizinhança'); a.w.avancar(800);
  assert.equal(a.chamadas.length, 2, 'o erro da tela não derrubou a anotação');
  /* o envio no meio: a resposta não vale */
  (a.doc.ouvintes['bz:pensando'] || []).forEach(f => f({ type: 'bz:pensando', detail: { ativo: true } }));
  a.chamadas[1].resolver({ reacao: { pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, seq: 2 });
  await esvaziar();
  assert.equal(recebidas.length, 1, 'durante o envio nada chega à tela');
});

test('o texto que vai ao servidor continua sendo só o final de 400 caracteres, e o 4º argumento é só o ramo', async () => {
  const cena = { pedirPecas: () => ({ ramo: 'alimentacao' }), receberPecas: () => true };
  const a = ambiente({ cena });
  a.abrir();
  const longo = 'x'.repeat(300) + ' ' + TEXTO + ' ' + 'y'.repeat(300);
  a.digitar(longo); a.w.avancar(800);
  assert.equal(a.chamadas[0].texto.length, 400);
  assert.equal(JSON.stringify(Object.keys(a.chamadas[0].pecas)), '["ramo"]');
});

test('API da tela: reagir manda pecas: { ramo } só quando o ramo é texto; sem o 4º argumento o corpo é o de hoje', () => {
  const codigo = lerFonte('js/orcamento-api.js');
  const reagir = /reagir: function \(texto, seq, mapa, pecas\) \{[^\n]*\}/.exec(codigo);
  assert.ok(reagir, 'a API tem reagir com o 4º argumento');
  assert.doesNotMatch(reagir[0], /garantirSessao/);
  /* roda só a função de corpo: o resto (sessão, rede) é de outro teste */
  const alvo = /function corpoDaReacao\([^)]*\) \{[\s\S]*?\n  \}/.exec(codigo);
  assert.ok(alvo, 'o corpo da reação mora numa função própria, testável');
  const corpoDaReacao = vm.runInNewContext('(' + alvo[0].replace(/^function corpoDaReacao/, 'function') + ')');
  const ve = (...args) => JSON.stringify(corpoDaReacao(...args));
  assert.equal(ve('oi', 3), '{"texto":"oi","seq":3}');
  assert.equal(ve('oi', 3, true), '{"texto":"oi","seq":3,"mapa":true}');
  assert.equal(ve('oi', 3, 'sim'), '{"texto":"oi","seq":3}', 'mapa só como booleano verdadeiro');
  assert.equal(ve('oi', 3, false, { ramo: 'saude' }), '{"texto":"oi","seq":3,"pecas":{"ramo":"saude"}}');
  assert.equal(ve('oi', 3, true, { ramo: 'saude' }), '{"texto":"oi","seq":3,"mapa":true,"pecas":{"ramo":"saude"}}');
  for (const ruim of [null, undefined, 'saude', 7, [], {}, { ramo: 7 }, { ramo: null }, { lugar: 'x' }]) assert.equal(ve('oi', 3, false, ruim), '{"texto":"oi","seq":3}', JSON.stringify(ruim));
  assert.equal(ve('oi', 3, false, { ramo: 'saude', lugar: 'consultorio_vet', texto: 'segredo' }), '{"texto":"oi","seq":3,"pecas":{"ramo":"saude"}}', 'só o ramo viaja');
});

test('a fonte da anotação continua ES5 e a chamada de pecas fica dentro do try da própria anotação', () => {
  const js = lerFonte('js/orcamento-anotacao.js').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(js, /=>|\blet\b|\bconst\b|`|innerHTML/);
  assert.match(js, /pedirPecas/);
  assert.match(js, /receberPecas/);
});
