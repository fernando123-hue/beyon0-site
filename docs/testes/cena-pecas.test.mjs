/* Desenho sob medida, Fase 0 + 1 inicial: o catálogo FECHADO de peças (js/cena-pecas.js) e os desenhos por lugar (js/cena-pecas-consultorio-vet.js,
   js/cena-pecas-confeitaria.js). Puro, sem DOM. O que se prova: as listas são fechadas e congeladas; o validador recusa código fora da lista, peça
   de outro lugar, repetida, passando do limite, campo desconhecido e texto com < ou >; devolve CÓPIA congelada e nunca lança; cada peça desenhada
   cabe na grade de 40 (nada cortado), é só traço (sem fill, filtro, sombra ou desfoque), sem acento, e as 10 são diferentes; o registro de um lugar
   é tudo-ou-nada e vale uma vez; compor() devolve os grupos no formato de js/cena-tracos.js e js/cena-desenho.js os desenha; a fonte é ES5 e
   NENHUMA página de produção carrega nada disto ainda. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { criarDoc } from './_dom-falso.mjs';
const require = createRequire(import.meta.url);
const P = require('../../js/cena-pecas.js');
require('../../js/cena-pecas-consultorio-vet.js');
require('../../js/cena-pecas-confeitaria.js');
const F = require('../../js/orcamento-cena-forma.js');
const Desenho = require('../../js/cena-desenho.js');

const fonte = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
const SO_CAMINHO = /^[MLHVCSQTAZmlhvcsqtaz0-9 .,-]+$/;
const ARQUIVOS = ['js/cena-pecas.js', 'js/cena-pecas-consultorio-vet.js', 'js/cena-pecas-confeitaria.js', 'js/cena-pecas-dicionario.js'];
const VET = ['cachorro', 'gato', 'mesa_exame', 'estetoscopio', 'pata'];
const CONFEITARIA = ['brownie', 'forma_brownie', 'caixa_presente', 'colher', 'forno'];

/* a caixa de um caminho (comandos absolutos e relativos; arcos amostrados): para provar que a peça cabe na grade */
function caixa(d) {
  const t = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  const ptsX = [], ptsY = [];
  const n = () => parseFloat(t[i++]);
  const pt = (px, py) => { ptsX.push(px); ptsY.push(py); };
  while (i < t.length) {
    if (/[A-Za-z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') { x = sx; y = sy; continue; }
    if (C === 'M' || C === 'L' || C === 'T') { const a = n(), b = n(); x = rel ? x + a : a; y = rel ? y + b : b; pt(x, y); if (C === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; } }
    else if (C === 'H') { const a = n(); x = rel ? x + a : a; pt(x, y); }
    else if (C === 'V') { const a = n(); y = rel ? y + a : a; pt(x, y); }
    else if (C === 'C') { const v = [n(), n(), n(), n(), n(), n()]; for (let k = 0; k < 6; k += 2) pt(rel ? x + v[k] : v[k], rel ? y + v[k + 1] : v[k + 1]); x = rel ? x + v[4] : v[4]; y = rel ? y + v[5] : v[5]; }
    else if (C === 'S' || C === 'Q') { const v = [n(), n(), n(), n()]; for (let k = 0; k < 4; k += 2) pt(rel ? x + v[k] : v[k], rel ? y + v[k + 1] : v[k + 1]); x = rel ? x + v[2] : v[2]; y = rel ? y + v[3] : v[3]; }
    else if (C === 'A') {
      const rx = Math.abs(n()), ry = Math.abs(n()), rot = n() * Math.PI / 180, grande = n(), varre = n(), a = n(), b = n();
      const x2 = rel ? x + a : a, y2 = rel ? y + b : b;
      /* centro do arco (parametrização SVG) e amostras ao longo dele */
      const dx = (x - x2) / 2, dy = (y - y2) / 2, cr = Math.cos(rot), sr = Math.sin(rot);
      const x1p = cr * dx + sr * dy, y1p = -sr * dx + cr * dy;
      let r1 = rx, r2 = ry; const lam = (x1p * x1p) / (r1 * r1) + (y1p * y1p) / (r2 * r2);
      if (lam > 1) { r1 *= Math.sqrt(lam); r2 *= Math.sqrt(lam); }
      const num = r1 * r1 * r2 * r2 - r1 * r1 * y1p * y1p - r2 * r2 * x1p * x1p, den = r1 * r1 * y1p * y1p + r2 * r2 * x1p * x1p;
      const co = (grande === varre ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
      const cxp = co * (r1 * y1p / r2), cyp = co * -(r2 * x1p / r1);
      const cx = cr * cxp - sr * cyp + (x + x2) / 2, cy = sr * cxp + cr * cyp + (y + y2) / 2;
      const ang = (ux, uy) => Math.atan2(uy, ux);
      const t1 = ang((x1p - cxp) / r1, (y1p - cyp) / r2);
      let dt = ang((-x1p - cxp) / r1, (-y1p - cyp) / r2) - t1;
      if (!varre && dt > 0) dt -= 2 * Math.PI;
      if (varre && dt < 0) dt += 2 * Math.PI;
      for (let k = 0; k <= 24; k++) { const th = t1 + dt * k / 24; pt(cx + r1 * Math.cos(th) * cr - r2 * Math.sin(th) * sr, cy + r1 * Math.cos(th) * sr + r2 * Math.sin(th) * cr); }
      x = x2; y = y2;
    } else throw new Error('comando ' + cmd);
  }
  return { x0: Math.min(...ptsX), x1: Math.max(...ptsX), y0: Math.min(...ptsY), y1: Math.max(...ptsY) };
}

test('as listas são fechadas e congeladas; os lugares novos vêm DEPOIS dos 10 de hoje, que ficam como estão', () => {
  assert.deepEqual([...P.LUGARES_NOVOS], ['consultorio_vet', 'confeitaria']);
  assert.deepEqual([...P.LUGARES], [...F.LUGARES, 'consultorio_vet', 'confeitaria']);
  assert.equal(F.LUGARES.length, 10, 'a lista de produção não muda');
  assert.deepEqual([...P.PECAS], [...VET, ...CONFEITARIA]);
  assert.equal(P.PECAS_MAX, 5);
  assert.equal(P.GRADE, 40);
  for (const l of [P.LUGARES_NOVOS, P.LUGARES, P.PECAS, P.RAMOS]) assert.ok(Object.isFrozen(l));
  assert.ok(Object.isFrozen(P) && Object.isFrozen(P.TABELA) && Object.isFrozen(P.LUGAR_INFO));
  assert.deepEqual([...P.RAMOS], ['servicos', 'saude', 'beleza', 'alimentacao', 'comercio', 'educacao', 'associacao', 'outro']);
});

test('a tabela: cada peça tem nome, tipo, ramos, palavras sem acento e o seu lugar de encaixe; cada lugar tem base, padrão e arquivo', () => {
  for (const c of P.PECAS) {
    const p = P.TABELA[c];
    assert.ok(p, c);
    assert.ok(typeof p.nome === 'string' && p.nome.length > 0, c);
    assert.ok(['bicho', 'objeto', 'ferramenta', 'produto'].includes(p.tipo), c);
    assert.ok(p.ramos.length > 0 && p.ramos.every(r => P.RAMOS.includes(r)), c);
    assert.ok(p.palavras.length + p.apoio.length > 0, c);
    assert.ok(Array.isArray(p.fraco) && Object.isFrozen(p.fraco), c + ": fraco");
    for (const w of [...p.palavras, ...p.apoio, ...p.fraco]) assert.match(w, /^[a-z0-9]+(?:[ -][a-z0-9]+)*\*?$/, c + ': ' + w);
    const lugares = Object.keys(p.lugares);
    assert.ok(lugares.length > 0 && lugares.every(l => P.LUGARES_NOVOS.includes(l)), c);
    for (const l of lugares) {
      const { apoio, caixa: cx } = p.lugares[l];
      assert.ok(['chao', 'bancada', 'parede'].includes(apoio), c + ' ' + l + ': apoio');
      assert.ok(cx.length === 4 && cx.every(Number.isFinite) && cx[0] >= 0 && cx[2] <= 40 && cx[1] >= 0 && cx[3] <= 40 && cx[2] - cx[0] >= 20 && Object.isFrozen(cx), c + ' ' + l + ': caixa na grade de 40');
    }
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.palavras));
  }
  assert.deepEqual(Object.keys(P.TABELA).sort(), [...P.PECAS].sort(), 'nenhuma peça fora da lista');
  for (const l of P.LUGARES_NOVOS) {
    const info = P.LUGAR_INFO[l];
    assert.ok(F.LUGARES.includes(info.base), l + ': a base é um dos 10 de hoje (a cena cai nele)');
    assert.ok(info.padrao.length >= 3 && info.padrao.length <= P.PECAS_MAX, l);
    assert.ok(info.padrao.every(c => P.TABELA[c].lugares[l]), l + ': o padrão só tem peça do próprio lugar');
    assert.ok(info.ramos.every(r => P.RAMOS.includes(r)) && info.palavras.length > 0, l);
    assert.ok(info.ramosDaPeca.length > 0 && info.ramosDaPeca.every(r => info.ramos.includes(r)), l + ': onde a palavra de uma peça sozinha escolhe o lugar');
    assert.ok(Array.isArray(info.contexto) && Object.isFrozen(info.contexto), l + ': contexto');
    assert.match(info.arquivo, /^\/js\/cena-pecas-[a-z-]+\.js$/);
    assert.ok(fs.existsSync(new URL('../..' + info.arquivo, import.meta.url)), l + ': o arquivo existe');
    assert.equal(P.pecasDoLugar(l).length, 5, l + ': 5 peças na 1ª leva');
  }
  assert.deepEqual([...P.pecasDoLugar('consultorio_vet')], VET);
  assert.deepEqual([...P.pecasDoLugar('confeitaria')], CONFEITARIA);
  assert.deepEqual([...P.pecasDoLugar('cozinha')], [], 'lugar de hoje não tem peça');
  assert.deepEqual([...P.pecasDoLugar('__proto__')], []);
});

test('validar: a cena válida volta como CÓPIA congelada (e a entrada alterada depois não muda a cópia)', () => {
  const entrada = { lugar: 'consultorio_vet', pecas: ['cachorro', 'gato', 'mesa_exame'] };
  const r = P.validar(entrada);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cena, { lugar: 'consultorio_vet', pecas: ['cachorro', 'gato', 'mesa_exame'] });
  assert.ok(Object.isFrozen(r.cena) && Object.isFrozen(r.cena.pecas));
  entrada.pecas.push('pata'); entrada.lugar = 'confeitaria';
  assert.deepEqual(r.cena.pecas, ['cachorro', 'gato', 'mesa_exame']);
  assert.equal(r.cena.lugar, 'consultorio_vet');
  assert.equal(P.validar({ lugar: 'confeitaria', pecas: [] }).ok, true, 'sem peça: só o lugar');
  assert.equal(P.validar({ lugar: 'confeitaria' }).ok, true, 'pecas ausente = nenhuma');
  assert.deepEqual(P.validar({ lugar: 'confeitaria' }).cena.pecas, []);
  assert.equal(P.validar({ lugar: 'cozinha', pecas: [] }).ok, true, 'um dos 10 de hoje também vale, sem peça');
  assert.equal(P.validar({ lugar: 'confeitaria', pecas: CONFEITARIA }).ok, true, '5 é o limite');
});

