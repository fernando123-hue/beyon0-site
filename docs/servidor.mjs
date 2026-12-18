// Servidor estático mínimo (node puro) para o verificador e as medições.
import http from 'node:http';
import http2 from 'node:http2';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve, relative, isAbsolute } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { lerHeaders, cabecalhosPara } from '../cloudflare/cabecalhos.mjs';

const RAIZ = resolve(process.argv[2] || process.cwd());
const PORTA = +(process.argv[3] || 8899);
const COMPRIMIR = process.env.COMPRIMIR === '1';
/* CACHE=1: como o Worker da Cloudflare serve os assets (ETag + max-age=0, must-revalidate, ou o Cache-Control do _headers,
   hoje 300 s em /js e /css): o navegador guarda, revalida com 304 e monta o cache de código do V8. Sem isso (no-store) toda
   travessia baixa e compila tudo de novo, pior que a real. Com CACHE=1 sirva a pasta MONTADA (cloudflare/montar-publico.mjs,
   que põe o ?v no HTML): na raiz do repositório o HTML não tem ?v e um JS editado demora até 5 min para valer */
const CACHE = process.env.CACHE === '1';
const COMPRIMIVEL = /^(text\/|application\/(json|xml)|image\/svg)/;
/* paridade com o deploy: os cabeçalhos das páginas vêm do _headers (a fonte única, a mesma que a Cloudflare aplica),
   lido pelo mesmo leitor dos testes (cloudflare/cabecalhos.mjs): CSP como header, nosniff, frame-ancestors… */
let REGRAS_HEADERS = [];
try { REGRAS_HEADERS = lerHeaders(await readFile(join(RAIZ, '_headers'), 'utf8')); } catch { /* sem _headers */ }
/* o caminho que o _headers conhece: /orcamento.html e /index.html valem como /orcamento e / (html_handling da Cloudflare) */
const cabecalhos = caminho => Object.fromEntries(cabecalhosPara(REGRAS_HEADERS, caminho.replace(/\/index\.html$/, '/').replace(/(.)\.html$/, '$1')));
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.mp4': 'video/mp4'
};

/* /api/* como na Vercel: o arquivo api/<nome>.mjs exporta GET/POST(Request) e devolve um Response.
   Aqui o banco é o de memória (BZ_LOCAL=1, api/_banco.mjs); a chave do painel vem de PAINEL_CHAVE. */
process.env.BZ_LOCAL = '1';
if (process.env.BZ_ENTREGA_LOCAL !== 'desligada') process.env.BZ_ENTREGA = 'ligada';   /* (só no servidor local: o interruptor da entrega, api/_material/interruptor.mjs; BZ_ENTREGA_LOCAL=desligada é a rodada do E2E sem a entrega) */
/* (avisos automáticos, 05/12) o servidor local abre a coleta do e-mail dos avisos (o campo da tela do material); o ENVIO só existe em produção (api/_entrega/avisos-automaticos.mjs), então nada sai daqui */
if (process.env.BZ_AVISOS === undefined) process.env.BZ_AVISOS = 'ligado';
/* a planta viva (PR 2c): a flag BZ_PLANTA (api/_vendas/planta.mjs) fica ligada no servidor local, para a página ser vista e medida com a faixa; BZ_PLANTA_LOCAL=desligada sobe a página como ela é com a flag desligada (a produção hoje), a outra ponta do A/B de docs/medir-planta.mjs e do E2E */
if (process.env.BZ_PLANTA_LOCAL !== 'desligada') process.env.BZ_PLANTA = 'ligada'; else delete process.env.BZ_PLANTA;
/* o chat limpo (orçamento no chat, parte 1): DESLIGADO no servidor local por padrão (o E2E de hoje roda igual); BZ_CHAT_LIMPO_LOCAL=ligada liga (docs/e2e-chat-limpo.mjs) */
if (process.env.BZ_CHAT_LIMPO_LOCAL === 'ligada') process.env.BZ_CHAT_LIMPO = 'ligado'; else delete process.env.BZ_CHAT_LIMPO;
/* os modelos e os ajustes na conversa (parte 2): só com o chat limpo; BZ_CHAT_MODELOS_LOCAL=ligada liga */
if (process.env.BZ_CHAT_MODELOS_LOCAL === 'ligada') process.env.BZ_CHAT_MODELOS = 'ligado'; else delete process.env.BZ_CHAT_MODELOS;
/* o resumo e o pagamento na conversa (parte 3): só com os modelos na conversa; BZ_CHAT_RESUMO_LOCAL=ligada liga */
if (process.env.BZ_CHAT_RESUMO_LOCAL === 'ligada') process.env.BZ_CHAT_RESUMO = 'ligado'; else delete process.env.BZ_CHAT_RESUMO;
/* a identidade antes dos três modelos (P0 e P1): DESLIGADA no servidor local por padrão; BZ_IDENTIDADE_LOCAL=ligada liga (docs/e2e-logo.mjs) */
if (process.env.BZ_IDENTIDADE_LOCAL === 'ligada') process.env.BZ_IDENTIDADE = 'ligada'; else delete process.env.BZ_IDENTIDADE;
delete process.env.SUPABASE_URL;    /* (teste local nunca grava no banco de produção) */
delete process.env.SUPABASE_CHAVE_SECRETA;
delete process.env.SUPABASE_CHAVE_PUBLICA;
/* agente de vendas local: banco PGlite com as migrations, visitantes de desenvolvimento, gateway simulado.
   IA simulada por padrão (de graça); BZ_IA_REAL=1 + ANTHROPIC_API_KEY usa a de verdade (custa), com o teto e o livro do
   gasto de docs/ia-local.mjs (BZ_IA_TETO_USD, padrão US$ 3, somado entre servidores); BZ_IA_REPRODUZIR=<fita> repete uma
   rodada gravada (BZ_IA_GRAVAR) sem gastar. A JEV_SOMBRA chama o SDK direto, fora do teto: nunca no local */
