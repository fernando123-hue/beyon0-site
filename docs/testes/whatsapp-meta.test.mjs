/* A ENTRADA E O ENVIO DA API OFICIAL DA META (api/_whatsapp/meta-entrada.mjs e meta-envio.mjs). Ainda sem rota: o canal continua
   fechado (docs/testes/whatsapp.test.mjs prova). Aqui: assinatura, verificação do webhook, leitura do corpo, repetidos e o remetente. npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { assinaturaValida, verificacaoDoWebhook, lerMensagem, lerCorpo, criarRepetidos, resumoDoNumero, IDADE_MAX_MS, FUTURO_MAX_MS, TEXTO_MAX, MENSAGENS_MAX } from '../../api/_whatsapp/meta-entrada.mjs';
import { criarEnvioMeta, BASE_META, TEMPO_MS } from '../../api/_whatsapp/meta-envio.mjs';
import { ENVIO_MS } from '../../api/_whatsapp/responder.mjs';
import { ErroEnvio } from '../../api/_whatsapp/saida.mjs';

const AGORA = Date.UTC(2026, 11, 9, 20, 0, 0);
const SEG = ms => String(Math.floor(ms / 1000));
const SEGREDO = 'segredo-do-app-' + 'x'.repeat(20);
const assinar = (cru, segredo = SEGREDO) => 'sha256=' + createHmac('sha256', segredo).update(cru).digest('hex');
const msg = (extra = {}) => ({ from: '5567999990001', id: 'wamid.HBgLNTU2Nzk5OTk5MDAwMRUCABIYFA', timestamp: SEG(AGORA - 5000), type: 'text', text: { body: 'oi, quero um site' }, ...extra });
const corpo = (mensagens, extra = {}) => ({ object: 'whatsapp_business_account', entry: [{ id: '111', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '15550001111', phone_number_id: '109876543210' }, ...extra, messages: mensagens } }] }] });

test('assinatura: sha256= + HMAC do corpo cru; qualquer diferença recusa', () => {
  const cru = Buffer.from('{"a":1}');
  assert.equal(assinaturaValida(cru, assinar(cru), SEGREDO), true);
  assert.equal(assinaturaValida(cru, assinar(cru, 'outro-segredo-' + 'y'.repeat(20)), SEGREDO), false);
  assert.equal(assinaturaValida(Buffer.from('{"a":2}'), assinar(cru), SEGREDO), false);
  assert.equal(assinaturaValida(cru, assinar(cru).replace('sha256=', ''), SEGREDO), false, 'sem o prefixo');
  assert.equal(assinaturaValida(cru, 'sha1=' + 'a'.repeat(64), SEGREDO), false);
  assert.equal(assinaturaValida(cru, 'sha256=' + 'a'.repeat(63), SEGREDO), false, 'tamanho errado');
  assert.equal(assinaturaValida(cru, 'sha256=' + 'z'.repeat(64), SEGREDO), false, 'não é hex');
  assert.equal(assinaturaValida(cru, null, SEGREDO), false);
  assert.equal(assinaturaValida(cru, undefined, SEGREDO), false);
  assert.equal(assinaturaValida(cru, assinar(cru), ''), false, 'sem segredo');
  assert.equal(assinaturaValida(cru, assinar(cru), undefined), false);
});

test('verificação do webhook: só subscribe + senha certa devolve o desafio, e só se for número', () => {
  const SENHA = 'senha-de-verificacao-' + 'k'.repeat(12);
  const q = o => new URLSearchParams(o);
  assert.deepEqual(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': SENHA, 'hub.challenge': '1158201444' }), SENHA), { ok: true, desafio: '1158201444' });
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': 'errada' + 'k'.repeat(20), 'hub.challenge': '1' }), SENHA).ok, false);
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': SENHA.slice(0, -1) + 'X', 'hub.challenge': '1' }), SENHA).ok, false, 'mesmo tamanho, conteúdo diferente (exercita a comparação em tempo constante)');
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'unsubscribe', 'hub.verify_token': SENHA, 'hub.challenge': '1' }), SENHA).ok, false);
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': SENHA }), SENHA).ok, false, 'sem desafio');
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': SENHA, 'hub.challenge': '<script>' }), SENHA).ok, false, 'desafio com texto não é refletido');
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' }), SENHA).ok, false);
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': 'curta', 'hub.challenge': '1' }), 'curta').ok, false, 'senha esperada curta demais não vale');
  assert.equal(verificacaoDoWebhook(q({ 'hub.mode': 'subscribe', 'hub.verify_token': SENHA, 'hub.challenge': '1' }), undefined).ok, false);
});

test('lerCorpo: mensagem de texto vira { id, de, texto, tipo, numeroId, horario (ms) } e nada fica ignorado', () => {
  const { mensagens, ignoradas } = lerCorpo(corpo([msg()]), AGORA);
  assert.equal(ignoradas.length, 0);
  assert.equal(mensagens.length, 1);
  const m = mensagens[0];
  assert.equal(m.id, 'wamid.HBgLNTU2Nzk5OTk5MDAwMRUCABIYFA');
  assert.equal(m.de, '5567999990001');
  assert.equal(m.texto, 'oi, quero um site');
  assert.equal(m.tipo, 'text');
  assert.equal(m.numeroId, '109876543210');
  assert.equal(m.horario, Math.floor((AGORA - 5000) / 1000) * 1000, 'horário em ms (a Meta manda segundos)');
  assert.equal(m.semTexto, undefined);
  /* o contrato com api/_whatsapp/responder.mjs: se um campo sumir ou mudar de nome, isto quebra */
  assert.deepEqual(Object.keys(m).sort(), ['conversaId', 'de', 'horario', 'id', 'nova', 'numeroId', 'texto', 'tipo']);
  assert.equal(m.conversaId, null);
  assert.equal(m.nova, false);
  const semTexto = lerCorpo(corpo([msg({ type: 'image', text: undefined })]), AGORA).mensagens[0];
  assert.deepEqual(Object.keys(semTexto).sort(), ['conversaId', 'de', 'horario', 'id', 'nova', 'numeroId', 'semTexto', 'texto', 'tipo']);
});

