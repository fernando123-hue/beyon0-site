/* ==========================================================================
   E2E DO LOGO NA CONVERSA (P1a da identidade, js/orcamento-logo.js) num Chromium de verdade, contra o servidor local com a identidade e o chat limpo ligados:
     BZ_CHAT_LIMPO_LOCAL=ligada BZ_IDENTIDADE_LOCAL=ligada node docs/servidor.mjs . 8941
     BASE=http://127.0.0.1:8941 CHROMIUM=... node docs/e2e-logo.mjs
   Com a identidade DESLIGADA (sobe o servidor sem BZ_IDENTIDADE_LOCAL) o teste confere o contrário: nenhum botão de logo, nenhum módulo ligado.
   Cobre, em 390, 320 e 1440 px: o botão "Enviar o logo" aparece; um print com barra escura em cima abre o recorte; as cores sem recorte incluem a barra; arrastar o
   canto de cima para baixo (dedo/mouse) tira a barra; tirar uma cor da lista; "Usar estas cores" manda a mensagem com respostas.cores (só códigos #rrggbb, nada de
   imagem no corpo) e o Zero responde; sem rolagem lateral; a janela cabe na tela; teclado (setas movem o quadro); arquivo que não é imagem recusado.
   Só servidor local: o teste cria conversa e usa o consultor SIMULADO (de graça). CAPTURAS=<pasta> guarda as telas.
   O servidor local tem o freio diário de conversas por IP: cada rodada abre 3; depois de umas duas rodadas, reinicie o servidor (banco em memória).
   ========================================================================== */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8941';
const hostDe = url => { try { return new URL(url).hostname; } catch { return null; } };
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostDe(BASE))) { console.error('Recusado: BASE precisa ser o servidor local.'); process.exit(2); }
const DESLIGADA = process.env.IDENTIDADE === 'desligada';
const CAPTURAS = process.env.CAPTURAS || '';
if (CAPTURAS) await mkdir(CAPTURAS, { recursive: true });

let falhou = false;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FALHA') + ' ' + msg); if (!cond) falhou = true; };
const espera = (page, fn, ms = 8000, arg = null) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const visivel = (page, sel) => page.locator(sel).first().isVisible().catch(() => false);
async function capturar(page, nome) { if (CAPTURAS) await page.screenshot({ path: path.join(CAPTURAS, nome + '.png') }); }

/* um print de celular: barra de status ESCURA em cima, fundo branco, um logo com duas cores (azul e dourado), desenhado num canvas do próprio navegador */
async function criarPrint(page) {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 500;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 600, 500);
    x.fillStyle = '#2b2b2b'; x.fillRect(0, 0, 600, 90);
    x.fillStyle = '#1a2b8c'; x.beginPath(); x.arc(300, 280, 110, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#c9a227'; x.fillRect(250, 250, 100, 60);
    return c.toDataURL('image/png');
  });
  return Buffer.from(url.split(',')[1], 'base64');
}
const coresDaLista = page => page.$$eval('#o-logo-lista .orc-logo__codigo', els => els.map(e => e.textContent));
const parecidoCom = (hex, rgb, folga = 22) => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return v.every((c, i) => Math.abs(c - rgb[i]) <= folga); };

