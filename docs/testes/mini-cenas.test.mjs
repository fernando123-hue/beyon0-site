/* AS CENAS DO MINI (prévia r10, aprovada pelo dono): o motor mora em js/mini-cenas-*.js e só é baixado pelo carregador
   js/mini-cenas.js quando a seção chega perto da tela. Os módulos rodam DE VERDADE num vm, com um DOM e um canvas de
   mentira: carregam na ordem do carregador, tocam as três cenas dos cartões e o Zero trabalhando do começo ao fim, e
   param num quadro completo com menos movimento. O que o canvas de mentira não vê (o desenho em si) se confere no
   navegador, quadro a quadro contra a prévia. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const RAIZ = new URL('../../', import.meta.url);
const ler = (arquivo) => fs.readFileSync(new URL(arquivo, RAIZ), 'utf8');
const existe = (arquivo) => fs.existsSync(new URL(arquivo, RAIZ));
const modulos = () => fs.readdirSync(new URL('js/', RAIZ)).filter((a) => /^mini-cenas-[a-z]+\.js$/.test(a)).sort();
const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');

/* ---------- a página de mentira ---------- */
function contexto(registro) {
  const guardado = {};
  return new Proxy(guardado, {
    get(alvo, nome) {
      if (nome in alvo) return alvo[nome];
      return (...args) => { registro[nome] = (registro[nome] || 0) + 1; return args; };
    },
    set(alvo, nome, valor) { alvo[nome] = valor; return true; }
  });
}
function no(tag, classes = '', caixa = [0, 0, 0, 0], filhos = []) {
  const ouvintes = {}, attrs = {}, registro = {};
  const lista = new Set(classes.split(' ').filter(Boolean));
  let ctx = null;
  const e = {
    tagName: tag, children: [], parentNode: null, hidden: false, style: {}, textContent: '', registro, ouvintes,
    classList: {
      add: (c) => lista.add(c), remove: (c) => lista.delete(c), contains: (c) => lista.has(c),
      toggle(c, sim) { const v = sim === undefined ? !lista.has(c) : !!sim; if (v) lista.add(c); else lista.delete(c); return v; }
    },
    get className() { return [...lista].join(' '); }, set className(v) { lista.clear(); String(v).split(' ').filter(Boolean).forEach((c) => lista.add(c)); },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute(k) { delete attrs[k]; },
    appendChild(f) { f.parentNode = e; e.children.push(f); return f; },
    insertBefore(f, ref) { f.parentNode = e; const i = e.children.indexOf(ref); if (i >= 0) e.children.splice(i, 0, f); else e.children.push(f); return f; },
    removeChild(f) { e.children = e.children.filter((x) => x !== f); f.parentNode = null; return f; },
    get nextSibling() { const i = e.parentNode.children.indexOf(e); return e.parentNode.children[i + 1] || null; },
    get previousElementSibling() { const i = e.parentNode.children.indexOf(e); return e.parentNode.children[i - 1] || null; },
    todos() { return e.children.flatMap((c) => [c, ...c.todos()]); },
    casa(sel) {
      return sel.split(',').some((s) => {
        s = s.trim();
        const attr = s.match(/^\[([\w-]+)\]$/);
        if (attr) return attr[1] in attrs;
        if (s.startsWith('.')) return lista.has(s.slice(1));
        const [pai, filho] = s.split(' ');
        if (filho) return e.tagName === filho && !!e.parentNode && e.parentNode.closest(pai) !== null;
        return e.tagName === s;
      });
    },
    querySelectorAll(sel) { return e.todos().filter((n) => n.casa(sel)); },
    querySelector(sel) { return e.querySelectorAll(sel)[0] || null; },
    closest(sel) { let n = e; while (n) { if (n.casa(sel)) return n; n = n.parentNode; } return null; },
    getBoundingClientRect() { const [x, y, w, h] = caixa; return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }; },
    get offsetWidth() { return e.hidden ? 0 : caixa[2]; }, get clientWidth() { return caixa[2]; }, get clientHeight() { return caixa[3]; },
    addEventListener(t, f) { (ouvintes[t] = ouvintes[t] || []).push(f); },
    disparar(t, ev = {}) { (ouvintes[t] || []).forEach((f) => f({ type: t, target: e, detail: 1, ...ev })); },
    focus() {}, blur() {},
    getContext() { if (!ctx) ctx = contexto(registro); return ctx; }
  };
  filhos.forEach((f) => e.appendChild(f));
  return e;
}
const marcado = (n, nome, valor = '') => { n.setAttribute(nome, valor); return n; };
function cartao(tipo, y, fantasma) {
  const art = no('article', 'cartao', [20, y, 350, 420], [
    no('p', 'cartao__p', [36, y + 60, 318, 60]),
    marcado(no('div', '', [36, y + 200, 318, 150]), 'data-mini-vaga'),
    marcado(no('div', '', [36, y + 350, 318, 52], [marcado(no('button', '', [36, y + 350, 318, 52]), 'data-mini-botao', fantasma ? 'vazado' : '')]), 'data-mini-acoes')
  ]);
  art.setAttribute('data-cena', tipo);
  return art;
}
function palcoDeMentira() {
  const passos = no('ol', '', [0, 0, 0, 0], [no('li'), no('li'), no('li')]);
  passos.setAttribute('data-mini-passos', '');
  const el = no('div', 'palco', [0, 100, 390, 900], [cartao('site', 0, false), cartao('conversa', 440, true), passos]);
  const orc = no('div', 'palco', [0, 1100, 390, 460], [cartao('medida', 1100, false)]);
  return { el, orc };
}

