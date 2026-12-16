/* ==========================================================================
   E2E dos MODELOS E AJUSTES NA CONVERSA (orçamento no chat, parte 2; spec docs/superpowers/specs/2026-12-10-orcamento-no-chat-design.md) num Chromium
   de verdade, contra o servidor local com as DUAS chaves ligadas e o consultor simulado (IA simulada, de graça):
     BZ_CHAT_LIMPO_LOCAL=ligada BZ_CHAT_MODELOS_LOCAL=ligada PAINEL_CHAVE=<32+ caracteres> BZ_SEM_CONSULTOR= node docs/servidor.mjs . 8932
     BASE=http://127.0.0.1:8932 CHROMIUM=... node docs/e2e-chat-modelos.mjs
   Cobre, em 390 e 320 px (e em 1280, onde os blocos seguem fora da conversa): do caso ao valor, ao pedido e às três direções; os modelos moram DENTRO da conversa (#o-log), o carrossel, o visor e
   "Escolher este" seguem valendo; os ajustes entram na conversa depois dos modelos; sem rolagem lateral. Com a chave só do chat limpo (sem a dos
   modelos) os blocos ficam onde sempre estiveram (rode com SEM_MODELOS=1 contra um servidor só com BZ_CHAT_LIMPO_LOCAL). A parte 3 (o resumo; o pagamento fica de fora) entra com BZ_CHAT_RESUMO_LOCAL=ligada no servidor e RESUMO=1 aqui; sem a chave, o teste confere que ficam fora. CAPTURAS=<pasta> guarda as telas. Só servidor local (cria conversa e pedido de verdade).
   ========================================================================== */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fazerPedido, telefoneNovo } from './e2e-pedido.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8932';
const hostDe = url => { try { return new URL(url).hostname; } catch { return null; } };
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostDe(BASE))) {
  console.error('Recusado: BASE precisa ser o servidor local (127.0.0.1, localhost ou [::1]). Ver docs/PROCESSO.md, passo 4.');
  process.exit(2);
}
const RESUMO = process.env.RESUMO === '1';   /* a chave do resumo e do pagamento ligada (BZ_CHAT_RESUMO_LOCAL=ligada no servidor): a parte 3 também entra na conversa */
const SEM_MODELOS = process.env.SEM_MODELOS === '1';   /* a chave dos modelos desligada: os blocos nunca vão para a conversa */
const CAPTURAS = process.env.CAPTURAS || '';
if (CAPTURAS) await mkdir(CAPTURAS, { recursive: true });
const CASO = 'Tenho uma clínica de fisioterapia e quero um site institucional para agendamentos';
const DOR = 'Os pacientes chegam pelo Instagram e eu respondo tudo na mão';
const QUANTO = 'Quanto fica o site?';

let falhou = false;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FALHA') + ' ' + msg); if (!cond) falhou = true; };
const espera = (page, fn, ms = 8000, arg = null) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const semRolagemLateral = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function capturar(page, nome, alvo) {
  if (!CAPTURAS) return;
  if (alvo) await page.locator(alvo).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(CAPTURAS, nome + '.png') });
}
async function escrever(page, texto) {
  const antes = await page.locator('#o-log .msg--agente').count();
  await page.fill('#o-texto', texto);
  await page.click('#o-enviar');
  return espera(page, n => document.querySelectorAll('#o-log .msg--agente').length > n && document.getElementById('o-pensando').hidden, 30000, antes);
}
/* dentro da conversa: o bloco é filho de um item da lista da conversa */
const naConversa = (page, id) => page.evaluate(i => { const b = document.getElementById(i); return !!b && !!b.closest('#o-log > li.orc-na-conversa'); }, id);

async function ate(nav, largura) {
  const celular = largura < 900;
  const ctx = await nav.newContext({ viewport: { width: largura, height: 844 }, deviceScaleFactor: celular ? 2 : 1, isMobile: celular, hasTouch: celular });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(String(e && e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(m.text()); });
  await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
  return { ctx, page, erros };
}

