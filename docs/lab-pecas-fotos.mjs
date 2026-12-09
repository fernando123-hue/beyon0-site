/* Fotografa o laboratório das peças (docs/lab-pecas.html) em 390 e 320, com movimento reduzido (o quadro final): a página inteira, uma foto por
   quadro e as peças sozinhas. Mede rolagem lateral e erros. Salva em docs/lab-pecas-fotos/ (fora do git).
     node docs/servidor.mjs . 8942
     BASE=http://127.0.0.1:8942 node docs/lab-pecas-fotos.mjs */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8942';
const PASTA = process.env.PASTA || 'docs/lab-pecas-fotos';
mkdirSync(PASTA, { recursive: true });
let falhou = false;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALHOU ') + msg); if (!cond) falhou = true; };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
for (const largura of [390, 320]) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: 900 }, reducedMotion: 'reduce', deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  await page.goto(BASE + '/docs/lab-pecas.html', { waitUntil: 'load' });
  await page.waitForSelector('body[data-pronto="1"]', { timeout: 5000 });
  ok(await page.locator('.peca svg').count() === 10, largura + ': 10 peças sozinhas');
  ok(await page.locator('.caso svg.cena').count() === 9, largura + ': 9 cenas desenhadas');
  ok(await page.locator('.peca path').count() >= 40, largura + ': as peças têm traço');
  const lateral = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(lateral <= 0, largura + ': sem rolagem lateral (' + lateral + ')');
  await page.locator('#pecas').screenshot({ path: `${PASTA}/${largura}-pecas.png` });
  const casos = page.locator('.caso__vitrine');
  for (let i = 0; i < await casos.count(); i++) await casos.nth(i).screenshot({ path: `${PASTA}/${largura}-cena-${String(i + 1).padStart(2, '0')}.png` });
  ok(erros.length === 0, largura + ': sem erro na página ' + erros.join(' | '));
  await ctx.close();
}
await browser.close();
process.exit(falhou ? 1 : 0);
