/* O PEDIDO PELO ZAP, parte do servidor (etapa Z1a, docs/specs/2026-11-30-zap-pedido-aceite.md): o "aceito" vira pedido pela ação
   INTERNA pedido-zap, com o aceite a2 (versão e hash), o telefone do número e a prova da entrega; pela rota pública a ação não
   existe; depois do pedido a conversa do Zap continua. Banco local com as migrations, IA simulada. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { montarLocal } from '../banco-local.mjs';
import { atender, OPCOES_ZAP } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';
import { hashDoAceite, TEXTO_ACEITE_ZAP, VERSAO_ACEITE_ZAP, aceiteVigente } from '../../api/_vendas/aceite.mjs';
import { marcaDoPedidoZap, telefoneDoZap } from '../../api/_vendas/pedido-zap.mjs';
import { paraOZap } from '../../api/_whatsapp/saida.mjs';
import { semChavesDoCodigo } from '../../api/_vendas/briefing.mjs';

const BASE = 'http://127.0.0.1:8899';
let local, deps, seq = 0;
before(async () => {
  local = await montarLocal({ base: BASE });
  deps = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'manual', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE };
});
const um = async (sql, params) => (await local.db.query(sql, params)).rows[0];
const RESP = { ramo: 'beleza', cidade: 'Curitiba', objetivos: ['agendamentos'], site_atual: 'instagram', material: 'tenho' };

/* chama a API como o site (opcoes vazias) ou como o responder do Zap (OPCOES_ZAP) */
function cliente(ip) {
  let token = null;
  const chamar = async (acao, corpo, { zap = false, opcoes, metodo = 'POST', query = '' } = {}) => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao + query, { method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': ip, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } }), {}, metodo, deps, undefined, zap ? OPCOES_ZAP : opcoes);
    return { status: r.status, corpo: await r.json() };
  };
  return { chamar, async iniciar() { const r = await chamar('sessao', {}); token = r.corpo.token; return r.corpo.conversa_id; } };
}

/* uma conversa do Zap com estimativa, o pedido preparado (pedido_zap com a marca) e, se pedido, o aceite entregue */
async function preparado({ entregar = true, versao = VERSAO_ACEITE_ZAP, preparadoHaMs = 1000 } = {}) {
  const ip = '198.51.100.' + (++seq), numero = '5541999' + String(100000 + seq).slice(-6);
  const c = cliente(ip);
  const conversa = await c.iniciar();
  const s = await c.chamar('simular', { conversa_id: conversa, respostas: RESP });
  const ok = await c.chamar('confirmar-pacote', { conversa_id: conversa, respostas: RESP, versao: s.corpo.versao });
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
  const { visitante_id } = await um('select visitante_id from app.conversas where id = $1', [conversa]);
  await local.db.query("update app.conversas set origem_fonte = 'whatsapp', origem_meio = 'mensagem' where id = $1", [conversa]);
  await local.db.query("insert into privado.whatsapp_contatos (numero, visitante_id, conversa_id, refresh) values ($1, $2, $3, 'r')", [numero, visitante_id, conversa]);
  const est = await local.rpc('vendas_estado', { conversa_id: conversa, visitante_id });
  const pz = { negocio: 'Elétrica Faísca', vende: 'Instalação elétrica residencial', nome: 'Beto', em: new Date(Date.now() - preparadoHaMs).toISOString(), marca: marcaDoPedidoZap(est) };
  await local.db.query("update app.conversas set briefing = briefing || jsonb_build_object('pedido_zap', $2::jsonb) where id = $1", [conversa, JSON.stringify(pz)]);
  if (entregar) {
    const e = await local.rpc('whatsapp_aceite_entregue', { numero, conversa_id: conversa, versao, hash: await hashDoAceite(versao), mensagem_id: 'wamid.aceite' + seq });
    assert.equal(e.ok, true, JSON.stringify(e));
  }
  return { c, conversa, numero, visitante_id };
}
const aceitar = (p, extra = {}) => p.c.chamar('pedido-zap', { conversa_id: p.conversa, numero: p.numero, aceito_id: 'wamid.aceito' + seq, aceito_em: new Date().toISOString(), ...extra }, { zap: true });

test('aceite a2: o texto do Zap passa pela saída do Zap sem mudar nada (o que chega é o que tem o hash); a1 continua a do site', async () => {
  assert.equal(paraOZap(TEXTO_ACEITE_ZAP), TEXTO_ACEITE_ZAP);
  assert.ok(aceiteVigente('a1', 'site') && !aceiteVigente('a2', 'site'));
  assert.ok(aceiteVigente('a2', 'zap') && !aceiteVigente('a1', 'zap'));
  assert.match(TEXTO_ACEITE_ZAP, /responda ACEITO\.$/);
  assert.doesNotMatch(TEXTO_ACEITE_ZAP, /redes|Como tratamos/);
  assert.notEqual(await hashDoAceite('a2'), await hashDoAceite('a1'));
});

