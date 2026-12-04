/* A miniatura "o site nasce" (js/orcamento-nasce.js, remodelação 18/11): o desenho vem só do que a pessoa escolheu, nada de
   dado inventado, texto dela só entra por textContent. node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { criarDoc } from './_dom-falso.mjs';
const require = createRequire(import.meta.url);
const R = require('../../js/orcamento-rotulos.js');
const N = require('../../js/orcamento-nasce.js');

test('sem ramo não há miniatura; com ramo, o nome do ramo e a chamada do tipo de negócio', () => {
  for (const r of [null, undefined, {}, { objetivos: ['agendamentos'] }, { ramo: 'inexistente' }, { ramo: '__proto__' }, 'saude', 7]) assert.equal(N.planoDoSite(r, R), null, JSON.stringify(r));
  const p = N.planoDoSite({ ramo: 'saude', objetivos: [] }, R);
  assert.deepEqual([p.ramo, p.nome, p.titulo, p.pecas], ['saude', 'Saúde', 'Peça um\u00a0horário pelo\u00a0celular', []]);
});

test('todo ramo da lista fechada tem uma chamada, e todo objetivo tem a sua peça (nenhuma opção fica sem desenho)', () => {
  for (const ramo of Object.keys(R.RAMOS)) assert.ok(N.TITULOS[ramo], 'ramo sem chamada: ' + ramo);
  for (const obj of Object.keys(R.OBJETIVOS)) assert.ok(N.PECAS[obj], 'objetivo sem peça: ' + obj);
});

test('cada objetivo tocado vira uma peça (na ordem, sem repetir, ignorando o que não existe); o logo e os textos entram se ela tem (tenho ou parte)', () => {
  const p = N.planoDoSite({ ramo: 'beleza', objetivos: ['agendamentos', 'agendamentos', 'pedidos_whatsapp', 'inventado', 7, null], material: 'tenho' }, R);
  assert.deepEqual(p.pecas.map(x => x.chave), ['agendamentos', 'pedidos_whatsapp', 'material']);
  assert.equal(N.planoDoSite({ ramo: 'beleza', objetivos: [], material: 'parte' }, R).pecas.length, 1);
  assert.equal(N.planoDoSite({ ramo: 'beleza', objetivos: [], material: 'nao' }, R).pecas.length, 0, 'sem logo e textos não aparece peça (nada é prometido)');
  assert.equal(N.planoDoSite({ ramo: 'beleza', objetivos: 'agendamentos' }, R).pecas.length, 0, 'objetivos que não é lista é ignorado');
});

test('"outro" mostra o que a pessoa escreveu, limpo e no máximo 40 caracteres; os outros ramos mostram o nome da lista, nunca texto livre', () => {
  assert.equal(N.planoDoSite({ ramo: 'outro', outro: '  Loja   de  plantas  ' }, R).nome, 'Loja de plantas');
  assert.equal(N.planoDoSite({ ramo: 'outro', outro: 'x'.repeat(200) }, R).nome.length, 40);
  assert.equal(N.planoDoSite({ ramo: 'outro', outro: 5 }, R).nome, 'Outro', 'sem texto válido, cai no nome da lista');
  assert.equal(N.planoDoSite({ ramo: 'saude', outro: 'texto livre' }, R).nome, 'Saúde');
  assert.equal(N.planoDoSite({ ramo: 'saude' }).nome, '', 'sem os rótulos o nome fica vazio, não quebra');
});

test('o módulo pinta só por textContent e classe: sem innerHTML, sem style inline, sem número nem nome de empresa inventado', () => {
  const fonte = fs.readFileSync(new URL('../../js/orcamento-nasce.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(fonte, /innerHTML|insertAdjacentHTML|\.style\b|setAttribute\(\s*['"]style/);
  const textos = [...Object.values(N.TITULOS), ...Object.values(N.PECAS)].join(' ');
  assert.doesNotMatch(textos, /\d{2,}|%|R\$|\bLtda\b|\bCl[ií]nica [A-Z]/, 'texto de modelo sem número, preço nem nome de empresa');
});

/* um DOM de mentira, o mínimo que pintar() usa */
function noh(tag) {
  const e = { tag, children: [], attrs: {}, hidden: false, className: '', classes: new Set(), animou: 0, _t: '',
    get textContent() { return this._t; }, set textContent(v) { this._t = String(v); },
    get offsetWidth() { return 0; },
    classList: { add: c => { e.classes.add(c); if (c === 'is-nova') e.animou++; }, remove: c => e.classes.delete(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { this.insertBefore(c, null); return c; },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; },
    insertBefore(c, ref) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); const j = ref ? this.children.indexOf(ref) : -1; this.children.splice(j < 0 ? this.children.length : j, 0, c); return c; } };
  return e;
}
function paginaDeMentira() {
  const nos = { 'o-nasce': noh('div'), 'o-nasce-nome': noh('span'), 'o-nasce-titulo': noh('p'), 'o-nasce-pecas': noh('ul') };
  nos['o-nasce'].hidden = true;
  const ouvintes = {};
  return { nos, ouvintes, getElementById: id => nos[id] || null, createElement: noh, addEventListener: (n, f) => { ouvintes[n] = f; } };
}

test('pintar: o 1º ramo mostra a miniatura, cada peça nova entra (uma vez), a que saiu do plano sai e o título só anima quando muda', () => {
  const d = paginaDeMentira(), cx = d.nos['o-nasce'], lista = d.nos['o-nasce-pecas'], titulo = d.nos['o-nasce-titulo'];
  N.pintar(d, null);
  assert.equal(cx.hidden, true, 'sem plano, escondida');
  N.pintar(d, N.planoDoSite({ ramo: 'saude', objetivos: ['agendamentos'] }, R));
  assert.equal(cx.hidden, false);
  assert.equal(d.nos['o-nasce-nome'].textContent, 'Seu site · Saúde');
  assert.deepEqual(lista.children.map(l => l.textContent), ['Pedido de horário']);
  assert.match(lista.children[0].className, /is-nova/);
  const primeira = lista.children[0], animou = titulo.animou;
  N.pintar(d, N.planoDoSite({ ramo: 'saude', objetivos: ['agendamentos', 'pedidos_whatsapp'] }, R));
  assert.equal(lista.children.length, 2);
  assert.equal(lista.children[0], primeira, 'a peça que já estava não é refeita (não repete o pulo)');
  assert.equal(titulo.animou, animou, 'o título não mudou: não anima de novo');
  N.pintar(d, N.planoDoSite({ ramo: 'saude', objetivos: ['pedidos_whatsapp'] }, R));
  assert.deepEqual(lista.children.map(l => l.getAttribute('data-peca')), ['pedidos_whatsapp'], 'o "Mudar" tirou uma: a peça sai');
  N.pintar(d, N.planoDoSite({ ramo: 'beleza', objetivos: [] }, R));
  assert.equal(titulo.textContent, 'Peça o\u00a0seu\u00a0horário'); assert.ok(titulo.animou > animou, 'o título mudou: anima');
  assert.equal(lista.children.length, 0);
  N.pintar(d, null);
  assert.equal(cx.hidden, true, 'sem ramo de novo, escondida');
});

test('pintar: a ordem das peças é a do plano, também depois do "Mudar", sem duplicar', () => {
  const d = paginaDeMentira(), lista = d.nos['o-nasce-pecas'];
  N.pintar(d, N.planoDoSite({ ramo: 'servicos', objetivos: ['pedidos_whatsapp'] }, R));
  N.pintar(d, N.planoDoSite({ ramo: 'servicos', objetivos: ['agendamentos', 'pedidos_whatsapp', 'campanha'] }, R));
  assert.deepEqual(lista.children.map(l => l.getAttribute('data-peca')), ['agendamentos', 'pedidos_whatsapp', 'campanha']);
});

test('pintar: página sem os nós da miniatura não lança (a conversa nunca cai por enfeite)', () => {
  const d = paginaDeMentira();
  delete d.nos['o-nasce-pecas'];
  assert.doesNotThrow(() => N.pintar(d, N.planoDoSite({ ramo: 'saude', objetivos: [] }, R)));
  assert.doesNotThrow(() => N.pintar({ getElementById: () => null }, null));
});

test('ligar: escuta bz:respostas, lê os rótulos SÓ na hora do evento (eles carregam depois) e ignora lixo', () => {
  const d = paginaDeMentira();
  let leituras = 0;
  N.ligar(d, () => { leituras++; return R; });
  assert.equal(leituras, 0, 'nada lido ao ligar');
  d.ouvintes['bz:respostas']({ detail: { ramo: 'educacao', objetivos: ['apresentar'] } });
  assert.equal(leituras, 1);
  assert.equal(d.nos['o-nasce-nome'].textContent, 'Seu site · Educação');
  assert.deepEqual(d.nos['o-nasce-pecas'].children.map(l => l.textContent), ['Quem somos e o que fazemos']);
  assert.doesNotThrow(() => d.ouvintes['bz:respostas'](undefined));
  assert.doesNotThrow(() => d.ouvintes['bz:respostas']({ detail: 'lixo' }));
  assert.equal(d.nos['o-nasce'].hidden, true, 'detail inválido esconde a miniatura');
  N.ligar({ getElementById: () => null, addEventListener() { throw new Error('não era para ligar'); } });
});

