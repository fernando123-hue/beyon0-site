/* A ENTREGA no banco (PR 3b-2; spec §2): nasce com a entrada paga (gatilho), nunca derruba o pagamento, só anda pelas
   transições da tabela, o estado traz o que a tela precisa, a retomada passa a valer em em_producao, e o backend
   (service_role) não escreve nas tabelas por fora das funções.  Postgres real (PGlite) com as migrations. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, como, erroDe } from './_banco.mjs';
import { rpcDe, prepararOrg, conversaComEntradaPaga } from './_entrega.mjs';
import { entregaEm, forcarEntrega } from './_previa.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { enviarAvisos, criarEnviador, avisosLigados, avisosHabilitados, montarAviso, linkDaRetomada } from '../../api/_entrega/avisos-automaticos.mjs';
import { SemOrcamento } from '../../api/_orcamento.mjs';

let db, rpc;
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
before(async () => { db = await novoBanco(); rpc = rpcDe(db); await prepararOrg(db); });

test('o sinal pago cria a entrega no passo "material" (prazo da proposta, entrada em UTC); o material nasce em rascunho', async () => {
  const c = await conversaComEntradaPaga(db, { prazo: 8 });
  assert.equal(c.aplicado.aplicado, 'aprovada');
  const e = await um('select * from app.entregas where conversa_id = $1', [c.conversa_id]);
  assert.equal(e.passo, 'material'); assert.equal(e.prazo_dias, 8); assert.equal(e.proposta_id, c.proposta); assert.equal(e.entrega_ate, null);
  assert.match(e.prazo.entrada_em, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'o instante fica em UTC; o -04:00 é posto no JS (isoNoFuso)');
  const m = await um('select * from app.materiais where entrega_id = $1', [e.id]);
  assert.deepEqual([m.status, m.dados, m.negocio, m.autorizacao], ['rascunho', {}, {}, {}]);
  assert.equal((await um("select count(*)::int n from app.eventos_funil where conversa_id = $1 and tipo = 'entrega_criada'", [c.conversa_id])).n, 1);
});

test('o gatilho nunca derruba o pagamento: com a criação quebrada o sinal fica pago, e a leitura do estado conserta', async () => {
  const c = await conversaComEntradaPaga(db, { antesDePagar: () => db.exec('alter table app.entregas rename to entregas_tmp') });
  await db.exec('alter table app.entregas_tmp rename to entregas');
  assert.equal(c.aplicado.aplicado, 'aprovada', 'o pagamento passou');
  assert.equal((await um("select p.status from app.pagamentos p join app.propostas pr on pr.id = p.proposta_id where pr.id = $1 and p.parcela = 'sinal'", [c.proposta])).status, 'pago');
  assert.equal((await um('select count(*)::int n from app.entregas where conversa_id = $1', [c.conversa_id])).n, 0, 'sem entrega ainda');
  /* B3 (revisão): o erro também fica na trilha de auditoria, que é onde o dono o vê (pagamentos_atencao) */
  const aud = await um("select a.evento, a.origem, a.detalhe from app.pagamentos_auditoria a join app.pagamentos p on p.id = a.pagamento_id where p.proposta_id = $1 and a.evento = 'project.error'", [c.proposta]);
  assert.ok(aud, 'project.error gravado em pagamentos_auditoria');
  assert.match(aud.detalhe.motivo, /entrega não criada/);
  const est = await rpc('vendas_estado', { conversa_id: c.conversa_id, visitante_id: c.visitante_id });
  assert.equal(est.entrega.passo, 'material', 'a leitura do estado criou a entrega');
  await rpc('vendas_estado', { conversa_id: c.conversa_id, visitante_id: c.visitante_id });
  assert.equal((await um('select count(*)::int n from app.entregas where conversa_id = $1', [c.conversa_id])).n, 1, 'idempotente');
});

test('uma entrega por proposta; e o aviso de pagamento repetido não cria outra', async () => {
  const c = await conversaComEntradaPaga(db);
  await db.query('select privado.criar_entrega($1)', [c.proposta]);
  assert.equal((await um('select count(*)::int n from app.entregas where proposta_id = $1', [c.proposta])).n, 1);
  assert.equal((await um('select count(*)::int n from app.materiais m join app.entregas e on e.id = m.entrega_id where e.proposta_id = $1', [c.proposta])).n, 1);
});

test('o passo só anda pelas transições da tabela: material → producao sim; material → previa, não', async () => {
  const c = await conversaComEntradaPaga(db);
  const erro = await erroDe(db.query("update app.entregas set passo = 'previa' where conversa_id = $1", [c.conversa_id]));
  assert.equal(erro && erro.codigo, '55000');
  assert.equal((await um('select passo from app.entregas where conversa_id = $1', [c.conversa_id])).passo, 'material');
  await db.query("update app.entregas set passo = 'producao' where conversa_id = $1", [c.conversa_id]);
  assert.equal((await um('select passo from app.entregas where conversa_id = $1', [c.conversa_id])).passo, 'producao');
  assert.equal((await erroDe(db.query("update app.entregas set passo = 'material' where conversa_id = $1", [c.conversa_id]))).codigo, '55000', 'não volta');
});