test('validar recusa: código fora da lista, peça de outro lugar, repetida, acima de 5, campo desconhecido, tipo errado, < e >', () => {
  const erro = (c, caminho, codigo) => {
    const r = P.validar(c);
    assert.equal(r.ok, false, JSON.stringify(c));
    assert.ok(r.erros.some(e => e.caminho === caminho && e.codigo === codigo), JSON.stringify(c) + ' -> ' + JSON.stringify(r.erros));
  };
  erro({ lugar: 'castelo', pecas: [] }, 'lugar', 'fora_da_lista');
  erro({ pecas: [] }, 'lugar', 'obrigatorio');
  erro({ lugar: 7, pecas: [] }, 'lugar', 'tipo');
  erro({ lugar: 'confeitaria<', pecas: [] }, 'lugar', 'caractere_proibido');
  erro({ lugar: 'confeitaria', pecas: ['dragao'] }, 'pecas.0', 'fora_da_lista');
  erro({ lugar: 'confeitaria', pecas: ['brownie', '__proto__'] }, 'pecas.1', 'fora_da_lista');
  erro({ lugar: 'confeitaria', pecas: ['constructor'] }, 'pecas.0', 'fora_da_lista');
  erro({ lugar: 'confeitaria', pecas: ['cachorro'] }, 'pecas.0', 'peca_de_outro_lugar');
  erro({ lugar: 'cozinha', pecas: ['brownie'] }, 'pecas.0', 'peca_de_outro_lugar');
  erro({ lugar: 'confeitaria', pecas: ['brownie', 'brownie'] }, 'pecas.1', 'repetido');
  erro({ lugar: 'confeitaria', pecas: [...CONFEITARIA, 'brownie'] }, 'pecas', 'fora_do_limite');
  erro({ lugar: 'confeitaria', pecas: 'brownie' }, 'pecas', 'tipo');
  erro({ lugar: 'confeitaria', pecas: [7] }, 'pecas.0', 'tipo');
  erro({ lugar: 'confeitaria', pecas: ['<b>brownie</b>'] }, 'pecas.0', 'caractere_proibido');
  erro({ lugar: 'confeitaria', pecas: ['brownie>'] }, 'pecas.0', 'caractere_proibido');
  erro({ lugar: 'confeitaria', pecas: [], desenho: 'M0 0' }, 'desenho', 'campo_desconhecido');
  erro({ lugar: 'confeitaria', pecas: [], svg: '<svg/>' }, 'svg', 'campo_desconhecido');
});

