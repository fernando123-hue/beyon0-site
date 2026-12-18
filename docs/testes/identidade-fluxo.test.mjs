/* A LIGAÇÃO DO INTERRUPTOR BZ_IDENTIDADE NO FLUXO (P0 da identidade, 18/12), pela API de verdade (PGlite + migrations + IA simulada que espia o que recebe).
   Prova: (1) ligado, o Zero recebe o bloco da identidade; desligado, não; (2) ligado, as três direções geradas recebem as cores que o cliente disse
   (identidade_visual.cores do briefing gravado); desligado, o pedido de geração traz a família de cor do trilho, como sempre.
   node --test docs/testes/identidade-fluxo.test.mjs */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { montarLocal } from '../banco-local.mjs';
import { atender } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { criarServicoPagamentos } from '../../api/_pagamentos/servico.mjs';
import { configPagamentos } from '../../api/_pagamentos/config.mjs';
import { BLOCO_IDENTIDADE } from '../../api/_vendas/identidade.mjs';
import { TEMPERATURAS } from '../../api/_vendas/direcao.mjs';
import { LIMITES_DE_TESTE, detalhesEConfirmar } from './_pedido.mjs';

const BASE = 'http://127.0.0.1:8899';
const LIGADA = { BZ_IDENTIDADE: 'ligada' };
const FALA = 'Tenho uma marcenaria em Campo Grande e quero um site institucional para mostrar meus móveis planejados.';
const FALA_PEDIDO = 'Tenho um estúdio de pilates e quero um site institucional para agendamentos';
const CORES = ['azul marinho', '#C9A227'];
let local, deps, recebidos, ipSeq = 200;

before(async () => {
  local = await montarLocal({ base: BASE });
  const base = criarSimulada();
  recebidos = [];
  const ia = { ...base, mensagem: p => { recebidos.push(p); return base.mensagem(p); } };
  deps = { banco: local.rpc, visitantes: local.auth, ia, direcoes: 'api', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE,
    pagamentos: criarServicoPagamentos({ banco: local.rpc, cfg: configPagamentos({}) }) };
});

function navegador(env) {
  const ip = '198.51.100.' + (++ipSeq);
  let token = null;
  const chamar = async (metodo, acao, corpo) => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao, {
      method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': ip, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }
    }), env, metodo, deps);
    return { status: r.status, corpo: JSON.parse(await r.text()) };
  };
  return { chamar, async iniciar() { const r = await chamar('POST', 'sessao', {}); token = r.corpo.token; return r.corpo.conversa_id; } };
}

test('turno: ligado, o Zero recebe o bloco da identidade; desligado, o prompt é o de sempre', async () => {
  for (const [env, esperado] of [[LIGADA, true], [{}, false]]) {
    const n = navegador(env), c = await n.iniciar();
    recebidos.length = 0;
    const m = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA });
    assert.equal(m.status, 200, JSON.stringify(m.corpo));
    const sistemas = recebidos.map(p => p.sistema).filter(s => typeof s === 'string' && s.includes('VOCÊ É O ZERO'));
    assert.ok(sistemas.length > 0, 'o turno chamou o modelo de conversa');
    for (const s of sistemas) assert.equal(s.includes(BLOCO_IDENTIDADE), esperado);
  }
});

async function geracoes(env) {
  const n = navegador(env), c = await n.iniciar();
  await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA_PEDIDO });
  await n.chamar('POST', 'mensagem', { conversa_id: c, texto: 'sim' });
  /* o que a pessoa disse sobre a marca, gravado como o Zero grava (identidade_visual no briefing da conversa) */
  await local.db.query(`update app.conversas set briefing = jsonb_set(coalesce(briefing, '{}'::jsonb), '{identidade_visual}', $2::jsonb) where id = $1`,
    [c, JSON.stringify({ tem_logo: true, cores: CORES })]);
  await detalhesEConfirmar(n.chamar, local.rpc, c);
  recebidos.length = 0;
  const g = await n.chamar('POST', 'gerar', { conversa_id: c });
  assert.equal(g.status, 200, JSON.stringify(g.corpo));
  for (const d of g.corpo.direcoes) await n.chamar('POST', 'gerar-direcao', { conversa_id: c, direcao_id: d.id });
  return recebidos.filter(p => p.papel === 'geracao').map(p => p.mensagens[0].content);
}

test('geração: ligado, as três direções recebem as cores do cliente e não a família do trilho; desligado, o pedido é o de sempre', async () => {
  const ligado = await geracoes(LIGADA), desligado = await geracoes({});
  assert.equal(ligado.length, 3, 'três direções geradas (ligado)');
  assert.equal(desligado.length, 3, 'três direções geradas (desligado)');
  const fim = s => s.slice(s.lastIndexOf('IDENTIDADE FIXADA'));
  const familias = Object.values(TEMPERATURAS);
  for (const p of ligado) {
    assert.ok(fim(p).includes('"azul marinho"') && fim(p).includes('"#C9A227"'), 'cores do cliente no pedido');
    assert.ok(!familias.some(f => fim(p).includes(f)), 'sem família sorteada');
  }
  for (const p of desligado) assert.ok(familias.some(f => fim(p).includes(f)) && !fim(p).includes('"azul marinho"'), 'desligado: família do trilho, sem as cores');
});
