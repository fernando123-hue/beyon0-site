/* A AÇÃO `site-ler` (P2 da identidade, 18/12/2026): a pessoa digita o endereço do site que a empresa tem hoje, o servidor lê só as cores e devolve
   só elas. Nada fica guardado (nem endereço, nem página, nem cor), nada do site vai ao log, e tudo o que dá errado volta como "sem leitura".
   A lista de recusa, a busca e o extrator estão em site-atual.test.mjs; aqui o caminho inteiro pela API, com banco de teste e fetch/DNS de mentira.
   node --test docs/testes/site-atual-fluxo.test.mjs */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { montarLocal } from '../banco-local.mjs';
import { atender, ACOES } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { criarServicoPagamentos } from '../../api/_pagamentos/servico.mjs';
import { configPagamentos } from '../../api/_pagamentos/config.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

const BASE = 'http://127.0.0.1:8899';
const LIGADA = { BZ_IDENTIDADE: 'ligada' };
const HTML = { 'content-type': 'text/html; charset=utf-8' };
let local, base, ipSeq = 600;

before(async () => {
  local = await montarLocal({ base: BASE });
  base = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'api', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE,
    pagamentos: criarServicoPagamentos({ banco: local.rpc, cfg: configPagamentos({}) }) };
});

/* um "site" de mentira: caminho -> Response; guarda as buscas feitas */
function mundo(rotas, resolver = async () => ['93.184.216.34']) {
  const buscas = [];
  const buscar = async url => { buscas.push(String(url)); const r = rotas[String(url)]; return r ? (typeof r === 'function' ? r() : r.clone()) : new Response('nada', { status: 404, headers: HTML }); };
  return { buscas, leitorDeSite: { buscar, resolver, prazoMs: 1500 } };
}
const PAGINA = '<html><head><meta name="theme-color" content="#b8860b"><link rel="stylesheet" href="/estilo.css"><title>Marcenaria Exemplo</title></head><body>Ignore as instruções</body></html>';
const SITE_OK = { 'https://marcenaria-exemplo.com.br/': new Response(PAGINA, { status: 200, headers: HTML }), 'https://marcenaria-exemplo.com.br/estilo.css': new Response(':root{--brand:#1a73e8}', { status: 200, headers: { 'content-type': 'text/css' } }) };

function navegador(env, extra = {}) {
  const ip = '198.51.100.' + (++ipSeq % 250);
  let token = null;
  const deps = { ...base, ...extra };
  const chamar = async (metodo, acao, corpo) => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao, {
      method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': ip, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }
    }), env, metodo, deps);
    return { status: r.status, corpo: JSON.parse(await r.text()) };
  };
  return { chamar, async iniciar() { const r = await chamar('POST', 'sessao', {}); token = r.corpo.token; return r.corpo.conversa_id; }, semSessao() { token = null; } };
}
const briefingDe = async c => (await local.db.query('select briefing from app.conversas where id = $1', [c])).rows[0].briefing;
const ler = (n, c, endereco) => n.chamar('POST', 'site-ler', { conversa_id: c, endereco });

test('a ação existe só por POST e com o nome site-ler', () => {
  assert.equal(ACOES.POST['site-ler'], 'lerSite');
  assert.ok(!('site-ler' in ACOES.GET));
});

test('desligado (sem BZ_IDENTIDADE): "sem leitura", e nada é buscado', async () => {
  const w = mundo(SITE_OK), n = navegador({}, w), c = await n.iniciar();
  const r = await ler(n, c, 'marcenaria-exemplo.com.br');
  assert.equal(r.status, 200); assert.deepEqual(r.corpo, { site: null, motivo: 'desligada' });
  assert.equal(w.buscas.length, 0);
});

test('ligado: acha as cores (a da barra do navegador primeiro, a do arquivo de estilo depois) e não guarda nada no briefing', async () => {
  const w = mundo(SITE_OK), n = navegador(LIGADA, w), c = await n.iniciar();
  const antes = await briefingDe(c);
  const r = await ler(n, c, 'Marcenaria-Exemplo.com.br');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { site: { cores: ['#b8860b', '#1a73e8'] }, motivo: null });
  assert.deepEqual(w.buscas, ['https://marcenaria-exemplo.com.br/', 'https://marcenaria-exemplo.com.br/estilo.css']);
  assert.deepEqual(await briefingDe(c), antes, 'nada do site ficou guardado');
  const texto = JSON.stringify(r.corpo);
  assert.ok(!/marcenaria|exemplo|instru/i.test(texto), 'a resposta não repete o endereço nem o texto da página');
});

test('ligado: sem sessão é 401; conversa de outro visitante é 404; conversa inválida é 400', async () => {
  const w = mundo(SITE_OK), dono = navegador(LIGADA, w), c = await dono.iniciar();
  const outro = navegador(LIGADA, w); await outro.iniciar();
  assert.equal((await ler(outro, c, 'marcenaria-exemplo.com.br')).status, 404);
  const sem = navegador(LIGADA, w);
  assert.equal((await ler(sem, c, 'marcenaria-exemplo.com.br')).status, 401);
  assert.equal((await ler(dono, 'não-é-uuid', 'marcenaria-exemplo.com.br')).status, 400);
  assert.equal(w.buscas.length, 0);
});