test('o estado traz a entrega: passo, percentuais da proposta, material em rascunho; outro visitante não vê (P0002)', async () => {
  const c = await conversaComEntradaPaga(db, { total: 3000, sinal: 1200 });
  const est = await rpc('vendas_estado', { conversa_id: c.conversa_id, visitante_id: c.visitante_id });
  assert.equal(est.entrega.passo, 'material');
  assert.deepEqual(est.entrega.percentuais, { entrada: 40, restante: 60 });
  assert.equal(est.entrega.material.status, 'rascunho');
  assert.deepEqual(est.entrega.material.arquivos, []);
  assert.equal(est.entrega.link_pedido, false);
  assert.match(est.entrega.entrada_paga_em, /Z$/);
  assert.ok(est.entrega.material.updated_at, 'a versão do material (a corrida do envio)');
  const outro = randomUUID(); await db.query('insert into auth.users (id) values ($1)', [outro]);
  assert.equal((await erroDe(rpc('vendas_estado', { conversa_id: c.conversa_id, visitante_id: outro }))).codigo, 'P0002');
  const antes = await conversaComEntradaPaga(db, { semPagar: true });
  const sem = await rpc('vendas_estado', { conversa_id: antes.conversa_id, visitante_id: antes.visitante_id });
  assert.equal(sem.entrega, null, 'sem entrada paga, sem entrega');
});

test('a retomada passa a valer em em_producao (e continua recusada no pagamento)', async () => {
  const c = await conversaComEntradaPaga(db);
  const hash = createHash('sha256').update('codigo-' + c.conversa_id).digest('hex');
  const r = await rpc('vendas_criar_retomada', { org_slug: 'beyon-zero', conversa_id: c.conversa_id, codigo_hash: hash, dias: 7 });
  assert.ok(r.expira_em, 'o aviso da D1 pode levar o link de retomada depois da entrada');
  const pre = await conversaComEntradaPaga(db, { semPagar: true });
  const erro = await erroDe(rpc('vendas_criar_retomada', { org_slug: 'beyon-zero', conversa_id: pre.conversa_id, codigo_hash: createHash('sha256').update('x' + pre.conversa_id).digest('hex'), dias: 7 }));
  assert.equal(erro && erro.codigo, '55000', 'no pagamento, o Pix está no aparelho de quem pagou e não muda de dono por link');
});

test('o backend (service_role) não escreve nas tabelas da entrega por fora das funções', async () => {
  const c = await conversaComEntradaPaga(db);
  for (const sql of ["update app.entregas set passo = 'producao'", "update app.materiais set status = 'enviado'", "delete from app.material_arquivos", "insert into app.links_pedido (org_id, conversa_id, codigo_hash, valido_ate) values (gen_random_uuid(), gen_random_uuid(), repeat('a', 64), now())"]) {
    const e = await erroDe(como(db, 'service_role', q => q(sql)));
    assert.equal(e && e.codigo, '42501', sql);
  }
  assert.ok(c);
});


/* ==========================================================================
   OS AVISOS AUTOMÁTICOS no banco (docs/superpowers/specs/2026-12-02-avisos-automaticos-design.md, saída A; migration 20261204120000).
   O cliente informa o e-mail dos avisos; o envio é RESERVADO antes (só quem reserva envia), só vale para o que a fila do painel já
   considera devido, e o resultado registra o aviso pelo mesmo caminho do dono. Três falhas seguidas param a insistência.
   ========================================================================== */
const ORG_SLUG = 'beyon-zero';
const reservarAviso = (c, momento) => rpc('vendas_aviso_reservar', { org_slug: ORG_SLUG, conversa_id: c.conversa_id, momento });
const resultadoAviso = async (c, momento, enviado, extra = {}) => rpc('vendas_aviso_resultado', { org_slug: ORG_SLUG, conversa_id: c.conversa_id, momento, enviado, desde: (await envioDe(c, momento))?.desde, ...extra });
const salvarEmailAviso = (c, email) => rpc('vendas_aviso_email_salvar', { conversa_id: c.conversa_id, visitante_id: c.visitante_id, email });
const envioDe = (c, momento) => um('select * from app.avisos_envios where conversa_id = $1 and momento = $2', [c.conversa_id, momento]);
const entregaDe = c => um('select * from app.entregas where conversa_id = $1', [c.conversa_id]);