test('lerCorpo: o motivo de uma mensagem ruim nunca leva o conteúdo dela', () => {
  const MARCA = 'SEGREDINHO-DO-CLIENTE';
  const ruins = [msg({ id: 'tem espaço ' + MARCA }), msg({ type: MARCA }), msg({ timestamp: MARCA }), msg({ text: { body: MARCA.repeat(500) } }), msg({ from: MARCA })];
  const { ignoradas } = lerCorpo(corpo(ruins), AGORA);
  assert.ok(ignoradas.length >= 4, 'as ruins foram ignoradas');
  assert.ok(!ignoradas.join(' | ').includes(MARCA), ignoradas.join(' | '));
});

test('lerCorpo: áudio e imagem passam como semTexto; status e outros campos são ignorados sem erro', () => {
  const audio = lerCorpo(corpo([msg({ type: 'audio', text: undefined, audio: { id: 'x' } })]), AGORA);
  assert.equal(audio.mensagens.length, 1);
  assert.equal(audio.mensagens[0].semTexto, true);
  assert.equal(audio.mensagens[0].texto, null);
  const status = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1' }, statuses: [{ id: 'wamid.x', status: 'read' }] } }] }] };
  assert.deepEqual(lerCorpo(status, AGORA).mensagens, []);
  const outro = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'account_update', value: {} }] }] };
  assert.deepEqual(lerCorpo(outro, AGORA).mensagens, []);
});

test('lerCorpo: formato quebrado, objeto errado e lote acima do limite não passam', () => {
  for (const ruim of [null, 'texto', [], {}, { object: 'page', entry: [] }, { object: 'whatsapp_business_account' }, { object: 'whatsapp_business_account', entry: [] }, { object: 'whatsapp_business_account', entry: 'x' }]) {
    assert.deepEqual(lerCorpo(ruim, AGORA).mensagens, [], JSON.stringify(ruim));
  }
  const semNumero = { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: {}, messages: [msg()] } }] }] };
  assert.deepEqual(lerCorpo(semNumero, AGORA).mensagens, []);
  const muitas = lerCorpo(corpo(Array.from({ length: MENSAGENS_MAX + 5 }, (_, i) => msg({ id: 'wamid.n' + i }))), AGORA);
  assert.equal(muitas.mensagens.length, MENSAGENS_MAX);
  assert.ok(muitas.ignoradas.includes('lote acima do limite'));
});

