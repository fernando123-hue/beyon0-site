/* A PORTA DO WHATSAPP PELA API OFICIAL DA META (api/whatsapp.mjs + a linha em cloudflare/rotas.mjs).
   Provas: oculta (404 igual a rota inexistente) com qualquer peça da configuração faltando; verificação do webhook (GET); assinatura sobre o
   corpo cru; só mensagem recebida do nosso número; repetido; 200 rápido com o trabalho no waitUntil; id esquecido se o trabalho lançar;
   teto de corpo (na fronteira, antes da assinatura, antes de ler) e freio por IP; log de assinatura falsa limitado; export legado fechado; o log nunca leva número, texto, id nem corpo; o caminho de produção (sem processar injetado)
   só fala com o banco e com a Graph API. npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { receber, oculta, configuracao, LIMITE_BYTES, GET, POST } from '../../api/whatsapp.mjs';
import { criarRepetidos } from '../../api/_whatsapp/meta-entrada.mjs';
import { VERSAO_GRAPH } from '../../api/_whatsapp/meta-envio.mjs';
import { criarRoteador, ROTAS } from '../../cloudflare/rotas.mjs';

const T = Date.UTC(2026, 11, 10, 12, 0, 0);
const NUMERO_ID = '109876543210987';
const PESSOA = '5521999990001';
const SEGREDO_APP = 'a'.repeat(40), VERIFICACAO = 'v'.repeat(40), RESUMO = 'r'.repeat(40), TOKEN = 'EAAB' + 't'.repeat(40);
const ENV = Object.freeze({
  WHATSAPP_LIGADO: 'ligado', META_APP_SEGREDO: SEGREDO_APP, META_VERIFICACAO: VERIFICACAO, META_TOKEN: TOKEN, META_NUMERO_ID: NUMERO_ID, WHATSAPP_RESUMO_SEGREDO: RESUMO,
  SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_CHAVE_SECRETA: 'sb_secret_' + 'x'.repeat(30)
});

let contadorIp = 0;
const ipNovo = () => '198.51.100.' + (++contadorIp % 250 + 1);
const assinar = (cru, segredo = SEGREDO_APP) => 'sha256=' + createHmac('sha256', segredo).update(cru).digest('hex');
const mensagem = (id, texto = 'oi, quero um site', extra = {}) => ({ id, from: PESSOA, timestamp: String(Math.floor(T / 1000) - 5), type: 'text', text: { body: texto }, ...extra });
const corpoDe = (mensagens, numeroId = NUMERO_ID) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: numeroId }, messages: mensagens } }] }] });
const post = (corpo, { assinatura, ip = ipNovo(), cabecalhos = {} } = {}) => {
  const cru = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
  return new Request('https://beyonzero.com.br/api/whatsapp', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, 'x-hub-signature-256': assinatura === undefined ? assinar(cru) : assinatura, ...cabecalhos }, body: cru });
};
const get = (consulta, ip = ipNovo()) => new Request('https://beyonzero.com.br/api/whatsapp?' + consulta, { method: 'GET', headers: { 'x-forwarded-for': ip } });
const ctxFalso = () => { const fila = []; return { fila, waitUntil: p => fila.push(p) }; };
const deps = (extra = {}) => { const linhas = [], recebidas = []; return { linhas, recebidas, log: (...a) => linhas.push(JSON.stringify(a)), agora: T, repetidos: criarRepetidos(), processar: async l => { recebidas.push(...l); }, ...extra }; };
const corpoDaResposta = async r => ({ status: r.status, texto: await r.text() });

test('configuração: só a palavra exata liga, e QUALQUER peça faltando ou fraca deixa a rota oculta', () => {
  assert.ok(configuracao(ENV));
  assert.equal(oculta(ENV), false);
  for (const ligado of [undefined, '', 'sim', 'Ligado', '1', 'true', ' ligado']) assert.equal(configuracao({ ...ENV, WHATSAPP_LIGADO: ligado }), null, String(ligado));
  const troca = {
    META_APP_SEGREDO: ['', 'curto', 'a'.repeat(31), undefined, 42], META_VERIFICACAO: ['', 'curto', 'v'.repeat(31), undefined], WHATSAPP_RESUMO_SEGREDO: ['', 'r'.repeat(31), undefined],
    META_TOKEN: ['', 'curto', undefined], META_NUMERO_ID: ['', 'abc', '12', '1'.repeat(26), '1.2', '../x', undefined], SUPABASE_URL: [undefined, ''], SUPABASE_CHAVE_SECRETA: [undefined, '']
  };
  for (const [chave, valores] of Object.entries(troca)) for (const v of valores) assert.equal(configuracao({ ...ENV, [chave]: v }), null, chave + '=' + String(v));
  /* o segredo do resumo do número é de OUTRO papel: igual ao da assinatura ou ao da verificação = incompleto */
  assert.equal(configuracao({ ...ENV, WHATSAPP_RESUMO_SEGREDO: SEGREDO_APP }), null);
  assert.equal(configuracao({ ...ENV, WHATSAPP_RESUMO_SEGREDO: VERIFICACAO }), null);
  assert.equal(configuracao({ ...ENV, META_VERIFICACAO: SEGREDO_APP }), null);
  assert.equal(configuracao(undefined), null);
});

