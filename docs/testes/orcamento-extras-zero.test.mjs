/* OS EXTRAS NA CONVERSA COM O ZERO na tela (js/orcamento-extras-zero.js; dono, 24/11, opção A), num DOM de mentira mínimo: logo depois do
   preço do Zero, 2 ou 3 cartões dentro da conversa; um toque inclui, outro tira; o total aparece e é anunciado; o preço é sempre o do servidor.
   Texto mínimo (o dono odeia texto demais): no cartão só o nome curto e o preço; uma fala curta antes (teto de palavras travado aqui).
   O comportamento na página real é provado pelo E2E (docs/e2e-orcamento.mjs, CONSULTOR=1). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { montarConversa, tique, puro } from './_dom-falso.mjs';

const FONTE = fs.readFileSync(new URL('../../js/orcamento-extras-zero.js', import.meta.url), 'utf8');
const FATORES = { formato: 'institucional', paginas: null, urgencia: false, adicionais: {}, complexidade: 'normal' };
const LISTA = (o = {}) => ({ versao: 'v1', fatores: FATORES, total: 7900, extras: [
  { chave: 'agendamento', nome: 'Agendamento pelo site', frase: 'O cliente escolhe o dia e o horário pelo site.', valor: 450, incluido: false, indicado: true },
  { chave: 'textos', nome: 'Nós escrevemos os textos', frase: 'Nós escrevemos os textos de cada página.', valor: 1750, incluido: false, indicado: false },
  { chave: 'imagens', nome: 'Nós escolhemos as imagens', frase: 'Nós escolhemos as fotos.', valor: 250, incluido: false, indicado: false }
], ...o });
const comAgendamento = () => {
  const l = LISTA();
  return { ...l, fatores: { ...FATORES, adicionais: { agendamento: 1 } }, total: 8350, estimativa: { valor_total: 8350 }, extras: l.extras.map(x => x.chave === 'agendamento' ? { ...x, incluido: true } : x) };
};
const ESTADO = (o = {}) => ({ conversa: { etapa: 'estimativa', tem_contato: false, briefing: { fluxo_conversa: true } }, estimativa: { valor_total: 7900, fatores: FATORES }, pedido: null, ...o });

function montar({ listar = async () => LISTA(), alternar = async () => comAgendamento(), consultor = true, liberar = true } = {}) {
  const chamadas = { listar: 0, alternar: [] }, releituras = [];
  const p = montarConversa({ modulos: ['js/orcamento-extras-zero.js'], api: {
    extrasSugeridos: () => { chamadas.listar++; return listar(); },
    alternarExtra: d => { chamadas.alternar.push(puro(d)); return alternar(d); }
  } });
  p.T.iniciar({ consultor });
  p.T.entregues();
  if (liberar) p.T.liberarValor();
  const X = p.win.BZExtrasZero;
  const atualizar = E => X.atualizar(E, { reler: () => { releituras.push(1); return Promise.resolve(); } });
  const caixa = () => p.log.querySelector('.orc-xz');
  const cartoes = () => (caixa() ? caixa().querySelectorAll('.orc-xz__op') : []);
  const cartao = chave => cartoes().find(b => b.getAttribute('data-extra') === chave);
  const visivel = no => (no.classList.contains('sr-only') ? '' : no._texto + no.children.map(visivel).join(''));
  const total = () => caixa().querySelector('.orc-xz__total').textContent;
  return { p, X, chamadas, releituras, atualizar, caixa, cartoes, cartao, visivel, total };
}

test('logo depois do preço do Zero: uma fala curta e 2 ou 3 cartões com o nome curto e o preço, num grupo rotulado, e o total', async () => {
  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  assert.equal(m.chamadas.listar, 1);
  const li = m.caixa();
  assert.ok(li, 'os cartões entram na conversa');
  assert.equal(m.p.log.lastElementChild, li, 'no fim da conversa, logo depois da fala do preço');
  assert.ok(li.hasAttribute('data-toque') && li.hasAttribute('data-toque-tardio'), 'sobrevivem ao redesenho da conversa e voltam depois das falas');
  const grupo = li.querySelector('.orc-xz__ops');
  assert.equal(grupo.getAttribute('role'), 'group');
  const fala = m.p.doc.getElementById(grupo.getAttribute('aria-labelledby'));
  assert.ok(fala && li.contains(fala), 'o grupo é rotulado pela fala curta');
  assert.equal(m.cartoes().length, 3);
  assert.deepEqual(m.cartoes().map(b => b.tagName + ':' + b.type + ':' + b.getAttribute('aria-pressed')), ['button:button:false', 'button:button:false', 'button:button:false']);
  assert.deepEqual(m.cartoes().map(b => b.children.map(m.visivel).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()), ['Agendamento pelo site + R$ 450', 'Nós escrevemos os textos + R$ 1.750', 'Nós escolhemos as imagens + R$ 250'],
    'à vista, só o nome curto e o preço');
  assert.ok(m.cartao('agendamento').textContent.includes('O cliente escolhe o dia'), 'a frase da tabela vai só para o leitor de tela');
  assert.ok(m.cartao('agendamento').classList.contains('is-indicado') && !m.cartao('textos').classList.contains('is-indicado'), 'o indicado marcado de leve');
  assert.match(m.total(), /Total\s*R\$\s*7\.900/);
});

test('TEXTO MÍNIMO: a fala antes dos cartões tem no máximo 10 palavras, sem cara de vendedor; o total, uma palavra e o número', async () => {
  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  const fala = m.caixa().querySelector('.orc-xz__fala').textContent.trim();
  assert.ok(fala.length > 0);
  assert.ok(fala.split(/\s+/).length <= 10, 'fala com ' + fala.split(/\s+/).length + ' palavras: "' + fala + '"');
  assert.doesNotMatch(fala, /!|aproveite|imperd|promo|últim|agora mesmo|não perca|oferta|exclusiv/i, 'sem pressão nem urgência falsa');
  assert.equal(m.visivel(m.caixa().querySelector('.orc-xz__total')).replace(/\s+/g, ' ').trim().split(' ').length, 3, '"Total R$ 7.900"');
});

test('um toque inclui (o servidor recalcula), o total muda e é anunciado; outro toque tira; a página relê o estado', async () => {
  let n = 0;
  const m = montar({ alternar: async d => (++n, d.incluir ? comAgendamento() : { ...LISTA(), estimativa: { valor_total: 7900 } }) });
  m.atualizar(ESTADO());
  await tique(); await tique();
  const b = m.cartao('agendamento');
  b.focus();
  b.clicar();
  assert.equal(b.getAttribute('aria-pressed'), 'true', 'o toque responde na hora');
  assert.equal(m.caixa().querySelector('.orc-xz__ops').getAttribute('aria-busy'), 'true');
  assert.deepEqual(m.chamadas.alternar, [{ chave: 'agendamento', incluir: true, versao: 'v1' }], 'só a chave, o sim e a versão da tabela: nenhum preço sai da tela');
  await tique(); await tique();
  assert.match(m.total(), /R\$\s*8\.350/);
  assert.ok(m.p.anuncios.some(a => /incluído/i.test(a) && /8\.350/.test(a)), 'a mudança de preço é anunciada: ' + JSON.stringify(m.p.anuncios));
  assert.equal(m.releituras.length, 1, 'a página relê o estado (o cartão do preço acompanha)');
  assert.equal(m.caixa().querySelector('.orc-xz__ops').getAttribute('aria-busy'), null);
  assert.equal(m.p.doc.activeElement, m.cartao('agendamento'), 'o foco fica no cartão');
  m.cartao('agendamento').clicar();
  assert.deepEqual(m.chamadas.alternar.at(-1), { chave: 'agendamento', incluir: false, versao: 'v1' });
  await tique(); await tique();
  assert.equal(m.cartao('agendamento').getAttribute('aria-pressed'), 'false');
  assert.match(m.total(), /R\$\s*7\.900/);
  assert.ok(m.p.anuncios.some(a => /retirado/i.test(a) && /7\.900/.test(a)));
});

test('um toque por vez: com um em voo, o outro não sai', async () => {
  let soltar;
  const m = montar({ alternar: () => new Promise(r => { soltar = () => r(comAgendamento()); }) });
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.cartao('agendamento').clicar();
  m.cartao('imagens').clicar();
  m.cartao('agendamento').clicar();
  assert.equal(m.chamadas.alternar.length, 1);
  assert.equal(m.cartao('imagens').getAttribute('aria-pressed'), 'false');
  soltar(); await tique(); await tique();
  assert.equal(m.cartao('agendamento').getAttribute('aria-pressed'), 'true');
});

test('falha: o cartão volta ao que era, o erro aparece na conversa e o foco não se perde; a tabela que mudou faz listar de novo', async () => {
  const m = montar({ alternar: async () => { throw Object.assign(new Error('O serviço está lento agora.'), { status: 503 }); } });
  m.atualizar(ESTADO());
  await tique(); await tique();
  const b = m.cartao('imagens');
  b.focus(); b.clicar();
  await tique(); await tique();
  await new Promise(r => setTimeout(r, 80));
  assert.equal(b.getAttribute('aria-pressed'), 'false', 'volta ao que era');
  const erro = m.caixa().querySelector('.orc-xz__erro');
  assert.equal(erro.getAttribute('role'), 'alert');
  assert.match(erro.textContent, /lento/);
  assert.match(m.total(), /7\.900/, 'o total segue o último do servidor');
  assert.equal(m.p.doc.activeElement, b);
  assert.equal(m.releituras.length, 0);

  const t = montar({ alternar: async () => { throw Object.assign(new Error('A tabela mudou.'), { status: 409, dados: { versao_nova: 'v2' } }); } });
  t.atualizar(ESTADO());
  await tique(); await tique();
  t.cartao('imagens').clicar();
  await tique(); await tique(); await tique();
  assert.equal(t.chamadas.listar, 2, 'lista de novo com a tabela de agora');
});

test('segue o servidor: a mesma estimativa não lista de novo; o Zero estimou outra (outra mensagem) e os cartões se acertam no lugar', async () => {
  const m = montar({ listar: async () => (m && m.chamadas.listar > 1 ? comAgendamento() : LISTA()) });
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.atualizar(ESTADO({ estimativa: { valor_total: 7900, fatores: { complexidade: 'normal', adicionais: {}, urgencia: false, paginas: null, formato: 'institucional' } } }));
  await tique();
  assert.equal(m.chamadas.listar, 1, 'as mesmas chaves em outra ordem (o jsonb do banco) são a mesma estimativa');
  m.atualizar(ESTADO({ estimativa: { valor_total: 8350, fatores: { ...FATORES, adicionais: { agendamento: 1 } } } }));
  await tique(); await tique();
  assert.equal(m.chamadas.listar, 2);
  assert.equal(m.p.log.querySelectorAll('.orc-xz').length, 1, 'um bloco só');
  assert.equal(m.cartao('agendamento').getAttribute('aria-pressed'), 'true');
  assert.match(m.total(), /8\.350/);
});

test('depois de incluir, a releitura com a estimativa nova não pede a lista de novo', async () => {
  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.cartao('agendamento').clicar();
  await tique(); await tique();
  m.atualizar(ESTADO({ estimativa: { valor_total: 8350, fatores: { ...FATORES, adicionais: { agendamento: 1 } } } }));
  await tique();
  assert.equal(m.chamadas.listar, 1);
});

test('só com o Zero, com o valor liberado e antes dos detalhes do pedido; depois deles os cartões ficam como registro, sem mudar mais nada', async () => {
  const sem = montar({ consultor: false });
  sem.atualizar(ESTADO()); await tique();
  assert.equal(sem.chamadas.listar, 0, 'sem o consultor, o fluxo de toques de hoje (os extras dele) segue igual');
  const retido = montar({ liberar: false });
  retido.atualizar(ESTADO()); await tique();
  assert.equal(retido.chamadas.listar, 0, 'com o valor retido, nada');
  const vazio = montar({ listar: async () => LISTA({ extras: [] }) });
  vazio.atualizar(ESTADO()); await tique(); await tique();
  assert.equal(vazio.caixa(), null, 'sem sugestão, nada entra na conversa');
  const semPreco = montar();
  semPreco.atualizar(ESTADO({ estimativa: null })); await tique();
  assert.equal(semPreco.chamadas.listar, 0);

  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.atualizar(ESTADO({ conversa: { etapa: 'contato', tem_contato: true, briefing: { fluxo_conversa: true } } }));
  await tique();
  assert.ok(m.caixa(), 'fica na conversa');
  assert.ok(m.cartoes().every(b => b.disabled), 'travados');
  m.cartao('imagens').clicar();
  assert.equal(m.chamadas.alternar.length, 0);
  assert.equal(m.chamadas.listar, 1);
});

/* (revisão técnica 2) a lista que chega atrasada não desfaz o resultado de um toque que começou depois dela */
test('uma lista atrasada não sobrescreve o resultado do toque', async () => {
  let soltarLista = null;
  const m = montar({ listar: () => (m && m.chamadas.listar > 1 ? new Promise(r => { soltarLista = () => r(LISTA()); }) : Promise.resolve(LISTA())) });
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.atualizar(ESTADO({ estimativa: { valor_total: 7900, fatores: { ...FATORES, urgencia: true } } }));
  await tique();
  assert.equal(m.chamadas.listar, 2, 'a lista nova saiu e está em voo');
  m.cartao('agendamento').clicar();
  await tique(); await tique();
  assert.match(m.total(), /8\.350/);
  soltarLista(); await tique(); await tique();
  assert.equal(m.cartao('agendamento').getAttribute('aria-pressed'), 'true', 'o cartão segue o toque');
  assert.match(m.total(), /8\.350/, 'o total segue o toque');
});