test('mensagem: horário obrigatório, velha e do futuro recusadas; id, tipo e número no formato', () => {
  const ler = m => lerMensagem(m, '1', AGORA);
  assert.equal(ler(msg({ timestamp: undefined })).ok, false, 'sem horário');
  assert.equal(ler(msg({ timestamp: 'ontem' })).ok, false);
  assert.equal(ler(msg({ timestamp: SEG(AGORA - IDADE_MAX_MS - 2000) })).motivo, 'mensagem velha');
  assert.equal(ler(msg({ timestamp: SEG(AGORA - IDADE_MAX_MS + 60000) })).ok, true, 'dentro da janela (23 h)');
  assert.equal(ler(msg({ timestamp: SEG(AGORA + FUTURO_MAX_MS + 5000) })).motivo, 'mensagem do futuro');
  assert.equal(ler(msg({ id: 'tem espaço' })).ok, false);
  assert.equal(ler(msg({ id: undefined })).ok, false);
  assert.equal(ler(msg({ type: 'TEXT!' })).ok, false);
  const semDe = ler(msg({ from: 'abc' }));
  assert.equal(semDe.ok, true);
  assert.equal(semDe.mensagem.de, null, 'número fora do formato vira nulo: o responder ignora e registra');
  assert.equal(ler(msg({ text: { body: '' } })).ok, false);
  assert.equal(ler(msg({ text: { body: '   \n ' } })).ok, false, 'só espaços não é texto');
  assert.equal(ler(msg({ timestamp: SEG(AGORA - IDADE_MAX_MS + 1000) })).ok, true, 'o corte é de 23 h: um segundo antes ainda vale');
  assert.equal(ler(msg({ text: { body: 'a'.repeat(TEXTO_MAX + 1) } })).ok, false);
  assert.equal(ler(msg({ text: { body: 'a'.repeat(TEXTO_MAX) } })).ok, true);
  assert.equal(ler(null).ok, false);
});

test('leitura só de propriedades próprias: o que vem só por herança não entra (mensagem, value e metadata)', () => {
  /* JSON.parse cria "__proto__" como propriedade PRÓPRIA e não herda nada: para provar a defesa, a herança é feita de verdade */
  const completa = { id: 'wamid.herdado', type: 'text', from: '5567999990001', timestamp: SEG(AGORA), text: { body: 'x' } };
  const herdada = Object.create(completa);
  assert.equal(lerMensagem(herdada, '109876543210', AGORA).ok, false, 'mensagem herdada');
  assert.equal(lerMensagem(completa, '109876543210', AGORA).ok, true, 'a mesma, própria, passa');
  const valorHerdado = Object.create({ metadata: { phone_number_id: '109876543210' }, messages: [msg()] });
  assert.deepEqual(lerCorpo({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: valorHerdado }] }] }, AGORA).mensagens, [], 'value herdado');
  const metadataHerdada = { messages: [msg()], metadata: Object.create({ phone_number_id: '109876543210' }) };
  assert.deepEqual(lerCorpo({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: metadataHerdada }] }] }, AGORA).mensagens, [], 'metadata herdada');
  const textoHerdado = lerMensagem({ ...completa, text: Object.create({ body: 'herdado' }) }, '109876543210', AGORA);
  assert.equal(textoHerdado.ok, false, 'text.body herdado');
});

test('repetidos: a mesma chave dentro do prazo é repetida, depois do prazo vale de novo; o mais antigo sai no teto', () => {
  const visto = criarRepetidos({ max: 2, ttlMs: 1000 });
  assert.equal(visto('a', 0), false);
  assert.equal(visto('a', 500), true);
  assert.equal(visto('a', 2000), false, 'depois do prazo');
  visto('b', 2001); visto('c', 2002);
  assert.equal(visto.tamanho(), 2);
  assert.equal(visto('a', 2003), false, 'a foi o mais antigo e saiu');
});