test('telefone do Zap: E.164; celular do Brasil com 12 dígitos ganha o 9; fixo e outro país ficam', () => {
  assert.equal(telefoneDoZap('5541999998888'), '+5541999998888');
  assert.equal(telefoneDoZap('554199998888'), '+5541999998888', 'celular sem o 9');
  assert.equal(telefoneDoZap('554133334444'), '+554133334444', 'fixo (começa com 3) fica');
  assert.equal(telefoneDoZap('14155550100'), '+14155550100');
});

test('pedido-zap: o "aceito" vira pedido com a2, o hash do texto do Zap, o telefone do número e a prova da entrega (sem texto)', async () => {
  const p = await preparado();
  const r = await aceitar(p);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.match(r.corpo.codigo, /^BZ-/);
  const conv = await um('select contato_aceite_versao v, contato_aceite_hash h, etapa from app.conversas where id = $1', [p.conversa]);
  assert.equal(conv.v, 'a2');
  assert.equal(conv.h, await hashDoAceite('a2'));
  const pd = await um('select telefone_hash from app.pedidos where conversa_id = $1', [p.conversa]);
  assert.match(pd.telefone_hash, /^[0-9a-f]{64}$/);
  const ev = await um("select dados from app.eventos_funil where conversa_id = $1 and tipo = 'aceite_zap'", [p.conversa]);
  assert.ok(ev, 'a prova do aceite');
  assert.deepEqual(Object.keys(ev.dados).sort(), ['aceite_enviado_em', 'aceite_mensagem', 'aceito_em', 'aceito_mensagem', 'hash', 'pedido_em', 'versao']);
  assert.ok(!JSON.stringify(ev.dados).includes(p.numero), 'sem o número na prova');
  const de_novo = await aceitar(p);
  assert.equal(de_novo.status, 409);
  assert.equal(de_novo.corpo.zap, 'sem_pedido', 'um "aceito" repetido não faz outro pedido');
  assert.equal((await um('select count(*)::int n from app.pedidos where conversa_id = $1', [p.conversa])).n, 1);
});

test('pedido-zap: pela rota pública a ação não existe (404), nem com canal "zap" num objeto que não é o OPCOES_ZAP', async () => {
  const p = await preparado();
  const publica = await p.c.chamar('pedido-zap', { conversa_id: p.conversa, numero: p.numero, aceito_id: 'wamid.x' });
  assert.equal(publica.status, 404);
  assert.equal(publica.corpo.erro, 'Ação inválida.', 'barrada no roteador, antes do fluxo');
  const falso = await atender(new Request(BASE + '/api/vendas?acao=pedido-zap', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }), {}, 'POST', deps, undefined, { canal: 'zap' });
  assert.equal(falso.status, 404);
  assert.equal((await um('select count(*)::int n from app.pedidos where conversa_id = $1', [p.conversa])).n, 0);
});

test('pedido-zap: sem a entrega do aceite ou com a entrega velha (mais de 24 h): 409 sem_entrega (o texto vai de novo, com o resumo); com o caso mudado depois do preparo: sem_pedido', async () => {
  const sem = await preparado({ entregar: false });
  const rs = await aceitar(sem);
  assert.equal(rs.corpo.zap, 'sem_entrega');
  assert.ok(rs.corpo.resumo_pedido && typeof rs.corpo.resumo_pedido.negocio === 'string' && typeof rs.corpo.resumo_pedido.vende === 'string', 'o resumo volta para o reenvio');
  const velho = await preparado({ preparadoHaMs: 30 * 3600e3 });   /* (preparado antes da entrega: só o prazo barra) */
  await local.db.query("update privado.whatsapp_aceites set enviado_em = now() - interval '25 hours' where conversa_id = $1", [velho.conversa]);
  assert.equal((await aceitar(velho)).corpo.zap, 'sem_entrega');
  const mudou = await preparado();
  await local.db.query("update app.conversas set briefing = jsonb_set(briefing, '{pedido_zap,marca}', '\"outra\"') where id = $1", [mudou.conversa]);
  assert.equal((await aceitar(mudou)).corpo.zap, 'sem_pedido');
  for (const p of [sem, velho, mudou]) assert.equal((await um('select count(*)::int n from app.pedidos where conversa_id = $1', [p.conversa])).n, 0);
});