if (process.env.BZ_IA_REAL !== '1') delete process.env.ANTHROPIC_API_KEY;
delete process.env.JEV_SOMBRA;
/* BZ_SEM_CONSULTOR=1: a tela se comporta como sem consultor (sessao-config diz consultor: false; api/vendas.mjs só
   aceita isso com BZ_LOCAL); a IA simulada continua gerando os modelos. É o modo do E2E do orçamento sem IA */
if (process.env.BZ_SEM_CONSULTOR === '1') console.log('[servidor] BZ_SEM_CONSULTOR=1: a página do orçamento abre sem o consultor');
for (const k of ['MP_AMBIENTE', 'MP_ACCESS_TOKEN', 'MP_PUBLIC_KEY', 'MP_WEBHOOK_SEGREDO', 'MP_USER_ID', 'CRON_SECRET']) delete process.env[k];   /* (local: o Mercado Pago SIMULADO; credencial real nunca roda aqui) */
delete process.env.SITE_URL;
try {
  const { montarLocal } = await import('./banco-local.mjs');
  await montarLocal({ base: 'http://127.0.0.1:' + PORTA });
} catch (e) { console.warn('[servidor] agente de vendas local indisponível (rode npm install):', e.message); }
/* a IA local: falha aqui (BZ_IA_REAL=1 sem chave, livro ilegível, fita ilegível) derruba o servidor, nunca cai na simulada calada */
{
  const { montarIALocal } = await import('./ia-local.mjs');
  const ia = await montarIALocal(process.env);
  /* sem o banco local não há gancho: a chave sai do ambiente, para nenhuma chamada real escapar do teto */
  if (globalThis.__BZ_LOCAL) { globalThis.__BZ_LOCAL.ia = () => ia; console.log('[servidor] ' + ia.descricao); }
  else { delete process.env.ANTHROPIC_API_KEY; console.warn('[servidor] sem o banco local, sem a IA real'); }
}
const HOSTS = new Set(['127.0.0.1:' + PORTA, 'localhost:' + PORTA]);
/* (B5) /api/* passa pela MESMA porta do Worker, cloudflare/rotas.mjs → rotear: nome só da tabela, método da tabela,
   corpo limitado por rota, erro genérico e cabeçalhos da API. O ambiente aqui é o local (BZ_LOCAL=1, sem Cloudflare):
   o IP é o do cabeçalho que o cliente mandar, como antes. O módulo entra por import() DEPOIS de o ambiente local
   acima estar pronto (os handlers leem process.env na hora de atender). */
async function api(req, res) {
  const { rotear } = await import('../cloudflare/rotas.mjs');
  const partes = [];
  for await (const p of req) partes.push(p);
  const corpo = Buffer.concat(partes);
  const cabecas = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')));   /* (HTTP/2: sem os pseudo-cabeçalhos) */
  const pedido = new Request('http://' + hostDe(req) + req.url, { method: req.method, headers: cabecas, body: corpo.length ? corpo : undefined });
  const resposta = await rotear(pedido, process.env);
  res.writeHead(resposta.status, Object.fromEntries(resposta.headers));
  res.end(Buffer.from(await resposta.arrayBuffer()));
}

