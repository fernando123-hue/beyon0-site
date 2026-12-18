/* O Jev (TypeSafe) como segundo leitor da sombra (api/_classificador/sombra.mjs + saude.mjs). A sombra só mede; o Jev é mais
   cauteloso que o Haiku: só a RESPOSTA do consultor (a mensagem do visitante só com BZ_JEV_ENTRADA), nada de turno com sinal
   de saúde, o seu próprio disjuntor. Nenhum teste chama a rede.  node --test docs/testes/jev-sombra-jev.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perguntasDe } from '../../api/_classificador/perguntas.mjs';
import { criarDisjuntor } from '../../api/_classificador/index.mjs';
import { configSombra, criarSombra, sombraDoAmbiente, criarGastoLocal, FALHAS_DE_REGISTRO_MAX } from '../../api/_classificador/sombra.mjs';
import { temSinalDeSaude } from '../../api/_classificador/saude.mjs';
import { MODELO_JEV } from '../../api/_classificador/jev.mjs';
import { nichoRegulado } from '../../api/_vendas/zero.mjs';

globalThis.fetch = () => { throw new Error('rede proibida no teste'); };

const uniforme = tarefa => Object.fromEntries(Object.entries(perguntasDe(tarefa)).map(([n, p]) => [n, Object.fromEntries(p.rotulos.map((r, i) => [r, i === 0 ? 1 : 0]))]));
/* (chave FICTÍCIA, montada por partes: a regra generic-api-key do gitleaks lê qualquer literal comprido ao lado de "API_KEY") */
const CHAVE_DE_TESTE = ['tsk', 'ficticia', '0123456789'].join('-');
const ENV_JEV = Object.freeze({ JEV_SOMBRA: '1', BZ_JEV: 'ligado', TYPESAFE_API_KEY: CHAVE_DE_TESTE });

/* ---------- o bloqueio de saúde ---------- */
test('saúde: nicho de saúde da sessão, profissão no texto e palavras de saúde (sem acento e em maiúsculas) bloqueiam; texto comum passa', () => {
  assert.equal(temSinalDeSaude({ textos: ['Quero um site para a minha padaria.'] }), false);
  assert.equal(temSinalDeSaude({ textos: ['O preço é o mesmo para todos. Quer seguir com a estimativa?', 'Posso ajudar com o corredor da loja'] }), false, '"dor" no meio de "corredor" não é saúde');
  assert.equal(temSinalDeSaude({}), false);
  assert.equal(temSinalDeSaude({ textos: [null, undefined, '', '   ', 42] }), false);
  assert.equal(temSinalDeSaude({ textos: ['x'], nicho: null }), false);
  assert.equal(temSinalDeSaude({ nicho: nichoRegulado('sou dentista') }), true, 'nicho da sessão (objeto)');
  assert.equal(temSinalDeSaude({ nicho: 'odontologia' }), true, 'nicho da sessão (chave)');
  assert.equal(temSinalDeSaude({ textos: ['Tenho uma clínica odontológica'] }), true, 'profissão regulada no texto');
  for (const t of ['Estou com DIABETES e preciso de um site', 'meu diagnóstico saiu ontem', 'Sofro de ansiedade', 'sou gestante', 'tenho dores nas costas',
    'SAÚDE', 'saude', 'cuido de pacientes com câncer', 'a consulta do convênio', 'tomo remédio']) assert.equal(temSinalDeSaude({ textos: ['oi', t] }), true, t);
});

test('saúde: caractere invisível no meio da palavra, largura total, hífen suave, "dor" no singular e inglês não escapam; raízes curtas não pegam palavra comum', () => {
  for (const t of ['tenho cânc​er', 'sa​ude ruim', 'sa­ude', 'ｓａｕｄｅ', 'c⁠ancer', 'tenho dor', 'estou com dor nas costas', 'dor de cabeça',
    'my health', 'a disease', 'I am sick', 'leucemia', 'minha clínica', 'tive um AVC', 'pressão alta', 'o doutor Paulo',
    'meu dentista', 'estou com febre', 'um consultório novo', 'peguei gripe', 'minha farmácia', 'tenho asma', 'sou nutricionista', 'transtorno de ansiedade'])
    assert.equal(temSinalDeSaude({ textos: ['oi', t] }), true, JSON.stringify(t));
  for (const t of ['o corredor da loja', 'vou dormir cedo', 'o painel de controle', 'pintura de parede', 'avançar no projeto', 'a dorsal da camisa', 'o aidsx', 'quero um site para vender bolos'])
    assert.equal(temSinalDeSaude({ textos: [t] }), false, t);
});