test('pedido-zap: entregue numa versão que não é a vigente do Zap: reenviar (nunca grava o hash errado); outro número não lê a entrega', async () => {
  const p = await preparado({ versao: 'a1' });
  const r = await aceitar(p);
  assert.equal(r.status, 409);
  assert.equal(r.corpo.zap, 'reenviar');
  const q = await preparado();
  const outro = await aceitar(q, { numero: '5541988887777' });
  assert.equal(outro.corpo.zap, 'sem_entrega', 'a entrega de outro número não é lida (o texto vai de novo)');
  assert.equal((await um('select count(*)::int n from app.pedidos where conversa_id = $1', [q.conversa])).n, 0);
});

test('a entrega só vale para a conversa do número que nasceu no WhatsApp', async () => {
  const c = cliente('203.0.113.9');
  const conversa = await c.iniciar();
  const e = await local.rpc('whatsapp_aceite_entregue', { numero: '5541977776666', conversa_id: conversa, versao: 'a2', hash: await hashDoAceite('a2'), mensagem_id: 'wamid.z' });
  assert.equal(e.ok, false);
});

test('depois do pedido feito pelo Zap a conversa continua: a mensagem seguinte é respondida pelo Zero (no site, a mesma etapa recusa)', async () => {
  const p = await preparado();
  assert.equal((await aceitar(p)).status, 200);
  const { etapa } = await um('select etapa from app.conversas where id = $1', [p.conversa]);
  assert.equal(etapa, 'gerando');
  const zap = await p.c.chamar('mensagem', { conversa_id: p.conversa, texto: 'Beleza, e quanto tempo demora?' }, { zap: true });
  assert.equal(zap.status, 200, JSON.stringify(zap.corpo));
  assert.ok(typeof zap.corpo.resposta === 'string' && zap.corpo.resposta.trim());
  const site = await p.c.chamar('mensagem', { conversa_id: p.conversa, texto: 'oi' });
  assert.equal(site.status, 409);
  /* um objeto com canal "zap" que não é o OPCOES_ZAP não liga o canal: a mesma etapa recusa, como no site */
  const falso = await p.c.chamar('mensagem', { conversa_id: p.conversa, texto: 'oi' }, { opcoes: { canal: 'zap' } });
  assert.equal(falso.status, 409);
});

test('revisões: o "aceito" de antes da entrega manda o texto de novo e o do futuro não faz pedido; a prova guarda a hora da mensagem', async () => {
  const antes = await preparado();
  assert.equal((await aceitar(antes, { aceito_em: new Date(Date.now() - 3600e3).toISOString() })).corpo.zap, 'sem_entrega');
  assert.equal((await um('select count(*)::int n from app.pedidos where conversa_id = $1', [antes.conversa])).n, 0);
  const futuro = await preparado();
  assert.equal((await aceitar(futuro, { aceito_em: new Date(Date.now() + 3600e3).toISOString() })).corpo.zap, 'sem_pedido');
  assert.equal((await aceitar(futuro, { aceito_em: 'ontem' })).status, 400);
  const certo = await preparado();
  const hora = new Date().toISOString();
  assert.equal((await aceitar(certo, { aceito_em: hora })).status, 200);
  const ev = await um("select dados from app.eventos_funil where conversa_id = $1 and tipo = 'aceite_zap'", [certo.conversa]);
  assert.equal(new Date(ev.dados.aceito_em).toISOString(), hora);
});

test('revisões: pedido_zap é chave do código (não vai ao modelo nem ao gerador); depois do pedido o turno do Zap não reescreve o caso', async () => {
  assert.deepEqual(semChavesDoCodigo({ negocio: { nome: 'X' }, pedido_zap: { negocio: 'X' } }), { negocio: { nome: 'X' } });
  const p = await preparado();
  assert.equal((await aceitar(p)).status, 200);
  const antes = (await um('select briefing from app.conversas where id = $1', [p.conversa])).briefing;
  const r = await p.c.chamar('mensagem', { conversa_id: p.conversa, texto: 'Na verdade é uma loja de roupas, muda isso' }, { zap: true });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const depois = (await um('select briefing from app.conversas where id = $1', [p.conversa])).briefing;
  assert.deepEqual(depois, antes, 'o caso que foi para o gerador fica como estava');
});

test('revisões: a rotina diária apaga as marcas de entrega com mais de 7 dias', async () => {
  const p = await preparado();
  await local.db.query("update privado.whatsapp_aceites set enviado_em = now() - interval '8 days' where conversa_id = $1", [p.conversa]);
  const r = await local.rpc('rotinas_whatsapp', {});
  assert.ok(r.aceites_apagados >= 1, JSON.stringify(r));
  assert.equal(await um('select 1 as x from privado.whatsapp_aceites where conversa_id = $1', [p.conversa]), undefined);
});
