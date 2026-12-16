/* AS CENAS DO MINI (prévia r10, aprovada pelo dono): o motor mora em js/mini-cenas-*.js e só é baixado pelo carregador
   js/mini-cenas.js quando a seção chega perto da tela. Os módulos rodam DE VERDADE num vm, com um DOM e um canvas de
   mentira: carregam na ordem do carregador, tocam as três cenas dos cartões e o Zero trabalhando do começo ao fim, e
   param num quadro completo com menos movimento. O que o canvas de mentira não vê (o desenho em si) se confere no
   navegador, quadro a quadro contra a prévia. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { no, palcoDeMentira, mundo, gruposDoCarregador, carregado } from './mini-cenas-pagina.mjs';

const RAIZ = new URL('../../', import.meta.url);
const ler = (arquivo) => fs.readFileSync(new URL(arquivo, RAIZ), 'utf8');
const existe = (arquivo) => fs.existsSync(new URL(arquivo, RAIZ));
const modulos = () => fs.readdirSync(new URL('js/', RAIZ)).filter((a) => /^mini-cenas-[a-z]+\.js$/.test(a)).sort();
const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');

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
  assert.ok(Buffer.byteLength(ler('js/mini-cenas.js')) < 5200, 'o carregador cresceu: ele é o único que pode entrar na abertura (15/12: +2 KB do adiantar, que carrega o motor no ocioso)');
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

/* o ADIANTAR (15/12): depois da carga, no ocioso, o motor carrega arquivo por arquivo; montar() segue esperando a seção */
function comAdiantar({ falhaEm = -1, rede = undefined, comIdle = false } = {}) {
  const m = mundo();
  const alvo = no('div', '', [0, 3000, 390, 900]);
  alvo.setAttribute('data-mini-cenas', 'palco');
  m.w.document.querySelectorAll = (s) => (s === '[data-mini-cenas]' ? [alvo] : []);
  const agenda = [];
  m.w.setTimeout = (f, ms) => { agenda.push({ f, ms }); return agenda.length; };
  if (rede) m.w.navigator = { connection: rede };
  if (comIdle) m.w.requestIdleCallback = (f) => agenda.push({ f, ms: 0 });
  m.rodar('js/mini-cenas.js');
  const passo = () => { const a = agenda.shift(); if (a) a.f(); return !!a; };
  return { m, alvo, agenda, passo };
}

test('adiantar: no ocioso carrega o grupo inteiro, um arquivo por vez e na ordem, sem montar nada', () => {
  const { m, passo } = comAdiantar();
  const lista = gruposDoCarregador().palco;
  assert.equal(m.scripts.length, 0, 'nada antes do ocioso');
  passo();
  for (let i = 0; i < lista.length; i++) {
    assert.equal(m.scripts.length, i + 1, 'um por vez');
    assert.equal(m.scripts[i].src, lista[i], 'na ordem do grupo');
    m.scripts[i].onload();
    passo();
  }
  assert.equal(m.scripts.length, lista.length);
});

test('adiantar: sem requestIdleCallback (Safari) a espera entre arquivos é curta, só a 1ª é de 3 s', () => {
  const { m, agenda } = comAdiantar();
  assert.equal(agenda[0].ms, 3000);
  agenda.shift().f();
  m.scripts[0].onload();
  assert.equal(agenda[0].ms, 400);
});

test('adiantar: um arquivo que falha para o resto do grupo (o dependente quebraria) e a seção tenta de novo ao chegar', () => {
  const { m, alvo, passo } = comAdiantar();
  const lista = gruposDoCarregador().palco;
  passo();
  m.scripts[0].onerror();
  assert.equal(passo(), false, 'nada mais agendado depois da falha');
  assert.equal(m.scripts.length, 1, 'o 2º arquivo não foi pedido');
  const [io] = m.observados;
  io.cb([{ target: alvo, isIntersecting: true }]);
  assert.equal(m.scripts.length, 2, 'a seção pede de novo');
  assert.equal(m.scripts[1].src, lista[0]);
});

test('adiantar: com economia de dados ou 2G não baixa nada antes de a seção chegar', () => {
  for (const rede of [{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }]) {
    const { m, passo } = comAdiantar({ rede });
    passo();
    assert.equal(m.scripts.length, 0, JSON.stringify(rede));
  }
});