/* (revisão técnica 3) travar é só para o pedido feito; um estado passageiro (sem estimativa por um instante) não trava para sempre */
test('estado passageiro não trava os cartões; o pedido feito, sim', async () => {
  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.atualizar(ESTADO({ estimativa: null }));
  await tique();
  assert.ok(m.cartoes().every(b => !b.disabled), 'sem estimativa por um instante: nada travado');
  m.atualizar(ESTADO());
  await tique();
  m.cartao('agendamento').clicar();
  assert.equal(m.chamadas.alternar.length, 1, 'segue tocável');
  await tique(); await tique();
  m.atualizar(ESTADO({ pedido: { status: 'confirmado' } }));
  await tique();
  assert.ok(m.cartoes().every(b => b.disabled), 'com o pedido feito: travados');
});

/* (revisões técnica 1 e de segurança B1, na tela) enquanto o Zero pensa, o toque espera: os cartões ficam aria-disabled e o clique não sai */
test('enquanto o Zero pensa, os cartões esperam (aria-disabled, sem perder o foco)', async () => {
  const m = montar();
  m.atualizar(ESTADO());
  await tique(); await tique();
  m.p.doc.dispatchEvent({ type: 'bz:pensando', detail: { ativo: true } });
  const b = m.cartao('imagens');
  b.focus();
  assert.equal(b.getAttribute('aria-disabled'), 'true');
  assert.equal(b.disabled, false, 'nunca disabled: o foco fica');
  b.clicar();
  assert.equal(m.chamadas.alternar.length, 0);
  m.p.doc.dispatchEvent({ type: 'bz:pensando', detail: { ativo: false } });
  assert.equal(b.getAttribute('aria-disabled'), null);
  b.clicar();
  assert.equal(m.chamadas.alternar.length, 1);
});

