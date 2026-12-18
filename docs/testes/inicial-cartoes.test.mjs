/* OS TRÊS CARTÕES VIVOS DA INÍCIO (Sites, Atendente e Orçamento; o dono escolheu os três, plano das animações r10).
   Textos e desenho: a prévia r10 aprovada. O Atendente aparece como produto em teste, sem botão de compra (dono, 03/12).
   Aqui: o contrato do HTML, do CSS e as duas regras do motor que a página trouxe (um mini só na tela). A prova de que o
   desenho se parece com a prévia é no navegador (capturas no PR).  Roda junto do giro.test.mjs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { no, marcado, cartao, carregado } from './mini-cenas-pagina.mjs';

const RAIZ = new URL('../../', import.meta.url);
const ler = (f) => fs.readFileSync(new URL(f, RAIZ), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const inicio = () => semComentarios(ler('index.html'));
const secao = () => inicio().match(/<section[^>]*id="frentes"[\s\S]*?<\/section>/)[0];
const palcos = () => secao().split(/(?=<div[^>]*data-mini-cenas="palco")/).slice(1);
const cartoes = (html) => [...html.matchAll(/<article[^>]*data-cena="(\w+)"[\s\S]*?<\/article>/g)].map((m) => ({ tipo: m[1], html: m[0] }));
const doTipo = (tipo) => cartoes(secao()).find((c) => c.tipo === tipo).html;
const visivel = (html) => html.replace(/<span[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

test('dois palcos: nunca mais de 2 cartões num palco, e o do orçamento é o primeiro do palco dos passos', () => {
  const [um, dois, resto] = palcos();
  assert.ok(um && dois && !resto, 'são dois palcos');
  assert.deepEqual(cartoes(um).map((c) => c.tipo), ['site', 'conversa']);
  assert.deepEqual(cartoes(dois).map((c) => c.tipo), ['medida']);
  assert.match(dois, /data-mini-passos/);
  assert.doesNotMatch(um, /data-mini-passos/);
});

test('marcação que o motor espera em cada cartão: o lugar do desenho, as ações (filho direto) e o botão', () => {
  for (const { tipo, html } of cartoes(secao())) {
    assert.match(html, /<div class="vivo-cartao__vaga" data-mini-vaga><\/div>\s*<div class="vivo-cartao__acoes" data-mini-acoes>/, tipo + ': o lugar e as ações, um logo depois do outro');
    assert.equal((html.match(/data-mini-botao/g) || []).length, 1, tipo);
    assert.doesNotMatch(html, /btn--primary|btn--ghost|class="btn/, tipo + ': o js/mini-docas.js agarraria o botão');
  }
  assert.match(doTipo('conversa'), /data-mini-botao="vazado"/);
  assert.doesNotMatch(doTipo('site') + doTipo('medida'), /data-mini-botao="vazado"/);
});

test('textos: os da prévia r10, palavra por palavra', () => {
  assert.equal(visivel(doTipo('site')), 'Sites Fácil de ler no celular do seu cliente. Institucional Landing page Com a sua marca e o seu endereço. Quero o meu site Ver sites');
  assert.equal(visivel(doTipo('conversa')), 'Atendente de IA no seu site Seu site respondendo a qualquer hora. Estamos preparando o teste no nosso próprio site Seu cliente tira dúvidas sem esperar por você. O atendente usa as informações do seu negócio e chama você quando precisa de uma pessoa. Como funciona');
  assert.equal(visivel(doTipo('medida')), 'Conte o que você precisa Uma conversa. Começar');
  const passos = secao().match(/<ol[^>]*data-mini-passos[^>]*>[\s\S]*?<\/ol>/)[0];
  assert.deepEqual([...passos.matchAll(/<li>[\s\S]*?<\/li>/g)].map((m) => visivel(m[0].replace(/<b>\d+<\/b>/, ''))),
    ['As partes do site saem do Mini.', 'O prazo entra no calendário.', 'Tudo vira o resumo do seu site.']);
});

test('destinos: o atendente só explica (sem compra, sem orçamento, sem recado) e não há preço', () => {
  const destinos = (html) => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(destinos(doTipo('site')), ['/orcamento', '/sites']);
  assert.deepEqual(destinos(doTipo('conversa')), ['/automacao']);
  assert.deepEqual(destinos(doTipo('medida')), ['/orcamento']);
  assert.doesNotMatch(doTipo('conversa'), /data-recado|Quero|contratar/i);
  assert.doesNotMatch(secao(), /R\$|mensalidade|preço/i);
});

test('desligar: o botão curto perto dos cartões é o mesmo interruptor do site (js/pagina.js), com o mesmo texto', () => {
  assert.match(secao(), /<button type="button" class="vivo-mov" data-movimento aria-pressed="false" hidden>Reduzir movimento<\/button>/);
  assert.ok(!palcos()[1].split('</article>')[0].includes('data-movimento'), 'fora do cartão (o cartão inteiro é um link)');
  assert.match(semComentarios(ler('js/pagina.js')), /querySelectorAll\('\[data-movimento\], \.footer__motion'\)/);
});

test('carga: só o carregador entra, depois do core; o lugar do desenho é reservado antes da 1ª pintura', () => {
  const h = inicio();
  assert.match(h, /<script src="js\/core\.js" defer><\/script>[\s\S]*<script src="js\/mini-cenas\.js" defer><\/script>/);
  assert.match(h, /<script src="js\/ancoras\.js"[^>]*\bdata-cenas\b[^>]*><\/script>/);
  assert.match(h, /<link rel="stylesheet" href="css\/mini-cenas\.css" \/>/);
  assert.doesNotMatch(secao(), /\sstyle=/);
  assert.match(semComentarios(ler('css/mini-cenas.css')), /html\.com-cenas \.vivo-cartao__vaga \{ height: 150px; \}/);
});

test('cabeça: reserva o lugar só em quem consegue desenhar e na página que pede; sem o carregador no load, devolve', () => {
  const rodar = ({ pede = true, capaz = true, carregou = true } = {}) => {
    const classes = new Set(), aoCarregar = [];
    const w = {
      location: { pathname: '/', hash: '', search: '' }, URLSearchParams, JSON, Date, Math,
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, localStorage: { getItem: () => null },
      matchMedia: () => ({ matches: false }), setTimeout() {}, clearTimeout() {},
      addEventListener: (ev, f) => { if (ev === 'load') aoCarregar.push(f); },
      document: {
        documentElement: { classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), contains: (c) => classes.has(c) } },
        currentScript: { hasAttribute: (a) => pede && a === 'data-cenas', getAttribute: () => null }, querySelector: () => null
      }
    };
    if (capaz) Object.assign(w, { requestAnimationFrame() {}, IntersectionObserver() {}, CanvasRenderingContext2D() {}, Element: { prototype: { closest() {} } } });
    w.window = w;
    vm.createContext(w);
    vm.runInContext(ler('js/ancoras.js'), w);
    const antes = classes.has('com-cenas');
    if (carregou) { w.BEYON = {}; w.BZMiniCenasCarga = {}; }
    aoCarregar.forEach((f) => f());
    return [antes, classes.has('com-cenas')];
  };
  assert.deepEqual(rodar(), [true, true]);
  assert.deepEqual(rodar({ pede: false }), [false, false]);
  assert.deepEqual(rodar({ capaz: false }), [false, false]);
  assert.deepEqual(rodar({ carregou: false }), [true, false]);
});

test('css: as peças do motor, sem desfoque nem sombra, e movimento contínuo só por transform (regra 1 do site)', () => {
  const css = semComentarios(ler('css/mini-cenas.css'));
  for (const peca of ['.mini-cenas__camada', '.mini-cenas__alvo', '.vivo-cartao.is-aceso', '.is-espera', '.vivo-passos li.is-aqui', '.vivo-passos li.is-feito', '.sem-mini-cenas'])
    assert.ok(css.includes(peca), 'falta ' + peca);
  assert.doesNotMatch(css, /blur|box-shadow|text-shadow|drop-shadow|backdrop|filter:/);
  const quadros = [...css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(quadros.length >= 1, 'a luz que circula na borda');
  for (const q of quadros) for (const [, corpo] of q[1].matchAll(/\{([^{}]*)\}/g))
    for (const dec of corpo.split(';').map((d) => d.trim()).filter(Boolean)) assert.match(dec, /^(transform|opacity):/, 'quadro-chave fora do compositor: ' + dec);
  assert.doesNotMatch(css, /@property/);
});

/* ---------- um mini só na tela ---------- */
function palcoDe(tipo, y) {
  return marcado(no('div', 'vivo', [0, y, 390, 420], [cartao(tipo, y, false)]), 'data-mini-cenas', 'palco');
}
const miniDe = (palco) => palco.children.filter((c) => c.tagName === 'canvas' && c.style.width === '160px')[0];
const aVista = (...ps) => ps.filter((p) => miniDe(p).style.visibility !== 'hidden');
const acesos = (...ps) => ps.flatMap((p) => p.querySelectorAll('.cartao')).filter((a) => a.classList.contains('is-aceso'));