/* o armazém de mentira do ambiente local (api/_material/armazem-local.mjs): o PUT do navegador no link assinado e a
   leitura do painel. Só existe aqui (docs/ não vai para o deploy). */
async function armazemLocal(req, res) {
  const arm = globalThis.__BZ_LOCAL && globalThis.__BZ_LOCAL.armazem;
  if (!arm) { res.writeHead(404); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const partes = [];
  for await (const p of req) partes.push(p);
  const r = req.method === 'PUT' ? arm.gravarPorUrl(url.pathname + url.search, Buffer.concat(partes), req.headers['content-type'] || '')
    : req.method === 'GET' ? arm.lerPorUrl(url.pathname) : { status: 405 };
  res.writeHead(r.status, { 'content-type': r.tipo || 'application/json', 'cache-control': 'no-store' });
  res.end(r.bytes ? Buffer.from(r.bytes) : JSON.stringify({ status: r.status }));
}

const hostDe = req => req.headers.host || req.headers[':authority'];
async function atender(req, res) {
  try {
    if (!HOSTS.has(hostDe(req))) { res.writeHead(421); return res.end(); }
    if (req.url.startsWith('/_armazem-local/')) return await armazemLocal(req, res);
    if (req.url.startsWith('/api/')) return await api(req, res);
    let caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (caminho.endsWith('/')) caminho += 'index.html';
    const arquivo = resolve(join(RAIZ, caminho));
    const rel = relative(RAIZ, arquivo);
    if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403); return res.end(); }
    let alvo = arquivo;
    try { await stat(alvo); } catch { alvo = arquivo + '.html'; }
    const dados = await readFile(alvo);
    const tipo = TIPOS[extname(alvo)] || 'application/octet-stream';
    const extra = { 'content-type': tipo, 'cache-control': 'no-store' };
    const doHeaders = cabecalhos(caminho);
    if (CACHE) {
      /* sem CACHE_CC/CACHE_HTML_CC vale o Cache-Control do _headers (a Cloudflare o aplica por cima do padrão dela) */
      extra['cache-control'] = (tipo.startsWith('text/html') && process.env.CACHE_HTML_CC) || process.env.CACHE_CC || doHeaders['cache-control'] || 'public, max-age=0, must-revalidate';
      extra.etag = '"' + createHash('sha1').update(dados).digest('hex').slice(0, 16) + '"';
      if (req.headers['if-none-match'] === extra.etag) { res.writeHead(304, { ...doHeaders, ...extra }); return res.end(); }
    }
    /* COMPRIMIR=1: gzip como a Vercel (que serve brotli/gzip). Sem isso, rede lenta simulada pesa os bytes crus
       (o JS comentado ~3x maior) e a medição de carga sai pior que a real (docs/medir-carga.mjs) */
    if (COMPRIMIR && COMPRIMIVEL.test(tipo) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const corpo = gzipSync(dados);
      res.writeHead(200, { ...doHeaders, ...extra, 'content-encoding': 'gzip', 'content-length': corpo.length, vary: 'accept-encoding' });
      return res.end(corpo);
    }
    res.writeHead(200, { ...doHeaders, ...extra });
    res.end(dados);
  } catch (e) {
    res.writeHead(404); res.end('404');
  }
}

/* TLS_CERT + TLS_CHAVE (arquivos PEM): HTTP/2 com TLS, como a Vercel. A prioridade de download (fetchpriority,
   preload) se comporta diferente em HTTP/1.1, com 6 conexões; docs/medir-carga.mjs com H2=1 gera o certificado */
if (!process.env.TLS_CERT !== !process.env.TLS_CHAVE) throw new Error('TLS_CERT e TLS_CHAVE vão juntos (só uma das duas está definida)');
const TLS = process.env.TLS_CERT && process.env.TLS_CHAVE;
const servidor = TLS
  ? http2.createSecureServer({ cert: await readFile(process.env.TLS_CERT), key: await readFile(process.env.TLS_CHAVE), allowHTTP1: true }, atender)
  : http.createServer(atender);
servidor.listen(PORTA, '127.0.0.1', () => console.log('servindo', RAIZ, 'em ' + (TLS ? 'https' : 'http') + '://127.0.0.1:' + PORTA));
