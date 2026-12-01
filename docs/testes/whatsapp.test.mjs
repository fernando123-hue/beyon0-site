/* WHATSAPP (PR 1, a porta de entrada): /api/whatsapp recebe o aviso da Kapso, confere a assinatura (HMAC-SHA256 hex do corpo
   cru), descarta repetido, entende a mensagem e responde 200 rápido; o processar roda depois (waitUntil). Desligado por padrão.
   Especificação: docs/specs/2026-11-29-whatsapp-webhook.md. npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { receber, LIMITE_BYTES, ligado } from '../../api/whatsapp.mjs';
import { parse as lerJsonc } from '../../cloudflare/jsonc.mjs';
import { criarTransporte } from '../../api/_vendas/transporte.mjs';
import { TETO_CANAL_PADRAO, TETO_NUMERO } from '../../api/_whatsapp/responder.mjs';
import { assinaturaValida, lerMensagem, criarRepetidos, IDADE_MAX_MS, FUTURO_MAX_MS } from '../../api/_whatsapp/entrada.mjs';
import { criarRoteador, ROTAS } from '../../cloudflare/rotas.mjs';

const SEGREDO = 's'.repeat(40);
const ENV = { WHATSAPP_LIGADO: 'ligado', KAPSO_WEBHOOK_SEGREDO: SEGREDO };
const NUMERO = '16315551181';
const TEXTO = 'Oi, quanto custa um site para a minha clínica?';
const corpoDe = (extra = {}) => ({
  message: { id: 'wamid.HBgLMTYzMTU1NTExODEVAgASGBQzQTk', from: NUMERO, type: 'text', text: { body: TEXTO }, timestamp: String(Math.floor(Date.now() / 1000)) },
  conversation: { id: 'conv_123', phone_number: '+' + NUMERO, phone_number_id: '123456789012345' },
  is_new_conversation: true, phone_number_id: '123456789012345', ...extra
});
const assinar = (cru, segredo = SEGREDO) => createHmac('sha256', segredo).update(cru).digest('hex');
let chave = 0;
function pedido({ corpo = corpoDe(), cru, evento = 'whatsapp.message.received', assinatura, idem = 'idem-' + (++chave), metodo = 'POST', cabecalhos = {} } = {}) {
  const texto = cru !== undefined ? cru : JSON.stringify(corpo);
  const h = { 'content-type': 'application/json', 'x-webhook-event': evento, 'x-forwarded-for': '203.0.113.' + (chave % 200), ...cabecalhos };
  if (idem) h['x-idempotency-key'] = idem;
  const a = assinatura === undefined ? assinar(texto) : assinatura;
  if (a !== null) h['x-webhook-signature'] = a;
  return new Request('https://beyonzero.com.br/api/whatsapp', { method: metodo, headers: h, body: metodo === 'POST' ? texto : undefined });
}
/* o ctx do Worker de mentira: guarda as promessas do waitUntil para o teste esperar */
const ctxFalso = () => { const fila = []; return { fila, waitUntil: p => fila.push(p) }; };
const registro = () => { const linhas = []; return { linhas, log: (...a) => linhas.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) }; };
/* (PR 2a) o processar recebe a LISTA de mensagens da entrega (uma, ou o lote do buffer) */
const comProcessar = () => { const vistas = []; return { vistas, processar: async lista => { vistas.push(...lista); } }; };
async function chamar(req, env = ENV, extra = {}) {
  const ctx = ctxFalso(), p = comProcessar(), r = registro();
  const resp = await receber(req, env, ctx, { processar: p.processar, log: r.log, repetidos: criarRepetidos(), ...extra });
  await Promise.all(ctx.fila);
  return { resp, corpo: await resp.json().catch(() => null), vistas: p.vistas, linhas: r.linhas, ctx };
}

/* ---- desligado e configuração ---- */
test('desligado (sem WHATSAPP_LIGADO=ligado): 404 igual a rota que não existe, nada roda', async () => {
  for (const env of [{}, { WHATSAPP_LIGADO: '1', KAPSO_WEBHOOK_SEGREDO: SEGREDO }, { WHATSAPP_LIGADO: 'sim', KAPSO_WEBHOOK_SEGREDO: SEGREDO }]) {
    const c = await chamar(pedido(), env);
    assert.equal(c.resp.status, 404, JSON.stringify(env));
    assert.equal(c.vistas.length, 0);
  }
});
test('ligado sem segredo ou com segredo curto: 404 (não anuncia) e log "sem segredo", nada roda', async () => {
  for (const s of [undefined, '', 'curto'.repeat(6)]) {
    const c = await chamar(pedido(), { WHATSAPP_LIGADO: 'ligado', KAPSO_WEBHOOK_SEGREDO: s });
    assert.equal(c.resp.status, 404);
    assert.equal(c.vistas.length, 0);
    assert.ok(c.linhas.some(l => /sem segredo/.test(l)), c.linhas.join('\n'));
  }
});
test('ligada, só POST: GET é 405', async () => {
  const c = await chamar(pedido({ metodo: 'GET' }));
  assert.equal(c.resp.status, 405);
});

