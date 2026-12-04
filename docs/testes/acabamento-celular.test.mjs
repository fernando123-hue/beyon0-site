/* ACABAMENTO NO CELULAR (conferência de produção de 03/12 para 04/12: achados M1, M2, M3, M5, as quebras de linha fora do sentido e
   os vãos desiguais). Contrato estático do que prende cada conserto; a prova no navegador (320, 360, 390, 768 e 1280) vai no PR.
   Nenhuma palavra visível mudou: só onde a linha quebra, o espaçamento e a descrição da imagem de compartilhamento.
   node --test docs/testes/acabamento-celular.test.mjs   (roda junto do giro.test.mjs) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const RAIZ = new URL('../../', import.meta.url);
const ler = f => fs.readFileSync(new URL(f, RAIZ), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = h => h.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const base = () => semComentarios(ler('css/base.css'));

test('M1 e giro: o h1 longo encolhe com a tela até 320 (a frase mais larga cabe numa linha)', () => {
  assert.match(base(), /\.hero--longo h1 \{ font-size: clamp\(1\.875rem, 9\.4vw, 3rem\);/);
});

test('M2 e M3: item do menu do celular em 2 linhas respira como os outros; a 320 "Atendente de IA" cabe numa linha', () => {
  const css = base();
  assert.match(css, /html\.tem-menu \.nav__links a:not\(\.btn\) \{[^}]*min-height: 64px; padding-block: \.75rem; \}/);
  assert.match(css, /@media \(max-width: 339px\) \{\s*html\.tem-menu \.nav__links a:not\(\.btn\) \{ font-size: 1\.9rem; \}/);
});

test('menu curto (/automacao, um ou dois itens): o botão vem logo depois deles, sem o vão até o pé da tela', () => {
  assert.match(base(), /html\.tem-menu \.nav__links a:not\(\.btn\):nth-child\(-n\+2\) \+ \.btn \{ margin-top: 1\.6rem; \}/);
});

test('quebras por faixa: as classes existem, nascem escondidas e a regra do computador continua valendo', () => {
  const css = base();
  assert.match(css, /\.br-xs, \.br-s, \.br-m, \.br-l \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 384\.98px\) \{ \.br-xs \{ display: inline; \} \}/);
  assert.match(css, /@media \(min-width: 385px\) and \(max-width: 539\.98px\) \{ \.br-s \{ display: inline; \} \}/);   /* (de 540 em diante o equilíbrio de linhas já quebra bem: "quem procura / o seu negócio") */
  assert.match(css, /@media \(min-width: 621px\) and \(max-width: 980px\) \{ \.br-m \{ display: inline; \} \}/);
  assert.ok(css.indexOf('.br-xs, .br-s, .br-m, .br-l { display: none; }') < css.indexOf('.br-l { display: inline; }'), 'a regra que mostra a .br-l vem depois da que esconde');
  assert.match(css, /\.junto \{ display: inline-block; \}/);
});

test('início: os h2 de Serviços e Como funciona quebram por sentido', () => {
  const h = semComentarios(ler('index.html'));
  assert.match(h, /<h2 id="frentes-titulo">Um site para<br class="br-xs br-l" \/> quem<br class="br-s" \/> procura<br class="br-xs br-m br-l" \/> o seu negócio<br class="br-xs br-s br-l" \/> virar cliente\.<\/h2>/);
  assert.match(h, /<h2 id="metodo-titulo">Primeiro entendemos <span class="junto">o problema\.<\/span><br \/> Depois construímos\.<\/h2>/);
});

test('início: o h2 de Garantias não termina linha em "que" nem em "em" na tela estreita (a letra de 28 px mudava o equilíbrio a 347 a 359)', () => {
  const h = semComentarios(ler('index.html'));
  assert.match(h, /<h2 id="garantias-titulo">Compromissos<br class="br-xs" \/> que valem<br class="br-xs" \/> em todo projeto\.<\/h2>/);
});

test('título animado: a quebra escondida sai como comentário, não como <span> (com o <span> duas linhas subiam num bloco só)', () => {
  const js = semComentarios(ler('js/anima.js'));
  assert.match(js, /br\.parentNode\.replaceChild\(document\.createComment\('br:' \+ br\.className\), br\)/);
  assert.match(js, /createTreeWalker\(el, NodeFilter\.SHOW_COMMENT\)/, 'ao voltar, o comentário vira <br> de novo');
  assert.doesNotMatch(js, /data-br/);
});

