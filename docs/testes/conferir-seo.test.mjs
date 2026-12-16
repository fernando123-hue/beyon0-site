/* A conferência de "SEO básico e medição" do site do cliente (scripts/conferir-seo-lib.mjs; docs/entrega/SEO-E-MEDICAO.md).
   Uma página que cumpre tudo e, a partir dela, um defeito de cada vez: cada regra pega o defeito dela e só ele.
   E o nosso próprio site passa na mesma conferência que entregamos (sem falha).
   node --test docs/testes/conferir-seo.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { conferirPagina, conferirSite, lerRobots, textoVisivel, atributos, enderecosDoSite, conferirPorEndereco, caminho } from '../../scripts/conferir-seo-lib.mjs';

const BASE = 'https://exemplo-cliente.com.br/';
const negocio = { '@context': 'https://schema.org', '@type': 'Dentist', name: 'Clínica Exemplo', url: BASE, telephone: '+55 21 99999-0000' };
const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Atende convênio?', acceptedAnswer: { '@type': 'Answer', text: 'Não, só particular.' } }] };
const pagina = ({ titulo = 'Clínica Exemplo | Dentista em Niterói', desc = 'Implante e lente de contato dental em Niterói, com avaliação marcada pelo WhatsApp.', canon = BASE, ld = [negocio, faq], extra = '', corpo = '' } = {}) => `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${canon}">
<meta property="og:title" content="${titulo}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${BASE}og.jpg">
${ld.map(d => '<script type="application/ld+json">' + (typeof d === 'string' ? d : JSON.stringify(d)) + '</script>').join('\n')}
${extra}
</head><body>
<h1>Implante dental em Niterói</h1>
<img src="/fachada.webp" alt="Fachada da clínica"><img src="/linha.svg" alt="">
<p>Ligue (21) 99999-0000.</p>
<h2>Perguntas</h2><h3>Atende convênio?</h3><p>Não, só particular.</p>
${corpo}
</body></html>`;
const ids = r => r.achados.filter(a => a.nivel === 'falha').map(a => a.id);
const avisos = r => r.achados.filter(a => a.nivel === 'aviso').map(a => a.id);

test('a página que cumpre tudo não tem falha nem aviso', () => {
  const r = conferirPagina({ html: pagina(), url: BASE, inicio: true });
  assert.deepEqual(r.achados, []);
});

test('cada defeito é pego pela regra dele, e só por ela', () => {
  const casos = [
    ['idioma', pagina().replace(' lang="pt-BR"', '')],
    ['viewport', pagina().replace(/<meta name="viewport"[^>]*>/, '')],
    ['titulo', pagina({ titulo: '' })],
    ['descricao', pagina().replace(/<meta name="description"[^>]*>/, '')],
    ['canonical', pagina().replace(/<link rel="canonical"[^>]*>/, '')],
    ['canonical', pagina({ canon: '/servicos' })],
    ['canonical', pagina({ canon: 'https://outro.com.br/' })],
    ['noindex', pagina({ extra: '<meta name="robots" content="noindex, follow">' })],
    ['h1', pagina().replace(/<h1>.*<\/h1>/, '')],
    ['alt', pagina({ corpo: '<img src="/equipe.webp">' })],
    ['consentimento', pagina({ extra: '<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script>' })],
    ['jsonld', pagina({ ld: [negocio, '{ "@type": "FAQPage", }'] })],
    ['nota', pagina({ ld: [{ ...negocio, aggregateRating: { '@type': 'AggregateRating', ratingValue: 5, reviewCount: 120 } }] })],
    ['faq', pagina({ ld: [negocio, { ...faq, mainEntity: [{ '@type': 'Question', name: 'Parcela em 12x?', acceptedAnswer: { '@type': 'Answer', text: 'Sim.' } }] }] })],
    ['negocio', pagina({ ld: [faq] })],
  ];
  for (const [id, html] of casos) assert.deepEqual([...new Set(ids(conferirPagina({ html, url: BASE, inicio: true })))], [id], id);
});

test('o negócio só é exigido na página inicial; o FAQ marcado dentro de @graph também é conferido', () => {
  assert.deepEqual(ids(conferirPagina({ html: pagina({ ld: [] }), url: BASE + 'servicos' })), []);
  const grafo = { '@context': 'https://schema.org', '@graph': [negocio, { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Inventada?' }] }] };
  assert.deepEqual(ids(conferirPagina({ html: pagina({ ld: [grafo] }), url: BASE, inicio: true })), ['faq']);
});

test('avisos: tamanhos, h1 repetido, og faltando, telefone que não está escrito', () => {
  assert.deepEqual(avisos(conferirPagina({ html: pagina({ titulo: 'Oi' }), url: BASE, inicio: true })), ['titulo-tamanho']);
  assert.deepEqual(avisos(conferirPagina({ html: pagina({ desc: 'Curta.' }), url: BASE, inicio: true })), ['descricao-tamanho']);
  assert.deepEqual(avisos(conferirPagina({ html: pagina({ corpo: '<h1>Outro</h1>' }), url: BASE, inicio: true })), ['h1']);
  assert.deepEqual(avisos(conferirPagina({ html: pagina().replace(/<meta property="og:image"[^>]*>/, ''), url: BASE, inicio: true })), ['og']);
  assert.deepEqual(avisos(conferirPagina({ html: pagina().replace('(21) 99999-0000', '(21) 98888-0000'), url: BASE, inicio: true })), ['telefone']);
});

test('comentário e script não contam como texto visível; atributo com entidade e aspas simples', () => {
  assert.equal(textoVisivel('<p>a</p><!-- <h1>x</h1> --><script>var b</script><style>.c{}</style><p>d &amp; e</p>'), 'a d & e');
  assert.deepEqual(atributos(`<img src='/a.webp' alt="Caf&eacute; &amp; p&atilde;o &#x2014; &Ccedil;" loading=lazy hidden>`), { src: '/a.webp', alt: 'Café & pão — Ç', loading: 'lazy', hidden: '' });
  assert.equal(textoVisivel('<h3>Quanto <em>custa</em>?</h3><p>Atende <a href="/x">conv&ecirc;nio</a> &amp; <strong>plano</strong>?</p>'), 'Quanto custa? Atende convênio & plano?');
  /* h1 dentro de comentário não conta */
  assert.deepEqual(ids(conferirPagina({ html: pagina().replace(/<h1>.*<\/h1>/, '<!-- <h1>velho</h1> -->'), url: BASE, inicio: true })), ['h1']);
});