/* ---- assinatura ---- */
test('assinatura ausente, errada, de outro corpo, de outro segredo ou fora do formato: 401 sem chamar o processar', async () => {
  const cru = JSON.stringify(corpoDe());
  const casos = {
    ausente: pedido({ assinatura: null }),
    errada: pedido({ assinatura: '0'.repeat(64) }),
    outroCorpo: pedido({ cru, assinatura: assinar(cru + ' ') }),
    outroSegredo: pedido({ cru, assinatura: assinar(cru, 'x'.repeat(40)) }),
    comPrefixo: pedido({ cru, assinatura: 'sha256=' + assinar(cru) }),
    curta: pedido({ cru, assinatura: assinar(cru).slice(0, 63) }),
    naoHex: pedido({ cru, assinatura: 'z'.repeat(64) })
  };
  for (const [nome, req] of Object.entries(casos)) {
    const c = await chamar(req);
    assert.equal(c.resp.status, 401, nome);
    assert.equal(c.vistas.length, 0, nome);
  }
});
test('assinatura em MAIÚSCULAS (hex é hex) vale; o corpo é conferido CRU (espaços e ordem das chaves contam)', async () => {
  const cru = '{ "message" : ' + JSON.stringify(corpoDe().message) + ', "phone_number_id": "123456789012345", "conversation": {"id":"conv_1"} }';
  const c = await chamar(pedido({ cru, assinatura: assinar(cru).toUpperCase() }));
  assert.equal(c.resp.status, 200);
  assert.equal(c.vistas.length, 1);
});
test('assinaturaValida: corpo em bytes (acentos), tempo constante e nunca lança com entrada estranha', () => {
  const cru = Buffer.from(JSON.stringify({ texto: 'ação é ótima' }), 'utf8');
  assert.equal(assinaturaValida(cru, assinar(cru), SEGREDO), true);
  for (const a of [null, undefined, 42, {}, '', 'g'.repeat(64)]) assert.equal(assinaturaValida(cru, a, SEGREDO), false, String(a));
  assert.equal(assinaturaValida(cru, assinar(cru), ''), false, 'segredo vazio nunca vale');
});

/* ---- a mensagem ---- */
test('mensagem de texto assinada: 200 rápido e o processar recebe só o que importa', async () => {
  const c = await chamar(pedido());
  assert.equal(c.resp.status, 200);
  assert.deepEqual(c.corpo, { ok: true });
  /* (Z1b) o horário da própria mensagem (message.timestamp, no corpo assinado) vai junto: é dele que o responder tira a hora do "aceito" */
  assert.equal(c.vistas.length, 1);
  const { horario, ...resto } = c.vistas[0];
  assert.ok(Number.isInteger(horario) && Math.abs(horario - Date.now()) < 60e3, 'horario em ms, o da mensagem');
  assert.deepEqual(resto, { id: 'wamid.HBgLMTYzMTU1NTExODEVAgASGBQzQTk', de: NUMERO, texto: TEXTO, tipo: 'text', numeroId: '123456789012345', conversaId: 'conv_123', nova: true });
});
test('o processar roda DEPOIS da resposta (waitUntil): a resposta não espera por ele', { timeout: 3000 }, async () => {
  let soltar; const preso = new Promise(ok => { soltar = ok; });
  const ctx = ctxFalso();
  const resp = await receber(pedido(), ENV, ctx, { processar: () => preso, log: () => {}, repetidos: criarRepetidos() });
  assert.equal(resp.status, 200);
  assert.equal(ctx.fila.length, 1, 'o trabalho foi para o waitUntil');
  soltar();
  await Promise.all(ctx.fila);
});
test('sem ctx (servidor local): o processar é aguardado antes de responder', async () => {
  const vistas = [];
  const resp = await receber(pedido(), ENV, undefined, { processar: async lista => { vistas.push(...lista.map(m => m.id)); }, log: () => {}, repetidos: criarRepetidos() });
  assert.equal(resp.status, 200);
  assert.equal(vistas.length, 1);
});
test('erro dentro do processar: a resposta segue 200 (a Kapso não reenvia) e o log não leva a mensagem do erro', async () => {
  const c = await chamar(pedido(), ENV, { processar: async () => { throw new Error('vazou ' + TEXTO); } });
  assert.equal(c.resp.status, 200);
  assert.ok(c.linhas.some(l => /processar falhou/.test(l)));
  assert.ok(!c.linhas.some(l => l.includes(TEXTO) || l.includes('vazou')), c.linhas.join('\n'));
});
test('mensagem que não é texto (imagem, áudio): aceita, sem texto, marcada sem_texto', async () => {
  const corpo = corpoDe(); corpo.message = { id: 'wamid.imagem1', from: NUMERO, type: 'image', image: { id: 'm1' } };
  const c = await chamar(pedido({ corpo }));
  assert.equal(c.resp.status, 200);
  assert.equal(c.vistas.length, 1);
  assert.equal(c.vistas[0].texto, null);
  assert.equal(c.vistas[0].tipo, 'image');
  assert.equal(c.vistas[0].semTexto, true);
});
test('número ausente (BSUID): aceita com de = null (a doc avisa que pode faltar)', async () => {
  const corpo = corpoDe(); delete corpo.message.from;
  const c = await chamar(pedido({ corpo }));
  assert.equal(c.resp.status, 200);
  assert.equal(c.vistas[0].de, null);
});

