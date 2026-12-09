/* Fotografa o laboratório do Zero com peças (docs/lab-zero-pecas.html) em 390 e 320. Com movimento reduzido: um quadro por estado (pensando, montando,
   pronto) e por caso (neutro, clínica, confeitaria). Com movimento: a clínica pelo roteiro dela, em cinco instantes. Mede rolagem lateral, erros e avisos.
   Salva em docs/lab-pecas-fotos/ (fora do git).
     node docs/servidor.mjs . 8947
     BASE=http://127.0.0.1:8947 CHROMIUM=... node docs/lab-zero-pecas-fotos.mjs */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8947';
const PASTA = process.env.PASTA || 'docs/lab-pecas-fotos';
mkdirSync(PASTA, { recursive: true });
let falhou = false;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALHOU ') + msg); if (!cond) falhou = true; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const abrir = async (largura, reduzido) => {
  const ctx = await browser.newContext({ viewport: { width: largura, height: 800 }, reducedMotion: reduzido ? 'reduce' : 'no-preference', deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') erros.push(m.text()); });
  await page.goto(BASE + '/docs/lab-zero-pecas.html', { waitUntil: 'load' });
  await page.waitForSelector('body[data-pronto="1"]', { timeout: 8000 });
  return { ctx, page, erros };
};

for (const largura of [390, 320]) {
  const { ctx, page, erros } = await abrir(largura, true);
  for (const id of ['neutro', 'vet', 'brownie']) {
    const caso = await page.evaluate(i => window.__lab.caso(i), id);
    ok(id === 'neutro' ? caso.neutro : !caso.neutro, `${largura} ${id}: caso ${JSON.stringify(caso)}`);
    for (const estado of ['pensando', 'montando', 'pronto']) {
      await page.evaluate(e => window.__lab.zero.estado(e), estado);
      await page.waitForTimeout(350);
      await page.locator('#caso').screenshot({ path: `${PASTA}/${largura}-zero-${id}-${estado}.png` });
    }
  }
  const lateral = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(lateral <= 0, `${largura}: sem rolagem lateral (${lateral})`);
  ok(erros.length === 0, `${largura}: sem erro nem aviso ${erros.join(' | ')}`);
  await ctx.close();

  const m = await abrir(largura, false);
  await m.page.evaluate(() => { window.__lab.caso('vet'); window.__lab.zero.roteiro(); });
  for (const [rotulo, ms] of [['a', 2300], ['b', 800], ['c', 1000], ['d', 3000], ['e', 3200]]) {
    await m.page.waitForTimeout(ms);
    await m.page.locator('#caso').screenshot({ path: `${PASTA}/${largura}-zero-mov-vet-${rotulo}.png` });
  }
  ok(m.erros.length === 0, `${largura} com movimento: sem erro ${m.erros.join(' | ')}`);
  await m.ctx.close();
}
await browser.close();
process.exit(falhou ? 1 : 0);
