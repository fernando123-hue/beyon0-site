/* O CANAL DO WHATSAPP FICA FECHADO ATÉ O DONO LIGAR (02/12, docs/specs/2026-12-02-whatsapp-canal-fechado.md; a porta nova da API oficial da Meta
   é de 09/12 e está em api/whatsapp.mjs, provada em whatsapp-porta.test.mjs). O fornecedor intermediário continua fora do repositório.
   Provas aqui: desligada ou com os segredos antigos esquecidos no Worker, /api/whatsapp dá 404 em todo método, igual a rota que não existe;
   só a porta liga a conversa ao Worker e só o responder envia; o responder não nasce sem remetente. A conversa e o banco ficam guardados e
   testados nos outros whatsapp-*.test.mjs. npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as lerJsonc } from '../../cloudflare/jsonc.mjs';
import { criarTransporte } from '../../api/_vendas/transporte.mjs';
import { criarResponder, TETO_CANAL_PADRAO, TETO_NUMERO } from '../../api/_whatsapp/responder.mjs';
import { criarRoteador, ROTAS } from '../../cloudflare/rotas.mjs';
import worker from '../../cloudflare/worker.mjs';

const RAIZ = new URL('../../', import.meta.url);
const ler = f => readFileSync(new URL(f, RAIZ), 'utf8');
const existe = f => existsSync(new URL(f, RAIZ));
const fontes = pasta => readdirSync(new URL(pasta, RAIZ), { recursive: true }).map(f => pasta + String(f).replaceAll('\\', '/')).filter(f => /\.m?js$/.test(f));
const CODIGO_DO_SERVIDOR = [...fontes('api/'), ...fontes('cloudflare/'), ...fontes('scripts/')];

const WRANGLER = lerJsonc(ler('wrangler.jsonc'));
const BLOCOS = [['produção', WRANGLER.vars], ['staging (env.previa)', WRANGLER.env.previa.vars], ['prévias de branch (env.previa.previews)', WRANGLER.env.previa.previews.vars]];
const SUPABASE_FALSO = { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_CHAVE_SECRETA: 'sb_secret_' + 'x'.repeat(30) };
/* o pior caso: os segredos antigos esquecidos no Worker, o banco configurado e alguém religando a variável no painel */
const RESTOS = { ...WRANGLER.vars, WHATSAPP_LIGADO: 'ligado', KAPSO_WEBHOOK_SEGREDO: 's'.repeat(40), KAPSO_API_KEY: 'k'.repeat(32), WHATSAPP_TETO_DIA: '100', ...SUPABASE_FALSO };
const ENVS = [['vazio', {}], ...BLOCOS, ['religado no painel, com os segredos antigos', RESTOS]];
const METODOS = ['GET', 'POST', 'OPTIONS', 'PUT', 'DELETE', 'HEAD', 'PATCH'];

const ctxFalso = () => { const fila = []; return { fila, waitUntil: p => fila.push(p) }; };
const pedido = (caminho, metodo) => new Request('https://beyonzero.com.br' + caminho, {
  method: metodo,
  headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7', 'cf-connecting-ip': '203.0.113.7', 'x-webhook-event': 'whatsapp.message.received', 'x-webhook-signature': 'a'.repeat(64), 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64) },
  body: ['POST', 'PUT', 'PATCH'].includes(metodo) ? JSON.stringify({ message: { id: 'wamid.x', from: '5521999990001', type: 'text', text: { body: 'oi' } }, phone_number_id: '1' }) : undefined
});
/* troca o fetch global por um que recusa e anota: nenhuma saída de rede pode acontecer */
async function semRede(fn) {
  const original = globalThis.fetch, urls = [];
  globalThis.fetch = async u => { urls.push(String(u)); throw new Error('rede proibida aqui'); };
  try { await fn(); } finally { globalThis.fetch = original; }
  return urls;
}

test('/api/whatsapp dá 404 igual a rota que não existe: todo método, todo ambiente (mesmo religado e com os segredos antigos), sem rede e sem trabalho em segundo plano', async () => {
  const rotear = criarRoteador(ROTAS);
  const CAMINHOS = ['/api/whatsapp', '/api/whatsapp/', '/api/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=123'];
  const urls = await semRede(async () => {
    for (const [nome, env] of ENVS) for (const caminho of CAMINHOS) for (const metodo of METODOS) {
      const rotulo = [nome, metodo, caminho].join(' ');
      const ctx = ctxFalso();
      for (const r of [await rotear(pedido(caminho, metodo), env, ctx), await worker.fetch(pedido(caminho, metodo), env, ctx)]) {
        const inexistente = await rotear(pedido('/api/naoexiste', metodo), env, ctxFalso());
        assert.equal(r.status, 404, rotulo);
        assert.equal(r.headers.get('allow'), null, rotulo);
        assert.deepEqual([...r.headers], [...inexistente.headers], rotulo);
        assert.equal(await r.text(), await inexistente.text(), rotulo);
      }
      assert.equal(ctx.fila.length, 0, rotulo);
    }
  });
  assert.deepEqual(urls, []);
});

