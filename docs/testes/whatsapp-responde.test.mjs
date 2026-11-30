/* O ZERO RESPONDE PELO WHATSAPP (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o responder com o banco REAL (PGlite
   + migrations), visitantes, Zero e Kapso falsos. Prova a ordem (guardar com o texto, a vez com posse, juntar as pendentes,
   a sessão, o IP do número, o envio, o estado), o orçamento de tempo (o waitUntil corta em 30 s), a rajada e a corrida do
   mesmo número, as falhas no meio (a pessoa nunca fica sem resposta), os tetos e o log sem conteúdo. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { novoBanco } from './_banco.mjs';
import { rpcDe, prepararOrg } from './_entrega.mjs';
import { criarResponder, ipDoNumero, SO_TEXTO, DEU_PROBLEMA, AVISO_IA, ORCAMENTO_MS, CORTE_MS, ENVIO_MS, FOLGA_SESSAO_MS } from '../../api/_whatsapp/responder.mjs';
import { criarKapso, ErroKapso, BASE_KAPSO, TEMPO_MS as KAPSO_MS } from '../../api/_whatsapp/kapso.mjs';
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
const responde = texto => new Response(JSON.stringify({ resposta: texto }), { status: 200 });

/* os falsos: visitantes (refresh que gira), o Zero (responde e conta) e a Kapso (guarda o que enviaria) */
function cenario({ zero, renovar, criar, kapsoFalha = null, banco = null, opcoes = {} } = {}) {
  const ctx = { criados: 0, renovados: [], chamadas: [], enviados: [], linhas: [] };
  const criarVisitantes = () => ({
    criar: criar || (async () => { ctx.criados++; return { token: 'tok-' + ctx.criados, refresh: 'ref-c' + ctx.criados, visitante_id: await novoUsuario() }; }),
    renovar: renovar || (async r => { ctx.renovados.push(r); return { token: 'tok-r', refresh: r + '+' }; })
  });
  const chamarZero = zero || (async req => {
    const corpo = JSON.parse(await req.text());
    ctx.chamadas.push({ token: req.headers.get('authorization'), ip: req.headers.get('x-forwarded-for'), conversa: corpo.conversa_id, texto: corpo.texto });
    return responde('Um site institucional fica R$ 4.900.');
  });
  const kapso = { async enviarTexto(e) { if (kapsoFalha) throw new ErroKapso(kapsoFalha); ctx.enviados.push(e); } };
  const log = (...a) => ctx.linhas.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  const responder = criarResponder({ banco: banco || rpc, criarVisitantes, chamarZero, kapso, segredo: SEGREDO, log, esperar: async () => {}, ...opcoes });
  return { ctx, responder };
}
const estadoDe = id => um('select estado, motivo, texto from privado.whatsapp_recebidas where message_id = $1', [id]);
const contato = n => um('select * from privado.whatsapp_contatos where numero = $1', [n]);
/* (PR 2b) a 1ª resposta de conversa nova leva o AVISO_IA na frente: provado no teste da 1ª mensagem; nos outros, comparado sem ele */
const semAviso = t => (typeof t === 'string' && t.startsWith(AVISO_IA + '\n\n') ? t.slice(AVISO_IA.length + 2) : t);
const textos = ctx => ctx.enviados.map(e => semAviso(e.texto));