test('um mini só: com os dois palcos na tela do celular, só um mostra o mini e só um cartão abre', () => {
  const m = carregado('palco');
  const cima = palcoDe('site', 0), baixo = palcoDe('medida', 420);
  m.w.BZMiniCenas.montar(cima);
  m.w.BZMiniCenas.montar(baixo);
  m.verTudo();
  m.quadros(6);
  assert.equal(aVista(cima, baixo).length, 1, 'dois minis na tela');
  assert.equal(acesos(cima, baixo).length, 1, 'dois cartões abertos ao mesmo tempo');
  assert.equal(aVista(cima, baixo)[0], cima, 'o mais perto de onde se lê');
  /* quem toca o outro cartão leva o mini para lá */
  baixo.querySelector('.cartao').disparar('click');
  m.quadros(6);
  assert.deepEqual(aVista(cima, baixo), [baixo]);
  assert.deepEqual(acesos(cima, baixo), [baixo.querySelector('.cartao')]);
  assert.deepEqual(m.avisos, []);
});

test('um mini só: o palco avisa o site quando está à vista e quando sai (o mini da página se recolhe)', () => {
  const m = carregado('palco');
  const avisosTela = [];
  m.B.emit = (ev, v) => { if (ev === 'mini-cenas:na-tela') avisosTela.push(v); };
  const um = palcoDe('site', 0), dois = palcoDe('medida', 420);
  m.w.BZMiniCenas.montar(um);
  m.w.BZMiniCenas.montar(dois);
  const ver = (i, sim) => m.observados[i].cb([{ target: m.observados[i].alvos[0], isIntersecting: sim }]);
  ver(0, true); ver(1, true); ver(0, false);
  assert.deepEqual(avisosTela, [true], 'um aviso por mudança, enquanto sobrar um palco à vista');
  ver(1, false);
  assert.deepEqual(avisosTela, [true, false]);
});