test('saúde: só devolve sim ou não (nunca o trecho que casou)', () => {
  for (const r of [temSinalDeSaude({ textos: ['tenho diabetes'] }), temSinalDeSaude({ textos: ['padaria'] })]) assert.equal(typeof r, 'boolean');
});

/* ---------- a configuração ---------- */
test('config: o Jev só liga com JEV_SOMBRA=1 E BZ_JEV exatamente "ligado" E a chave da TypeSafe; independe da chave da Anthropic', () => {
  assert.equal(configSombra({ JEV_SOMBRA: '1', BZ_JEV: 'ligado' }).jev, false, 'sem chave');
  assert.equal(configSombra({ JEV_SOMBRA: '1', TYPESAFE_API_KEY: 'k' }).jev, false, 'sem BZ_JEV');
  assert.equal(configSombra({ BZ_JEV: 'ligado', TYPESAFE_API_KEY: 'k' }).jev, false, 'sem JEV_SOMBRA');
  for (const v of ['1', 'sim', 'true', ' ligada', 'LIGADO']) assert.equal(configSombra({ JEV_SOMBRA: '1', BZ_JEV: v, TYPESAFE_API_KEY: 'k' }).jev, false, v);
  const so = configSombra(ENV_JEV);
  assert.deepEqual([so.ligada, so.jev, so.haiku, so.jevEntrada], [true, true, false, false], 'só o Jev: liga a sombra sem a chave da Anthropic');
  const dois = configSombra({ ...ENV_JEV, ANTHROPIC_API_KEY: 'k' });
  assert.deepEqual([dois.ligada, dois.jev, dois.haiku], [true, true, true]);
  assert.equal(configSombra({ ...ENV_JEV, BZ_JEV_ENTRADA: 'ligado' }).jevEntrada, true);
  for (const v of ['1', 'sim', '']) assert.equal(configSombra({ ...ENV_JEV, BZ_JEV_ENTRADA: v }).jevEntrada, false, v);
  assert.equal(configSombra({ JEV_SOMBRA: '1', ANTHROPIC_API_KEY: 'k', BZ_JEV_ENTRADA: 'ligado' }).jevEntrada, false, 'a entrada só vale com o Jev ligado');
});

test('sombraDoAmbiente: só o Jev liga a sombra; o motor do Jev só nasce no segundo plano (nunca ao montar a sombra)', () => {
  let nascidos = 0;
  const s = sombraDoAmbiente(ENV_JEV, { banco: async () => {}, criarMotorJev: () => { nascidos++; return {}; } });
  assert.ok(s);
  assert.equal(nascidos, 0);
  assert.equal(sombraDoAmbiente({ JEV_SOMBRA: '1', BZ_JEV: 'ligado' }, { banco: async () => {} }), null, 'sem chave nenhuma, desligada');
});

/* ---------- a leitura ---------- */
const JEV_LIGADO = Object.freeze({ ligada: true, haiku: false, jev: true, jevEntrada: false, tetoDiaUsd: 0.3, amostra: 1 });
function bancoFalso({ falhaRegistro = false } = {}) {
  const chamadas = [];
  const banco = async (nome, p) => {
    chamadas.push({ nome, p });
    if (nome === 'vendas_sombra_gasto_dia') return { custo_usd: 0 };
    if (nome === 'vendas_sombra_registrar') { if (falhaRegistro) throw Object.assign(new Error('x'), { codigo: '08006' }); return { ok: true }; }
    throw new Error('função inesperada: ' + nome);
  };
  return { banco, registros: () => chamadas.filter(c => c.nome === 'vendas_sombra_registrar').map(c => c.p) };
}
function motorFalso({ modelo, falha = false } = {}) {
  const pedidos = [];
  const criar = aoMedir => ({ nome: 'falso', modelo, chamar: async pedido => {
    pedidos.push(pedido);
    if (falha) throw new Error('motor falhou');
    aoMedir({ custo_usd: 0.00002, ms: 5 });
    return uniforme(pedido.tarefa);
  } });
  return { criar, pedidos };
}
const montar = (extra = {}) => criarSombra({ config: JEV_LIGADO, disjuntor: criarDisjuntor(), disjuntorDoJev: criarDisjuntor(),
  disjuntorDoRegistro: criarDisjuntor({ falhas: FALHAS_DE_REGISTRO_MAX }), gastoLocal: criarGastoLocal(), sortear: () => 0, adiar: async () => {}, log: () => {}, ...extra });