test('a versão da Graph API vem da variável quando é bem formada; senão fica a padrão', () => {
  assert.equal(configuracao(ENV).versao, VERSAO_GRAPH);
  assert.equal(configuracao({ ...ENV, META_VERSAO_GRAPH: 'v99.0' }).versao, 'v99.0');
  for (const ruim of ['99.0', 'v1', 'v1.22', '../v1.0', 'v1.0/x', 'https://x']) assert.equal(configuracao({ ...ENV, META_VERSAO_GRAPH: ruim }).versao, VERSAO_GRAPH, ruim);
});

test('desligada ou incompleta: 404 em todo método pelo roteador, igual a rota que não existe, sem rede nem trabalho em segundo plano', async () => {
  const rotear = criarRoteador(ROTAS);
  assert.ok(ROTAS.whatsapp, 'a rota está na tabela');
  const incompletos = [{}, { ...ENV, WHATSAPP_LIGADO: '' }, { ...ENV, META_TOKEN: undefined }, { ...ENV, META_APP_SEGREDO: 'curto' }, { ...ENV, SUPABASE_URL: undefined }];
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async u => { urls.push(String(u)); throw new Error('rede proibida aqui'); };
  try {
    for (const env of incompletos) for (const metodo of ['GET', 'POST', 'OPTIONS', 'PUT', 'DELETE', 'HEAD', 'PATCH']) {
      const ctx = ctxFalso();
      const pedido = () => new Request('https://beyonzero.com.br/api/whatsapp?hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=123', { method: metodo, headers: { 'x-forwarded-for': '203.0.113.9' }, body: ['POST', 'PUT', 'PATCH'].includes(metodo) ? '{}' : undefined });
      const r = await rotear(pedido(), env, ctx);
      const inexistente = await rotear(new Request('https://beyonzero.com.br/api/naoexiste', { method: metodo, headers: { 'x-forwarded-for': '203.0.113.9' }, body: ['POST', 'PUT', 'PATCH'].includes(metodo) ? '{}' : undefined }), env, ctxFalso());
      assert.equal(r.status, 404, metodo);
      assert.equal(r.headers.get('allow'), null, metodo);
      assert.deepEqual([...r.headers], [...inexistente.headers], metodo);
      assert.equal(await r.text(), await inexistente.text(), metodo);
      assert.equal(ctx.fila.length, 0);
    }
  } finally { globalThis.fetch = original; }
  assert.deepEqual(urls, []);
});

test('verificação do webhook (GET): devolve o desafio como texto puro só com o modo e a senha certos; o resto é 403', async () => {
  const d = deps();
  const ok = await receber(get('hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=1158201444'), ENV, ctxFalso(), d);
  assert.deepEqual(await corpoDaResposta(ok), { status: 200, texto: '1158201444' });
  assert.match(ok.headers.get('content-type'), /^text\/plain/);
  for (const consulta of ['hub.mode=subscribe&hub.verify_token=errada&hub.challenge=1', 'hub.mode=unsubscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=1', 'hub.mode=subscribe&hub.challenge=1', 'hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=<script>', 'hub.mode=subscribe&hub.verify_token=' + VERIFICACAO]) {
    const r = await receber(get(consulta), ENV, ctxFalso(), d);
    assert.equal(r.status, 403, consulta);
    assert.doesNotMatch(await r.text(), /script|errada/);
  }
});