test('avisos: o e-mail do cliente vai minúsculo, só válido, só do dono da conversa, e o cliente pode tirá-lo', async () => {
  const c = await entregaEm(db, 'material');
  assert.deepEqual(await salvarEmailAviso(c, '  Ana.Souza@Empresa.COM.br '), { ok: true, tem: true });
  assert.equal((await entregaDe(c)).aviso_email, 'ana.souza@empresa.com.br');
  for (const ruim of ['sem-arroba', 'a@b.com\r\nBcc: x@y.com', 'a<b@x.com', 'a@x.com,b@y.com', 'a'.repeat(65) + '@b.com', 'á@x.com']) {
    assert.equal((await erroDe(salvarEmailAviso(c, ruim)))?.codigo, '22023', JSON.stringify(ruim));
  }
  assert.equal((await entregaDe(c)).aviso_email, 'ana.souza@empresa.com.br', 'o recusado não mexe no guardado');
  const outro = randomUUID();
  await db.query('insert into auth.users (id) values ($1)', [outro]);
  assert.equal((await erroDe(rpc('vendas_aviso_email_salvar', { conversa_id: c.conversa_id, visitante_id: outro, email: 'x@y.com' })))?.codigo, 'P0002', 'outro visitante');
  assert.deepEqual(await salvarEmailAviso(c, null), { ok: true, tem: false });
  const e = await entregaDe(c);
  assert.equal(e.aviso_email, null); assert.equal(e.aviso_email_em, null);
  for (const passo of ['concluida', 'encerrada']) {
    await forcarEntrega(db, c, { passo });
    assert.equal((await erroDe(salvarEmailAviso(c, 'a@b.com')))?.codigo, '55000', 'passo ' + passo + ' não aceita mais');
  }
});

test('avisos: reservar exige e-mail e aviso devido pela fila do painel, e só um reserva', async () => {
  const c = await entregaEm(db, 'previa');
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'sem_email');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'nao_devido', 'sem o aviso pendente na fila, nada sai');
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  const r = await reservarAviso(c, 'previa');
  assert.equal(r.ok, true);
  assert.equal(r.email, 'cliente@empresa.com.br');
  assert.match(r.codigo, /^BZ-[A-Z0-9]{5}$/);
  assert.equal(r.passo, 'previa');
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'reservado', 'a segunda chamada (a rotina junto do evento) não reserva');
  assert.equal((await erroDe(reservarAviso(c, 'qualquer')))?.codigo, '22023', 'momento fora da lista');
  assert.equal((await rpc('vendas_aviso_reservar', { org_slug: ORG_SLUG, conversa_id: randomUUID(), momento: 'previa' })).motivo, 'sem_entrega');
});

test('avisos: enviado registra o aviso pelo caminho do dono e a fila para de oferecê-lo', async () => {
  const c = await entregaEm(db, 'previa');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  assert.equal((await reservarAviso(c, 'previa')).ok, true);
  const r = await resultadoAviso(c, 'previa', true);
  assert.equal(r.ok, true); assert.equal(r.registro.ok, true);
  assert.equal((await entregaDe(c)).aviso_previa_desde, null, 'o registro do dono limpou o aviso pendente');
  assert.ok((await envioDe(c, 'previa')).enviado_em);
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'nao_devido');
  assert.equal((await resultadoAviso(c, 'previa', true)).motivo, 'sem_reserva', 'o resultado repetido não faz nada');
  assert.equal((await erroDe(rpc('vendas_aviso_resultado', { org_slug: ORG_SLUG, conversa_id: c.conversa_id, momento: 'previa', enviado: 'sim' })))?.codigo, '22023');
});

test('avisos: só saem sozinhos os que não abrem relógio contra o cliente; o resto fica no painel (manual)', async () => {
  const c = await entregaEm(db, 'no_ar');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  await forcarEntrega(db, c, { aviso_no_ar_desde: new Date().toISOString() });
  assert.equal((await reservarAviso(c, 'no_ar')).motivo, 'manual', 'o "no ar" da entrega antiga abre os 3 dias do restante: é do dono');
  await forcarEntrega(db, c, { aviso_no_ar_feito_em: new Date(Date.now() - 2.5 * 864e5).toISOString() });
  assert.equal((await reservarAviso(c, 'restante_lembrete_1')).motivo, 'manual', 'lembrete do restante: do dono');
  assert.equal((await rpc('rotinas_avisos_devidos', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === c.conversa_id), false, 'nem entra na fila da rotina');
  const nova = await entregaEm(db, 'concluida');
  await db.query("update app.entregas set aviso_email = 'nova@empresa.com.br', aviso_email_em = now() where conversa_id = $1", [nova.conversa_id]);   /* (informado quando o pedido estava aberto) */
  await forcarEntrega(db, nova, { aviso_no_ar_desde: new Date().toISOString(), site_url: 'https://clinicasol.com.br', no_ar_em: new Date().toISOString() });
  const r = await reservarAviso(nova, 'no_ar');
  assert.equal(r.ok, true, 'o "no ar" da ordem nova (restante já pago) sai sozinho');
  assert.equal((await resultadoAviso(nova, 'no_ar', true)).registro.ok, true);
  assert.equal((await entregaDe(nova)).aviso_no_ar_feito_em == null, true, 'e não abre contagem nenhuma');
  const apagar = await entregaEm(db, 'material');
  await salvarEmailAviso(apagar, 'a@empresa.com.br');
  assert.equal((await reservarAviso(apagar, 'material_apagar')).motivo, 'manual', 'apagar o material: do dono');
});
test('avisos: o envio que falhou libera a reserva e, depois de 3 falhas seguidas, o aviso fica só na fila do painel', async () => {
  const c = await entregaEm(db, 'previa');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  for (let i = 1; i <= 3; i++) {
    assert.equal((await reservarAviso(c, 'previa')).ok, true, 'tentativa ' + i);
    assert.deepEqual(await resultadoAviso(c, 'previa', false), { ok: true });
    const x = await envioDe(c, 'previa');
    assert.equal(x.falhas, i); assert.equal(x.reservado_ate, null); assert.equal(x.enviado_em, null);
  }
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'reservado', 'a 4ª não insiste');
  assert.ok((await entregaDe(c)).aviso_previa_desde, 'o aviso continua pendente para o dono mandar à mão');
});