async function abrir(nav, largura) {
  const celular = largura < 900;
  const ctx = await nav.newContext({ viewport: { width: largura, height: 844 }, deviceScaleFactor: celular ? 2 : 1, isMobile: celular, hasTouch: celular });
  const page = await ctx.newPage();
  const erros = [], envios = [];
  page.on('pageerror', e => erros.push(String(e && e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(m.text()); });
  page.on('request', r => { if (r.method() === 'POST' && /acao=mensagem/.test(r.url())) envios.push({ corpo: r.postData() || '' }); });
  await page.goto(BASE + '/orcamento', { waitUntil: 'load' });
  return { ctx, page, erros, envios };
}
const semRolagemLateral = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function desligada(nav) {
  const { ctx, page, erros } = await abrir(nav, 390);
  await espera(page, () => document.documentElement.classList.contains('is-chat-limpo'));
  await page.waitForTimeout(500);
  ok(!(await visivel(page, '#o-logo')), 'desligada: nenhum botão de logo na página');
  const cfg = await page.evaluate(() => fetch('/api/vendas?acao=sessao-config').then(r => r.json()));
  ok(!('identidade' in cfg), 'desligada: a sessao-config nem fala em identidade');
  ok(erros.length === 0, 'desligada: sem erro no console (' + erros.join(' | ') + ')');
  await ctx.close();
}

async function caminho(nav, largura) {
  const t = largura + 'px: ';
  const { ctx, page, erros, envios } = await abrir(nav, largura);
  ok(await espera(page, () => document.documentElement.classList.contains('is-chat-limpo')), t + 'chat limpo ligado');
  ok(await espera(page, () => !document.getElementById('o-logo').hidden), t + 'o botão "Enviar o logo" aparece');
  ok((await page.textContent('#o-logo-abrir')).trim() === 'Enviar o logo', t + 'o rótulo do botão');
  const print = await criarPrint(page);

  /* arquivo que não é imagem: recusa sem abrir nada */
  await page.setInputFiles('#o-logo-arquivo', { name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
  ok(await espera(page, () => document.getElementById('o-logo-dialogo').open), t + 'a janela abre com a recusa');
  ok(/JPG, PNG ou WebP/.test(await page.textContent('#o-logo-erro')), t + 'texto da recusa de tipo');
  await page.click('#o-logo-cancelar');
  ok(await espera(page, () => !document.getElementById('o-logo-dialogo').open), t + 'cancelar fecha');

  /* o print do logo */
  await page.setInputFiles('#o-logo-arquivo', { name: 'print.png', mimeType: 'image/png', buffer: print });
  ok(await espera(page, () => document.getElementById('o-logo-dialogo').open && document.getElementById('o-logo-tela').width > 50), t + 'a janela de recorte abre com a imagem');
  const caixa = await page.locator('#o-logo-dialogo').boundingBox();
  ok(caixa && caixa.x >= 0 && caixa.x + caixa.width <= largura + 0.5 && caixa.y >= 0 && caixa.y + caixa.height <= 844 + 0.5, t + 'a janela cabe na tela (' + JSON.stringify(caixa) + ')');
  ok(await semRolagemLateral(page), t + 'sem rolagem lateral com a janela aberta');
  await capturar(page, 'logo-' + largura + '-recorte');

  /* sem recortar, a barra escura entra nas cores */
  await page.click('#o-logo-ver');
  ok(await espera(page, () => !document.getElementById('o-logo-cores').hidden), t + 'a lista de cores aparece');
  let cores = await coresDaLista(page);
  ok(cores.length >= 3 && cores.some(c => parecidoCom(c, [43, 43, 43])), t + 'sem recorte a barra escura vira cor (' + cores.join(' ') + ')');
  await page.click('#o-logo-voltar');
  ok(await espera(page, () => !document.getElementById('o-logo-palco').hidden), t + 'voltar ao recorte');

  /* o canto de cima, arrastado para baixo, tira a barra (90 de 500 px = 18% do alto) */
  const tela = await page.locator('#o-logo-tela').boundingBox();
  const alca = await page.locator('.orc-logo__alca--nw').boundingBox();
  const ax = alca.x + 8, ay = alca.y + 8;
  await page.mouse.move(ax, ay); await page.mouse.down();
  await page.mouse.move(ax + 4, ay + tela.height * 0.22, { steps: 6 }); await page.mouse.up();
  const rect = await page.evaluate(() => { const r = document.getElementById('o-logo-recorte'); return { top: parseFloat(r.style.top), h: parseFloat(r.style.height), left: parseFloat(r.style.left) }; });
  ok(rect.top > tela.height * 0.17 && rect.top < tela.height * 0.3, t + 'o canto desceu e o quadro encolheu por cima (top ' + Math.round(rect.top) + ' de ' + Math.round(tela.height) + ')');
  await capturar(page, 'logo-' + largura + '-recortado');
  await page.click('#o-logo-ver');
  await espera(page, () => !document.getElementById('o-logo-cores').hidden);
  cores = await coresDaLista(page);
  ok(cores.length === 2 && cores.some(c => parecidoCom(c, [26, 43, 140])) && cores.some(c => parecidoCom(c, [201, 162, 39])), t + 'recortado, só o azul e o dourado (' + cores.join(' ') + ')');
  ok(!cores.some(c => parecidoCom(c, [43, 43, 43])), t + 'a barra escura saiu');
  ok(!(await visivel(page, '#o-logo-fundo')), t + 'fundo branco: nenhuma oferta de cor de fundo');
  await capturar(page, 'logo-' + largura + '-cores');

  /* tirar uma cor: o x tem 44 px de alvo */
  const x = await page.locator('.orc-logo__tirar').first().boundingBox();
  ok(x.width >= 44 && x.height >= 44, t + 'o x de tirar a cor tem 44 px');
  await page.locator('.orc-logo__tirar').nth(1).click();
  ok((await coresDaLista(page)).length === 1, t + 'tirar uma cor deixa só uma');
  await page.click('#o-logo-voltar'); await page.click('#o-logo-ver');
  ok((await coresDaLista(page)).length === 2, t + 'ver de novo refaz as duas (o que se tirou não é lembrado)');

  /* usar: a mensagem sai com respostas.cores */
  const antes = await page.locator('#o-log .msg--agente').count();
  await page.click('#o-logo-usar');
  ok(await espera(page, () => !document.getElementById('o-logo-dialogo').open), t + 'a janela fecha');
  ok(await espera(page, n => document.querySelectorAll('#o-log .msg--agente').length > n && document.getElementById('o-pensando').hidden, 30000, antes), t + 'o Zero responde');
  ok(envios.length === 1, t + 'uma mensagem foi enviada (' + envios.length + ')');
  let corpo = {}; try { corpo = JSON.parse(envios[0].corpo); } catch { /* (fica vazio) */ }
  ok(Array.isArray(corpo.respostas && corpo.respostas.cores) && corpo.respostas.cores.length === 2 && corpo.respostas.cores.every(c => /^#[0-9a-f]{6}$/.test(c)), t + 'respostas.cores = dois códigos #rrggbb');
  ok(envios[0].corpo.length < 1500 && !/data:image|base64/i.test(envios[0].corpo), t + 'nada de imagem no corpo (' + envios[0].corpo.length + ' bytes)');
  ok(/logo/i.test(await page.locator('#o-log .msg--visitante').last().textContent()), t + 'a fala dela com o logo aparece na conversa');
  ok(erros.length === 0, t + 'sem erro no console (' + erros.join(' | ') + ')');

  /* P1b: o logo recortado vai para a prévia, só neste aparelho (sessionStorage), e a imagem carrega sob a CSP da página */
  const guardado = await page.evaluate(() => sessionStorage.getItem('bz-logo-previa'));
  ok(!!guardado && /^data:image\/png;base64,/.test(JSON.parse(guardado).url), t + 'o logo passou na conferência e ficou guardado como PNG no aparelho');
  ok(!envios.some(e => /data:image|base64/i.test(e.corpo)), t + 'nada do logo foi para a rede');
  const topo = await page.evaluate(async () => {
    const d = { nome_conceito: 'Teste', estrategia: 'conversao',
      identidade: { paleta: { fundo: '#101418', superficie: '#1B2128', texto: '#F2F2F2', texto_suave: '#B8BEC6', destaque: '#C9A227', destaque_texto: '#101418' }, tipografia: { titulos: 'sans_geometrica', texto: 'sans_humanista' } },
      navegacao: { marca: 'Marcenaria Exemplo', itens: ['Móveis', 'Contato'], cta: 'Orçamento' },
      secoes: [{ tipo: 'hero', variante: 'split', rotulo: '', titulo: 'Móveis sob medida', subtitulo: '', texto: '', itens: [], cta: 'Orçamento' }], rodape: { texto: 'Marcenaria Exemplo' } };
    const caixa = document.createElement('div');
    caixa.id = 'teste-previa'; caixa.className = 'pv-teste';
    document.body.appendChild(caixa);
    caixa.appendChild(window.BZPrevia.desenhar(d));
    const img = caixa.querySelector('.pv-logo');
    if (img && !img.complete) await new Promise(r => { img.onload = r; setTimeout(r, 3000); });
    const nav = caixa.querySelector('.pv-nav').getBoundingClientRect();
    return { temImg: !!img, carregou: !!img && img.naturalWidth > 0, proporcao: img && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0, placa: !!caixa.querySelector('.pv-marca--placa'), altura: img ? img.getBoundingClientRect().height : 0,
      cabe: nav.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= innerWidth, texto: caixa.querySelector('.pv-marca').textContent };
  });
  ok(topo.temImg && topo.carregou, t + 'o topo da prévia desenha o logo e a imagem carrega (CSP ok)');
  ok(topo.proporcao > 0.8 && topo.proporcao < 1.4, t + 'a imagem guardada é do logo, sem achatar nem listrar (proporção ' + topo.proporcao.toFixed(2) + ', o logo do teste é quase quadrado)');
  ok(topo.altura > 0 && topo.altura <= 36.5, t + 'o logo tem altura contida (' + Math.round(topo.altura) + ' px)');
  ok(topo.cabe, t + 'o topo com logo cabe na largura da tela');
  ok(topo.texto === '', t + 'com o logo, o nome não se repete ao lado');
  if (CAPTURAS) await page.locator('#teste-previa').screenshot({ path: path.join(CAPTURAS, 'logo-' + largura + '-previa.png') });
  await page.evaluate(() => document.getElementById('teste-previa').remove());

  /* a próxima mensagem NÃO leva as cores de novo */
  await page.fill('#o-texto', 'Atendo em Campo Grande'); await page.click('#o-enviar');
  await espera(page, () => document.getElementById('o-pensando').hidden, 30000);
  await page.waitForTimeout(400);
  let segunda = {}; try { segunda = JSON.parse(envios[1].corpo); } catch { /* (fica vazio) */ }
  ok(envios.length === 2 && !(segunda.respostas && segunda.respostas.cores), t + 'a mensagem seguinte vai sem as cores');

  /* selo: fundo azul encostado nas bordas; o azul sai da lista e volta pelo botão "Incluir a cor do fundo" */
  const selo = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300;
    const x = c.getContext('2d');
    x.fillStyle = '#1a2b8c'; x.fillRect(0, 0, 400, 300);
    x.fillStyle = '#ffffff'; x.fillRect(80, 80, 240, 70);
    x.fillStyle = '#c9a227'; x.fillRect(150, 190, 100, 50);
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  await page.setInputFiles('#o-logo-arquivo', { name: 'selo.png', mimeType: 'image/png', buffer: selo });
  await espera(page, () => document.getElementById('o-logo-dialogo').open && document.getElementById('o-logo-tela').width > 50);
  await page.click('#o-logo-ver');
  await espera(page, () => !document.getElementById('o-logo-cores').hidden);
  ok(!(await coresDaLista(page)).some(c => parecidoCom(c, [26, 43, 140])), t + 'selo: o azul do fundo não entra sozinho');
  ok(await visivel(page, '#o-logo-fundo') && /#1a2b8c/.test(await page.textContent('#o-logo-fundo')), t + 'selo: o botão oferece a cor do fundo');
  await page.click('#o-logo-fundo');
  ok((await coresDaLista(page)).some(c => parecidoCom(c, [26, 43, 140])) && !(await visivel(page, '#o-logo-fundo')), t + 'selo: incluir traz o azul e o botão some');
  await page.click('#o-logo-cancelar');
  await espera(page, () => !document.getElementById('o-logo-dialogo').open);

  /* teclado: o quadro anda com as setas */
  await page.setInputFiles('#o-logo-arquivo', { name: 'print.png', mimeType: 'image/png', buffer: print });
  await espera(page, () => document.getElementById('o-logo-dialogo').open && document.getElementById('o-logo-tela').width > 50);
  await page.locator('#o-logo-recorte').focus();
  await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('Shift+ArrowUp');   /* (encolhe pelo canto de baixo e da direita? não: Shift+seta mexe no canto SE) */
  const w1 = await page.evaluate(() => parseFloat(document.getElementById('o-logo-recorte').style.width));
  const tela2 = await page.locator('#o-logo-tela').boundingBox();
  ok(w1 < tela2.width - 1, t + 'Shift + setas mudam o tamanho do quadro');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  const l1 = await page.evaluate(() => parseFloat(document.getElementById('o-logo-recorte').style.left));
  ok(l1 > 0, t + 'as setas movem o quadro');
  await page.keyboard.press('Escape');
  ok(await espera(page, () => !document.getElementById('o-logo-dialogo').open), t + 'Esc fecha a janela');
  ok(await espera(page, () => document.activeElement && document.activeElement.id === 'o-logo-abrir'), t + 'o foco volta ao botão');
  /* uma foto (xadrez de duas cores vivas, borda que muda) não vira logo: nada fica guardado e a prévia usa o nome em texto */
  const foto = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 200;
    const x = c.getContext('2d'), im = x.createImageData(300, 200);
    /* duas metades de cor viva, sem fundo liso nem borda uniforme: acha cores, mas não é logo */
    for (let j = 0; j < 200; j++) for (let i = 0; i < 300; i++) { const k = (j * 300 + i) * 4; const azul = (i < 150) === (j < 100); im.data[k] = azul ? 26 : 201; im.data[k + 1] = azul ? 43 : 162; im.data[k + 2] = azul ? 140 : 39; im.data[k + 3] = 255; }
    x.putImageData(im, 0, 0);
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  await page.setInputFiles('#o-logo-arquivo', { name: 'foto.png', mimeType: 'image/png', buffer: foto });
  await espera(page, () => document.getElementById('o-logo-dialogo').open && document.getElementById('o-logo-tela').width > 50);
  await page.click('#o-logo-ver');
  const achou = await espera(page, () => !document.getElementById('o-logo-cores').hidden, 4000);
  ok(achou, t + 'foto: o navegador acha cores mesmo assim');
  if (achou) { await page.click('#o-logo-usar'); await espera(page, () => document.getElementById('o-pensando').hidden, 30000); await page.waitForTimeout(400); }
  ok((await page.evaluate(() => sessionStorage.getItem('bz-logo-previa'))) === null, t + 'foto não vira logo: nada guardado (o nome em texto na prévia)');
  await ctx.close();
}

const nav = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true });
try {
  if (DESLIGADA) await desligada(nav);
  else for (const l of [390, 320, 1440]) await caminho(nav, l);
} finally { await nav.close(); }
console.log(falhou ? '\nFALHOU' : '\nTUDO OK');
process.exit(falhou ? 1 : 0);
