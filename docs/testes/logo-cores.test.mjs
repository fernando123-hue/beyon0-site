/* A EXTRAÇÃO DAS CORES DO LOGO (P1a da identidade, 18/12/2026): lógica pura (js/orcamento-logo-cores.js), testada com pixels sintéticos, sem navegador.
   Entra um quadro RGBA (como o getImageData devolve) e sai uma lista de até 6 códigos #rrggbb: as cores do desenho, sem o fundo, sem os tons
   de meio de caminho da suavização das bordas e sem repetir cor parecida. Nunca devolve nome nem texto: só o que a lista fechada do servidor aceita.
   node --test docs/testes/logo-cores.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import C from '../../js/orcamento-logo-cores.js';
import { respostasParciais } from '../../api/_vendas/respostas.mjs';

const quadro = (w, h, pinta) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a = 255] = pinta(x, y);
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  }
  return { data, width: w, height: h };
};
const BRANCO = [255, 255, 255], AZUL = [26, 43, 140], OURO = [201, 162, 39], PRETO = [0, 0, 0], VERMELHO = [200, 20, 30];
const dentro = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
const perto = (hex, rgb, folga = 12) => {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return v.every((c, i) => Math.abs(c - rgb[i]) <= folga);
};

test('um desenho azul em fundo branco: devolve só o azul', () => {
  const q = quadro(60, 60, (x, y) => (dentro(x, y, 15, 15, 45, 45) ? AZUL : BRANCO));
  const r = C.extrair(q);
  assert.equal(r.length, 1);
  assert.ok(perto(r[0], AZUL), r[0]);
});

test('duas cores: a que mais aparece vem primeiro, o fundo não entra', () => {
  const q = quadro(80, 80, (x, y) => (dentro(x, y, 10, 10, 60, 60) ? AZUL : dentro(x, y, 60, 60, 72, 72) ? OURO : BRANCO));
  const r = C.extrair(q);
  assert.equal(r.length, 2);
  assert.ok(perto(r[0], AZUL) && perto(r[1], OURO), r.join());
});

test('fundo transparente (PNG): só as cores do desenho', () => {
  const q = quadro(50, 50, (x, y) => (dentro(x, y, 10, 10, 40, 40) ? [...VERMELHO, 255] : [255, 255, 255, 0]));
  const r = C.extrair(q);
  assert.equal(r.length, 1);
  assert.ok(perto(r[0], VERMELHO), r[0]);
});

test('logo preto em fundo branco e logo branco em fundo escuro: o desenho vale, o fundo não', () => {
  const preto = C.extrair(quadro(40, 40, (x, y) => (dentro(x, y, 8, 8, 32, 32) ? PRETO : BRANCO)));
  assert.equal(preto.length, 1); assert.ok(perto(preto[0], PRETO, 6), preto[0]);
  const claro = C.extrair(quadro(40, 40, (x, y) => (dentro(x, y, 8, 8, 32, 32) ? BRANCO : [20, 20, 30])));
  assert.equal(claro.length, 1); assert.ok(perto(claro[0], BRANCO, 6), claro[0]);
});

test('o fundo é o das bordas, mesmo não sendo branco (print com fundo cinza ou colorido)', () => {
  const q = quadro(60, 60, (x, y) => (dentro(x, y, 15, 15, 45, 45) ? AZUL : [235, 232, 220]));
  const r = C.extrair(q);
  assert.equal(r.length, 1);
  assert.ok(perto(r[0], AZUL), r[0]);
});

test('a suavização das bordas (tons de meio de caminho) não vira cor', () => {
  /* um quadrado azul com 1 pixel de degradê em volta: sem o filtro, sairiam azuis claros */
  const q = quadro(60, 60, (x, y) => {
    if (dentro(x, y, 15, 15, 45, 45)) return AZUL;
    if (dentro(x, y, 14, 14, 46, 46)) return [140, 148, 197];
    return BRANCO;
  });
  const r = C.extrair(q);
  assert.equal(r.length, 1, r.join());
});

test('cores parecidas se fundem: um azul e outro quase igual viram um só', () => {
  const q = quadro(60, 60, (x, y) => (dentro(x, y, 10, 10, 30, 50) ? [26, 43, 140] : dentro(x, y, 30, 10, 50, 50) ? [30, 47, 146] : BRANCO));
  assert.equal(C.extrair(q).length, 1);
});