test('robots.txt: grupo do robô, grupo "*", Allow que reabre, sitemap', () => {
  const r = lerRobots('User-agent: *\nDisallow: /api/\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\nSitemap: https://x.com.br/sitemap.xml');
  assert.equal(r.bloqueadoNaRaiz('Googlebot'), false);
  assert.equal(r.bloqueadoNaRaiz('GPTBot'), true);
  assert.equal(r.bloqueadoNaRaiz('claudebot'), true);
  assert.deepEqual(r.sitemaps, ['https://x.com.br/sitemap.xml']);
  assert.equal(lerRobots('User-agent: *\nDisallow: /').bloqueadoNaRaiz('Googlebot'), true);
  assert.equal(lerRobots('User-agent: *\nDisallow: /\nAllow: /').bloqueadoNaRaiz('Googlebot'), false);
  assert.equal(lerRobots('User-agent: Googlebot\nDisallow:\nUser-agent: *\nDisallow: /').bloqueadoNaRaiz('Googlebot'), false, 'o grupo que nomeia o robô vence o "*"');
  assert.equal(lerRobots('').bloqueadoNaRaiz('Googlebot'), false);
});

test('o site: robots, sitemap, página inicial, títulos repetidos, robôs de IA', () => {
  const ok = { base: BASE, robots: 'User-agent: *\nAllow: /\nSitemap: ' + BASE + 'sitemap.xml', sitemap: '<urlset><url><loc>' + BASE + '</loc></url><url><loc>' + BASE + 'servicos</loc></url></urlset>' };
  const paginas = [{ url: BASE, html: pagina() }, { url: BASE + 'servicos', html: pagina({ titulo: 'Serviços | Clínica Exemplo', canon: BASE + 'servicos', desc: 'Implante, lente de contato e clareamento dental em Niterói, com preço na avaliação.', ld: [] }) }];
  assert.deepEqual(conferirSite({ ...ok, paginas }), []);
  const f = c => [...new Set(conferirSite({ ...ok, paginas, ...c }).filter(a => a.nivel === 'falha').map(a => a.id))];
  assert.deepEqual(f({ robots: null }), ['robots']);
  assert.deepEqual(f({ robots: 'User-agent: *\nDisallow: /' }), ['robots']);
  assert.deepEqual(f({ sitemap: null }), ['sitemap']);
  assert.deepEqual(f({ sitemap: '<urlset><url><loc>' + BASE + 'servicos</loc></url></urlset>' }), ['sitemap'], 'sem a página inicial');
  assert.deepEqual(f({ sitemap: '<urlset><url><loc>' + BASE + '</loc></url><url><loc>https://outro.com/</loc></url></urlset>' }), ['sitemap']);
  assert.deepEqual(f({ paginas: [paginas[0], { ...paginas[1], html: pagina({ canon: BASE + 'servicos', ld: [] }) }] }), ['titulo-repetido']);
  const ia = conferirSite({ ...ok, paginas, robots: ok.robots + '\nUser-agent: GPTBot\nDisallow: /' });
  assert.deepEqual(ia.map(a => [a.nivel, a.id]), [['aviso', 'robos-ia']]);
  const semFaq = conferirSite({ ...ok, paginas: paginas.map(p => ({ ...p, html: p.html.replace(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"FAQPage"[\s\S]*?<\/script>/, '') })) });
  assert.deepEqual(semFaq.map(a => [a.nivel, a.id]), [['aviso', 'faq-ausente']], 'site sem FAQ marcado: aviso de AEO');
});