test('avisos: reserva vencida sem resultado gravado conta como INCERTA e para (nada de envio repetido); outra ocorrência recomeça', async () => {
  const c = await entregaEm(db, 'previa');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  assert.equal((await reservarAviso(c, 'previa')).ok, true);
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'reservado', 'dentro da hora');
  await db.query("update app.avisos_envios set reservado_ate = now() - interval '1 minute' where conversa_id = $1", [c.conversa_id]);
  assert.equal((await rpc('rotinas_avisos_devidos', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === c.conversa_id), false, 'a fila não oferece');
  assert.equal((await reservarAviso(c, 'previa')).motivo, 'reservado', 'o resultado se perdeu: o e-mail pode ter saído');
  const e = await envioDe(c, 'previa'); assert.equal(e.falhas, 3); assert.equal(e.reservado_ate, null);
  await forcarEntrega(db, c, { aviso_previa_desde: new Date(Date.now() + 5000).toISOString() });
  assert.equal((await reservarAviso(c, 'previa')).ok, true, 'uma prévia nova é outra ocorrência');
});
test('avisos: o e-mail sai do banco 30 dias depois de concluído ou encerrado, e só então', async () => {
  const velha = await entregaEm(db, 'concluida'), recente = await entregaEm(db, 'concluida'), aberta = await entregaEm(db, 'previa');
  for (const c of [velha, recente, aberta]) await db.query("update app.entregas set aviso_email = 'a@b.com', aviso_email_em = now() where conversa_id = $1", [c.conversa_id]);
  await db.query("update app.entregas set updated_at = now() - interval '31 days' where conversa_id in ($1, $2)", [velha.conversa_id, aberta.conversa_id]);
  const r = await rpc('rotinas_avisos_reter', {});
  assert.equal(r.ok, true); assert.ok(r.apagados >= 1);
  assert.equal((await entregaDe(velha)).aviso_email, null);
  assert.equal((await entregaDe(recente)).aviso_email, 'a@b.com', 'concluída há pouco fica');
  assert.equal((await entregaDe(aberta)).aviso_email, 'a@b.com', 'pedido aberto nunca perde o e-mail por idade');
  /* suspenso e nunca retomado: 90 dias (a promessa não pode depender de o pedido chegar a "concluída") */
  const suspensa = await entregaEm(db, 'suspensa'), suspensaRecente = await entregaEm(db, 'suspensa');
  for (const c of [suspensa, suspensaRecente]) await db.query("update app.entregas set aviso_email = 'a@b.com', aviso_email_em = now() where conversa_id = $1", [c.conversa_id]);
  await db.query("update app.entregas set updated_at = now() - interval '91 days' where conversa_id = $1", [suspensa.conversa_id]);
  await rpc('rotinas_avisos_reter', {});
  assert.equal((await entregaDe(suspensa)).aviso_email, null);
  assert.equal((await entregaDe(suspensaRecente)).aviso_email, 'a@b.com');
  /* o teto: pedido aberto sem nenhuma atividade há 12 meses */
  const velhaAberta = await entregaEm(db, 'material'), quase = await entregaEm(db, 'material');
  for (const c of [velhaAberta, quase]) await db.query("update app.entregas set aviso_email = 'a@b.com', aviso_email_em = now() where conversa_id = $1", [c.conversa_id]);
  await db.query("update app.entregas set updated_at = now() - interval '13 months', aviso_email_em = now() - interval '13 months' where conversa_id = $1", [velhaAberta.conversa_id]);
  const velhaMasEmailNovo = await entregaEm(db, 'material');
  await db.query("update app.entregas set aviso_email = 'a@b.com', aviso_email_em = now(), updated_at = now() - interval '13 months' where conversa_id = $1", [velhaMasEmailNovo.conversa_id]);
  await db.query("update app.entregas set updated_at = now() - interval '11 months' where conversa_id = $1", [quase.conversa_id]);
  await rpc('rotinas_avisos_reter', {});
  assert.equal((await entregaDe(velhaAberta)).aviso_email, null); assert.equal((await entregaDe(quase)).aviso_email, 'a@b.com');
  assert.equal((await entregaDe(velhaMasEmailNovo)).aviso_email, 'a@b.com', 'e-mail informado agora em pedido antigo não é apagado no dia seguinte');
});

