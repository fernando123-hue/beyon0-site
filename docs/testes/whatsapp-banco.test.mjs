/* O WHATSAPP NO BANCO (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o repetido durável (message_id único), a VEZ do
   número (uma mensagem por número de cada vez, com prazo), a sessão do visitante guardada e trocada, o estado final e a
   retenção. Tabelas fechadas: só as funções (service_role). PGlite real.  node --test */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { novoBanco, como, erroDe } from './_banco.mjs';
import { rpcDe } from './_entrega.mjs';
import { executar as rotinas } from '../../api/rotinas.mjs';

let db, rpc;
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
let seq = 0;
const numero = () => '55219' + String(++seq).padStart(8, '0');
before(async () => { db = await novoBanco(); rpc = rpcDe(db); });

test('receber: a 1ª vez é nova; o mesmo message_id de novo não é (vale entre instâncias); conta as últimas 24 h', async () => {
  const id = 'wamid.' + randomUUID();
  const a = await rpc('whatsapp_receber', { message_id: id, numero: numero() });
  const b = await rpc('whatsapp_receber', { message_id: id, numero: numero() });
  assert.equal(a.nova, true);
  assert.equal(b.nova, false);
  assert.ok(Number(b.ultimas_24h) >= 1);
  const linha = await um('select * from privado.whatsapp_recebidas where message_id = $1', [id]);
  assert.equal(linha.estado, 'recebida');
  assert.equal(Object.hasOwn(linha, 'texto'), false, 'o texto da mensagem não fica nesta tabela');
});
test('receber: id ou número fora do formato é recusado (22023)', async () => {
  for (const p of [{}, { message_id: 'a b' }, { message_id: 'x'.repeat(201) }, { message_id: 'ok1', numero: '+5521' }, { message_id: 'ok2', numero: '12' }]) {
    assert.equal((await erroDe(rpc('whatsapp_receber', p))).codigo, '22023', JSON.stringify(p));
  }
});
test('a vez: a 1ª pega e cria o contato vazio; a 2ª, com a 1ª ocupada, não pega; devolver solta e grava a sessão', async () => {
  const n = numero();
  const a = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual(a, { vez: true, visitante_id: null, conversa_id: null, refresh: null });
  assert.deepEqual(await rpc('whatsapp_pegar_vez', { numero: n }), { vez: false }, 'ocupado');
  const vis = randomUUID(), conv = randomUUID();
  assert.deepEqual(await rpc('whatsapp_devolver_vez', { numero: n, visitante_id: vis, conversa_id: conv, refresh: 'r1' }), { ok: true });
  const b = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual(b, { vez: true, visitante_id: vis, conversa_id: conv, refresh: 'r1' });
  await rpc('whatsapp_devolver_vez', { numero: n, refresh: 'r2' });
  const c = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.equal(c.refresh, 'r2', 'o refresh novo substitui; visitante e conversa ficam');
  assert.equal(c.conversa_id, conv);
});
test('a vez vence sozinha (prazo): quem caiu no meio não trava o número para sempre', async () => {
  const n = numero();
  await rpc('whatsapp_pegar_vez', { numero: n, segundos: 10 });
  await db.query("update privado.whatsapp_contatos set ocupado_ate = now() - interval '1 second' where numero = $1", [n]);
  assert.equal((await rpc('whatsapp_pegar_vez', { numero: n })).vez, true);
});
test('devolver com limpar apaga a sessão (refresh recusado = conversa nova na próxima)', async () => {
  const n = numero();
  await rpc('whatsapp_pegar_vez', { numero: n });
  await rpc('whatsapp_devolver_vez', { numero: n, visitante_id: randomUUID(), conversa_id: randomUUID(), refresh: 'r' });
  await rpc('whatsapp_pegar_vez', { numero: n });
  await rpc('whatsapp_devolver_vez', { numero: n, limpar: true });
  assert.deepEqual(await rpc('whatsapp_pegar_vez', { numero: n }), { vez: true, visitante_id: null, conversa_id: null, refresh: null });
});
test('pegar e devolver recusam número e prazo fora do formato (22023)', async () => {
  for (const p of [{}, { numero: '+55' }, { numero: '552199999', segundos: 5 }, { numero: '552199999', segundos: 301 }]) {
    assert.equal((await erroDe(rpc('whatsapp_pegar_vez', p))).codigo, '22023', JSON.stringify(p));
  }
  assert.equal((await erroDe(rpc('whatsapp_devolver_vez', { numero: 'x' }))).codigo, '22023');
  assert.equal((await erroDe(rpc('whatsapp_devolver_vez', { numero: numero(), refresh: 'x'.repeat(2001) }))).codigo, '22023');
});
test('marcar: respondida ou falhou, com motivo curto sem conteúdo; o resto é recusado', async () => {
  const id = 'wamid.' + randomUUID();
  await rpc('whatsapp_receber', { message_id: id });
  assert.deepEqual(await rpc('whatsapp_marcar', { message_id: id, estado: 'falhou', motivo: 'kapso 503' }), { ok: true });
  assert.equal((await um('select estado, motivo from privado.whatsapp_recebidas where message_id = $1', [id])).motivo, 'kapso 503');
  for (const p of [{ message_id: id, estado: 'recebida' }, { message_id: id, estado: 'falhou', motivo: 'Oi, quanto custa?' }]) {
    assert.equal((await erroDe(rpc('whatsapp_marcar', p))).codigo, '22023', JSON.stringify(p));
  }
});
test('retenção: recebidas com mais de 7 dias e contatos parados há mais de 60 dias saem; os outros ficam', async () => {
  const velha = 'wamid.velha-' + randomUUID(), nova = 'wamid.nova-' + randomUUID();
  await rpc('whatsapp_receber', { message_id: velha });
  await rpc('whatsapp_receber', { message_id: nova });
  await db.query("update privado.whatsapp_recebidas set recebida_em = now() - interval '8 days' where message_id = $1", [velha]);
  const parado = numero(), ativo = numero();
  for (const n of [parado, ativo]) { await rpc('whatsapp_pegar_vez', { numero: n }); await rpc('whatsapp_devolver_vez', { numero: n }); }
  await db.query("update privado.whatsapp_contatos set ultima_em = now() - interval '61 days' where numero = $1", [parado]);
  const r = await rpc('rotinas_whatsapp', {});
  assert.ok(r.recebidas_apagadas >= 1 && r.contatos_apagados >= 1);
  assert.equal(await um('select 1 as x from privado.whatsapp_recebidas where message_id = $1', [velha]), undefined);
  assert.ok(await um('select 1 as x from privado.whatsapp_recebidas where message_id = $1', [nova]));
  assert.equal(await um('select 1 as x from privado.whatsapp_contatos where numero = $1', [parado]), undefined);
  assert.ok(await um('select 1 as x from privado.whatsapp_contatos where numero = $1', [ativo]));
});
test('fechado: anon e authenticated não leem as tabelas nem chamam as funções; nem o service_role lê a tabela direto', async () => {
  for (const quem of ['anon', 'authenticated']) {
    for (const f of ['whatsapp_receber', 'whatsapp_pegar_vez', 'whatsapp_devolver_vez', 'whatsapp_marcar', 'rotinas_whatsapp']) {
      assert.ok(await erroDe(como(db, quem, q => q(`select app.${f}('{}'::jsonb)`))), quem + ' ' + f);
    }
  }
  for (const quem of ['anon', 'authenticated', 'service_role']) {
    for (const t of ['privado.whatsapp_contatos', 'privado.whatsapp_recebidas']) {
      assert.ok(await erroDe(como(db, quem, q => q(`select * from ${t}`))), quem + ' ' + t);
    }
  }
});