test('validar nunca lança: não-objeto, objeto sem protótipo, getter que lança, Proxy hostil, getter que muda', () => {
  for (const v of [null, undefined, 7, 'confeitaria', true, [], [1], () => 1, Symbol('x')]) {
    const r = P.validar(v);
    assert.equal(r.ok, false, String(typeof v));
  }
  assert.equal(P.validar(Object.create(null)).ok, false);
  const bomba = { lugar: 'confeitaria' };
  Object.defineProperty(bomba, 'pecas', { enumerable: true, get() { throw new Error('boom'); } });
  assert.equal(P.validar(bomba).ok, false);
  const hostil = new Proxy({}, { get() { throw new Error('proxy'); }, ownKeys() { throw new Error('proxy'); }, has() { throw new Error('proxy'); }, getOwnPropertyDescriptor() { throw new Error('proxy'); } });
  assert.equal(P.validar(hostil).ok, false);
  /* o campo é lido UMA vez: o getter que devolve coisa boa na 1ª e ruim na 2ª não passa por boa */
  let n = 0;
  const muda = { lugar: 'confeitaria' };
  Object.defineProperty(muda, 'pecas', { enumerable: true, get() { n++; return n === 1 ? ['brownie'] : ['dragao']; } });
  const r = P.validar(muda);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cena.pecas, ['brownie']);
  assert.equal(n, 1);
  /* herdado não conta */
  const herdado = Object.create({ lugar: 'confeitaria', pecas: [] });
  assert.equal(P.validar(herdado).ok, false);
});