test('a fonte: ES5, todo texto por textContent, sem estilo inline', () => {
  assert.doesNotMatch(FONTE, /=>|\blet\b|\bconst\b|`|class\s+\w+\s*\{/, 'ES5 sintático, como os outros módulos da conversa');
  assert.doesNotMatch(FONTE, /innerHTML|outerHTML|insertAdjacentHTML|\.style\b|setAttribute\(\s*'style'/);
});

/* ---------- orçamento no chat, parte 1 (spec 2026-12-10): o que morava na coluna do radar vem para o bloco da conversa ---------- */
const ESTADO_VALOR = () => ESTADO({ estimativa: { valor_total: 7900, sinal: 2370, fatores: FATORES } });
function comDetalhes(m) {
  const cheio = m.p.doc.createElement('div'); cheio.id = 'o-est-cheio';
  const mais = m.p.doc.createElement('div'); mais.id = 'o-est-mais'; mais.hidden = true;
  cheio.appendChild(mais);
  const est = m.p.doc.createElement('div'); est.id = 'o-est';
  est.appendChild(cheio);
  return { est, cheio, mais };
}
const comLimpo = (m, limpo) => E => m.X.atualizar(E, { reler: () => Promise.resolve(), limpo: () => limpo.sim });

test('chat limpo: se a lista de extras falha, o bloco nasce mesmo assim com o total, a entrada e o "Quero" (senão não há como pedir)', async () => {
  const m = montar({ listar: async () => { throw Object.assign(new Error('fora'), { status: 503 }); } });
  const limpo = { sim: true };
  comLimpo(m, limpo)(ESTADO_VALOR());
  await tique(); await tique();
  const li = m.caixa();
  assert.ok(li && !li.hidden, 'o bloco está na conversa');
  assert.match(m.total(), /7\.900/);
  assert.match(m.total(), /Entrada para destravar: R\$\s?2\.370/);
  assert.ok(!li.querySelector('.orc-xz__quero').hidden, 'o "Quero" à vista');
  assert.ok(li.querySelector('.orc-xz__fala').hidden && li.querySelector('.orc-xz__ops').hidden, 'sem extras, sem a fala que os oferece');
  li.querySelector('.orc-xz__quero').clicar();
  /* sem o chat limpo: como hoje, a falha não monta nada */
  const h = montar({ listar: async () => { throw new Error('fora'); } });
  h.atualizar(ESTADO_VALOR());
  await tique(); await tique();
  assert.equal(h.caixa(), null);
});

test('chat limpo: se a lista recarrega e falha, os extras que já estavam na tela ficam (a pessoa pode ter incluído algum)', async () => {
  let n = 0;
  const m = montar({ listar: async () => { n += 1; if (n === 1) return { versao: 'v7', extras: [{ chave: 'a', nome: 'Extra A', valor: 250, incluido: true }], total: 8150, entrada: 3260 }; throw new Error('fora'); } });
  const limpo = { sim: true };
  comLimpo(m, limpo)(ESTADO_VALOR());
  await tique(); await tique();
  comLimpo(m, limpo)(ESTADO({ estimativa: { valor_total: 8150, sinal: 3260, fatores: { ...FATORES, outro: 1 } } }));
  await tique(); await tique();
  assert.equal(n, 2, 'a lista foi pedida de novo');
  assert.equal(m.caixa().querySelector('.orc-xz__ops').children.length, 1, 'o cartão do extra continua');
  assert.match(m.total(), /8\.150/);
});

test('chat limpo: com o bloco travado (dados já enviados), o total e a entrada acompanham o preço novo, que na coluna não aparece mais', async () => {
  const m = montar();
  comDetalhes(m);
  const limpo = { sim: true };
  comLimpo(m, limpo)(ESTADO_VALOR());
  await tique(); await tique();
  comLimpo(m, limpo)(ESTADO({ conversa: { etapa: 'contato', tem_contato: true, briefing: { fluxo_conversa: true } }, estimativa: { valor_total: 9100, sinal: 2730, fatores: FATORES } }));
  assert.match(m.total(), /9\.100/);
  assert.match(m.total(), /Entrada para destravar: R\$\s?2\.730/);
  assert.ok(m.cartoes().every(b => b.disabled), 'segue travado');
});

test('chat limpo: "Ver como o valor é formado" vira um details dentro do bloco, com os detalhes do preço; sem o chat limpo, eles voltam ao lugar', async () => {
  const m = montar();
  const { est, cheio, mais } = comDetalhes(m);
  const limpo = { sim: true };
  comLimpo(m, limpo)(ESTADO_VALOR());
  await tique(); await tique();
  const det = m.caixa().querySelector('.orc-xz__detalhes');
  assert.ok(det && det.tagName === 'details', 'o details no bloco');
  assert.equal(det.querySelector('summary').textContent, 'Ver como o valor é formado');
  assert.equal(cheio.parentNode, det, 'o cartão do preço inteiro (prazo, itens, formato) vai junto');
  assert.equal(mais.hidden, false, 'aberto o details, os detalhes aparecem');
  limpo.sim = false;
  m.X.arrumar();
  assert.equal(cheio.parentNode, est, 'de volta à coluna do preço');
  assert.equal(mais.parentNode, cheio);
  assert.equal(mais.hidden, true, 'fechado, como o botão do radar o deixa');
  assert.ok(det.hidden, 'o details vazio sai de cena');
  /* sem o chat limpo desde o começo: nada muda (sem details) */
  const h = montar();
  comDetalhes(h);
  h.atualizar(ESTADO_VALOR());
  await tique(); await tique();
  assert.equal(h.caixa().querySelector('.orc-xz__detalhes'), null);
});

test('chat limpo: a página liga o CSS e ele esconde botões, barra e radar só com a classe; sem desfoque', () => {
  const html = fs.readFileSync(new URL('../../orcamento.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="css\/orcamento-chat-limpo\.css" \/>/);
  const css = fs.readFileSync(new URL('../../css/orcamento-chat-limpo.css', import.meta.url), 'utf8');
  assert.match(css, /\.is-chat-limpo \.orc-painel > \.orc-est:not\(:has\(#o-est-cheio:not\(\[hidden\]\)\)\)/, 'o quadro do preço vazio (ou já levado à conversa) sai da coluna');
  for (const sel of ['#o-rde', '#o-est-acoes', '#o-est-vazio', '#o-sugestao', '#o-peca', '#o-atalhos', '.orc-etapas[data-n="1"]']) {
    assert.ok(css.includes('.is-chat-limpo ' + sel), sel);
  }
  assert.doesNotMatch(css, /blur|backdrop-filter|drop-shadow/i);
});

/* ---------- os modelos e os ajustes dentro da conversa (orçamento no chat, parte 2; js/orcamento-na-conversa.js), num mini-DOM com o que o módulo usa ---------- */
function miniDom(largura) {
  const no = (tag, id) => {
    const attrs = {}, classes = new Set();
    const n = {
      tag, id: id || '', hidden: false, children: [], parentNode: null, className: '',
      setAttribute(k, v) { attrs[k] = String(v); }, hasAttribute: k => k in attrs,
      get nextSibling() { const p = n.parentNode; if (!p) return null; return p.children[p.children.indexOf(n) + 1] || null; },
      get lastElementChild() { return n.children[n.children.length - 1] || null; },
      insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); const i = ref ? n.children.indexOf(ref) : -1; if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); c.parentNode = n; return c; },
      appendChild(c) { return n.insertBefore(c, null); },
      removeChild(c) { n.children = n.children.filter(x => x !== c); c.parentNode = null; return c; },
      compareDocumentPosition(o) { const p = n.parentNode; if (!p || o.parentNode !== p) return 1; return p.children.indexOf(o) < p.children.indexOf(n) ? 2 : 4; },
      get isConnected() { return true; }
    };
    return n;
  };
  const porId = {};
  const registrar = n => { if (n.id) porId[n.id] = n; return n; };
  const raiz = { classList: { set: new Set(), toggle(c, f) { if (f) this.set.add(c); else this.set.delete(c); } } };
  const doc = { documentElement: raiz, getElementById: id => porId[id] || null, createElement: t => no(t), activeElement: null, body: no('body') };
  const log = registrar(no('ol', 'o-log')), pagina = no('main', 'pagina');
  const fala = no('li'); log.appendChild(fala);
  const bloco = id => registrar(no('section', id));
  const direcoes = bloco('o-direcoes'), ajustes = bloco('o-ajustes'), escopo = bloco('o-escopo');
  direcoes.hidden = ajustes.hidden = escopo.hidden = true;
  [direcoes, ajustes, escopo].forEach(b => pagina.appendChild(b));
  const win = {};
  win.window = win;
  const ouvintes = [], mq = { matches: largura === undefined || largura < 900, addEventListener: (_, f) => ouvintes.push(f) };
  if (largura !== undefined) win.matchMedia = () => mq;
  vm.runInNewContext(fs.readFileSync(new URL('../../js/orcamento-na-conversa.js', import.meta.url), 'utf8'), { window: win, document: doc });
  return { N: win.BZNaConversa, log, pagina, direcoes, ajustes, escopo, fala, raiz, no, doc, porId, mudarLargura: l => { mq.matches = l < 900; ouvintes.forEach(f => f()); } };
}

test('na conversa: com a chave, o bloco só entra quando está à vista, na ordem dos passos, e o resumo não se mexe', () => {
  const m = miniDom();
  m.N.atualizar(true);
  assert.equal(m.log.children.length, 1, 'nenhum bloco à vista: nada entra na conversa');
  m.direcoes.hidden = false; m.N.atualizar(true);
  assert.equal(m.log.children.length, 2);   assert.equal(m.direcoes.parentNode.parentNode, m.log, 'os modelos moram dentro de um item da conversa');
  const li = m.direcoes.parentNode;
  assert.ok(li.hasAttribute('data-toque') && li.hasAttribute('data-toque-tardio'), 'o item sobrevive ao redesenho da conversa e volta depois das falas');
  m.ajustes.hidden = false; m.N.atualizar(true);
  assert.deepEqual(m.log.children.map(c => c.children[0] && c.children[0].id).slice(1), ['o-direcoes', 'o-ajustes']);
  assert.equal(m.escopo.parentNode, m.pagina, 'o resumo (parte 3) segue onde estava');
  m.N.atualizar(true);
  assert.equal(m.log.children.length, 3, 'um desenho a mais não duplica nada');
});

test('na conversa: sem a chave (ou com o chat limpo caído) cada bloco volta exatamente ao lugar de onde saiu', () => {
  const m = miniDom();
  m.direcoes.hidden = false; m.ajustes.hidden = false;
  m.N.atualizar(false);
  assert.equal(m.log.children.length, 1, 'chave desligada: o módulo nem se mexe');
  assert.deepEqual(m.pagina.children.map(c => c.id), ['o-direcoes', 'o-ajustes', 'o-escopo']);
  m.N.atualizar(true);
  assert.deepEqual(m.pagina.children.filter(c => c.id).map(c => c.id), ['o-escopo']);
  m.N.atualizar(false);   /* "Seguir tocando": o chat limpo cai */
  assert.deepEqual(m.pagina.children.map(c => c.id), ['o-direcoes', 'o-ajustes', 'o-escopo'], 'mesma ordem de antes');
  assert.equal(m.log.children.length, 1, 'os itens vazios saem da conversa'); assert.equal(m.pagina.children.length, 3, 'e os marcadores escondidos também');
});

test('na conversa (parte 3): o resumo entra só no nível 2, depois dos ajustes; o pagamento NUNCA entra (restante e iframes do cartão); 2→0 e 0→2 devolvem e levam', () => {
  const m = miniDom();
  const pagamento = m.no('section', 'o-pagamento'); m.porId['o-pagamento'] = pagamento; pagamento.hidden = true; m.pagina.appendChild(pagamento);
  m.direcoes.hidden = false; m.ajustes.hidden = false; m.escopo.hidden = false;
  m.N.atualizar(true);   /* (true = nível 1, a parte 2 sozinha) */
  assert.deepEqual(m.log.children.slice(1).map(c => c.children[0].id), ['o-direcoes', 'o-ajustes'], 'nível 1: o resumo segue fora da conversa');
  assert.equal(m.escopo.parentNode, m.pagina);
  m.N.atualizar(2);
  assert.deepEqual(m.log.children.slice(1).map(c => c.children[0].id), ['o-direcoes', 'o-ajustes', 'o-escopo'], 'nível 2: o resumo entra depois dos ajustes');
  m.escopo.hidden = true; pagamento.hidden = false;   /* (a etapa andou: o resumo foi aceito, o pagamento chegou) */
  m.N.atualizar(2);
  assert.equal(pagamento.parentNode, m.pagina, 'o pagamento fica onde está, mesmo à vista, no nível 2');
  assert.equal(m.escopo.parentNode.hidden, true, 'o resumo já aceito sai de cena sem deixar vão');
  /* o BZRestante realoca o pagamento: o módulo não pode tocar nele (nem na volta nem no giro da tela) */
  const fora = m.no('div'); m.pagina.appendChild(fora); fora.appendChild(pagamento);
  m.N.atualizar(2); m.N.atualizar(0); m.N.atualizar(2);
  assert.equal(pagamento.parentNode, fora, 'um pagamento realocado por outro módulo continua onde ele o pôs');
  assert.ok(!pagamento.hidden);
  m.N.atualizar(0);
  assert.deepEqual(m.pagina.children.filter(c => c.id).map(c => c.id), ['o-direcoes', 'o-ajustes', 'o-escopo'], 'tudo de volta, na ordem de antes');
  assert.equal(m.log.children.length, 1);
  m.escopo.hidden = false; m.N.atualizar(2);
  assert.deepEqual(m.log.children.slice(1).map(c => c.children[0].id), ['o-direcoes', 'o-ajustes', 'o-escopo'], 'e leva de novo');
});

test('na conversa: só em tela estreita (< 900 px); no desktop os blocos ficam onde sempre estiveram, e girar a janela refaz o lugar', () => {
  const m = miniDom(1280);
  m.direcoes.hidden = false; m.ajustes.hidden = false;
  m.N.atualizar(true);
  assert.equal(m.log.children.length, 1, 'desktop: nada vai para a conversa');
  assert.deepEqual(m.pagina.children.map(c => c.id), ['o-direcoes', 'o-ajustes', 'o-escopo']);
  m.mudarLargura(390);   /* a janela estreitou */
  assert.deepEqual(m.log.children.slice(1).map(c => c.children[0].id), ['o-direcoes', 'o-ajustes']);
  m.mudarLargura(1280);
  assert.deepEqual(m.pagina.children.map(c => c.id), ['o-direcoes', 'o-ajustes', 'o-escopo'], 'voltaram ao lugar');
  assert.equal(m.log.children.length, 1);
});

test('na conversa: o item some com o bloco escondido e volta com ele (sem depender de :has no CSS)', () => {
  const m = miniDom();
  m.direcoes.hidden = false; m.ajustes.hidden = false; m.N.atualizar(true);
  assert.equal(m.ajustes.parentNode.hidden, false);
  m.ajustes.hidden = true; m.N.atualizar(true);
  assert.equal(m.ajustes.parentNode.hidden, true, 'bloco escondido: o item também (nenhum vão vazio na conversa)');
  m.ajustes.hidden = false; m.N.atualizar(true);
  assert.equal(m.ajustes.parentNode.hidden, false);
});

test('na conversa: o cartão da planta (data-fica) segue por último, mesmo com um bloco chegando depois dele', () => {
  const m = miniDom();
  const planta = m.no('li'); planta.setAttribute('data-fica', ''); m.log.appendChild(planta);
  m.direcoes.hidden = false; m.N.atualizar(true);
  m.ajustes.hidden = false; m.N.atualizar(true);
  assert.equal(m.log.lastElementChild, planta, 'a planta fica por último');
  assert.deepEqual(m.log.children.slice(1, 3).map(c => c.children[0].id), ['o-direcoes', 'o-ajustes']);
});

test('na conversa: guardar() devolve o foco e a rolagem lateral do carrossel depois de a conversa ser redesenhada', () => {
  const m = miniDom();
  m.direcoes.hidden = false; m.ajustes.hidden = false; m.N.atualizar(true);
  const botao = m.no('button'); m.ajustes.appendChild(botao);
  botao.closest = sel => sel === '.orc-na-conversa' ? m.ajustes.parentNode : null;
  let focado = 0; botao.focus = () => { focado++; m.doc.activeElement = botao; };
  m.doc.activeElement = botao;
  const dirs = m.no('ul', 'o-dirs'); m.direcoes.appendChild(dirs); m.porId['o-dirs'] = dirs;
  dirs.scrollLeft = 640; dirs.scrollTo = o => { dirs.scrollLeft = o.left; };
  const restaurar = m.N.guardar();
  m.doc.activeElement = m.doc.body; dirs.scrollLeft = 0;   /* (o que o navegador faz ao tirar o nó do DOM e pô-lo de volta) */
  restaurar();
  assert.equal(focado, 1); assert.equal(m.doc.activeElement, botao);
  assert.equal(dirs.scrollLeft, 640);
  /* sem nada a guardar (o foco fora da conversa, sem rolagem), a função não mexe em nada */
  m.doc.activeElement = m.doc.body; dirs.scrollLeft = 0;
  const nada = m.N.guardar(); nada();
  assert.equal(focado, 1); assert.equal(dirs.scrollLeft, 0);
});

test('na conversa: a ordem se corrige se um bloco entrou antes do outro', () => {
  const m = miniDom();
  m.ajustes.hidden = false; m.N.atualizar(true);   /* (os ajustes à vista antes dos modelos: um desenho estranho, mas possível numa retomada) */
  m.direcoes.hidden = false; m.N.atualizar(true);
  assert.deepEqual(m.log.children.map(c => c.children[0] && c.children[0].id).slice(1), ['o-direcoes', 'o-ajustes'], 'os modelos sempre antes dos ajustes');
});