test('sites: fecho, pergunta do domínio e linha de cima quebram por sentido', () => {
  const h = semComentarios(ler('sites.html'));
  assert.match(h, /<h2 id="contato-titulo">Me conte<br \/> o que seu site<br \/> precisa <em data-palavras="resolver\|mostrar\|vender">resolver<\/em>\.<\/h2>/);
  assert.match(h, /<span class="qa__q">Domínio e hospedagem:<br \/> quanto custa por&nbsp;mês e&nbsp;quem&nbsp;paga\?<\/span>/);   /* ("por mês" junto: o equilíbrio de linhas separava os dois a 375 e 390) */
  assert.match(h, /<span>Criação de sites<span class="hero__sep"> · <\/span>institucional e landing page<\/span>/);
  assert.match(base(), /\.hero__sep \{ display: block; height: 0; overflow: hidden; \}/);
});

test('sites: "Quatro passos," fica na primeira linha e "e você acompanha todos" não se parte fora do sentido', () => {
  const h = semComentarios(ler('sites.html'));
  assert.match(h, /<h2 id="metodo-titulo">Quatro passos,<br \/> e você<br class="br-xs br-s br-l" \/> acompanha todos\.<\/h2>/);   /* (com <br>: o espaço fixo e o .junto desfaziam a animação do título) */
});