test('um mini só: o js/mini.js ouve o aviso e sai de cena', () => {
  const js = semComentarios(ler('js/mini.js'));
  assert.match(js, /B\.on\('mini-cenas:na-tela', function \(sim\) \{ nosCartoes = !!sim; \}\);/);
  assert.match(js, /if \(nosCartoes\) alvoVis = 0;/);
});

/* ---------- achados da revisão técnica independente ---------- */
import { semCartaoDoAtendente } from './cartao-atendente.mjs';

test('revisão 1: a barra fixa do celular sai de cima dos cartões vivos (a região inteira, como antes nos cartões antigos)', () => {
  const js = semComentarios(ler('js/pagina.js'));
  assert.match(js, /querySelectorAll\('\.servicos, \.vivos'\)/);
  assert.match(js, /s\.querySelector\('\.servico--peca, \.vivo-cartao'\)/);
  assert.ok(secao().includes('class="vivos reveal"'), 'a região que a barra observa');
});

test('revisão 2: se o motor desliga, um palco que monta depois não fica congelado nem esconde o mini da página', () => {
  const m = carregado('palco');
  const um = palcoDe('site', 0), dois = palcoDe('medida', 420);
  m.w.BZMiniCenas.montar(um);
  m.verTudo();
  m.subs[0].f(null);   /* o quadro quebra */
  assert.equal(m.subs.length, 0, 'o laço saiu');
  assert.ok(um.classList.contains('sem-mini-cenas'));
  assert.throws(() => m.w.BZMiniCenas.montar(dois), 'o carregador devolve o lugar do que monta depois');
  assert.equal(dois.querySelectorAll('canvas').length, 0);
});

