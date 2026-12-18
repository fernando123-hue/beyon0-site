/* ==========================================================================
   O SITE ATUAL DO CLIENTE, parte 3: O EXTRATOR (P2 da identidade; dono, 18/12/2026).
   A página que veio da internet é DADO HOSTIL. Daqui só saem CORES em #rrggbb (e os endereços dos arquivos de estilo do MESMO site, que o
   chamador busca pelo mesmo guarda). Título, texto, atributos e comentários da página nunca saem: não há por onde uma instrução embutida
   ("ignore as instruções…") chegar ao modelo. Nada é executado nem aberto: só varredura de texto.
   • Sem DOM e sem regex que dê backtracking: blocos e comentários são cortados com indexOf (linear), as cores por regex de classe simples.
     Entrada limitada a 500 mil caracteres; script, noscript, textarea, template, svg e comentário saem ANTES de qualquer leitura.
   • url(...), @import e comentários de CSS não contam (e nada neles é seguido).
   • Peso: theme-color > variável de marca (--primary, --brand, --accent…) > contagem. Cinza, branco e preto ficam de fora (sem identidade).
   • O padrão das plataformas não é cor do site: variáveis --wp--, --bs-, --tw-, --swiper- e --fa- não contam, e a paleta de fábrica do WordPress só vale se
     o site a declarar como marca. Lacunas conhecidas (ficam para depois): nomes de cor (red), oklch() e hsl sem a palavra hsl (padrão shadcn) não são lidos.
   ========================================================================== */
import { nomeDeSiteValido, mesmoSite } from './site-atual.mjs';

const MAX_ENTRADA = 500000, MAX_CSS = 400000, MAX_CORES = 6, MAX_FOLHAS = 2, MAX_MARCA = 600;
const PERTO = 28;   /* distância RGB abaixo da qual duas cores são "a mesma" */
const PESO_TEMA = 1000, PESO_VAR = 500, PESO_ICONE = 300;
const NOME_DE_MARCA = /(primary|brand|accent|main|theme|marca|principal|destaque|highlight|cta|color-?1\b|cor-?1\b)/i;

const texto = v => (typeof v === 'string' ? v.slice(0, MAX_ENTRADA) : '');
const minusculas = s => s.replace(/[A-Z]+/g, m => m.toLowerCase());   /* (só ASCII: o tamanho não muda, os índices valem nas duas cópias) */

/* corta de `abre` até `fecha` (os dois fora), em passada única; sem fechamento, descarta o resto */
function cortar(s, abre, fecha, aposFecha) {
  let saida = '', i = 0;
  for (;;) {
    const a = s.indexOf(abre, i);
    if (a < 0) return saida + s.slice(i);
    saida += s.slice(i, a);
    const f = s.indexOf(fecha, a + abre.length);
    if (f < 0) return saida;
    const fim = aposFecha ? s.indexOf('>', f + fecha.length) : -1;
    if (aposFecha && fim < 0) return saida;
    i = (aposFecha ? fim : f) + (aposFecha ? 1 : fecha.length);
  }
}
/* tira os blocos <tag ...> ... </tag> (a abertura só vale se a tag termina ali: "<scripty" não é "<script") */
function tirarBloco(s, tag) {
  let saida = '', i = 0;
  const baixa = minusculas(s);
  for (;;) {
    let a = baixa.indexOf('<' + tag, i);
    while (a >= 0 && !' \t\n\r/>'.includes(baixa[a + tag.length + 1] || '>')) a = baixa.indexOf('<' + tag, a + 1);
    if (a < 0) return saida + s.slice(i);
    saida += s.slice(i, a);
    const f = baixa.indexOf('</' + tag, a + tag.length + 1);
    if (f < 0) return saida;
    const fim = baixa.indexOf('>', f);
    if (fim < 0) return saida;
    i = fim + 1;
  }
}
const limpar = html => ['script', 'noscript', 'textarea', 'template', 'svg', 'iframe', 'object']
  .reduce((s, tag) => tirarBloco(s, tag), cortar(texto(html), '<!--', '-->'));

/* as tags soltas (<meta …>, <link …>) como listas de atributos: fatia curta, regex simples */
/* (revisão de segurança, 18/12: o nome do atributo é limitado e só começa onde o caractere anterior não é de nome; sem isso a mesma regex era quadrática
   numa tag de 2 mil letras: 2 a 4 s de CPU por página hostil) */
const ATRIBUTO = /(?<![a-z0-9:_-])([a-z][a-z0-9:_-]{0,39})\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
function tagsDe(s, tag) {
  const baixa = minusculas(s), saida = [];
  let i = 0;
  while (saida.length < 400) {
    let a = baixa.indexOf('<' + tag, i);
    while (a >= 0 && !' \t\n\r/'.includes(baixa[a + tag.length + 1] || '>')) a = baixa.indexOf('<' + tag, a + 1);
    if (a < 0) break;
    const fim = baixa.indexOf('>', a);
    if (fim < 0) break;
    i = fim + 1;
    if (fim - a > MAX_MARCA) continue;
    const attrs = {};
    for (const m of s.slice(a + tag.length + 1, fim).matchAll(ATRIBUTO)) {
      const k = m[1].toLowerCase();
      if (!(k in attrs)) attrs[k] = m[2] ?? m[3] ?? m[4] ?? '';
    }
    saida.push(attrs);
  }
  return saida;
}