test('o título do fecho de /sites encolhe com a tela abaixo de 375 ("o que seu site / precisa resolver" sem palavra solta a mais)', () => {
  assert.match(semComentarios(ler('css/componentes.css')), /@media \(max-width: 375px\) \{ #contato-titulo \{ font-size: 11\.2vw; \} \}/);   /* (só ali: acima disso a fonte grande do aparelho continua valendo) */
});

test('o fecho do início não encolhe junto: a regra é só do título de /sites (a letra menor não mudava linha nenhuma ali)', () => {
  assert.doesNotMatch(semComentarios(ler('css/componentes.css')), /\.conversa h2 \{ font-size: 11\.2vw/);
  assert.doesNotMatch(ler('index.html'), /id="contato-titulo"/);
});

test('tela estreita: o título de seção continua menor que o h1, e abaixo de 360 desce para 28 px', () => {
  const css = base(), tokens = semComentarios(ler('css/tokens.css'));
  const regra = css.match(/@media \(max-width: 359px\) \{ \.section__head h2 \{ font-size: ([\d.]+)rem; \} \}/);
  assert.ok(regra, 'css/base.css: falta o degrau do h2 de seção abaixo de 360');
  assert.equal(regra[1], '1.75');
  const h1 = css.match(/\.hero--longo h1 \{ font-size: clamp\(([\d.]+)rem, ([\d.]+)vw, ([\d.]+)rem\);/).slice(1).map(Number);
  const h2 = tokens.match(/--fs-h2: clamp\(([\d.]+)rem, ([\d.]+)rem \+ ([\d.]+)vw, ([\d.]+)rem\);/).slice(1).map(Number);
  const prende = (min, v, max) => Math.min(Math.max(v, min), max);
  for (const w of [320, 330, 340, 359, 360, 375, 390, 412, 540, 620]) {
    const tituloDaPagina = prende(h1[0] * 16, h1[1] * w / 100, h1[2] * 16);
    const tituloDeSecao = w <= 359 ? Number(regra[1]) * 16 : prende(h2[0] * 16, h2[1] * 16 + h2[2] * w / 100, h2[3] * 16);
    assert.ok(tituloDeSecao < tituloDaPagina, `a ${w}: h2 ${tituloDeSecao} px contra h1 ${tituloDaPagina} px`);
  }
});

test('linha de cima de /sites: só se divide abaixo de 412; dali para cima cabe numa linha, com o "·"', () => {
  const css = base();
  assert.match(css, /@media \(max-width: 411\.98px\) \{ \.hero__sep \{/);
  assert.equal(css.match(/\.hero__sep \{/g).length, 1, 'uma regra só para o separador');
});

test('sites, exemplo: "com você", "a um toque" e "seu horário" não se partem; o texto é o mesmo', () => {
  const js = ler('js/peca-sites.js');
  const bloco = js.match(/var INSEPARAVEIS = \[[^\n]*\];[\s\S]*?function juntar\(s\) \{[\s\S]*?\n  \}/);
  assert.ok(bloco, 'js/peca-sites.js: juntar() sumiu');
  const juntar = vm.runInNewContext(bloco[0] + '\njuntar;');
  const casos = {
    ': o cliente encontra, entende e fala com você.': ': o cliente encontra, entende e fala com\u00a0você.',
    'fala com você': 'fala com\u00a0você',
    ': o serviço certo e o orçamento a um toque.': ': o serviço certo e\u00a0o\u00a0orçamento a\u00a0um\u00a0toque.',
    ': peça seu horário pelo celular.': ': peça seu\u00a0horário pelo celular.',
    ': o que você procura, a um clique.': ': o que você procura, a\u00a0um\u00a0clique.',
    ': associe-se sem sair de casa.': ': associe-se sem sair de\u00a0casa.',
    'Studio Aurora': 'Studio Aurora'
  };
  for (const [entra, sai] of Object.entries(casos)) assert.equal(juntar(entra), sai);
  assert.match(js, /return juntar\(s\)\.replace\('\{n\}'/, 'só o texto do exemplo passa por juntar: o nome digitado entra depois, intacto');
  assert.match(ler('sites.html'), /<b>fala com&nbsp;você<\/b>/);
});

test('resumo: o título quebra depois de "de IA", o "Voltar ao site" não se parte e os dois vãos do risco se igualam', () => {
  const h = semComentarios(ler('resumo.html')), css = semComentarios(ler('resumo.css'));
  assert.match(h, /<h1>O atendente de&nbsp;IA <br \/>vai ser&nbsp;testado <em>primeiro&nbsp;aqui<\/em>\.<\/h1>/);
  assert.match(css, /\.r-nav \{[^}]*flex-wrap: wrap;/);
  assert.match(css, /\.r-nav__voltar \{[^}]*white-space: nowrap;/);
  assert.match(css, /\.r-cta \{ padding: 2\.7rem 0 1rem; \}/);
  assert.match(css, /\.r-btn \{[^}]*margin-top: 0;/);
});

test('resumo: o título só encolhe até 338, onde a quebra precisa; dali para cima fica no tamanho de sempre', () => {
  const css = semComentarios(ler('resumo.css'));
  assert.match(css, /h1 \{ font-size: clamp\(2\.1rem, 8vw, 2\.9rem\);/);
  assert.match(css, /@media \(max-width: 338px\) \{ h1 \{ font-size: 1\.875rem; \} \}/);   /* (a 320, "O atendente de IA" numa linha) */
  assert.ok(css.indexOf('h1 { font-size: clamp(2.1rem') < css.indexOf('@media (max-width: 338px) { h1 {'), 'o degrau estreito vem depois da regra geral, senão não vale');
});

test('resumo: o "Voltar ao site" só encolhe de 340 a 374; de 375 em diante já cabe no tamanho normal', () => {
  const css = semComentarios(ler('resumo.css'));
  assert.match(css, /@media \(min-width: 340px\) and \(max-width: 374\.98px\) \{ \.r-nav__voltar \{ font-size: \.66rem; letter-spacing: \.04em; \} \}/);
  assert.equal(css.match(/@media[^{]*\{ \.r-nav__voltar \{/g).length, 1, 'nenhuma outra faixa mexe no "Voltar ao site"');
});

test('imagem de compartilhamento: a descrição fala da imagem real (só a marca), sem anunciar o que está fora da oferta', () => {
  const paginas = fs.readdirSync(RAIZ).filter(f => f.endsWith('.html'));
  let vistas = 0;
  for (const p of paginas) {
    for (const [, alt] of ler(p).matchAll(/(?:property="og:image:alt"|name="twitter:image:alt") content="([^"]*)"/g)) {
      assert.equal(alt, 'Logo da Beyon Zero sobre fundo preto', p);
      vistas++;
    }
  }
  assert.ok(vistas >= 11, 'esperava as descrições das 6 páginas: ' + vistas);
});