async function caminho(nav, largura) {
  const { ctx, page, erros } = await ate(nav, largura);
  const t = largura + 'px: ';
  ok(await espera(page, () => document.documentElement.classList.contains('is-chat-limpo')), t + 'chat limpo ligado');
  ok(!(await naConversa(page, 'o-direcoes')), t + 'antes de haver modelos, nada na conversa');
  await escrever(page, CASO);
  await escrever(page, DOR);
  let veio = await espera(page, () => { const v = document.querySelector('.orc-xz .orc-xz__total-valor'); return !!v && v.textContent.trim() !== ''; }, 3000);
  for (let i = 0; i < 2 && !veio; i++) {
    await escrever(page, QUANTO);
    veio = await espera(page, () => { const v = document.querySelector('.orc-xz .orc-xz__total-valor'); return !!v && v.textContent.trim() !== ''; }, 60000);
  }
  ok(veio, t + 'o valor chega');
  await page.click('.orc-xz__quero');
  await fazerPedido(page, { negocio: 'Clínica Teste E2E', sugestao: 'Consultas', telefone: telefoneNovo() });
  ok(await espera(page, () => document.querySelectorAll('.dir .dir__nome').length === 3, 120000), t + 'as 3 direções ficam prontas');
  const dentro = !SEM_MODELOS && largura < 900;   /* (no desktop os blocos seguem fora da conversa: ela é uma caixa com rolagem própria) */
  ok(await naConversa(page, 'o-direcoes') === dentro, t + (dentro ? 'os modelos moram dentro da conversa' : 'os modelos ficam fora da conversa, onde sempre estiveram'));
  ok(await page.locator('#o-direcoes').isVisible(), t + 'o bloco dos modelos está à vista');
  ok(await page.evaluate(() => document.querySelectorAll('#o-log > li.orc-na-conversa').length) === (dentro ? 1 : 0), t + 'só o item dos modelos na conversa (os ajustes esperam a escolha, sem vão vazio)');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com os modelos');
  if (largura >= 900) ok(await page.evaluate(() => { const l = document.getElementById('o-log'); return l.scrollWidth <= l.clientWidth + 1; }), t + 'a conversa não ganha rolagem lateral própria com os modelos');
  await capturar(page, 'chat-modelos-' + largura + '-1-modelos', '#o-direcoes');
  if (dentro && largura < 900) {
    /* redesenhar a conversa (uma fala nova) tira os itens do DOM: o carrossel não pode voltar ao 1º modelo */
    await page.evaluate(() => { const u = document.getElementById('o-dirs'); u.scrollTo({ left: u.scrollWidth, behavior: 'instant' }); });
    const antes = await page.evaluate(() => document.getElementById('o-dirs').scrollLeft);
    await escrever(page, 'Gostei mais do terceiro');
    ok(antes > 20 && await page.evaluate(a => Math.abs(document.getElementById('o-dirs').scrollLeft - a) < 20, antes), t + 'uma fala nova não devolve o carrossel ao 1º modelo');
  }

  /* o visor e a escolha seguem valendo */
  const abrir = page.locator('.dir').first().getByRole('button', { name: 'Abrir prévia' });
  await abrir.click();
  ok(await page.locator('#o-visor').isVisible(), t + 'o visor abre');
  await page.locator('#o-visor-abas .chip').nth(1).click();
  await page.click('#o-visor-escolher');
  ok(await espera(page, () => { const a = document.getElementById('o-ajustes'); return !!a && !a.hidden; }, 15000), t + 'escolher o modelo abre os ajustes');
  ok(await naConversa(page, 'o-ajustes') === dentro, t + (dentro ? 'os ajustes moram dentro da conversa' : 'os ajustes ficam fora da conversa'));
  if (dentro) ok(await page.evaluate(() => { const l = [...document.querySelectorAll('#o-log > li.orc-na-conversa')].map(x => x.dataset.bloco); return l.join() === 'o-direcoes,o-ajustes'; }), t + 'a ordem na conversa: modelos, depois ajustes');
  ok(await page.locator('.dir.is-escolhida').count() === 1, t + 'o modelo escolhido ficou marcado');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com os ajustes na conversa');
  await capturar(page, 'chat-modelos-' + largura + '-2-ajustes', '#o-ajustes');
  /* recarregar: o estado do servidor reconstrói a conversa com os blocos no mesmo lugar */
  await page.reload({ waitUntil: 'load' });
  ok(await espera(page, d => { const a = document.getElementById('o-ajustes'); return !!a && !a.hidden && !!a.closest('#o-log > li.orc-na-conversa') === d; }, 30000, dentro), t + 'depois de recarregar, os ajustes ' + (dentro ? 'voltam dentro da conversa' : 'seguem fora dela'));
  ok(await naConversa(page, 'o-direcoes') === dentro, t + 'depois de recarregar, os modelos também');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral depois de recarregar');
  /* parte 3: o resumo (com o aceite) entra na conversa; o pagamento do sinal fica onde sempre esteve. Sem a chave do resumo, o resumo também fica */
  const resumoDentro = dentro && RESUMO;
  await page.click('#o-fechar-escopo-topo');
  ok(await espera(page, () => { const e = document.getElementById('o-escopo'); return !!e && !e.hidden; }, 15000), t + 'ver o resumo abre o resumo');
  ok(await naConversa(page, 'o-escopo') === resumoDentro, t + (resumoDentro ? 'o resumo mora dentro da conversa' : 'o resumo fica fora da conversa'));
  ok(await page.evaluate(() => /R\$/.test(document.getElementById('o-esc-total').textContent) && !document.getElementById('o-esc-numero').hidden), t + 'o resumo traz o investimento');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com o resumo');
  await capturar(page, 'chat-modelos-' + largura + '-3-resumo', '#o-escopo');
  await page.click('#o-esc-form button[type=submit]');
  ok((await page.textContent('#o-esc-erro')).length > 0, t + 'sem marcar o aceite, o resumo recusa (a regra do servidor segue valendo)');
  await page.check('#o-confirmo');
  await page.click('#o-esc-form button[type=submit]');
  ok(await espera(page, () => { const e = document.getElementById('o-pagamento'); return !!e && !e.hidden; }, 20000), t + 'aceitar o resumo abre o pagamento do sinal');
  ok(!(await naConversa(page, 'o-pagamento')), t + 'o pagamento fica fora da conversa, sempre (restante e iframes do cartão; ver GRUPOS em js/orcamento-na-conversa.js)');
  if (resumoDentro) ok(await page.evaluate(() => [...document.querySelectorAll('#o-log > li.orc-na-conversa')].map(x => x.dataset.bloco).join() === 'o-direcoes,o-ajustes,o-escopo'), t + 'a ordem na conversa: modelos, ajustes, resumo');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com o pagamento');
  await capturar(page, 'chat-modelos-' + largura + '-4-pagamento', '#o-pagamento');
  await page.reload({ waitUntil: 'load' });
  ok(await espera(page, () => { const e = document.getElementById('o-pagamento'); return !!e && !e.hidden && !e.closest('#o-log > li.orc-na-conversa'); }, 30000), t + 'depois de recarregar, o pagamento segue fora da conversa');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com o pagamento depois de recarregar');
  ok(!erros.length, t + 'sem erro de console' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

const nav = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  for (const largura of (process.env.LARGURAS || '390,320,1280').split(',').map(Number)) await caminho(nav, largura);
} catch (e) {
  ok(false, 'o teste quebrou: ' + (e && e.message));
} finally {
  await nav.close();
}
console.log(falhou ? '\nE2E dos modelos na conversa: FALHOU' : '\nE2E dos modelos na conversa: tudo certo');
process.exit(falhou ? 1 : 0);
