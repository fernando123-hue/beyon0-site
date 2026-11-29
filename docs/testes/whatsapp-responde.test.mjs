/* O ZERO RESPONDE PELO WHATSAPP (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o responder com o banco REAL (PGlite
   + migrations), visitantes, Zero e Kapso falsos. Prova a ordem (guardar antes, a vez, a sessão, o IP do número, o envio, o
   estado), o repetido entre instâncias, a corrida do mesmo número, a sessão perdida, o teto do dia e o log sem conteúdo.
   npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { novoBanco } from './_banco.mjs';
import { rpcDe, prepararOrg } from './_entrega.mjs';
import { criarResponder, ipDoNumero, SO_TEXTO, DEU_PROBLEMA } from '../../api/_whatsapp/responder.mjs';
import { criarKapso, ErroKapso, BASE_KAPSO } from '../../api/_whatsapp/kapso.mjs';
import { normalizarIp } from '../../api/_vendas/ip.mjs';

const SEGREDO = 's'.repeat(40);
let db, rpc;
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
before(async () => { db = await novoBanco(); rpc = rpcDe(db); await prepararOrg(db); });

/* o login anônimo do Supabase cria o usuário em auth.users: o falso faz o mesmo (vendas_iniciar exige o visitante) */
const novoUsuario = async () => { const id = randomUUID(); await db.query('insert into auth.users (id) values ($1)', [id]); return id; };
let seq = 0;
const numero = () => '55219' + String(++seq).padStart(8, '0');
const mensagem = (de, extra = {}) => ({ id: 'wamid.' + randomUUID(), de, texto: 'Quanto custa um site para a minha clínica?', tipo: 'text', numeroId: '123456789012345', conversaId: 'conv_1', nova: false, ...extra });

/* os falsos: visitantes (criar/renovar com refresh que gira), o Zero (responde e conta) e a Kapso (guarda o que enviaria) */
function cenario({ zero, renovarRecusa = false, kapsoFalha = null } = {}) {
  const ctx = { criados: 0, renovados: [], ips: [], chamadas: [], enviados: [], linhas: [] };
  const criarVisitantes = ip => {
    ctx.ips.push(ip);
    return {
      async criar() { ctx.criados++; return { token: 'tok-' + ctx.criados, refresh: 'ref-c' + ctx.criados, visitante_id: await novoUsuario() }; },
      async renovar(refresh) { ctx.renovados.push(refresh); return renovarRecusa ? null : { token: 'tok-r', refresh: refresh + '+' }; }
    };
  };
  const chamarZero = zero || (async req => {
    const corpo = JSON.parse(await req.text());
    ctx.chamadas.push({ token: req.headers.get('authorization'), ip: req.headers.get('x-forwarded-for'), conversa: corpo.conversa_id, texto: corpo.texto });
    return new Response(JSON.stringify({ resposta: 'Um site institucional fica R$ 4.900.' }), { status: 200 });
  });
  const kapso = { async enviarTexto(e) { if (kapsoFalha) throw new ErroKapso(kapsoFalha); ctx.enviados.push(e); } };
  const log = (...a) => ctx.linhas.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  const responder = criarResponder({ banco: rpc, criarVisitantes, chamarZero, kapso, segredo: SEGREDO, log, esperar: async () => {}, tentativasVez: 5 });
  return { ctx, responder };
}
const estadoDe = id => um('select estado, motivo from privado.whatsapp_recebidas where message_id = $1', [id]);
const contato = n => um('select * from privado.whatsapp_contatos where numero = $1', [n]);

