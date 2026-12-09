/* Olha a cena do caso com as PEÇAS (Desenho sob medida, Fase 3) na página real /orcamento, servidor local com a IA simulada e a reação ligada. Para cada
   caso (clínica veterinária, confeitaria de brownie, e os que NÃO têm peça: cai na cena de hoje) toca o ramo, escreve, espera a cena e fotografa a
   vitrine em 390 e 320 de largura, com movimento reduzido (o quadro final). Confere: o que a cena desenhou (peças, móvel de hoje, gente), nada cortado
   fora do desenho de 320 x 120, sem rolagem lateral, sem erro na página, o arquivo do lugar pedido uma vez e só quando é o lugar da cena.
   Salva os PNG em docs/lab-pecas-fotos/ (fora do git).
     BZ_REACAO=ligada node docs/servidor.mjs . 8941
     BASE=http://127.0.0.1:8941 CHROMIUM=... node docs/olhar-pecas.mjs */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { esperarToques, tocar } from './e2e-toques.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8941';
const PASTA = process.env.PASTA || 'docs/lab-pecas-fotos';
const ip = () => '10.' + (1 + Math.floor(Math.random() * 250)) + '.' + Math.floor(Math.random() * 250) + '.' + (1 + Math.floor(Math.random() * 250));
mkdirSync(PASTA, { recursive: true });
let falhou = false;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FALHOU ') + msg); if (!cond) falhou = true; };

/* nome, ramo (o rótulo do toque), texto, o que se espera: { pecas: [mín, máx], movel: quantidade de móveis, arquivo: parte da URL do lugar ou null } */
const CASOS = [
  { nome: 'vet', ramo: 'Saúde', texto: 'Clínica veterinária, atendemos cães e gatos, somos 3', pecas: [2, 5], movel: 0, arquivo: 'consultorio-vet' },
  { nome: 'vet-cheio', ramo: 'Saúde', texto: 'Clínica veterinária: cães, gatos, mesa de exame, estetoscópio e patinhas, só eu', pecas: [4, 5], movel: 0, arquivo: 'consultorio-vet' },
  { nome: 'brownie', ramo: 'Alimentação', texto: 'Faço brownie por encomenda, somos 2', pecas: [1, 5], movel: 1, arquivo: 'confeitaria' },
  { nome: 'brownie-sozinho', ramo: 'Alimentação', texto: 'Vendo só brownie, só eu', pecas: [1, 5], movel: 1, arquivo: 'confeitaria' },
  { nome: 'sem-peca', ramo: 'Beleza', texto: 'Barbearia no centro, somos 2', pecas: [0, 0], movel: 1, arquivo: null }
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
for (const largura of [390, 320]) {
  for (const caso of CASOS) {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 640 }, reducedMotion: 'reduce', deviceScaleFactor: 2, extraHTTPHeaders: { 'x-forwarded-for': ip() } });
    const page = await ctx.newPage();
    const erros = [], pedidos = [];
    page.on('pageerror', e => erros.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
    page.on('request', r => { if (/cena-pecas-/.test(r.url())) pedidos.push(r.url().replace(/^.*\/js\//, '')); });
    await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
    await esperarToques(page);
    await tocar(page, caso.ramo);
    for (const t of ['Agendamentos', 'Pronto', 'Só o Instagram', 'Tenho', 'Só eu']) await tocar(page, t).catch(() => {});
    await page.fill('#o-texto', caso.texto);
    await page.press('#o-texto', 'Enter');
    const svg = page.locator('#o-nasce-cena svg.cena');
    await svg.waitFor({ timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const rotulo = `${largura} ${caso.nome}`;
    const apareceu = await svg.count() > 0;
    ok(apareceu, `${rotulo}: a cena aparece`);
    if (apareceu) {
      const m = await page.evaluate(() => {
        const a = document.getElementById('o-nasce-cena'), s = a.querySelector('svg.cena'), caixa = s.getBoundingClientRect();
        const fora = [];
        for (const p of s.querySelectorAll('.cena__peca, .cena__movel')) {
          const r = p.getBoundingClientRect();
          if (r.left < caixa.left - 0.5 || r.right > caixa.right + 0.5 || r.top < caixa.top - 0.5 || r.bottom > caixa.bottom + 0.5) fora.push(p.getAttribute('class'));
        }
        return { pecas: s.querySelectorAll('.cena__peca').length, movel: s.querySelectorAll('.cena__movel').length, gente: s.querySelectorAll('.cena__gente').length, fora, lateral: document.documentElement.scrollWidth - window.innerWidth,
          ouro: s.querySelectorAll('.cena__peca .cena__ac, .cena__movel .cena__ac').length, largura: Math.round(caixa.width), altura: Math.round(caixa.height) };
      });
      ok(m.pecas >= caso.pecas[0] && m.pecas <= caso.pecas[1], `${rotulo}: ${m.pecas} peças (esperado ${caso.pecas.join(' a ')})`);
      ok(m.movel === caso.movel, `${rotulo}: ${m.movel} móvel(is) (esperado ${caso.movel})`);
      ok(m.fora.length === 0, `${rotulo}: nada fora do desenho (${m.fora.join(',')})`);
      ok(m.lateral <= 0, `${rotulo}: sem rolagem lateral (${m.lateral})`);
      ok(m.ouro === 0, `${rotulo}: nenhuma peça com ouro`);
      console.log(`       gente ${m.gente}, desenho ${m.largura}x${m.altura}`);
      await page.locator('.orc-vitrine').first().scrollIntoViewIfNeeded();
      await page.locator('.orc-vitrine').first().screenshot({ path: `${PASTA}/${largura}-caso-${caso.nome}.png` });
      await page.locator('#o-nasce-cena').screenshot({ path: `${PASTA}/${largura}-cena-${caso.nome}.png` });
    }
    const lugares = pedidos.filter(u => !/dicionario/.test(u));
    ok(caso.arquivo ? lugares.length === 1 && lugares[0].includes(caso.arquivo) : lugares.length === 0, `${rotulo}: arquivos de lugar pedidos: ${lugares.join(',') || 'nenhum'}`);
    ok(erros.length === 0, `${rotulo}: sem erro na página ${erros.join(' | ')}`);
    await ctx.close();
  }
}
await browser.close();
process.exit(falhou ? 1 : 0);