test('o evento tem o mesmo nome nos dois lados, e o toques manda uma CÓPIA das respostas (quem escuta não recebe o estado vivo)', () => {
  const toques = fs.readFileSync(new URL('../../js/orcamento-toques.js', import.meta.url), 'utf8');
  const nasce = fs.readFileSync(new URL('../../js/orcamento-nasce.js', import.meta.url), 'utf8');
  assert.match(toques, /new CustomEvent\('bz:respostas', \{ detail: copiar\(s\.respostas\) \}\)/);
  assert.match(nasce, /addEventListener\('bz:respostas'/);
});

test('planoDoSite: entrada forjada enorme é cortada antes de custar CPU (texto de 90 MB, lista de 5 milhões)', () => {
  const t0 = Date.now();
  const p = N.planoDoSite({ ramo: 'outro', outro: ' a '.repeat(3e7), objetivos: new Array(5e6).fill('agendamentos') }, R);
  assert.equal(p.nome.length <= 40, true); assert.equal(p.pecas.length, 1);
  assert.ok(Date.now() - t0 < 1500, 'demorou ' + (Date.now() - t0) + ' ms');
  const esparso = []; esparso.length = 4294967295;
  assert.doesNotThrow(() => N.planoDoSite({ ramo: 'saude', objetivos: esparso }, R));
});

test('a miniatura é decorativa e escondida até o 1º toque: o HTML tem aria-hidden e hidden, e a conversa não depende dela', () => {
  const html = fs.readFileSync(new URL('../../orcamento.html', import.meta.url), 'utf8');
  assert.match(html, /<div class="nasce" id="o-nasce" aria-hidden="true" hidden>/);
  assert.doesNotMatch(html, /id="o-nasce"[^>]*style=/);
  assert.match(html, /orcamento-nasce\.js" defer><\/script>\s*<script src="js\/orcamento-rotulos\.js" defer><\/script>\s*<script src="js\/orcamento-toques\.js"/, 'rótulos, toques e perguntas seguem colados (planta-orcamento-leve.test.mjs)');
  assert.ok(html.indexOf('<script src="js/orcamento-icones.js"') < html.indexOf('<script src="js/orcamento-toques.js"'), 'os ícones vêm antes dos toques que os usam');
});

/* ==========================================================================
   O PALCO (direção C "palco", escolhida pelo dono em 23/11: "C ficou muito bom"). A conversa fica em branco e o site nasce numa
   faixa preta de ponta a ponta, como vitrine, com três contadores em verde-água (partes, integração, valor). A estrutura de 18/11
   não muda: a miniatura que cresce a cada resposta (agora dentro do palco, no topo), os 5 passos e o radar. Os contadores só
   repetem o que já existe (as peças da miniatura e o radar); nada é calculado nem inventado aqui.
   ========================================================================== */
const P = require('../../js/orcamento-palco.js');
const lerTexto = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const semComentario = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--[\s\S]*?-->/g, ' ');

test('palco no HTML: kicker, título, a vitrine com a miniatura e os contadores numa faixa só; os passos logo abaixo, fora dela', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const topo = html.slice(html.indexOf('<section class="orc-topo"'), html.indexOf('</section>', html.indexOf('<section class="orc-topo"')));
  const palco = topo.slice(topo.indexOf('<div class="orc-palco"'), topo.indexOf('<ol class="orc-etapas"'));
  assert.ok(topo.indexOf('<div class="orc-palco"') >= 0 && palco.length > 0, 'o palco existe e vem antes dos passos');
  for (const pedaco of ['class="orc-kicker"', 'id="orc-titulo"', 'class="orc-vitrine"', 'id="o-nasce"', 'class="orc-contadores"', 'id="o-palco-partes"', 'id="o-palco-integracoes"', 'id="o-palco-valor"']) {
    assert.ok(palco.includes(pedaco), 'falta no palco: ' + pedaco);
  }
  const conversa = html.slice(html.indexOf('<section class="orc-conversa"'), html.indexOf('</section>', html.indexOf('<section class="orc-conversa"')));
  assert.ok(!conversa.includes('id="o-nasce"'), 'a miniatura saiu de dentro da conversa (ela é o palco agora)');
  assert.match(palco, /<div class="orc-vitrine" aria-hidden="true">/, 'a vitrine é desenho: quem usa leitor de tela segue pela conversa');
  assert.match(palco, /<div class="orc-contadores" aria-hidden="true">/, 'os contadores repetem o radar, que é o texto de verdade');
  assert.match(palco, /id="o-palco-partes">0</, 'começa sem peça nenhuma');
  assert.match(palco, /id="o-palco-integracoes">—</);
  assert.match(palco, /id="o-palco-valor">—</, 'o valor só aparece quando o Zero entende o caso');
  assert.ok(html.indexOf('<script src="js/orcamento-palco.js" defer>') > 0 && html.indexOf('<script src="js/orcamento-palco.js"') < html.indexOf('<script src="js/orcamento-escopo.js"'),
    'o palco escuta antes de o radar falar pela 1ª vez');
  assert.ok(html.indexOf('href="css/orcamento-palco.css"') > html.indexOf('href="css/previa.css"') && html.indexOf('href="css/orcamento-palco.css"') < html.indexOf('href="css/passagem.css"'),
    'a folha do palco vem depois das do orçamento (ganha delas) e antes da passagem (que segue mandando no movimento entre páginas)');
});

