/* ==========================================================================
   A CONFERÊNCIA DE "SEO BÁSICO E MEDIÇÃO" do site do cliente (2026-12-16; docs/entrega/SEO-E-MEDICAO.md).
   O item está em todo formato da tabela e o Zero fala dele; até aqui nada dizia o que ele é nem conferia que foi
   feito. Estas funções olham o HTML, o robots.txt e o sitemap.xml JÁ MONTADOS (sem navegador, sem rede: quem
   busca é o comando scripts/conferir-seo.mjs) e devolvem achados:
     { nivel: 'falha' | 'aviso', id, pagina, msg }
   'falha' bloqueia a ida ao ar (o que a promessa cobre); 'aviso' é para olhar e decidir.
   Sem parser de HTML de propósito (sem dependência nova): o HTML que conferimos é o nosso, gerado e previsível.
   ========================================================================== */

/* robôs das respostas com IA; bloquear qualquer um deles tira o site dessas respostas (AEO/GEO) */
export const ROBOS_IA = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended'];

/* tipos do schema.org que descrevem o NEGÓCIO (a entidade que o Google e as IAs precisam reconhecer) */
const TIPOS_NEGOCIO = /^(Organization|LocalBusiness|ProfessionalService|Store|Restaurant|FoodEstablishment|MedicalBusiness|MedicalClinic|Dentist|Physician|LegalService|Attorney|HealthAndBeautyBusiness|BeautySalon|HairSalon|DaySpa|NailSalon|SportsActivityLocation|ExerciseGym|AutomotiveBusiness|AutoRepair|HomeAndConstructionBusiness|Electrician|Plumber|EducationalOrganization|School|FinancialService|AccountingService|RealEstateAgent|LodgingBusiness|TravelAgency|AnimalShelter|ChildCare|EntertainmentBusiness|GovernmentOrganization|NGO|Corporation)$/;

/* entidades: as do HTML básico, as letras acentuadas do português (minúscula e maiúscula) e a pontuação comum; o resto numérico (decimal e hexa) */
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª', deg: '°', middot: '·', copy: '©', reg: '®', ccedil: 'ç', Ccedil: 'Ç' };
for (const [l, marcas] of Object.entries({ a: 'acute grave circ tilde uml', e: 'acute grave circ uml', i: 'acute grave circ uml', o: 'acute grave circ tilde uml', u: 'acute grave circ uml' }))
  for (const m of marcas.split(' ')) { const c = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308' }[m]; ENTIDADES[l + m] = (l + c).normalize('NFC'); ENTIDADES[l.toUpperCase() + m] = (l.toUpperCase() + c).normalize('NFC'); }
const decodificar = s => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&([a-z]+);/gi, (m, n) => (Object.hasOwn(ENTIDADES, n) ? ENTIDADES[n] : m));
/* espaços juntos e nenhum espaço antes da pontuação: "Quanto <em>custa</em>?" e "Quanto custa?" comparam iguais */
const semEspacos = s => decodificar(s).replace(/\s+/g, ' ').replace(/ ([?!.,;:])/g, '$1').trim();
const semComentarios = h => String(h).replace(/<!--[\s\S]*?-->/g, '');