test('o fornecedor antigo continua fora do repositório; a rota nova (API direta da Meta) está na tabela, oculta enquanto desligada', () => {
  for (const f of ['api/_whatsapp/kapso.mjs', 'api/_whatsapp/entrada.mjs']) assert.equal(existe(f), false, f);
  assert.equal(Object.hasOwn(ROTAS, 'whatsapp'), true);
  assert.equal(typeof ROTAS.whatsapp.oculta, 'function', 'sem o interruptor de rota oculta, a rota desligada daria 405 com allow');
  for (const f of ['api/whatsapp.mjs', 'api/_whatsapp/responder.mjs', 'api/_whatsapp/saida.mjs', 'api/_whatsapp/meta-entrada.mjs', 'api/_whatsapp/meta-envio.mjs']) assert.equal(existe(f), true, f);
});

/* segue os import relativos a partir da entrada do Worker: é o que vai no pacote publicado */
function alcancaveis(entrada) {
  const vistos = new Set(), fila = [new URL(entrada, RAIZ)];
  while (fila.length) {
    const url = fila.pop();
    if (vistos.has(url.href) || !existsSync(url)) continue;
    vistos.add(url.href);
    for (const m of readFileSync(url, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) fila.push(new URL(m[1], url));
  }
  return [...vistos].map(h => fileURLToPath(h).replaceAll('\\', '/'));
}
test('o canal só RESPONDE: um único ponto liga a conversa da Meta ao Worker (api/whatsapp.mjs), um único remetente, um único endereço de envio e nenhuma rotina, cron ou outra rota envia', () => {
  const noPacote = alcancaveis('cloudflare/worker.mjs');
  assert.ok(noPacote.some(f => f.endsWith('/api/vendas.mjs')) && noPacote.some(f => f.endsWith('/api/rotinas.mjs')), 'o caminhante segue os import de verdade');
  assert.ok(noPacote.some(f => f.endsWith('/api/whatsapp.mjs')), 'a rota nova está no pacote');
  /* quem importa o responder e os arquivos da Meta: só a porta */
  const importa = re => CODIGO_DO_SERVIDOR.filter(f => re.test(ler(f)));
  /* casa pelo NOME do arquivo, com qualquer caminho (inclusive './responder.mjs' de um irmão em api/_whatsapp/), import estático, dinâmico, sem 'from' ou require */
  const IMPORTA = nome => new RegExp('(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\bimport\\s+|\\brequire\\s*\\(\\s*)[\'"][^\'"]*' + nome + '\\.mjs[\'"]');
  assert.deepEqual(importa(IMPORTA('responder')), ['api/whatsapp.mjs'], 'só a porta faz o responder nascer');
  assert.ok(IMPORTA('responder').test("import './responder.mjs'") && IMPORTA('responder').test("await import('../_whatsapp/responder.mjs')") && IMPORTA('responder').test("import { x } from './responder.mjs'"), 'a regex enxerga irmão, dinâmico e import sem from');
  assert.deepEqual(importa(IMPORTA('meta-(?:envio|entrada)')).sort(),['api/_whatsapp/meta-envio.mjs', 'api/whatsapp.mjs'], 'a entrada e o envio da Meta: só a porta (e o envio, que reaproveita os formatos da entrada)');
  assert.deepEqual(importa(/\.enviarTexto\s*\(/), ['api/_whatsapp/responder.mjs'], 'só o responder pede envio, e quem envia é injetado');
  assert.deepEqual(importa(/\benviarTexto\s*\([^)]*\)\s*\{/), ['api/_whatsapp/meta-envio.mjs'], 'o único remetente é o da Meta');
  assert.deepEqual(importa(/graph\.facebook\.com|\/meta\/whatsapp\/|messaging_product/).sort(), ['api/_whatsapp/meta-envio.mjs', 'api/whatsapp.mjs'], 'o endereço de envio só no remetente (e a porta só o monta com a versão)');
  assert.deepEqual(importa(/criarEnvioMeta/).sort(), ['api/_whatsapp/meta-envio.mjs', 'api/whatsapp.mjs']);
  for (const f of ['api/rotinas.mjs', 'api/vendas.mjs', 'api/pagamentos.mjs', 'api/leads.mjs', 'api/painel.mjs', 'api/atendente.mjs', 'api/evento.mjs']) assert.doesNotMatch(ler(f), /_whatsapp\/(?:meta-envio|responder)/, f);
});

test('o responder falha fechado: sem remetente ele nem nasce (antes de tocar no banco, no Zero ou na sessão)', () => {
  const tocou = [];
  const base = { banco: async n => { tocou.push(n); return {}; }, criarVisitantes: () => { tocou.push('visitantes'); return {}; }, chamarZero: async () => { tocou.push('zero'); }, segredo: 's'.repeat(40), log: () => {} };
  for (const envio of [undefined, null, {}, { enviarTexto: 'sim' }, true]) {
    assert.throws(() => criarResponder({ ...base, envio }), /sem remetente/, JSON.stringify(envio));
  }
  assert.deepEqual(tocou, []);
  assert.equal(typeof criarResponder({ ...base, envio: { async enviarTexto() {} } }), 'function');
});

test('a chave fica escrita como desligada nos três blocos do wrangler.jsonc e nada do fornecedor antigo sobra em configuração, código ou aviso de privacidade', () => {
  for (const [nome, vars] of BLOCOS) {
    assert.equal(vars.WHATSAPP_LIGADO, '', nome);
    assert.deepEqual(Object.keys(vars).filter(k => /KAPSO|WHATSAPP_TETO/.test(k)), [], nome);
  }
  const arquivos = [...CODIGO_DO_SERVIDOR, ...fontes('js/'), 'wrangler.jsonc', '.env.example', 'privacidade.html', 'condicoes.html', 'vercel.json', 'package.json'];
  assert.deepEqual(arquivos.filter(f => /kapso/i.test(ler(f))), []);
  assert.match(ler('.env.example'), /^WHATSAPP_LIGADO=\s*$/m);
});

test('o aviso de privacidade é verdadeiro com o canal fechado: não promete atendimento automático no WhatsApp nem cita quem saiu', () => {
  const priv = ler('privacidade.html');
  assert.doesNotMatch(priv, /id="whatsapp"|Atendimento pelo WhatsApp da Beyon Zero|número oficial|atendimento pelo WhatsApp: recebem/);
  assert.match(priv, /Meta \(WhatsApp, onde a conversa acontece\)/, 'a conversa à mão pelo WhatsApp continua declarada');
});

test('os tetos da conversa guardada não mudaram', () => {
  assert.equal(TETO_CANAL_PADRAO, 100, 'respostas do canal em 24 h');
  assert.equal(TETO_NUMERO, 30, 'respostas por número em 24 h');
});

/* (achado de 30/11) o transporte de PRODUÇÃO (PostgREST, api/_vendas/transporte.mjs) só aceitava vendas_, pagamentos_, rotinas_ e atendente_:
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
test('o transporte de produção aceita cada função app.* das migrations e cada nome que api/ chama (as do Zap, as da desistência e as que já aceitava)', async () => {
  assert.ok(NOMES_DAS_MIGRATIONS.length >= 100, 'achou as funções das migrations: ' + NOMES_DAS_MIGRATIONS.length);
  for (const n of NOMES_DO_CODIGO) assert.ok(NOMES_DAS_MIGRATIONS.includes(n), n + ': o código chama e nenhuma migration cria');
  const zap = NOMES_DO_BANCO.filter(n => n.startsWith('whatsapp_'));
  assert.ok(zap.length >= 9, 'achou as chamadas do Zap: ' + zap.join(', '));
  assert.deepEqual(NOMES_DO_BANCO.filter(n => n.startsWith('desistencia_')), ['desistencia_desfazer', 'desistencia_envio', 'desistencia_marcar', 'desistencia_paradas', 'desistencia_pendentes', 'desistencia_preparar', 'desistencia_restante', 'desistencia_ver']);
  const nomes = NOMES_DO_BANCO;   /* (sem exceção: cada função que o banco tem e que o código chama atravessa o transporte) */
  const original = globalThis.fetch, urls = [];
  globalThis.fetch = async u => { urls.push(String(u)); return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    const rpc = criarTransporte(SUPABASE_FALSO);
    for (const n of nomes) assert.deepEqual(await rpc(n, {}), { ok: true }, n);
  } finally { globalThis.fetch = original; }
  assert.deepEqual(urls, nomes.map(n => SUPABASE_FALSO.SUPABASE_URL + '/rest/v1/rpc/' + n));
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('whatsapp_x;drop', {}), e => e.codigo === '22023', 'a lista continua fechada');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('auth_qualquer', {}), e => e.codigo === '22023');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('desistencia_x;drop', {}), e => e.codigo === '22023');
  await assert.rejects(criarTransporte(SUPABASE_FALSO)('desistencia', {}), e => e.codigo === '22023', 'só o prefixo, sem nome');
});
