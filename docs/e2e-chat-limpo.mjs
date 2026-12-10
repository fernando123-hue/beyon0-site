/* ==========================================================================
   E2E do CHAT LIMPO (orçamento no chat, parte 1; spec docs/superpowers/specs/2026-12-10-orcamento-no-chat-design.md) num Chromium de verdade,
   contra o servidor local com a chave ligada e o consultor simulado (IA simulada, de graça):
     BZ_CHAT_LIMPO_LOCAL=ligada node docs/servidor.mjs . 8931
     BASE=http://127.0.0.1:8931 CHROMIUM=... node docs/e2e-chat-limpo.mjs
   Cobre, em 390 e em 320 px: sem botões de opção, sem barra de etapas e sem radar; escrever faz o desenho de cima nascer; o valor espera o caso;
   o valor chega na conversa com o total, a entrada, "Ver como o valor é formado" e o "Quero", que abre o pedido; a IA fora (503) traz "Seguir
   tocando", e o clique devolve os botões, que chegam ao valor. CAPTURAS=<pasta> guarda as telas (começo, valor, falha com os botões).
   Só servidor local: contra um site de verdade este teste cria conversa e chama a IA paga.
   ========================================================================== */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8931';
const hostDe = url => { try { return new URL(url).hostname; } catch { return null; } };
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostDe(BASE))) {
  console.error('Recusado: BASE precisa ser o servidor local (127.0.0.1, localhost ou [::1]). Ver docs/PROCESSO.md, passo 4.');
  process.exit(2);
}
const CAPTURAS = process.env.CAPTURAS || '';
if (CAPTURAS) await mkdir(CAPTURAS, { recursive: true });
const ESPERA_RESPOSTA_MS = 30000, ESPERA_VALOR_MS = 60000;
const CASO = 'Tenho uma clínica de fisioterapia e quero um site institucional para agendamentos';
const DOR = 'Os pacientes chegam pelo Instagram e eu respondo tudo na mão';
const QUANTO = 'Quanto fica o site?';
const FORA = { erro: 'O consultor está indisponível agora. Deixe um recado.', recado: true };

let falhou = false;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FALHA') + ' ' + msg); if (!cond) falhou = true; };
const espera = (page, fn, ms = 8000, arg = null) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const visivel = (page, sel) => page.locator(sel).first().isVisible().catch(() => false);
const semRolagemLateral = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function capturar(page, nome, alvo) {
  if (!CAPTURAS) return;
  if (alvo) await page.locator(alvo).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(1500);   /* (os rótulos mono assentam caractere a caractere ao aparecer, js/escrita.js) */
  await page.screenshot({ path: path.join(CAPTURAS, nome + '.png') });
}

async function abrir(nav, largura) {
  const celular = largura < 900;
  const ctx = await nav.newContext({ viewport: { width: largura, height: 844 }, deviceScaleFactor: celular ? 2 : 1, isMobile: celular, hasTouch: celular });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(String(e && e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(m.text()); });
  await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
  return { ctx, page, erros };
}
/* manda uma mensagem e espera a resposta do Zero entrar na conversa */
async function escrever(page, texto) {
  const antes = await page.locator('#o-log .msg--agente').count();
  await page.fill('#o-texto', texto);
  await page.click('#o-enviar');
  return espera(page, n => document.querySelectorAll('#o-log .msg--agente').length > n && document.getElementById('o-pensando').hidden, ESPERA_RESPOSTA_MS, antes);
}