/* atributos de UMA tag de abertura: { nome: valor } (nome em minúsculas; atributo sem valor vira '') */
export function atributos(tag) {
  const a = {};
  const corpo = String(tag).replace(/^<\s*[\w:-]+/, '').replace(/\/?>$/, '');
  for (const m of corpo.matchAll(/([\w:-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) a[m[1].toLowerCase()] = m[2] === undefined ? '' : decodificar(m[2].replace(/^["']|["']$/g, ''));
  return a;
}
const canonicalDe = html => tags(semComentarios(html), 'link').find(a => (a.rel || '').toLowerCase().split(/\s+/).includes('canonical'));
const tags = (html, nome) => [...html.matchAll(new RegExp('<' + nome + '\\b[^>]*>', 'gi'))].map(m => atributos(m[0]));
const meta = (html, chave, valor) => tags(html, 'meta').find(a => (a[chave] || '').toLowerCase() === valor);

/* o texto que a pessoa lê: sem script, style, noscript nem tags. Tag de texto (em, strong, a, span…) some sem deixar espaço; as outras viram espaço */
const EM_LINHA = /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|dfn|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var)\b[^>]*>/gi;
export function textoVisivel(html) {
  return semEspacos(semComentarios(html).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(EM_LINHA, '').replace(/<[^>]+>/g, ' '));
}
/* o marcador de dado que o cliente ainda vai mandar (SEO-E-MEDICAO.md §3): não pode ir ao ar */
const PENDENTE = /\[(?:…|\.\.\.|__+|___)\]/;

/* os blocos JSON-LD: { dados } ou { erro } (bloco que não é JSON é falha: o Google ignora o bloco inteiro) */
export function blocosJsonLd(html) {
  return [...semComentarios(html).matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map(m => {
    try { return { dados: JSON.parse(m[1]) }; } catch (e) { return { erro: e.message }; }
  });
}
/* todos os nós com @type, inclusive dentro de @graph e aninhados */
export function nos(dados) {
  const saida = [];
  const anda = v => {
    if (Array.isArray(v)) return v.forEach(anda);
    if (!v || typeof v !== 'object') return;
    if (v['@type']) saida.push(v);
    Object.entries(v).forEach(([k, x]) => { if (k !== '@context') anda(x); });
  };
  anda(dados);
  return saida;
}
const tipos = n => [].concat(n['@type']).map(String);
const absoluta = u => /^https:\/\/[^/\s]+/i.test(u || '');
const hostDe = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
const digitos = s => String(s || '').replace(/\D/g, '');

/* --------------------------------------------------------------------------
   UMA PÁGINA. { html, url } → achados. `inicio` liga o que só a página inicial precisa ter (a entidade do negócio).
   -------------------------------------------------------------------------- */
export function conferirPagina({ html, url, inicio = false, dominio = hostDe(url) }) {
  const achados = [];
  const ach = (nivel, id, msg) => achados.push({ nivel, id, pagina: url, msg });
  const h = semComentarios(html);

  const htmlTag = tags(h, 'html')[0] || {};
  if (!htmlTag.lang) ach('falha', 'idioma', '<html> sem lang (use lang="pt-BR")');

  if (!meta(h, 'name', 'viewport')) ach('falha', 'viewport', 'sem <meta name="viewport">: o Google mede o site pelo celular');

  const titulo = (h.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const t = titulo === undefined ? '' : semEspacos(titulo);
  if (!t) ach('falha', 'titulo', 'sem <title>');
  else if (t.length < 10 || t.length > 65) ach('aviso', 'titulo-tamanho', '<title> com ' + t.length + ' caracteres (bom: de 10 a 65, o resto o Google corta)');

  const desc = semEspacos((meta(h, 'name', 'description') || {}).content || '');
  if (!desc) ach('falha', 'descricao', 'sem <meta name="description">');
  else if (desc.length < 50 || desc.length > 165) ach('aviso', 'descricao-tamanho', 'descrição com ' + desc.length + ' caracteres (bom: de 50 a 165)');

  const canon = canonicalDe(h);
  if (!canon || !canon.href) ach('falha', 'canonical', 'sem <link rel="canonical">');
  else if (!absoluta(canon.href)) ach('falha', 'canonical', 'canonical precisa ser endereço completo com https: ' + canon.href);
  else if (dominio && hostDe(canon.href) !== dominio) ach('falha', 'canonical', 'canonical aponta para outro domínio: ' + canon.href);

  const robots = ((meta(h, 'name', 'robots') || {}).content || '') + ',' + ((meta(h, 'name', 'googlebot') || {}).content || '');
  if (/noindex/i.test(robots)) ach('falha', 'noindex', 'a página pede para NÃO aparecer no Google (noindex). Só a prévia pode ter isso');

  const h1 = (h.match(/<h1\b/gi) || []).length;
  if (h1 === 0) ach('falha', 'h1', 'sem <h1>: o título da página precisa dizer o que o negócio faz');
  else if (h1 > 1) ach('aviso', 'h1', h1 + ' <h1> na página (o normal é um)');

  for (const p of ['og:title', 'og:description', 'og:image']) {
    const v = (meta(h, 'property', p) || {}).content;
    if (!v) ach('aviso', 'og', 'sem ' + p + ' (a prévia do link no WhatsApp e nas redes fica pobre)');
    else if (p === 'og:image' && !absoluta(v)) ach('aviso', 'og', 'og:image precisa ser endereço completo com https: ' + v);
  }

  const semAlt = tags(h, 'img').filter(a => !('alt' in a));
  if (semAlt.length) ach('falha', 'alt', semAlt.length + ' imagem(ns) sem alt (decorativa leva alt=""): ' + semAlt.slice(0, 3).map(a => a.src || '?').join(', '));

  /* rastreio do Google direto no HTML = carrega antes do "sim" da pessoa (LGPD; docs/padrao-site-premium.md §3) */
  const direto = tags(h, 'script').filter(a => /googletagmanager\.com|google-analytics\.com|googleadservices\.com|connect\.facebook\.net/i.test(a.src || ''));
  if (direto.length) ach('falha', 'consentimento', 'script de rastreio carregado direto no HTML (' + direto[0].src + '): ele só pode entrar depois do "sim" (modelo: js/medicao.js)');

  const visivel = textoVisivel(h);
  const blocos = blocosJsonLd(h);
  if (PENDENTE.test(visivel) || blocos.some(b => b.dados && PENDENTE.test(JSON.stringify(b.dados)))) ach('falha', 'pendente', 'há um "[…]" (dado que o cliente ainda vai mandar) no texto ou nos dados estruturados');
  blocos.filter(b => b.erro).forEach(b => ach('falha', 'jsonld', 'bloco JSON-LD que não é JSON (o Google ignora o bloco inteiro): ' + b.erro));
  const todos = blocos.filter(b => b.dados).flatMap(b => nos(b.dados));

  /* zero invenção: nota e avaliação marcadas pelo próprio site são spam para o Google e, sem fonte, dado inventado */
  const comNota = todos.filter(n => n.aggregateRating || n.review || tipos(n).some(x => /^(AggregateRating|Review)$/.test(x)));
  if (comNota.length) ach('falha', 'nota', 'dados estruturados com nota ou avaliação (aggregateRating/review): tire. Avaliação mora no perfil do Google, não no código do site');

  /* FAQ marcada precisa estar escrita na página, palavra por palavra (regra do Google; e é o que as IAs leem) */
  for (const q of todos.filter(n => tipos(n).includes('Question'))) {
    const nome = semEspacos(q.name || '');
    if (nome && !visivel.includes(nome)) ach('falha', 'faq', 'pergunta marcada no JSON-LD que não está escrita na página: "' + nome.slice(0, 80) + '"');
  }

  const negocio = todos.filter(n => tipos(n).some(x => TIPOS_NEGOCIO.test(x)) && n.name);
  if (inicio) {
    if (!negocio.length) ach('falha', 'negocio', 'a página inicial não descreve o negócio em dados estruturados (LocalBusiness ou o tipo mais próximo, com name e url)');
    for (const n of negocio) {
      if (!n.url) ach('aviso', 'negocio', '"' + n.name + '": sem url nos dados estruturados');
      /* o mesmo telefone em todo lugar (site, perfil, redes): é por ele que o Google e as IAs juntam as fontes */
      const tel = digitos(n.telephone).replace(/^55(?=\d{10,11}$)/, '');
      if (tel && !digitos(visivel).includes(tel)) ach('aviso', 'telefone', 'o telefone dos dados estruturados (' + n.telephone + ') não aparece escrito na página');
    }
  }

  return { achados, titulo: t, descricao: desc, perguntas: todos.filter(n => tipos(n).includes('Question')).length };
}

/* --------------------------------------------------------------------------
   ROBOTS.TXT: grupos por user-agent; responde se um robô está bloqueado na raiz
   -------------------------------------------------------------------------- */
export function lerRobots(texto) {
  const grupos = []; let atual = null; let ultimoFoiAgente = false;
  const sitemaps = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const l = linha.replace(/#.*/, '').trim();
    const m = l.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const campo = m[1].toLowerCase(); const valor = m[2].trim();
    if (campo === 'sitemap') { sitemaps.push(valor); continue; }
    if (campo === 'user-agent') {
      if (!ultimoFoiAgente) { atual = { agentes: [], regras: [] }; grupos.push(atual); }
      atual.agentes.push(valor.toLowerCase()); ultimoFoiAgente = true; continue;
    }
    ultimoFoiAgente = false;
    if (atual && (campo === 'disallow' || campo === 'allow')) atual.regras.push({ campo, valor });
  }
  /* o grupo do robô: o que o nomeia; senão o "*" */
  const grupo = robo => grupos.find(g => g.agentes.includes(robo.toLowerCase())) || grupos.find(g => g.agentes.includes('*'));
  const bloqueadoNaRaiz = robo => {
    const g = grupo(robo); if (!g) return false;
    const fecha = g.regras.some(r => r.campo === 'disallow' && (r.valor === '/' || r.valor === '/*'));
    const abre = g.regras.some(r => r.campo === 'allow' && (r.valor === '/' || r.valor === '/*' || r.valor === '/$'));
    return fecha && !abre;
  };
  return { grupos, sitemaps, bloqueadoNaRaiz };
}

export const locsDoSitemap = xml => [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => decodificar(m[1]));

/* --------------------------------------------------------------------------
   O SITE. { base, robots (texto ou null), sitemap (texto ou null), paginas: [{ url, html }] } → achados
   -------------------------------------------------------------------------- */
/* o caminho de um endereço, para comparar e não repetir página: "/index.html" e "" são "/", sem barra no fim */
export function caminho(u) {
  const p = new URL(u).pathname.replace(/\/index\.html$/i, '/').replace(/\/+$/, '');
  return p || '/';
}

/* dominio: o domínio do cliente, que o canonical e o sitemap têm de usar (no site no ar, o do próprio endereço;
   na prévia, que mora em outro endereço, o do canonical da página inicial) */
export function conferirSite({ base, dominio = hostDe(base), robots, sitemap, paginas }) {
  const achados = [];
  const ach = (nivel, id, msg, pagina = base) => achados.push({ nivel, id, pagina, msg });

  if (robots == null) ach('falha', 'robots', 'sem /robots.txt');
  else {
    const r = lerRobots(robots);
    if (r.bloqueadoNaRaiz('Googlebot')) ach('falha', 'robots', 'o robots.txt bloqueia o Google no site inteiro (Disallow: /)');
    if (!r.sitemaps.length) ach('aviso', 'robots', 'o robots.txt não aponta o sitemap (Sitemap: https://…/sitemap.xml)');
    const ias = ROBOS_IA.filter(b => r.bloqueadoNaRaiz(b));
    if (ias.length) ach('aviso', 'robos-ia', 'o robots.txt bloqueia robôs de respostas com IA (' + ias.join(', ') + '): o site some dessas respostas. Só se o cliente pediu');
  }

  const locs = locsDoSitemap(sitemap);
  if (sitemap == null) ach('falha', 'sitemap', 'sem /sitemap.xml');
  else if (!/<urlset\b/i.test(sitemap) || !locs.length) ach('falha', 'sitemap', 'o sitemap.xml não tem <urlset> com endereços');
  else {
    const fora = locs.filter(l => hostDe(l) !== dominio || !absoluta(l));
    if (fora.length) ach('falha', 'sitemap', 'endereço do sitemap fora do domínio ' + dominio + ' ou sem https: ' + fora.slice(0, 3).join(', '));
    if (!locs.some(l => hostDe(l) === dominio && caminho(l) === '/')) ach('falha', 'sitemap', 'o sitemap não tem a página inicial (https://' + dominio + '/)');
  }

  const vistos = { titulo: new Map(), descricao: new Map() };
  let perguntas = 0;
  for (const p of paginas) {
    const r = conferirPagina({ html: p.html, url: p.url, inicio: caminho(p.url) === '/', dominio });
    achados.push(...r.achados);
    perguntas += r.perguntas;
    for (const k of ['titulo', 'descricao']) if (r[k]) vistos[k].set(r[k], [...(vistos[k].get(r[k]) || []), p.url]);
  }
  for (const [t, urls] of vistos.titulo) if (urls.length > 1) ach('falha', 'titulo-repetido', 'o mesmo <title> em ' + urls.length + ' páginas ("' + t + '"): cada página diz o que ela tem');
  for (const [, urls] of vistos.descricao) if (urls.length > 1) ach('aviso', 'descricao-repetida', 'a mesma descrição em ' + urls.length + ' páginas: ' + urls.join(', '));
  /* AEO/GEO (docs/entrega/SEO-E-MEDICAO.md §3): as perguntas frequentes escritas e marcadas são a parte que as respostas com IA citam */
  if (paginas.length && !perguntas) ach('aviso', 'faq-ausente', 'nenhuma pergunta frequente marcada (FAQPage) no site: escreva de 3 a 6 perguntas reais dos clientes, com a resposta na 1ª frase');
  return achados;
}

/* --------------------------------------------------------------------------
   PELA REDE (o comando scripts/conferir-seo.mjs e o no-ar/previa de scripts/entregas.mjs). `buscar` é injetável.
   As páginas: a inicial e as do sitemap no domínio do cliente (www ou não), cada caminho uma vez, buscadas no
   endereço conferido (na prévia, o da prévia), até LIMITE_PAGINAS.
   previa: a prévia PODE (e deve) ter noindex e robots fechado (o robots.txt dela não é conferido), e o "[…]" ainda vira aviso; o resto vale igual.
   -------------------------------------------------------------------------- */
export const LIMITE_PAGINAS = 40;
const TEMPO_MS = 20000;

export function enderecosDoSite(base, sitemap, dominio = hostDe(base)) {
  const caminhos = locsDoSitemap(sitemap).filter(l => hostDe(l) === dominio).map(l => { try { return caminho(l); } catch { return null; } }).filter(Boolean);
  /* "//outro.host/x" seria lido como endereço de outro host: só caminho de verdade, sempre sobre a origem conferida */
  const origem = new URL(base).origin;
  return [...new Set(['/', ...caminhos.filter(c => !c.startsWith('//'))])].slice(0, LIMITE_PAGINAS).map(c => origem + c);
}

export function finalizar({ base, dominio, robots, sitemap, paginas, previa = false }) {
  let achados = conferirSite({ base, dominio, robots, sitemap, paginas: paginas.filter(p => !p.faltou) });
  achados.push(...paginas.filter(p => p.faltou).map(p => ({ nivel: 'falha', id: 'pagina', pagina: p.url, msg: 'a página não abriu' })));
  /* o robots.txt e o noindex da prévia são os DELA (fechados, de propósito): o do site no ar é conferido no no-ar */
  if (previa) achados = achados.filter(x => !['noindex', 'robots', 'robos-ia'].includes(x.id))
    .map(x => (x.id === 'pendente' ? { ...x, nivel: 'aviso' } : x));
  return achados;
}

/* robots.txt e sitemap.xml que voltam como HTML são o "não encontrado" de hospedagem que devolve a página inicial com 200: valem como ausentes */
const ehHtml = t => /^\s*(?:<!doctype html|<html\b)/i.test(t || '');

export async function conferirPorEndereco({ url, buscar = fetch, previa = false }) {
  const base = new URL('/', url).href;
  /* uma página que não responde (tempo esgotado, conexão caída) vira "não abriu", sem derrubar a conferência do resto */
  const texto = async u => {
    try {
      const r = await buscar(u, { redirect: 'follow', signal: AbortSignal.timeout(TEMPO_MS), headers: { 'user-agent': 'conferir-seo' } });
      return r.ok ? await r.text() : null;
    } catch { return null; }
  };
  const [robotsBruto, sitemapBruto, inicial] = await Promise.all([texto(new URL('/robots.txt', base).href), texto(new URL('/sitemap.xml', base).href), texto(base)]);
  const robots = ehHtml(robotsBruto) ? null : robotsBruto, sitemap = ehHtml(sitemapBruto) ? null : sitemapBruto;
  const canon = inicial && canonicalDe(inicial);
  const dominio = previa ? (hostDe(canon && canon.href) || hostDe(locsDoSitemap(sitemap)[0]) || hostDe(base)) : hostDe(base);
  const paginas = [];
  for (const u of enderecosDoSite(base, sitemap, dominio)) {
    const html = u === base ? inicial : await texto(u);
    paginas.push(html == null ? { url: u, faltou: true } : { url: u, html });
  }
  return { base, dominio, paginas: paginas.length, achados: finalizar({ base, dominio, robots, sitemap, paginas, previa }) };
}

/* as linhas para o terminal: falhas primeiro */
export function relatorio(achados) {
  const falhas = achados.filter(x => x.nivel === 'falha'), avisos = achados.filter(x => x.nivel === 'aviso');
  return { falhas, avisos, linhas: [...falhas, ...avisos].map(x => (x.nivel === 'falha' ? '  FALHA ' : '  aviso ') + x.pagina + '  ' + x.msg) };
}