test('palco no CSS: no claro a conversa em branco e a logo para fundo claro; faixa preta com a luz #49E5DD; sem desfoque, sem brilho, sem sombra suave', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.match(css, /html\[data-tema="claro"\] \.orc__main[^{]*\{[^}]*--bg: #FFFFFF/, 'no claro a página do orçamento é branca');
  assert.match(css, /\.orc-palco[^{]*\{[^}]*--ac: #49E5DD/, 'no palco a luz é o verde-água da marca');
  assert.match(css, /\.orc-palco \{[^}]*background(-color)?: #000/, 'o palco é preto chapado');
  assert.match(css, /\.orc \.nav[^{]*\{[^}]*background(-color)?: var\(--bg\)/, 'o topo tem a cor da página (branco no claro, grafite no escuro)');
  assert.match(css, /html\[data-tema="claro"\] [^{]*\.marca__nome \{[^}]*fill: #0B0C0D/, 'no claro, a logo para fundo claro (o nome em tinta)');
  assert.doesNotMatch(css, /blur|backdrop-filter|drop-shadow|filter\s*:|text-shadow|radial-gradient/i);
  for (const s of css.match(/box-shadow:[^;}]+/g) || []) {
    /* só traço: inset de 1 a 3 px sem desfoque, nunca sombra que espalha luz */
    for (const parte of s.replace('box-shadow:', '').split(',')) assert.match(parte.trim(), /^(none|inset 0 (0|-?[1-3]px) 0( 0)? (-?[0-3]px )?\S+|0 [1-3]px 0 \S+)$/, 'sombra que não é traço: ' + parte);
  }
  assert.doesNotMatch(css, /\bleft:\s*-|\bright:\s*-|\d{3,}vw/, 'nenhuma caixa mais larga que a tela (regra 10)');
});

/* dono, 24/11: "Tire os numeros ao lados das opções pré selecionadas": as opções ficam só com o texto (marcada, o ✓ continua) */
test('palco no CSS: os passos viram abas mono com sublinhado; as escolhas, cartões de contorno SEM número', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.match(css, /\.orc-etapas li\[aria-current="step"\][^{]*\{[^}]*box-shadow: inset 0 -3px 0/, 'a aba atual tem o sublinhado');
  assert.doesNotMatch(css, /counter-reset: op|counter-increment: op|counter\(op/, 'as opções não se numeram mais (01, 02… saíram)');
  for (const arq of ['css/orcamento.css', 'css/orcamento-casca.css', 'css/orcamento-modelos.css', 'css/orcamento-semjs.css', 'css/cartoes.css']) assert.doesNotMatch(semComentario(lerTexto(arq)), /\.orc-op[^{]*::(after|before)[^{]*\{[^}]*counter\(/, arq + ': nenhum número nas opções por outro arquivo');
  assert.doesNotMatch(blocoDe(css, '.orc-op--toque::after') || '', /content: counter/, 'o ::after da opção solta não desenha número');
  assert.match(css, /\.orc-op--toque\[aria-pressed="true"\]::after \{[^}]*content: "✓"/, 'marcada: o ✓ continua à direita');
  assert.match(css, /\.orc-op--toque\[aria-pressed="true"\]/, 'marcada também pela forma, não só pela cor');
  assert.match(css, /html\.orc-retomando[^{]*\.orc-vitrine[^{]*\{[^}]*display: none/, 'abrindo o pedido pelo link, a vitrine vazia não diz que a pessoa está no começo');
});

test('contadores: partes = as peças da miniatura (a mesma conta do desenho); integração e valor vêm do radar; vazio é —', () => {
  assert.equal(P.partes({ ramo: 'saude', objetivos: ['agendamentos', 'pedidos_whatsapp'], material: 'tenho' }, N, R), '3');
  assert.equal(P.partes({ ramo: 'saude', objetivos: [] }, N, R), '0');
  for (const lixo of [null, undefined, 'saude', {}, { ramo: '__proto__' }]) assert.equal(P.partes(lixo, N, R), '0', JSON.stringify(lixo));
  assert.equal(P.partes({ ramo: 'saude', objetivos: ['agendamentos'] }, null, R), '0', 'sem o módulo da miniatura não quebra');
  assert.equal(P.inteiro(0), '0'); assert.equal(P.inteiro(2), '2');
  for (const v of [undefined, null, -1, NaN, Infinity, '2', 1.5, 1e6]) assert.equal(P.inteiro(v), '—', String(v));
  assert.equal(P.valor(null), '—'); assert.equal(P.valor(0), '—'); assert.equal(P.valor(-5), '—'); assert.equal(P.valor('3200'), '—', 'só número de verdade');
  assert.equal(P.valor(3200).replace(/\s/g, ' '), 'R$ 3.200');
  assert.equal(P.valor(8350.5).replace(/\s/g, ' '), 'R$ 8.350,5');
});

function palcoDeMentira() {
  const nos = { 'o-palco-partes': noh('b'), 'o-palco-integracoes': noh('b'), 'o-palco-valor': noh('b') };
  nos['o-palco-partes'].textContent = '0'; nos['o-palco-integracoes'].textContent = '—'; nos['o-palco-valor'].textContent = '—';
  const ouvintes = {};
  return { nos, ouvintes, getElementById: id => nos[id] || null, addEventListener: (n, f) => { ouvintes[n] = f; } };
}

test('ligar: escuta a resposta (bz:respostas) e o radar (bz:radar); só escreve o que mudou e marca o número novo para o pulo', () => {
  const d = palcoDeMentira();
  P.ligar(d, () => N, () => R);
  d.ouvintes['bz:respostas']({ detail: { ramo: 'beleza', objetivos: ['agendamentos'] } });
  assert.equal(d.nos['o-palco-partes'].textContent, '1');
  assert.equal(d.nos['o-palco-partes'].animou, 1, 'o número novo pula');
  d.ouvintes['bz:respostas']({ detail: { ramo: 'beleza', objetivos: ['agendamentos'] } });
  assert.equal(d.nos['o-palco-partes'].animou, 1, 'o mesmo número não pula de novo');
  d.ouvintes['bz:radar']({ detail: { integracoes: 2, valor: null } });
  assert.equal(d.nos['o-palco-integracoes'].textContent, '2');
  assert.equal(d.nos['o-palco-valor'].textContent, '—', 'sem valor enquanto o Zero não entende o caso');
  assert.equal(d.nos['o-palco-valor'].animou, 0);
  d.ouvintes['bz:radar']({ detail: { integracoes: 2, valor: 4100 } });
  assert.equal(d.nos['o-palco-valor'].textContent.replace(/\s/g, ' '), 'R$ 4.100');
  assert.equal(d.nos['o-palco-valor'].animou, 1);
  assert.doesNotThrow(() => { d.ouvintes['bz:radar'](undefined); d.ouvintes['bz:radar']({ detail: 'lixo' }); d.ouvintes['bz:respostas']({}); });
  assert.equal(d.nos['o-palco-valor'].textContent, '—', 'detail inválido volta ao vazio, nunca a um número velho');
  assert.doesNotThrow(() => P.ligar({ getElementById: () => null, addEventListener() { throw new Error('não era para ligar'); } }));
});

test('o módulo do palco escreve só por textContent; o radar avisa o palco com o número e o valor que ELE já mostra', () => {
  const fonte = semComentario(lerTexto('js/orcamento-palco.js'));
  assert.doesNotMatch(fonte, /innerHTML|insertAdjacentHTML|setAttribute\(\s*['"]style/);
  /* os únicos estilos por JS: a folga embaixo da lista da conversa e o top da coluna da direita mais alta que a tela (lapidação 25/11),
     por evento e nunca por quadro (CLAUDE.md permite el.style) */
  assert.deepEqual([...new Set(fonte.match(/\w+\.style\.\w+/g) || [])], ['lista.style.paddingBottom', 'a.style.top']);
  const radar = semComentario(lerTexto('js/orcamento-escopo.js'));
  assert.match(radar, /new CustomEvent\('bz:radar', \{ detail: \{ integracoes: st\.dims\.integracoes\.n, valor: st\.valor \} \}\)/);
});

/* espaçamento sem corte (regra do dono; achados de 23/11 em 320): nada de reticências, folga igual nos dois lados da régua, a borda
   da caixa que rola marcada por régua, nenhuma palavra partida no meio. O varredor de tela é docs/cortes.mjs (CORTES=1 no E2E) */
const regrasSemCorte = css => {
  const erros = [];
  if (!/\.rde-barra__estado \{[^}]*white-space: normal[^}]*text-overflow: clip/.test(css)) erros.push('a barra fina do radar ainda corta o estado com reticências');
  if (!/\.orc-contador \{[^}]*padding: 12px 12px 0 0/.test(css)) erros.push('os contadores sem a folga de 12 px antes da régua seguinte');
  if (!/\.orc-log \{[^}]*border-block: 1px solid/.test(css)) erros.push('a caixa da conversa sem a régua que marca a borda da rolagem');
  if (!/\.rde-canto__valor \{[^}]*hyphens: manual/.test(css)) erros.push('os cantos do radar ainda partem palavra com hífen');
  if (!/@media \(max-width: 379px\) \{[\s\S]*?\.orc-est__dados div \{[^}]*display: flex/.test(css)) erros.push('o prazo e os valores do investimento seguem em 3 colunas apertadas no celular estreito');
  if (!/\.visor__titulo \{[^}]*white-space: normal[^}]*text-overflow: clip/.test(css)) erros.push('o título do visor da prévia ainda corta com reticências');
  return erros;
};
test('espaçamento sem corte no palco: sem reticências, folga igual, borda da rolagem marcada, sem palavra partida', () => {
  assert.deepEqual(regrasSemCorte(semComentario(lerTexto('css/orcamento-palco.css'))), []);
  const varredor = lerTexto('docs/cortes.mjs');
  for (const tipo of ['reticências', 'fora da tela', 'preso numa caixa', 'palavra partida', 'encostado na régua']) assert.ok(varredor.includes("'" + tipo) || varredor.includes(tipo + ' ('), 'o varredor procura: ' + tipo);
  assert.match(lerTexto('docs/e2e-orcamento.mjs'), /CORTES === '1'[\s\S]*cortes\(page\)/, 'o E2E roda o varredor a cada foto quando pedido');
  const visor = semComentario(lerTexto('js/orcamento-visor.js'));
  assert.match(visor, /tituloEmPartes\(d\.id === 'final'/, 'o título do visor é montado em pedaços que quebram pelo sentido');
  assert.doesNotMatch(visor, /'o-visor-titulo'\)\.textContent = /, 'nada de título numa linha só, cortada com reticências');
});

/* retorno do dono sobre o palco no celular (24/11): o Chrome do celular escureceu a página sozinho e a logo e o nome mudaram de cor;
   a barra fina repetia o valor por cima do palco; "ZERO" se repetia em cada fala e saía cortado pela régua no topo da conversa */
/* O TEMA (dono, 23/11 ~21h, sobre a v2: "Só quero que ele fique com a opção, escuro ativado de inicio, caso o usuario deseje mudar ele
   clicar em um botão e muda. Mas está muito bom"). O escuro é o padrão de todo visitante; o botão no topo troca para o claro da v2 e
   volta; a escolha fica no aparelho. Os dois são NOSSOS: o claro segue "only light" (o Chrome do celular escurecia a página sozinho e
   estragava a logo e o nome, print do dono de 24/11) e o escuro declara "dark" (o navegador não mexe numa página que já é escura) */
const carregarTema = () => require('../../js/tema.js');
function armazemDeMentira(inicial, { quebraLer = false, quebraGravar = false } = {}) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    dados,
    getItem(k) { if (quebraLer) throw new Error('SecurityError'); return dados.has(k) ? dados.get(k) : null; },
    setItem(k, v) { if (quebraGravar) throw new Error('QuotaExceededError'); dados.set(k, String(v)); }
  };
}
function docDeMentira({ botoes = 1 } = {}) {
  const attrs = new Map();
  const comoElemento = o => Object.assign(o, { setAttribute(k, v) { this[k] = String(v); }, getAttribute(k) { return k in this ? this[k] : null; } });
  const meta = { 'color-scheme': comoElemento({ content: 'dark' }), 'theme-color': comoElemento({ content: '#131617' }) };
  const lista = Array.from({ length: botoes }, () => comoElemento({ 'aria-pressed': 'false' }));
  return {
    meta, lista,
    documentElement: { setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: k => (attrs.has(k) ? attrs.get(k) : null) },
    querySelector: sel => { const m = /^meta\[name="([^"]+)"\]$/.exec(sel); return m && meta[m[1]] ? meta[m[1]] : null; },
    querySelectorAll: sel => (sel === '.nav__tema' ? lista : [])
  };
}
const luz = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0); };
const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const blocoDe = (css, seletor) => { const i = css.indexOf('\n' + seletor + ' {'); if (i < 0) return null; const ini = css.indexOf('{', i) + 1; return css.slice(ini, css.indexOf('}', ini)); };
const tokenDe = (bloco, nome) => { const m = new RegExp('(?:^|[;\\s])' + nome.replace(/-/g, '\\-') + ':\\s*(#[0-9A-Fa-f]{6})').exec(bloco || ''); return m ? m[1] : null; };
const PAGINA = '.orc__main, .orc .nav, .orc .rde-barra';
const PAGINA_CLARA = 'html[data-tema="claro"] .orc__main, html[data-tema="claro"] .orc .nav, html[data-tema="claro"] .orc .rde-barra';

test('o orçamento abre no ESCURO: sem nada guardado, com lixo guardado, sem localStorage ou com ele quebrado', () => {
  const T = carregarTema();
  assert.equal(T.CHAVE, 'bz-orcamento-tema');
  assert.equal(T.lerTema(armazemDeMentira()), 'escuro', 'visitante novo');
  for (const lixo of ['', 'CLARO', 'dark', 'light', '{"tema":"claro"}', 'claro ', 'escuro']) assert.equal(T.lerTema(armazemDeMentira({ 'bz-orcamento-tema': lixo })), 'escuro', JSON.stringify(lixo));
  assert.equal(T.lerTema(null), 'escuro', 'sem localStorage');
  assert.equal(T.lerTema(armazemDeMentira({ 'bz-orcamento-tema': 'claro' }, { quebraLer: true })), 'escuro', 'localStorage que lança (Safari privado)');
  assert.equal(T.lerTema(armazemDeMentira({ 'bz-orcamento-tema': 'claro' })), 'claro', 'só "claro" exato volta ao claro');
});
test('aplicar o tema: o atributo do <html>, o color-scheme (claro = only light; escuro = dark), a cor da barra do navegador e o aria-pressed do botão', () => {
  const T = carregarTema();
  const d = docDeMentira({ botoes: 2 });
  assert.equal(T.aplicarTema(d, 'claro'), 'claro');
  assert.equal(d.documentElement.getAttribute('data-tema'), 'claro');
  assert.equal(d.meta['color-scheme'].content, 'only light', 'no claro o navegador não escurece a página sozinho');
  assert.equal(d.meta['theme-color'].content, '#FFFFFF');
  assert.deepEqual(d.lista.map(b => b['aria-pressed']), ['true', 'true'], 'o botão "Tema claro" fica pressionado');
  assert.equal(T.aplicarTema(d, 'escuro'), 'escuro');
  assert.equal(d.documentElement.getAttribute('data-tema'), 'escuro');
  assert.equal(d.meta['color-scheme'].content, 'dark');
  assert.equal(d.meta['theme-color'].content, '#131617');
  assert.deepEqual(d.lista.map(b => b['aria-pressed']), ['false', 'false']);
  for (const lixo of [undefined, null, 'CLARO', 'azul', 7]) assert.equal(T.aplicarTema(docDeMentira(), lixo), 'escuro', 'valor estranho vira o escuro: ' + String(lixo));
  assert.doesNotThrow(() => T.aplicarTema({ documentElement: d.documentElement, querySelector: () => null, querySelectorAll: () => [] }, 'claro'), 'sem as metas nem o botão, nada quebra');
});
test('o botão alterna e guarda: escuro → claro → escuro; o aparelho lembra; guardar que falha não trava a troca', () => {
  const T = carregarTema();
  const d = docDeMentira(), a = armazemDeMentira();
  T.aplicarTema(d, T.lerTema(a));
  assert.equal(T.alternar(d, a), 'claro');
  assert.equal(a.dados.get('bz-orcamento-tema'), 'claro', 'guardado no aparelho');
  assert.equal(T.lerTema(a), 'claro', 'a próxima visita abre no claro');
  assert.equal(d.meta['color-scheme'].content, 'only light');
  assert.equal(T.alternar(d, a), 'escuro');
  assert.equal(a.dados.get('bz-orcamento-tema'), 'escuro');
  assert.equal(T.lerTema(a), 'escuro');
  const quebrado = armazemDeMentira({}, { quebraGravar: true });
  assert.equal(T.alternar(d, quebrado), 'claro', 'sem poder guardar, a troca vale nesta visita');
  assert.equal(d.documentElement.getAttribute('data-tema'), 'claro');
  assert.equal(T.alternar(d, null), 'escuro', 'sem localStorage também');
});
test('HTML: o tema decide no <head>, antes de qualquer folha (nada pisca), num script externo (CSP sem inline); o padrão sem JS é o escuro', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const cabeca = html.slice(0, html.indexOf('</head>'));
  assert.match(cabeca, /<script src="js\/tema\.js"><\/script>/, 'script clássico, sem defer nem async: roda antes da 1ª pintura');
  assert.ok(cabeca.indexOf('js/tema.js') > cabeca.indexOf('Content-Security-Policy'), 'depois da CSP');
  assert.ok(cabeca.indexOf('js/tema.js') < cabeca.indexOf('rel="stylesheet"'), 'antes da 1ª folha de estilo');
  assert.doesNotMatch(cabeca, /<script(?![^>]*\ssrc=)[^>]*>/, 'nenhum script inline');
  assert.match(cabeca, /<meta name="color-scheme" content="dark" \/>/, 'sem JS (e antes dele) a página é a escura');
  assert.match(cabeca, /<meta name="theme-color" content="#131617" \/>/);
  assert.match(html, /<html lang="pt-BR">/, 'o atributo data-tema só nasce pelo script: sem JS, o botão não aparece');
  const botao = /<button class="nav__tema"[^>]*>/.exec(html);
  assert.ok(botao, 'o botão do tema na barra do topo');
  assert.match(botao[0], /type="button"/);
  assert.match(botao[0], /aria-pressed="false"/);
  assert.match(botao[0], /aria-label="Tema claro"/);
  assert.ok(html.indexOf('class="nav__tema"') > html.indexOf('class="nav__logo"') && html.indexOf('class="nav__tema"') < html.indexOf('class="nav__toggle"'), 'entre a logo e o menu');
  for (const outra of ['index.html', 'sites.html', 'automacao.html']) {
    assert.doesNotMatch(lerTexto(outra), /name="color-scheme"|js\/tema\.js|nav__tema/, 'as outras páginas (escuras) não mudam: ' + outra);
  }
});
test('CSS: o claro inteiro mora em html[data-tema="claro"] (only light); o escuro é o padrão, com "dark" e a marca nas cores dela', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.match(css, /html\[data-tema="claro"\] \{[^}]*color-scheme: only light/, 'o claro trava o escurecimento automático');
  assert.match(css, /\n:root \{[^}]*color-scheme: dark/, 'o escuro diz ao navegador que já é escuro');
  assert.doesNotMatch(css, /:root \{[^}]*only light/, 'o only light não vale mais para a página inteira');
  const escuro = blocoDe(css, PAGINA), claro = blocoDe(css, PAGINA_CLARA);
  assert.ok(escuro && claro, 'um bloco de tokens para cada tema');
  assert.equal(tokenDe(claro, '--bg'), '#FFFFFF', 'o claro da v2 não muda');
  assert.equal(tokenDe(claro, '--t1'), '#0B0C0D');
  assert.doesNotMatch(css.replace(claro, ''), /--bg: #FFFFFF/, 'nenhum fundo branco fora do claro');
  /* a marca no escuro: os tokens dela não são redefinidos na página (vêm de css/tokens.css, e o ouro continua trocando todos) */
  for (const nome of ['--ac', '--ac-rgb', '--ac-3', '--t1', '--logo-entrada', '--logo-nucleo']) assert.doesNotMatch(escuro, new RegExp('(^|[;\\s])' + nome + ':'), 'o escuro não mexe em ' + nome);
  /* a logo do topo: cada pintura especial é do claro; no escuro valem as de css/tokens.css */
  const regrasMarca = css.match(/[^{}]*\.marca__[a-z-]+[^{}]*\{/g) || [];
  assert.ok(regrasMarca.length >= 6);
  for (const r of regrasMarca) assert.match(r.trim(), /^html\[data-tema="claro"\]/, 'pintura da logo fora do claro: ' + r.trim());
  /* o símbolo do Zero em cada fala: o claro no fundo branco, o escuro (as cores da logo) no fundo escuro */
  assert.match(css, /\n\.msg--agente::before \{[^}]*zero-simbolo-escuro\.svg/);
  assert.match(css, /html\[data-tema="claro"\] \.msg--agente::before \{[^}]*zero-simbolo-claro\.svg/);
  /* o fundo da página e da barra vêm do token, não do branco fixo */
  assert.match(css, /\n\.orc__main \{[^}]*background-color: var\(--bg\)/);
  assert.match(css, /\.orc \.nav, \.orc \.nav\.is-stuck, \.orc \.nav\.is-open \{[^}]*background-color: var\(--bg\)/);
});
test('o escuro tem contraste AA: texto no fundo da página e no dos cartões; contorno de controle com 3:1', () => {
  const escuro = blocoDe(semComentario(lerTexto('css/orcamento-palco.css')), PAGINA);
  const bg = tokenDe(escuro, '--bg'), cartao = tokenDe(escuro, '--cartao'), s1 = tokenDe(escuro, '--s1');
  for (const f of [bg, cartao, s1]) assert.ok(f, 'fundo definido');
  assert.notEqual(bg, '#000000', 'a página não é o preto do palco: o palco se destaca dela (dono, 20/11: "muito escura, sem vida")');
  const t3 = tokenDe(escuro, '--t3'), stroke = tokenDe(escuro, '--stroke');
  for (const fundo of [bg, cartao, s1]) {
    for (const [nome, cor] of [['--t1', '#F2F4F4'], ['--t2', '#B2B8B8'], ['--t3', t3]]) assert.ok(contraste(cor, fundo) >= 4.5, nome + ' em ' + fundo + ': ' + contraste(cor, fundo).toFixed(2));
    assert.ok(contraste(stroke, fundo) >= 3, '--stroke em ' + fundo + ': ' + contraste(stroke, fundo).toFixed(2));
    assert.ok(contraste('#49E5DD', fundo) >= 4.5, 'o ciano em ' + fundo);
  }
});
test('o símbolo escuro do Zero tem as cores da logo (aro e lente no ciano profundo, a luz que sai no ciano, o núcleo no branco)', () => {
  assert.ok(fs.existsSync(new URL('../../assets/zero-simbolo-escuro.svg', import.meta.url)), 'o símbolo para fundo escuro');
  const svg = lerTexto('assets/zero-simbolo-escuro.svg');
  const claro = lerTexto('assets/zero-simbolo-claro.svg');
  const cores = s => [...s.matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map(m => m[1].toUpperCase());
  assert.deepEqual(cores(svg), ['#1CB5B9', '#1CB5B9', '#0F6F72', '#49E5DD', '#F2F4F4'], 'aro, lente, entrada, saída, núcleo');
  const formas = s => [...s.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(formas(svg), formas(claro), 'o mesmo desenho do claro, só a cor muda');
});
test('o botão do tema: alvo de 44 px ou mais, escondido sem JS, ícone pelo tema (não pelo clique), e a logo encolhe para caber até 320', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  const b = blocoDe(css, '.nav__tema');
  assert.ok(b, 'o estilo do botão');
  for (const lado of ['width', 'height']) { const m = new RegExp('(?:^|[;\\s])' + lado + ':\\s*(\\d+)px').exec(b); assert.ok(m && Number(m[1]) >= 44, lado + ' ≥ 44'); }
  assert.match(css, /html:not\(\[data-tema\]\) \.nav__tema \{[^}]*display: none/, 'sem JS o botão não faria nada: não aparece');
  assert.match(css, /html\[data-tema="claro"\] \.nav__tema__sol/, 'o ícone segue o tema aplicado');
  assert.match(css, /\.orc \.nav:has\(\.nav__tema\) \.marca--nav \{[^}]*96px/, 'a logo deixa lugar para o tema e o menu (48 + 48)');
  assert.doesNotMatch(b, /blur|drop-shadow|glow/, 'sem desfoque nem brilho');
});
test('a barra fina do radar não repete o valor ao lado do palco: só aparece depois que o palco saiu da tela', () => {
  const barra = semComentario(lerTexto('js/orcamento-escopo-barra.js'));
  assert.match(barra, /var mostrar = [^;]*!palcoVisto/, 'a decisão espera o palco sair da tela');
  assert.match(barra, /querySelector\('\.orc-palco'\)/);
  assert.match(barra, /io\.observe\(palco\)/);
  /* depois de escrever, a barra espera a pessoa rolar: voltando na hora ela cobria o "Seguir" no meio do toque (o E2E pegou depois da retomada) */
  assert.match(barra, /var mostrar = [^;]*!esperaRolar/);
  assert.match(barra, /function mudarEscrita\(agora\) \{ if \(escrevendo && !agora\) esperaRolar = true;/);
  assert.match(barra, /addEventListener\('scroll', function \(\) \{ if \(!esperaRolar\) return; esperaRolar = false; decidir\(\); \}, \{ passive: true \}\)/);
});
test('uma identificação só do Zero na conversa (o título, com "assistente virtual (IA)"); cada fala fica com o símbolo', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.doesNotMatch(css, /content: "Zero"/, 'sem o "ZERO" repetido em cada fala');
  assert.match(css, /\.msg--agente::before \{[^}]*zero-simbolo-(claro|escuro)\.svg/, 'o símbolo segue marcando quem fala');
  assert.match(semComentario(lerTexto('orcamento.html')), /<h2 id="o-conversa-titulo" class="orc-rotulo">Zero, assistente virtual \(IA\) da Beyon Zero<\/h2>/, 'a identificação de IA continua à vista');
});
test('a caixa da conversa para a rolagem no começo de uma fala: nada cortado no topo', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.match(css, /\.orc-log \{[^}]*scroll-snap-type: y proximity/, 'proximity: o mandatory brigava com a rolagem até o botão de um passo aberto');
  assert.match(css, /\.orc-log__lista > li \{[^}]*scroll-snap-align: start/);
  assert.match(css, /\.orc-log__lista > li:last-child \{[^}]*scroll-snap-align: start end/, 'o fim da conversa continua alcançável');
  assert.match(lerTexto('docs/cortes.mjs'), /cortado no topo da rolagem/, 'o varredor confere o topo da caixa');
  /* a folga embaixo: o que falta para a última fala do Zero alcançar o topo (a rolagem acabava antes, e o topo cortava a fala anterior) */
  assert.equal(P.folgaNecessaria(500, 180), 320, 'fala + opções curtas: a lista ganha a folga que falta');
  assert.equal(P.folgaNecessaria(500, 620), 0, 'o que vem depois da fala já passa da caixa: nenhuma folga');
  for (const [a, b] of [[NaN, 10], [500, NaN], [0, 10], [-5, 10], [500, -1], ['500', 10]]) assert.equal(P.folgaNecessaria(a, b), a === '500' ? 490 : 0, String([a, b]));
  assert.doesNotThrow(() => P.ligarCaixa({ getElementById: () => null }, {}), 'sem a caixa, nada acontece');
  assert.doesNotThrow(() => P.ajustarFolga(), 'sem a caixa ligada, ajustar não faz nada');
  /* quem rola é quem já rolava: eles ajustam a folga antes da conta; o palco não rola (2 rolagens suaves brigavam e o toque caía fora do botão) */
  for (const arq of ['js/orcamento-toques.js', 'js/orcamento.js']) assert.match(lerTexto(arq), /BZOrcPalco\.ajustarFolga\(\)/, arq);
  assert.doesNotMatch(semComentario(lerTexto('js/orcamento-palco.js')), /scrollTop\s*=/, 'o palco não rola a caixa');
});

/* dono, 24/11: "as opções já pré-selecionadas [com] um destaque um pouco menor do que a opção do usuário conversar com o Zero com suas
   próprias palavras". As opções descem um degrau (menores, texto e número em cinza); o campo de escrever vira o protagonista */
const OPCAO = '.orc-op--toque, .orc-op--ic, .orc-toque__ops:has(.orc-op--ic) > .orc-op--ic:last-child:nth-child(odd)';
const px = (bloco, prop) => { const m = new RegExp('(?:^|[;\\s])' + prop + ':\\s*([\\d.]+)(px|rem)').exec(bloco || ''); return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : NaN; };
test('a conversa: as opções prontas ficam um degrau abaixo do campo de escrever, sem perder o alvo de toque', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  const op = blocoDe(css, OPCAO), campo = blocoDe(css, '.orc-envio textarea');
  assert.ok(op && campo, 'as duas regras');
  assert.ok(px(op, 'min-height') >= 44, 'opção: alvo de 44 px ou mais');
  assert.ok(px(op, 'min-height') < px(campo, 'min-height'), 'a opção é mais baixa que o campo');
  assert.ok(px(op, 'font-size') < px(campo, 'font-size'), 'a letra da opção é menor que a do campo');
  assert.match(op, /(?:^|[;\s])color: var\(--t2\)/, 'o texto da opção em cinza (o branco/tinta fica para o que a pessoa escreve)');
  assert.match(campo, /(?:^|[;\s])border: 1px solid rgb\(var\(--ac-rgb\)/, 'o campo tem o contorno na cor de ação (e a energia por cima): é ele que chama');
  assert.match(campo, /border-radius: \d+px/);
  assert.match(semComentario(lerTexto('orcamento.html')), /<textarea id="o-texto"[^>]*placeholder="Ou conte do seu jeito[^"]*"/, 'a dica convida a falar com as próprias palavras');
});

/* "deixe o ícone de onde clicam para ativar o áudio mais bonitinho e com efeitos minimalistas": um microfone desenhado na linha da logo
   (traço de 1,5, pontas redondas, o núcleo em ponto) e, gravando, UM traço fino girando em volta. Sem blur, sem brilho, sem sombra */
test('o microfone: ícone próprio, um traço só que gira durante a gravação e para com movimento reduzido', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const mic = /<button class="btn orc-mic"[^>]*id="o-mic"[^>]*>([\s\S]*?)<\/button>/.exec(html);
  assert.ok(mic, 'o botão do microfone');
  assert.match(mic[1], /<span class="orc-mic__icone" aria-hidden="true"><svg class="orc-mic__svg"[^>]*viewBox="0 0 24 24"/, 'o ícone desenhado, escondido do leitor de tela');
  assert.doesNotMatch(mic[1], /orc-mic__ponto/, 'o ponto antigo saiu');
  assert.match(mic[1], /<span id="o-mic-rotulo">Falar<\/span>/, 'o rótulo (e o tempo, gravando) continua escrito');
  const css = semComentario(lerTexto('css/orcamento-voz.css'));
  assert.ok(px(blocoDe(css, '.orc-mic .orc-mic__icone'), 'width') >= 24, 'o ícone tem corpo');
  assert.match(css, /\.orc-mic\.is-gravando \.orc-mic__icone::after \{[^}]*animation: orc-mic-giro/, 'gravando: o traço gira');
  const giro = /@keyframes orc-mic-giro \{([^@]*?)\}\s*\}/.exec(css);
  assert.ok(giro, 'a volta do traço');
  assert.doesNotMatch(giro[1].replace(/transform:[^;}]+/g, ''), /[a-z-]+:/, 'só transform (compositor; regra 1)');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.orc-mic\.is-gravando \.orc-mic__icone::after \{[^}]*animation: none/, 'movimento reduzido: o traço para');
  assert.match(css, /html\.menos-movimento \.orc-mic\.is-gravando \.orc-mic__icone::after \{[^}]*animation: none/, 'o interruptor do rodapé também');
  assert.doesNotMatch(css, /blur|backdrop-filter|drop-shadow|filter\s*:|text-shadow|radial-gradient|box-shadow|glow/i, 'sem desfoque, sem brilho, sem sombra');
});

/* dono, 24/11 (depois): "Dê um pouco mais de detalhes em tudo, com ênfase no campo aonde o usuário escreve e no microfone e seu ícone".
   A variação B de docs/design/orcamento-detalhes-2026-11-24.md: a luz que dá UMA volta pela linha do campo ao entrar nele, o microfone
   num disco chapado (centrado de verdade), o núcleo piscando enquanto grava, o Enviar com a seta */
/* dono, 24/11 (print do celular): "O campo de por as informações, parece meio bugado, quero tenha uma energia seguindo um fluxo constante
   minimalista, que fica mais forte conforme a pessoa escreve, e quando ela para, a energia vai diminuindo". A borda ciano inteira e
   parada do foco saiu; fica UMA linha de 1 px e um traço que percorre a borda sem parar, em 4 degraus de força (js/orcamento-campo.js) */
const C = require('../../js/orcamento-campo.js');
test('o campo: uma linha só e o traço de energia em quatro trilhos, escondido do leitor de tela; nada de borda ciano inteira no foco', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const campo = /<div class="orc-campo">([\s\S]*?)\n {10}<\/div>/.exec(html);
  assert.ok(campo, 'o campo mora na caixa .orc-campo (a energia acompanha o tamanho dele)');
  assert.match(campo[1], /<textarea id="o-texto"/);
  assert.doesNotMatch(campo[1], /<svg/, 'a volta única em SVG (stroke-dashoffset, fora do compositor) saiu');
  const luz = /<span class="orc-campo__luz" aria-hidden="true">([\s\S]*?)<\/span>\s*$/.exec(campo[1]);
  assert.ok(luz, 'a energia, escondida do leitor de tela');
  for (const lado of ['cima', 'direita', 'baixo', 'esquerda']) assert.match(luz[1], new RegExp('<span class="orc-campo__lado orc-campo__lado--[hv] orc-campo__lado--' + lado + '"><span class="orc-campo__traco"></span></span>'), lado);
  assert.match(html, /<script src="js\/orcamento-campo\.js" defer><\/script>/);
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  const borda = blocoDe(css, '.orc-envio textarea');
  assert.match(borda, /(?:^|[;\s])border: 1px solid rgb\(var\(--ac-rgb\) \/ \.\d+\)/, 'a linha de 1 px na cor de ação, um tom abaixo: o traço aparece por cima dela');
  assert.match(borda, /caret-color: var\(--ac\)/, 'o cursor na cor de ação');
  const foco = blocoDe(css, '.orc-envio textarea:focus-visible');
  assert.ok(foco, 'o foco continua visível');
  assert.match(foco, /outline: none/, 'sem o anel ciano de 2 px por cima');
  assert.match(foco, /border-color: rgb\(var\(--ac-rgb\) \/ \.\d+\)/, 'o foco é a MESMA linha um tom mais clara');
  const tons = [borda, foco].map(b => Number(/rgb\(var\(--ac-rgb\) \/ (\.\d+)\)/.exec(b)[1]));
  assert.ok(tons[1] >= tons[0] + .25 && tons[1] >= .7, 'no foco a linha clareia de forma que se vê (revisão: um passo pequeno ficava no limite do WCAG 2.4.7): ' + tons);
  const raio = Number(/border-radius: (\d+)px/.exec(borda)[1]);
  for (const lado of ['h', 'v']) assert.match(css, new RegExp('\\.orc-campo__lado--' + lado + ' \\{[^}]*(?:left|top): ' + raio + 'px; (?:right|bottom): ' + raio + 'px'), 'os trilhos começam onde o canto do campo acaba (o mesmo raio que o JS lê): ' + lado);
  const daEnergia = css.split('\n').filter(l => /orc-campo/.test(l)).join('\n');
  assert.doesNotMatch(daEnergia, /blur|filter\s*:|shadow|glow|radial-gradient/i, 'sem desfoque, sem brilho, sem sombra');
});

test('o fluxo: @keyframes só de transform, infinito, só com movimento ligado e pausado fora da tela; 4 degraus de força só com transform e opacidade', () => {
  const css = semComentario(lerTexto('css/orcamento-palco.css'));
  assert.match(css, /\n\.orc-campo__luz \{ display: none; \}/, 'sem JS, sem medida ou sem movimento, o traço nem existe');
  const mov = /@media \(prefers-reduced-motion: no-preference\) \{([^@]*?\.orc-campo__luz[^@]*?)\n\}/.exec(css);
  assert.ok(mov, 'o traço só com movimento ligado');
  assert.match(mov[1], /html:not\(\.menos-movimento\) \.orc-campo\.is-medido \.orc-campo__luz \{[^}]*display: block/, 'o interruptor do rodapé também o desliga; só depois de medido');
  for (const eixo of ['x', 'y']) {
    const kf = new RegExp('@keyframes orc-campo-fluxo-' + eixo + ' \\{([\\s\\S]*?)\\}\\s*\\}').exec(css);
    assert.ok(kf, 'o fluxo no eixo ' + eixo);
    assert.doesNotMatch(kf[1].replace(/transform:[^;}]+/g, ''), /[a-z-]+:/, 'só transform (compositor; regra 1)');
  }
  assert.match(css, /\.orc-campo__lado--h \.orc-campo__traco \{[^}]*animation: orc-campo-fluxo-x [^;]*linear infinite/, 'constante: linear e sem fim');
  assert.match(css, /\.orc-campo__lado--v \.orc-campo__traco \{[^}]*animation: orc-campo-fluxo-y [^;]*linear infinite/);
  assert.match(css, /\.orc-campo\.is-fora \.orc-campo__traco \{[^}]*animation-play-state: paused/, 'fora da tela, pausa');
  const escalas = [0, 1, 2, 3].map(n => { const m = new RegExp('\\.orc-campo\\[data-energia="' + n + '"\\] \\.orc-campo__lado--h \\.orc-campo__traco::before \\{ transform: scaleX\\(([\\d.]+)\\)').exec(css); return m ? Number(m[1]) : NaN; });
  const opac = [0, 1, 2, 3].map(n => { const m = new RegExp('\\.orc-campo\\[data-energia="' + n + '"\\] \\.orc-campo__luz \\{ opacity: ([\\d.]+)').exec(css); return m ? Number(m[1]) : NaN; });
  for (const serie of [escalas, opac]) {
    assert.ok(serie.every(Number.isFinite), 'um valor por degrau: ' + serie);
    assert.ok(serie.every((v, i) => i === 0 || v > serie[i - 1]), 'cada degrau mais forte que o anterior: ' + serie);
    assert.ok(serie[0] > 0 && serie[3] <= 1, 'o degrau 0 ainda flui; o 3 é o traço inteiro');
  }
  assert.match(css, /\.orc-campo__traco::before \{[^}]*transition: transform [^;]*, opacity/, 'a troca de degrau é suave (transição de transform)');
  assert.doesNotMatch(css, /\.orc-campo__traco::before \{[^}]*transition:[^;]*(width|height|background)/, 'nada além de transform/opacidade muda');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.orc-campo\[data-energia\]:not\(\[data-energia="0"\]\) textarea \{[^}]*border-color: var\(--ac\)/, 'movimento reduzido: escrevendo, a linha parada sobe um tom (sem JS, nada muda)');
  assert.match(css, /html\.menos-movimento \.orc-campo\[data-energia\]:not\(\[data-energia="0"\]\) textarea \{[^}]*border-color: var\(--ac\)/, 'o interruptor do rodapé também');
});

test('a força: sobe com as letras, desce um degrau por vez quando a pessoa para (em até 3 s), sem rAF', () => {
  assert.deepEqual([0, 1, 7, 8, 19, 20, 500].map(C.nivel), [0, 1, 1, 2, 2, 3, 3]);
  let agora = 0; const fila = [];
  const relogio = { setTimeout: (f, ms) => { const t = { f, quando: agora + ms }; fila.push(t); return t; }, clearTimeout: t => { const i = fila.indexOf(t); if (i >= 0) fila.splice(i, 1); } };
  const andar = ms => { const fim = agora + ms; for (;;) { fila.sort((a, b) => a.quando - b.quando); const t = fila[0]; if (!t || t.quando > fim) break; fila.shift(); agora = t.quando; t.f(); } agora = fim; };
  const vistos = [];
  const e = C.energia(n => vistos.push(n), relogio);
  for (let i = 0; i < 25; i++) { e.escreveu(); andar(120); }
  assert.deepEqual(vistos, [1, 2, 3], 'sobe degrau a degrau e só avisa quando muda');
  assert.equal(fila.length, 1, 'um temporizador só, refeito a cada letra');
  andar(C.PAUSA_MS - 121);
  assert.equal(e.atual(), 3, 'logo depois de parar, ainda forte');
  andar(1); assert.equal(e.atual(), 2);
  andar(C.PASSO_MS); assert.equal(e.atual(), 1);
  andar(C.PASSO_MS); assert.equal(e.atual(), 0);
  assert.ok(C.PAUSA_MS + 2 * C.PASSO_MS >= 1500 && C.PAUSA_MS + 2 * C.PASSO_MS <= 3000, 'do 3 ao 0 entre 1,5 e 3 s');
  assert.equal(fila.length, 0, 'no 0 não sobra temporizador');
  andar(5000); assert.deepEqual(vistos, [1, 2, 3, 2, 1, 0]);
  e.escreveu(); assert.equal(e.atual(), 1, 'voltou a escrever: acorda de novo');
  assert.doesNotMatch(semComentario(lerTexto('js/orcamento-campo.js')), /requestAnimationFrame|setInterval/, 'sem laço próprio');
});

test('a volta: a cabeça do traço anda na mesma velocidade em todos os lados e entra em cada um quando sai do anterior', () => {
  for (const [w, h] of [[350, 104], [280, 104], [640, 150], [350, 300]]) {
    const r = 16, L = C.TRACO_PX, v = C.VELOCIDADE, g = C.geometria(w, h, r, L, v);
    assert.ok(g, w + '×' + h);
    const c = Math.PI * r / 2;
    assert.ok(Math.abs(g.perimetro - (2 * (w - 2 * r) + 2 * (h - 2 * r) + 4 * c)) < 1e-6);
    assert.ok(Math.abs(g.volta - g.perimetro / v) < 1e-9, 'a volta dura o perímetro na velocidade fixa');
    /* a cabeça (translate + L) de cada lado no tempo t, como o navegador anima: progresso = (t - atraso) / volta, linear, repetindo */
    const cabeca = (l, t) => { const p = (((t - l.atraso) / g.volta) % 1 + 1) % 1; return l.de + (l.ate - l.de) * p + L; };
    for (const l of g.lados) {
      const t0 = l.inicio / v;
      assert.ok(Math.abs(cabeca(l, t0 + 1e-6) - 1e-6 * v) < 1e-3, 'entra no começo do lado na hora certa (' + w + '×' + h + ')');
      assert.ok(Math.abs(cabeca(l, t0 + l.comprimento / v) - l.comprimento) < 1e-3, 'chega ao fim do lado na mesma velocidade');
      const antes = cabeca(l, t0 - 0.01);
      assert.ok(antes <= 0 || antes > l.comprimento + L - 1e-6, 'antes disso, nada no lado');
    }
  }
  /* o campo cresce no meio da volta (uma linha nova): a cabeça segue na mesma fração do caminho, sem pular */
  const g1 = C.geometria(350, 104, 16), g2 = C.geometria(350, 128, 16);
  for (const [t, d0] of [[0, 0], [3.7, 0], [41.2, 1.3], [600, 2.9]]) {
    const fr = ((C.VELOCIDADE * (t + d0)) % g1.perimetro) / g1.perimetro;
    const d1 = C.continuar(t, g1, d0, g2);
    assert.ok(d1 >= 0 && d1 < g2.volta, 'deslocamento dentro da volta (o atraso fica negativo e a animação não espera)');
    const fr2 = ((C.VELOCIDADE * (t + d1)) % g2.perimetro) / g2.perimetro;
    assert.ok(Math.abs(fr - fr2) < 1e-6 || Math.abs(Math.abs(fr - fr2) - 1) < 1e-6, 'mesma fração antes e depois: ' + fr + ' × ' + fr2);
  }
  assert.equal(C.continuar(-1, g1, 0, g2), 0, 'sem animação rodando ainda: começa do zero');
  assert.equal(C.continuar(5, null, 0, g2), 0, 'a 1ª medida começa do zero');
  assert.equal(C.geometria(0, 104, 16), null, 'escondido (sem tamanho): não mede');
  assert.equal(C.geometria(Number.NaN, 104, 16), null);
});

test('o microfone: centrado no disco (ganha da regra geral .btn span), o núcleo pisca enquanto grava e para com movimento reduzido', () => {
  const css = semComentario(lerTexto('css/orcamento-voz.css'));
  const icone = blocoDe(css, '.orc-mic .orc-mic__icone');
  assert.ok(icone, 'a regra do ícone tem de vencer ".btn span { display: inline-block }" (css/base.css), que o deixava torto');
  assert.match(icone, /display: inline-grid; place-items: center/);
  // dono, 24/11 tarde: "Gostei da opção A gravando e símbolo. Gostei, bem minimalista" → o anel fino da A, sem disco chapado
  assert.match(icone, /border-radius: 50%;[^}]*background-color: transparent; border: 1px solid var\(--line-2\)/, 'o anel de 1 px da variação A');
  assert.doesNotMatch(css, /\.orc-mic:hover \.orc-mic__icone \{[^}]*background-color: rgb\(var\(--ac-rgb\)/, 'no hover o anel não vira disco');
  assert.match(css, /\.orc-mic__icone::after \{[^}]*inset: -1px;[^}]*border: 1px solid transparent/, 'o traço que gira corre pelo próprio anel');
  assert.match(css, /\.orc-mic\.is-gravando \.orc-mic__nucleo \{[^}]*animation: orc-mic-pisca/, 'gravando: o núcleo pisca');
  const pisca = /@keyframes orc-mic-pisca \{([^@]*?)\}\s*\}/.exec(css);
  assert.ok(pisca, 'a piscada');
  assert.doesNotMatch(pisca[1].replace(/opacity:[^;}]+/g, ''), /[a-z-]+:/, 'só opacidade');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.orc-mic\.is-gravando \.orc-mic__nucleo \{[^}]*animation: none/, 'movimento reduzido: o núcleo fica aceso');
  assert.match(css, /html\.menos-movimento \.orc-mic\.is-gravando \.orc-mic__nucleo \{[^}]*animation: none/);
  assert.match(css, /#o-mic-rotulo \{[^}]*font-variant-numeric: tabular-nums/, 'o relógio da gravação não sacode');
});