test('método que não é GET nem POST: 405 quando a rota está configurada', async () => {
  for (const metodo of ['PUT', 'DELETE', 'PATCH']) assert.equal((await receber(new Request('https://beyonzero.com.br/api/whatsapp', { method: metodo, headers: { 'x-forwarded-for': ipNovo() } }), ENV, ctxFalso(), deps())).status, 405, metodo);
});

test('POST: assinatura ausente, errada, de outro segredo ou sobre outro corpo = 401 e nada é processado', async () => {
  const d = deps(), ctx = ctxFalso();
  const corpo = corpoDe([mensagem('wamid.A1')]);
  const cru = JSON.stringify(corpo);
  const casos = [['sem cabeçalho', ''], ['formato', 'sha256=zz'], ['outro segredo', assinar(cru, 'b'.repeat(40))], ['outro corpo', assinar(cru + ' ')], ['sem prefixo', assinar(cru).slice(7)]];
  for (const [nome, assinatura] of casos) {
    const r = await receber(post(cru, { assinatura }), ENV, ctx, d);
    assert.equal(r.status, 401, nome);
  }
  assert.equal(ctx.fila.length, 0);
  assert.deepEqual(d.recebidas, []);
  assert.equal(d.repetidos.tamanho(), 0, 'repetido só é marcado DEPOIS da assinatura válida');
});

test('POST assinado: 200 na hora, o Zero trabalha no waitUntil com a mensagem lida (horário em ms), e o log não leva número, texto, id nem corpo', async () => {
  const d = deps(), ctx = ctxFalso();
  const r = await receber(post(corpoDe([mensagem('wamid.SEGREDO123', 'meu segredo de texto')])), ENV, ctx, d);
  assert.deepEqual(await corpoDaResposta(r), { status: 200, texto: '{"ok":true}' });
  assert.equal(ctx.fila.length, 1, 'o trabalho vai no waitUntil');
  await Promise.all(ctx.fila);
  assert.equal(d.recebidas.length, 1);
  const m = d.recebidas[0];
  assert.equal(m.id, 'wamid.SEGREDO123'); assert.equal(m.de, PESSOA); assert.equal(m.texto, 'meu segredo de texto'); assert.equal(m.numeroId, NUMERO_ID);
  assert.equal(m.horario, (Math.floor(T / 1000) - 5) * 1000);
  const log = d.linhas.join('\n');
  for (const proibido of [PESSOA, 'meu segredo', 'SEGREDO123', SEGREDO_APP, VERIFICACAO, RESUMO, TOKEN]) assert.ok(!log.includes(proibido), 'o log vazou: ' + proibido);
});

test('só mensagem RECEBIDA do NOSSO número entra: status, outro número, tipo sem texto passa como semTexto, formato estranho e mensagem velha são 200 ignorados', async () => {
  const d = deps(), ctx = ctxFalso();
  const status = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: NUMERO_ID }, statuses: [{ id: 'wamid.S', status: 'delivered' }] } }] }] };
  const outroNumero = corpoDe([mensagem('wamid.B1')], '555555555555555');
  const velha = corpoDe([mensagem('wamid.V1', 'oi', { timestamp: String(Math.floor(T / 1000) - 24 * 3600) })]);
  const semHorario = corpoDe([{ ...mensagem('wamid.H1'), timestamp: undefined }]);
  for (const corpo of [status, outroNumero, velha, semHorario, { qualquer: 'coisa' }, '{nao e json']) {
    const r = await receber(post(corpo), ENV, ctx, d);
    assert.equal(r.status, 200);
    assert.equal(ctx.fila.length, 0);
  }
  assert.deepEqual(d.recebidas, []);
  const audio = corpoDe([{ id: 'wamid.AU1', from: PESSOA, timestamp: String(Math.floor(T / 1000) - 5), type: 'audio', audio: { id: 'x' } }]);
  await receber(post(audio), ENV, ctx, d);
  await Promise.all(ctx.fila);
  assert.equal(d.recebidas.length, 1);
  assert.equal(d.recebidas[0].semTexto, true);
});