test('avisos: um resultado atrasado (outra ocorrência) não fecha a reserva da prévia nova', async () => {
  const c = await entregaEm(db, 'previa');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  const v1 = new Date(Date.now() - 60000).toISOString();
  await forcarEntrega(db, c, { aviso_previa_desde: v1 });
  const r1 = await reservarAviso(c, 'previa'); assert.equal(r1.ok, true);
  await db.query("update app.avisos_envios set reservado_ate = now() - interval '1 minute' where conversa_id = $1", [c.conversa_id]);   /* (a 1ª reserva venceu; o Resend estava lento) */
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  const r2 = await reservarAviso(c, 'previa'); assert.equal(r2.ok, true); assert.notEqual(r2.desde, r1.desde);
  await rpc('vendas_aviso_resultado', { org_slug: ORG_SLUG, conversa_id: c.conversa_id, momento: 'previa', enviado: true, desde: r1.desde });   /* o resultado atrasado da 1ª */
  const e = await envioDe(c, 'previa');
  assert.equal(e.enviado_em, null, 'a reserva da prévia nova continua aberta'); assert.ok(e.reservado_ate);
  await resultadoAviso(c, 'previa', true);
  assert.ok((await envioDe(c, 'previa')).enviado_em);
});

test('avisos: tirar o e-mail vale em qualquer passo (suspenso, concluído, bloqueado); informar só em pedido aberto; trocar ou tirar apaga os links não usados', async () => {
  const c = await entregaEm(db, 'previa');
  await salvarEmailAviso(c, 'cliente@empresa.com.br');
  await rpc('vendas_criar_retomada', { org_slug: ORG_SLUG, conversa_id: c.conversa_id, codigo_hash: createHash('sha256').update('abc').digest('hex'), dias: 7 });
  const links = () => um('select count(*)::int n from app.retomadas where conversa_id = $1 and usada_em is null', [c.conversa_id]);
  assert.equal((await links()).n, 1);
  assert.equal((await salvarEmailAviso(c, 'cliente@empresa.com.br')).ok, true);
  assert.equal((await links()).n, 1, 'o mesmo e-mail de novo não apaga o link');
  assert.equal((await salvarEmailAviso(c, 'outro@empresa.com.br')).ok, true);
  assert.equal((await links()).n, 0, 'trocar o e-mail apaga o link que pode ter ido ao endereço antigo');
  await forcarEntrega(db, c, { passo: 'concluida' });
  assert.equal((await erroDe(salvarEmailAviso(c, 'novo@empresa.com.br')))?.codigo, '55000', 'informar um e-mail novo: só em pedido aberto');
  const r = await salvarEmailAviso(c, null);
  assert.deepEqual([r.ok, r.tem], [true, false]);
  assert.equal((await entregaDe(c)).aviso_email, null, 'tirar vale mesmo com o pedido concluído');
  const outro = { ...c, visitante_id: randomUUID() };
  assert.equal((await erroDe(salvarEmailAviso(outro, null)))?.codigo, 'P0002', 'só o dono da conversa tira');
});

test('avisos: só o service_role executa as funções e a tabela de reservas é fechada', async () => {
  for (const papel of ['anon', 'authenticated']) {
    for (const [f, p] of [['vendas_aviso_email_salvar', { conversa_id: randomUUID(), visitante_id: randomUUID(), email: 'a@b.com' }],
      ['vendas_aviso_reservar', { org_slug: ORG_SLUG, conversa_id: randomUUID(), momento: 'previa' }],
      ['vendas_aviso_resultado', { org_slug: ORG_SLUG, conversa_id: randomUUID(), momento: 'previa', enviado: true }], ['rotinas_avisos_reter', {}], ['rotinas_avisos_devidos', { org_slug: ORG_SLUG }]]) {
      const e = await erroDe(como(db, papel, q => q(`select app.${f}($1::jsonb)`, [JSON.stringify(p)])));
      assert.equal(e?.codigo, '42501', papel + ' não executa ' + f);
    }
  }
  const e = await erroDe(como(db, 'service_role', q => q('select * from app.avisos_envios')));
  assert.equal(e?.codigo, '42501', 'nem o service_role lê a tabela por fora das funções');
});

/* ---------- o enviador (api/_entrega/avisos-automaticos.mjs): banco real (PGlite), Resend de mentira ---------- */
const ENV_AVISOS = { BZ_AVISOS: 'ligado', BZ_PLATAFORMA: 'cloudflare', RESEND_API_KEY: 're_chave_de_teste_123' };
function resendFalso(resposta = () => ({ ok: true, status: 200 })) {
  const chamadas = [];
  const fetch = async (url, init) => {
    const r = resposta(chamadas.length);
    if (r instanceof Error) throw r;
    chamadas.push({ url, init, corpo: JSON.parse(init.body) });
    return r;
  };
  return { chamadas, fetch };
}
const rodarAvisos = (f, extra = {}) => enviarAvisos({ banco: rpc, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }), ...extra });
async function comLog(fn) {
  const linhas = [], e = console.error, w = console.warn;
  console.error = console.warn = (...a) => linhas.push(a.join(' '));
  try { return { r: await fn(), log: linhas.join('\n') }; } finally { console.error = e; console.warn = w; }
}
/* uma prévia com e-mail dos avisos e o aviso devido; devolve a conversa */
async function previaDevida(email = 'cliente@empresa.com.br') {
  const c = await entregaEm(db, 'previa');
  if (email) await salvarEmailAviso(c, email);
  await forcarEntrega(db, c, { aviso_previa_desde: new Date().toISOString() });
  return c;
}