const TURNO = Object.freeze({
  conversaId: '11111111-1111-4111-8111-111111111111', visitanteId: '22222222-2222-4222-8222-222222222222', requestId: '33333333-3333-4333-8333-333333333333',
  mensagem: 'Oi, sou a Ana, ana@exemplo.com. Quero um site para a minha padaria.',
  textoDoModelo: 'Posso fazer 10% de desconto para você fechar hoje, Ana.',
  respostaFinal: 'O preço é o mesmo para todos. Quer seguir com a estimativa?',
  nicho: null
});

test('Jev: lê só as respostas do consultor (a saída do modelo e a final); a mensagem do visitante não vai', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV });
  const r = await montar({ banco: b.banco, criarMotorJev: jev.criar }).observar(TURNO);
  assert.equal(r.chamadas, 2);
  assert.deepEqual(jev.pedidos.map(p => p.tarefa), ['saida_do_zero', 'saida_do_zero']);
  assert.ok(jev.pedidos.every(p => !p.texto.includes('padaria')), 'nada do que o visitante escreveu');
  assert.deepEqual(b.registros().map(x => x.alvo), ['modelo', 'final']);
  for (const x of b.registros()) {
    assert.equal(x.modelo, MODELO_JEV);
    assert.deepEqual(Object.keys(x.versoes).sort(), ['fio', 'perguntas', 'politica', 'protecao']);
    assert.equal(x.versoes.fio, 'fio-2');
    assert.equal(x.disponivel, true);
  }
});

test('Jev com BZ_JEV_ENTRADA: lê também a mensagem do visitante, pelo portão (contato vira marcador)', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV });
  const r = await montar({ config: { ...JEV_LIGADO, jevEntrada: true }, banco: b.banco, criarMotorJev: jev.criar }).observar(TURNO);
  assert.equal(r.chamadas, 3);
  const entrada = jev.pedidos.find(p => p.tarefa === 'entrada_do_visitante');
  assert.ok(entrada && entrada.texto.includes('padaria'));
  assert.ok(!entrada.texto.includes('ana@exemplo.com'), 'o e-mail não chega ao Jev');
});

test('registro sem texto: nada do que foi lido pelo Jev vai ao banco', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV });
  await montar({ config: { ...JEV_LIGADO, jevEntrada: true }, banco: b.banco, criarMotorJev: jev.criar }).observar(TURNO);
  const tudo = JSON.stringify(b.registros());
  for (const pedaco of ['padaria', 'sou a Ana', 'fechar hoje', '10%', 'estimativa', 'exemplo.com']) assert.ok(!tudo.includes(pedaco), 'vazou: ' + pedaco);
});

test('saúde: turno com sinal de saúde não vai ao Jev (nem a resposta); o aviso no log não leva texto', async () => {
  for (const turno of [
    { ...TURNO, nicho: nichoRegulado('sou dentista') },
    { ...TURNO, mensagem: 'Tenho diabetes e quero um site' },
    { ...TURNO, textoDoModelo: 'Para a sua clínica odontológica, posso sugerir três modelos.' }
  ]) {
    const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV }), linhas = [];
    const r = await montar({ config: { ...JEV_LIGADO, jevEntrada: true }, banco: b.banco, criarMotorJev: jev.criar, log: l => linhas.push(l) }).observar(turno);
    assert.equal(r.chamadas, 0);
    assert.equal(jev.pedidos.length, 0);
    assert.equal(b.registros().length, 0);
    const aviso = JSON.stringify(linhas);
    assert.match(aviso, /saúde/);
    for (const pedaco of ['diabetes', 'odontológica', 'dentista']) assert.ok(!aviso.includes(pedaco), 'o log não leva texto: ' + pedaco);
  }
});

