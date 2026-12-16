/* O QUE SOBE COMO ASSET (cloudflare/montar-publico.mjs): lista de permissão, com paridade com o que a Vercel serve hoje.
   npm run testar */
/* a conferência de SEO que entregamos ao cliente, e o nosso site passando nela (docs/entrega/SEO-E-MEDICAO.md) */
import './conferir-seo.test.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { montarPublico, ehPublico } from '../../cloudflare/montar-publico.mjs';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
const versionados = execFileSync('git', ['ls-files', '-z'], { cwd: RAIZ, encoding: 'utf8' }).split('\0').filter(Boolean);
/* o oráculo enquanto a Vercel existir (revisão M2): o que a Vercel serve hoje = versionado − .vercelignore − o que não é página */
const IGNORE = fs.readFileSync(path.join(RAIZ, '.vercelignore'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
/* o que a Vercel esconde por redirect (vercel.json → redirects, ex.: /.gitleaksignore, /.gitignore) também não é página */
const ESCONDIDOS = (JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8')).redirects || []).map(r => {
  const s = r.source.replace(/^\//, '');
  return s.includes(':') ? { prefixo: s.slice(0, s.indexOf(':')) } : { exato: s };   /* "/.github/:caminho*" → prefixo ".github/" */
});
const escondido = a => ESCONDIDOS.some(e => (e.exato !== undefined ? a === e.exato : e.prefixo && a.startsWith(e.prefixo)));
const NAO_PAGINA = [/^api\//, /^cloudflare\//, /^package(-lock)?\.json$/, /^vercel\.json$/, /^wrangler\.jsonc$/, /^\.env\.example$/, { test: escondido }];
const casa = (arq, p) => {
  const base = arq.split('/').pop();
  if (p.endsWith('/')) return arq.startsWith(p) || arq.includes('/' + p);
  if (p.includes('/')) return arq === p;
  if (p.includes('*')) return new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(base);
  return base === p;
};
const esperado = versionados.filter(a => !IGNORE.some(p => casa(a, p)) && !NAO_PAGINA.some(r => r.test(a))).sort();

test('paridade com a Vercel: a saída == o que a Vercel serve hoje, nos dois sentidos', () => {
  const destino = fs.mkdtempSync(path.join(os.tmpdir(), 'publico-'));
  const saida = montarPublico({ raiz: RAIZ, destino, arquivos: versionados }).sort();
  assert.deepEqual(saida.filter(a => a !== '_headers'), esperado.filter(a => a !== '_headers'));
  assert.ok(saida.includes('_headers'), '_headers sobe com os assets');
  for (const a of ['painel.css', 'privacidade.css', 'resumo.css', '404.html', 'favicon.ico']) assert.ok(saida.includes(a), a);
});
test('nunca sobe: código, docs, banco, segredo, configuração', () => {
  for (const a of ['api/vendas.mjs', 'api/_freio.mjs', 'docs/PROCESSO.md', 'supabase/migrations/x.sql', 'scripts/direcoes.mjs', 'cloudflare/rotas.mjs',
    '.github/workflows/ci.yml', '.claude/x', '.superpowers/x', 'CLAUDE.md', 'package.json', 'vercel.json', 'wrangler.jsonc', '.env', '.env.local', '.dev.vars',
    'backup.sql', 'x.dump', 'x.7z', 'js/nucleo/lab.js', 'vendor/three/entrada.js', 'vendor/three/README.md', 'assets/README.txt', 'publico/x.html', 'node_modules/x.js'])
    assert.equal(ehPublico(a), false, a);
});

/* ---- PR C, C1: domínio único. O endereço antigo (Vercel) não pode sobrar em nada que sobe como asset; canonical, og,
   dados estruturados, sitemap e robots usam o DOMINIO de docs/testes/dominio.mjs ---- */
import { DOMINIO, HOST_DO_DOMINIO } from './dominio.mjs';
const PERFIS_OFICIAIS = ['https://www.instagram.com/beyonzero.br/'];
const saidaTexto = () => {
  const destino = fs.mkdtempSync(path.join(os.tmpdir(), 'publico-dom-'));
  const arquivos = montarPublico({ raiz: RAIZ, destino, arquivos: versionados }).filter(a => /\.(html|xml|txt|css|js|mjs|json)$|^_headers$/.test(a));
  const lidos = arquivos.map(a => ({ a, t: fs.readFileSync(path.join(destino, a), 'utf8') }));
  fs.rmSync(destino, { recursive: true, force: true });
  return lidos;
};
const PAGINAS = { 'index.html': '/', 'sites.html': '/sites', 'automacao.html': '/automacao', 'resumo.html': '/resumo', 'orcamento.html': '/orcamento', 'condicoes.html': '/condicoes', 'privacidade.html': '/privacidade' };
const lerRaiz = a => fs.readFileSync(path.join(RAIZ, a), 'utf8');
const urlsDe = t => t.match(/https?:\/\/[^\s"'<>)]+/g) || [];

test('domínio único (C1): nenhum vercel.app em nenhum arquivo que sobe como asset', () => {
  const com = saidaTexto().filter(({ t }) => /vercel\.app|beyon0-site/i.test(t)).map(({ a }) => a);
  assert.deepEqual(com, [], 'ainda com o endereço antigo');
});
test('domínio único (C1): canonical, og:url, og:image e twitter:image de cada página são do DOMINIO e batem com o caminho da página', () => {
  for (const [arq, caminho] of Object.entries(PAGINAS)) {
    const h = lerRaiz(arq);
    assert.ok(h.includes(`<link rel="canonical" href="${DOMINIO}${caminho}" />`), arq + ': canonical');
    const ogUrl = h.match(/property="og:url" content="([^"]+)"/);
    if (ogUrl) assert.equal(ogUrl[1], DOMINIO + caminho, arq + ': og:url');
    for (const m of h.matchAll(/(?:property="og:image"|name="twitter:image") content="([^"]+)"/g)) assert.equal(m[1], DOMINIO + '/assets/og-cover.jpg', arq + ': imagem social');
    for (const u of h.match(/<(?:link rel="canonical"|meta property="og:[a-z:]+"|meta name="twitter:[a-z:]+")[^>]*>/g) || [])
      for (const e of urlsDe(u)) assert.ok(e.startsWith(DOMINIO + '/'), arq + ': ' + e);
  }
});
test('domínio único (C1): os dados estruturados (JSON-LD) só apontam para o DOMINIO', () => {
  let blocos = 0; let total = 0;
  for (const arq of Object.keys(PAGINAS)) {
    for (const m of lerRaiz(arq).matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)) {
      blocos += 1;
      const dados = JSON.parse(m[1]);
      const urls = []; const anda = (v, chave) => { if (chave === '@context') return; if (typeof v === 'string') { if (/^https?:\/\//.test(v)) urls.push(v); } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => anda(x, k)); };
      /* a única exceção: sameAs aponta para os perfis OFICIAIS da marca (lista fechada; SEO, 10/11/2026) */
      for (const perfil of [dados.sameAs ?? []].flat()) assert.ok(PERFIS_OFICIAIS.includes(perfil), arq + ': sameAs fora da lista: ' + perfil);
      anda({ ...dados, sameAs: undefined });
      total += urls.length;
      for (const u of urls) assert.ok(u === DOMINIO + '/' || u.startsWith(DOMINIO + '/'), arq + ': ' + u);
    }
  }
  assert.ok(total >= 12, 'endereços conferidos: ' + total);
  assert.ok(blocos >= 4, 'index (2) e sites (2); o atendente está fora da oferta (dono, 03/12): ' + blocos);
});
test('domínio único (C1): sitemap.xml e robots.txt', () => {
  const locs = [...lerRaiz('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.deepEqual(locs, [DOMINIO + '/', DOMINIO + '/sites', DOMINIO + '/orcamento', DOMINIO + '/privacidade']);
  assert.match(lerRaiz('robots.txt'), new RegExp('^Sitemap: ' + DOMINIO.replace(/[.]/g, '[.]') + '/sitemap[.]xml$', 'm'));
});
/* 24/11: o Search Console recusou o sitemap inteiro ("Erro na análise, linha 2", 0 páginas encontradas desde 21/11): o comentário trazia
   "git log ... -- <pagina>", e "--" dentro de comentário é proibido em XML. O Google não leu nenhuma página pelo sitemap por 3 dias. */
test('sitemap.xml é XML válido: declaração na 1ª linha, comentário sem "--" no meio, urlset fechado', () => {
  const xml = lerRaiz('sitemap.xml');
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\r?\n/, 'a declaração XML abre o arquivo');
  for (const [, corpo] of xml.matchAll(/<!--([\s\S]*?)-->/g)) {
    assert.ok(!corpo.includes('--') && !corpo.endsWith('-'), 'comentário com "--" quebra o XML: ' + corpo.trim().slice(0, 60));
  }
  assert.equal((xml.match(/<!--/g) || []).length, (xml.match(/-->/g) || []).length, 'todo comentário fecha');
  assert.match(xml, /<\/urlset>\s*$/, 'o urlset fecha no fim');
});
/* 21/11: o lastmod de cada página não pode ser anterior ao último commit que mexeu nela (regra do comentário do sitemap.xml); ficou parado em 09-10/11 com
   as páginas mudando. ">=" e não "=" (revisão do PR #218): virada de dia, fuso do committer ou rebase mudam a data do commit sem a página estar velha no
   sitemap. Nem no futuro (+1 dia de folga de fuso). Precisa do histórico inteiro: na CI a suíte faz checkout raso (mudar o workflow pede o sim do dono),
   então lá o teste pula com aviso e confere na máquina local */
const RASO = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: RAIZ, encoding: 'utf8' }).trim() === 'true';
test('sitemap.xml: o lastmod de cada página não é anterior ao último commit dela nem futuro', { skip: RASO ? 'checkout raso: lastmod NÃO conferido' : false }, () => {
  const entradas = [...lerRaiz('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)];
  assert.equal(entradas.length, 4, 'as 4 páginas do sitemap têm lastmod');
  const amanha = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  for (const [, loc, lastmod] of entradas) {
    assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/, loc + ': lastmod em AAAA-MM-DD');
    const caminho = loc.slice(DOMINIO.length).replace(/^\//, '') || 'index';
    const data = execFileSync('git', ['log', '-1', '--format=%cs', '--', caminho + '.html'], { cwd: RAIZ, encoding: 'utf8' }).trim();
    assert.ok(lastmod >= data, loc + ': a página mudou em ' + data + ' e o lastmod diz ' + lastmod + ' (atualize o sitemap.xml)');
    assert.ok(lastmod <= amanha, loc + ': lastmod no futuro (' + lastmod + ')');
  }
});
test('domínio único (C1): o endereço que a página de resumo imprime é o do DOMINIO', () => {
  const impresso = lerRaiz('resumo.html').match(/<p class="r-impresso">([^<]*)<\/p>/);
  assert.ok(impresso && impresso[1].includes(HOST_DO_DOMINIO), 'resumo impresso: ' + (impresso && impresso[1]));
});

/* A ASSINATURA DE E-MAIL (dono, 03/12): dois PNG fixos que o programa de e-mail baixa daqui. 360×68 (aparecem a 180×34), o fundo
   embutido na imagem (onde o programa não troca de modo, a logo nunca some) e a logo sem tocar a borda (sem corte). Só estes dois
   arquivos sobem da pasta assinatura/ */
const ASSINATURA = { 'assinatura/beyon-zero-escura.png': [0, 0, 0], 'assinatura/beyon-zero-clara.png': [255, 255, 255] };
/* PNG RGB de 8 bits sem entrelaçamento: o bastante para estes dois, sem dependência */
function lerPng(buf) {
  assert.equal(buf.toString('latin1', 1, 4), 'PNG');
  const [largura, altura, bits, cor, entrelace] = [buf.readUInt32BE(16), buf.readUInt32BE(20), buf[24], buf[25], buf[28]];
  const blocos = [];
  for (let i = 8; i < buf.length; i += 12 + buf.readUInt32BE(i)) blocos.push([buf.toString('latin1', i + 4, i + 8), buf.subarray(i + 8, i + 8 + buf.readUInt32BE(i))]);
  assert.deepEqual([bits, cor, entrelace], [8, 2, 0], 'RGB de 8 bits, sem canal alfa e sem entrelaçamento');
  assert.ok(!blocos.some(([n]) => n === 'tRNS'), 'sem cor transparente');
  const cru = inflateSync(Buffer.concat(blocos.filter(([n]) => n === 'IDAT').map(([, d]) => d)));
  const passo = largura * 3;
  const px = Buffer.alloc(passo * altura);
  for (let y = 0; y < altura; y += 1) {
    const filtro = cru[y * (passo + 1)];
    for (let x = 0; x < passo; x += 1) {
      const a = x >= 3 ? px[y * passo + x - 3] : 0, b = y ? px[(y - 1) * passo + x] : 0, c = x >= 3 && y ? px[(y - 1) * passo + x - 3] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const soma = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filtro];
      px[y * passo + x] = (cru[y * (passo + 1) + 1 + x] + soma) & 255;
    }
  }
  return { largura, altura, ponto: (x, y) => [...px.subarray(y * passo + x * 3, y * passo + x * 3 + 3)] };
}
test('assinatura de e-mail: os dois PNG sobem, 360×68, opacos, com o fundo embutido, o nome legível e sem corte', () => {
  const destino = fs.mkdtempSync(path.join(os.tmpdir(), 'publico-ass-'));
  const saida = montarPublico({ raiz: RAIZ, destino, arquivos: versionados });
  assert.deepEqual(saida.filter(a => a.startsWith('assinatura/')).sort(), Object.keys(ASSINATURA).sort());
  for (const [arq, fundo] of Object.entries(ASSINATURA)) {
    const { largura, altura, ponto } = lerPng(fs.readFileSync(path.join(destino, arq)));
    assert.deepEqual([largura, altura], [360, 68], arq);
    for (let x = 0; x < largura; x += 1) for (const y of [0, altura - 1]) assert.deepEqual(ponto(x, y), fundo, arq + ': borda ' + x + ',' + y);
    for (let y = 0; y < altura; y += 1) for (const x of [0, largura - 1]) assert.deepEqual(ponto(x, y), fundo, arq + ': borda ' + x + ',' + y);
    /* a palavra "Beyon" contrasta forte com o fundo (a arte trocada, escura no preto ou clara no branco, não passa) */
    let fortes = 0;
    for (let x = 80; x < 230; x += 1) for (let y = 0; y < altura; y += 1) if (Math.abs(ponto(x, y)[0] - fundo[0]) > 200) fortes += 1;
    assert.ok(fortes > 600, arq + ': o nome mal aparece sobre o fundo (' + fortes + ' pontos fortes)');
  }
  fs.rmSync(destino, { recursive: true, force: true });
  for (const a of ['assinatura/outro.png', 'assinatura/x.html', 'assinatura/beyon-zero-escura.png.bak', 'assinatura/a/beyon-zero-clara.png']) assert.equal(ehPublico(a), false, a);
});