test('avisos (enviador): só liga com BZ_AVISOS=ligado em produção; desligado, nem lê a fila', async () => {
  for (const env of [{}, { BZ_AVISOS: 'ligado' }, { BZ_AVISOS: 'ligada' }, { BZ_AVISOS: 'sim', BZ_PLATAFORMA: 'cloudflare' }, { BZ_AVISOS: 'ligado', BZ_PLATAFORMA: 'cloudflare', BZ_AMBIENTE: 'previa' }]) assert.equal(avisosLigados(env), false, JSON.stringify(env));
  assert.equal(avisosHabilitados({ BZ_AVISOS: 'ligado' }), true, 'a coleta abre no local'); assert.equal(avisosHabilitados({ BZ_AVISOS: 'ligado', BZ_PLATAFORMA: 'cloudflare', BZ_AMBIENTE: 'previa' }), false, 'e não numa prévia');
  assert.equal(avisosLigados(ENV_AVISOS), true);
  assert.equal(avisosLigados({ ...ENV_AVISOS, BZ_AVISOS: ' ligada ' }), true, 'ligada, como a entrega, também vale');
  const f = resendFalso(); let leu = 0;
  const r = await enviarAvisos({ banco: async () => { leu++; return { itens: [] }; }, env: { BZ_PLATAFORMA: 'cloudflare' }, enviador: criarEnviador({ chave: 're_chave_de_teste_123', fetch: f.fetch }) });
  assert.equal(r.desligado, true); assert.equal(leu, 0); assert.equal(f.chamadas.length, 0);
  const semChave = await comLog(() => enviarAvisos({ banco: async () => { leu++; return { itens: [] }; }, env: ENV_AVISOS, enviador: criarEnviador({ chave: undefined, fetch: f.fetch }) }));
  assert.equal(semChave.r.desligado, true); assert.equal(leu, 0, 'sem chave do Resend nada é reservado');
});

test('avisos (enviador): o aviso devido sai UMA vez, com o link de retomada, e a fila para de oferecê-lo', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  const { r, log } = await comLog(() => rodarAvisos(f, { conversaId: c.conversa_id }));
  assert.equal(r.enviados, 1);
  assert.equal(f.chamadas.length, 1);
  const { init, corpo } = f.chamadas[0];
  assert.deepEqual(corpo.to, ['cliente@empresa.com.br']);
  assert.equal(corpo.subject, 'A prévia do seu site está pronta');
  assert.match(init.headers['idempotency-key'], new RegExp('^aviso/' + c.conversa_id + '/previa/[0-9a-f]{16}$'));
  const codigo = corpo.text.match(/#retomar=([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(codigo, corpo.text);
  assert.ok(corpo.text.startsWith('Olá,') && corpo.text.includes('Beyon Zero') && corpo.html.includes('href="' + linkDaRetomada(codigo) + '"'));
  assert.equal((await um('select count(*)::int n from app.retomadas where conversa_id = $1', [c.conversa_id])).n, 1, 'o link foi criado (só o hash no banco)');
  assert.ok(!(await db.query('select 1 from app.retomadas where codigo_hash = $1', [codigo])).rows.length, 'o código em claro nunca vai ao banco');
  assert.ok((await envioDe(c, 'previa')).enviado_em);
  assert.ok(!log.includes('cliente@empresa.com.br') && !log.includes(codigo), 'o log não leva e-mail nem código');
  const f2 = resendFalso();
  assert.equal((await rodarAvisos(f2, { conversaId: c.conversa_id })).enviados, 0, 'a segunda rodada não repete');
  assert.equal(f2.chamadas.length, 0);
});

test('avisos (enviador): sem e-mail o aviso fica na fila do painel e nada sai; conversaId limita a um pedido', async () => {
  const sem = await previaDevida(null), com = await previaDevida('outro@empresa.com.br');
  const f = resendFalso();
  const r = await rodarAvisos(f, { conversaId: sem.conversa_id });
  assert.equal(r.enviados, 0); assert.equal(f.chamadas.length, 0);
  assert.equal((await rpc('vendas_avisos_lista', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === sem.conversa_id), true, 'segue na fila do painel');
  const r2 = await rodarAvisos(f, { conversaId: com.conversa_id });
  assert.equal(r2.enviados, 1); assert.deepEqual(f.chamadas.map(x => x.corpo.to[0]), ['outro@empresa.com.br']);
});

test('avisos (enviador): o teto por rodada só conta quem pode receber: pedidos sem e-mail não ocupam as vagas', async () => {
  for (let i = 0; i < 4; i++) await previaDevida(null);   /* (mais antigos que o de baixo? todos "agora"; a ordem é pelo desde) */
  const com = await previaDevida('ultimo@empresa.com.br');
  await forcarEntrega(db, com, { aviso_previa_desde: new Date(Date.now() + 3600e3).toISOString() });   /* o mais novo da fila */
  const f = resendFalso();
  const r = await rodarAvisos(f, { maxItens: 1, conversaId: null });
  assert.equal(r.enviados, 1); assert.equal(f.chamadas.length, 1);
  assert.deepEqual(f.chamadas[0].corpo.to, ['ultimo@empresa.com.br'], 'mesmo sendo o último da fila, e o teto de 1, ele sai');
  assert.equal((await rpc('rotinas_avisos_devidos', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === com.conversa_id), false, 'e não volta');
});

test('avisos (enviador): uma nova ocorrência do mesmo aviso (outra prévia) é enviada de novo; a mesma ocorrência, não', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id })).enviados, 1);
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id })).enviados, 0);
  /* o cliente pediu ajustes, a prévia v2 foi registrada: o aviso "prévia" volta a valer com outro "desde" */
  await forcarEntrega(db, c, { aviso_previa_desde: new Date(Date.now() + 5000).toISOString() });
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id })).enviados, 1, 'prévia nova, aviso novo');
  assert.equal(f.chamadas.length, 2);
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id })).enviados, 0);
  assert.notEqual(f.chamadas[0].init.headers['idempotency-key'], f.chamadas[1].init.headers['idempotency-key']);
});