/* ---- eventos, lote e formato: assinado = é a Kapso; 200 para não reenviar ---- */
test('evento que não é mensagem recebida (status, conversa): 200 ignorado, processar não roda', async () => {
  for (const evento of ['whatsapp.message.delivered', 'whatsapp.message.read', 'whatsapp.conversation.created', '', 'whatsapp.message.received.x']) {
    const c = await chamar(pedido({ evento }));
    assert.equal(c.resp.status, 200, evento);
    assert.deepEqual(c.corpo, { ok: true, ignorado: 'evento' }, evento);
    assert.equal(c.vistas.length, 0, evento);
  }
});
test('lote (buffer da Kapso, PR 2a): as mensagens válidas vão JUNTAS ao processar; repetida e fora do formato ficam de fora', async () => {
  const a = corpoDe(), b = corpoDe(), ruim = corpoDe();
  a.message.id = 'wamid.lote-a'; b.message.id = 'wamid.lote-b'; b.message.text.body = 'segunda';
  delete ruim.message.id;
  const c = await chamar(pedido({ corpo: { type: 'whatsapp.message.received', batch: true, data: [a, b, ruim] }, cabecalhos: { 'x-webhook-batch': 'true' } }));
  assert.equal(c.resp.status, 200);
  assert.deepEqual(c.corpo, { ok: true });
  assert.deepEqual(c.vistas.map(m => m.id), ['wamid.lote-a', 'wamid.lote-b']);
  assert.ok(c.linhas.some(l => /formato/.test(l)), 'o item ruim vai ao log');
  const evento = await chamar(pedido({ evento: '', corpo: { type: 'whatsapp.message.received', batch: true, data: [corpoDe()] } }));
  assert.equal(evento.vistas.length, 1, 'o evento do lote também vale pelo type do corpo (assinado)');
});
test('lote fora do formato (sem data, vazio, mais de 50) e lote só de repetidas: 200 sem processar', async () => {
  for (const corpo of [{ batch: true, type: 'whatsapp.message.received' }, { batch: true, type: 'whatsapp.message.received', data: [] }, { batch: true, type: 'whatsapp.message.received', data: Array.from({ length: 51 }, corpoDe) }]) {
    const c = await chamar(pedido({ corpo }));
    assert.deepEqual(c.corpo, { ok: true, ignorado: 'formato' });
    assert.equal(c.vistas.length, 0);
  }
  const repetidos = criarRepetidos();
  const p = comProcessar();
  const item = corpoDe();
  await receber(pedido({ corpo: { batch: true, type: 'whatsapp.message.received', data: [item] } }), ENV, undefined, { processar: p.processar, log: () => {}, repetidos });
  const r = await receber(pedido({ corpo: { batch: true, type: 'whatsapp.message.received', data: [item] } }), ENV, undefined, { processar: p.processar, log: () => {}, repetidos });
  assert.deepEqual(await r.json(), { ok: true, repetido: true });
  assert.equal(p.vistas.length, 1);
});
test('corpo fora do formato, mas assinado: 200 ignorado com o motivo no log', async () => {
  const semId = corpoDe(); delete semId.message.id;
  const idEstranho = corpoDe(); idEstranho.message.id = 'x'.repeat(300);
  const numeroEstranho = corpoDe(); numeroEstranho.message.from = '+55 (11) 9';
  const textoGrande = corpoDe(); textoGrande.message.text.body = 'a'.repeat(4097);
  const semNumeroId = corpoDe(); delete semNumeroId.phone_number_id; delete semNumeroId.conversation.phone_number_id;
  const casos = { naoJson: pedido({ cru: '{quebrado' }), lista: pedido({ cru: '[]' }), semMensagem: pedido({ corpo: { phone_number_id: '1' } }), semId: pedido({ corpo: semId }), idEstranho: pedido({ corpo: idEstranho }), numeroEstranho: pedido({ corpo: numeroEstranho }), textoGrande: pedido({ corpo: textoGrande }), semNumeroId: pedido({ corpo: semNumeroId }) };
  for (const [nome, req] of Object.entries(casos)) {
    const c = await chamar(req);
    assert.equal(c.resp.status, 200, nome);
    assert.deepEqual(c.corpo, { ok: true, ignorado: 'formato' }, nome);
    assert.equal(c.vistas.length, 0, nome);
    assert.ok(c.linhas.some(l => /formato/.test(l)), nome);
  }
});
test('lerMensagem: não aceita protótipo nem tipos trocados', () => {
  assert.equal(lerMensagem(null).ok, false);
  assert.equal(lerMensagem(JSON.parse('{"__proto__":{"id":"x"},"phone_number_id":"1"}')).ok, false);
  const c = corpoDe(); c.message.text = { body: 42 };
  assert.equal(lerMensagem(c).ok, false);
});
test('corpo grande demais: 413 sem chamar o processar', async () => {
  const corpo = corpoDe(); corpo.message.text.body = 'a'.repeat(LIMITE_BYTES);
  const c = await chamar(pedido({ corpo }));
  assert.equal(c.resp.status, 413);
  assert.equal(c.vistas.length, 0);
});