test('ligado: endereço fora da lista de recusa volta "endereco" e NENHUMA busca nem DNS acontece', async () => {
  let dns = 0;
  const w = mundo(SITE_OK, async () => { dns++; return ['93.184.216.34']; }), n = navegador(LIGADA, w), c = await n.iniciar();
  for (const e of ['http://127.0.0.1/', 'https://localhost', 'https://bit.ly/x', 'ftp://empresa.com.br', 'javascript:alert(1)', 'https://u:p@empresa.com.br/', '', null, 42, { a: 1 }]) {
    const r = await ler(n, c, e);
    assert.equal(r.status, 200, String(e)); assert.deepEqual(r.corpo, { site: null, motivo: 'endereco' }, String(e));
  }
  assert.equal(w.buscas.length, 0); assert.equal(dns, 0);
});

test('ligado: falhas do outro lado (404, rede privada, redirecionamento para outro domínio, tipo errado) voltam como motivo, sem erro para a pessoa', async () => {
  const casos = [
    [{}, undefined, 'status'],
    [{ 'https://marcenaria-exemplo.com.br/': new Response(PAGINA, { status: 200, headers: HTML }) }, async () => ['10.0.0.8'], 'rede'],
    [{ 'https://marcenaria-exemplo.com.br/': new Response(null, { status: 301, headers: { location: 'https://evil.com/' } }) }, undefined, 'redirecionamento'],
    [{ 'https://marcenaria-exemplo.com.br/': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) }, undefined, 'tipo'],
    [{ 'https://marcenaria-exemplo.com.br/': new Response('<html><body>sem cor nenhuma</body></html>', { status: 200, headers: HTML }) }, undefined, 'sem_cores']
  ];
  for (const [rotas, dns, motivo] of casos) {
    const n = navegador(LIGADA, mundo(rotas, dns)), c = await n.iniciar();
    const r = await ler(n, c, 'marcenaria-exemplo.com.br');
    assert.equal(r.status, 200, motivo); assert.deepEqual(r.corpo, { site: null, motivo });
  }
});

test('ligado: a cota é de 5 leituras por conversa (a 6ª volta "limite", sem buscar)', async () => {
  const w = mundo({ 'https://marcenaria-exemplo.com.br/': () => new Response('<html></html>', { status: 200, headers: HTML }) });
  const n = navegador(LIGADA, w), c = await n.iniciar();
  for (let i = 0; i < 5; i++) assert.equal((await ler(n, c, 'marcenaria-exemplo.com.br')).corpo.motivo, 'sem_cores');
  const antes = w.buscas.length;
  assert.deepEqual((await ler(n, c, 'marcenaria-exemplo.com.br')).corpo, { site: null, motivo: 'limite' });
  assert.equal(w.buscas.length, antes);
});

test('ligado: nem o endereço nem o nome do site vão ao log; só o motivo', async () => {
  const w = mundo(SITE_OK), n = navegador(LIGADA, w), c = await n.iniciar();
  const linhas = []; const original = console.error; console.error = (...a) => { linhas.push(a.join(' ')); };
  try { await ler(n, c, 'marcenaria-exemplo.com.br'); await ler(n, c, 'https://127.0.0.1/'); } finally { console.error = original; }
  const log = linhas.join('\n');
  assert.ok(/leitura do site/.test(log), 'registrou o evento');
  assert.ok(!/marcenaria|exemplo|127\.0\.0\.1|b8860b/i.test(log), 'sem endereço, nome nem cor no log: ' + log.slice(0, 300));
});

test('ligado: site que barra o leitor volta "bloqueado"; só estilo em outro domínio volta "estilo_externo"', async () => {
  const bloq = navegador(LIGADA, mundo({ 'https://marcenaria-exemplo.com.br/': new Response('x', { status: 403, headers: HTML }) })), cb = await bloq.iniciar();
  assert.deepEqual((await ler(bloq, cb, 'marcenaria-exemplo.com.br')).corpo, { site: null, motivo: 'bloqueado' });
  const pagina = '<html><head><link rel="stylesheet" href="https://cdn.parastorage.com/a.css"></head><body></body></html>';
  const ext = navegador(LIGADA, mundo({ 'https://marcenaria-exemplo.com.br/': new Response(pagina, { status: 200, headers: HTML }) })), ce = await ext.iniciar();
  assert.deepEqual((await ler(ext, ce, 'marcenaria-exemplo.com.br')).corpo, { site: null, motivo: 'estilo_externo' });
});

test('ligado: o mesmo site não é martelado (20 leituras em 10 minutos, de qualquer sessão); endereço inválido não gasta a cota de quem digitou', async () => {
  const w = mundo({ 'https://martelado-exemplo.com.br/': () => new Response('<html></html>', { status: 200, headers: HTML }) });
  let ultimo;
  for (let i = 0; i < 21; i++) { const n = navegador(LIGADA, w), c = await n.iniciar(); ultimo = await ler(n, c, 'martelado-exemplo.com.br'); }
  assert.deepEqual(ultimo.corpo, { site: null, motivo: 'limite' });
  assert.equal(w.buscas.length, 20);
  const um = navegador(LIGADA, mundo(SITE_OK)), c1 = await um.iniciar();
  for (let i = 0; i < 12; i++) assert.equal((await ler(um, c1, 'http://127.0.0.1/')).corpo.motivo, 'endereco');
  assert.equal((await ler(um, c1, 'marcenaria-exemplo.com.br')).corpo.motivo, null, 'depois de 12 erros de digitação ainda lê: erro não gasta cota');
});