test('o nosso site passa na mesma conferência que entregamos (sem falha)', () => {
  const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const base = 'https://beyonzero.com.br/';
  const sitemap = ler('sitemap.xml');
  const arquivo = { '/': 'index.html' };
  const paginas = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => {
    const p = new URL(m[1]).pathname;
    return { url: m[1], html: ler(arquivo[p] || p.slice(1) + '.html') };
  });
  assert.ok(paginas.length >= 3);
  assert.deepEqual(conferirSite({ base, robots: ler('robots.txt'), sitemap, paginas }).filter(a => a.nivel === 'falha'), []);
});

/* ---------- os achados da revisão de código (2026-12-16) ---------- */
test('FAQ com tag de texto ou entidade na página casa com o JSON-LD (não barra o no-ar por engano)', () => {
  const q = { ...faq, mainEntity: [{ '@type': 'Question', name: 'Quanto custa a avaliação?' }, { '@type': 'Question', name: 'Atende convênio?' }] };
  const html = pagina({ ld: [negocio, q], corpo: '<h3>Quanto <em>custa</em> a avalia&ccedil;&atilde;o ?</h3>' }).replace('<h3>Atende convênio?</h3>', '<h3>Atende conv&ecirc;nio?</h3>');
  assert.deepEqual(ids(conferirPagina({ html, url: BASE, inicio: true })), []);
});

test('"[…]" (dado que o cliente ainda vai mandar) no texto ou no JSON-LD é falha', () => {
  assert.deepEqual(ids(conferirPagina({ html: pagina({ corpo: '<p>Horário: […]</p>' }), url: BASE, inicio: true })), ['pendente']);
  assert.deepEqual(ids(conferirPagina({ html: pagina({ ld: [{ ...negocio, openingHours: '[...]' }, faq] }), url: BASE, inicio: true })), ['pendente']);
});