/* ---- repetido ---- */
test('mesma mensagem de novo, MESMO com outra X-Idempotency-Key (o cabeçalho não é assinado): 200 repetido, o processar roda uma vez só', async () => {
  const repetidos = criarRepetidos();
  const p = comProcessar();
  const deps = { processar: p.processar, log: () => {}, repetidos };
  const a = await receber(pedido({ idem: 'primeira' }), ENV, undefined, deps);
  const b = await receber(pedido({ idem: 'trocada-por-quem-capturou' }), ENV, undefined, deps);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.deepEqual(await b.json(), { ok: true, repetido: true });
  assert.equal(p.vistas.length, 1);
});
test('sem X-Idempotency-Key: o repetido vem do mesmo jeito (pelo id da mensagem)', async () => {
  const repetidos = criarRepetidos();
  const p = comProcessar();
  const deps = { processar: p.processar, log: () => {}, repetidos };
  await receber(pedido({ idem: null }), ENV, undefined, deps);
  await receber(pedido({ idem: null }), ENV, undefined, deps);
  assert.equal(p.vistas.length, 1);
});
test('assinatura errada NÃO marca a chave como vista (quem não tem o segredo não bloqueia a entrega verdadeira)', async () => {
  const repetidos = criarRepetidos();
  const p = comProcessar();
  const deps = { processar: p.processar, log: () => {}, repetidos };
  await receber(pedido({ idem: 'alvo', assinatura: '0'.repeat(64) }), ENV, undefined, deps);
  await receber(pedido({ idem: 'alvo' }), ENV, undefined, deps);
  assert.equal(p.vistas.length, 1);
});
test('criarRepetidos: esquece depois do prazo e tem teto de memória', () => {
  const r = criarRepetidos({ max: 3, ttlMs: 1000 });
  assert.equal(r('a', 0), false);
  assert.equal(r('a', 500), true);
  assert.equal(r('a', 1501), false, 'passou do prazo');
  for (const k of ['b', 'c', 'd', 'e']) r(k, 2000);
  assert.ok(r.tamanho() <= 3);
});

/* ---- o log não leva dado pessoal ---- */
test('log: nunca o número, o texto nem o corpo; só o resumo (evento, tamanho, tipo, 8 caracteres do hash do número)', async () => {
  const todas = [];
  for (const req of [pedido(), pedido({ assinatura: '0'.repeat(64) }), pedido({ evento: 'whatsapp.message.read' }), pedido({ cabecalhos: { 'x-webhook-batch': 'true' } })]) {
    const c = await chamar(req, ENV, { processar: undefined });   /* o processar de verdade (anota): é ele que escreve o resumo */
    todas.push(...c.linhas);
  }
  const tudo = todas.join('\n');
  assert.ok(!tudo.includes(NUMERO), 'número no log');
  assert.ok(!tudo.includes(TEXTO), 'texto no log');
  assert.ok(!tudo.includes('wamid.'), 'id da mensagem no log');
  assert.ok(!tudo.includes(createHash('sha256').update(NUMERO).digest('hex').slice(0, 8)), 'hash sem chave do número (desfaz por força bruta)');
  assert.ok(todas.some(l => /"numero":"[0-9a-f]{12}"/.test(l)), 'o resumo do número com chave aparece para cruzar linhas');
});