/* ---------- as contas de cor ---------- */
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const paraHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
function hslParaHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return paraHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
const partes = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const distancia = (a, b) => { const x = partes(a), y = partes(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
function hsl(hex) {
  const [r, g, b] = partes(hex).map(v => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  return { l, s: d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)) };
}
/* sem identidade: cinza (pouca saturação) e os extremos branco e preto */
const semIdentidade = hex => { const { l, s } = hsl(hex); return s < 0.15 || l > 0.97 || l < 0.04; };

const RE_HEX = /#([0-9a-f]{3}|[0-9a-f]{6})(?![0-9a-f])/gi;
const RE_RGB = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/gi;
const RE_HSL = /hsla?\(\s*(\d{1,3}(?:\.\d{1,2})?)(?:deg)?[\s,]+(\d{1,3}(?:\.\d{1,2})?)%[\s,]+(\d{1,3}(?:\.\d{1,2})?)%/gi;
function coresEm(s) {
  const saida = [];
  for (const m of s.matchAll(RE_HEX)) {
    const h = m[1].toLowerCase();
    saida.push('#' + (h.length === 3 ? h.split('').map(c => c + c).join('') : h));
  }
  for (const m of s.matchAll(RE_RGB)) { const v = [m[1], m[2], m[3]].map(Number); if (v.every(n => n <= 255)) saida.push(paraHex(v[0], v[1], v[2])); }
  for (const m of s.matchAll(RE_HSL)) saida.push(hslParaHex(Number(m[1]), Number(m[2]), Number(m[3])));
  return saida;
}
const somar = (mapa, hex, peso) => mapa.set(hex, (mapa.get(hex) || 0) + peso);
/* a paleta de fábrica do WordPress (editor de blocos): vem em todo site e não diz nada da marca, a não ser que o site a declare como marca */
const PALETA_WORDPRESS = new Set(['#cf2e2e', '#ff6900', '#fcb900', '#7bdcb5', '#00d084', '#8ed1fc', '#0693e3', '#abb8c3', '#9b51e0', '#f78da7']);
const PREFIXOS_PADRAO = ['--wp--', '--bs-', '--tw-', '--swiper-', '--fa-'];
/* tira do CSS as declarações de variável das plataformas (até ; ou }), em passada única por prefixo */
function tirarVariaveisPadrao(css) {
  let s = css;
  for (const p of PREFIXOS_PADRAO) {
    let saida = '', i = 0;
    for (let n = 0; n < 5000; n++) {
      const a = s.indexOf(p, i);
      if (a < 0) break;
      saida += s.slice(i, a);
      const limite = Math.min(s.length, a + 400);
      let f = a;
      while (f < limite && s[f] !== ';' && s[f] !== '}') f++;
      i = f < limite && s[f] === ';' ? f + 1 : f;
    }
    s = saida + s.slice(i);
  }
  return s;
}

/* o CSS sem o que não vale: comentário e url(...) (a cor dentro de um endereço não é cor) */
const cssLimpo = css => cortar(cortar(texto(css).slice(0, MAX_CSS), '/*', '*/'), 'url(', ')');

function pesarCss(css, mapa) {
  const c = tirarVariaveisPadrao(cssLimpo(css));
  for (const hex of coresEm(c)) somar(mapa, hex, 1);
  /* variáveis de marca: --primary, --brand-color, --accent… */
  let i = 0;
  for (let n = 0; n < 2000; n++) {
    const a = c.indexOf('--', i);
    if (a < 0) break;
    i = a + 2;
    const dp = c.indexOf(':', i);
    if (dp < 0) break;
    const nome = c.slice(i, dp);
    if (nome.length > 60 || !/^[a-z0-9_-]+$/i.test(nome) || !NOME_DE_MARCA.test(nome)) continue;
    const valor = c.slice(dp + 1, dp + 121).split(/[;}]/)[0];
    for (const hex of coresEm(valor)) somar(mapa, hex, PESO_VAR);
  }
}

/* o mapa de pesos -> até 6 cores, do maior peso, sem cinza e sem quase repetidas */
function escolher(mapa) {
  /* (empate pela ordem em que apareceram: o sort é estável e o Map guarda a ordem de inserção) */
  const ordenadas = [...mapa.entries()].filter(([hex, peso]) => !semIdentidade(hex) && !(PALETA_WORDPRESS.has(hex) && peso < PESO_VAR)).sort((a, b) => b[1] - a[1]);
  const saida = [];
  for (const [hex] of ordenadas) {
    if (saida.some(x => distancia(x, hex) < PERTO)) continue;
    saida.push(hex);
    if (saida.length === MAX_CORES) break;
  }
  return saida;
}

/* várias listas (a página e cada arquivo de estilo) -> até 6 cores: a 1ª de cada lista, depois a 2ª de cada uma… sem repetir nem quase repetir */
export function juntarCores(listas) {
  const filas = (Array.isArray(listas) ? listas : []).map(l => (Array.isArray(l) ? l.filter(c => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)) : []));
  const saida = [];
  for (let i = 0; saida.length < MAX_CORES && filas.some(f => i < f.length); i++) {
    for (const f of filas) {
      if (i < f.length && saida.length < MAX_CORES && !saida.some(x => distancia(x, f[i]) < PERTO)) saida.push(f[i]);
    }
  }
  return saida;
}