test('no máximo 6 cores, só códigos #rrggbb em minúsculas, sem repetir', () => {
  const faixas = [[200, 0, 0], [0, 200, 0], [0, 0, 200], [200, 200, 0], [0, 200, 200], [200, 0, 200], [100, 100, 100], [250, 140, 0]];
  const q = quadro(160, 40, (x, y) => (dentro(x, y, 0, 0, 160, 40) ? faixas[Math.floor(x / 20)] : BRANCO));
  const r = C.extrair(q);
  assert.equal(r.length, 6);
  assert.ok(r.every(c => /^#[0-9a-f]{6}$/.test(c)));
  assert.equal(new Set(r).size, 6);
});

test('imagem toda de uma cor, vazia ou tudo transparente: nenhuma cor', () => {
  assert.deepEqual(C.extrair(quadro(30, 30, () => BRANCO)), []);
  assert.deepEqual(C.extrair(quadro(30, 30, () => [10, 10, 10, 0])), []);
  assert.deepEqual(C.extrair({ data: new Uint8ClampedArray(0), width: 0, height: 0 }), []);
});

test('entrada ruim não quebra: devolve lista vazia', () => {
  for (const ruim of [null, undefined, 5, 'x', {}, { data: [], width: 2, height: 2 }, { data: new Uint8ClampedArray(8), width: 10, height: 10 }, { data: new Uint8ClampedArray(16), width: -2, height: 2 }])
    assert.deepEqual(C.extrair(ruim), [], JSON.stringify(ruim));
});

test('ruído de foto (print de logo na tela): continua achando a cor dominante', () => {
  let semente = 7;
  const ruido = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return (semente % 13) - 6; };
  const q = quadro(70, 70, (x, y) => {
    const base = dentro(x, y, 15, 15, 55, 55) ? AZUL : BRANCO;
    return base.map(c => Math.max(0, Math.min(255, c + ruido())));
  });
  const r = C.extrair(q);
  assert.ok(r.length >= 1 && perto(r[0], AZUL, 14), r.join());
});

test('tudo o que sai passa na validação do servidor (respostas.cores)', () => {
  const q = quadro(80, 80, (x, y) => (dentro(x, y, 10, 10, 60, 60) ? AZUL : dentro(x, y, 60, 60, 72, 72) ? OURO : BRANCO));
  const r = C.extrair(q);
  assert.deepEqual(respostasParciais({ cores: r }).dados.cores, r);
});

test('amostragem: reduzir() acha o passo certo para a imagem caber em no máximo 96 pixels de lado', () => {
  assert.deepEqual(C.reduzir(1000, 500), { w: 96, h: 48 });
  assert.deepEqual(C.reduzir(500, 1000), { w: 48, h: 96 });
  assert.deepEqual(C.reduzir(60, 40), { w: 60, h: 40 }, 'imagem pequena não é ampliada');
  assert.deepEqual(C.reduzir(0, 40), { w: 0, h: 0 });
});

/* ---------- a geometria do recorte (a tela só liga o dedo a estas contas) ---------- */
test('recorteInicial: a imagem inteira', () => {
  assert.deepEqual(C.recorteInicial(300, 200), { x: 0, y: 0, w: 300, h: 200 });
});

test('mover: anda com o dedo e para na borda', () => {
  const r = { x: 50, y: 40, w: 100, h: 80 };
  assert.deepEqual(C.mover(r, 10, -5, 300, 200), { x: 60, y: 35, w: 100, h: 80 });
  assert.deepEqual(C.mover(r, -500, -500, 300, 200), { x: 0, y: 0, w: 100, h: 80 });
  assert.deepEqual(C.mover(r, 500, 500, 300, 200), { x: 200, y: 120, w: 100, h: 80 });
  assert.notEqual(C.mover(r, 1, 1, 300, 200), r, 'devolve um recorte novo, não mexe no que recebeu');
  assert.deepEqual(r, { x: 50, y: 40, w: 100, h: 80 });
});

test('redimensionar: cada canto mexe só nas suas duas bordas', () => {
  const r = { x: 50, y: 40, w: 100, h: 80 };
  assert.deepEqual(C.redimensionar(r, 'se', 20, 10, 300, 200, 24), { x: 50, y: 40, w: 120, h: 90 });
  assert.deepEqual(C.redimensionar(r, 'nw', 10, 10, 300, 200, 24), { x: 60, y: 50, w: 90, h: 70 });
  assert.deepEqual(C.redimensionar(r, 'ne', 20, -10, 300, 200, 24), { x: 50, y: 30, w: 120, h: 90 });
  assert.deepEqual(C.redimensionar(r, 'sw', -10, 20, 300, 200, 24), { x: 40, y: 40, w: 110, h: 100 });
});

test('redimensionar: nunca sai da imagem nem fica menor que o mínimo', () => {
  const r = { x: 50, y: 40, w: 100, h: 80 };
  assert.deepEqual(C.redimensionar(r, 'se', 999, 999, 300, 200, 24), { x: 50, y: 40, w: 250, h: 160 });
  assert.deepEqual(C.redimensionar(r, 'nw', -999, -999, 300, 200, 24), { x: 0, y: 0, w: 150, h: 120 });
  assert.deepEqual(C.redimensionar(r, 'se', -999, -999, 300, 200, 24), { x: 50, y: 40, w: 24, h: 24 });
  assert.deepEqual(C.redimensionar(r, 'nw', 999, 999, 300, 200, 24), { x: 126, y: 96, w: 24, h: 24 });
  assert.deepEqual(C.redimensionar(r, 'xx', 5, 5, 300, 200, 24), r, 'canto desconhecido: não muda nada');
});

test('paraOrigem: leva o recorte da tela para os pixels da imagem de verdade, em inteiros dentro dela', () => {
  assert.deepEqual(C.paraOrigem({ x: 10, y: 20, w: 100, h: 50 }, 4, 2000, 1000), { sx: 40, sy: 80, sw: 400, sh: 200 });
  assert.deepEqual(C.paraOrigem({ x: 0.4, y: 0.4, w: 99.6, h: 49.6 }, 2.5, 250, 125), { sx: 1, sy: 1, sw: 249, sh: 124 });
  const fora = C.paraOrigem({ x: 90, y: 90, w: 100, h: 100 }, 1, 100, 100);
  assert.ok(fora.sx + fora.sw <= 100 && fora.sy + fora.sh <= 100 && fora.sw >= 1 && fora.sh >= 1, JSON.stringify(fora));
});

/* ---- a revisão independente do P1a (18/12): logo "selo", entrada ruim na geometria ---- */
test('selo (fundo azul encostado nas bordas, letras brancas, detalhe ouro): o azul some da lista e vem como oferta de fundo', () => {
  const q = quadro(80, 80, (x, y) => (dentro(x, y, 20, 20, 60, 36) ? BRANCO : dentro(x, y, 30, 50, 50, 62) ? OURO : AZUL));
  const lista = C.extrair(q);
  assert.ok(!lista.some(c => perto(c, AZUL)), 'o azul é o fundo: ' + lista.join());
  const fundo = C.corDoFundo(q, lista);
  assert.ok(fundo && perto(fundo, AZUL), 'a oferta é o azul: ' + fundo);
});

test('corDoFundo: fundo branco, transparente ou já representado na lista não vira oferta; entrada ruim é null', () => {
  const branco = quadro(40, 40, (x, y) => (dentro(x, y, 10, 10, 30, 30) ? AZUL : BRANCO));
  assert.equal(C.corDoFundo(branco, C.extrair(branco)), null);
  const transparente = quadro(40, 40, (x, y) => (dentro(x, y, 10, 10, 30, 30) ? [...AZUL, 255] : [0, 0, 0, 0]));
  assert.equal(C.corDoFundo(transparente, C.extrair(transparente)), null);
  const azulComAzul = quadro(40, 40, () => AZUL);
  assert.equal(C.corDoFundo(azulComAzul, ['#1a2b8c']), null);
  assert.equal(C.corDoFundo(null, []), null);
  assert.equal(C.corDoFundo({ data: [], width: 0, height: 0 }, []), null);
});

test('geometria com entrada ruim: NaN não move nem estraga; tela menor que o mínimo não gera quadro maior que a tela', () => {
  const r = { x: 10, y: 10, w: 50, h: 50 };
  assert.deepEqual(C.mover(r, NaN, undefined, 200, 200), r);
  assert.deepEqual(C.redimensionar(r, 'se', 'x', null, 200, 200, 24), r);
  const pequeno = C.redimensionar({ x: 0, y: 0, w: 10, h: 10 }, 'se', 5, 5, 10, 10, 24);
  assert.ok(pequeno.w <= 10 && pequeno.h <= 10 && pequeno.x >= 0 && pequeno.y >= 0, JSON.stringify(pequeno));
  const o = C.paraOrigem(r, NaN, 400, 400);
  assert.ok([o.sx, o.sy, o.sw, o.sh].every(n => Number.isInteger(n) && n >= 0), JSON.stringify(o));
  assert.ok(o.sw >= 1 && o.sh >= 1);
});

/* ---- P1b: a conferência do logo para ser desenhado na prévia (prepararLogo) ----
   Entra o recorte (RGBA). Sai { ok, quadro, luminancia } ou { ok: false, motivo }. O fundo liso vira transparente (o logo aparece em qualquer fundo da prévia);
   o que não passa (foto, fundo sujo, proporção estranha, pequeno demais, vazio) NÃO é desenhado: a prévia usa o nome do negócio em texto. */
const alfaEm = (q, x, y) => q.data[(y * q.width + x) * 4 + 3];
const corEm = (q, x, y) => { const i = (y * q.width + x) * 4; return [q.data[i], q.data[i + 1], q.data[i + 2]]; };

test('prepararLogo: logo azul em fundo branco passa; o fundo vira transparente e o desenho fica opaco e azul', () => {
  const q = quadro(120, 60, (x, y) => (dentro(x, y, 30, 15, 90, 45) ? AZUL : BRANCO));
  const r = C.prepararLogo(q);
  assert.equal(r.ok, true, r.motivo);
  assert.deepEqual(r.recorte, { x: 28, y: 13, w: 64, h: 34 }, 'apara as margens vazias: o desenho (60x30) mais 2 px de folga');
  assert.equal(r.quadro.width, 64); assert.equal(r.quadro.height, 34);
  assert.equal(alfaEm(r.quadro, 0, 0), 0, 'o canto é folga: transparente');
  assert.equal(alfaEm(r.quadro, 32, 17), 255, 'o miolo é desenho: opaco');
  assert.ok(perto('#' + corEm(r.quadro, 32, 17).map(v => v.toString(16).padStart(2, '0')).join(''), AZUL, 3));
  assert.ok(r.luminancia < 0.2, 'azul escuro: luminância baixa ' + r.luminancia);
});

test('prepararLogo: a borda suave (meio azul, meio branco) fica meio transparente e com a cor do desenho, sem aro branco', () => {
  const meio = [140, 149, 197];   /* 50% azul + 50% branco */
  const q = quadro(100, 50, (x, y) => (dentro(x, y, 31, 11, 69, 39) ? AZUL : dentro(x, y, 30, 10, 70, 40) ? meio : BRANCO));
  const r = C.prepararLogo(q);
  assert.equal(r.ok, true, r.motivo);
  const ex = 30 - r.recorte.x, ey = 25 - r.recorte.y;   /* (a coluna da borda suave, no quadro aparado) */
  const a = alfaEm(r.quadro, ex, ey);
  assert.ok(a > 60 && a < 200, 'alfa de meio caminho: ' + a);
  const [rr, gg, bb] = corEm(r.quadro, ex, ey);
  assert.ok(bb > rr && rr < 90, 'a cor da borda é a do desenho, não cinza-claro: ' + [rr, gg, bb]);
});

test('prepararLogo: PNG já transparente passa sem mexer no alfa; logo branco em fundo preto tem luminância alta', () => {
  const t = quadro(80, 40, (x, y) => (dentro(x, y, 20, 10, 60, 30) ? [...AZUL, 255] : [0, 0, 0, 0]));
  const rt = C.prepararLogo(t);
  assert.equal(rt.ok, true, rt.motivo);
  assert.equal(alfaEm(rt.quadro, 22, 12), 255); assert.equal(alfaEm(rt.quadro, 0, 0), 0);
  const claro = quadro(80, 40, (x, y) => (dentro(x, y, 20, 10, 60, 30) ? BRANCO : PRETO));
  const rc = C.prepararLogo(claro);
  assert.equal(rc.ok, true, rc.motivo);
  assert.ok(rc.luminancia > 0.8, 'logo claro: ' + rc.luminancia);
});

test('prepararLogo: foto, fundo sujo, proporção estranha, pequeno e vazio não passam (a prévia usa o nome em texto)', () => {
  let s = 7; const alea = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const foto = quadro(100, 60, () => [Math.floor(alea() * 255), Math.floor(alea() * 255), Math.floor(alea() * 255)]);
  assert.deepEqual([C.prepararLogo(foto).ok, C.prepararLogo(foto).motivo], [false, 'fundo']);
  const larguissimo = quadro(480, 40, (x, y) => (dentro(x, y, 20, 8, 460, 32) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(larguissimo).motivo, 'proporcao');
  const altissimo = quadro(40, 480, (x, y) => (dentro(x, y, 8, 20, 32, 460) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(altissimo).motivo, 'proporcao');
  const pequeno = quadro(16, 16, (x, y) => (dentro(x, y, 4, 4, 12, 12) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(pequeno).motivo, 'pequeno');
  const vazio = quadro(60, 60, () => BRANCO);
  assert.equal(C.prepararLogo(vazio).motivo, 'vazio');
  const cheio = quadro(60, 60, (x, y) => (dentro(x, y, 1, 1, 59, 59) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(cheio).motivo, 'vazio', 'o desenho ocupa quase tudo: não dá para separar do fundo');
});

test('prepararLogo: entrada ruim devolve ok false sem lançar', () => {
  for (const ruim of [null, undefined, {}, { data: [], width: 0, height: 0 }, { data: new Uint8ClampedArray(4), width: 5, height: 5 }, 'x']) {
    const r = C.prepararLogo(ruim);
    assert.equal(r.ok, false);
    assert.equal(typeof r.motivo, 'string');
  }
});

test('prepararLogo: recorte folgado (o logo numa quina da imagem) é aparado até o desenho; desenho minúsculo no meio de muito vazio não passa', () => {
  const folgado = quadro(300, 200, (x, y) => (dentro(x, y, 200, 120, 260, 160) ? AZUL : BRANCO));
  const r = C.prepararLogo(folgado);
  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.quadro.width, 64); assert.equal(r.quadro.height, 44);
  assert.deepEqual(r.recorte, { x: 198, y: 118, w: 64, h: 44 });
  const minusculo = quadro(300, 200, (x, y) => (dentro(x, y, 150, 100, 160, 108) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(minusculo).motivo, 'vazio', 'menos de 2% da imagem: vazio');
  const fino = quadro(300, 200, (x, y) => (dentro(x, y, 20, 90, 280, 100) ? AZUL : BRANCO));
  assert.equal(C.prepararLogo(fino).motivo, 'proporcao', 'depois de aparado vira uma faixa de 264x14: proporção fora');
});

test('prepararLogo: selo de fundo colorido fica inteiro e opaco (tirar o fundo deixaria só as letras)', () => {
  const selo = quadro(100, 60, (x, y) => (dentro(x, y, 30, 20, 70, 40) ? BRANCO : AZUL));
  const r = C.prepararLogo(selo);
  assert.equal(r.ok, true, r.motivo);
  assert.deepEqual(r.recorte, { x: 0, y: 0, w: 100, h: 60 });
  assert.equal(alfaEm(r.quadro, 1, 1), 255, 'o fundo azul do selo continua opaco');
  assert.equal(alfaEm(r.quadro, 50, 30), 255, 'as letras brancas também');
  const largoDemais = quadro(480, 40, () => AZUL);
  assert.equal(C.prepararLogo(largoDemais).ok, false, 'selo colorido comprido demais continua reprovado');
});

test('prepararLogo: logo comprido num recorte folgado passa depois de aparado (a proporção vale para o desenho, não para a moldura)', () => {
  const q = quadro(200, 200, (x, y) => (dentro(x, y, 10, 90, 190, 120) ? AZUL : BRANCO));   /* desenho 180x30 = 6:1, moldura 1:1 */
  const r = C.prepararLogo(q);
  assert.equal(r.ok, true, r.motivo);
  assert.ok(r.quadro.width / r.quadro.height <= 6.5);
});