function mundo({ reduzido = false } = {}) {
  const subs = [], ouvintesB = {}, textos = [], observados = [], avisos = [], scripts = [];
  const documento = {
    hidden: false, activeElement: null, fonts: null, readyState: 'complete', ouvintes: {},
    documentElement: no('html'), head: no('head'),
    createElement: (tag) => no(tag, '', [0, 0, 0, 0]),
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener(t, f) { (documento.ouvintes[t] = documento.ouvintes[t] || []).push(f); }
  };
  documento.head.appendChild = (s) => { scripts.push(s); return s; };
  const B = {
    reduced: reduzido, S: { dt: 16 }, emit() {}, ligadas: 0, iniciar() { B.ligadas++; },
    add: (n, f) => subs.push({ n, f }), remove: (n) => { for (let i = subs.length - 1; i >= 0; i--) if (subs[i].n === n) subs.splice(i, 1); },
    on: (ev, f) => { (ouvintesB[ev] = ouvintesB[ev] || []).push(f); }, off() {}, tom: (c) => c,
    texto: (ctx, txt) => textos.push(txt), largura: (ctx, txt) => txt.length * 7
  };
  function IO(cb) { this.cb = cb; this.alvos = []; observados.push(this); }
  IO.prototype.observe = function (a) { this.alvos.push(a); };
  IO.prototype.disconnect = function () { this.desligado = true; };
  IO.prototype.unobserve = function () {};
  const w = {
    BEYON: B, document: documento, location: { search: '' }, navigator: {}, innerWidth: 390, innerHeight: 844, pageXOffset: 0, pageYOffset: 0,
    devicePixelRatio: 2, performance: { now: () => relogio.t }, IntersectionObserver: IO, requestAnimationFrame: () => 1, PointerEvent: function () {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, scrollTo() {}, setTimeout: () => 0, clearTimeout() {},
    console: { warn: (...a) => avisos.push(a.map(String).join(' ')), log() {} }, Math, encodeURIComponent, Element: { prototype: { closest() {} } }
  };
  const relogio = { t: 0 };
  w.window = w;
  vm.createContext(w);
  const rodar = (arquivo) => vm.runInContext(ler(arquivo), w, { filename: arquivo });
  const quadros = (segundos, cada) => {
    for (let i = 0; i < segundos * 60; i++) { relogio.t += 16.7; B.S.dt = 16.7; subs.slice().forEach((s) => s.f(B.S)); if (cada) cada(i); }
  };
  const verTudo = () => observados.forEach((o) => o.cb(o.alvos.map((a) => ({ target: a, isIntersecting: true, intersectionRatio: 1 }))));
  return { w, B, subs, textos, observados, avisos, scripts, rodar, quadros, verTudo, emitir: (ev, v) => (ouvintesB[ev] || []).forEach((f) => f(v)) };
}

/* a lista que o carregador usa, lida dele mesmo: nada de segunda lista para envelhecer */
function gruposDoCarregador() {
  const m = mundo();
  m.rodar('js/mini-cenas.js');
  return JSON.parse(JSON.stringify(m.w.BZMiniCenasCarga.GRUPOS));
}
function carregado(grupo, opcoes) {
  const m = mundo(opcoes);
  for (const url of gruposDoCarregador()[grupo]) m.rodar(url.replace(/^\//, ''));
  return m;
}

test('arquivos: cada pedaço do motor existe, tem no máximo 800 linhas e está num grupo do carregador', () => {
  assert.ok(existe('js/mini-cenas.js'), 'falta o carregador js/mini-cenas.js');
  const grupos = gruposDoCarregador();
  const pedidos = [...new Set(Object.values(grupos).flat())].sort();
  assert.deepEqual(pedidos, modulos().map((a) => '/js/' + a), 'o carregador e a pasta js/ não batem');
  for (const nome of ['tracos', 'desenhos', 'mini', 'site', 'atendente', 'orcamento', 'zero', 'palco', 'laco'])
    assert.ok(modulos().includes('mini-cenas-' + nome + '.js'), 'falta js/mini-cenas-' + nome + '.js');
  for (const a of modulos().concat('mini-cenas.js')) assert.ok(ler('js/' + a).split('\n').length <= 800, a + ' passou de 800 linhas');
});

test('carregador: pequeno, e sem seção marcada na página não pede nada nem observa nada', () => {
  assert.ok(Buffer.byteLength(ler('js/mini-cenas.js')) < 3500, 'o carregador cresceu: ele é o único que pode entrar na abertura');
  const m = mundo();
  m.rodar('js/mini-cenas.js');
  assert.equal(m.scripts.length, 0);
  assert.equal(m.observados.length, 0);
});

test('carregador: só baixa quando a seção chega perto, em ordem, uma vez, e monta ao terminar', () => {
  const m = mundo();
  const alvo = no('div', '', [0, 3000, 390, 900]);
  alvo.setAttribute('data-mini-cenas', 'palco');
  m.w.document.querySelectorAll = (s) => (s === '[data-mini-cenas]' ? [alvo] : []);
  m.rodar('js/mini-cenas.js');
  assert.equal(m.scripts.length, 0, 'baixou antes de a seção chegar perto');
  const [io] = m.observados;
  io.cb([{ target: alvo, isIntersecting: false }]);
  assert.equal(m.scripts.length, 0);
  io.cb([{ target: alvo, isIntersecting: true }]);
  io.cb([{ target: alvo, isIntersecting: true }]);
  const lista = gruposDoCarregador().palco;
  let montados = 0;
  for (let i = 0; i < lista.length; i++) {
    assert.equal(m.scripts.length, i + 1, 'um de cada vez, na ordem');
    assert.equal(m.scripts[i].src, lista[i]);
    if (i === lista.length - 1) m.w.BZMiniCenas = { montar: (el) => { assert.equal(el, alvo); montados++; } };
    m.scripts[i].onload();
  }
  assert.equal(montados, 1);
});

test('carregador: um arquivo que falha avisa no console e a seção fica sem o desenho, nunca quebrada', () => {
  const m = mundo();
  const alvo = no('div');
  alvo.setAttribute('data-mini-cenas', 'palco');
  m.w.document.querySelectorAll = () => [alvo];
  m.rodar('js/mini-cenas.js');
  m.observados[0].cb([{ target: alvo, isIntersecting: true }]);
  m.scripts[0].onerror();
  assert.equal(m.scripts.length, 1, 'não pede o resto depois de falhar');
  assert.ok(alvo.classList.contains('sem-mini-cenas'));
  assert.match(m.avisos.join(' '), /\[beyon\]/);
});

test('carregador: duas seções chegando juntas não pedem nenhum arquivo duas vezes, e as duas montam', () => {
  const m = mundo();
  const alvos = [no('div'), no('div')];
  alvos.forEach((a) => a.setAttribute('data-mini-cenas', 'palco'));
  m.w.document.querySelectorAll = () => alvos;
  m.rodar('js/mini-cenas.js');
  m.observados[0].cb(alvos.map((target) => ({ target, isIntersecting: true })));
  const montados = [];
  m.w.BZMiniCenas = { montar: (el) => montados.push(el) };
  for (let i = 0; i < m.scripts.length && i < 40; i++) m.scripts[i].onload();
  assert.deepEqual(m.scripts.map((x) => x.src), gruposDoCarregador().palco);
  assert.equal(montados.length, 2);
});

test('carregador: antes de a página terminar de carregar não observa nada (a abertura não paga o motor)', () => {
  const m = mundo();
  const alvo = no('div');
  alvo.setAttribute('data-mini-cenas', 'palco');
  m.w.document.querySelectorAll = () => [alvo];
  m.w.document.readyState = 'loading';
  let aoCarregar = null;
  m.w.addEventListener = (t, f) => { if (t === 'load') aoCarregar = f; };
  m.rodar('js/mini-cenas.js');
  assert.equal(m.observados.length, 0);
  aoCarregar();
  assert.equal(m.observados.length, 1);
});

test('palco: as três cenas dos cartões tocam inteiras no laço do site, com o texto por B.texto', () => {
  const m = carregado('palco');
  const { el, orc } = palcoDeMentira();
  const a = m.w.BZMiniCenas.montar(el);
  const b = m.w.BZMiniCenas.montar(orc);
  assert.equal(m.subs.length, 1, 'um só subsistema no laço (B.add), mesmo com dois palcos');
  m.verTudo();
  const canvas = el.querySelectorAll('canvas');
  assert.equal(canvas.length, 3, 'um canvas por cartão e o do mini');
  assert.equal(el.querySelectorAll('.mini-cenas__alvo').length, 2);
  /* o toque em cada desenho conta a história daquele cartão */
  for (const palco of [el, orc]) {
    for (const art of palco.querySelectorAll('.cartao')) {
      art.disparar('focusin');
      m.quadros(14);
      palco.querySelectorAll('.mini-cenas__alvo').forEach((t) => { if (t.parentNode === art) t.disparar('click'); });
      m.quadros(6);
    }
  }
  assert.deepEqual(m.avisos, [], 'o motor se desligou por erro');
  assert.ok(m.textos.includes('Abre sábado?'), 'a pergunta do Atendente não passou por B.texto');
  assert.ok(a.palco.vis.length === 2 && b.palco.vis.length === 1);
  assert.ok(a.palco.cards.some((c) => c.ign >= 0) || a.palco.cards.some((c) => c.c.t > 2), 'nenhuma cena andou');
});

test('palco: com menos movimento, um quadro completo e parado; religado, volta a andar', () => {
  const m = carregado('palco', { reduzido: true });
  const { el } = palcoDeMentira();
  const a = m.w.BZMiniCenas.montar(el);
  const desenhos = () => el.querySelectorAll('canvas').reduce((n, c) => n + (c.registro.stroke || 0) + (c.registro.fill || 0), 0);
  assert.ok(desenhos() > 100, 'o quadro parado não foi pintado');
  for (const c of a.palco.vis) assert.equal(c.c.t > 5, true, c.tipo + ': a cena não está terminada');
  const antes = desenhos();
  m.verTudo();
  m.quadros(3);
  assert.equal(desenhos(), antes, 'com menos movimento nada se redesenha sozinho');
  m.B.reduced = false;
  m.emitir('reduzir', false);
  m.quadros(3);
  assert.ok(desenhos() > antes);
  assert.deepEqual(m.avisos, []);
});

test('palco: sem ninguém mexer o motor dorme (para de desenhar) e um toque o acorda', () => {
  const m = carregado('palco');
  const { orc } = palcoDeMentira();
  m.w.BZMiniCenas.montar(orc);
  m.verTudo();
  m.quadros(90);
  const total = () => orc.querySelectorAll('canvas').reduce((n, c) => n + (c.registro.clearRect || 0), 0);
  const dormindo = total();
  m.quadros(5);
  assert.equal(total(), dormindo, 'continua desenhando parado');
  m.w.document.ouvintes.keydown.forEach((f) => f({}));
  m.quadros(1);
  assert.ok(total() > dormindo);
});

test('palco: se a montagem falhar no meio, não sobram canvas nem alvos invisíveis na página', () => {
  const m = carregado('palco');
  const { orc } = palcoDeMentira();
  const botao = orc.querySelector('[data-mini-acoes]').children[0];
  botao.parentNode.removeChild(botao);
  assert.throws(() => m.w.BZMiniCenas.montar(orc));
  assert.equal(orc.querySelectorAll('canvas').length, 0);
  assert.equal(orc.querySelectorAll('.mini-cenas__alvo').length, 0);
  assert.equal(m.subs.length, 0);
});

test('zero trabalhando: os quatro estados tocam no laço e o aviso de pronto sai uma vez', () => {
  const m = carregado('zero');
  const canvas = no('canvas', '', [0, 0, 340, 315]);
  const el = no('div', '', [0, 0, 340, 211], [canvas]);
  let prontos = 0;
  const z = m.w.BZMiniCenas.zero(el, { aoPronto: () => prontos++ });
  m.verTudo();
  for (const nome of ['pensando', 'montando', 'pronto']) { z.estado(nome); m.quadros(4); }
  assert.equal(prontos, 1);
  assert.ok(m.B.ligadas > 0, 'o motor precisa ligar o laço (B.iniciar): há página sem js/pagina.js para fazer isso');
  assert.ok((canvas.registro.stroke || 0) > 100);
  z.estado('parado');
  m.quadros(1);
  assert.deepEqual(m.avisos, []);
});

test('zero trabalhando: com menos movimento cada estado é um quadro parado', () => {
  const m = carregado('zero', { reduzido: true });
  const canvas = no('canvas', '', [0, 0, 340, 315]);
  const z = m.w.BZMiniCenas.zero(no('div', '', [0, 0, 340, 211], [canvas]));
  z.estado('pronto');
  const antes = canvas.registro.clearRect;
  m.verTudo();
  m.quadros(2);
  assert.equal(canvas.registro.clearRect, antes);
  assert.ok((canvas.registro.stroke || 0) > 20);
});

test('regras do site: sem texto direto no canvas, sem desfoque, sem laço próprio, sem estilo ou script embutido', () => {
  for (const a of modulos().concat('mini-cenas.js')) {
    const js = semComentarios(ler('js/' + a));
    assert.doesNotMatch(js, /fillText|strokeText|measureText|\.font\s*=/, a + ': texto só por B.texto/B.largura');
    /* (`.blur()` de tirar o foco não é desfoque; `blur(` solto ou dentro de texto é) */
    assert.doesNotMatch(js, /shadowBlur|shadowColor|(?<![\w.])blur\(|\.filter\s*=\s*['"]|backdrop|Gradient\(/, a + ': nada de desfoque nem halo');
    assert.doesNotMatch(js, /requestAnimationFrame\s*\(|setInterval\(/, a + ': o laço é o do site (B.add)');
    assert.doesNotMatch(js, /setAttribute\(\s*['"]style|<style|<script|innerHTML|cssText/, a + ': a CSP não aceita');
  }
});

test('movimento aprovado: os tempos e as molas da prévia r10 não mudaram', () => {
  const tudo = modulos().map((a) => ler('js/' + a)).join('\n');
  for (const trecho of [
    "var ORC = { chega: [0.2, 0.35, 0.3, 0.75], voo: 0.45, encolhe: 1.85, cal: 1.95, conta: 2.3, circula: 2.9, vira: 4.0, faisca: 4.72, bate: 4.96, carimbo: 5.18, pronta: 5.35 };",
    '[[0.5, false, 0], [1.25, true, 0], [2.9, false, 1], [3.65, true, 1], [4.8, false, 2], [5.55, true, 2]]',
    'var APERTA_APOS = 1.45, APERTA_TOQUE = 0.75;', 'var VIAGEM = { primeira: 40, passagem: 120 };', 'var ESPERA = 2.5;',
    'var CONVITE = { apos: 0.35, dura: 1.2 };', 'var TOQUES_SOZINHO = 3;', 'var NEGOCIOS_A_MOSTRAR = 3;', 'var SONO = 12;',
    'g: mola(0, 62, 0.9), alt: mola(0, 130, 0.58), fone: mola(0, 90, 0.74)',
    "var ROTEIRO = [[0, 'parado'], [1.6, 'pensando'], [4.55, 'montando'], [7.75, 'pronto']];", 'var REPETE3 = 8;'
  ]) assert.ok(tudo.includes(trecho), 'mudou: ' + trecho);
  for (const fim of ['fim: 6.6', 'fim: 7.2', 'fim: 6.0']) assert.ok(tudo.includes(fim), 'mudou o fim de uma cena: ' + fim);
});

test('abertura: nenhuma página pede os pedaços do motor no HTML (só o carregador pode entrar)', () => {
  for (const pagina of fs.readdirSync(RAIZ).filter((a) => a.endsWith('.html')))
    assert.doesNotMatch(ler(pagina), /js\/mini-cenas-/, pagina + ': o motor entra só sob demanda');
});
