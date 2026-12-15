/* A CARGA TARDIA dos canvases decorativos (js/carga-tardia.js).
   Contrato estático: todo <script type="text/tardio"> aponta para um arquivo que existe, tem o seu <link rel="preload">
   (visita direta continua baixando em paralelo, sem cascata) e a página carrega js/carga-tardia.js DEPOIS de core.js e
   passagem.js. Sem isso, o script marcado como tardio nunca roda e ninguém percebe (o navegador ignora o tipo). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const RAIZ = new URL('../../', import.meta.url);
const ler = (arquivo) => readFileSync(new URL(arquivo, RAIZ), 'utf8');
const paginas = readdirSync(RAIZ).filter(f => f.endsWith('.html'));
const TARDIO = /<script\s+type="text\/tardio"\s+src="(js\/[a-z0-9-]+\.js)"[^>]*><\/script>/g;

test('carga tardia: cada script tardio existe, tem preload e a página carrega o carregador depois de core.js e passagem.js', () => {
  let comTardio = 0;
  for (const pagina of paginas) {
    const html = ler(pagina);
    const tardios = [...html.matchAll(TARDIO)].map(m => m[1]);
    if (!tardios.length) continue;
    comTardio += 1;
    for (const src of tardios) {
      assert.ok(existsSync(new URL(src, RAIZ)), `${pagina}: ${src} (tardio) não existe`);
      assert.ok(html.includes(`<link rel="preload" href="${src}" as="script"`), `${pagina}: ${src} sem <link rel="preload"> (a visita direta voltaria a baixar em cascata)`);
    }
    const posicao = (src) => html.indexOf(`<script src="${src}" defer></script>`);
    const carregador = posicao('js/carga-tardia.js');
    assert.ok(carregador > -1, `${pagina}: tem script tardio mas não carrega js/carga-tardia.js (nunca rodariam)`);
    assert.ok(posicao('js/core.js') > -1 && posicao('js/core.js') < carregador, `${pagina}: carga-tardia.js tem de vir depois de core.js (usa B.on)`);
    assert.ok(posicao('js/passagem.js') > -1 && posicao('js/passagem.js') < carregador, `${pagina}: carga-tardia.js tem de vir depois de passagem.js`);
  }
  assert.ok(comTardio >= 3, 'esperava ao menos Início, Sites e Atendente com scripts tardios');
});

test('carga tardia: só script de canvas decorativo pode ser tardio (nada de que o conteúdo ou o orçamento dependam)', () => {
  const PERMITIDOS = new Set(['rede-texto', 'campo', 'hero-fundo', 'trilho', 'rede', 'plasma', 'mini-docas', 'mini', 'mini-vida', 'estacao'].map(n => `js/${n}.js`));
  for (const pagina of paginas) {
    for (const [, src] of ler(pagina).matchAll(TARDIO)) {
      assert.ok(PERMITIDOS.has(src), `${pagina}: ${src} não é um canvas decorativo da lista; só esses podem esperar a chegada`);
    }
  }
});

test('carga tardia: o rede.js trata a chegada tardia e o carregador só marca depois do voo', () => {
  const rede = ler('js/rede.js');
  assert.ok(/chegada-tardia/.test(rede), 'js/rede.js deve reconhecer html.chegada-tardia (o evento passagem:chegou já passou)');
  const carregador = ler('js/carga-tardia.js');
  assert.ok(/!html\.classList\.contains\('passagem-chega'\)\)\s*html\.classList\.add\('chegada-tardia'\)/.test(carregador), 'chegada-tardia só vale com a chegada já terminada (senão o rede.js mede a página durante o voo)');
  assert.ok(/async\s*=\s*false/.test(carregador), 'os scripts recriados precisam de async = false para manter a ordem');
});
