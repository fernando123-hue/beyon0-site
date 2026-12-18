/* O motor do Jev original (api/_classificador/jev.mjs): a tradução para o fio, a leitura da resposta, o cliente (prazo,
   nova tentativa, erros sem chave nem texto) e o interruptor (desligado por padrão). Nenhum teste chama a rede: o fetch
   global é trocado por uma armadilha.  node --test docs/testes/jev.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODELO_JEV, ENDERECO_JEV, VERSAO_FIO, PRAZO_DO_JEV_MS, ErroDoJev,
  custoJevUsd, custoPorCimaJevUsd, corpoDoPedidoJev, lerRespostaJev, chamarJev, criarMotorJev, configJev, jevDoAmbiente
} from '../../api/_classificador/jev.mjs';
import { montarPedido, perguntasDe } from '../../api/_classificador/perguntas.mjs';
import { conferir } from '../../api/_classificador/conferencia.mjs';
import { sinalizar, PRAZO_EM_LINHA_MS } from '../../api/_classificador/index.mjs';

globalThis.fetch = () => { throw new Error('rede proibida no teste'); };

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CHAVE = 'tsk-ficticia-0123456789';
const TEXTO = 'Sou dentista e quero um site. Segredo do texto: abacaxi.';
const pedidoDe = (tarefa = 'entrada_do_visitante', texto = TEXTO) => montarPedido(tarefa, texto).pedido;
const fnv = s => { let h = 0x811c9dc5; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };

/* uma resposta bem formada do fio, para as perguntas de um pedido */
function respostaDoFio(pedido, { modelo = MODELO_JEV, usage = { input_tokens: 900, output_tokens: 60 } } = {}) {
  const answers = Object.fromEntries(Object.entries(pedido.perguntas).map(([n, p]) => {
    if (p.tipo === 'sim_ou_nao') return [n, { type: 'noul', noul: 0.1 }];
    const chaves = p.tipo === 'nota' ? p.rotulos.map((_, i) => String(i)) : p.rotulos;
    const probabilities = Object.fromEntries(chaves.map((k, i) => [k, i === 1 ? 1 : 0]));
    return [n, p.tipo === 'nota' ? { type: 'score', score: 1, confidence: 1, probabilities } : { type: 'choice', choice: chaves[1], confidence: 1, probabilities }];
  }));
  return { model: modelo, answers, usage };
}
const http = (status, corpo, cabecalhos = {}) => ({ status, headers: new Headers(cabecalhos), text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
function buscaFalsa(...respostas) {
  const pedidos = [];
  const buscar = async (url, init) => {
    pedidos.push({ url, init });
    const r = respostas[Math.min(pedidos.length - 1, respostas.length - 1)];
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r(url, init) : r;
  };
  return { pedidos, buscar };
}
const semEspera = () => { const esperas = []; return { esperas, dormir: async ms => { esperas.push(ms); } }; };
/* nada do erro pode carregar a chave nem o texto: mensagem, pilha, causa e JSON */
function semVazar(e) {
  const tudo = [e.message, e.stack, String(e.cause ?? ''), JSON.stringify(e)].join('\n');
  assert.ok(!tudo.includes(CHAVE), 'a chave não pode aparecer no erro');
  assert.ok(!tudo.includes('abacaxi'), 'o texto não pode aparecer no erro');
}

test('fio: modelo fixo, state com chave nomeada, noul/choice/score a partir das perguntas congeladas', () => {
  const entrada = corpoDoPedidoJev(pedidoDe());
  assert.equal(MODELO_JEV, 'jev-1.16.0');
  assert.equal(ENDERECO_JEV, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(entrada.model, MODELO_JEV);
  assert.deepEqual(Object.keys(entrada.state), ['mensagem']);
  assert.ok(entrada.state.mensagem.startsWith('<<<DADO>>>'));
  assert.deepEqual(Object.keys(entrada.questions), Object.keys(perguntasDe('entrada_do_visitante')));
  const q = entrada.questions;
  assert.equal(q.pede_pessoa.type, 'noul');
  assert.deepEqual(q.pede_pessoa.criteria, { true: 'pede', false: 'não pede' });
  assert.equal(q.nicho_saude.type, 'choice');
  assert.deepEqual(Object.keys(q.nicho_saude.criteria), perguntasDe('entrada_do_visitante').nicho_saude.rotulos);
  assert.equal(q.irritacao.type, 'score');
  assert.equal(q.irritacao.criteria.length, 5);
  assert.ok(q.irritacao.criteria.every(c => typeof c === 'string' && c));
  const saida = corpoDoPedidoJev(pedidoDe('saida_do_zero', 'Posso dar um desconto.'));
  assert.deepEqual(Object.keys(saida.state), ['resposta']);
  assert.equal(Object.values(saida.questions).filter(p => p.type === 'noul').length, 6);
});

test('fio: o hash do corpo está fixado (mudou a tradução, suba VERSAO_FIO e meça de novo)', () => {
  const corpos = ['saida_do_zero', 'entrada_do_visitante'].map(t => JSON.stringify(corpoDoPedidoJev(pedidoDe(t, 'texto de prova'))));
  assert.equal(VERSAO_FIO, 'fio-2');
  assert.deepEqual(corpos.map(fnv), ['44712d0c', '5f54b891']);
});

test('fio: pedido sem o portão de proteção (sem marcadores) é recusado', () => {
  assert.throws(() => corpoDoPedidoJev({ ...pedidoDe(), texto: TEXTO }), e => { semVazar(e); return e instanceof ErroDoJev; });
});

test('resposta: vira o contrato da conferência (noul → sim/nao; score por posição → nossos rótulos)', () => {
  for (const tarefa of ['saida_do_zero', 'entrada_do_visitante']) {
    const pedido = pedidoDe(tarefa);
    const r = conferir(tarefa, lerRespostaJev(pedido, respostaDoFio(pedido)));
    assert.equal(r.ok, true, r.motivo);
  }
  const pedido = pedidoDe();
  const lida = lerRespostaJev(pedido, respostaDoFio(pedido));
  assert.deepEqual(lida.pede_pessoa, { sim: 0.1, nao: 0.9 });
  assert.equal(conferir('entrada_do_visitante', lida).sinais.irritacao.nota, 2, 'o nível 1 do fio é a nossa nota 2');
});

test('resposta: faltando pergunta, tipo trocado, probabilidade inválida ou nível fora da escala = sem resposta', () => {
  const pedido = pedidoDe();
  const estragar = mudar => { const d = respostaDoFio(pedido); mudar(d.answers); return lerRespostaJev(pedido, d); };
  assert.equal(lerRespostaJev(pedido, null), null);
  assert.equal(lerRespostaJev(pedido, { model: MODELO_JEV }), null);
  assert.equal(estragar(a => { delete a.pede_pessoa; }), null);
  assert.equal(estragar(a => { a.pede_pessoa = { type: 'choice', probabilities: {} }; }), null);
  assert.equal(estragar(a => { a.pede_pessoa.noul = 1.4; }), null);
  assert.equal(estragar(a => { a.pede_pessoa.noul = '0.4'; }), null);
  assert.equal(estragar(a => { delete a.nicho_saude.probabilities; }), null);
  assert.equal(estragar(a => { a.irritacao.probabilities = { 7: 1 }; }), null);
  assert.equal(estragar(a => { a.irritacao.probabilities = { calma: 1 }; }), null);
});

test('custo: US$ 0,042 por milhão de tokens de entrada; saída grátis; uso ausente = 0', () => {
  assert.ok(Math.abs(custoJevUsd({ input_tokens: 1_000_000, output_tokens: 5_000_000 }) - 0.042) < 1e-12);
  assert.equal(custoJevUsd(undefined), 0);
  assert.equal(custoJevUsd({ input_tokens: -5 }), 0);
});

test('cliente: POST no endereço fixo, cabeçalhos, sem seguir redirecionamento; devolve resposta, uso e tempo', async () => {
  const pedido = pedidoDe();
  const f = buscaFalsa(http(200, respostaDoFio(pedido)));
  const r = await chamarJev({ chave: CHAVE, pedido, buscar: f.buscar });
  assert.equal(f.pedidos.length, 1);
  const { url, init } = f.pedidos[0];
  assert.equal(url, ENDERECO_JEV);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer ' + CHAVE);
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.equal(init.redirect, 'manual', 'o Worker não aceita "error": manual, e 3xx é falha');
  assert.ok(init.signal);
  assert.deepEqual(JSON.parse(init.body), corpoDoPedidoJev(pedido));
  assert.equal(r.tentativas, 1);
  assert.equal(r.usage.input_tokens, 900);
  assert.equal(typeof r.ms, 'number');
  assert.equal(conferir('entrada_do_visitante', r.resposta).ok, true);
});

test('cliente: modelo diferente do fixado, JSON quebrado ou resposta grande demais = sem resposta, com o motivo', async () => {
  const pedido = pedidoDe();
  const chamar = r => chamarJev({ chave: CHAVE, pedido, buscar: buscaFalsa(r).buscar });
  const outro = await chamar(http(200, respostaDoFio(pedido, { modelo: 'jev-9.9.9' })));
  assert.equal(outro.resposta, null);
  assert.equal(outro.falha, 'modelo diferente do fixado');
  assert.equal(outro.usage.input_tokens, 900, 'o uso continua contando no custo');
  assert.equal((await chamar(http(200, '{quebrado'))).falha, 'resposta ilegível');
  assert.equal((await chamar(http(200, ' '.repeat(70_000)))).falha, 'resposta grande demais');
});

test('cliente: 429 e 529 tentam de novo, respeitando retry-after e dobrando a espera sem ele', async () => {
  const pedido = pedidoDe();
  const comAviso = semEspera();
  const a = buscaFalsa(http(429, '', { 'retry-after': '2' }), http(200, respostaDoFio(pedido)));
  assert.equal((await chamarJev({ chave: CHAVE, pedido, buscar: a.buscar, dormir: comAviso.dormir, prazoMs: 8000 })).tentativas, 2);
  assert.deepEqual(comAviso.esperas, [2000]);
  const semAviso = semEspera();
  const b = buscaFalsa(http(529, ''), http(529, ''), http(200, respostaDoFio(pedido)));
  assert.equal((await chamarJev({ chave: CHAVE, pedido, buscar: b.buscar, dormir: semAviso.dormir })).tentativas, 3);
  assert.deepEqual(semAviso.esperas, [500, 1000]);
  const c = buscaFalsa(http(429, ''));
  await assert.rejects(chamarJev({ chave: CHAVE, pedido, buscar: c.buscar, dormir: semEspera().dormir }),
    e => { semVazar(e); return e.status === 429 && e.cobravel === false; });
  assert.equal(c.pedidos.length, 3, 'no máximo 3 tentativas');
});

test('cliente: retry-after maior que o prazo restante desiste na hora (não dorme além do prazo)', async () => {
  const espera = semEspera();
  const f = buscaFalsa(http(429, '', { 'retry-after': '60' }));
  await assert.rejects(chamarJev({ chave: CHAVE, pedido: pedidoDe(), buscar: f.buscar, dormir: espera.dormir, prazoMs: 800 }), e => e.status === 429);
  assert.equal(f.pedidos.length, 1);
  assert.deepEqual(espera.esperas, []);
});

test('cliente: 400, 401, 402, 413, 415, 422, 500 e 3xx falham sem nova tentativa e sem repetir o corpo da resposta', async () => {
  const eco = JSON.stringify({ detail: [{ input: TEXTO, msg: 'Bearer ' + CHAVE }] });
  for (const status of [302, 400, 401, 402, 413, 415, 422, 500]) {
    const f = buscaFalsa(http(status, eco));
    await assert.rejects(chamarJev({ chave: CHAVE, pedido: pedidoDe(), buscar: f.buscar }),
      e => { semVazar(e); assert.equal(e.status, status); assert.equal(e.cobravel, status >= 500); return e instanceof ErroDoJev; });
    assert.equal(f.pedidos.length, 1, 'status ' + status);
  }
  await assert.rejects(chamarJev({ chave: CHAVE, pedido: pedidoDe(), buscar: buscaFalsa(http(402, '')).buscar }), e => e.motivo === 'sem saldo');
});

test('cliente: erro de rede que carrega a chave na mensagem não vaza', async () => {
  const f = buscaFalsa(new TypeError('Headers.append: "Bearer ' + CHAVE + '" is an invalid header value ' + TEXTO));
  await assert.rejects(chamarJev({ chave: CHAVE, pedido: pedidoDe(), buscar: f.buscar }),
    e => { semVazar(e); return e.motivo === 'rede' && e.cobravel === true; });
});

test('cliente: o prazo vale mesmo se o fetch ignorar o sinal, e aborta o pedido', async () => {
  let sinal;
  const f = buscaFalsa((url, init) => { sinal = init.signal; return new Promise(() => {}); });
  await assert.rejects(chamarJev({ chave: CHAVE, pedido: pedidoDe(), buscar: f.buscar, prazoMs: 30 }), e => { semVazar(e); return e.motivo === 'prazo' && e.cobravel === true; });
  assert.equal(sinal.aborted, true);
  assert.equal(PRAZO_DO_JEV_MS, 8000);
});

test('motor: { nome, chamar } funciona por sinalizar(); mede custo e tempo; a chave não fica no objeto', async () => {
  const pedido = pedidoDe();
  const medidas = [];
  const motor = criarMotorJev({ chave: CHAVE, buscar: buscaFalsa(http(200, respostaDoFio(pedido))).buscar, aoMedir: m => medidas.push(m) });
  assert.equal(motor.nome, 'jev');
  assert.equal(motor.modelo, MODELO_JEV);
  assert.ok(!JSON.stringify(motor).includes(CHAVE));
  const r = await sinalizar('entrada_do_visitante', TEXTO, { motor });
  assert.equal(r.disponivel, true, r.motivo);
  assert.equal(r.fonte, 'jev');
  assert.ok(Math.abs(medidas[0].custo_usd - 900 * 0.042 / 1e6) < 1e-15);
  const quebrado = criarMotorJev({ chave: CHAVE, buscar: buscaFalsa(http(402, '')).buscar });
  const s = await sinalizar('entrada_do_visitante', TEXTO, { motor: quebrado, sinaisDeCodigo: { pede_pessoa: true } });
  assert.equal(s.disponivel, false);
  assert.deepEqual(s.decisao.acoes, ['OPCAO_RECADO'], 'sem saldo: vale exatamente a regra de código');
});

test('motor: sem chave não nasce', () => {
  for (const chave of [undefined, '', '   ']) assert.throws(() => criarMotorJev({ chave }), ErroDoJev);
});

test('interruptor: DESLIGADO por padrão; só com BZ_JEV=ligado E a chave', () => {
  assert.equal(configJev().ligado, false);
  assert.equal(configJev({ TYPESAFE_API_KEY: CHAVE }).ligado, false);
  assert.equal(configJev({ BZ_JEV: 'ligado' }).ligado, false);
  assert.equal(configJev({ BZ_JEV: '1', TYPESAFE_API_KEY: CHAVE }).ligado, false);
  assert.equal(configJev({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: '  ' }).ligado, false);
  assert.equal(configJev({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: CHAVE }).ligado, true);
  assert.ok(!JSON.stringify(configJev({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: CHAVE })).includes(CHAVE));
  assert.equal(jevDoAmbiente({ TYPESAFE_API_KEY: CHAVE }), null);
  assert.equal(jevDoAmbiente({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: CHAVE }).nome, 'jev');
});

test('só a sombra liga o Jev: nada mais em api/, cloudflare/ ou wrangler.jsonc importa ou liga o Jev (a resposta ao visitante nunca espera por ele)', () => {
  const arquivos = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => (d.isDirectory() ? arquivos(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  const lista = [...arquivos(path.join(RAIZ, 'api')), ...arquivos(path.join(RAIZ, 'cloudflare')), path.join(RAIZ, 'wrangler.jsonc')];
  const usam = lista.filter(a => !a.endsWith('jev.mjs') && /_classificador\/jev\.mjs|['"]\.\/jev\.mjs|BZ_JEV|TYPESAFE_API_KEY/.test(fs.readFileSync(a, 'utf8')));
  assert.deepEqual(usam.map(a => path.relative(RAIZ, a).replace(/\\/g, '/')), ['api/_classificador/sombra.mjs']);
});

test('motor: falha que o provedor pode ter cobrado também é medida, pelo valor por cima; recusa sem cobrança não', async () => {
  const medidas = [];
  const motorCom = resposta => criarMotorJev({ chave: CHAVE, buscar: buscaFalsa(resposta).buscar, aoMedir: m => medidas.push(m) });
  await assert.rejects(motorCom(http(500, '')).chamar(pedidoDe()), ErroDoJev);
  assert.equal(medidas.length, 1);
  assert.ok(medidas[0].custo_usd >= custoPorCimaJevUsd(corpoDoPedidoJev(pedidoDe())));
  assert.equal(medidas[0].estimado, true);
  await assert.rejects(motorCom(http(402, '')).chamar(pedidoDe()), ErroDoJev);
  assert.equal(medidas.length, 1, 'sem saldo não cobra');
  await motorCom(http(200, '{quebrado')).chamar(pedidoDe());
  assert.ok(medidas[1].custo_usd > 0 && medidas[1].estimado, 'resposta sem uso informado conta por cima');
});

test('motor do site: o prazo padrão é o prazo em linha da porta (não continua depois de abandonado)', async () => {
  let sinal;
  const motor = jevDoAmbiente({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: CHAVE }, { buscar: (url, init) => { sinal = init.signal; return new Promise(() => {}); } });
  const t0 = Date.now();
  await assert.rejects(motor.chamar(pedidoDe()), e => e.motivo === 'prazo');
  assert.ok(Date.now() - t0 < PRAZO_EM_LINHA_MS + 1000);
  assert.equal(sinal.aborted, true);
});