test('as páginas a buscar: www ou não é o mesmo domínio; "/", "" e "/index.html" são a mesma página; buscadas no endereço conferido', () => {
  const sm = '<urlset><url><loc>https://exemplo-cliente.com.br</loc></url><url><loc>https://www.exemplo-cliente.com.br/servicos/</loc></url>'
    + '<url><loc>https://exemplo-cliente.com.br/index.html</loc></url><url><loc>https://outro.com.br/x</loc></url></urlset>';
  assert.deepEqual(enderecosDoSite(BASE, sm), [BASE, BASE + 'servicos']);
  assert.deepEqual(enderecosDoSite('https://v1.bz-c-k7m3qa.pages.dev/', sm, 'exemplo-cliente.com.br'), ['https://v1.bz-c-k7m3qa.pages.dev/', 'https://v1.bz-c-k7m3qa.pages.dev/servicos']);
  assert.equal(caminho('https://x.com.br/a/index.html'), '/a');
  assert.deepEqual(enderecosDoSite(BASE, '<urlset><url><loc>https://exemplo-cliente.com.br//evil.example/x</loc></url></urlset>'), [BASE], 'caminho "//host" não vira outro host');
  const so = conferirSite({ base: BASE, robots: 'User-agent: *\nAllow: /\nSitemap: ' + BASE + 'sitemap.xml', sitemap: '<urlset><url><loc>https://www.exemplo-cliente.com.br</loc></url></urlset>', paginas: [{ url: BASE, html: pagina() }] });
  assert.deepEqual(so, [], 'o sitemap com www e sem barra tem a página inicial');
});

/* um site falso na memória: { caminho: texto | Error | { status } } */
function site(paginas) {
  const pedidos = [];
  const buscar = async u => {
    pedidos.push(u);
    const v = paginas[u];
    if (v instanceof Error) throw v;
    if (v === undefined || typeof v === 'object') return { ok: false, status: v ? v.status : 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => v };
  };
  return { buscar, pedidos };
}

test('prévia: canonical e sitemap no domínio do cliente não são falha; as subpáginas são buscadas na prévia', async () => {
  const P = 'https://v1.bz-c-k7m3qa.pages.dev/';
  const sub = pagina({ titulo: 'Serviços | Clínica Exemplo', canon: BASE + 'servicos', desc: 'Implante, lente de contato e clareamento dental em Niterói, com preço na avaliação.', ld: [] });
  const s = site({ [P + 'robots.txt']: 'User-agent: *\nDisallow: /', [P + 'sitemap.xml']: '<urlset><url><loc>' + BASE + '</loc></url><url><loc>' + BASE + 'servicos</loc></url></urlset>',
    [P]: pagina({ extra: '<meta name="robots" content="noindex">' }), [P + 'servicos']: sub.replace('<head>', '<head><meta name="robots" content="noindex">') });
  const r = await conferirPorEndereco({ url: P, buscar: s.buscar, previa: true });
  assert.equal(r.dominio, 'exemplo-cliente.com.br');
  assert.deepEqual(r.achados, []);
  assert.ok(s.pedidos.includes(P + 'servicos'), 'a subpágina é conferida na prévia');
  assert.ok(s.pedidos.every(u => u.startsWith(P)), 'nada é buscado no domínio do cliente');
});

test('no ar: uma página que não responde vira "não abriu" e o resto é conferido; robots.txt que volta como HTML conta como ausente', async () => {
  const sub = pagina({ titulo: 'Serviços | Clínica Exemplo', canon: BASE + 'servicos', desc: 'Implante, lente de contato e clareamento dental em Niterói, com preço na avaliação.', ld: [] });
  const s = site({ [BASE + 'robots.txt']: '<!doctype html><html><body>início</body></html>',
    [BASE + 'sitemap.xml']: '<urlset><url><loc>' + BASE + '</loc></url><url><loc>' + BASE + 'servicos</loc></url><url><loc>' + BASE + 'contato</loc></url></urlset>',
    [BASE]: pagina({ titulo: 'x' }), [BASE + 'servicos']: sub, [BASE + 'contato']: new Error('The operation was aborted due to timeout') });
  const r = await conferirPorEndereco({ url: BASE, buscar: s.buscar });
  const f = r.achados.filter(a => a.nivel === 'falha').map(a => [a.id, a.pagina]);
  assert.deepEqual(f, [['robots', BASE], ['pagina', BASE + 'contato']]);
  assert.ok(r.achados.some(a => a.id === 'titulo-tamanho' && a.pagina === BASE), 'a página inicial foi conferida mesmo com outra caindo');
});
