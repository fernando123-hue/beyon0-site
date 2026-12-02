/* O WHATSAPP NO BANCO (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o repetido durável e a FILA do número
   (message_id único, texto só até responder), os tetos (por número antes do canal), a VEZ com token de posse, a sessão do
   visitante (estados válidos), o estado final e a retenção. Tabelas fechadas: só as funções (service_role). PGlite real. */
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
const id = () => 'wamid.' + randomUUID();
const receber = (extra = {}) => rpc('whatsapp_receber', { message_id: id(), numero: numero(), texto: 'oi', ...extra });
before(async () => { db = await novoBanco(); rpc = rpcDe(db); });

test('receber: guarda com o texto; o mesmo message_id de novo não é nova (vale entre instâncias)', async () => {
  const m = id(), n = numero();
  const a = await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'Quanto custa?' });
  const b = await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'Quanto custa?' });
  assert.equal(a.nova, true); assert.equal(a.barrada, null);
  assert.equal(b.nova, false);
  const linha = await um('select estado, texto from privado.whatsapp_recebidas where message_id = $1', [m]);
  assert.deepEqual(linha, { estado: 'recebida', texto: 'Quanto custa?' });
});
test('receber: id, número, texto ou teto fora do formato é recusado (22023, nunca 22P02)', async () => {
  for (const p of [{}, { message_id: 'a b' }, { message_id: 'x'.repeat(201) }, { message_id: 'ok1', numero: '+5521' }, { message_id: 'ok2', texto: 'x'.repeat(4097) }, { message_id: 'ok3', teto_numero: 'abc' }, { message_id: 'ok4', teto_canal: '-1' }]) {
    assert.equal((await erroDe(rpc('whatsapp_receber', p))).codigo, '22023', JSON.stringify(p).slice(0, 60));
  }
});
test('teto por número ANTES do canal: um número no teto é barrado sem texto e não conta no teto do canal (revisão de segurança, M1)', async () => {
  const n = numero();
  for (let i = 0; i < 3; i++) await receber({ numero: n, teto_numero: 3 });
  const barrada = await receber({ numero: n, teto_numero: 3 });
  assert.deepEqual([barrada.nova, barrada.barrada], [true, 'numero']);
  const linha = await um("select estado, motivo, texto, conta_canal from privado.whatsapp_recebidas where numero = $1 and estado = 'falhou'", [n]);
  assert.deepEqual(linha, { estado: 'falhou', motivo: 'teto do numero', texto: null, conta_canal: false });
  const antes = (await um('select count(*)::int n from privado.whatsapp_recebidas where conta_canal')).n;
  const outro = await receber({ teto_canal: antes + 1 });
  assert.equal(outro.barrada, null, 'o outro número ainda passa: a barrada do 1º não contou no canal');
  assert.equal((await receber({ teto_canal: antes + 1 })).barrada, 'canal', 'agora o canal está no teto');
});
test('a vez: a 1ª pega (com posse) e cria o contato; a 2ª não pega; devolver só com a posse certa', async () => {
  const n = numero();
  const a = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.equal(a.vez, true); assert.match(a.posse, /^[0-9a-f-]{36}$/);
  assert.deepEqual([a.visitante_id, a.conversa_id, a.refresh], [null, null, null]);
  assert.deepEqual(await rpc('whatsapp_pegar_vez', { numero: n }), { vez: false });
  assert.deepEqual(await rpc('whatsapp_devolver_vez', { numero: n, posse: randomUUID() }), { ok: false }, 'posse errada não solta');
  assert.deepEqual(await rpc('whatsapp_pegar_vez', { numero: n }), { vez: false }, 'continua ocupado');
  const vis = randomUUID(), conv = randomUUID();
  assert.deepEqual(await rpc('whatsapp_devolver_vez', { numero: n, posse: a.posse, visitante_id: vis, conversa_id: conv, refresh: 'r1' }), { ok: true });
  const b = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual([b.vez, b.visitante_id, b.conversa_id, b.refresh], [true, vis, conv, 'r1']);
  assert.notEqual(b.posse, a.posse);
  assert.deepEqual(await rpc('whatsapp_devolver_vez', { numero: n, posse: a.posse }), { ok: false }, 'a posse velha (de quem passou do prazo) não mexe mais');
  await rpc('whatsapp_devolver_vez', { numero: n, posse: b.posse });
});
test('sessão: nada, visitante+refresh (a conversa não abriu) ou os três; estado misto é recusado (22023)', async () => {
  const n = numero();
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  for (const p of [{ refresh: 'r' }, { visitante_id: randomUUID() }, { conversa_id: randomUUID() }, { conversa_id: randomUUID(), refresh: 'r' }, { visitante_id: 'nao-uuid', refresh: 'r' }]) {
    assert.equal((await erroDe(rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse, ...p }))).codigo, '22023', JSON.stringify(p));
  }
  const vis = randomUUID();
  assert.deepEqual(await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse, visitante_id: vis, refresh: 'r' }), { ok: true });
  const w = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual([w.visitante_id, w.conversa_id, w.refresh], [vis, null, 'r'], 'o visitante criado não se perde sem a conversa');
  await rpc('whatsapp_devolver_vez', { numero: n, posse: w.posse, limpar: true });
  const x = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual([x.visitante_id, x.conversa_id, x.refresh], [null, null, null], 'limpar apaga a sessão');
  await rpc('whatsapp_devolver_vez', { numero: n, posse: x.posse });
});
test('a vez vence sozinha (prazo): quem foi cortado no meio não trava o número', async () => {
  const n = numero();
  await rpc('whatsapp_pegar_vez', { numero: n, segundos: 10 });
  await db.query("update privado.whatsapp_contatos set ocupado_ate = now() - interval '1 second' where numero = $1", [n]);
  assert.equal((await rpc('whatsapp_pegar_vez', { numero: n })).vez, true);
});
test('pendentes: só para quem tem a vez, em ordem, só as recebidas com o número; responder apaga o texto', async () => {
  const n = numero();
  const ids = [id(), id(), id()];
  for (const [i, m] of ids.entries()) await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'parte ' + i });
  await db.query("update privado.whatsapp_recebidas set recebida_em = now() - make_interval(secs => 10 - $2::int) where message_id = $1", [ids[0], 0]);
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual(await rpc('whatsapp_pendentes', { numero: n, posse: randomUUID() }), { ok: false, itens: [] }, 'sem a posse, nada');
  const p = await rpc('whatsapp_pendentes', { numero: n, posse: v.posse });
  assert.equal(p.ok, true);
  assert.deepEqual(p.itens.map(x => x.texto).sort(), ['parte 0', 'parte 1', 'parte 2']);
  assert.equal(p.itens[0].message_id, ids[0], 'a mais antiga primeiro');
  assert.deepEqual(await rpc('whatsapp_marcar', { ids: ids.slice(0, 2), estado: 'respondida' }), { ok: true, marcadas: 2 });
  assert.deepEqual((await rpc('whatsapp_pendentes', { numero: n, posse: v.posse })).itens.map(x => x.message_id), [ids[2]]);
  assert.equal((await um('select texto from privado.whatsapp_recebidas where message_id = $1', [ids[0]])).texto, null, 'o texto sai depois de respondida');
  await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse });
});
test('tomar: só quem tem a vez, só as recebidas do número; a tomada sai das pendentes e só vale a marca de quem a tomou (revisões, rodada 2)', async () => {
  const n = numero(), outroNumero = numero();
  const ids = [id(), id()], deOutro = id();
  for (const m of ids) await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'oi' });
  await rpc('whatsapp_receber', { message_id: deOutro, numero: outroNumero, texto: 'oi' });
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual(await rpc('whatsapp_tomar', { numero: n, posse: randomUUID(), ids }), { ok: false, ids: [] }, 'sem a posse, nada');
  const t = await rpc('whatsapp_tomar', { numero: n, posse: v.posse, ids: [ids[0], deOutro] });
  assert.deepEqual(t, { ok: true, ids: [ids[0]] }, 'a do outro número não é tomada');
  assert.deepEqual((await rpc('whatsapp_tomar', { numero: n, posse: v.posse, ids: [ids[0]] })).ids, [], 'tomada não é tomada de novo');
  assert.deepEqual((await rpc('whatsapp_pendentes', { numero: n, posse: v.posse })).itens.map(x => x.message_id), [ids[1]]);
  assert.deepEqual(await rpc('whatsapp_marcar', { ids: [ids[0]], estado: 'falhou', motivo: 'sem vez', so_pendente: true }), { ok: false, marcadas: 0 }, 'quem desiste não mexe na que está sendo respondida');
  assert.deepEqual(await rpc('whatsapp_marcar', { ids: [ids[0]], estado: 'respondida' }), { ok: true, marcadas: 1 });
  assert.deepEqual(await rpc('whatsapp_marcar', { ids: [ids[0]], estado: 'falhou', motivo: 'envio 503' }), { ok: false, marcadas: 0 }, 'respondida não volta a falhou');
  for (const p of [{ numero: n, posse: v.posse }, { numero: n, posse: v.posse, ids: [] }, { numero: n, posse: v.posse, ids: ['a b'] }, { numero: n, posse: v.posse, ids: [null] }, { numero: '+55', posse: v.posse, ids }]) {
    assert.equal((await erroDe(rpc('whatsapp_tomar', p))).codigo, '22023', JSON.stringify(p).slice(0, 60));
  }
  await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse });
});
test('tomada órfã (quem tomou foi cortado e a vez venceu): a próxima vez a devolve à fila; devolver a vez fecha as próprias tomadas sem marca (rodada 3)', async () => {
  const n = numero(), m = id(), sem = id();
  await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'cortada' });
  await rpc('whatsapp_receber', { message_id: sem, numero: n, texto: 'sem marca' });
  const a = await rpc('whatsapp_pegar_vez', { numero: n });
  await rpc('whatsapp_tomar', { numero: n, posse: a.posse, ids: [m] });
  await db.query("update privado.whatsapp_contatos set ocupado_ate = now() - interval '1 second' where numero = $1", [n]);
  const b = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual((await rpc('whatsapp_pendentes', { numero: n, posse: b.posse })).itens.map(x => x.texto).sort(), ['cortada', 'sem marca']);
  await rpc('whatsapp_tomar', { numero: n, posse: b.posse, ids: [m, sem] });
  await rpc('whatsapp_marcar', { ids: [m], estado: 'respondida' });
  await rpc('whatsapp_devolver_vez', { numero: n, posse: b.posse });
  assert.deepEqual(await um('select estado, motivo, texto from privado.whatsapp_recebidas where message_id = $1', [sem]), { estado: 'falhou', motivo: 'sem marca', texto: null });
  assert.equal((await um('select estado from privado.whatsapp_recebidas where message_id = $1', [m])).estado, 'respondida');
});
test('pendentes: as sem texto não entram (20 delas não escondem a nova)', async () => {
  const n = numero();
  for (let i = 0; i < 20; i++) await rpc('whatsapp_receber', { message_id: id(), numero: n });
  const m = id();
  await rpc('whatsapp_receber', { message_id: m, numero: n, texto: 'oi' });
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  assert.deepEqual((await rpc('whatsapp_pendentes', { numero: n, posse: v.posse })).itens.map(x => x.message_id), [m]);
  await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse });
});
test('pegar e devolver recusam número, prazo e posse fora do formato (22023)', async () => {
  for (const p of [{}, { numero: '+55' }, { numero: '552199999', segundos: 5 }, { numero: '552199999', segundos: 301 }, { numero: '552199999', segundos: '10.5' }]) {
    assert.equal((await erroDe(rpc('whatsapp_pegar_vez', p))).codigo, '22023', JSON.stringify(p));
  }
  for (const p of [{ numero: 'x', posse: randomUUID() }, { numero: numero() }, { numero: numero(), posse: 'abc' }, { numero: numero(), posse: randomUUID(), visitante_id: randomUUID(), refresh: 'x'.repeat(2001) }]) {
    assert.equal((await erroDe(rpc('whatsapp_devolver_vez', p))).codigo, '22023', JSON.stringify(p).slice(0, 60));
  }
});
test('marcar: lista de ids, respondida/falhou/ignorada, motivo curto sem conteúdo; estado nulo ou lista ruim é recusado', async () => {
  const m = id();
  await rpc('whatsapp_receber', { message_id: m });
  assert.deepEqual(await rpc('whatsapp_marcar', { ids: [m], estado: 'falhou', motivo: 'envio 503' }), { ok: true, marcadas: 1 });
  assert.equal((await um('select motivo from privado.whatsapp_recebidas where message_id = $1', [m])).motivo, 'envio 503');
  for (const p of [{ ids: [m] }, { ids: [m], estado: 'recebida' }, { ids: [m], estado: 'falhou', motivo: 'Oi, quanto custa?' }, { ids: [], estado: 'respondida' }, { ids: m, estado: 'respondida' }, { ids: ['a b'], estado: 'respondida' }, { ids: [null], estado: 'respondida' }, { ids: Array.from({ length: 21 }, id), estado: 'respondida' }]) {
    assert.equal((await erroDe(rpc('whatsapp_marcar', p))).codigo, '22023', JSON.stringify(p).slice(0, 60));
  }
});
test('retenção e recolhimento: pendente com mais de 1 h vira falhou sem texto; recebidas 7 dias e contatos 60 dias saem', async () => {
  const pendente = id(), velha = id(), nova = id(), tomada = id();
  for (const m of [pendente, velha, nova, tomada]) await rpc('whatsapp_receber', { message_id: m, texto: 'oi' });
  await db.query("update privado.whatsapp_recebidas set recebida_em = now() - interval '2 hours' where message_id = $1", [pendente]);
  await db.query("update privado.whatsapp_recebidas set recebida_em = now() - interval '2 hours', estado = 'tratando' where message_id = $1", [tomada]);
  await db.query("update privado.whatsapp_recebidas set recebida_em = now() - interval '8 days' where message_id = $1", [velha]);
  const parado = numero(), ativo = numero();
  for (const n of [parado, ativo]) { const v = await rpc('whatsapp_pegar_vez', { numero: n }); await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse }); }
  await db.query("update privado.whatsapp_contatos set ultima_em = now() - interval '61 days' where numero = $1", [parado]);
  const r = await rpc('rotinas_whatsapp', {});
  assert.ok(r.pendentes_recolhidas >= 1 && r.recebidas_apagadas >= 1 && r.contatos_apagados >= 1, JSON.stringify(r));
  assert.deepEqual(await um('select estado, motivo, texto from privado.whatsapp_recebidas where message_id = $1', [pendente]), { estado: 'falhou', motivo: 'sem resposta', texto: null });
  assert.deepEqual(await um('select estado, motivo, texto from privado.whatsapp_recebidas where message_id = $1', [tomada]), { estado: 'falhou', motivo: 'sem resposta', texto: null }, 'a tomada por quem foi cortado também sai');
  assert.equal(await um('select 1 as x from privado.whatsapp_recebidas where message_id = $1', [velha]), undefined);
  assert.ok(await um('select 1 as x from privado.whatsapp_recebidas where message_id = $1', [nova]));
  assert.equal(await um('select 1 as x from privado.whatsapp_contatos where numero = $1', [parado]), undefined);
  assert.ok(await um('select 1 as x from privado.whatsapp_contatos where numero = $1', [ativo]));
});
test('fechado: anon e authenticated não leem as tabelas nem chamam as funções; nem o service_role lê a tabela direto', async () => {
  for (const quem of ['anon', 'authenticated']) {
    for (const f of ['whatsapp_receber', 'whatsapp_pegar_vez', 'whatsapp_pendentes', 'whatsapp_tomar', 'whatsapp_devolver_vez', 'whatsapp_marcar', 'rotinas_whatsapp']) {
      assert.ok(await erroDe(como(db, quem, q => q(`select app.${f}('{}'::jsonb)`))), quem + ' ' + f);
    }
  }
  for (const quem of ['anon', 'authenticated', 'service_role']) {
    for (const t of ['privado.whatsapp_contatos', 'privado.whatsapp_recebidas']) {
      assert.ok(await erroDe(como(db, quem, q => q(`select * from ${t}`))), quem + ' ' + t);
    }
    assert.ok(await erroDe(como(db, quem, q => q("select privado.whatsapp_uuid('x')"))), quem + ' whatsapp_uuid');
    assert.ok(await erroDe(como(db, quem, q => q(`select privado.whatsapp_ids('["a"]'::jsonb)`))), quem + ' whatsapp_ids');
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