test('as 10 peças estão desenhadas: só traço de caminho, sem acento, dentro da grade de 40 (nada cortado) e todas diferentes', () => {
  const vistos = new Set();
  for (const c of P.PECAS) {
    const tr = P.desenho(c);
    assert.ok(Array.isArray(tr) && tr.length >= 2 && tr.length <= 24, c + ' desenhada');
    assert.ok(Object.isFrozen(tr), c);
    let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
    for (const t of tr) {
      assert.ok(Object.isFrozen(t), c);
      assert.deepEqual(Object.keys(t).sort(), ['ac', 'd'], c);
      assert.match(t.d, SO_CAMINHO, c);
      assert.ok(t.d.length <= 700, c + ': traço longo demais');
      assert.equal(t.ac, false, c + ': o ouro é só do objetivo (a cena decide, não a peça)');
      const b = caixa(t.d);
      x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
    }
    assert.ok(x0 >= 1 && y0 >= 1 && x1 <= 39 && y1 <= 39, `${c} cabe na grade com folga de 1 (caixa ${x0.toFixed(1)},${y0.toFixed(1)} a ${x1.toFixed(1)},${y1.toFixed(1)})`);
    assert.ok(x1 - x0 >= 20 && y1 - y0 >= 14, `${c} tem corpo (${(x1 - x0).toFixed(1)} x ${(y1 - y0).toFixed(1)})`);
    /* a caixa declarada na tabela (usada pela distribuição) cobre o desenho de verdade, sem folga demais (no máximo 1,2 de cada lado) */
    const [dx0, dy0, dx1, dy1] = Object.values(P.TABELA[c].lugares)[0].caixa;
    assert.ok(dx0 <= x0 + 1e-9 && dy0 <= y0 + 1e-9 && dx1 >= x1 - 1e-9 && dy1 >= y1 - 1e-9, c + ': a caixa da tabela cobre o desenho');
    assert.ok(x0 - dx0 <= 1.2 && y0 - dy0 <= 1.2 && dx1 - x1 <= 1.2 && dy1 - y1 <= 1.2, c + ': a caixa da tabela não tem folga demais');
    vistos.add(JSON.stringify(tr));
  }
  assert.equal(vistos.size, 10, 'as 10 são diferentes');
  for (const l of P.LUGARES_NOVOS) {
    const c = P.cenario(l);
    /* o cenário próprio é opcional (a Fase 3 tirou os dois: a bancada vem do código, sob as peças que pousam nela); se houver, é só caminho */
    assert.ok(Array.isArray(c) && c.every(t => SO_CAMINHO.test(t.d) && t.ac === false), l + ' cenário');
    for (const t of c) { const b = caixa(t.d); assert.ok(b.x0 >= 44 && b.x1 <= 316 && b.y0 >= 0 && b.y1 <= 120, l + ' cenário dentro da cena de 320 x 120'); }
  }
  for (const c of ['dragao', '__proto__', 'constructor', null, 7, undefined]) assert.equal(P.desenho(c), null, String(c));
  assert.equal(P.cenario('cozinha'), null);
  assert.equal(P.cenario('__proto__'), null);
});