async function caminhoComZero(nav, largura) {
  const { ctx, page, erros } = await abrir(nav, largura);
  const t = largura + 'px: ';
  ok(await espera(page, () => document.documentElement.classList.contains('is-chat-limpo')), t + 'a página liga o chat limpo (chave + consultor)');
  await page.waitForTimeout(600);
  ok(await page.locator('#o-log .orc-op--toque').count() === 0, t + 'nenhum botão de opção na conversa');
  ok(!(await visivel(page, '#o-rde')), t + 'sem o radar');
  ok(!(await visivel(page, '#o-etapas')), t + 'sem a barra de etapas');
  ok(!(await visivel(page, '#o-atalhos')), t + 'sem os atalhos');
  ok(await visivel(page, '#o-texto'), t + 'a caixa de texto à vista');
  ok((await page.getAttribute('#o-texto', 'placeholder')).startsWith('Conte do seu jeito'), t + 'a dica da caixa sem o "Ou" (não há opções acima)');
  ok(!(await visivel(page, '#o-nasce')), t + 'o desenho ainda não nasceu');
  ok(!(await visivel(page, '#o-est')), t + 'sem o quadro vazio do preço');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral no começo');
  await capturar(page, 'chat-limpo-' + largura + '-1-comeco');

  ok(await escrever(page, CASO), t + 'o Zero responde ao caso escrito');
  ok(await espera(page, () => { const n = document.getElementById('o-nasce'); return n && !n.hidden; }, 10000), t + 'escrever faz o desenho de cima nascer');
  ok(!(await visivel(page, '.orc-xz')) && !(await visivel(page, '#o-est-cheio')), t + 'o valor espera o caso');
  ok((await page.getAttribute('#o-texto', 'placeholder')).startsWith('Conte do seu jeito'), t + 'a dica continua sem o "Ou" depois da primeira resposta');
  ok(await escrever(page, DOR), t + 'o Zero responde à dor');
  /* o turno seguinte é o do valor; se o dublê ainda não liberou, pedir o preço duas vezes libera (a regra de hoje) */
  let veio = await espera(page, () => !!document.querySelector('.orc-xz .orc-xz__total-valor') && document.querySelector('.orc-xz .orc-xz__total-valor').textContent.trim() !== '', 3000);
  for (let i = 0; i < 2 && !veio; i++) {
    await escrever(page, QUANTO);
    veio = await espera(page, () => { const v = document.querySelector('.orc-xz .orc-xz__total-valor'); return !!v && v.textContent.trim() !== ''; }, ESPERA_VALOR_MS);
  }
  ok(veio, t + 'o valor chega dentro da conversa, no bloco do total');
  ok(/R\$/.test(await page.locator('.orc-xz__total').first().textContent()), t + 'o total em reais');
  ok(await visivel(page, '.orc-xz__detalhes summary'), t + '"Ver como o valor é formado" dentro do bloco');
  await page.click('.orc-xz__detalhes summary');
  ok(await visivel(page, '.orc-xz__detalhes #o-est-cheio') && await visivel(page, '.orc-xz__detalhes #o-est-mais'), t + 'abrir mostra o cartão e os detalhes do preço');
  ok(!(await visivel(page, '.orc-painel > #o-est')), t + 'o preço não se repete num quadro fora da conversa');
  ok(await visivel(page, '.orc-xz__quero'), t + 'o "Quero os três modelos" à vista');
  ok(!(await visivel(page, '#o-rde')) && !(await visivel(page, '#o-est-acoes')), t + 'o radar e os controles de fora continuam escondidos');
  ok(!(await visivel(page, '.rde-barra__ver')), t + 'a barra do topo sem o "Ver radar" (o radar está escondido)');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com o valor');
  await page.click('.orc-xz__detalhes summary');
  await capturar(page, 'chat-limpo-' + largura + '-2-valor', '.orc-xz');
  await page.click('.orc-xz__quero');
  ok(await espera(page, () => !!document.querySelector('#o-log [data-pedido]:not([data-feito])'), 10000), t + '"Quero" abre o pedido na conversa');
  ok(!erros.length, t + 'sem erro de console' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

async function caminhoSemIa(nav, largura) {
  const { ctx, page, erros } = await abrir(nav, largura);
  const t = largura + 'px, IA fora: ';
  ok(await espera(page, () => document.documentElement.classList.contains('is-chat-limpo')), t + 'começa no chat limpo');
  await page.route(u => new URL(u).searchParams.get('acao') === 'mensagem', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify(FORA) }));
  await page.fill('#o-texto', CASO);
  await page.click('#o-enviar');
  ok(await espera(page, () => { const b = document.getElementById('o-seguir-tocando'); return b && !b.hidden; }, ESPERA_RESPOSTA_MS), t + '"Seguir tocando nas opções" aparece');
  await page.click('#o-seguir-tocando');
  ok(await espera(page, () => !document.documentElement.classList.contains('is-chat-limpo')), t + 'o clique tira o chat limpo');
  ok(await espera(page, () => [...document.querySelectorAll('#o-log .orc-op--toque')].some(b => /Saúde/.test(b.textContent))), t + 'os botões do ramo voltam');
  ok(await visivel(page, '#o-rde'), t + 'o radar volta');
  ok(!(await visivel(page, '#o-atalhos')), t + 'os atalhos de exemplo dão lugar às opções');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com os botões');
  await capturar(page, 'chat-limpo-' + largura + '-3-falha-botoes', '#o-log .orc-toque:not([data-feito])');
  const tocar = async rotulo => { await page.locator('#o-log .orc-toque:not([data-feito]) button', { hasText: rotulo }).first().click(); await page.waitForTimeout(250); };
  for (const r of ['Saúde', 'Agendamentos', 'Pronto', 'Só o Instagram', 'Tenho', 'Só eu', 'Não sei, escolha por mim']) await tocar(r);
  ok(await espera(page, () => { const v = document.getElementById('o-est-valor'); return !!v && /R\$/.test(v.textContent); }, ESPERA_VALOR_MS), t + 'os botões chegam ao valor');
  ok(!erros.length, t + 'sem erro de console' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

const nav = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  for (const largura of [390, 320]) {
    await caminhoComZero(nav, largura);
    await caminhoSemIa(nav, largura);
  }
  await caminhoComZero(nav, 1280);
} catch (e) {
  ok(false, 'o teste quebrou: ' + (e && e.message));
} finally {
  await nav.close();
}
console.log(falhou ? '\nE2E do chat limpo: FALHOU' : '\nE2E do chat limpo: tudo certo');
process.exit(falhou ? 1 : 0);
