/* A ORIGEM DA VISITA sai na retenção (revisão de segurança do #402). Com a contagem ligada, a campanha do link que a Beyon manda
   identifica o negócio: ela sai junto do código da visita e do termo, inclusive na conversa de quem nunca deixou contato, e não
   fica copiada na auditoria. Postgres real (PGlite) com as migrations.  node --test */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { novoBanco } from './_banco.mjs';
import { rpcDe, prepararOrg } from './_entrega.mjs';

let db, rpc;
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
before(async () => { db = await novoBanco(); rpc = rpcDe(db); await prepararOrg(db); });

const ORIGEM = { origem_meio: 'email', origem_fonte: 'previa', campanha: 'k7wq2mzd', termo: 'site para padaria' };
const VAZIA = { campanha: null, termo: null, codigo_visita: null };

async function conversa(codigo, { diasParada, comLead = false }) {
  const visitante = randomUUID();
  await db.query('insert into auth.users (id) values ($1)', [visitante]);
  const id = (await rpc('vendas_iniciar', { org_slug: 'beyon-zero', visitante_id: visitante, ...ORIGEM, codigo_visita: codigo })).conversa_id;
  let lead = null;
  if (comLead) {
    lead = (await um(`insert into app.leads (org_id, nome, email, interesse, status, origem_meio, origem_fonte, campanha, termo, codigo_visita)
      select org_id, 'Ana', 'ana@exemplo.com', 'site', 'em_conversa', 'email', 'previa', campanha, termo, codigo_visita
      from app.conversas where id = $1 returning id`, [id])).id;
    await db.query('update app.conversas set lead_id = $2 where id = $1', [id, lead]);
    await db.exec('alter table app.leads disable trigger carimbar');   /* o carimbo poria updated_at em agora */
    await db.query('update app.leads set updated_at = now() - make_interval(days => $2) where id = $1', [lead, diasParada]);
    await db.exec('alter table app.leads enable trigger carimbar');
  }
  await db.query('update app.conversas set ultima_atividade = now() - make_interval(days => $2) where id = $1', [id, diasParada]);
  return { id, lead };
}
const origemDe = (tabela, id) => um(`select campanha, termo, codigo_visita from app.${tabela} where id = $1`, [id]);

test('12 meses: a campanha sai do contato anonimizado e da conversa dele', async () => {
  const velha = await conversa('HHHHH', { diasParada: 400, comLead: true });
  await rpc('vendas_reter', {});
  assert.deepEqual(await origemDe('leads', velha.lead), VAZIA);
  assert.deepEqual(await origemDe('conversas', velha.id), VAZIA);
});

test('12 meses: conversa sem contato nenhum também perde código, termo e campanha; a recente fica', async () => {
  const velha = await conversa('JJJJJ', { diasParada: 400 });
  const recente = await conversa('KKKKK', { diasParada: 100 });
  await rpc('vendas_reter', {});
  assert.deepEqual(await origemDe('conversas', velha.id), VAZIA);
  assert.deepEqual(await origemDe('conversas', recente.id), { campanha: ORIGEM.campanha, termo: ORIGEM.termo, codigo_visita: 'KKKKK' });
});

test('a auditoria não guarda cópia da campanha', async () => {
  await conversa('MMMMM', { diasParada: 400, comLead: true });
  await rpc('vendas_reter', {});
  const copias = await um(`select count(*)::int as n from app.auditoria a where to_jsonb(a)::text like '%' || $1 || '%'`, [ORIGEM.campanha]);
  assert.equal(copias.n, 0);
});

test('excluir a pedido: o código da visita, o termo e a campanha saem da conversa e do contato; o resto fica', async () => {
  const alvo = await conversa('NNNNN', { diasParada: 1, comLead: true });
  const outra = await conversa('PPPPP', { diasParada: 1 });
  assert.deepEqual(await rpc('vendas_esquecer_visita', { org_slug: 'beyon-zero', codigo: 'NNNNN' }), { registros: 2 });
  assert.deepEqual(await origemDe('conversas', alvo.id), VAZIA);
  assert.deepEqual(await origemDe('leads', alvo.lead), VAZIA);
  assert.equal((await um('select nome from app.leads where id = $1', [alvo.lead])).nome, 'Ana', 'o contato em si tem o seu próprio pedido de exclusão');
  assert.equal((await origemDe('conversas', outra.id)).codigo_visita, 'PPPPP');
  await assert.rejects(rpc('vendas_esquecer_visita', { org_slug: 'beyon-zero', codigo: "' or 1=1" }), /código inválido/);
});

test('excluir a pedido não reinicia o prazo de 12 meses do contato', async () => {
  const velha = await conversa('QQQQQ', { diasParada: 400, comLead: true });
  const antes = (await um('select updated_at::text as t from app.leads where id = $1', [velha.lead])).t;
  await rpc('vendas_esquecer_visita', { org_slug: 'beyon-zero', codigo: 'QQQQQ' });
  assert.equal((await um('select updated_at::text as t from app.leads where id = $1', [velha.lead])).t, antes);
  await rpc('vendas_reter', {});
  assert.equal((await um('select nome from app.leads where id = $1', [velha.lead])).nome, '[apagado]');
});

test('excluir a pedido: contato que só tinha o código da visita não derruba a exclusão', async () => {
  const { id } = await um(`insert into app.leads (org_id, interesse, codigo_visita)
    select id, 'site', 'RRRRR' from app.organizacoes where slug = 'beyon-zero' returning id`);
  assert.deepEqual(await rpc('vendas_esquecer_visita', { org_slug: 'beyon-zero', codigo: 'RRRRR' }), { registros: 1 });
  assert.deepEqual(await um('select nome, codigo_visita from app.leads where id = $1', [id]), { nome: '[apagado]', codigo_visita: null });
});

test('excluir a pedido não toca no contato que já não tinha origem nenhuma', async () => {
  const velha = await conversa('TTTTT', { diasParada: 400, comLead: true });
  await db.exec('alter table app.leads disable trigger user');
  await db.query('update app.leads set codigo_visita = null, termo = null, campanha = null where id = $1', [velha.lead]);
  await db.exec('alter table app.leads enable trigger user');
  const antes = (await um('select updated_at::text as t from app.leads where id = $1', [velha.lead])).t;
  assert.deepEqual(await rpc('vendas_esquecer_visita', { org_slug: 'beyon-zero', codigo: 'TTTTT' }), { registros: 1 });
  assert.equal((await um('select updated_at::text as t from app.leads where id = $1', [velha.lead])).t, antes);
});
