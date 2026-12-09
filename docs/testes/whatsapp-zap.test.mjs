/* O ZERO SABE QUE ESTÁ NO ZAP (PR 2b, docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md). Prova: o prompt do site fica byte a byte
   igual; o do Zap leva o bloco no fim; as ferramentas de tela (planta, leitura, pedir_contato, recado) não existem no Zap; o
   canal só vem da chamada interna do WhatsApp (cabeçalho, corpo ou URL do visitante não ligam o modo Zap); o turno do Zap não
   desenha a planta nem com a flag ligada; a 1ª resposta de conversa nova leva o aviso de IA fixo e as seguintes não.
   npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { montarSistema, ferramentas, BLOCO_ZAP } from '../../api/_vendas/consultor.mjs';
import { executarTurno } from '../../api/_vendas/agente.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { montarLocal } from '../banco-local.mjs';
import { atender, OPCOES_ZAP } from '../../api/vendas.mjs';
import { criarResponder, AVISO_IA } from '../../api/_whatsapp/responder.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));
/* a última tabela que vendia o atendente de IA: devolver o item à tabela devolve a ferramenta (dono, 03/12) */
const REGRAS_COM_ATENDENTE = JSON.parse(fs.readFileSync(new URL('../fase2/regras-v6-arquivada.json', import.meta.url), 'utf8'));
const DE_TELA = ['desenhar_planta', 'ler_caso', 'pedir_contato', 'encaminhar_diagnostico'];

test('o prompt do site fica IGUAL (sem canal ou canal site); o do Zap é o do site + o bloco no fim', () => {
  const site = montarSistema(REGRAS, { direcoes: 'api' });
  assert.equal(montarSistema(REGRAS, { direcoes: 'api', canal: 'site' }), site);
  assert.equal(montarSistema(REGRAS, { direcoes: 'api', canal: 'qualquer' }), site, 'canal desconhecido = site');
  const zap = montarSistema(REGRAS, { direcoes: 'api', canal: 'zap' });
  assert.equal(zap, site + '\n\n' + BLOCO_ZAP);
  assert.ok(!site.includes('VOCÊ ESTÁ NO WHATSAPP'));
  assert.match(BLOCO_ZAP, /^VOCÊ ESTÁ NO WHATSAPP/);
  assert.match(BLOCO_ZAP, /beyonzero\.com\.br\/orcamento/);
});
test('ferramentas no Zap: sem planta, leitura, pedir_contato e recado em toda etapa (com as flags ligadas); no site, nada muda', () => {
  for (const etapa of [undefined, 'descoberta', 'estimativa', 'contato', 'escolhida', 'escopo']) {
    const zap = ferramentas(REGRAS, { etapa, planta: true, leitura: true, canal: 'zap' }).map(f => f.name);
    for (const n of DE_TELA) assert.ok(!zap.includes(n), String(etapa) + ' ' + n);
    assert.deepEqual(ferramentas(REGRAS, { etapa, planta: true, leitura: true, canal: 'site' }), ferramentas(REGRAS, { etapa, planta: true, leitura: true }));
  }
  /* (Z1b) o pedido pelo Zap, no fim. (03/12) com a tabela do rascunho (v7) o atendente de IA está fora: sem sugerir_solucao_ia */
  assert.deepEqual(ferramentas(REGRAS, { etapa: 'descoberta', canal: 'zap' }).map(f => f.name), ['atualizar_briefing', 'estimar', 'preparar_pedido']);
  assert.deepEqual(ferramentas(REGRAS_COM_ATENDENTE, { etapa: 'descoberta', canal: 'zap' }).map(f => f.name), ['atualizar_briefing', 'estimar', 'sugerir_solucao_ia', 'preparar_pedido']);
});