test('sem desfoque, sombra, filtro, preenchimento nem estilo em lugar nenhum dos arquivos novos', () => {
  for (const a of ARQUIVOS) {
    const src = fonte(a);
    assert.doesNotMatch(src, /blur|filter|shadow|feGaussian|drop-shadow|\bfill\b|style|innerHTML|opacity|stroke-width/i, a);
  }
});

test('registrar: tudo ou nada, uma vez só por lugar; caminho com texto, código de outro lugar ou lugar velho não registram', () => {
  /* um módulo NOVO (cache limpo): o registro do teste acima não vale aqui */
  const caminho = require.resolve('../../js/cena-pecas.js');
  const guardado = require.cache[caminho];
  delete require.cache[caminho];
  const N = require('../../js/cena-pecas.js');
  require.cache[caminho] = guardado;
  assert.equal(N.desenho('cachorro'), null, 'antes de registrar, nada');
  assert.equal(N.cenario('consultorio_vet'), null);
  assert.equal(N.compor('consultorio_vet', ['cachorro']), null);
  const ok = [{ d: 'M2 2L30 30' }, { d: 'M2 30L30 2', ac: false }];
  assert.equal(N.registrar('cozinha', { pecas: { cachorro: ok } }), 0, 'lugar de hoje');
  assert.equal(N.registrar('consultorio_vet', { pecas: { brownie: ok } }), 0, 'peça de outro lugar');
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: [{ d: 'M2 2L<script>' }] } }), 0, 'caminho com texto');
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: ok, gato: [{ d: 'M2 2 L 3 3 url(x)' }] } }), 0, 'uma ruim derruba todas');
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: [] } }), 0, 'peça sem traço');
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: [{ d: 'M2 2L30 30', ac: true }] } }), 0, 'peça não carrega ouro');
  assert.equal(N.registrar('consultorio_vet', null), 0);
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: { length: 2 } } }), 0);
  assert.equal(N.desenho('cachorro'), null, 'nada ficou pela metade');
  assert.equal(N.registrar('consultorio_vet', { cenario: [{ d: 'M60 104H300' }], pecas: { cachorro: ok, gato: ok } }), 2);
  assert.ok(Object.isFrozen(N.desenho('cachorro')) && Object.isFrozen(N.desenho('cachorro')[0]));
  assert.deepEqual(N.desenho('cachorro').map(t => t.d), ['M2 2L30 30', 'M2 30L30 2']);
  assert.equal(N.registrar('consultorio_vet', { pecas: { cachorro: [{ d: 'M0 0L9 9' }] } }), 0, 'registrado uma vez; o 2º não troca o desenho');
  assert.equal(N.desenho('cachorro')[0].d, 'M2 2L30 30');
  /* a tabela de entrada, mexida depois, não muda o que ficou guardado */
  const tabela = { pecas: { brownie: [{ d: 'M2 2L30 30' }] } };
  assert.equal(N.registrar('confeitaria', tabela), 1);
  tabela.pecas.brownie[0].d = 'M0 0'; tabela.pecas.brownie.push({ d: 'M1 1' });
  assert.deepEqual(N.desenho('brownie').map(t => t.d), ['M2 2L30 30']);
  /* nunca lança */
  const bomba = {}; Object.defineProperty(bomba, 'pecas', { enumerable: true, get() { throw new Error('boom'); } });
  assert.equal(N.registrar('confeitaria', bomba), 0);
});