test('o Enviar casado com o campo: a palavra e uma seta de traço escondida do leitor de tela, na altura do Falar', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  assert.match(html, /<button class="btn btn--primary orc-enviar" type="submit" id="o-enviar">Enviar<svg class="orc-enviar__seta" aria-hidden="true" focusable="false"/, 'o nome do botão continua "Enviar"');
  const palco = semComentario(lerTexto('css/orcamento-palco.css')), voz = semComentario(lerTexto('css/orcamento-voz.css'));
  assert.equal(px(blocoDe(palco, '.orc-envio #o-enviar'), 'min-height'), px(blocoDe(voz, '.orc-mic'), 'min-height'), 'Enviar e Falar com a mesma altura');
  assert.ok(px(blocoDe(palco, '.orc-envio #o-enviar'), 'min-height') >= 44, 'alvo de toque');
});

/* ==========================================================================
   A TRAVA DO TEXTO NAS PRÉVIAS (dono, 24/11, print do celular, e ele já tinha pedido antes: "essa sessão era pra ser unicamente das
   prévias, é para a pessoa olhar como se estivesse olhando um site de verdade"; depois: "Toda essa parte que envolve as prévias devem
   ser reformuladas em questão de texto, espaçamento e copy"). Em volta do site, no visor, só os CONTROLES (trocar de modelo,
   Celular/Computador, fechar, escolher) e um rótulo curto ("Modelo 2"). Nada de parágrafo de descrição nem legenda. Na seção dos
   modelos, o mínimo para decidir. Estes testes falham se o texto voltar.
   ========================================================================== */