test('avisos (enviador): o envio que o registro do dono recusou fica no log (sem dado pessoal) e não se repete', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  const bancoQueRecusa = (nome, p) => nome === 'vendas_aviso_resultado' && p.enviado ? rpc(nome, p).then(r => ({ ...r, registro: { ok: false } })) : rpc(nome, p);
  const { r, log } = await comLog(() => enviarAvisos({ banco: bancoQueRecusa, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }), conversaId: c.conversa_id }));
  assert.equal(r.enviados, 1);
  assert.equal(r.sem_registro, 1);
  assert.match(log, /aviso enviado, mas não registrado/); assert.ok(!log.includes('cliente@empresa.com.br'));
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id })).enviados, 0, 'a marca de enviado fica: nada de segundo e-mail');
});

test('avisos (enviador): sem folga no orçamento da rotina nenhum aviso começa (nunca para no meio, entre o envio e o registro)', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  const r = await rodarAvisos(f, { conversaId: c.conversa_id, restantes: () => 5 });
  assert.equal(r.enviados, 0); assert.equal(r.sem_orcamento, 1); assert.equal(f.chamadas.length, 0);
  assert.equal(await envioDe(c, 'previa'), undefined, 'nem reservou');
  assert.equal((await rodarAvisos(f, { conversaId: c.conversa_id, restantes: () => 6 })).enviados, 1);
});

test('avisos (enviador): recusa do Resend libera a reserva e conta a falha; três seguidas param a insistência', async () => {
  const c = await previaDevida();
  const f = resendFalso(() => ({ ok: false, status: 422 }));
  const { log } = await comLog(async () => {
    for (let i = 0; i < 4; i++) await rodarAvisos(f, { conversaId: c.conversa_id });
  });
  assert.equal(f.chamadas.length, 3, 'a quarta rodada não tenta');
  assert.equal(new Set(f.chamadas.map(x => x.init.headers['idempotency-key'])).size, 3, 'cada tentativa leva outro link e outra chave (o Resend recusa a mesma chave com outro corpo)');
  const e = await envioDe(c, 'previa');
  assert.equal(e.falhas, 3); assert.equal(e.enviado_em, null); assert.equal(e.reservado_ate, null);
  assert.ok(log.includes('aviso não saiu') && !log.includes('cliente@empresa.com.br'));
  assert.equal((await rpc('vendas_avisos_lista', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === c.conversa_id), true, 'o dono ainda vê o aviso na fila');
});

test('avisos (enviador): tempo esgotado ou rede caída (o e-mail pode ter saído) PARA a insistência: o dono decide pela fila do painel', async () => {
  const c = await previaDevida();
  const erroTempo = Object.assign(new Error('t'), { name: 'TimeoutError' });
  const f = resendFalso(() => erroTempo);
  const { r } = await comLog(() => rodarAvisos(f, { conversaId: c.conversa_id }));
  assert.equal(r.incertos, 1); assert.equal(r.enviados, 0);
  const e = await envioDe(c, 'previa');
  assert.ok(!e.enviado_em && e.falhas === 3 && e.reservado_ate === null, 'parou de vez');
  const f2 = resendFalso();
  assert.equal((await rodarAvisos(f2, { conversaId: c.conversa_id })).enviados, 0);
  assert.equal(f2.chamadas.length, 0, 'nem agora nem depois: repetir poderia mandar o mesmo aviso duas vezes');
  assert.equal((await rpc('vendas_avisos_lista', { org_slug: ORG_SLUG })).itens.some(i => i.conversa_id === c.conversa_id), true, 'segue na fila do painel');
});

test('avisos (enviador): 429 devolve a reserva sem contar falha e para a rodada; 5xx é incerto (para de vez); outro 4xx é recusa (1 falha)', async () => {
  const a = await previaDevida('a@empresa.com.br'), b = await previaDevida('b@empresa.com.br');
  const f429 = resendFalso(() => ({ ok: false, status: 429 }));
  const r429 = await comLog(() => rodarAvisos(f429));
  assert.equal(r429.r.transitorios, 1); assert.equal(f429.chamadas.length, 1, 'a rodada parou no primeiro 429');
  for (const c of [a, b]) { const e = await envioDe(c, 'previa'); assert.ok(!e || (e.falhas === 0 && e.reservado_ate === null && !e.enviado_em), 'sem falha e sem reserva'); }
  const f500 = resendFalso(() => ({ ok: false, status: 503 }));
  const r500 = await comLog(() => rodarAvisos(f500, { conversaId: a.conversa_id }));
  assert.equal(r500.r.incertos, 1); assert.equal((await envioDe(a, 'previa')).falhas, 3, '5xx: o e-mail pode ter saído, então a insistência para');
  const f422 = resendFalso(() => ({ ok: false, status: 422 }));
  const r422 = await comLog(() => rodarAvisos(f422, { conversaId: b.conversa_id }));
  assert.equal(r422.r.recusados, 1); assert.equal((await envioDe(b, 'previa')).falhas, 1);
});

test('avisos (enviador): falha do banco não derruba a rodada; o orçamento esgotado sobe; link de retomada que falha não deixa nada sair', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  const semRetomada = (nome, p) => nome === 'vendas_criar_retomada' ? Promise.reject(Object.assign(new Error('x'), { codigo: 'XX000' })) : rpc(nome, p);
  const { r } = await comLog(() => enviarAvisos({ banco: semRetomada, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }), conversaId: c.conversa_id }));
  assert.equal(r.enviados, 0); assert.equal(f.chamadas.length, 0, 'sem o link, nada sai');
  assert.equal((await envioDe(c, 'previa')).reservado_ate, null, 'a reserva foi devolvida');
  assert.equal(r.recusados, 1, 'um erro permanente do banco é recusa de verdade'); assert.equal((await envioDe(c, 'previa')).falhas, 1, '...e conta falha (para em 3, não volta à fila para sempre)');
  const queda = (codigo) => (nome, p) => nome === 'vendas_criar_retomada' ? Promise.reject(Object.assign(new Error('x'), { codigo })) : rpc(nome, p);
  for (const codigo of ['08006', 'HTTP503', 'HTTP429']) {
    const q = await comLog(() => enviarAvisos({ banco: queda(codigo), env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }), conversaId: c.conversa_id }));
    assert.equal(q.r.pulados, 1, codigo + ': queda do banco pula a rodada'); assert.equal((await envioDe(c, 'previa')).falhas, 1, codigo + ': sem contar falha');
  }
  const lista = await comLog(() => enviarAvisos({ banco: async () => { throw new Error('queda'); }, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }) }));
  assert.equal(lista.r.enviados, 0);
  await assert.rejects(enviarAvisos({ banco: async () => { throw new SemOrcamento(); }, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }) }), SemOrcamento);
});