test('resumo do número no log: 12 hex, depende do segredo, nunca o número', () => {
  const r = resumoDoNumero('5567999990001', SEGREDO);
  assert.match(r, /^[0-9a-f]{12}$/);
  assert.notEqual(r, resumoDoNumero('5567999990001', 'outro-' + 'z'.repeat(30)));
  assert.equal(resumoDoNumero(null, SEGREDO), null);
  assert.equal(resumoDoNumero('5567999990001', ''), null);
  assert.ok(!r.includes('5567999990001'));
});

function falso(resposta) {
  const chamadas = [];
  const buscar = async (url, opcoes) => { chamadas.push({ url, opcoes }); if (resposta instanceof Error) throw resposta; return resposta; };
  return { buscar, chamadas };
}
const ok = (corpoJson, status = 200) => new Response(JSON.stringify(corpoJson), { status });
const TOKEN = 'EAAG' + 't'.repeat(40);

test('envio: sem token não nasce (canal fechado); com token manda para o Graph com Bearer e devolve o id', async () => {
  assert.equal(criarEnvioMeta({}), null);
  assert.equal(criarEnvioMeta({ token: 'curto' }), null);
  const { buscar, chamadas } = falso(ok({ messages: [{ id: 'wamid.ENVIADA1' }] }));
  const envio = criarEnvioMeta({ token: TOKEN, buscar });
  const r = await envio.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'Olá!' });
  assert.deepEqual(r, { ok: true, id: 'wamid.ENVIADA1' });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, BASE_META + '/109876543210/messages');
  assert.equal(chamadas[0].opcoes.method, 'POST');
  assert.equal(chamadas[0].opcoes.headers.authorization, 'Bearer ' + TOKEN);
  assert.deepEqual(JSON.parse(chamadas[0].opcoes.body), { messaging_product: 'whatsapp', to: '5567999990001', type: 'text', text: { body: 'Olá!' } });
});