/* ---------- os arquivos de estilo do MESMO site ---------- */
/* as pistas do nome: o CSS do tema vem antes do que é de biblioteca (WordPress põe block-library e classic-theme-styles primeiro no HTML) */
const FOLHA_DE_BIBLIOTECA = /block-library|wp-includes|classic-theme|bootstrap|normalize|reset|font-?awesome|dashicons|googleapis|fonts?[./_-]|swiper|slick|owl\.|animate|aos\.|lightbox|jquery|admin-bar|emoji|elementor-icons|woocommerce-(?:layout|smallscreen)/i;
const FOLHA_DO_TEMA = /style|main|theme|app|global|custom|site|estilo|tema/i;

/* o HTML JÁ limpo -> { folhas: até 2 do mesmo site, melhores primeiro; externas: quantas outras (https, nome público) foram deixadas de fora por serem de OUTRO domínio } */
function analisarFolhas(s, base) {
  let b;
  try { b = new URL(base); } catch { return { folhas: [], externas: 0 }; }
  const boas = [];
  let externas = 0;
  for (const t of tagsDe(s, 'link')) {
    if (!/(^|\s)stylesheet(\s|$)/i.test(t.rel || '') || !t.href || t.href.length > 600) continue;
    let u;
    try { u = new URL(t.href, b); } catch { continue; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !nomeDeSiteValido(u.hostname).ok) continue;
    if (!mesmoSite(u.hostname, b.hostname)) { externas++; continue; }
    const url = u.origin + u.pathname;
    if (boas.some(x => x.url === url)) continue;
    boas.push({ url, i: boas.length, pontos: (FOLHA_DO_TEMA.test(u.pathname) ? 1 : 0) - (FOLHA_DE_BIBLIOTECA.test(u.pathname) ? 1 : 0) });
  }
  const folhas = boas.sort((x, y) => y.pontos - x.pontos || x.i - y.i).slice(0, MAX_FOLHAS).map(x => x.url);
  return { folhas, externas };
}
export const folhasDeEstilo = (html, base) => analisarFolhas(limpar(html), base).folhas;

/* um arquivo de estilo -> até 6 cores */
export function extrairDoCss(css) {
  const mapa = new Map();
  pesarCss(css, mapa);
  return escolher(mapa);
}

/* a página -> { cores, folhas, externas }: só cores #rrggbb, os endereços (do mesmo site) dos arquivos de estilo e quantos outros ficaram de fora por serem de outro domínio */
export function extrairDoHtml(html, base) {
  const s = limpar(html), mapa = new Map();
  for (const m of tagsDe(s, 'meta')) {
    const nome = String(m.name || '').toLowerCase();
    if (/dark/i.test(m.media || '')) continue;   /* (o theme-color do modo escuro não é a cor da marca) */
    if ((nome === 'theme-color' || nome === 'msapplication-tilecolor') && m.content) for (const hex of coresEm(m.content.slice(0, 80))) somar(mapa, hex, nome === 'theme-color' ? PESO_TEMA : PESO_ICONE);
  }
  for (const m of tagsDe(s, 'link')) if (/mask-icon/i.test(m.rel || '') && m.color) for (const hex of coresEm(String(m.color).slice(0, 80))) somar(mapa, hex, PESO_ICONE);
  /* os blocos <style> */
  const baixa = minusculas(s);
  let i = 0, css = '';
  for (let n = 0; n < 200 && css.length < MAX_CSS; n++) {
    let a = baixa.indexOf('<style', i);
    while (a >= 0 && !' \t\n\r>'.includes(baixa[a + 6] || '>')) a = baixa.indexOf('<style', a + 1);
    if (a < 0) break;
    const fimTag = baixa.indexOf('>', a);
    if (fimTag < 0) break;
    const f = baixa.indexOf('</style', fimTag);
    css += s.slice(fimTag + 1, f < 0 ? undefined : f) + '\n';
    if (f < 0) break;
    i = f + 7;
  }
  pesarCss(css, mapa);
  const f = base ? analisarFolhas(s, base) : { folhas: [], externas: 0 };
  return { cores: escolher(mapa), folhas: f.folhas, externas: f.externas };
}
