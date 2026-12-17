/* O aviso ao dono (api/_aviso.mjs): e-mail pelo binding send_email da Cloudflare até existir o app do dono com push (dono, 10/11).
   Textos fixos, sem dado de cliente; sem canal ou com endereço estranho não envia; falha nunca lança.  npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { avisarDono, AVISOS } from '../../api/_aviso.mjs';
import { criarAcoesDoRecado } from '../../api/_vendas/fluxo-recado.mjs';
import { montarLocal } from '../banco-local.mjs';
import { criarCenario, BASE } from './_ajustes.mjs';
import { enviarMaterial } from './_entrega.mjs';
import { forcarEntrega, PREVIA, CLIENTE } from './_previa.mjs';
import { receber } from '../../api/pagamentos.mjs';
import { criarServicoPagamentos } from '../../api/_pagamentos/servico.mjs';
import { configPagamentos } from '../../api/_pagamentos/config.mjs';
import { esquecerAvisosDePassos } from '../../api/_vendas/fluxo.mjs';

test('aviso: os textos são fixos e não carregam dado de ninguém', () => {
  for (const t of Object.values(AVISOS)) assert.ok(!/[@\d]|BZ-|\+55/.test(t.replace(/\./g, '')), t);
  assert.deepEqual(Object.keys(AVISOS).sort(), ['atendente_cliente', 'atendente_contatos', 'atendente_global', 'custo_dia', 'fila_cheia', 'pedido', 'pedido_regulado', 'recado']);
});

/* canal de e-mail (dono, 10/11: "Primeiro e mail até termos o APP, depois disso exclua o email"): binding send_email da Cloudflare */
class EmailFalso { constructor(de, para, bruto) { Object.assign(this, { de, para, bruto }); } }
const canalFalso = () => { const enviados = []; return { enviados, send: async m => { enviados.push(m); } }; };
const ENV_OK = (canal) => ({ AVISO_EMAIL: canal, AVISO_PARA: 'dono@exemplo.com' });
const corpoDe = bruto => Buffer.from(bruto.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');

test('aviso: sem o canal configurado não envia nada, não faz fetch e devolve false', async () => {
  const salvo = globalThis.fetch;
  let rede = 0;
  globalThis.fetch = async () => { rede++; return new Response('x'); };
  try {
    const canal = canalFalso();
    for (const env of [undefined, {}, { AVISO_EMAIL: canal }, { AVISO_EMAIL: canal, AVISO_PARA: '' }, { AVISO_PARA: 'c@d.com' }]) {
      for (const tipo of Object.keys(AVISOS)) assert.equal(await avisarDono(env, tipo, { EmailMessage: EmailFalso }), false, tipo);
    }
    assert.equal(canal.enviados.length, 0);
    assert.equal(rede, 0, 'nenhum fetch');
  } finally { globalThis.fetch = salvo; }
});

test('aviso: com o canal, manda UM e-mail com o texto fixo e o link do painel, sem dado de cliente', async () => {
  for (const tipo of Object.keys(AVISOS)) {
    const canal = canalFalso();
    assert.equal(await avisarDono(ENV_OK(canal), tipo, { EmailMessage: EmailFalso, agora: () => Date.UTC(2026, 10, 10, 12) }), true, tipo);
    assert.equal(canal.enviados.length, 1);
    const m = canal.enviados[0];
    assert.equal(m.de, 'avisos@beyonzero.com.br'); assert.equal(m.para, 'dono@exemplo.com');
    assert.match(m.bruto, /^From: Beyon Zero <avisos@beyonzero\.com\.br>\r\n/m);
    assert.match(m.bruto, /^To: dono@exemplo\.com\r\n/m);
    assert.match(m.bruto, /^Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/m);
    assert.match(m.bruto, /^Message-ID: <[a-z0-9.-]+@beyonzero\.com\.br>\r\n/m);
    assert.match(m.bruto, /^Date: Tue, 10 Nov 2026 12:00:00 GMT\r\n/m);
    assert.match(m.bruto, /^Content-Type: text\/plain; charset=utf-8\r\n/m);
    const corpo = corpoDe(m.bruto);
    assert.ok(corpo.startsWith(AVISOS[tipo]), corpo);
    assert.match(corpo, /https:\/\/beyonzero\.com\.br\/painel/);
  }
});

test('aviso: fila cheia e alertas de teto mandam no máximo 1 e-mail por hora por tipo; recado e pedido não têm freio (revisão técnica)', async () => {
  let t = Date.UTC(2026, 10, 10, 12);
  const canal = canalFalso();
  const deps = { EmailMessage: EmailFalso, agora: () => t, memoria: new Map() };
  assert.equal(await avisarDono(ENV_OK(canal), 'fila_cheia', deps), true);
  assert.equal(await avisarDono(ENV_OK(canal), 'fila_cheia', deps), false, 'segundo no mesmo hora: não manda');
  assert.equal(await avisarDono(ENV_OK(canal), 'atendente_global', deps), true, 'outro tipo tem o seu próprio freio');
  assert.equal(await avisarDono(ENV_OK(canal), 'recado', deps), true);
  assert.equal(await avisarDono(ENV_OK(canal), 'recado', deps), true, 'cada recado avisa');
  t += 61 * 60e3;
  assert.equal(await avisarDono(ENV_OK(canal), 'fila_cheia', deps), true, 'passada a hora, avisa de novo');
  assert.equal(canal.enviados.length, 5);
  for (const m of canal.enviados) {
    const palavra = m.bruto.match(/^Subject: (\S+)\r\n/m)[1];
    assert.ok(palavra.length <= 75, 'assunto cabe numa palavra codificada da RFC 2047: ' + palavra.length);
  }
});

test('aviso: tipo desconhecido, endereço com quebra de linha ou envio que falha: devolve false e nunca lança', async () => {
  const canal = canalFalso();
  assert.equal(await avisarDono(ENV_OK(canal), 'qualquer', { EmailMessage: EmailFalso }), false);
  for (const ruim of ['a@b.com\r\nBcc: x@y.com', 'sem-arroba', 'a@b.com, c@d.com']) {
    assert.equal(await avisarDono({ ...ENV_OK(canal), AVISO_PARA: ruim }, 'recado', { EmailMessage: EmailFalso }), false, ruim);
  }
  assert.equal(canal.enviados.length, 0);
  const quebrado = { send: async () => { throw new Error('destino não verificado'); } };
  const quebradoComEndereco = { send: async () => { throw new Error('destination dono@exemplo.com not verified'); } };
  const erros = []; const salvo = console.error; console.error = (...a) => erros.push(a.join(' '));
  try { assert.equal(await avisarDono(ENV_OK(quebrado), 'recado', { EmailMessage: EmailFalso }), false); assert.equal(await avisarDono(ENV_OK(quebradoComEndereco), 'recado', { EmailMessage: EmailFalso }), false); } finally { console.error = salvo; }
  assert.equal(erros.length, 2); for (const e of erros) assert.doesNotMatch(e, /dono@exemplo/, 'o log não leva o endereço');
});

test('aviso: o código da API não fala mais com ntfy.sh nem lê as variáveis antigas', () => {
  const raiz = new URL('../../api/', import.meta.url);
  const arquivos = readdirSync(raiz, { recursive: true }).filter(a => String(a).endsWith('.mjs'));
  assert.ok(arquivos.length > 10, 'a varredura achou os arquivos da API');
  for (const arq of arquivos) {
    const codigo = readFileSync(new URL(String(arq).split('\\').join('/'), raiz), 'utf8');
    assert.doesNotMatch(codigo, /ntfy\.sh|process\.env\.ALERTA|env\.ALERTA_/i, String(arq));
  }
});

test('recado: grava, chama o aviso com o tipo fixo (sem o conteúdo) e o aviso sem canal não muda a resposta', async () => {
  const vistos = [];
  const mk = avisar => criarAcoesDoRecado({ banco: async () => ({ ok: true }), visitantes: () => null, segredoFreio: 'x'.repeat(32), env: { BZ_LOCAL: '1', VERCEL: '' }, avisar });
  const corpo = { texto: 'Meu telefone é 21 99999-0000, ana@exemplo.com', email: 'ana@exemplo.com', origem: 'orcamento' };
  const req = { headers: new Headers({ 'x-forwarded-for': '203.0.113.9' }) };
  const r = await mk((env, tipo) => vistos.push(tipo)).recado({ request: req, corpo });
  assert.deepEqual(r, { ok: true }); assert.deepEqual(vistos, ['recado']);
  const r2 = await mk(avisarDono).recado({ request: req, corpo: { ...corpo, texto: 'Outro recado' } });
  assert.deepEqual(r2, { ok: true });
});

/* o pedido: o aviso sai depois de gravar; a recusa por fila cheia/limite avisa com o texto urgente; recusa comum não avisa; o aviso sem canal não muda a resposta */
import { criarAcoesDoPedido } from '../../api/_vendas/fluxo-pedido.mjs';
import { VERSAO_CONDICOES } from '../../api/_vendas/aceite.mjs';
const UUID = '11111111-1111-4111-8111-111111111111';
const corpoPedido = () => ({ conversa_id: UUID, negocio: 'Clínica Sol', vende: 'Consultas e exames', telefone: '(21) 98765-4321', nome: 'Rita', aceite: true, aceite_versao: 'a1' });
/* o aviso vai em segundo plano: aqui o segundo plano é uma lista, e cada chamada espera a lista antes de devolver (para conferir os tipos) */
function pedidoCom(resposta, avisar) {
  const fundo = [];
  const acoes = criarAcoesDoPedido({ banco: async () => resposta, visitante: async () => UUID, segredoFreio: 'x'.repeat(40), env: { BZ_LOCAL: '1' }, avisar, segundoPlano: p => fundo.push(p) });
  return { detalhes: async x => { try { return await acoes.detalhes(x); } finally { await Promise.all(fundo); } } };
}
const req = { headers: new Headers({ 'x-forwarded-for': '203.0.113.7' }) };

test('pedido: grava e depois avisa "pedido" uma vez; o corpo do aviso não leva dado (só o tipo)', async () => {
  const tipos = [];
  const r = await pedidoCom({ ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado' }, (env, tipo) => { tipos.push(tipo); }).detalhes({ request: req, corpo: corpoPedido() });
  assert.deepEqual(r, { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  assert.deepEqual(tipos, ['pedido']);
});

test('pedido: fila cheia e limite por hora avisam "fila_cheia" e dão a saída do recado; recusa comum não avisa', async () => {
  for (const motivo of ['fila_cheia', 'limite_hora']) {
    const tipos = [];
    await assert.rejects(pedidoCom({ ok: false, motivo }, (e, t) => { tipos.push(t); }).detalhes({ request: req, corpo: corpoPedido() }), e => e.status === 503 && e.extra.recado === true && e.extra.fila_cheia === true);
    assert.deepEqual(tipos, ['fila_cheia'], motivo);
  }
  const tipos = [];
  await assert.rejects(pedidoCom({ ok: false, motivo: 'telefone_dia' }, (e, t) => { tipos.push(t); }).detalhes({ request: req, corpo: corpoPedido() }), e => e.status === 409);
  assert.deepEqual(tipos, []);
});

test('pedido rápido: a resposta ao cliente não espera o e-mail de aviso (vai em segundo plano) e a falha dele não derruba o pedido', async () => {
  const fundo = []; let soltar, avisou = false;
  const lento = () => new Promise(r => { soltar = () => { avisou = true; r(true); }; });
  const a = criarAcoesDoPedido({ banco: async () => ({ ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado' }), visitante: async () => UUID, segredoFreio: 'x'.repeat(40), env: { BZ_LOCAL: '1' }, avisar: lento, segundoPlano: p => fundo.push(p) });
  assert.deepEqual(await a.detalhes({ request: req, corpo: corpoPedido() }), { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  assert.equal(avisou, false); assert.equal(fundo.length, 2, 'o aviso do pedido e a conferência de desistência anterior');
  soltar(); await fundo[0]; assert.equal(avisou, true);
  const b2 = criarAcoesDoPedido({ banco: async () => ({ ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado' }), visitante: async () => UUID, segredoFreio: 'x'.repeat(40), env: { BZ_LOCAL: '1' }, avisar: async () => { throw new Error('caiu'); }, segundoPlano: p => fundo.push(p) });
  assert.deepEqual(await b2.detalhes({ request: req, corpo: corpoPedido() }), { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  await assert.doesNotReject(Promise.all(fundo.slice(2)));
});

test('pedido: com o aviso real sem canal configurado o pedido grava e a resposta não muda, sem nenhum fetch', async () => {
  const salvo = globalThis.fetch;
  let rede = 0;
  globalThis.fetch = async () => { rede++; return new Response('x'); };
  try {
    const r = await pedidoCom({ ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado' }, avisarDono).detalhes({ request: req, corpo: corpoPedido() });
    assert.deepEqual(r, { codigo: 'BZ-K7M3Q', status: 'confirmado' });
    assert.equal(rede, 0);
  } finally { globalThis.fetch = salvo; }
});

test('pedido: o que ENCHE a fila avisa "fila_cheia" (com a fila no teto a página esconde o formulário, então quase ninguém chega a ser recusado)', async () => {
  const tipos = [];
  const r = await pedidoCom({ ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado', fila_cheia: true }, (e, t) => { tipos.push(t); }).detalhes({ request: req, corpo: corpoPedido() });
  assert.deepEqual(r, { codigo: 'BZ-K7M3Q', status: 'confirmado' }, 'a resposta ao cliente não muda nem vaza o estado da fila');
  assert.deepEqual(tipos, ['fila_cheia']);
});

/* o pedido de um contato que já desistiu: um aviso a mais ao dono, com o código; nada muda para o cliente */
function pedidoDeQuemVolta(desistiu, { resposta = { ok: true, codigo: 'BZ-K7M3Q', status: 'confirmado' }, avisarDoPedido } = {}) {
  const fundo = [], chamadas = [], avisos = [], tipos = [];
  const acoes = criarAcoesDoPedido({
    banco: async (nome, p) => { chamadas.push([nome, p]); return nome === 'vendas_desistiu_antes' ? desistiu() : resposta; },
    visitante: async () => UUID, segredoFreio: 'x'.repeat(40), env: { BZ_LOCAL: '1' }, avisar: (env, tipo) => { tipos.push(tipo); }, segundoPlano: p => fundo.push(p),
    avisarDoPedido: avisarDoPedido || ((env, alerta) => { avisos.push(alerta); return true; })
  });
  const detalhes = async () => { try { return await acoes.detalhes({ request: req, corpo: corpoPedido() }); } finally { await Promise.all(fundo); } };
  return { detalhes, chamadas, avisos, tipos };
}

test('pedido de quem já desistiu: o dono recebe o aviso com o código, além do aviso comum, e a resposta ao cliente é a mesma', async () => {
  const p = pedidoDeQuemVolta(() => ({ desistiu: true }));
  assert.deepEqual(await p.detalhes(), { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  assert.deepEqual(p.tipos, ['pedido']);
  assert.deepEqual(p.avisos, [{ codigo: 'BZ-K7M3Q', evento: 'pedido_de_quem_desistiu' }]);
  assert.deepEqual(p.chamadas.filter(c => c[0] === 'vendas_desistiu_antes').map(c => c[1]), [{ conversa_id: UUID, visitante_id: UUID }]);
});

test('pedido de quem nunca desistiu, e pedido recusado: nenhum aviso a mais', async () => {
  const novo = pedidoDeQuemVolta(() => ({ desistiu: false }));
  await novo.detalhes();
  assert.deepEqual(novo.avisos, []);
  const recusado = pedidoDeQuemVolta(() => ({ desistiu: true }), { resposta: { ok: false, motivo: 'telefone_dia' } });
  await assert.rejects(recusado.detalhes(), e => e.status === 409);
  assert.deepEqual(recusado.avisos, []);
  assert.ok(!recusado.chamadas.some(c => c[0] === 'vendas_desistiu_antes'), 'sem pedido, nem pergunta');
});

test('pedido de quem já desistiu: falha na leitura ou no envio não muda o pedido e vai para o log, sem dado pessoal', async t => {
  const linhas = [];
  t.mock.method(console, 'error', l => linhas.push(String(l)));
  const leitura = pedidoDeQuemVolta(() => { throw Object.assign(new Error('telefone +5521987654321'), { codigo: '08006' }); });
  assert.deepEqual(await leitura.detalhes(), { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  assert.deepEqual(leitura.avisos, []);
  const envio = pedidoDeQuemVolta(() => ({ desistiu: true }), { avisarDoPedido: async () => { throw new Error('caiu'); } });
  assert.deepEqual(await envio.detalhes(), { codigo: 'BZ-K7M3Q', status: 'confirmado' });
  assert.equal(linhas.length, 2);
  assert.match(linhas[0], /08006/);
  assert.doesNotMatch(linhas.join(' '), /\+55|BZ-/);
});

test('o texto do aviso de quem já desistiu: fixo, só com o código do pedido', async () => {
  const { textoDoAvisoDePagamento } = await import('../../api/_aviso.mjs');
  const t = textoDoAvisoDePagamento({ codigo: 'BZ-ACDEF', evento: 'pedido_de_quem_desistiu' });
  assert.match(t, /^Pedido BZ-ACDEF: o telefone digitado aparece num pedido com desistência\./);
  assert.match(t, /O número não é verificado\./, 'qualquer um pode digitar o telefone de outra pessoa');
  assert.doesNotMatch(t, /este contato|já desistiu/, 'o aviso não afirma que é a mesma pessoa');
  assert.doesNotMatch(t.replace('BZ-ACDEF', ''), /[@\d]|\+55/);
  assert.match(textoDoAvisoDePagamento({ codigo: 'Ana\r\nBcc: x@y.com', evento: 'pedido_de_quem_desistiu' }), /^Um pedido novo: o telefone digitado aparece/);
});

/* OS PASSOS DA VENDA (10/12): Pix gerado e ainda não pago, modelo escolhido, material enviado, ajustes pedidos e prévia aprovada
   avisam só o dono, uma vez cada, em segundo plano; o que o cliente recebe não muda. Banco real (PGlite), pela API. */
let cenarioReal = null;
const cenario = () => (cenarioReal ||= montarLocal({ base: BASE }).then(local => ({ local, cen: criarCenario(local) })));
const PAGADOR = { nome: 'Ana', sobrenome: 'Souza', email: 'ana@exemplo.com', documento: '52998224725' };

/* um cliente com o aviso espiado: as dependências de sempre da API, mais quem recebe o aviso e o segundo plano */
async function clienteEspiado({ avisarDoPasso, semEscolher = false } = {}) {
  const { local, cen } = await cenario();
  const avisos = [], fundo = [];
  const avisar = avisarDoPasso || ((env, alerta) => { avisos.push(alerta); return true; });
  const segundoPlano = p => { fundo.push(p); };
  const pagamentos = criarServicoPagamentos({ banco: local.rpc, cfg: configPagamentos({}), avisar: alerta => avisar({}, alerta), segundoPlano });
  const extra = { pagamentos, armazem: local.armazem, env: { BZ_ENTREGA: 'ligada' }, avisarDoPasso: avisar, segundoPlano };
  const { n, c, dirs } = await cen.ateEscolher(extra, { escolher: !semEscolher });
  const codigo = (await local.db.query('select codigo from app.pedidos where conversa_id = $1', [c])).rows[0].codigo;
  const chegaram = async () => { await Promise.all(fundo); return avisos.filter(a => a.evento !== 'entrada_paga').map(a => ({ ...a })); };
  const aceitar = async () => {
    const esc = await n.chamar('POST', 'escopo', { conversa_id: c });
    assert.equal((await n.chamar('POST', 'confirmar', { conversa_id: c, proposta_id: esc.corpo.proposta_id, confirmo: true, inicio_imediato: true, condicoes_versao: VERSAO_CONDICOES })).status, 200);
  };
  const pix = () => n.chamar('POST', 'pagar', { conversa_id: c, metodo: 'pix', pagador: PAGADOR });
  const pagarEntrada = async tentativa_id => {
    await receber(new Request(BASE + '/api/pagamentos?acao=simular', { method: 'POST', body: JSON.stringify({ tentativa_id }), headers: { 'content-type': 'application/json' } }), {}, { banco: local.rpc });
  };
  return { local, cen, n, c, dirs, codigo, avisos, chegaram, aceitar, pix, pagarEntrada };
}
const eventos = lista => lista.map(a => a.evento);

test('modelo escolhido: UM aviso com o código; escolher de novo (o mesmo ou outro) não repete', async () => {
  const k = await clienteEspiado();
  assert.deepEqual(await k.chegaram(), [{ codigo: k.codigo, evento: 'modelo_escolhido' }]);
  for (const numero of [1, 2]) {
    assert.equal((await k.n.chamar('POST', 'escolher', { conversa_id: k.c, direcao_id: k.dirs.find(d => d.numero === numero).id })).status, 200);
  }
  assert.deepEqual(eventos(await k.chegaram()), ['modelo_escolhido']);
});

test('Pix da entrada gerado e não pago: UM aviso; pedir o mesmo Pix de novo não repete', async () => {
  const k = await clienteEspiado();
  await k.aceitar();
  const um = await k.pix(), dois = await k.pix();
  assert.equal(um.status, 200, JSON.stringify(um.corpo));
  assert.equal(um.corpo.tentativa.status, 'aguardando');
  assert.equal(dois.corpo.tentativa.id, um.corpo.tentativa.id, 'o mesmo QR');
  const lista = await k.chegaram();
  assert.deepEqual(eventos(lista), ['modelo_escolhido', 'pix_gerado']);
  assert.deepEqual(lista[1], { codigo: k.codigo, evento: 'pix_gerado', parcela: 'entrada' });
});

/* revisões do PR 427: o Pix achado pela consulta ao provedor fica sem `expira_em`; o status `aguardando` também prova que o QR já existiu */
test('Pix aguardando sem expira_em (achado pela consulta): pedir de novo não repete o aviso', async () => {
  const k = await clienteEspiado();
  await k.aceitar();
  const um = await k.pix();
  await k.local.db.query('update app.tentativas_pagamento set expira_em = null where id = $1', [um.corpo.tentativa.id]);
  esquecerAvisosDePassos();   /* (outra instância do Worker: sem a memória, só o banco segura a repetição) */
  assert.equal((await k.pix()).status, 200);
  assert.deepEqual(eventos(await k.chegaram()), ['modelo_escolhido', 'pix_gerado']);
});

test('toques ao mesmo tempo (escolher e Pix): um aviso de cada', async () => {
  const k = await clienteEspiado();
  const lista = await k.chegaram();
  assert.deepEqual(eventos(lista), ['modelo_escolhido']);
  /* a corrida da escolha: três pedidos juntos de um cliente novo */
  const outro = await clienteEspiado({ semEscolher: true });
  await Promise.all([1, 2, 3].map(() => outro.n.chamar('POST', 'escolher', { conversa_id: outro.c, direcao_id: outro.dirs[0].id })));
  assert.deepEqual(eventos(await outro.chegaram()), ['modelo_escolhido']);
  await outro.aceitar();
  await Promise.all([outro.pix(), outro.pix()]);
  assert.deepEqual(eventos(await outro.chegaram()), ['modelo_escolhido', 'pix_gerado']);
});

test('material enviado: UM aviso; enviar de novo é recusado e não repete', async () => {
  const k = await clienteEspiado();
  await k.aceitar();
  await k.pagarEntrada((await k.pix()).corpo.tentativa.id);
  assert.deepEqual(eventos(await k.chegaram()), ['modelo_escolhido', 'pix_gerado']);
  await enviarMaterial(k.local, k.n, k.c);
  assert.equal((await k.n.chamar('POST', 'material-enviar', { conversa_id: k.c })).status, 409);
  const lista = await k.chegaram();
  assert.deepEqual(eventos(lista), ['modelo_escolhido', 'pix_gerado', 'material_enviado']);
  assert.deepEqual(lista[2], { codigo: k.codigo, evento: 'material_enviado' });
});

const naPrevia = async () => {
  const k = await clienteEspiado();
  await k.aceitar();
  await k.pagarEntrada((await k.pix()).corpo.tentativa.id);
  const agora = new Date().toISOString();
  await forcarEntrega(k.local.db, { conversa_id: k.c }, { passo: 'previa', cliente_captacao: CLIENTE, entrega_ate: '2026-12-01', previa_url: PREVIA, previa_em: agora,
    prazo: JSON.stringify({ entrada_em: agora, numero_em: agora, conta_desde: agora, pausas: [{ desde: agora, ate: null }] }) });
  await k.local.db.query("update app.materiais m set status = 'enviado', enviado_em = now() from app.entregas e where e.id = m.entrega_id and e.conversa_id = $1", [k.c]);
  k.avisos.length = 0;   /* (só o que vier da prévia em diante) */
  return k;
};

test('ajustes na prévia: UM aviso, sem o texto da pessoa; mandar a mesma lista de novo é recusado e não repete', async () => {
  const k = await naPrevia();
  const lista = { conversa_id: k.c, rodada_base: 0, texto: 'Trocar a foto da capa.' };
  assert.equal((await k.n.chamar('POST', 'previa-ajustes', lista)).status, 200);
  assert.equal((await k.n.chamar('POST', 'previa-ajustes', lista)).status, 409);
  assert.deepEqual(await k.chegaram(), [{ codigo: k.codigo, evento: 'ajustes_previa' }]);
});

test('prévia aprovada: UM aviso (repetir é recusado); o Pix do restante gerado depois avisa como restante', async () => {
  const k = await naPrevia();
  assert.equal((await k.n.chamar('POST', 'previa-aprovar', { conversa_id: k.c, rodada_base: 0 })).status, 200);
  assert.equal((await k.n.chamar('POST', 'previa-aprovar', { conversa_id: k.c, rodada_base: 0 })).status, 409);
  assert.deepEqual(await k.chegaram(), [{ codigo: k.codigo, evento: 'previa_aprovada' }]);
  const resto = await k.pix();
  assert.equal(resto.status, 200, JSON.stringify(resto.corpo));
  assert.deepEqual((await k.chegaram()).slice(1), [{ codigo: k.codigo, evento: 'pix_gerado', parcela: 'restante' }]);
});

test('ajuste pedido em texto no modelo: UM aviso enquanto houver pedido esperando o dono, sem o texto da pessoa', async () => {
  const k = await clienteEspiado();
  for (const texto of ['Quero o mapa no rodapé', 'Quero o mapa no rodapé']) {
    assert.equal((await k.n.chamar('POST', 'pedido-livre', { conversa_id: k.c, texto })).status, 200);
  }
  assert.deepEqual((await k.chegaram()).slice(1), [{ codigo: k.codigo, evento: 'pedido_livre' }]);
});

test('ajuste pelas opções da tela no modelo: UM aviso no primeiro; outro ajuste, e desfazer e refazer, não repetem', async () => {
  const k = await clienteEspiado();
  const ajustar = opcao => k.n.chamar('POST', 'ajustar', { conversa_id: k.c, opcao });
  assert.equal((await ajustar({ operacao: 'usar_paleta_de', direcao: 2 })).status, 200);
  assert.equal((await ajustar({ operacao: 'usar_tipografia_de', direcao: 2 })).status, 200);
  assert.equal((await k.n.chamar('POST', 'desfazer', { conversa_id: k.c })).status, 200);
  assert.equal((await ajustar({ operacao: 'usar_tipografia_de', direcao: 2 })).status, 200);
  assert.deepEqual((await k.chegaram()).slice(1), [{ codigo: k.codigo, evento: 'ajuste_modelo' }]);
});

test('Pix que venceu e foi gerado de novo é o mesmo acontecimento: não repete o aviso', async () => {
  const k = await clienteEspiado();
  await k.aceitar();
  const um = await k.pix();
  await k.local.db.query("update app.tentativas_pagamento set status = 'expirada' where id = $1", [um.corpo.tentativa.id]);
  const dois = await k.pix();
  assert.equal(dois.status, 200, JSON.stringify(dois.corpo));
  assert.notEqual(dois.corpo.tentativa.id, um.corpo.tentativa.id, 'um QR novo');
  assert.deepEqual(eventos(await k.chegaram()), ['modelo_escolhido', 'pix_gerado']);
});

test('o aviso de um passo vai em segundo plano: lento ou quebrado, a resposta ao cliente é a mesma e o log não leva dado', async t => {
  const linhas = [];
  t.mock.method(console, 'error', l => linhas.push(String(l)));
  const parado = await clienteEspiado({ avisarDoPasso: () => new Promise(() => {}) });   /* (o escolher do cenário já respondeu 200 sem esperar) */
  await parado.aceitar();
  assert.equal((await parado.pix()).status, 200);
  const quebrado = await clienteEspiado({ avisarDoPasso: () => { throw new Error('telefone +5521987654321'); } });
  assert.equal((await quebrado.n.chamar('POST', 'pedido-livre', { conversa_id: quebrado.c, texto: 'Quero o mapa no rodapé' })).status, 200);
  await quebrado.aceitar();
  assert.equal((await quebrado.pix()).status, 200);
  await new Promise(r => setImmediate(r));
  assert.ok(linhas.length >= 1, 'a falha aparece no log');
  assert.doesNotMatch(linhas.join(' '), /\+55|BZ-/);
});

test('os textos dos passos da venda: fixos, só com o código do pedido, e o assunto diz o passo', async () => {
  const { textoDoAvisoDePagamento } = await import('../../api/_aviso.mjs');
  const casos = [
    ['modelo_escolhido', undefined, /o cliente escolheu um modelo/],
    ['pix_gerado', 'entrada', /gerou o Pix da entrada e ainda não pagou/],
    ['pix_gerado', 'restante', /gerou o Pix do restante e ainda não pagou/],
    ['material_enviado', undefined, /o cliente enviou o material/],
    ['ajuste_modelo', undefined, /o cliente ajustou o modelo pelas opções da tela/],
    ['pedido_livre', undefined, /o cliente pediu um ajuste no modelo/],
    ['ajustes_previa', undefined, /o cliente pediu ajustes na prévia/],
    ['previa_aprovada', undefined, /o cliente aprovou a prévia/]
  ];
  for (const [evento, parcela, esperado] of casos) {
    const t = textoDoAvisoDePagamento({ codigo: 'BZ-ACDEF', evento, parcela });
    assert.match(t, /^Pedido BZ-ACDEF: /, evento);
    assert.match(t, esperado, evento);
    assert.doesNotMatch(t.replace('BZ-ACDEF', ''), /[@\d]|\+55/, evento);
    assert.match(textoDoAvisoDePagamento({ codigo: 'Ana\r\nBcc: x@y.com', evento, parcela }), /^Um pedido: /, evento);
  }
});
