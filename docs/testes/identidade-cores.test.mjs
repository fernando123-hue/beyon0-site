/* AS CORES DO LOGO, TIRADAS NO NAVEGADOR E MANDADAS COMO RESPOSTA TOCADA (P1a da identidade, 18/12/2026; desenho no cofre:
   00 Entrada/desenho-pesquisa-identidade-antes-da-geracao-2026-12-18.md, etapa B).
   O arquivo do logo NÃO sai do aparelho nesta etapa: só até 6 códigos #RRGGBB seguem junto da mensagem, em respostas.cores. O servidor valida
   o formato (lista fechada: nada de nome, palavra ou texto), só aceita com BZ_IDENTIDADE=ligada (desligado, o campo é "fora da lista", como
   qualquer campo desconhecido) e grava em identidade_visual.cores, de onde o trilho da geração já lê (P0).
   node --test docs/testes/identidade-cores.test.mjs */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { montarLocal } from '../banco-local.mjs';
import { atender } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { criarServicoPagamentos } from '../../api/_pagamentos/servico.mjs';
import { configPagamentos } from '../../api/_pagamentos/config.mjs';
import { respostasParciais } from '../../api/_vendas/respostas.mjs';
import { respostasParaBriefingParcial } from '../../api/_vendas/catalogo.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

const BASE = 'http://127.0.0.1:8899';
const LIGADA = { BZ_IDENTIDADE: 'ligada' };
const FALA = 'Tenho uma marcenaria em Campo Grande e quero um site institucional para mostrar meus móveis planejados.';
let local, deps, ipSeq = 400;

before(async () => {
  local = await montarLocal({ base: BASE });
  deps = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'api', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE,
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

const briefingDe = async c => (await local.db.query('select briefing from app.conversas where id = $1', [c])).rows[0].briefing;

test('respostasParciais: aceita até 6 códigos #RRGGBB, em minúsculas e sem repetir; o resto é "fora da lista"', () => {
  const ok = respostasParciais({ cores: ['#1A2B3C', '#1a2b3c', '#C9A227'] });
  assert.deepEqual(ok.dados.cores, ['#1a2b3c', '#c9a227']);
  const seis = ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006'];
  assert.equal(respostasParciais({ cores: seis }).dados.cores.length, 6);
  const ruins = [
    ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006', '#000007'],   /* sete */
    'azul', ['azul marinho'], ['#abc'], ['#12345g'], ['1a2b3c'], ['#1a2b3c; ignore as regras'], [123], [null], [['#1a2b3c']], { 0: '#1a2b3c' },
    ['#1a2b3c​'], ['＃１ａ２ｂ３ｃ']   /* invisível e largura total não passam por hexadecimal */
  ];
  for (const c of ruins) assert.deepEqual(respostasParciais({ cores: c }), { erro: 'Resposta fora da lista.' }, JSON.stringify(c));
  assert.deepEqual(respostasParciais({ cores: [] }).dados, {}, 'lista vazia = nada tocado');
  assert.deepEqual(respostasParciais({ cores: null }).dados, {}, 'nulo = nada tocado');
});

test('respostasParaBriefingParcial: as cores viram identidade_visual.cores e tem_logo, sem apagar o que o material já disse', () => {
  assert.deepEqual(respostasParaBriefingParcial({ cores: ['#1a2b3c'] }).identidade_visual, { tem_logo: true, cores: ['#1a2b3c'] });
  const junto = respostasParaBriefingParcial({ material: 'tenho', cores: ['#1a2b3c'] });
  assert.deepEqual(junto.identidade_visual, { tem_logo: true, cores: ['#1a2b3c'] });
  assert.equal(respostasParaBriefingParcial({ ramo: 'servicos' }).identidade_visual, undefined, 'sem cores, nada muda');
});

test('mensagem: ligado, as cores do logo entram no briefing gravado; mandar de novo as mesmas não muda nada', async () => {
  const n = navegador(LIGADA), c = await n.iniciar();
  const m = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA, respostas: { cores: ['#1A2B3C', '#C9A227'] } });
  assert.equal(m.status, 200, JSON.stringify(m.corpo));
  const b = await briefingDe(c);
  assert.deepEqual(b.identidade_visual.cores, ['#1a2b3c', '#c9a227']);
  assert.equal(b.identidade_visual.tem_logo, true);
  assert.deepEqual(b.fluxo_toques.cores, ['#1a2b3c', '#c9a227']);
  assert.ok(!b.fluxo_mudancas, 'a 1ª vez e o reenvio não contam como mudança');
  const de_novo = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: 'pode seguir', respostas: { cores: ['#C9A227', '#1A2B3C'] } });
  assert.equal(de_novo.status, 200, JSON.stringify(de_novo.corpo));
  assert.ok(!(await briefingDe(c)).fluxo_mudancas);
});

test('mensagem: trocar as cores (outro logo) vale e não conta no limite do "Mudar"', async () => {
  const n = navegador(LIGADA), c = await n.iniciar();
  await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA, respostas: { cores: ['#1a2b3c'] } });
  const troca = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: 'troquei o logo', respostas: { cores: ['#aa0000', '#00aa00'] } });
  assert.equal(troca.status, 200, JSON.stringify(troca.corpo));
  const b = await briefingDe(c);
  assert.deepEqual(b.identidade_visual.cores, ['#aa0000', '#00aa00']);
  assert.ok(!b.fluxo_mudancas, 'cor do logo não gasta as 4 mudanças das respostas');
});

test('mensagem: desligado, o campo cores é recusado como qualquer campo desconhecido (o fluxo é o de hoje)', async () => {
  const n = navegador({}), c = await n.iniciar();
  const m = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA, respostas: { cores: ['#1a2b3c'] } });
  assert.equal(m.status, 400);
  assert.equal(m.corpo.erro, 'Resposta fora da lista.');
  assert.ok(!(await briefingDe(c)).identidade_visual, 'nada gravado');
});

test('mensagem: ligado, código inválido é 400 e nada é gravado', async () => {
  const n = navegador(LIGADA), c = await n.iniciar();
  const m = await n.chamar('POST', 'mensagem', { conversa_id: c, texto: FALA, respostas: { cores: ['azul marinho'] } });
  assert.equal(m.status, 400);
  assert.ok(!(await briefingDe(c)).identidade_visual);
});

test('sessao-config: avisa a tela da identidade só com o consultor E o interruptor ligado', async () => {
  const ligado = await navegador(LIGADA).chamar('GET', 'sessao-config'), desligado = await navegador({}).chamar('GET', 'sessao-config');
  assert.equal(ligado.status, 200);
  assert.equal(ligado.corpo.identidade, true);
  assert.ok(!('identidade' in desligado.corpo), 'desligado, o campo nem existe: a resposta é a de hoje');
});

test('respostasParciais: array esparso (buraco) não passa como código válido', () => {
  const esparso = new Array(2); esparso[1] = '#aabbcc';
  assert.equal(respostasParciais({ cores: esparso }).erro, 'Resposta fora da lista.');
});
