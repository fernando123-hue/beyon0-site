/* Olha o "É este o seu?" (mapa vivo, fase 5a, js/orcamento-identidade.js) no navegador de verdade, servidor local com a IA simulada e a reação
   ligada: toca Saúde (como os E2E), escreve sobre o consultório com o endereço do site, espera o cartão, fotografa, toca "Sim, é este" e confere
   a barra da miniatura (endereço e monograma); numa 2ª rodada toca "Não" e confere que nada mudou. Em 390 e 320 de largura, mede rolagem
   lateral e o tamanho dos botões, e confere que, do cartão em diante, nenhuma requisição saiu para fora do site (aceite 5a: nada vai à rede).
   Salva os PNG em docs/olhar-identidade/.
     BZ_REACAO=ligada node docs/servidor.mjs . 8941
     BASE=http://127.0.0.1:8941 CHROMIUM=... node docs/olhar-identidade.mjs */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { esperarToques, responderAteADor, tocar } from './e2e-toques.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8941';
const PASTA = 'docs/olhar-identidade';
const ENDERECO = 'clinicasorrisoleve.com.br';
const TEXTO = 'Sou dentista, o consultório já tem o site ' + ENDERECO + ' mas quase ninguém marca consulta por ele';
const ip = () => '10.' + (1 + Math.floor(Math.random() * 250)) + '.' + Math.floor(Math.random() * 250) + '.' + (1 + Math.floor(Math.random() * 250));
mkdirSync(PASTA, { recursive: true });
let falhou = false;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALHOU ') + msg); if (!cond) falhou = true; };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
for (const largura of [390, 320]) {
  for (const resposta of ['Sim, é este', 'Não']) {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 640 }, extraHTTPHeaders: { 'x-forwarded-for': ip() } });
    const page = await ctx.newPage();
    const erros = [], fora = [];
    page.on('pageerror', e => erros.push(String(e)));
    page.on('request', r => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:')) fora.push(r.url()); });
    await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
    await esperarToques(page);
    await responderAteADor(page);
    await page.fill('#o-texto', TEXTO);
    await page.press('#o-texto', 'Enter');
    const cartao = page.locator('#o-log .msg--agente', { hasText: ENDERECO });
    await cartao.waitFor({ timeout: 30000 }).catch(() => {});
    const apareceu = await cartao.count() > 0;
    ok(apareceu, `${largura}: o cartão aparece ("É este o seu? ${ENDERECO}")`);
    if (apareceu) {
      const antes = fora.length;   /* (o que saiu antes do cartão, como o anti-robô, não é dele: conta só daqui em diante) */
      await cartao.last().scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      const nome = `${PASTA}/${largura}-${resposta.startsWith('Sim') ? 'sim' : 'nao'}`;
      await page.screenshot({ path: nome + '-cartao.png' });
      const medidas = await page.evaluate(() => {
        const bs = [...document.querySelectorAll('#o-log .orc-op--toque')].filter(b => /^(Sim, é este|Não)$/.test(b.textContent.trim()));
        const marca = document.querySelector('#o-log .msg__marca');
        return {
          lateral: document.documentElement.scrollWidth - window.innerWidth,
          marca: marca ? Math.round(marca.getBoundingClientRect().width) : 0,
          botoes: bs.map(b => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), d: r.right <= window.innerWidth }; })
        };
      });
      ok(medidas.lateral <= 0, `${largura}: sem rolagem lateral (${medidas.lateral})`);
      ok(medidas.marca >= 30, `${largura}: o monograma na fala (${medidas.marca} px)`);
      ok(medidas.botoes.length === 2 && medidas.botoes.every(b => b.h >= 40 && b.d), `${largura}: os 2 botões com 40 px ou mais e dentro da tela ${JSON.stringify(medidas.botoes)}`);
      await tocar(page, resposta);
      await page.waitForTimeout(800);
      const barra = await page.evaluate(() => ({ nome: document.getElementById('o-nasce-nome').textContent, marca: !document.getElementById('o-nasce-marca').hidden }));
      if (resposta.startsWith('Sim')) ok(barra.nome === ENDERECO && barra.marca, `${largura}: "Sim" pôs o endereço e o monograma na barra ${JSON.stringify(barra)}`);
      else ok(barra.nome !== ENDERECO && !barra.marca, `${largura}: "Não" não mudou a barra ${JSON.stringify(barra)}`);
      await page.locator('#o-nasce').scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(400);
      await page.screenshot({ path: nome + '-depois.png' });
      ok(fora.length === antes, `${largura}: do cartão em diante, nenhuma requisição para fora do site ${fora.slice(antes).join(' | ')}`);
    }
    ok(erros.length === 0, `${largura}: sem erro na página ${erros.join(' | ')}`);
    await ctx.close();
  }
}
await browser.close();
process.exit(falhou ? 1 : 0);