test('avisos (enviador): o e-mail de cada momento tem o assunto e o link no corpo; momento desconhecido não monta', () => {
  const link = 'https://beyonzero.com.br/orcamento#retomar=abc';
  for (const m of ['previa', 'no_ar', 'material_parado', 'material_apagar']) {
    const a = montarAviso({ momento: m, passo: m === 'no_ar' ? 'concluida' : 'previa' }, link);
    assert.ok(a && a.assunto && a.texto.includes(link) && a.html.includes(link), m);
  }
  /* a regra antiga (o site sai do ar 3 dias depois) acabou: nenhum e-mail dela pode ser montado */
  for (const m of ['restante_lembrete_1', 'restante_lembrete_2', 'no_ar']) assert.equal(montarAviso({ momento: m, passo: 'no_ar' }, link), null, m);
  assert.equal(montarAviso({ momento: 'qualquer' }, link), null);
});

test('avisos (enviador): se o cliente troca ou tira o e-mail entre a reserva e o envio, o link novo NÃO sai para o endereço antigo', async () => {
  const c = await previaDevida();
  const f = resendFalso();
  /* a troca acontece depois da reserva e da criação do link (o ponto exato da corrida): o banco muda o e-mail e só então chega a conferência */
  const trocaNoMeio = async (nome, p) => {
    const r = await rpc(nome, p);
    if (nome === 'vendas_criar_retomada') await db.query("update app.entregas set aviso_email = 'outro@exemplo.com.br' where conversa_id = $1", [c.conversa_id]);
    return r;
  };
  const { r } = await comLog(() => enviarAvisos({ banco: trocaNoMeio, env: ENV_AVISOS, enviador: criarEnviador({ chave: ENV_AVISOS.RESEND_API_KEY, fetch: f.fetch }), conversaId: c.conversa_id }));
  assert.equal(r.enviados, 0); assert.equal(r.pulados, 1); assert.equal(f.chamadas.length, 0, 'nada saiu para o e-mail antigo');
  const e = await envioDe(c, 'previa');
  assert.equal(e.reservado_ate, null, 'a reserva foi devolvida'); assert.equal(e.falhas, 0, 'sem contar falha: o aviso sai para o e-mail novo na próxima rotina');
  const de = await rodarAvisos(f, { conversaId: c.conversa_id });
  assert.equal(de.enviados, 1); assert.equal(f.chamadas[0].corpo.to[0], 'outro@exemplo.com.br');
  const corpo = f.chamadas[0].corpo;
  assert.match(corpo.text, /O link é só seu\. Não repasse/); assert.match(corpo.text, /porque este endereço foi informado/);
  assert.match(corpo.headers['List-Unsubscribe'], /^<mailto:.+>$/);
});