test('compor: as peças pedidas (e a bancada, quando há peça nela), no formato de js/cena-tracos.js; ordem de entrada crescente; congelado; inválido não desenha', () => {
  const d = P.compor('consultorio_vet', ['cachorro', 'gato', 'mesa_exame']);
  assert.equal(d.viewBox, '0 0 320 120');
  assert.equal(d.base, 'consultorio');
  assert.ok(Object.isFrozen(d) && Object.isFrozen(d.grupos));
  assert.deepEqual(d.grupos.map(g => g.papel), ['peca', 'peca', 'peca'], 'o consultório não tem cenário próprio');
  assert.deepEqual(d.grupos.map(g => g.ordem), [0, 1, 2]);
  assert.deepEqual(P.compor('confeitaria', ['brownie', 'forno']).grupos.map(g => g.papel), ['movel', 'peca', 'peca'], 'a bancada vem antes, só com peça pousada nela');
  for (const g of d.grupos) {
    for (const k of ['x', 'y', 'escala', 'ordem']) assert.ok(typeof g[k] === 'number' && isFinite(g[k]), k);
    assert.ok(g.escala > 0 && Object.isFrozen(g) && Object.isFrozen(g.tracos));
    for (const t of g.tracos) assert.match(t.d, SO_CAMINHO);
  }
  assert.deepEqual(d.grupos[0].tracos, P.desenho('cachorro'));
  assert.equal(P.compor('confeitaria', []).grupos.length, 0, 'sem peça: nada a desenhar');
  assert.equal(P.compor('confeitaria', ['brownie']).base, 'cozinha');
  assert.deepEqual(JSON.stringify(P.compor('confeitaria', CONFEITARIA)), JSON.stringify(P.compor('confeitaria', CONFEITARIA)), 'determinístico');
  for (const ruim of [null, undefined, 'x', [], ['brownie'], { lugar: 'castelo' }]) assert.equal(P.compor(ruim, ['brownie']), null, String(ruim));
  assert.equal(P.compor('confeitaria', ['cachorro']), null, 'peça de outro lugar');
  assert.equal(P.compor('confeitaria', ['brownie', 'brownie']), null);
  assert.equal(P.compor('cozinha', []), null, 'lugar de hoje: a cena de hoje desenha, não este');
  /* as peças não se sobrepõem no cenário: caixas na cena de 320 x 120 não se cruzam (as 5 de cada lugar) */
  for (const [l, lista] of [['consultorio_vet', VET], ['confeitaria', CONFEITARIA]]) {
    const caixas = P.compor(l, lista).grupos.filter(g => g.papel === 'peca').map(g => {
      let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
      for (const t of g.tracos) { const b = caixa(t.d); x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
      return { x0: g.x + x0 * g.escala, x1: g.x + x1 * g.escala, y0: g.y + y0 * g.escala, y1: g.y + y1 * g.escala };
    });
    for (const c of caixas) assert.ok(c.x0 >= 156 && c.x1 <= 301 && c.y0 >= 24 && c.y1 <= 106, l + ' dentro da sala: ' + JSON.stringify(c));
    for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) {
      const a = caixas[i], b = caixas[j];
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${l}: peças ${i} e ${j} se cruzam ${JSON.stringify([a, b])}`);
    }
  }
});

test('js/cena-desenho.js desenha o grupo "peca" (acréscimo; o que existia fica igual): classe própria, um path por traço, nenhum texto', () => {
  const doc = criarDoc();
  const alvo = doc.createElement('div');
  const svg = Desenho.desenhar(doc, alvo, P.compor('confeitaria', ['brownie', 'colher', 'forno']));
  assert.equal(svg.tagName, 'svg');
  assert.equal(svg.querySelectorAll('.cena__peca').length, 3);
  assert.equal(svg.querySelectorAll('.cena__movel').length, 1, 'a bancada entra como móvel');
  const total = P.compor('confeitaria', ['brownie', 'colher', 'forno']).grupos.reduce((s, g) => s + g.tracos.length, 0);
  assert.equal(svg.querySelectorAll('path').length, total);
  assert.equal(svg.querySelectorAll('.cena__ac').length, 0);
  /* papel desconhecido continua ignorado */
  const sem = Desenho.desenhar(doc, doc.createElement('div'), { grupos: [{ papel: 'dragao', ordem: 0, x: 0, y: 0, escala: 1, tracos: [{ d: 'M0 0L9 9', ac: false }] }] });
  assert.equal(sem.querySelectorAll('path').length, 0);
});

test('a fonte é ES5, sem DOM; o catálogo e o dicionário NÃO estão em nenhuma página nem no carregador da cena de produção', () => {
  for (const a of ARQUIVOS) assert.ok(!/\blet\b|\bconst\b|=>|`|document\.|\bclass\b/.test(fonte(a)), a);
  for (const p of fs.readdirSync(new URL('../../', import.meta.url)).filter(n => n.endsWith('.html'))) {
    assert.ok(!/cena-pecas/.test(fonte(p)), p);
  }
  /* Fase 3: a tela do orçamento baixa o catálogo, o dicionário e o arquivo do lugar sob demanda (docs/testes/cena-pecas-tela.test.mjs); o carregador do mini, não */
  assert.ok(!/cena-pecas/.test(fonte('js/mini-cenas.js')), 'o carregador do mini não baixa o catálogo: quem monta o Zero passa o lugar e as peças');
});