const ROTULO_MAX = 12;
const blocoDoVisor = () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const i = html.indexOf('<div class="visor" id="o-visor"');
  assert.ok(i >= 0, 'o visor existe');
  const fim = html.indexOf('<footer', i);
  assert.ok(fim > i, 'o visor termina antes do rodapé da página');
  return html.slice(i, fim);
};
test('o visor no HTML: fora dos botões e do que só o leitor de tela ouve, nenhum texto à mostra; o diálogo continua com nome', () => {
  const visor = blocoDoVisor();
  assert.match(visor, /role="dialog" aria-modal="true" aria-label(?:ledby)?="[^"]+"/, 'o diálogo tem nome acessível');
  const solto = visor.replace(/<button[\s\S]*?<\/button>/g, ' ').replace(/<p class="sr-only"[^>]*>[\s\S]*?<\/p>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(solto, '', 'texto solto em volta da prévia: "' + solto + '"');
  assert.doesNotMatch(visor, /visor__resumo|visor__aviso/, 'a descrição e a legenda saíram');
  assert.match(semComentario(lerTexto('css/orcamento.css')), /@media \(max-width: 359px\) \{\s*\.visor \.visor__titulo \{[^}]*position: absolute;[^}]*overflow: hidden;[^}]*clip: rect\(0 0 0 0\)/, 'em 320 o rótulo fica só para o leitor de tela, vencendo a regra que abre o título em css/orcamento-palco.css');
  for (const f of ['css/orcamento.css', 'css/orcamento-palco.css', 'js/orcamento-visor.js']) assert.doesNotMatch(semComentario(lerTexto(f)), /visor__resumo|visor__aviso|o-visor-resumo/, f + ': nada que volte a desenhar a descrição ou a legenda');
});