test('repetido: o mesmo id no prazo vira 200 repetido e não trabalha de novo; se o trabalho LANÇAR, o id é esquecido da memória (higiene) e o erro não vaza o número', async () => {
  const d = deps(), ctx = ctxFalso();
  const corpo = corpoDe([mensagem('wamid.R1')]);
  assert.equal((await receber(post(corpo), ENV, ctx, d)).status, 200);
  const de_novo = await receber(post(corpo), ENV, ctx, d);
  assert.deepEqual(await corpoDaResposta(de_novo), { status: 200, texto: '{"ok":true,"repetido":true}' });
  await Promise.all(ctx.fila);
  assert.equal(d.recebidas.length, 1);

  const f = deps({ processar: async () => { throw new Error('quebrou com ' + PESSOA); } }), ctxF = ctxFalso();
  assert.equal((await receber(post(corpoDe([mensagem('wamid.R2')])), ENV, ctxF, f)).status, 200);
  await Promise.all(ctxF.fila);
  assert.equal(f.repetidos.tamanho(), 0, 'o id foi esquecido');
  assert.ok(f.linhas.some(l => l.includes('processar falhou')));
  assert.ok(!f.linhas.join('').includes(PESSOA), 'o erro não vaza o número');
  /* o mesmo corpo assinado, de novo (um replay manual): não vira "repetido" sem nunca ter sido tratado */
  const ok = deps({ repetidos: f.repetidos });
  const r2 = await receber(post(corpoDe([mensagem('wamid.R2')])), ENV, ctxFalso(), ok);
  assert.deepEqual(await corpoDaResposta(r2), { status: 200, texto: '{"ok":true}' });
  assert.equal(ok.recebidas.length, 1);
});

test('sem ctx.waitUntil (servidor local) o trabalho é esperado antes do 200', async () => {
  const d = deps();
  const r = await receber(post(corpoDe([mensagem('wamid.L1')])), ENV, undefined, d);
  assert.equal(r.status, 200);
  assert.equal(d.recebidas.length, 1);
});