test('1ª mensagem: guarda, cria visitante e conversa do Zero, pergunta com o token e o IP do número, responde e grava a sessão', async () => {
  const { ctx, responder } = cenario();
  const n = numero(), m = mensagem(n);
  await responder(m);
  assert.equal(ctx.criados, 1);
  assert.equal(ctx.chamadas.length, 1);
  assert.deepEqual([ctx.chamadas[0].token, ctx.chamadas[0].ip, ctx.chamadas[0].texto], ['Bearer tok-1', ipDoNumero(n, SEGREDO), m.texto]);
  assert.deepEqual(ctx.enviados, [{ numeroId: m.numeroId, para: n, texto: AVISO_IA + '\n\n' + 'Um site institucional fica R$ 4.900.' }], 'a 1ª resposta da conversa nova leva o aviso de IA (PR 2b)');
  assert.deepEqual(await estadoDe(m.id), { estado: 'respondida', motivo: null, texto: null }, 'o texto sai depois de respondida');
  const c = await contato(n);
  assert.deepEqual([c.refresh, c.ocupado_ate, c.posse], ['ref-c1', null, null], 'sessão gravada e vez devolvida');
  const conversa = await um('select origem_meio, origem_fonte from app.conversas where id = $1', [c.conversa_id]);
  assert.deepEqual([conversa.origem_meio, conversa.origem_fonte], ['mensagem', 'whatsapp']);
});
test('2ª mensagem do mesmo número: renova o refresh guardado, usa a MESMA conversa e grava o refresh novo', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  await responder(mensagem(n));
  const conversa = (await contato(n)).conversa_id;
  await responder(mensagem(n));
  assert.equal(ctx.criados, 1);
  assert.deepEqual(ctx.renovados, ['ref-c1']);
  assert.equal(ctx.chamadas[1].conversa, conversa);
  assert.equal((await contato(n)).refresh, 'ref-c1+');
});
test('repetida no banco (a mesma mensagem em outra instância): não pergunta nem responde de novo', async () => {
  const a = cenario(), b = cenario();
  const m = mensagem(numero());
  await a.responder(m);
  await b.responder(m);
  assert.equal(a.ctx.enviados.length + b.ctx.enviados.length, 1);
  assert.equal(b.ctx.chamadas.length, 0);
});
test('rajada no lote do buffer ("oi" + "quero um site"): UM turno do Zero com as duas juntas, UMA resposta, as duas respondidas', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  const a = mensagem(n, { texto: 'oi' }), b = mensagem(n, { texto: 'quero um site para a minha padaria' });
  await responder([a, b]);
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].texto, 'oi\nquero um site para a minha padaria');
  assert.equal(ctx.enviados.length, 1);
  for (const m of [a, b]) assert.equal((await estadoDe(m.id)).estado, 'respondida');
});
test('corrida do mesmo número: quem tem a vez responde também a que chegou no meio; nunca dois turnos juntos; sem "problema"', { timeout: 15000 }, async () => {
  let soltar; const preso = new Promise(ok => { soltar = ok; });
  let emCurso = 0, maxEmCurso = 0;
  const chamadas = [], enviados = [];
  const zero = async req => {
    emCurso++; maxEmCurso = Math.max(maxEmCurso, emCurso);
    const c = JSON.parse(await req.text()); chamadas.push(c.texto);
    if (c.texto === 'primeira') await preso;
    emCurso--;
    return responde('ok ' + c.texto);
  };
  const kapso = { async enviarTexto(e) { enviados.push(semAviso(e.texto)); } };
  const vis = { async criar() { return { token: 't', refresh: 'x', visitante_id: await novoUsuario() }; }, async renovar(r) { return { token: 't2', refresh: r + '!' }; } };
  const base = { banco: rpc, criarVisitantes: () => vis, chamarZero: zero, kapso, segredo: SEGREDO, log: () => {} };
  const r1 = criarResponder({ ...base, esperar: async () => {} });
  const r2 = criarResponder({ ...base, esperar: async () => { soltar(); await new Promise(ok => setTimeout(ok, 5)); } });
  const n = numero();
  const p1 = r1(mensagem(n, { texto: 'primeira' }));
  await new Promise(ok => setTimeout(ok, 30));   /* a 1ª já pegou a vez e está presa no Zero */
  const p2 = r2(mensagem(n, { texto: 'segunda' }));
  await Promise.all([p1, p2]);
  assert.equal(maxEmCurso, 1, 'nunca dois turnos do mesmo número ao mesmo tempo (contador dos dois responders)');
  assert.deepEqual([...chamadas].sort(), ['primeira', 'segunda']);
  assert.deepEqual([...enviados].sort(), ['ok primeira', 'ok segunda']);
  assert.ok(!enviados.includes(DEU_PROBLEMA));
});
test('sem a vez dentro do orçamento: desiste com a frase fixa (a pessoa nunca fica muda), falhou "sem vez" sem o texto; a próxima não repete a velha (revisão técnica, rodada 2)', async () => {
  let t = 0;
  const { ctx, responder } = cenario({ opcoes: { agora: () => t, esperar: async () => { t += 1500; } } });
  const n = numero();
  const v = await rpc('whatsapp_pegar_vez', { numero: n });   /* alguém segura a vez */
  const m1 = mensagem(n, { texto: 'primeira' });
  await responder(m1);
  assert.equal(ctx.chamadas.length, 0);
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
  assert.deepEqual(await estadoDe(m1.id), { estado: 'falhou', motivo: 'sem vez', texto: null });
  await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse });
  t = 0;
  const m2 = mensagem(n, { texto: 'segunda' });
  await responder(m2);
  assert.deepEqual(ctx.chamadas.map(c => c.texto), ['segunda']);
});
test('sem a vez, mas quem tem a vez já TOMOU a mensagem (está respondendo): desiste calado, sem "problema" em cima da resposta', { timeout: 5000 }, async () => {
  let t = 0;
  const n = numero();
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  let tomou = false;
  const esperar = async () => {
    t += 1500;
    if (tomou) return;
    tomou = true;
    const p = await rpc('whatsapp_pendentes', { numero: n, posse: v.posse });
    await rpc('whatsapp_tomar', { numero: n, posse: v.posse, ids: p.itens.map(x => x.message_id) });
  };
  const { ctx, responder } = cenario({ opcoes: { agora: () => t, esperar } });
  const m = mensagem(n, { texto: 'chegou no meio' });
  await responder(m);
  assert.equal(ctx.enviados.length, 0);
  assert.equal((await estadoDe(m.id)).estado, 'tratando', 'segue com quem tem a vez');
});
test('quem desiste entre a leitura das pendentes e o tomar: a desistida (que já ganhou a frase fixa) NÃO vai ao Zero', async () => {
  const n = numero();
  const velha = mensagem(n, { texto: 'desistida' }), nova = mensagem(n, { texto: 'segue' });
  await rpc('whatsapp_receber', { message_id: velha.id, numero: n, texto: velha.texto });
  const banco = async (nome, p) => {
    if (nome === 'whatsapp_tomar') await rpc('whatsapp_marcar', { ids: [velha.id], estado: 'falhou', motivo: 'sem vez', so_pendente: true });
    return rpc(nome, p);
  };
  const { ctx, responder } = cenario({ banco });
  await responder(nova);
  assert.deepEqual(ctx.chamadas.map(c => c.texto), ['segue']);
  assert.equal((await estadoDe(velha.id)).motivo, 'sem vez');
});
test('marcar falha no banco: as mensagens já respondidas NÃO voltam ao Zero na rodada seguinte (sem resposta dobrada)', async () => {
  const banco = async (nome, p) => { if (nome === 'whatsapp_marcar') throw Object.assign(new Error('x'), { codigo: 'XX000' }); return rpc(nome, p); };
  const { ctx, responder } = cenario({ banco });
  const m = mensagem(numero());
  await responder(m);
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.enviados.length, 1);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'sem marca', texto: null }, 'devolver a vez fecha a tomada sem marca: a próxima vez não a responde de novo');
});
test('a sessão que termina DEPOIS do tempo limite (Auth lento) ainda é gravada: o refresh novo não se perde (revisão técnica, rodada 3)', { timeout: 5000 }, async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  const lento = r => new Promise(ok => setTimeout(() => ok({ token: 'tok-l', refresh: r + '+lento' }), 400));
  const { ctx, responder } = cenario({ renovar: lento, opcoes: { orcamentoMs: 300, rodadaMinimaMs: 100, envioMs: 50, folgaSessaoMs: 1000 } });
  await responder(mensagem(n));
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
  assert.equal((await contato(n)).refresh, 'ref-c1+lento');
});
test('o que não coube no tempo (rajada longa): a sobra da própria entrega ganha a frase fixa, não fica muda (revisão técnica, rodada 3)', async () => {
  let t = 0;
  const zero = async req => { const c = JSON.parse(await req.text()); t += 20000; return responde('ok ' + c.texto.length); };
  const { ctx, responder } = cenario({ zero, opcoes: { agora: () => t } });
  const n = numero();
  const a = mensagem(n, { texto: 'a'.repeat(1200) }), b = mensagem(n, { texto: 'b'.repeat(1200) });
  await responder([a, b]);
  assert.deepEqual(textos(ctx), ['ok 1200', DEU_PROBLEMA]);
  assert.equal((await estadoDe(a.id)).estado, 'respondida');
  assert.deepEqual(await estadoDe(b.id), { estado: 'falhou', motivo: 'sem tempo', texto: null });
});
test('pendentes sem texto (áudio cuja marca falhou) não escondem as novas nem travam o número', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  for (let i = 0; i < 20; i++) await rpc('whatsapp_receber', { message_id: 'wamid.semtexto' + n + '.' + i, numero: n });
  await responder(mensagem(n, { texto: 'oi' }));
  assert.deepEqual(ctx.chamadas.map(c => c.texto), ['oi']);
});
test('abrir a sessão também cabe no orçamento: Auth preso = frase fixa a tempo, falhou "sem sessao", vez devolvida', { timeout: 5000 }, async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  const { ctx, responder } = cenario({ renovar: () => new Promise(() => {}), opcoes: { orcamentoMs: 300, rodadaMinimaMs: 100, envioMs: 50, folgaSessaoMs: 100 } });
  const m = mensagem(n);
  const t0 = Date.now();
  await responder(m);
  assert.ok(Date.now() - t0 < 2000, 'não espera para sempre');
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'sem sessao', texto: null });
  assert.equal((await contato(n)).ocupado_ate, null);
});
test('o banco falha ao guardar a mensagem: a pessoa recebe a frase fixa (a Kapso não manda de novo)', async () => {
  const banco = async (nome, p) => { if (nome === 'whatsapp_receber') throw Object.assign(new Error('x'), { codigo: 'XX000' }); return rpc(nome, p); };
  const { ctx, responder } = cenario({ banco });
  await responder(mensagem(numero()));
  assert.equal(ctx.chamadas.length, 0);
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
});
test('o canal passa de 80% do teto: alerta no log (para o dono ver antes de calar)', async () => {
  const { ctx, responder } = cenario({ opcoes: { tetoCanal: 1000 } });
  await responder(mensagem(numero()));
  assert.ok(!ctx.linhas.some(l => /alerta: canal/.test(l)), 'longe do teto: sem alerta');
  const { n: ja } = await um("select count(*)::int n from privado.whatsapp_recebidas where conta_canal and recebida_em > now() - interval '24 hours'");
  const b = cenario({ opcoes: { tetoCanal: ja + 2 } });
  await b.responder(mensagem(numero()));
  assert.equal(b.ctx.enviados.length, 1, 'ainda responde (abaixo do teto)');
  assert.ok(b.ctx.linhas.some(l => /alerta: canal/.test(l)));
});
test('refresh recusado (sessão perdida): visitante e conversa NOVOS, com log, e a resposta sai', async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  const antes = (await contato(n)).conversa_id;
  const { ctx, responder } = cenario({ renovar: async () => null });
  await responder(mensagem(n));
  assert.equal(ctx.criados, 1);
  assert.notEqual((await contato(n)).conversa_id, antes);
  assert.equal(ctx.enviados.length, 1);
  assert.ok(ctx.linhas.some(l => /sessão perdida/.test(l)));
});
test('o Zero recusa com frase de limite/etapa (409, 429, 503): a frase vai ao Zap; o 409 limpa a sessão (a próxima abre conversa nova)', async () => {
  for (const status of [409, 429, 503]) {
    const n = numero();
    const { ctx, responder } = cenario({ zero: async () => new Response(JSON.stringify({ erro: 'Esta conversa ficou longa. Deixe um recado.' }), { status }) });
    const m = mensagem(n);
    await responder(m);
    assert.deepEqual(textos(ctx), ['Esta conversa ficou longa. Deixe um recado. O recado fica no site, em beyonzero.com.br/orcamento.'], String(status) + ' (PR 2b: no Zap não há o botão; a saída diz onde fica o recado)');
    const e = await estadoDe(m.id);
    assert.deepEqual([e.estado, e.motivo], ['respondida', 'zero ' + status]);
    assert.equal((await contato(n)).conversa_id === null, status === 409, 'só o 409 limpa: ' + status);
  }
});
test('frases de TELA não vão ao Zap (401, 404, 413, 415, 400): frase fixa; 401 e 404 limpam a sessão', async () => {
  for (const status of [401, 404, 413, 415, 400]) {
    const n = numero();
    const { ctx, responder } = cenario({ zero: async () => new Response(JSON.stringify({ erro: 'Recarregue a página.' }), { status }) });
    await responder(mensagem(n));
    assert.deepEqual(textos(ctx), [DEU_PROBLEMA], String(status));
    assert.equal((await contato(n)).conversa_id === null, status === 401 || status === 404, 'limpa: ' + status);
  }
});
test('o Zero quebra (500, corpo ilegível): frase fixa e falhou', async () => {
  for (const r of [new Response(JSON.stringify({ erro: 'Erro interno.' }), { status: 500 }), new Response('<html>', { status: 502 })]) {
    const { ctx, responder } = cenario({ zero: async () => r });
    const m = mensagem(numero());
    await responder(m);
    assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
    assert.equal((await estadoDe(m.id)).estado, 'falhou');
  }
});
test('o Zero não responde a tempo: tempo limite pelo orçamento, frase fixa, falhou "zero tempo", vez devolvida', async () => {
  const n = numero();
  const { ctx, responder } = cenario({ zero: () => new Promise(() => {}), opcoes: { orcamentoMs: 300, rodadaMinimaMs: 100, envioMs: 50 } });
  const m = mensagem(n);
  const t0 = Date.now();
  await responder(m);
  assert.ok(Date.now() - t0 < 2000, 'não espera para sempre');
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
  const e = await estadoDe(m.id);
  assert.deepEqual([e.estado, e.motivo], ['falhou', 'zero tempo']);
  assert.equal((await contato(n)).ocupado_ate, null);
});
test('falha antes do Zero (renovar lança, criar devolve nada): a pessoa recebe a frase fixa e a vez é devolvida (revisão técnica, M3)', async () => {
  const n = numero();
  await cenario().responder(mensagem(n));
  const a = cenario({ renovar: async () => { throw Object.assign(new Error('auth fora'), { name: 'AuthIndisponivel' }); } });
  await a.responder(mensagem(n));
  assert.deepEqual(textos(a.ctx), [DEU_PROBLEMA]);
  assert.equal((await contato(n)).ocupado_ate, null);
  assert.equal((await contato(n)).refresh, 'ref-c1', 'o refresh guardado fica (não foi usado)');
  const b = cenario({ criar: async () => null });
  const m = mensagem(numero());
  await b.responder(m);
  assert.deepEqual(textos(b.ctx), [DEU_PROBLEMA]);
  assert.deepEqual(await estadoDe(m.id), { estado: 'falhou', motivo: 'sem sessao', texto: null }, 'a frase pediu para mandar de novo: a velha não vai junto da nova');
});
test('vendas_iniciar falha depois de criar o visitante: o visitante fica guardado e a próxima mensagem o reaproveita (sem órfão)', async () => {
  const n = numero();
  let quebra = true;
  const banco = async (nome, p) => { if (nome === 'vendas_iniciar' && quebra) throw Object.assign(new Error('x'), { codigo: 'XX000' }); return rpc(nome, p); };
  const a = cenario({ banco });
  await a.responder(mensagem(n));
  assert.deepEqual(textos(a.ctx), [DEU_PROBLEMA]);
  const c = await contato(n);
  assert.ok(c.visitante_id && c.refresh && c.conversa_id === null, 'visitante + refresh, sem conversa');
  quebra = false;
  const b = cenario({ banco });
  await b.responder(mensagem(n));
  assert.equal(b.ctx.criados, 0, 'não criou outro visitante');
  assert.deepEqual(b.ctx.renovados, ['ref-c1']);
  assert.ok((await contato(n)).conversa_id, 'a conversa abriu agora');
  assert.equal(b.ctx.chamadas.length, 1);
  assert.equal(b.ctx.chamadas[0].texto, 'Quanto custa um site para a minha clínica?', 'a 1ª ganhou a frase fixa e saiu da fila: não vai junto');
});
test('mensagem que não é texto (áudio): resposta fixa pedindo texto, sem IA nem sessão; reação e não suportada: silêncio', async () => {
  const { ctx, responder } = cenario();
  const audio = mensagem(numero(), { texto: null, tipo: 'audio', semTexto: true });
  await responder(audio);
  assert.equal(ctx.chamadas.length, 0); assert.equal(ctx.criados, 0);
  assert.deepEqual(textos(ctx), [SO_TEXTO]);
  assert.equal((await estadoDe(audio.id)).estado, 'respondida');
  const reacao = mensagem(numero(), { texto: null, tipo: 'reaction', semTexto: true });
  const outra = mensagem(numero(), { texto: null, tipo: 'unsupported', semTexto: true });
  await responder([reacao, outra]);
  assert.equal(ctx.enviados.length, 1, 'nada a mais');
  assert.equal(await estadoDe(reacao.id), undefined, 'nem guarda');
});
test('Kapso fora do ar: falhou com o motivo, a vez é devolvida e a sessão criada fica guardada (não lança)', async () => {
  const { responder } = cenario({ kapsoFalha: 'kapso 503' });
  const n = numero(), m = mensagem(n);
  await responder(m);
  const e = await estadoDe(m.id);
  assert.deepEqual([e.estado, e.motivo], ['falhou', 'kapso 503']);
  const c = await contato(n);
  assert.deepEqual([c.ocupado_ate, c.refresh], [null, 'ref-c1']);
});
test('tetos: o número no teto e o canal no teto não chegam ao Zero nem à Kapso', async () => {
  const n = numero();
  const a = cenario({ opcoes: { tetoNumero: 1 } });
  await a.responder(mensagem(n));
  await a.responder(mensagem(n));
  assert.equal(a.ctx.chamadas.length, 1, 'a 2ª do número passou do teto');
  const b = cenario({ opcoes: { tetoCanal: 0 } });
  await b.responder(mensagem(numero()));
  assert.equal(b.ctx.chamadas.length + b.ctx.enviados.length, 0);
  assert.ok(b.ctx.linhas.some(l => /teto do canal/.test(l)));
});
test('o pior caso cabe no corte de 30 s do waitUntil, com 2 s para o banco (revisão técnica, rodada 4)', () => {
  const BANCO = 2000;
  const sobra = ORCAMENTO_MS + BANCO + KAPSO_MS;                                  /* último turno no fim do orçamento + frase da sobra */
  const sessao = ORCAMENTO_MS - ENVIO_MS + FOLGA_SESSAO_MS + BANCO + KAPSO_MS;    /* sessão estourada + folga + frase fixa */
  for (const [nome, t] of [['sobra', sobra], ['sessão', sessao]]) assert.ok(t <= CORTE_MS, nome + ': ' + t);
});
test('lote com mais de 20 do mesmo número sem a vez: desiste de TODAS (em blocos de 20), uma frase só', async () => {
  let t = 0;
  const { ctx, responder } = cenario({ opcoes: { agora: () => t, esperar: async () => { t += 1500; } } });
  const n = numero();
  const v = await rpc('whatsapp_pegar_vez', { numero: n });
  const lote = Array.from({ length: 22 }, (_, i) => mensagem(n, { texto: 'parte ' + i }));
  await responder(lote);
  assert.deepEqual(textos(ctx), [DEU_PROBLEMA]);
  for (const m of lote) assert.equal((await estadoDe(m.id)).motivo, 'sem vez');
  await rpc('whatsapp_devolver_vez', { numero: n, posse: v.posse });
});
test('IP do número: estável, diferente entre números, privado (fd00::/8), um balde /64 por número, e depende do segredo', () => {
  const a = ipDoNumero('5521900000001', SEGREDO), b = ipDoNumero('5521900000002', SEGREDO);
  assert.equal(a, ipDoNumero('5521900000001', SEGREDO));
  assert.notEqual(a, b);
  assert.match(a, /^fd00:[0-9a-f]{4}:[0-9a-f]{4}:[0-9a-f]{4}::1$/);
  assert.notEqual(normalizarIp(a), normalizarIp(b));
  assert.notEqual(ipDoNumero('5521900000001', 'outro'.repeat(8)), a);
});
test('o log não leva número, texto, token nem refresh', async () => {
  const { ctx, responder } = cenario();
  const n = numero(), m = mensagem(n);
  await responder(m);
  await responder(m);
  await responder(mensagem(n, { texto: null, tipo: 'audio', semTexto: true }));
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
  assert.equal(criarKapso({ chave: 'curta' }), null);
});
