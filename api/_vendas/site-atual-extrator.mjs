/* ==========================================================================
   O SITE ATUAL DO CLIENTE, parte 3: O EXTRATOR (P2 da identidade; dono, 18/12/2026).
   A página que veio da internet é DADO HOSTIL. Daqui só saem CORES em #rrggbb (e os endereços dos arquivos de estilo do MESMO site, que o
   chamador busca pelo mesmo guarda). Título, texto, atributos e comentários da página nunca saem: não há por onde uma instrução embutida
   ("ignore as instruções…") chegar ao modelo. Nada é executado nem aberto: só varredura de texto.
   • Sem DOM e sem regex que dê backtracking: blocos e comentários são cortados com indexOf (linear), as cores por regex de classe simples.
     Entrada limitada a 600 mil caracteres; script, noscript, textarea, template, svg e comentário saem ANTES de qualquer leitura.
   • url(...), @import e comentários de CSS não contam (e nada neles é seguido).
   • Peso: theme-color > variável de marca (--primary, --brand, --accent…) > contagem. Cinza, branco e preto ficam de fora (sem identidade).
   ========================================================================== */
import { nomeDeSiteValido, mesmoSite } from './site-atual.mjs';

const MAX_ENTRADA = 600000, MAX_CSS = 400000, MAX_CORES = 6, MAX_FOLHAS = 2, MAX_MARCA = 2000;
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
const ATRIBUTO = /([a-z][a-z0-9:_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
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

/* o CSS sem o que não vale: comentário e url(...) (a cor dentro de um endereço não é cor) */
const cssLimpo = css => cortar(cortar(texto(css).slice(0, MAX_CSS), '/*', '*/'), 'url(', ')');

function pesarCss(css, mapa) {
  const c = cssLimpo(css);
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
  const ordenadas = [...mapa.entries()].filter(([hex]) => !semIdentidade(hex)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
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
export function folhasDeEstilo(html, base) {
  let b;
  try { b = new URL(base); } catch { return []; }
  const saida = [];
  for (const t of tagsDe(limpar(html), 'link')) {
    if (!/(^|\s)stylesheet(\s|$)/i.test(t.rel || '') || !t.href || t.href.length > 600) continue;
    let u;
    try { u = new URL(t.href, b); } catch { continue; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) continue;
    if (!nomeDeSiteValido(u.hostname).ok || !mesmoSite(u.hostname, b.hostname)) continue;
    const url = u.origin + u.pathname;
    if (!saida.includes(url)) saida.push(url);
    if (saida.length === MAX_FOLHAS) break;
  }
  return saida;
}

/* um arquivo de estilo -> até 6 cores */
export function extrairDoCss(css) {
  const mapa = new Map();
  pesarCss(css, mapa);
  return escolher(mapa);
}

/* a página -> { cores, folhas }: só cores #rrggbb e os endereços (do mesmo site) dos arquivos de estilo */
export function extrairDoHtml(html, base) {
  const s = limpar(html), mapa = new Map();
  for (const m of tagsDe(s, 'meta')) {
    const nome = String(m.name || '').toLowerCase();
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
  return { cores: escolher(mapa), folhas: base ? folhasDeEstilo(s, base) : [] };
}