/* ---- a rotina diária chama a retenção do WhatsApp ---- */
test('rotina diária: chama rotinas_whatsapp, devolve o resultado; se falhar, vira alerta e o resto roda', async () => {
  const env = { CRON_SECRET: 'c'.repeat(40) };
  const pedido = () => new Request('http://x/api/rotinas?acao=diaria', { headers: { authorization: 'Bearer ' + env.CRON_SECRET } });
  const vistos = [], falhas = [];
  const banco = quebra => async (nome, a) => {
    vistos.push(nome);
    if (nome === 'rotinas_whatsapp') { if (quebra) throw Object.assign(new Error('x'), { codigo: 'XX000' }); return { recebidas_apagadas: 2, contatos_apagados: 1 }; }
    if (nome === 'rotinas_conferir') { falhas.push(a.falha); return { alertas: [], avisar: false }; }
    return {};
  };
  const base = { metricas: { ligado: false }, armazem: null };
  const ok = await (await rotinas(pedido(), env, { ...base, banco: banco(false) })).json();
  assert.ok(vistos.includes('rotinas_whatsapp'));
  assert.deepEqual(ok.whatsapp, { recebidas_apagadas: 2, contatos_apagados: 1 });
  vistos.length = 0; falhas.length = 0;
  const ruim = await (await rotinas(pedido(), env, { ...base, banco: banco(true) })).json();
  assert.equal(ruim.ok, false);
  assert.match(falhas[0] || '', /whatsapp/);
  assert.ok(vistos.includes('rotinas_conferir'), 'a conferência da saúde roda mesmo assim');
});