/* o visor de verdade (js/orcamento-visor.js num vm, com o HTML dele): o título fica curto, a descrição e o nome do conceito não aparecem
   em lugar nenhum fora do site, e sem botão de escolher o rodapé some (nenhuma faixa vazia) */
function montarVisor() {
  const doc = criarDoc();
  const visor = blocoDoVisor();
  const raiz = doc.createElement('div'); raiz.id = 'o-visor'; raiz.hidden = true;
  for (const m of visor.matchAll(/<(\w+)([^>]*?)\sid="([^"]+)"([^>]*)>/g)) {
    if (m[3] === 'o-visor') continue;
    const e = doc.createElement(m[1]); e.id = m[3];
    if (/class="sr-only"/.test(m[2] + m[4])) e.className = 'sr-only';
    raiz.appendChild(e);
  }
  for (const larg of ['390', '1280']) { const b = doc.createElement('button'); b.setAttribute('data-aparelho', larg); raiz.appendChild(b); }
  doc.querySelectorAll = sel => raiz.querySelectorAll(sel);
  doc.querySelector = sel => (/=/.test(sel) ? null : raiz.querySelector(sel));   /* (o fechar procura o botão que abriu: aqui não há página em volta) */
  doc.createTextNode = t => { const e = doc.createElement('#texto'); e.textContent = t; return e; };
  doc.body = { children: [raiz] };
  doc.documentElement = { classList: { add() {}, remove() {} } };
  const win = { addEventListener() {}, BZPrevia: { desenhar: () => doc.createElement('div'), encaixar() {} } };
  win.window = win;
  vm.runInNewContext(lerTexto('js/orcamento-visor.js'), { window: win, document: doc, setTimeout, clearTimeout, JSON, String, Number });
  return { doc, raiz, win };
}
test('o visor aberto: o rótulo do modelo tem no máximo ' + ROTULO_MAX + ' caracteres e nenhuma descrição aparece fora do site', () => {
  const { doc, raiz, win } = montarVisor();
  const resumo = 'Uma direção sóbria e espaçosa que apresenta a Confeitaria como um trabalho de cuidado.';
  const lista = [
    { id: 'a', numero: 1, estrategia: 'conversao', conteudo: { nome_conceito: 'Peça em dois toques', resumo } },
    { id: 'b', numero: 2, estrategia: 'autoridade', conteudo: { nome_conceito: 'Uma fornada de cada vez', resumo } },
    { id: 'final', numero: 0, estrategia: 'final', conteudo: { nome_conceito: 'Final', resumo } }
  ];
  let pode = true;
  const V = win.BZVisor.criar({ lista: () => lista, podeEscolher: () => pode, escolhida: () => null, aoEscolher() {} });
  const foraDoSite = () => raiz.todos().filter(e => e.id !== 'o-visor-palco' && !e.classList.contains('sr-only') && !(e.parentNode && e.parentNode.id === 'o-visor-palco'))
    .map(e => e._texto).join(' ');
  for (const [id, rotulo] of [['b', 'Modelo 2'], ['a', 'Modelo 1'], ['final', 'Sua versão']]) {
    V.abrir(id);
    const t = doc.getElementById('o-visor-titulo').textContent;
    assert.equal(t, rotulo);
    assert.ok(t.length <= ROTULO_MAX, 'rótulo longo demais: "' + t + '"');
    const txt = foraDoSite();
    for (const proibido of [resumo, 'Uma fornada', 'Peça em dois', 'Para passar confiança', 'Para vender mais', 'colchetes']) assert.ok(!txt.includes(proibido), 'apareceu fora do site: ' + proibido);
    V.fechar();
  }
  V.abrir('final');
  assert.equal(doc.getElementById('o-visor-escolher').hidden, true);
  assert.equal(doc.getElementById('o-visor-rodape').hidden, true, 'sem o "Escolher", o rodapé some');
  V.fechar(); V.abrir('b');
  assert.equal(doc.getElementById('o-visor-rodape').hidden, false, 'com o "Escolher", o rodapé volta');
  pode = false; V.fechar(); V.abrir('b');
  assert.equal(doc.getElementById('o-visor-rodape').hidden, true);
  const abas = doc.getElementById('o-visor-abas').children;
  assert.match(abas[1].getAttribute('aria-label'), /^Modelo 2: Para passar confiança$/, 'quem usa leitor de tela ainda ouve o que cada modelo faz, nas abas');
});