/* ---- pelo roteador do Worker ---- */
test('a rota existe no Worker, recebe o ctx (waitUntil) e o corpo chega cru até a assinatura', async () => {
  assert.ok(ROTAS.whatsapp, 'rota whatsapp na tabela');
  assert.equal(ROTAS.whatsapp.ctx, true);
  assert.ok(ROTAS.whatsapp.limite >= 3 * LIMITE_BYTES);
  const rotear = criarRoteador(ROTAS);
  const ctx = ctxFalso();
  const r = await rotear(pedido(), ENV, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000');
  const desligado = await rotear(pedido(), {}, ctxFalso());
  assert.equal(desligado.status, 404);
});

/* ---- achados das revisões (29/11) ---- */
test('mensagem velha (horário da própria mensagem, no corpo assinado) ou do futuro: 200 ignorado; sem horário: aceita', async () => {
  const agora = Date.now();
  const comTs = ms => { const c = corpoDe(); c.message.timestamp = String(Math.floor(ms / 1000)); return c; };
  const velha = await chamar(pedido({ corpo: comTs(agora - IDADE_MAX_MS - 60e3) }));
  const futuro = await chamar(pedido({ corpo: comTs(agora + 10 * 60e3) }));
  for (const [nome, c] of [['velha', velha], ['futuro', futuro]]) {
    assert.equal(c.resp.status, 200, nome);
    assert.deepEqual(c.corpo, { ok: true, ignorado: 'formato' }, nome);
    assert.equal(c.vistas.length, 0, nome);
  }
  assert.ok(velha.linhas.some(l => /mensagem velha/.test(l)));
  const semTs = corpoDe(); delete semTs.message.timestamp;
  assert.equal((await chamar(pedido({ corpo: semTs }))).vistas.length, 1, 'sem horário a idade não é conferida');
  const recente = await chamar(pedido({ corpo: comTs(agora - 60e3) }));
  assert.equal(recente.vistas.length, 1, '1 min atrás vale (as novas tentativas vêm em até ~50 s)');
});
test('formatos tolerados (revisão técnica): número com "+", phone_number_id em UUID, is_new_conversation dentro da conversa', async () => {
  const c = corpoDe();
  c.message.from = '+' + NUMERO;
  c.phone_number_id = '0b6a1f9e-5c2d-4e8f-9a7b-3c1d2e4f5a6b';
  delete c.is_new_conversation; c.conversation.is_new_conversation = true;
  const r = await chamar(pedido({ corpo: c }));
  assert.equal(r.vistas.length, 1);
  assert.equal(r.vistas[0].de, NUMERO, 'o "+" sai');
  assert.equal(r.vistas[0].numeroId, '0b6a1f9e-5c2d-4e8f-9a7b-3c1d2e4f5a6b');
  assert.equal(r.vistas[0].nova, true);
});
test('Content-Length mentindo para mais: 413 antes de ler o corpo', async () => {
  let leu = false;
  const falso = { method: 'POST', url: 'https://beyonzero.com.br/api/whatsapp', headers: new Headers({ 'content-length': '999999', 'x-forwarded-for': '203.0.113.250' }), arrayBuffer: async () => { leu = true; return new ArrayBuffer(0); } };
  const r = await receber(falso, ENV, undefined, { processar: async () => {}, log: () => {}, repetidos: criarRepetidos() });
  assert.equal(r.status, 413);
  assert.equal(leu, false);
});
test('cabeçalho de evento estranho (não assinado) vai ao log só como "outro"', async () => {
  const c = await chamar(pedido({ evento: 'x<script>' + 'a'.repeat(80) }));
  assert.deepEqual(c.corpo, { ok: true, ignorado: 'evento' });
  assert.ok(c.linhas.some(l => l.includes('"evento":"outro"')), c.linhas.join('\n'));
  assert.ok(!c.linhas.some(l => l.includes('script')));
});
test('desligada, pelo roteador do Worker: GET, POST e OPTIONS dão 404 igual a rota que não existe (sem allow)', async () => {
  const rotear = criarRoteador(ROTAS);
  for (const method of ['GET', 'POST', 'OPTIONS', 'PUT', 'DELETE', 'HEAD']) {   /* (segurança, rodada 2) PUT/DELETE/HEAD davam 405 com allow */
    const r = await rotear(new Request('https://beyonzero.com.br/api/whatsapp', { method, body: method === 'POST' ? '{}' : undefined }), {}, ctxFalso());
    const inexistente = await rotear(new Request('https://beyonzero.com.br/api/naoexiste', { method, body: method === 'POST' ? '{}' : undefined }), {}, ctxFalso());
    assert.equal(r.status, 404, method);
    assert.equal(r.status, inexistente.status, method);
    assert.equal(r.headers.get('allow'), null, method);
    assert.deepEqual(await r.json(), await inexistente.json(), method);
  }
});

/* ---- achados das revisões, rodada 2 (29/11) ---- */
test('idade em outros formatos do horário: ms (13 dígitos) e ISO valem; formato que não dá para ler aceita, mas avisa no log', async () => {
  const agora = Date.now();
  const comTs = ts => { const c = corpoDe(); c.message.timestamp = ts; return c; };
  const velhoMs = await chamar(pedido({ corpo: comTs(String(agora - IDADE_MAX_MS - 60e3)) }));
  const velhoIso = await chamar(pedido({ corpo: comTs(new Date(agora - IDADE_MAX_MS - 60e3).toISOString()) }));
  const velhoNumero = await chamar(pedido({ corpo: comTs(Math.floor((agora - IDADE_MAX_MS - 60e3) / 1000)) }));
  for (const [nome, c] of [['ms', velhoMs], ['iso', velhoIso], ['número', velhoNumero]]) {
    assert.deepEqual(c.corpo, { ok: true, ignorado: 'formato' }, nome);
    assert.equal(c.vistas.length, 0, nome);
  }
  const recenteIso = await chamar(pedido({ corpo: comTs(new Date(agora - 30e3).toISOString()) }));
  assert.equal(recenteIso.vistas.length, 1, 'ISO recente vale');
  const estranho = await chamar(pedido({ corpo: comTs('ontem às 10h') }));
  assert.equal(estranho.vistas.length, 1, 'formato desconhecido: a mensagem não se perde');
  assert.ok(estranho.linhas.some(l => /horário não conferível/.test(l)), 'mas o log avisa que a idade não valeu');
  assert.ok(!estranho.linhas.some(l => l.includes('ontem')), 'sem o conteúdo do campo no log');
});
test('o prazo padrão do repetido cobre a idade máxima mais a tolerância do futuro (revisão técnica, rodada 2)', () => {
  const r = criarRepetidos();
  assert.equal(r('a', 0), false);
  assert.equal(r('a', IDADE_MAX_MS + FUTURO_MAX_MS - 1000), true, 'aos 19 min ainda é repetido');
  assert.equal(r('b', 0), false);
  assert.equal(r('b', IDADE_MAX_MS + FUTURO_MAX_MS + 1000), false, 'depois dos 20 min esquece (e a régua de idade já recusa)');
});
test('freio: a rajada vira 429 e o log ganha EXATAMENTE uma linha por minuto, não uma por pedido', async () => {
  const linhas = [];
  const original = console.error;
  console.error = (...a) => linhas.push(a.join(' '));
  const rajada = async (agora, n) => {
    let n429 = 0;
    for (let i = 0; i < n; i++) {
      const req = new Request('https://beyonzero.com.br/api/whatsapp', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.77' }, body: '{}' });
      if ((await receber(req, ENV, undefined, { processar: async () => {}, repetidos: criarRepetidos(), agora })).status === 429) n429++;
    }
    return n429;
  };
  try {
    const n1 = await rajada(1e12, 620);
    assert.equal(n1, 20, 'acima de 600/min do mesmo IP sai 429');
    assert.equal(linhas.filter(l => /freado/.test(l)).length, 1, 'a 1ª rajada escreve uma linha');
    await rajada(1e12 + 1000, 30);
    assert.equal(linhas.filter(l => /freado/.test(l)).length, 1, 'dentro do mesmo minuto, nenhuma linha a mais');
    const n3 = await rajada(1e12 + 2 * 61e3, 620);
    assert.equal(n3, 20, 'janela nova do freio');
    assert.equal(linhas.filter(l => /freado/.test(l)).length, 2, 'passado o minuto, mais uma linha');
  } finally { console.error = original; }
});
test('ligada SEM segredo, pelo roteador: oculta em qualquer método (sem 405 com allow) e um aviso por instância no log', async () => {
  const rotear = criarRoteador(ROTAS);
  for (const method of ['GET', 'POST', 'OPTIONS', 'PUT']) {
    const r = await rotear(new Request('https://beyonzero.com.br/api/whatsapp', { method, body: ['POST', 'PUT'].includes(method) ? '{}' : undefined }), { WHATSAPP_LIGADO: 'ligado' }, ctxFalso());
    assert.equal(r.status, 404, method);
    assert.equal(r.headers.get('allow'), null, method);
  }
  const linhas = [];
  const { oculta } = await import('../../api/whatsapp.mjs');
  assert.equal(oculta({ WHATSAPP_LIGADO: 'ligado', KAPSO_WEBHOOK_SEGREDO: SEGREDO }, l => linhas.push(l)), false, 'ligada e com segredo: aparece');
  assert.equal(oculta({}, l => linhas.push(l)), true);
});

/* ---- LIGAR em produção (30/11; dono 30/11 ~10h20: testar primeiro no número sandbox da Kapso). O interruptor mora no wrangler.jsonc
   (versão e revisão; valor posto no painel da Cloudflare é sobrescrito a cada publicação). Desligar = "" no bloco da produção (PR de uma linha) ---- */
const WRANGLER = lerJsonc(readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8'));
const BLOCOS_PREVIA = [['staging (env.previa)', WRANGLER.env.previa.vars], ['prévias de branch (env.previa.previews)', WRANGLER.env.previa.previews.vars]];
const SUPABASE_FALSO = { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_CHAVE_SECRETA: 'sb_secret_' + 'x'.repeat(30) };
const RAIZ = new URL('../../', import.meta.url);
const fontes = pasta => readdirSync(new URL(pasta, RAIZ), { recursive: true }).map(f => pasta + String(f).replaceAll('\\', '/')).filter(f => /\.m?js$/.test(f));
const ler = f => readFileSync(new URL(f, RAIZ), 'utf8');
/* troca o fetch global por um falso durante fn (o transporte e a Kapso usam o global) e devolve as URLs pedidas */
async function comFetch(falso, fn) {
  const original = globalThis.fetch, urls = [];
  globalThis.fetch = async (u, init) => { urls.push(String(u)); return falso(String(u), init); };
  try { await fn(urls); } finally { globalThis.fetch = original; }
  return urls;
}

test('LIGAR: a produção liga o canal com a palavra exata (WHATSAPP_LIGADO = "ligado")', () => {
  assert.equal(WRANGLER.vars.WHATSAPP_LIGADO, 'ligado');
  assert.equal(ligado(WRANGLER.vars), true);
});
test('LIGAR: o staging e as prévias de branch ficam DESLIGADOS, com a var vazia escrita (a Kapso aponta só para a produção)', () => {
  for (const [nome, vars] of BLOCOS_PREVIA) {
    assert.equal(vars.WHATSAPP_LIGADO, '', nome);
    assert.equal(ligado(vars), false, nome);
  }
});
test('LIGAR: só a palavra exata liga; caixa, espaço, sinônimo ou outro tipo = desligado', () => {
  for (const v of [undefined, null, '', ' ', 'Ligado', 'LIGADO', ' ligado', 'ligado ', 'ligado\n', 'ligada', '1', 'true', 'sim', 'on', true, 1, ['ligado'], { toString: () => 'ligado' }]) {
    assert.equal(ligado({ WHATSAPP_LIGADO: v }), false, JSON.stringify(String(v)));
  }
  assert.equal(ligado(null), false);
  assert.equal(ligado(undefined), false);
  assert.equal(ligado({ WHATSAPP_LIGADO: 'ligado' }), true);
});
test('LIGAR: nenhum segredo da Kapso em vars de bloco nenhum (são segredos do Worker) e o teto do canal fica no padrão do código', () => {
  for (const vars of [WRANGLER.vars, ...BLOCOS_PREVIA.map(b => b[1])]) {
    for (const k of ['KAPSO_API_KEY', 'KAPSO_WEBHOOK_SEGREDO', 'WHATSAPP_TETO_DIA']) assert.ok(!(k in vars), k + ' em vars');
  }
  assert.equal(TETO_CANAL_PADRAO, 100, 'respostas do canal em 24 h (~US$ 0,05 cada)');
  assert.equal(TETO_NUMERO, 30, 'respostas por número em 24 h');
});
test('LIGAR: com as vars REAIS da produção e SEM o segredo do webhook, a rota some (404 em todo método, sem allow) e nada roda', async () => {
  const rotear = criarRoteador(ROTAS);
  for (const segredo of [undefined, '', 'curto'.repeat(6)]) {
    const env = { ...WRANGLER.vars, ...(segredo === undefined ? {} : { KAPSO_WEBHOOK_SEGREDO: segredo }) };
    for (const metodo of ['GET', 'POST', 'OPTIONS', 'PUT']) {
      const r = await rotear(pedido({ metodo }), env, ctxFalso());
      assert.equal(r.status, 404, metodo + ' ' + JSON.stringify(segredo));
      assert.equal(r.headers.get('allow'), null, metodo);
    }
    const c = await chamar(pedido(), env);
    assert.equal(c.resp.status, 404);
    assert.equal(c.vistas.length, 0);
  }
});
test('LIGAR: com as vars reais + o segredo, assinatura ausente, errada ou feita com outro segredo = 401 e nada roda', async () => {
  const env = { ...WRANGLER.vars, KAPSO_WEBHOOK_SEGREDO: SEGREDO };
  const cru = JSON.stringify(corpoDe());
  const trocada = assinar(cru).slice(0, -1) + (assinar(cru).endsWith('0') ? '1' : '0');   /* (maiúsculas são o mesmo hex: aceitar é certo) */
  for (const assinatura of [null, '', '0'.repeat(64), assinar('{}'), assinar(cru, 'x'.repeat(40)), trocada, assinar(cru) + '00']) {
    const c = await chamar(pedido({ cru, assinatura }), env);
    assert.equal(c.resp.status, 401, JSON.stringify(assinatura));
    assert.equal(c.vistas.length, 0);
  }
  const certo = await chamar(pedido(), env);
  assert.equal(certo.resp.status, 200);
  assert.equal(certo.vistas.length, 1, 'assinada certa: segue para o processar');
});
test('LIGAR: com as vars reais + o segredo mas SEM a chave da Kapso ou SEM o banco, ninguém recebe resposta (só anota no log, sem rede)', async () => {
  for (const extra of [{}, { KAPSO_API_KEY: 'k'.repeat(32) }, SUPABASE_FALSO]) {
    const urls = await comFetch(() => { throw new Error('rede proibida aqui'); }, async () => {
      const c = await chamar(pedido(), { ...WRANGLER.vars, KAPSO_WEBHOOK_SEGREDO: SEGREDO, ...extra }, { processar: undefined });
      assert.equal(c.resp.status, 200);
      assert.ok(c.linhas.some(l => /^recebida/.test(l)), c.linhas.join('\n'));
    });
    assert.deepEqual(urls, [], Object.keys(extra).join(','));
  }
});
test('LIGAR: o canal só RESPONDE (janela de 24 h): o único envio pela Kapso é o do responder do webhook; nenhuma rotina, cron ou outra rota envia', () => {
  const codigo = [...fontes('api/'), ...fontes('cloudflare/')];
  assert.deepEqual(codigo.filter(f => /\.enviarTexto\s*\(/.test(ler(f))), ['api/_whatsapp/responder.mjs']);
  assert.deepEqual(codigo.filter(f => /kapso\.mjs['"]|api\.kapso\.ai/.test(ler(f))).sort(), ['api/_whatsapp/kapso.mjs', 'api/_whatsapp/responder.mjs', 'api/whatsapp.mjs']);
  assert.deepEqual(codigo.filter(f => /_whatsapp\/responder\.mjs['"]/.test(ler(f))), ['api/whatsapp.mjs'], 'o responder só nasce no webhook (mensagem que a pessoa mandou)');
  assert.ok(IDADE_MAX_MS <= 15 * 60e3, 'mensagem com mais de 15 min não é respondida');
});

/* (achado ao ligar, 30/11) o transporte de PRODUÇÃO (PostgREST, api/_vendas/transporte.mjs) só aceitava vendas_, pagamentos_, rotinas_ e atendente_:
   as funções do Zap (whatsapp_*) davam 22023 "função inválida" e TODA mensagem virava a frase fixa "Tive um problema". Os testes do Zap rodam no
   PGlite (__BZ_LOCAL), que não tem a lista: por isso ninguém viu. Aqui o transporte é o de produção, com o fetch falso.
   Os nomes vêm de DOIS lados (revisão técnica, 1): cada função app.* criada nas migrations (o que o banco tem) e cada nome literal que api/ pede
   (o que o código chama; nome por variável, como em fluxo-material.mjs, só aparece pelas migrations).
   (01/12) desistencia_* tinha o mesmo defeito (a desistência do cliente em 7 dias, fluxo de dinheiro): agora TODA função passa, sem exceção. O caminho
   inteiro da desistência pelo transporte de produção está em docs/testes/desistencia.test.mjs ("PRODUÇÃO"). */
const NOMES_DAS_MIGRATIONS = readdirSync(new URL('supabase/migrations/', RAIZ)).filter(f => f.endsWith('.sql'))
  .flatMap(f => [...ler('supabase/migrations/' + f).matchAll(/create\s+(?:or\s+replace\s+)?function\s+app\.([a-z_0-9]+)\s*\(/gi)].map(m => m[1].toLowerCase()));
const NOMES_DO_CODIGO = fontes('api/').flatMap(f => [...ler(f).matchAll(/\b(?:banco|rpc|bancoContado|bancoFinal|bancoBase|chamar)\(\s*'([a-z_0-9]+)'/g)].map(m => m[1]));
const NOMES_DO_BANCO = [...new Set([...NOMES_DAS_MIGRATIONS, ...NOMES_DO_CODIGO])].sort();
test('LIGAR: o transporte de produção aceita cada função app.* das migrations e cada nome que api/ chama (as do Zap, as da desistência e as que já aceitava)', async () => {
  assert.ok(NOMES_DAS_MIGRATIONS.length >= 100, 'achou as funções das migrations: ' + NOMES_DAS_MIGRATIONS.length);
  for (const n of NOMES_DO_CODIGO) assert.ok(NOMES_DAS_MIGRATIONS.includes(n), n + ': o código chama e nenhuma migration cria');
  const zap = NOMES_DO_BANCO.filter(n => n.startsWith('whatsapp_'));
  assert.ok(zap.length >= 9, 'achou as chamadas do Zap: ' + zap.join(', '));
  assert.deepEqual(NOMES_DO_BANCO.filter(n => n.startsWith('desistencia_')), ['desistencia_marcar', 'desistencia_pendentes', 'desistencia_preparar', 'desistencia_restante']);
  const nomes = NOMES_DO_BANCO;   /* (sem exceção: cada função que o banco tem e que o código chama atravessa o transporte) */
  const urls = await comFetch(() => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }), async () => {
    const rpc = criarTransporte(SUPABASE_FALSO);
    for (const n of nomes) assert.deepEqual(await rpc(n, {}), { ok: true }, n);
  });
  assert.deepEqual(urls, nomes.map(n => SUPABASE_FALSO.SUPABASE_URL + '/rest/v1/rpc/' + n));
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('whatsapp_x;drop', {}), e => e.codigo === '22023', 'a lista continua fechada');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('auth_qualquer', {}), e => e.codigo === '22023');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('desistencia_x;drop', {}), e => e.codigo === '22023');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('desistencia', {}), e => e.codigo === '22023', 'só o prefixo, sem nome');
});