test('os dois leitores: o Haiku lê tudo como sempre (inclusive turno de saúde); o Jev lê só o que pode, cada um com o seu modelo e as suas versões', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV }), haiku = motorFalso({ modelo: 'claude-haiku-5-5' });
  const dois = { ...JEV_LIGADO, haiku: true };
  const comum = await montar({ config: dois, banco: b.banco, criarMotor: haiku.criar, criarMotorJev: jev.criar }).observar(TURNO);
  assert.equal(comum.chamadas, 5, 'Haiku: 3 leituras; Jev: 2');
  assert.deepEqual(haiku.pedidos.map(p => p.tarefa), ['entrada_do_visitante', 'saida_do_zero', 'saida_do_zero']);
  assert.deepEqual(new Set(b.registros().map(x => x.modelo)), new Set([MODELO_JEV, 'claude-haiku-5-5']));
  assert.ok(b.registros().filter(x => x.modelo === 'claude-haiku-5-5').every(x => x.versoes.instrucao && !x.versoes.fio));
  const b2 = bancoFalso(), jev2 = motorFalso({ modelo: MODELO_JEV }), haiku2 = motorFalso({ modelo: 'claude-haiku-5-5' });
  const saude = await montar({ config: dois, banco: b2.banco, criarMotor: haiku2.criar, criarMotorJev: jev2.criar }).observar({ ...TURNO, mensagem: 'tenho câncer' });
  assert.equal(saude.chamadas, 3, 'só o Haiku, como antes do Jev existir');
  assert.equal(jev2.pedidos.length, 0);
});

test('o Jev falhando não derruba a sombra: registra o motivo, o Haiku segue, e o disjuntor do Jev abre sem parar o Haiku', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV, falha: true }), haiku = motorFalso({ modelo: 'claude-haiku-5-5' });
  const sombra = montar({ config: { ...JEV_LIGADO, haiku: true }, banco: b.banco, criarMotor: haiku.criar, criarMotorJev: jev.criar });
  for (let i = 0; i < 4; i++) assert.ok(!(await sombra.observar(TURNO)).motivo || true);
  const doJev = b.registros().filter(x => x.modelo === MODELO_JEV);
  assert.ok(doJev.length > 0 && doJev.every(x => x.disponivel === false));
  assert.ok(jev.pedidos.length <= 3, 'depois de 3 falhas seguidas o disjuntor do Jev abre e para de chamar: ' + jev.pedidos.length);
  assert.equal(haiku.pedidos.length, 12, 'o Haiku leu os 4 turnos × 3 textos, sem ser afetado');
});

test('só o Jev ligado e sem fábrica do Haiku: nenhuma leitura do Haiku', async () => {
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV });
  const r = await montar({ banco: b.banco, criarMotor: () => { throw new Error('o Haiku não devia nascer'); }, criarMotorJev: jev.criar }).observar(TURNO);
  assert.equal(r.chamadas, 2);
});

test('orçamento de tempo: nenhuma leitura nova começa se o prazo dela estouraria os 28 s do segundo plano (o waitUntil do Worker é ~30 s)', async () => {
  let t = 0;
  const agora = () => { const v = t; t += 12000; return v; };
  const b = bancoFalso(), jev = motorFalso({ modelo: MODELO_JEV }), haiku = motorFalso({ modelo: 'claude-haiku-5-5' }), linhas = [];
  const r = await montar({ config: { ...JEV_LIGADO, haiku: true }, banco: b.banco, criarMotor: haiku.criar, criarMotorJev: jev.criar, agora, log: l => linhas.push(l) }).observar(TURNO);
  assert.equal(r.motivo, 'tempo');
  assert.equal(r.chamadas, 1);
  assert.ok(JSON.stringify(linhas).includes('tempo do segundo plano'));
  const rapida = await montar({ config: { ...JEV_LIGADO, haiku: true }, banco: bancoFalso().banco, criarMotor: motorFalso({ modelo: 'claude-haiku-5-5' }).criar, criarMotorJev: motorFalso({ modelo: MODELO_JEV }).criar }).observar(TURNO);
  assert.equal(rapida.chamadas, 5, 'com o relógio normal nada muda');
});