/* a seção dos modelos: o texto que abre é curto e a regra dos ajustes (dinheiro: transparente, sem letra miúda) continua dita */
const LEAD_MAX_PALAVRAS = 18;
const contarPalavras = s => s.trim().split(/\s+/).filter(Boolean).length;
test('a seção dos modelos: lead curto, a regra do ajuste dita, sem a descrição longa à mostra no cartão nem botão repetido', () => {
  const html = semComentario(lerTexto('orcamento.html'));
  const lead = /<p class="orc-bloco__lead" id="o-dir-lead">([^<]*)<\/p>/.exec(html);
  assert.ok(lead, 'o lead da seção');
  assert.ok(contarPalavras(lead[1]) <= LEAD_MAX_PALAVRAS, 'lead com ' + contarPalavras(lead[1]) + ' palavras: "' + lead[1] + '"');
  assert.match(lead[1], /Trazer cores ou uma seção de outro modelo conta como um ajuste/, 'a regra do ajuste continua antes de escolher');
  const js = semComentario(lerTexto('js/orcamento.js'));
  const textos = /var TEXTOS_MANUAL = \{([\s\S]*?)\};/.exec(js);
  assert.ok(textos, 'os textos da fila manual');
  for (const m of textos[1].matchAll(/'([^']+)'/g)) assert.ok(contarPalavras(m[1]) <= LEAD_MAX_PALAVRAS, 'texto da seção longo: "' + m[1] + '"');
  const regra = /var REGRA_DOS_MODELOS = '([^']+)'/.exec(js);
  assert.ok(regra && regra[1].replace(/\\n/g, '\n') === lead[1], 'o lead da fila manual (modelos prontos) é o mesmo do HTML');
  assert.match(lead[1], /^[^\n]+\.\n[^\n]+\.$/, 'uma frase por linha (a quebra pelo sentido)');
  assert.match(semComentario(lerTexto('css/orcamento-modelos.css')), /#o-direcoes \.orc-bloco__lead \{[^}]*white-space: pre-line/, 'o \\n do texto vira quebra de linha');
  const gerando = /var TEXTO_GERANDO = '([^']+)'/.exec(js);
  assert.ok(gerando && contarPalavras(gerando[1]) <= LEAD_MAX_PALAVRAS && /pode sair/i.test(gerando[1]), 'enquanto gera: uma frase só, dita uma vez na seção (não em cada cartão)');
  assert.doesNotMatch(js, /el\('p', 'dir__resumo', 'Pode sair: ao voltar a esta página, a geração continua\.'\)/, 'o "pode sair" não se repete nos três cartões');
  assert.match(js, /el\('p', 'dir__resumo sr-only', d\.conteudo\.resumo\)/, 'a descrição do modelo fica para o leitor de tela (a miniatura é aria-hidden); na tela, a prévia fala por ela');
  assert.doesNotMatch(js, /'Abrir o modelo ' \+ r\.numero/, 'a recomendação não repete o botão que o cartão já tem');
  assert.match(js, /'O Zero recomenda'/, 'a recomendação continua dizendo de quem é');
  /* o selo do recomendado nunca por cima do site (19/11 cobria a marca do negócio; 24/11 cortava o botão da miniatura): ele fica na parte de
     informação do cartão, no fluxo, e não flutua sobre a miniatura */
  const selo = /\n\.dir__recomendado \{([^}]*)\}/.exec(semComentario(lerTexto('css/orcamento-modelos.css')));
  assert.ok(selo, 'a regra do selo');
  assert.doesNotMatch(selo[1], /position:\s*(absolute|fixed)|transform:|top:/, 'o selo não flutua sobre a prévia');
});

/* (revisão visual da Fase 2, regra do dono "quebra de linha pelo sentido") "em 1 toque" e "a matrícula" nunca se separam; "Peça o seu orçamento"
   só quebra antes de "em 1 toque" */
test('os títulos da miniatura quebram só pelo sentido (espaço que não quebra)', () => {
  const T = N.TITULOS;
  assert.ok(T.servicos.includes('Peça o seu orçamento em 1 toque'));
  assert.ok(T.saude.includes('um\u00a0horário') && T.saude.includes('pelo\u00a0celular'));
  assert.ok(T.educacao.includes('a matrícula'));
});