test('revisão 3: menos movimento no meio da cena não deixa os passos meio acesos', () => {
  const m = carregado('palco');
  const passos = marcado(no('ol', '', [0, 0, 0, 0], [no('li'), no('li'), no('li')]), 'data-mini-passos');
  const el = marcado(no('div', 'vivo', [0, 0, 390, 520], [cartao('medida', 0, false), passos]), 'data-mini-cenas', 'palco');
  m.w.BZMiniCenas.montar(el);
  m.verTudo();
  m.quadros(1.5);
  assert.ok(passos.children.some((li) => li.classList.contains('is-aqui') || li.classList.contains('is-feito')), 'os passos andaram');
  m.B.reduced = true;
  m.emitir('reduzir', true);
  /* o mesmo estado de quem abre a página já com menos movimento: nenhum passo aceso nem meio feito */
  assert.ok(!passos.children.some((li) => li.classList.contains('is-aqui') || li.classList.contains('is-feito')));
});

test('revisão 4: um palco em espera na tela larga não segura o laço acordado', () => {
  assert.match(semComentarios(ler('js/mini-cenas-laco.js')), /c\.visivel && !c\.emEspera && c\.esperando\(\)/);
});

test('revisão 7: a exceção do cartão do atendente só vale para o texto e o destino exatos, sem atributo que fale por fora', () => {
  const card = inicio().match(/<article class="vivo-cartao" data-cena="conversa"[\s\S]*?<\/article>/)[0];
  assert.equal(semCartaoDoAtendente('a' + card + 'b'), 'ab', 'o cartão aprovado sai da varredura');
  const piores = [
    card.replace('<article ', '<article data-rotulo="Contrate o atendente por R$ 99" '),
    card.replace('<h3 ', '<h3 aria-label="Contrate" '),
    card.replace('<h3 ', '<h3 title="Compre" '),
    card.replace('<h3 ', '<h3/aria-label="Contrate" '),   /* a barra também separa atributos no HTML */
    card.replace('data-seta="direita"', 'data-seta="Contrate"'),
    card.replace('</article>', '<img alt="Compre agora" src="x.png"></article>'),
    card.replace('href="/automacao"', "href='/orcamento'"),
    card.replace('</article>', '<button type="button">Contratar</button></article>'),
    card.replace('Como funciona', 'Contratar'),
    card.replace('</article>', '<a href="/orcamento">x</a></article>')
  ];
  for (const p of piores) assert.equal(semCartaoDoAtendente(p), p, 'a exceção não pode cobrir: ' + p.slice(0, 80));
  assert.match(semComentarios(ler('docs/testes/oferta-caminhos.test.mjs')), /f === 'index\.html' \? semCartaoDoAtendente/);
});

test('revisão 8: os três passos vêm depois do cartão do orçamento (quem lê em voz alta não os ouve dentro do atendente)', () => {
  const s = secao();
  assert.ok(s.indexOf('class="vivo-passos"') > s.indexOf('data-cena="medida"'));
});

test('revisão 9: cada botão "Mexer no desenho" aponta para o título do seu cartão', () => {
  const m = carregado('palco');
  const el = palcoDe('site', 0);
  const art = el.querySelector('article');
  const t = no('h3', '', [0, 0, 100, 20]); t.setAttribute('id', 'titulo-x');
  art.insertBefore(t, art.children[0]);
  m.w.BZMiniCenas.montar(el);
  const alvo = el.querySelector('.mini-cenas__alvo');
  assert.equal(alvo.getAttribute('aria-describedby'), 'titulo-x');
});

/* DONO, 18/12/2026: nenhuma promessa de número de perguntas nem de tempo curto para ENTENDER a empresa, em lugar nenhum
   (a conversa tem as perguntas e o tempo que forem necessários). Prazos em dias úteis e o tempo de GERAR os modelos ficam. */
test('nenhuma página pública nem o prompt do consultor promete número de perguntas ou tempo curto para entender a empresa', () => {
  const PROMESSA = /(?<![\p{L}])(?:duas?|tr[eê]s|quatro|cinco|seis|poucas|algumas|\d+)(?:&nbsp;|\s)+perguntas?(?![\p{L}])(?!\s+abertas)|(?:leva|levam|em|s[oó]|apenas)\s+(?:uns\s+|umas\s+)?(?:\d+|um|dois|tr[eê]s|cinco)\s+(?:minutos?|min)\b|bastam\s+perguntas|perguntas\s+bastam/iu;
  for (const f of ['index.html', 'sites.html', 'automacao.html', 'orcamento.html', 'api/_vendas/consultor.mjs', 'docs/zero/prompt-efetivo.txt']) {
    const achou = semComentarios(ler(f)).match(PROMESSA);
    assert.equal(achou, null, f + ' promete: ' + (achou && achou[0]));
  }
});