test('1ª mensagem: guarda, cria visitante e conversa do Zero, pergunta com o token e o IP do número, responde pela Kapso e grava a sessão', async () => {
  const { ctx, responder } = cenario();
  const n = numero(), m = mensagem(n);
  await responder(m);
  assert.equal(ctx.criados, 1);
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].token, 'Bearer tok-1');
  assert.equal(ctx.chamadas[0].ip, ipDoNumero(n, SEGREDO));
  assert.equal(ctx.chamadas[0].texto, m.texto);
  assert.deepEqual(ctx.enviados, [{ numeroId: m.numeroId, para: n, texto: 'Um site institucional fica R$ 4.900.' }]);
  assert.equal((await estadoDe(m.id)).estado, 'respondida');
  const c = await contato(n);
  assert.equal(c.refresh, 'ref-c1');
  assert.equal(c.ocupado_ate, null, 'a vez foi devolvida');
  const conversa = await um('select origem_meio, origem_fonte from app.conversas where id = $1', [c.conversa_id]);
  assert.deepEqual([conversa.origem_meio, conversa.origem_fonte], ['mensagem', 'whatsapp']);
});
test('2ª mensagem do mesmo número: renova o refresh guardado, usa a MESMA conversa e grava o refresh novo', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  await responder(mensagem(n));
  const conversa = (await contato(n)).conversa_id;
  await responder(mensagem(n));
  assert.equal(ctx.criados, 1, 'não criou outro visitante');
  assert.deepEqual(ctx.renovados, ['ref-c1']);
  assert.equal(ctx.chamadas[1].conversa, conversa);
  assert.equal((await contato(n)).refresh, 'ref-c1+', 'o refresh girou e o novo ficou guardado');
});
test('repetida no banco (a mesma mensagem chegando em outra instância): não pergunta nem responde de novo', async () => {
  const a = cenario(), b = cenario();
  const m = mensagem(numero());
  await a.responder(m);
  await b.responder(m);
  assert.equal(a.ctx.enviados.length + b.ctx.enviados.length, 1);
  assert.equal(b.ctx.chamadas.length, 0);
  assert.ok(b.ctx.linhas.some(l => /repetida/.test(l)));
});
test('duas mensagens do mesmo número ao mesmo tempo: uma espera a vez da outra; as duas respondidas, sem perder a sessão', { timeout: 15000 }, async () => {
  let soltar; const preso = new Promise(ok => { soltar = ok; });
  let emCurso = 0, maxEmCurso = 0;
  const { ctx, responder } = cenario({
    zero: async req => {
      emCurso++; maxEmCurso = Math.max(maxEmCurso, emCurso);
      const corpo = JSON.parse(await req.text());
      if (corpo.texto === 'primeira') await preso;
      emCurso--;
      return new Response(JSON.stringify({ resposta: 'ok ' + corpo.texto }), { status: 200 });
    }
  });
  const n = numero();
  const esperas = [];
  const r2 = criarResponder({ banco: rpc, criarVisitantes: () => ({ async criar() { return { token: 't', refresh: 'x', visitante_id: await novoUsuario() }; }, async renovar(r) { return { token: 't2', refresh: r + '!' }; } }),
    chamarZero: async req => { const c = JSON.parse(await req.text()); ctx.chamadas.push(c.texto); return new Response(JSON.stringify({ resposta: 'ok ' + c.texto }), { status: 200 }); },
    kapso: { async enviarTexto(e) { ctx.enviados.push(e.texto); } }, segredo: SEGREDO, log: () => {},
    esperar: async ms => { esperas.push(ms); soltar(); await new Promise(ok => setTimeout(ok, 5)); }, tentativasVez: 50 });
  const p1 = responder(mensagem(n, { texto: 'primeira' }));
  await new Promise(ok => setTimeout(ok, 30));   /* a 1ª já pegou a vez e está presa no Zero */
  const p2 = r2(mensagem(n, { texto: 'segunda' }));
  await Promise.all([p1, p2]);
  assert.ok(esperas.length >= 1, 'a 2ª esperou a vez');
  assert.deepEqual(ctx.enviados.map(e => (typeof e === 'string' ? e : e.texto)).sort(), ['ok primeira', 'ok segunda']);
  assert.equal(maxEmCurso, 1);
  assert.match((await contato(n)).refresh, /!$/, 'a 2ª renovou o refresh que a 1ª guardou');
});
test('sem a vez depois das tentativas: falhou "ocupado", sem perguntar ao Zero', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  await rpc('whatsapp_pegar_vez', { numero: n });   /* alguém segura a vez */
  const m = mensagem(n);
  await responder(m);
  assert.equal(ctx.chamadas.length, 0);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'ocupado' });
  await rpc('whatsapp_devolver_vez', { numero: n });
});
test('refresh recusado (sessão perdida): visitante e conversa NOVOS, com log, e a resposta sai', async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  const antes = (await contato(n)).conversa_id;
  const { ctx, responder } = cenario({ renovarRecusa: true });
  await responder(mensagem(n));
  assert.equal(ctx.criados, 1);
  assert.notEqual((await contato(n)).conversa_id, antes);
  assert.equal(ctx.enviados.length, 1);
  assert.ok(ctx.linhas.some(l => /sessão perdida/.test(l)));
});
test('o Zero recusa com frase (429 teto da conversa, 409 etapa): a frase vai ao Zap e a mensagem conta como respondida', async () => {
  for (const status of [429, 409, 400]) {
    const { ctx, responder } = cenario({ zero: async () => new Response(JSON.stringify({ erro: 'Esta conversa ficou longa. Deixe um recado.' }), { status }) });
    const m = mensagem(numero());
    await responder(m);
    assert.deepEqual(ctx.enviados.map(e => e.texto), ['Esta conversa ficou longa. Deixe um recado.'], String(status));
    assert.deepEqual(await estadoDe(m.id), { estado: 'respondida', motivo: 'zero ' + status });
  }
});
test('o Zero quebra (500, corpo ilegível): frase fixa de problema e falhou', async () => {
  for (const r of [new Response(JSON.stringify({ erro: 'Erro interno.', pedido: 'x' }), { status: 500 }), new Response('<html>', { status: 502 })]) {
    const { ctx, responder } = cenario({ zero: async () => r });
    const m = mensagem(numero());
    await responder(m);
    assert.deepEqual(ctx.enviados.map(e => e.texto), [DEU_PROBLEMA]);
    assert.equal((await estadoDe(m.id)).estado, 'falhou');
  }
});
test('401 do Zero (visitante não vale mais): a sessão é apagada e a próxima abre conversa nova', async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  await cenario({ zero: async () => new Response(JSON.stringify({ erro: 'Sessão inválida ou expirada.' }), { status: 401 }) }).responder(mensagem(n));
  const c = await contato(n);
  assert.deepEqual([c.visitante_id, c.conversa_id, c.refresh], [null, null, null]);
});
test('mensagem que não é texto: resposta fixa pedindo texto, sem IA nem sessão', async () => {
  const { ctx, responder } = cenario();
  const m = mensagem(numero(), { texto: null, tipo: 'audio', semTexto: true });
  await responder(m);
  assert.equal(ctx.chamadas.length, 0);
  assert.equal(ctx.criados, 0);
  assert.deepEqual(ctx.enviados.map(e => e.texto), [SO_TEXTO]);
  assert.equal((await estadoDe(m.id)).estado, 'respondida');
});
test('Kapso fora do ar: falhou com o motivo, a vez é devolvida e a sessão nova fica guardada (não lança)', async () => {
  const { responder } = cenario({ kapsoFalha: 'kapso 503' });
  const n = numero(), m = mensagem(n);
  await responder(m);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'kapso 503' });
  const c = await contato(n);
  assert.equal(c.ocupado_ate, null);
  assert.equal(c.refresh, 'ref-c1', 'a sessão criada não se perde');
});
test('teto do dia do canal: acima dele, nada de IA nem envio', async () => {
  const { ctx } = cenario();
  const r = criarResponder({ banco: rpc, criarVisitantes: () => { throw new Error('não devia'); }, chamarZero: async () => { throw new Error('não devia'); },
    kapso: { async enviarTexto() { ctx.enviados.push(1); } }, segredo: SEGREDO, log: () => {}, tetoDia: 0 });
  const m = mensagem(numero());
  await r(m);
  assert.equal(ctx.enviados.length, 0);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'teto do dia' });
});
test('IP do número: estável, diferente entre números, privado (fd00::/8) e um balde /64 por número', () => {
  const a = ipDoNumero('5521900000001', SEGREDO), b = ipDoNumero('5521900000002', SEGREDO);
  assert.equal(a, ipDoNumero('5521900000001', SEGREDO));
  assert.notEqual(a, b);
  assert.match(a, /^fd00:[0-9a-f]{4}:[0-9a-f]{4}:[0-9a-f]{4}::1$/);
  assert.notEqual(normalizarIp(a), normalizarIp(b));
  assert.notEqual(ipDoNumero('5521900000001', 'outro'.repeat(8)), a, 'depende do segredo: não se adivinha o IP pelo número');
});
test('o log não leva número, texto, token nem refresh', async () => {
  const { ctx, responder } = cenario();
  const n = numero(), m = mensagem(n);
  await responder(m);
  await responder(m);
  const tudo = ctx.linhas.join('\n');
  for (const proibido of [n, m.texto, 'tok-', 'ref-', 'R$']) assert.ok(!tudo.includes(proibido), proibido);
});

