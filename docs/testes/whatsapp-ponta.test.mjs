/* O WHATSAPP DE PONTA A PONTA (PR 2a): o responder com o atender DE VERDADE de api/vendas.mjs (banco local com as migrations,
   visitantes com tokens de desenvolvimento e refresh de uso único, IA simulada). Prova que o Request interno passa pelas
   mesmas travas do site e que a conversa continua entre mensagens com o refresh girando. Só o remetente é falso. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { montarLocal } from '../banco-local.mjs';
import { atender } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { criarResponder } from '../../api/_whatsapp/responder.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

let local, deps;
before(async () => {
  local = await montarLocal();
  deps = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'api', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE };
});

function responderDeVerdade() {
  const enviados = [], linhas = [];
  const responder = criarResponder({
    banco: local.rpc, segredo: 'w'.repeat(40), log: (...a) => linhas.push(a.join(' ')), esperar: async () => {},
    criarVisitantes: () => local.auth,
    chamarZero: req => atender(req, {}, 'POST', deps),
    envio: { async enviarTexto(e) { enviados.push(e); } }
  });
  return { responder, enviados, linhas };
}
const msg = (de, texto) => ({ id: 'wamid.' + randomUUID(), de, texto, tipo: 'text', numeroId: '123456789012345', conversaId: 'conv_x', nova: false });

test('duas mensagens pelo Zero de verdade: a 1ª abre visitante e conversa, a 2ª continua a MESMA conversa (refresh de uso único girou)', async () => {
  const { responder, enviados, linhas } = responderDeVerdade();
  const de = '5521988887777';
  await responder(msg(de, 'Tenho um estúdio de pilates e quero um site institucional para agendamentos'));
  await responder(msg(de, 'sim'));
  assert.equal(enviados.length, 2, linhas.join('\n'));
  for (const e of enviados) { assert.equal(typeof e.texto, 'string'); assert.ok(e.texto.trim().length > 0); assert.equal(e.para, de); }
  const conversas = (await local.db.query("select id, turnos from app.conversas where origem_fonte = 'whatsapp'")).rows;
  assert.equal(conversas.length, 1, 'uma conversa só para o número');
  assert.ok(conversas[0].turnos >= 2, 'os dois turnos na mesma conversa');
  const estados = (await local.db.query("select estado, motivo from privado.whatsapp_recebidas")).rows;
  assert.deepEqual(estados, [{ estado: 'respondida', motivo: null }, { estado: 'respondida', motivo: null }], 'resposta de verdade do Zero, não frase de recusa');
  assert.notEqual(enviados[0].texto, enviados[1].texto);
});
test('dois números: duas conversas separadas, cada um com o seu visitante', async () => {
  const { responder, enviados } = responderDeVerdade();
  await responder(msg('5521900001111', 'Quero um site para a minha padaria'));
  await responder(msg('5521900002222', 'Quero um site para o meu escritório de contabilidade'));
  assert.equal(enviados.length, 2);
  const n = (await local.db.query("select count(distinct visitante_id)::int n from privado.whatsapp_contatos where numero in ('5521900001111', '5521900002222')")).rows[0].n;
  assert.equal(n, 2);
});