test('envio: destino e texto inválidos não saem; id do número só com dígitos; erro não leva o token', async () => {
  const { buscar, chamadas } = falso(ok({ messages: [] }));
  const envio = criarEnvioMeta({ token: TOKEN, buscar });
  for (const ruim of [{ numeroId: '', para: '5567999990001', texto: 'x' }, { numeroId: '1 2', para: '5567999990001', texto: 'x' }, { numeroId: '..', para: '5567999990001', texto: 'x' }, { numeroId: '.', para: '5567999990001', texto: 'x' }, { numeroId: 'a/b', para: '5567999990001', texto: 'x' }, { numeroId: '1234', para: '5567999990001', texto: 'x' }, { numeroId: '109876543210', para: '+5567999990001', texto: 'x' }, { numeroId: '109876543210', para: '123', texto: 'x' }, { numeroId: '109876543210', para: '5567999990001', texto: '   ' }, { numeroId: '109876543210', para: '5567999990001', texto: '' }]) {
    await assert.rejects(() => envio.enviarTexto(ruim), e => e instanceof ErroEnvio && /^[a-z0-9 _-]{1,40}$/.test(e.motivo));
  }
  assert.equal(chamadas.length, 0, 'nada saiu');
  await envio.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' });
  assert.ok(chamadas[0].url.endsWith('/109876543210/messages'), chamadas[0].url);
  const falha = criarEnvioMeta({ token: TOKEN, buscar: falso(ok({ error: { message: 'Invalid OAuth ' + TOKEN } }, 401)).buscar });
  await assert.rejects(() => falha.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' }), e => e instanceof ErroEnvio && e.motivo === 'meta 401' && !e.message.includes(TOKEN) && !String(e.stack).includes(TOKEN));
});

test('envio: rede e tempo viram motivo curto; corpo ilegível ou id estranho dão id nulo; texto grande é cortado', async () => {
  const rede = criarEnvioMeta({ token: TOKEN, buscar: falso(new TypeError('falha')).buscar });
  await assert.rejects(() => rede.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' }), e => e.motivo === 'meta rede');
  const tempoErro = Object.assign(new Error('t'), { name: 'TimeoutError' });
  const tempo = criarEnvioMeta({ token: TOKEN, buscar: falso(tempoErro).buscar });
  await assert.rejects(() => tempo.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' }), e => e.motivo === 'meta tempo');
  const lixo = criarEnvioMeta({ token: TOKEN, buscar: async () => new Response('não é json', { status: 200 }) });
  assert.deepEqual(await lixo.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' }), { ok: true, id: null });
  const estranho = criarEnvioMeta({ token: TOKEN, buscar: falso(ok({ messages: [{ id: 'tem espaço' }] })).buscar });
  assert.deepEqual(await estranho.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' }), { ok: true, id: null });
  const { buscar, chamadas } = falso(ok({ messages: [{ id: 'wamid.G' }] }));
  await criarEnvioMeta({ token: TOKEN, buscar }).enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'a'.repeat(5000) });
  assert.equal(JSON.parse(chamadas[0].opcoes.body).text.body.length, 4096);
});

test('assinatura: ArrayBuffer vale e corpo de tipo estranho recusa sem lançar; segredo curto não assina', () => {
  const cru = Buffer.from('{"a":1}');
  const ab = cru.buffer.slice(cru.byteOffset, cru.byteOffset + cru.byteLength);
  assert.equal(assinaturaValida(ab, assinar(cru), SEGREDO), true);
  assert.equal(assinaturaValida({}, assinar(cru), SEGREDO), false);
  assert.equal(assinaturaValida(123, assinar(cru), SEGREDO), false);
  const curto = 'curto-demais';
  assert.equal(assinaturaValida(cru, assinar(cru, curto), curto), false, 'segredo abaixo de 32 caracteres');
});

test('número: só o configurado entra; phone_number_id só com dígitos', () => {
  assert.equal(lerCorpo(corpo([msg()]), AGORA, { numeroIdEsperado: '109876543210' }).mensagens.length, 1);
  assert.equal(lerCorpo(corpo([msg()]), AGORA, { numeroIdEsperado: ['1', '109876543210'] }).mensagens.length, 1);
  const outro = lerCorpo(corpo([msg()]), AGORA, { numeroIdEsperado: '999999999999' });
  assert.deepEqual(outro.mensagens, []);
  assert.ok(outro.ignoradas.includes('numero nao configurado'));
  assert.equal(lerCorpo(corpo([msg()]), AGORA).mensagens.length, 1, 'sem lista, não filtra (a porta decide)');
  const ponto = { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '..' }, messages: [msg()] } }] }] };
  assert.deepEqual(lerCorpo(ponto, AGORA).mensagens, []);
});

test('repetidos: o da memória pode ser esquecido quando o processamento falha', () => {
  const visto = criarRepetidos({ ttlMs: 1000 });
  assert.equal(visto('m:1', 0), false);
  assert.equal(visto('m:1', 10), true);
  visto.esquecer('m:1');
  assert.equal(visto('m:1', 20), false, 'o reenvio da Meta passa');
});

test('envio: o remetente não segue redirecionamento, não manda para endereço de fora e não corta emoji ao meio', async () => {
  const { buscar, chamadas } = falso(ok({ messages: [{ id: 'wamid.G' }] }));
  const envio = criarEnvioMeta({ token: TOKEN, buscar });
  await envio.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: 'x' });
  assert.equal(chamadas[0].opcoes.redirect, 'error');
  /* o responder não corta o envio por fora: este tempo limite é a única proteção, e cabe no que ele reserva para o envio */
  assert.ok(chamadas[0].opcoes.signal instanceof AbortSignal, 'o envio leva um tempo limite');
  assert.ok(TEMPO_MS < ENVIO_MS, 'TEMPO_MS ' + TEMPO_MS + ' < ENVIO_MS ' + ENVIO_MS);
  assert.equal(criarEnvioMeta({ token: TOKEN, base: 'https://exemplo.com/v1' }), null, 'com o fetch de verdade, só o endereço da Meta');
  const emoji = 'a'.repeat(4095) + '😀';   /* o par substituto cairia no corte de 4096 */
  await envio.enviarTexto({ numeroId: '109876543210', para: '5567999990001', texto: emoji });
  const enviado = JSON.parse(chamadas[1].opcoes.body).text.body;
  assert.equal(enviado, 'a'.repeat(4095));
  assert.ok(!/[\ud800-\udbff]$/.test(enviado));
});
