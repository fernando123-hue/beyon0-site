/* Desenho sob medida, Fase 3 (a ligação na tela): js/orcamento-cena-tela.js escolhe o lugar e as peças. O dicionário no aparelho escolhe na hora; o que
   ele não pegou vem da reação do servidor (reacao.pecas), conferida de novo aqui pelo catálogo; sem peça que combine, a cena é a de hoje. O arquivo
   do lugar (js/cena-pecas-<lugar>.js) é baixado só quando a cena é daquele lugar, uma vez, de URL constante; se não chegar, a cena de hoje fica,
   sem nova tentativa. Num DOM de mentira, com os módulos REAIS rodando no mesmo contexto quando a tela os "baixa". */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { criarDoc } from './_dom-falso.mjs';

const ler = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
const VET = '/js/cena-pecas-consultorio-vet.js', CONF = '/js/cena-pecas-confeitaria.js';

function montar({ ramo = 'saude', objetivos = [] } = {}) {
  const doc = criarDoc();
  const alvo = doc.createElement('div');
  alvo.id = 'o-nasce-cena';
  alvo.hidden = true;
  const toques = { ramo, objetivos };
  const temporizadores = [];
  const win = { document: doc, setTimeout: (f, ms) => { temporizadores.push({ f, ms }); return temporizadores.length; }, BZToques: { respostas: () => JSON.parse(JSON.stringify(toques)) } };
  win.window = win;
  const ctx = vm.createContext({ window: win, document: doc, JSON, Object, String, Array, Math, Number, RegExp, isFinite, setTimeout });
  vm.runInContext(ler('js/orcamento-cena-tela.js'), ctx);
  const T = win.BZOrcCenaTela;
  const pedidos = () => doc.head.children.map(e => e.src || e.href);
  /* um passo do "download": roda o arquivo real e dispara o load do primeiro pendente; false se não havia nenhum */
  const passo = () => {
    const pend = doc.head.children.find(e => !e._baixado);
    if (!pend) return false;
    pend._baixado = true;
    if (pend.src) vm.runInContext(ler(pend.src.replace(/^\//, '')), ctx);
    if (typeof pend.onload === 'function') pend.onload();
    return true;
  };
  const baixarTudo = () => { for (let n = 0; n < 30 && passo(); n++); };
  return { doc, alvo, win, T, toques, pedidos, passo, baixarTudo, ctx, temporizadores };
}
const ESTADO = (falas, extra = {}) => ({ reacao: true, conversa: { id: 'c1' }, mensagens: falas.map(c => ({ papel: 'visitante', conteudo: c })), ...extra });
const contar = (alvo, classe) => alvo.querySelectorAll('.' + classe).length;

test('o dicionário escolhe na hora: clínica veterinária baixa o arquivo do lugar uma vez e desenha bicho e mesa, sem o móvel de hoje', () => {
  const p = montar();
  p.T.atualizar(ESTADO(['Clínica veterinária, atendemos cães e gatos, somos 3']));
  p.baixarTudo();
  assert.equal(p.pedidos().filter(u => u === VET).length, 1);
  assert.ok(!p.pedidos().includes(CONF), 'o arquivo do outro lugar não vem');
  const svg = p.alvo.children[0];
  assert.equal(svg && svg.tagName, 'svg');
  assert.ok(contar(svg, 'cena__peca') >= 3, 'as peças do vet');
  assert.equal(contar(svg, 'cena__movel'), 0, 'a cadeira de consultório de hoje não aparece');
  assert.equal(contar(svg, 'cena__gente'), 3, 'a equipe segue como antes');
  assert.equal(contar(svg, 'cena__sala'), 1, 'a sala do lugar de hoje fica por baixo');
  assert.equal(svg.querySelectorAll('.cena__ac').length, 0, 'sem oferta, sem ouro: a peça nunca leva ouro');
  p.T.atualizar(ESTADO(['Clínica veterinária, atendemos cães e gatos, somos 3']));
  assert.equal(p.pedidos().filter(u => u === VET).length, 1, 'não baixa de novo');
});

test('confeitaria de brownie: o arquivo da confeitaria, a bancada do código e a sala da cozinha por baixo', () => {
  const p = montar({ ramo: 'alimentacao' });
  p.T.atualizar(ESTADO(['Faço brownie por encomenda']));
  p.baixarTudo();
  assert.ok(p.pedidos().includes(CONF) && !p.pedidos().includes(VET));
  const svg = p.alvo.children[0];
  assert.ok(contar(svg, 'cena__peca') >= 3);
  assert.equal(contar(svg, 'cena__movel'), 1, 'a bancada');
});

test('enquanto o arquivo do lugar não chega, nada novo é desenhado (sem piscar a cena de hoje); chegando, a cena nasce já com as peças', () => {
  const p = montar();
  p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos']));
  for (let n = 0; n < 30; n++) {
    const pend = p.doc.head.children.find(e => !e._baixado);
    if (!pend || pend.src === VET) break;
    p.passo();
  }
  assert.ok(p.pedidos().includes(VET), 'o arquivo do lugar foi pedido');
  assert.equal(p.alvo.children.length, 0, 'o módulo do lugar foi pedido e ainda não chegou: nada desenhado');
  assert.equal(p.alvo.hidden, false, 'o lugar segue reservado');
  p.baixarTudo();
  assert.ok(contar(p.alvo.children[0], 'cena__peca') >= 3);
  assert.equal(contar(p.alvo.children[0], 'cena__movel'), 0, 'nunca houve um quadro com o móvel de hoje');
});

test('o arquivo do lugar falhou: a cena de hoje (o lugar do ramo) fica, sem nova tentativa e sem esconder o lugar', () => {
  const p = montar();
  p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos']));
  for (let n = 0; n < 30; n++) {
    const pend = p.doc.head.children.find(e => !e._baixado);
    if (!pend) break;
    pend._baixado = true;
    if (pend.src === VET) { pend.onerror(); break; }
    if (pend.src) vm.runInContext(ler(pend.src.replace(/^\//, '')), p.ctx);
    if (typeof pend.onload === 'function') pend.onload();
  }
  assert.equal(p.alvo.hidden, false);
  const svg = p.alvo.children[0];
  assert.equal(svg && svg.tagName, 'svg', 'desenhou a cena de hoje');
  assert.equal(contar(svg, 'cena__movel'), 1, 'com o móvel do consultório, como hoje');
  assert.equal(contar(svg, 'cena__peca'), 0);
  const antes = p.pedidos().length;
  p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos', 'Somos 2']));
  assert.equal(p.pedidos().length, antes, 'sem nova tentativa');
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0);
});

test('conexão pendurada (o arquivo do lugar nem chega nem falha): passado o prazo a cena de hoje aparece, sem esperar para sempre', () => {
  const p = montar();
  p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos']));
  for (let n = 0; n < 30; n++) {
    const pend = p.doc.head.children.find(e => !e._baixado);
    if (!pend || pend.src === VET) break;
    p.passo();
  }
  assert.equal(p.alvo.children.length, 0, 'esperando o arquivo');
  const prazo = p.temporizadores.find(t => t.ms >= 3000);
  assert.ok(prazo, 'há um prazo para o arquivo do lugar');
  prazo.f();
  const svg = p.alvo.children[0];
  assert.equal(svg && svg.tagName, 'svg', 'a cena de hoje apareceu');
  assert.equal(contar(svg, 'cena__movel'), 1);
  assert.equal(contar(svg, 'cena__peca'), 0);
  const pend = p.doc.head.children.find(e => e.src === VET);
  vm.runInContext(ler(VET.replace(/^\//, '')), p.ctx);
  pend.onload();
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0, 'chegou tarde: o prazo já valeu, a cena de hoje fica');
});

test('sem peça que combine (barbearia, ramo sem lugar novo): nenhum arquivo de lugar é pedido e a cena é a de hoje', () => {
  const p = montar({ ramo: 'beleza' });
  p.T.atualizar(ESTADO(['Barbearia, somos 2']));
  p.baixarTudo();
  assert.ok(!p.pedidos().some(u => /cena-pecas-(?:consultorio-vet|confeitaria)\.js$/.test(u)), 'nenhum arquivo de lugar');
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0);
  assert.equal(contar(p.alvo.children[0], 'cena__movel'), 1);
});

test('a gente na sala empurra as peças para a direita (a zona livre começa depois da última pessoa)', () => {
  const sem = montar({ ramo: 'alimentacao' }), com = montar({ ramo: 'alimentacao' });
  sem.T.atualizar(ESTADO(['Faço brownie por encomenda'])); sem.baixarTudo();
  com.T.atualizar(ESTADO(['Faço brownie por encomenda, somos 3'])); com.baixarTudo();
  const x = svg => Math.min(...svg.querySelectorAll('.cena__peca').map(g => Number(/translate\(([-\d.]+)/.exec(g.children[0].getAttribute('transform'))[1])));
  assert.equal(contar(com.alvo.children[0], 'cena__gente'), 3);
  assert.ok(x(com.alvo.children[0]) > x(sem.alvo.children[0]), 'com gente, as peças começam mais à direita');
  assert.ok(x(com.alvo.children[0]) >= 190, 'depois da pessoa mais à direita (x 189)');
});

test('o catálogo ou o dicionário das peças não chegaram: a cena de hoje aparece do mesmo jeito, nada some e nada quebra', () => {
  for (const falho of ['js/cena-pecas.js', 'js/cena-pecas-dicionario.js']) {
    const p = montar();
    p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos, somos 2']));
    for (let n = 0; n < 30; n++) {
      const pend = p.doc.head.children.find(e => !e._baixado);
      if (!pend) break;
      pend._baixado = true;
      if (pend.src === falho) { pend.onerror(); continue; }
      if (pend.src && /cena-pecas/.test(pend.src) && falho === 'js/cena-pecas.js') { pend.onerror(); continue; }
      if (pend.src) vm.runInContext(ler(pend.src.replace(/^\//, '')), p.ctx);
      if (typeof pend.onload === 'function') pend.onload();
    }
    assert.equal(p.alvo.hidden, false, falho);
    const svg = p.alvo.children[0];
    assert.equal(svg && svg.tagName, 'svg', falho + ': a cena de hoje');
    assert.equal(contar(svg, 'cena__movel'), 1);
    assert.equal(contar(svg, 'cena__gente'), 2);
    assert.equal(p.T.pedirPecas('Atendemos pets com carinho'), null, 'sem catálogo, nada a pedir');
    assert.equal(p.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, 'Atendemos pets'), false);
  }
});

test('módulo opcional que CARREGA mas lança ao executar (o global nunca nasce): a cena de hoje aparece do mesmo jeito, nada some', () => {
  for (const quebrado of ['js/cena-pecas.js', 'js/cena-pecas-dicionario.js']) {
    const p = montar();
    p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos, somos 2']));
    for (let n = 0; n < 30; n++) {
      const pend = p.doc.head.children.find(e => !e._baixado);
      if (!pend) break;
      pend._baixado = true;
      if (pend.src && pend.src.endsWith(quebrado)) { if (typeof pend.onload === 'function') pend.onload(); continue; }   /* o script "chegou" e não definiu nada */
      if (pend.src && /cena-pecas/.test(pend.src) && quebrado === 'js/cena-pecas.js') { if (typeof pend.onload === 'function') pend.onload(); continue; }
      if (pend.src) vm.runInContext(ler(pend.src.replace(/^\//, '')), p.ctx);
      if (typeof pend.onload === 'function') pend.onload();
    }
    assert.equal(p.alvo.hidden, false, quebrado + ': a cena não se esconde');
    const svg = p.alvo.children[0];
    assert.equal(svg && svg.tagName, 'svg', quebrado + ': a cena de hoje');
    assert.equal(contar(svg, 'cena__gente'), 2);
  }
});

test('callbacks do arquivo do lugar que lançam ao desenhar não viram erro solto na página', () => {
  const p = montar();
  p.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos, somos 2']));
  for (let n = 0; n < 30; n++) { const pend = p.doc.head.children.find(e => !e._baixado); if (!pend || pend.src === VET) break; pend._baixado = true; if (pend.src) vm.runInContext(ler(pend.src.replace(/^\//, '')), p.ctx); if (typeof pend.onload === 'function') pend.onload(); }
  const pend = p.doc.head.children.find(e => !e._baixado && e.src === VET);
  assert.ok(pend, 'o arquivo do lugar foi pedido');
  p.win.BZCenaDesenho = { desenhar: () => { throw new Error('canvas quebrado'); } };   /* o desenho lança: a cena é enfeite, o callback não pode propagar */
  pend._baixado = true;
  vm.runInContext(ler(VET.replace(/^\//, '')), p.ctx);
  assert.doesNotThrow(() => pend.onload());
  const outro = montar();
  outro.T.atualizar(ESTADO(['Clínica veterinária, cães e gatos, somos 2']));
  for (let n = 0; n < 30; n++) { const q = outro.doc.head.children.find(e => !e._baixado); if (!q || q.src === VET) break; q._baixado = true; if (q.src) vm.runInContext(ler(q.src.replace(/^\//, '')), outro.ctx); if (typeof q.onload === 'function') q.onload(); }
  const q = outro.doc.head.children.find(e => !e._baixado && e.src === VET);
  outro.win.BZCenaDesenho = { desenhar: () => { throw new Error('canvas quebrado'); } };
  q._baixado = true;
  assert.doesNotThrow(() => q.onerror());
  assert.doesNotThrow(() => outro.temporizadores.forEach(t => t.f()));
});

/* ---------- o que o dicionário não pegou: a reação do servidor ---------- */
test('pedirPecas: só pede quando o aparelho não soube, o ramo tem lugar novo e a cena está pronta; só leva o ramo (código)', () => {
  const p = montar({ ramo: 'saude' });
  assert.equal(p.T.pedirPecas('Atendemos pets com carinho há dez anos'), null, 'desligada/sem módulos: nada');
  p.T.atualizar(ESTADO(['Oi']));
  assert.equal(p.T.pedirPecas('Atendemos pets com carinho há dez anos'), null, 'os módulos ainda não chegaram');
  p.baixarTudo();
  assert.equal(JSON.stringify(p.T.pedirPecas('Atendemos pets com carinho há dez anos')), '{"ramo":"saude"}');
  assert.equal(p.T.pedirPecas('Clínica veterinária, cães e gatos'), null, 'o dicionário já sabe');
  assert.equal(p.T.pedirPecas('   '), null);
  assert.equal(p.T.pedirPecas(null), null);
  p.toques.ramo = 'beleza';
  assert.equal(p.T.pedirPecas('Atendemos pets com carinho há dez anos'), null, 'beleza não tem lugar novo');
  p.toques.ramo = null;
  assert.equal(p.T.pedirPecas('Atendemos pets com carinho há dez anos'), null, 'sem ramo');
  p.toques.ramo = 'saude';
  p.T.atualizar({ reacao: false, conversa: { id: 'c1' }, mensagens: [] });
  assert.equal(p.T.pedirPecas('Atendemos pets com carinho há dez anos'), null, 'mapa vivo desligado');
});

test('receberPecas: as peças e o lugar da reação entram na cena depois do envio, conferidos pelo catálogo; o resto é descartado em silêncio', () => {
  const p = montar({ ramo: 'saude' });
  const FALA = 'Atendemos pets com carinho há dez anos';
  p.T.atualizar(ESTADO(['Oi']));
  p.baixarTudo();
  assert.equal(p.T.receberPecas({ pecas: ['gato', 'brownie', 'dragao', 'pata'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, FALA), true);
  p.T.atualizar(ESTADO([FALA]));
  p.baixarTudo();
  assert.ok(p.pedidos().includes(VET), 'o arquivo do lugar escolhido pelo servidor');
  const svg = p.alvo.children[0];
  assert.equal(contar(svg, 'cena__peca'), 2, 'só gato e pata passam: brownie é de outro lugar e dragao não existe');
  assert.equal(contar(svg, 'cena__movel'), 0);
});

test('receberPecas recusa o que não confere: ramo trocado, lugar que não combina, código fora do catálogo, lixo, texto de outra frase', () => {
  const p = montar({ ramo: 'saude' });
  p.T.atualizar(ESTADO(['Oi']));
  p.baixarTudo();
  const FALA = 'Atendemos pets com carinho há dez anos';
  for (const ruim of [null, undefined, 'x', [], {}, { pecas: [] }, { pecas: ['gato'] }, { pecas: ['gato'], lugar_pecas: 'cozinha' }, { pecas: ['gato'], lugar_pecas: 'confeitaria' },
    { pecas: ['dragao'], lugar_pecas: 'consultorio_vet' }, { pecas: 'gato', lugar_pecas: 'consultorio_vet' }, { pecas: ['gato'], lugar_pecas: '__proto__' }, { pecas: ['gato'], lugar_pecas: ['consultorio_vet'] }])
    assert.equal(p.T.receberPecas(ruim, { ramo: 'saude' }, FALA), false, JSON.stringify(ruim));
  assert.equal(p.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'alimentacao' }, FALA), false, 'a resposta é de outro ramo (o toque mudou no caminho)');
  assert.equal(p.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, ''), false);
  p.T.atualizar(ESTADO([FALA]));
  p.baixarTudo();
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0, 'nada guardado: a cena é a de hoje');
  /* a frase guardada só vale se foi ENVIADA: outra fala não a traz */
  assert.equal(p.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, 'Atendemos pets com carinho'), true);
  p.T.atualizar(ESTADO(['Outra coisa inteira']));
  p.baixarTudo();
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0, 'a frase não foi enviada: não vale');
  p.T.atualizar(ESTADO(['Atendemos pets com carinho há dez anos, somos 2']));
  p.baixarTudo();
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 1, 'enviada (dentro de uma fala maior): vale');
});

test('o dicionário ganha da reação do servidor; ramo trocado depois, a reação sai de cena', () => {
  const p = montar({ ramo: 'saude' });
  p.T.atualizar(ESTADO(['Oi']));
  p.baixarTudo();
  const FALA = 'Clínica veterinária só de gatos';
  p.T.receberPecas({ pecas: ['pata'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, FALA);
  p.T.atualizar(ESTADO([FALA]));
  p.baixarTudo();
  const nomes = contar(p.alvo.children[0], 'cena__peca');
  assert.ok(nomes >= 3, 'o dicionário completou as peças (gato e padrão), não só a pata do servidor: ' + nomes);
  const q = montar({ ramo: 'saude' });
  q.T.atualizar(ESTADO(['Oi'])); q.baixarTudo();
  const F2 = 'Atendemos pets com carinho há dez anos';
  q.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, F2);
  q.T.atualizar(ESTADO([F2])); q.baixarTudo();
  assert.equal(contar(q.alvo.children[0], 'cena__peca'), 1);
  q.toques.ramo = 'alimentacao';
  q.doc.dispatchEvent({ type: 'bz:respostas', detail: { ramo: 'alimentacao' } });
  assert.equal(contar(q.alvo.children[0], 'cena__peca'), 0, 'outro ramo: a reação do ramo velho não vale');
});

test('outra conversa (Recomeçar): a reação guardada da conversa velha sai', () => {
  const p = montar({ ramo: 'saude' });
  const F2 = 'Atendemos pets com carinho há dez anos';
  p.T.atualizar(ESTADO(['Oi'])); p.baixarTudo();
  p.T.receberPecas({ pecas: ['gato'], lugar_pecas: 'consultorio_vet' }, { ramo: 'saude' }, F2);
  p.T.atualizar(ESTADO([F2], { conversa: { id: 'c2' } }));
  p.baixarTudo();
  assert.equal(contar(p.alvo.children[0], 'cena__peca'), 0);
});

test('a tela envia só o que o servidor aceita: o corpo do pedido da reação leva o ramo (código) e mais nada do texto', () => {
  const p = montar({ ramo: 'saude' });
  p.T.atualizar(ESTADO(['Oi'])); p.baixarTudo();
  const pedido = p.T.pedirPecas('Atendemos pets com carinho há dez anos');
  assert.equal(JSON.stringify(Object.keys(pedido)), '["ramo"]');
  assert.ok(Object.isFrozen(pedido));
});

test('a fonte da tela continua ES5, sem DOM novo nem texto no desenho; as peças vêm do catálogo, não de texto da pessoa', () => {
  const fonte = ler('js/orcamento-cena-tela.js');
  assert.ok(!/innerHTML|=>|\blet\b|\bconst\b|`/.test(fonte));
  assert.match(fonte, /BZCenaPecasDicionario/);
  assert.match(fonte, /LUGAR_INFO/);
  assert.ok(!/cena-pecas-(?:vet|confeitaria|consultorio)/.test(fonte), 'a URL do lugar sai do catálogo (LUGAR_INFO), não de uma lista aqui');
});