/* ---- a Kapso de verdade (o fetch é falso) ---- */
test('Kapso: URL com encodeURIComponent do id, X-API-Key, corpo da Cloud API; erro vira ErroKapso com motivo curto', async () => {
  const pedidos = [];
  const k = criarKapso({ chave: 'k'.repeat(32), buscar: async (url, op) => { pedidos.push({ url, op }); return new Response('{}', { status: 200 }); } });
  await k.enviarTexto({ numeroId: '../x?y', para: '5521999990001', texto: 'Olá' });
  assert.equal(pedidos[0].url, BASE_KAPSO + '/..%2Fx%3Fy/messages');
  assert.equal(pedidos[0].op.headers['x-api-key'], 'k'.repeat(32));
  assert.deepEqual(JSON.parse(pedidos[0].op.body), { messaging_product: 'whatsapp', to: '5521999990001', type: 'text', text: { body: 'Olá' } });
  const falha = criarKapso({ chave: 'k'.repeat(32), buscar: async () => new Response('{"erro":"x"}', { status: 401 }) });
  await assert.rejects(falha.enviarTexto({ numeroId: '1', para: '5521999990001', texto: 'a' }), e => e instanceof ErroKapso && e.motivo === 'kapso 401');
  const rede = criarKapso({ chave: 'k'.repeat(32), buscar: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(rede.enviarTexto({ numeroId: '1', para: '5521999990001', texto: 'a' }), e => e.motivo === 'kapso rede');
  await assert.rejects(k.enviarTexto({ numeroId: '1', para: '+55 21', texto: 'a' }), e => e.motivo === 'destino invalido');
  assert.equal(criarKapso({ chave: 'curta' }), null, 'sem chave de verdade, sem Kapso');
});