/* o JSON como a Meta pode mandar: tudo fora do ASCII com escape \uXXXX (6 bytes por unidade); a assinatura é sobre ESTES bytes */
const escapado = obj => JSON.stringify(obj).replace(/[\u0080-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

test('teto de corpo: um lote cheio no PIOR caso (50 × 4096 caracteres fora do ASCII, com escape \\uXXXX) CABE e é lido inteiro', async () => {
  const d = deps(), ctx = ctxFalso();
  const texto = '€'.repeat(4096);
  const cru = escapado(corpoDe(Array.from({ length: 50 }, (_, i) => mensagem('wamid.G' + i, texto))));
  assert.ok(cru.includes('\\u20ac'), 'o corpo do teste está escapado como o da Meta');
  assert.ok(Buffer.byteLength(cru) > 1.2e6 && Buffer.byteLength(cru) <= LIMITE_BYTES, 'o lote cheio tem ' + Buffer.byteLength(cru) + ' bytes, o teto é ' + LIMITE_BYTES);
  const r = await receber(post(cru), ENV, ctx, d);
  assert.equal(r.status, 200);
  await Promise.all(ctx.fila);
  assert.equal(d.recebidas.length, 50);
  assert.equal(d.recebidas[0].texto, texto, 'o texto escapado volta inteiro');
});

test('teto de corpo: a fronteira (exatamente LIMITE_BYTES passa, +1 não), o 413 vem ANTES da assinatura e o Content-Length grande recusa SEM ler o corpo', async () => {
  const d = deps(), ctx = ctxFalso();
  const assinadoErrado = tam => post('x'.repeat(tam), { assinatura: 'sha256=' + '0'.repeat(64) });
  assert.equal((await receber(assinadoErrado(LIMITE_BYTES), ENV, ctx, d)).status, 401, 'no limite exato: lido e conferido (assinatura falsa = 401)');
  assert.equal((await receber(assinadoErrado(LIMITE_BYTES + 1), ENV, ctx, d)).status, 413, 'um byte acima, com assinatura FALSA: 413, não 401 (o tamanho vem antes da assinatura)');
  const semLer = { method: 'POST', url: 'https://beyonzero.com.br/api/whatsapp', headers: new Headers({ 'content-length': String(LIMITE_BYTES + 1), 'x-forwarded-for': ipNovo() }), arrayBuffer: async () => { throw new Error('o corpo não podia ser lido'); } };
  assert.equal((await receber(semLer, ENV, ctx, d)).status, 413, 'Content-Length acima do teto: 413 antes de ler');
  assert.equal(ctx.fila.length, 0);
  assert.deepEqual(d.recebidas, []);
});

test('assinatura falsa em rajada: 401 em todas, mas só UMA linha de log por minuto', async () => {
  const d = deps({ agora: T + 7 * 3600e3 });
  for (let i = 0; i < 25; i++) assert.equal((await receber(post(corpoDe([mensagem('wamid.F' + i)]), { assinatura: 'sha256=' + 'f'.repeat(64) }), ENV, ctxFalso(), d)).status, 401);
  assert.equal(d.linhas.filter(l => l.includes('recusado: assinatura')).length, 1);
});

test('o export legado (Vercel, sem o roteador): GET e POST chamados sem env respondem 404, nunca abrem a rota', async () => {
  for (const f of [GET, POST]) {
    const r = await f(post(corpoDe([mensagem('wamid.LG1')])));
    assert.equal(r.status, 404);
  }
  assert.equal((await GET(get('hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=1'))).status, 404);
});

test('o roteador entrega o corpo CRU ao handler (a assinatura confere) e aplica o teto da rota: 413 sem ler além dele', async () => {
  const rotear = criarRoteador(ROTAS);
  const d = deps();
  /* o roteador chama POST(r, env, ctx) sem dependências de teste: o trabalho de verdade (banco e Graph API) roda com o fetch falso */
  const original = globalThis.fetch, urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } }); };
  const ctx = ctxFalso();
  try {
    const corpo = corpoDe([mensagem('wamid.RT1', 'oi, quero um site', { timestamp: String(Math.floor(Date.now() / 1000) - 5) })]);
    const cru = JSON.stringify(corpo);
    const r = await rotear(post(cru), ENV, ctx);
    assert.equal(r.status, 200, 'a assinatura sobre o corpo cru conferiu depois do roteador');
    await Promise.all(ctx.fila);
    const grande = await rotear(post('x'.repeat(LIMITE_BYTES + 1)), ENV, ctxFalso());
    assert.equal(grande.status, 413, 'o roteador recusa um byte acima do teto da rota');
    const noLimite = await rotear(post('x'.repeat(LIMITE_BYTES), { assinatura: 'sha256=' + '0'.repeat(64) }), ENV, ctxFalso());
    assert.equal(noLimite.status, 401, 'exatamente no teto o roteador entrega o corpo e a assinatura falsa é que barra');
    const verificacao = await rotear(get('hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=77'), ENV, ctxFalso());
    assert.deepEqual(await corpoDaResposta(verificacao), { status: 200, texto: '77' });
  } finally { globalThis.fetch = original; }
  /* o caminho de produção só fala com o banco e, se chegar a responder, com a Graph API: nunca com outro endereço */
  for (const u of urls) assert.match(u, /^https:\/\/(?:abcdefghijklmnopqrst\.supabase\.co\/rest\/v1\/rpc\/|graph\.facebook\.com\/v[0-9]{1,2}\.[0-9]\/109876543210987\/messages)/, u);
  assert.ok(urls.some(u => u.includes('/rest/v1/rpc/whatsapp_receber')), 'o responder de verdade rodou e pediu ao banco: ' + urls.join(' '));
});

test('freio por IP: acima de 600 pedidos por minuto do mesmo IP = 429 (antes da assinatura), com uma só linha de log por minuto', async () => {
  const d = deps();
  const ip = '192.0.2.77';
  let barrados = 0;
  for (let i = 0; i < 610; i++) {
    const r = await receber(get('hub.mode=subscribe&hub.verify_token=errada&hub.challenge=1', ip), ENV, ctxFalso(), d);
    if (r.status === 429) barrados++;
  }
  assert.equal(barrados, 10);
  assert.equal(d.linhas.filter(l => l.includes('freado')).length, 1);
  assert.equal((await receber(get('hub.mode=subscribe&hub.verify_token=' + VERIFICACAO + '&hub.challenge=5', '192.0.2.78'), ENV, ctxFalso(), d)).status, 200, 'outro IP não é afetado');
});
