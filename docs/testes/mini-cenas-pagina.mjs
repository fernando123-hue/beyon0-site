/* A PÁGINA DE MENTIRA das cenas do mini (um DOM e um canvas que só anotam), usada por mini-cenas.test.mjs e
   inicial-cartoes.test.mjs: os módulos do motor rodam de verdade num vm. */
import fs from 'node:fs';
import vm from 'node:vm';

const RAIZ = new URL('../../', import.meta.url);
const ler = (arquivo) => fs.readFileSync(new URL(arquivo, RAIZ), 'utf8');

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

export { no, marcado, cartao, palcoDeMentira, mundo, gruposDoCarregador, carregado };
