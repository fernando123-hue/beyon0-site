/* Olha as falas do Zero na conversa (destaque e espaçamento, dono 30/11) no navegador de verdade, servidor local com a IA simulada e o mapa vivo
   ligado: responde as perguntas de toque, escreve sobre uma padaria, espera a 1ª fala do Zero e uma 2ª, fotografa a conversa em 390 e 320 e mede
   rolagem lateral, o respiro entre falas e se alguma linha ficou cortada. Salva os PNG em PASTA (padrão docs/olhar-falas/).
     BZ_PLANTA=ligada BZ_REACAO=ligada node docs/servidor.mjs . 8947
     BASE=http://127.0.0.1:8947 CHROMIUM=... PASTA=... node docs/olhar-falas.mjs */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { esperarToques, responderAteADor } from './e2e-toques.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8947';
const PASTA = process.env.PASTA || 'docs/olhar-falas';
const TEXTO = 'Tenho uma padaria no centro, fazemos pão e bolo todo dia e o pessoal chega pelo Instagram';
const ip = () => '10.' + (1 + Math.floor(Math.random() * 250)) + '.' + Math.floor(Math.random() * 250) + '.' + (1 + Math.floor(Math.random() * 250));
mkdirSync(PASTA, { recursive: true });
let falhou = false;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALHOU ') + msg); if (!cond) falhou = true; };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
for (const largura of [390, 320]) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 640 }, extraHTTPHeaders: { 'x-forwarded-for': ip() } });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
  await esperarToques(page);
  await responderAteADor(page);
  await page.fill('#o-texto', TEXTO);
  await page.press('#o-texto', 'Enter');
  await page.locator('#o-log .msg--agente').nth(1).waitFor({ timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const falas = await page.locator('#o-log .msg--agente').count();
  ok(falas >= 2, largura + ': pelo menos 2 falas do Zero na conversa (' + falas + ')');
  await page.locator('#o-log .msg--agente').last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: PASTA + '/' + largura + '-conversa.png' });
  await page.locator('.orc-conversa').first().screenshot({ path: PASTA + '/' + largura + '-conversa-inteira.png' });
  const m = await page.evaluate(() => {
    const falas = [...document.querySelectorAll('#o-log .msg--agente')];
    const ult = falas[falas.length - 1];
    const cs = getComputedStyle(ult.querySelector('p') || ult);
    const li = [...document.querySelectorAll('#o-log .orc-log__lista > *')].filter(e => e.getBoundingClientRect().height > 0);
    const gaps = li.slice(1).map((e, i) => Math.round(e.getBoundingClientRect().top - li[i].getBoundingClientRect().bottom));
    return { lateral: document.documentElement.scrollWidth - window.innerWidth, fonte: cs.fontSize, entrelinha: cs.lineHeight, gaps, cortada: falas.some(e => e.scrollWidth > e.clientWidth + 1) };
  });
  console.log('  medidas ' + largura + ': ' + JSON.stringify(m));
  ok(m.lateral <= 0, largura + ': sem rolagem lateral (' + m.lateral + ')');
  ok(!m.cortada, largura + ': nenhuma fala cortada na largura');
  ok(erros.length === 0, largura + ': sem erro na página ' + erros.join(' | '));
  await ctx.close();
}
await browser.close();
process.exit(falhou ? 1 : 0);