/* um provedor que anota o que o modelo recebeu e responde pelo simulado */
function espia() {
  const sim = criarSimulada(), vistos = [];
  return { vistos, ia: { ...sim, async mensagem(p) { vistos.push({ sistema: p.sistema, contexto: JSON.stringify(p.contexto), ferramentas: (p.ferramentas || []).map(f => f.name) }); return sim.mensagem(p); } } };
}
test('com a estimativa já feita e a flag ligada, o ESTADO do site pede a planta e a leitura; o do Zap não pede nenhuma', async () => {
  const conversa = { etapa: 'estimativa', turnos: 4, pedido_status: null, estimativa: { id: 'e1', prazo_dias: 8, fase: 1, fatores: { formato: 'institucional' }, detalhes: { itens: [{ nome: 'Site institucional', qtd: 1 }] } },
    briefing: { negocio: { nome: 'Padaria Sol', segmento: 'padaria', descricao: 'padaria de bairro' }, objetivos: ['vender'], projeto: { formato: 'institucional' }, situacao_atual: { como_chegam: 'indicação' } },
    mensagens: [{ papel: 'visitante', conteudo: 'Tenho uma padaria e o pessoal liga toda hora perguntando o horário.' }, { papel: 'agente', conteudo: 'Fica assim.' }] };
  const site = espia(), zap = espia();
  await executarTurno({ ia: site.ia, regras: REGRAS, conversa, mensagem: 'E o que entra no site?', direcoes: 'api', planta: true });
  await executarTurno({ ia: zap.ia, regras: REGRAS, conversa, mensagem: 'E o que entra no site?', direcoes: 'api', planta: true, canal: 'zap' });
  assert.ok(site.vistos.some(v => /desenhar_planta|ler_caso/.test(v.contexto)), 'o caso de teste aciona a planta no site');
  for (const v of zap.vistos) assert.ok(!/desenhar_planta|ler_caso|logo abaixo|pedir_contato|encaminhar_diagnostico|da tela/.test(v.contexto), v.contexto.slice(0, 200));
});
test('o turno do Zap: o modelo recebe o bloco e não recebe a planta, mesmo com a flag ligada', async () => {
  const { ia, vistos } = espia();
  const conversa = { etapa: 'descoberta', turnos: 0, briefing: {}, mensagens: [], estimativa: null };
  await executarTurno({ ia, regras: REGRAS, conversa, mensagem: 'Quero um site para a minha padaria', direcoes: 'api', planta: true, canal: 'zap' });
  assert.ok(vistos.length >= 1);
  for (const v of vistos) {
    assert.ok(v.sistema.endsWith(BLOCO_ZAP));
    for (const n of DE_TELA) assert.ok(!v.ferramentas.includes(n), n);
  }
  const site = espia();
  await executarTurno({ ia: site.ia, regras: REGRAS, conversa, mensagem: 'Quero um site para a minha padaria', direcoes: 'api', planta: true });
  assert.ok(site.vistos.every(v => !v.sistema.includes('VOCÊ ESTÁ NO WHATSAPP')));
});

let local;
before(async () => { local = await montarLocal(); });
const depsCom = ia => ({ banco: local.rpc, visitantes: local.auth, ia, direcoes: 'api', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE });
const msg = (de, texto) => ({ id: 'wamid.' + randomUUID(), de, texto, tipo: 'text', numeroId: '123456789012345', conversaId: 'c', nova: false, horario: Date.now() });
function pelaPonta(chamarZero) {
  const enviados = [];
  const responder = criarResponder({ banco: local.rpc, segredo: 'w'.repeat(40), log: () => {}, esperar: async () => {}, criarVisitantes: () => local.auth, chamarZero, envio: { async enviarTexto(e) { enviados.push(e.texto); } } });
  return { responder, enviados };
}
test('o canal só vem da chamada interna: cabeçalho, corpo e URL dizendo "zap" não ligam o modo Zap', async () => {
  const { ia, vistos } = espia();
  const forjar = async req => {
    const corpo = { ...JSON.parse(await req.text()), canal: 'zap' };
    const forjado = new Request(req.url + '&canal=zap', { method: 'POST', headers: { ...Object.fromEntries(req.headers), 'x-canal': 'zap', 'x-beyon-canal': 'zap' }, body: JSON.stringify(corpo) });
    return atender(forjado, {}, 'POST', depsCom(ia));
  };
  const { responder, enviados } = pelaPonta(forjar);
  await responder(msg('5521977770001', 'Quero um site para a minha oficina'));
  assert.equal(enviados.length, 1);
  assert.ok(vistos.length >= 1 && vistos.every(v => !v.sistema.includes('VOCÊ ESTÁ NO WHATSAPP')));
});
test('pela chamada interna com OPCOES_ZAP o modelo recebe o bloco; a 1ª resposta leva o aviso de IA e a 2ª não', async () => {
  const { ia, vistos } = espia();
  const { responder, enviados } = pelaPonta(req => atender(req, {}, 'POST', depsCom(ia), undefined, OPCOES_ZAP));
  const de = '5521977770002';
  await responder(msg(de, 'Tenho um estúdio de pilates e quero um site'));
  await responder(msg(de, 'sim'));
  assert.ok(vistos.length >= 2 && vistos.every(v => v.sistema.endsWith(BLOCO_ZAP)));
  assert.equal(enviados.length, 2);
  assert.ok(enviados[0].startsWith(AVISO_IA + '\n\n'), enviados[0].slice(0, 80));
  assert.ok(!enviados[1].includes(AVISO_IA));
});
test('o canal Zap só se abre com o objeto OPCOES_ZAP, congelado (a porta que voltar passa ele ao atender)', () => {
  assert.deepEqual(OPCOES_ZAP, { canal: 'zap' });
  assert.ok(Object.isFrozen(OPCOES_ZAP));
});
test('a linha de identificação: curta, diz que é o assistente virtual e o nome da Beyon Zero', () => {
  assert.match(AVISO_IA, /^Oi! Eu sou o Zero, o assistente virtual da Beyon Zero\./);
  /* 90 -> 130 em 30/11: o dono trocou a linha de uma frase (79 caracteres) por duas frases fixas, "Oi! Eu sou o Zero, o assistente virtual da
     Beyon Zero. Pode falar comigo do jeito que falaria com uma pessoa, eu entendo." (123). Segue curta: cabe numa bolha do WhatsApp com a resposta
     do Zero junto (a fala do modelo continua com o teto próprio: 3 frases, 260 caracteres, o valor 380) e o limite de frases não a conta */
  assert.ok(AVISO_IA.length <= 130, String(AVISO_IA.length));
});
