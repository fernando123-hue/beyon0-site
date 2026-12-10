/* OS AVISOS DA D1 NO PAINEL (PR 3b-3c, Task 11; spec §1 item 3 e §12): os 4 momentos que o dono avisa (prévia pronta, site no ar, material parado e aviso prévio do apagamento
   do material), cada um com a mensagem pronta; o link de retomada de uso único NUNCA vai num href (nem wa.me/?text=, nem mailto com corpo): o dono
   copia e cola. Sem innerHTML (tudo por textContent). O módulo é JS de navegador (IIFE): roda aqui com um window de mentira.  node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { MOMENTOS_DE_AVISO } from '../../api/_entrega/painel-entrega.mjs';

const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const semComentario = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const FONTE = ler('js/painel-entregas.js'), COMUM = ler('js/painel-pedido-comum.js'), HTML = ler('painel.html'), CSS = ler('painel.css');
const janela = {};
new Function('window', 'document', FONTE)(janela, { getElementById: () => null, addEventListener() {} });   /* (sem os elementos do painel o módulo só expõe os textos) */
const T = janela.BZPainelEntregas.TEXTOS;
const LINK = 'https://x.test/orcamento#retomar=ABC';

test('há texto pronto para cada momento que a API do dono lista, nem um a mais nem a menos', () => {
  assert.deepEqual(Object.keys(T).sort(), [...MOMENTOS_DE_AVISO].sort());
  assert.equal(Object.keys(T).length, 4);
});

test('os 4 textos: o link entra, valem 7 dias e abrem uma vez, sem preço, sem "Prezado", em voz da empresa, sem o nome do dono e sem fecho de telemarketing', () => {
  for (const [momento, esperado] of [['previa', /prévia do seu site está pronta/i], ['no_ar', /site está no ar/i], ['material_parado', /aguardando o material/i], ['material_apagar', /material do seu site está parado/i]]) {
    const t = T[momento].texto(LINK);
    assert.match(t, esperado, momento); assert.ok(t.includes('#retomar=ABC'), momento + ': o link entra no texto');
    assert.ok(!/R\$|\d+\s?%|prezad|estimado cliente|fico à disposição|aguardo (o )?retorno|solução|fique à vontade|qualquer dúvida/i.test(t), 'sem preço nem fórmula de carta: ' + t);
    assert.match(t, /^Aqui é a Beyon Zero\./, momento + ': diz quem é, como a empresa falaria (o "Oi, nome!" vem do componente)');
    assert.match(t, /vale por 7 dias e abre uma vez/, momento);
    assert.ok(!/[—–]|\*\*|^\s*[-•]/m.test(t), momento + ': sem travessão, negrito nem lista');
    assert.ok(t.split(/\s+/).length <= 70, momento + ': mensagem curta (' + t.split(/\s+/).length + ' palavras)');
  }
  assert.match(T.previa.texto('L'), /aprova ou manda a sua lista de ajustes/);
  assert.match(T.material_parado.texto('L'), /^Aqui é a Beyon Zero./);
  /* 19/11, a ordem nova: o site só vai ao ar com o restante PAGO; o aviso "no ar" não cobra nada nem fala de sair do ar, e diz a passagem para a conta do cliente */
  assert.match(T.no_ar.texto('L'), /passamos o site para uma conta no seu nome/);
  assert.doesNotMatch(T.no_ar.texto('L'), /paga o restante|3 dias|sai do ar/);
  assert.match(T.material_parado.texto('L'), /projeto fica parado/); assert.match(T.material_parado.texto('L'), /Nada vai ao ar sem a sua autorização/);
  for (const [m, x] of Object.entries(T)) assert.doesNotMatch(x.texto('L'), /sai do ar|3 dias|3º dia/, m + ': não existe saída do ar pelo restante');
  assert.equal(new Set(Object.values(T).map(x => x.assunto)).size, 4, 'cada aviso tem o seu assunto');
  assert.ok(!/imagens do modelo/.test(JSON.stringify(Object.values(T).map(x => x.texto('L')))), '22/10: nenhuma promessa de imagens do modelo');
});

test('o aviso prévio do apagamento (material_apagar): diz que o material parado vai ser apagado, quando (30 dias depois da mensagem), como evitar (pelo link) e o que NÃO é apagado', () => {
  const t = T.material_apagar.texto(LINK);
  assert.match(t, /^Aqui é a Beyon Zero\. Faz meses que o material do seu site está parado\./, 'abre dizendo o que houve, sem pressão');
  assert.match(t, /Se você mandar ou mexer no material por este link, nós não apagamos nada\. Se não, nós apagamos o que você mandou/, 'abre pelo que o cliente pode fazer');
  assert.match(t, /30 dias depois desta mensagem/);
  assert.match(t, /\(a logomarca, as fotos e os textos\)/, 'diz o que é o material, com as palavras do cliente');
  assert.doesNotMatch(t, /logo,/, 'não é "logo" solto (parece advérbio)');
  assert.match(t, /pedido e o pagamento não são apagados/);
  assert.ok(!/projeto (será|vai ser) (apagado|cancelado)|perder o (site|projeto|pedido)|última chance|urgente/i.test(t), 'sem medo nem pressão e sem dizer que o projeto some');
});

test('o link de retomada NUNCA vai num endereço: nada de ?text=, ?subject=, &body= no componente de aviso nem no módulo novo; o WhatsApp abre só com o número', () => {
  for (const [nome, fonte] of [['painel-pedido-comum.js', COMUM], ['painel-entregas.js', FONTE]]) {
    const s = semComentario(fonte);
    assert.ok(!/\?text=|\bsubject=|\bbody=/.test(s), nome + ' monta um endereço com o texto dentro');
    assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(s), nome + ': tudo por textContent');
  }
  assert.match(semComentario(COMUM), /'https:\/\/wa\.me\/' \+ digitos(?!\s*\+)/, 'o WhatsApp abre só com o número');
  assert.match(semComentario(COMUM), /'mailto:' \+ email(?!\s*\+)/, 'o e-mail abre só com o endereço');
});

test('o painel ganha o bloco dos avisos e carrega o módulo; sem estilo embutido (CSP)', () => {
  assert.match(HTML, /id="bloco-avisos"/); assert.match(HTML, /id="avisos"/); assert.match(HTML, /id="avisos-estado"[^>]*role="status"/);
  assert.match(HTML, /id="t-avisos" tabindex="-1"/, 'o título recebe o foco depois do "Já avisei"');
  assert.match(HTML, /<script src="js\/painel-entregas\.js" defer><\/script>/);
  assert.ok(HTML.indexOf('<script src="js/painel-pedido-comum.js"') < HTML.indexOf('<script src="js/painel-entregas.js"'), 'o componente comum carrega antes');
  assert.ok(!/<style|\sstyle="/.test(HTML));
});

test('o módulo marca o aviso como feito (POST aviso_feito com o momento), devolve o foco ao título e nunca guarda o link', () => {
  const s = semComentario(FONTE);
  assert.match(s, /aviso_feito: a\.codigo, momento: a\.momento/);
  assert.match(s, /\$\('t-avisos'\)\.focus\(\)/);
  assert.ok(!/localStorage|sessionStorage|console\.(log|info|debug)/.test(s), 'o link de uso único não vai para armazenamento nem console');
});

test('o telefone vem como o banco manda ({nome, telefone, email}) e é mostrado por C.telefone; o cartão passa o contato inteiro ao aviso', () => {
  const s = semComentario(FONTE);
  assert.match(s, /C\.telefone\(a\.contato && a\.contato\.telefone\)/);
  assert.match(s, /contato: a\.contato \|\| \{\}/);
});

test('o CSS do painel: a caixa da mensagem e o bloco não ganham blur, sombra nem brilho, e não alargam a tela (largura 100%, sem largura fixa)', () => {
  const bloco = CSS.split('\n').filter(l => /pn__aviso-(pronto|texto)|#bloco-avisos|#avisos-atualizar/.test(l)).join('\n');
  assert.match(bloco, /\.pn__aviso-pronto/); assert.match(bloco, /\.pn__aviso-texto/);
  assert.match(bloco, /\.pn__aviso-texto[^{]*\{[^}]*width: 100%/); assert.match(bloco, /\.pn__aviso-texto[^{]*\{[^}]*box-sizing: border-box/);
  assert.match(bloco, /\.pn__aviso-texto[^{]*\{[^}]*font-size: 1rem/, 'texto que importa com 16 px');
  assert.ok(!/blur|box-shadow|text-shadow|drop-shadow|backdrop|filter/.test(bloco), 'sem blur nem sombra');
  assert.ok(!/blur\(|box-shadow|text-shadow|drop-shadow|backdrop-filter/.test(CSS.replace(/\/\*\s*====\s*NEON-PAINEL: início[\s\S]*?NEON-PAINEL: fim\s*====\s*\*\//, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'o CSS do painel inteiro segue sem blur nem sombra (menos o bloco NEON-PAINEL, exceção do dono: painel-inicio.test.mjs o vigia)');
});

test('acessibilidade do aviso: caixa só de leitura com aria-label, "Copiar a mensagem" e o estado com role=status', () => {
  const s = semComentario(COMUM);
  assert.match(s, /msg\.readOnly = true/); assert.match(s, /msg\.setAttribute\('aria-label', 'Mensagem pronta: '/);
  assert.match(s, /'Copiar a mensagem'/); assert.match(s, /estado\.setAttribute\('role', 'status'\)/);
});

/* ---- o módulo de verdade, com um DOM de mentira mínimo (cartão, leitura da fila, "Já avisei") ---- */
function no(tag, classe, texto) {
  let filhos = [], texto_ = texto === undefined || texto === null ? '' : String(texto);
  const n = {
    tag, className: classe || '', attrs: {}, ouvintes: {}, disabled: false, hidden: false, focado: false,
    get children() { return filhos; }, get childNodes() { return filhos; },
    get textContent() { return texto_; }, set textContent(v) { texto_ = String(v); filhos = []; },
    appendChild(f) { filhos.push(f); return f; }, replaceChild(novo, velho) { filhos[filhos.indexOf(velho)] = novo; return velho; },
    setAttribute(k, v) { n.attrs[k] = String(v); }, addEventListener(t, f) { (n.ouvintes[t] = n.ouvintes[t] || []).push(f); },
    focus() { n.focado = true; }, clicar() { (n.ouvintes.click || []).forEach(f => f()); }
  };
  return n;
}
const achar = (raiz, pred) => { if (pred(raiz)) return raiz; for (const f of raiz.children) { const r = achar(f, pred); if (r) return r; } return null; };
const esperar = () => new Promise(r => setTimeout(r, 5));
const PASSO_DO = { previa: 'previa', no_ar: 'concluida', material_parado: 'material', material_apagar: 'material' };   /* (o passo que a fila traz: vendas_avisos_lista, 28/10) */
const ITEM = (momento, i) => ({ conversa_id: '1111111' + i + '-1111-4111-8111-111111111111', codigo: 'BZ-0000' + i, momento, passo: PASSO_DO[momento], desde: '2026-10-20T12:00:00Z', contato: { nome: 'Ana ' + i, telefone: '+55679912345' + i + '0', email: null } });

function montarPainel({ itens, aoPostar }) {
  const ids = {}, ouvintes = {}, chamadas = [];
  for (const id of ['avisos', 'avisos-estado', 'bloco-avisos', 't-avisos', 'avisos-atualizar']) ids[id] = no('x');
  ids['bloco-avisos'].hidden = true;
  const P = {
    el: no, data: d => 'dia ' + String(d).slice(0, 10), recusada: e => !!(e && e.status === 401),
    pedir(caminho, opcoes) {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
      chamadas.push({ caminho, metodo: opcoes && opcoes.method, corpo });
      if (caminho === '?fila=avisos') return Promise.resolve({ json: () => Promise.resolve({ itens: P.itens, total: P.itens.length }) });
      return aoPostar(corpo);
    },
    itens
  };
  const janela = { BZPainel: P };
  const doc = { getElementById: id => ids[id], addEventListener: (t, f) => { ouvintes[t] = f; } };
  const contexto = vm.createContext({ window: janela, document: doc, location: { origin: 'https://x.test' }, navigator: {}, setTimeout, clearTimeout });
  vm.runInContext(COMUM, contexto); vm.runInContext(FONTE, contexto);
  return { ids, ouvintes, chamadas, P };
}
const ok = corpo => () => Promise.resolve({ json: () => Promise.resolve(corpo) });
const MOMENTOS = ['previa', 'no_ar', 'material_parado', 'material_apagar'];

test('o painel de verdade: um cartão por momento, momento desconhecido ignorado sem quebrar, e a contagem diz só o que foi desenhado', async () => {
  const itens = [...MOMENTOS.map(ITEM), ITEM('momento_que_ninguem_conhece', 9)];
  const { ids, ouvintes } = montarPainel({ itens, aoPostar: ok({ ok: true }) });
  ouvintes['bz-painel:entrou']();
  await esperar();
  assert.equal(ids['bloco-avisos'].hidden, false, 'o bloco aparece');
  assert.equal(ids.avisos.children.length, 4, 'quatro cartões, o desconhecido fica de fora');
  assert.equal(ids['avisos-estado'].textContent, '4 avisos para mandar.');
  const titulos = ids.avisos.children.map(c => achar(c, n => / desde dia/.test(n.textContent)).textContent.split(' desde ')[0]);
  assert.deepEqual(titulos, MOMENTOS.map(m => T[m].titulo), 'cada cartão usa o título do seu momento');
  for (const c of ids.avisos.children) {
    assert.ok(achar(c, n => n.tag === 'button' && /^Preparar /.test(n.textContent)), 'tem "Preparar"');
    assert.ok(achar(c, n => n.tag === 'button' && n.textContent === 'Já avisei'), 'tem "Já avisei"');
  }
  assert.ok(achar(ids.avisos.children[0], n => n.textContent === 'WhatsApp +55 67 99123-4500'), 'o telefone vem como o banco manda e aparece formatado');
});

test('o painel de verdade: o aviso "no ar" só vira cartão na CONCLUÍDA (restante pago); suspensa, encerrada, sem o passo e a antiga no ar sem o restante não oferecem "O seu site está no ar!"', async () => {
  for (const passo of ['no_ar', 'suspensa', 'encerrada', undefined]) {
    const { ids, ouvintes } = montarPainel({ itens: [{ ...ITEM('no_ar', 5), passo }], aoPostar: ok({}) });
    ouvintes['bz-painel:entrou'](); await esperar();
    assert.equal(ids.avisos.children.length, 0, 'passo ' + passo + ': nenhum cartão');
    assert.equal(ids['avisos-estado'].textContent, 'Nenhum aviso para mandar hoje.');
  }
  const concluida = montarPainel({ itens: [ITEM('no_ar', 5)], aoPostar: ok({}) });
  concluida.ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(concluida.ids.avisos.children.length, 1, '19/11: o pedido conclui ao entrar no ar (restante já pago) e o aviso "no ar" ainda é devido');
});

test('o painel de verdade: os lembretes do restante da regra antiga não viram cartão (não existe saída do ar)', async () => {
  const itens = ['restante_lembrete_1', 'restante_lembrete_2'].map((m, i) => ({ ...ITEM('previa', i), momento: m, passo: 'no_ar' }));
  const { ids, ouvintes } = montarPainel({ itens, aoPostar: ok({}) });
  ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(ids.avisos.children.length, 0);
  assert.equal(ids['avisos-estado'].textContent, 'Nenhum aviso para mandar hoje.');
});

test('o painel de verdade: fila vazia diz que não há aviso; um item só diz "1 aviso"', async () => {
  const vazio = montarPainel({ itens: [], aoPostar: ok({}) });
  vazio.ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(vazio.ids['avisos-estado'].textContent, 'Nenhum aviso para mandar hoje.');
  assert.equal(vazio.ids.avisos.children.length, 0);
  const um = montarPainel({ itens: [ITEM('previa', 1)], aoPostar: ok({}) });
  um.ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(um.ids['avisos-estado'].textContent, '1 aviso para mandar.');
});

test('o painel de verdade: "Já avisei" manda {aviso_feito: código, momento}, e "Aviso marcado." só aparece com resposta ok (o foco volta ao título)', async () => {
  const itens = MOMENTOS.map(ITEM);
  const { ids, ouvintes, chamadas, P } = montarPainel({ itens, aoPostar: ok({ ok: true }) });
  ouvintes['bz-painel:entrou'](); await esperar();
  const quarto = ids.avisos.children[3];   /* material_apagar */
  P.itens = itens.filter(i => i.momento !== 'material_apagar');   /* (depois de marcar, o servidor já não lista o aviso) */
  achar(quarto, n => n.tag === 'button' && n.textContent === 'Já avisei').clicar();
  await esperar();
  const post = chamadas.filter(c => c.metodo === 'POST');
  assert.deepEqual(post, [{ caminho: '', metodo: 'POST', corpo: { aviso_feito: 'BZ-00003', momento: 'material_apagar' } }]);
  assert.match(ids['avisos-estado'].textContent, /^Aviso marcado\. 3 avisos para mandar\.$/);
  assert.equal(ids['t-avisos'].focado, true, 'o foco volta ao título do bloco');
  assert.equal(ids.avisos.children.length, 3, 'a lista foi lida de novo');
});

test('o painel de verdade: se o POST falha, mostra a mensagem do servidor, não diz "Aviso marcado." e libera o botão para tentar de novo', async () => {
  const itens = [ITEM('no_ar', 2)];
  const falha = () => Promise.reject(Object.assign(new Error('Este aviso não é mais devido.'), { status: 409 }));
  const { ids, ouvintes, chamadas } = montarPainel({ itens, aoPostar: falha });
  ouvintes['bz-painel:entrou'](); await esperar();
  const feito = achar(ids.avisos.children[0], n => n.tag === 'button' && n.textContent === 'Já avisei');
  feito.clicar();
  assert.equal(feito.disabled, true, 'um toque só enquanto espera');
  await esperar();
  assert.equal(ids['avisos-estado'].textContent, 'Este aviso não é mais devido.');
  assert.ok(!/Aviso marcado/.test(ids['avisos-estado'].textContent));
  assert.equal(feito.disabled, false, 'o botão volta');
  assert.equal(chamadas.filter(c => c.caminho === '?fila=avisos').length, 1, 'não recarregou a lista como se tivesse dado certo');
  assert.equal(ids['t-avisos'].focado, false);
});

test('o painel de verdade: sair do painel esvazia o bloco (nome, telefone e links dos clientes não ficam na página)', async () => {
  const { ids, ouvintes } = montarPainel({ itens: [ITEM('previa', 1)], aoPostar: ok({}) });
  ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(ids.avisos.children.length, 1);
  ouvintes['bz-painel:saiu']();
  assert.equal(ids.avisos.children.length, 0); assert.equal(ids['avisos-estado'].textContent, ''); assert.equal(ids['bloco-avisos'].hidden, true);
});

test('o painel de verdade: "Preparar" pede o link de retomada da conversa do aviso e a mensagem do momento chega pronta, com o link e sem endereço de terceiro', async () => {
  const itens = MOMENTOS.map(ITEM);
  const codigo = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  const { ids, ouvintes, chamadas } = montarPainel({ itens, aoPostar: ok({ codigo }) });
  ouvintes['bz-painel:entrou'](); await esperar();
  const cartao = ids.avisos.children[3];   /* material_apagar */
  achar(cartao, n => n.tag === 'button' && /^Preparar /.test(n.textContent)).clicar();
  await esperar();
  assert.deepEqual(chamadas.filter(c => c.metodo === 'POST').map(c => c.corpo), [{ link_retomada: itens[3].conversa_id }], 'o link é da conversa deste aviso');
  const msg = achar(cartao, n => n.tag === 'textarea');
  assert.ok(msg.value.startsWith('Oi, Ana! Aqui é a Beyon Zero.'));
  assert.ok(msg.value.includes('https://x.test/orcamento#retomar=' + codigo) && /nós apagamos o que você mandou/.test(msg.value));
  assert.equal(achar(cartao, n => n.tag === 'a').href, 'https://wa.me/5567991234530');
});

test('a voz é uma só no painel: as mensagens da fila de modelos e do lembrete dos modelos também abrem com "Aqui é a Beyon Zero."', () => {
  for (const f of ['js/painel-fila.js', 'js/painel-lembretes.js', 'js/painel-entregas.js']) {
    const s = ler(f);
    assert.doesNotMatch(s, /Aqui é da Beyon Zero/, f + ': a mensagem do dono diz quem é, com o nome dele');
    assert.match(s, /Aqui é a Beyon Zero\./, f);
  }
});

test('anonimato (dono, 20/11): nenhum texto do painel carrega o nome do dono', () => {
  for (const f of fs.readdirSync(new URL('../../js/', import.meta.url)).filter(n => /^(painel|orcamento-painel).*\.js$/.test(n))) {
    assert.doesNotMatch(ler('js/' + f), /Fernando/i, f + ': o painel fala como a empresa, nunca com o nome do dono');
  }
});

test('o aviso "no ar" não cobra nada; a entrega antiga (no ar sem o restante) não tem mensagem, e os lembretes da regra antiga também não', () => {
  const P = janela.BZPainelEntregas;
  assert.equal(P.textoDo({ momento: 'no_ar', passo: 'no_ar' }), null);
  assert.equal(P.textoDo({ momento: 'no_ar', passo: 'concluida' }), T.no_ar);
  assert.equal(P.textoDo({ momento: 'previa', passo: 'previa' }), T.previa);
  for (const momento of ['restante_lembrete_1', 'restante_lembrete_2', 'inventado']) assert.equal(P.textoDo({ momento, passo: 'no_ar' }), null, momento);
  assert.equal(P.NO_AR_ANTIGO, undefined);
  assert.doesNotMatch(T.no_ar.texto('L'), /restante|3 dias/);
});

test('avisos automáticos: o texto do e-mail (servidor) é o do painel, palavra por palavra, sem a abertura "Aqui é a Beyon Zero. "', async () => {
  const textos = await import('../../api/_entrega/avisos-textos.mjs');
  const { TEXTOS: S, textoDo } = textos;
  const ABERTURA = 'Aqui é a Beyon Zero. ';
  assert.deepEqual(Object.keys(S).sort(), Object.keys(T).sort(), 'os mesmos momentos');
  for (const m of Object.keys(T)) assert.equal(ABERTURA + S[m].texto(LINK), T[m].texto(LINK), m);
  assert.equal(textos.NO_AR_ANTIGO, undefined);
  assert.equal(textoDo({ momento: 'no_ar', passo: 'no_ar' }), null, 'nada sai para um site no ar sem o restante pago');
  assert.equal(textoDo({ momento: 'no_ar', passo: 'concluida' }), S.no_ar);
  for (const momento of ['restante_lembrete_1', 'restante_lembrete_2', 'xx']) assert.equal(textoDo({ momento, passo: 'no_ar' }), null, momento);
});

/* ---------- o bloco do restante não pago (js/painel-restante.js): registrar a cobrança e, 24 h depois, encerrar; nada fecha sem o toque e a confirmação ---------- */
const RESTANTE = (i, extra = {}) => ({ conversa_id: 'c' + i, codigo: 'BZ-0000' + i, cobrado_em: null, encerrar_a_partir: null, pode_encerrar: false, pix_aberto: false, em_verificacao: false,
  contato: { nome: 'Ana ' + i, telefone: '+55679912345' + i + '0' }, ...extra });
const COBRADO = { cobrado_em: '2026-12-01T12:00:00Z', encerrar_a_partir: '2026-12-02T12:00:00Z' };
function montarRestante({ itens, parados, aoPostar = ok({ ok: true }), confirma = true }) {
  const ids = {}, ouvintes = {}, chamadas = [], perguntas = [], avisos = [];
  for (const id of ['restante', 'restante-estado', 'bloco-restante', 't-restante', 'restante-atualizar']) ids[id] = no('x');
  ids['bloco-restante'].hidden = true;
  const P = {
    el: no, data: d => 'dia ' + String(d).slice(0, 10), recusada: e => !!(e && e.status === 401), avisar: (fonte, d) => avisos.push([fonte, d]),
    pedir(caminho, opcoes) {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
      chamadas.push({ caminho, metodo: opcoes && opcoes.method, corpo });
      if (caminho === '?fila=restante') return Promise.resolve({ json: () => Promise.resolve({ itens: P.itens, total: P.itens.length, parados }) });
      return aoPostar(corpo);
    },
    itens
  };
  const janelaR = { BZPainel: P, confirm: texto => { perguntas.push(texto); return confirma; } };
  const doc = { getElementById: id => ids[id], addEventListener: (t, f) => { ouvintes[t] = f; } };
  const contexto = vm.createContext({ window: janelaR, document: doc, location: { origin: 'https://x.test' }, navigator: {}, setTimeout, clearTimeout });
  vm.runInContext(COMUM, contexto); vm.runInContext(ler('js/painel-restante.js'), contexto);
  return { ids, ouvintes, chamadas, perguntas, avisos, P };
}
const botaoDe = (cartao, texto) => achar(cartao, n => n.tag === 'button' && n.textContent === texto);
const temTexto = (cartao, re) => !!achar(cartao, n => re.test(n.textContent));

test('restante no painel: o bloco, o módulo na ordem certa, só textContent, sem console nem armazenamento, e o CSS de celular dos outros blocos', () => {
  assert.match(HTML, /id="bloco-restante"/); assert.match(HTML, /id="restante-estado"[^>]*role="status"/); assert.match(HTML, /id="t-restante" tabindex="-1"/);
  assert.ok(HTML.indexOf('src="js/painel-pedido-comum.js"') < HTML.indexOf('src="js/painel-restante.js"'));
  assert.ok(HTML.indexOf('src="js/painel-restante.js"') < HTML.indexOf('src="js/painel-inicio.js"'));
  const s = semComentario(ler('js/painel-restante.js'));
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write|console\.|localStorage|sessionStorage|\?text=/.test(s));
  assert.match(CSS, /#bloco-restante \.pn__ajuda/); assert.match(CSS, /#bloco-restante \.pn__estado/);
});

test('restante no painel: cada cartão oferece só o que dá para fazer agora; o início conta só o que pede um toque', async () => {
  const itens = [RESTANTE(1), RESTANTE(2, COBRADO), RESTANTE(3, { ...COBRADO, pode_encerrar: true }), RESTANTE(4, { ...COBRADO, pode_encerrar: true, pix_aberto: true }), RESTANTE(5, { em_verificacao: true })];
  const { ids, ouvintes, avisos } = montarRestante({ itens });
  ouvintes['bz-painel:entrou'](); await esperar();
  assert.equal(ids['bloco-restante'].hidden, false);
  const [novo, esperando, pronto, comPix, estranho] = ids.restante.children;
  assert.ok(botaoDe(novo, 'Registrar cobrança') && !botaoDe(novo, 'Encerrar por restante'));
  assert.ok(!botaoDe(esperando, 'Registrar cobrança') && !botaoDe(esperando, 'Encerrar por restante'));
  assert.ok(temTexto(esperando, /Dá para encerrar a partir de dia 2026-12-02/));
  assert.ok(botaoDe(pronto, 'Encerrar por restante'));
  assert.ok(!botaoDe(comPix, 'Encerrar por restante') && temTexto(comPix, /Pix aberto/));
  assert.ok(!botaoDe(estranho, 'Encerrar por restante') && temTexto(estranho, /Mercado Pago/));
  assert.ok(temTexto(novo, /^WhatsApp \+55 67 99123-4510$/));
  assert.equal(JSON.stringify([avisos.at(-1)[0], avisos.at(-1)[1].n]), '["restante",2]', 'o novo (cobrar) e o pronto (encerrar)');
});

test('restante no painel: registrar e encerrar pedem confirmação; sem o "sim" nada vai; com ele vai o pedido certo e o lembrete dos 6 meses aparece', async () => {
  const itens = [RESTANTE(1), RESTANTE(3, { ...COBRADO, pode_encerrar: true })];
  const nao = montarRestante({ itens, confirma: false });
  nao.ouvintes['bz-painel:entrou'](); await esperar();
  botaoDe(nao.ids.restante.children[0], 'Registrar cobrança').clicar();
  botaoDe(nao.ids.restante.children[1], 'Encerrar por restante').clicar();
  await esperar();
  assert.equal(nao.perguntas.length, 2);
  assert.match(nao.perguntas[0], /BZ-00001.*24 horas/); assert.match(nao.perguntas[1], /BZ-00003.*restante não foi pago.*cópia de trabalho.*6 meses/);
  assert.equal(nao.chamadas.filter(c => c.metodo === 'POST').length, 0);

  const sim = montarRestante({ itens, aoPostar: ok({ ok: true, lembrete: 'Guarde a cópia por 6 meses.' }) });
  sim.ouvintes['bz-painel:entrou'](); await esperar();
  botaoDe(sim.ids.restante.children[0], 'Registrar cobrança').clicar(); await esperar();
  assert.match(sim.ids['restante-estado'].textContent, /^Cobrança de BZ-00001 registrada\./);
  botaoDe(sim.ids.restante.children[1], 'Encerrar por restante').clicar(); await esperar();
  assert.deepEqual(sim.chamadas.filter(c => c.metodo === 'POST').map(c => c.corpo), [{ restante_cobrado: 'BZ-00001' }, { encerrar: 'BZ-00003', motivo: 'restante' }]);
  assert.match(sim.ids['restante-estado'].textContent, /^BZ-00003 encerrado\. Guarde a cópia por 6 meses\./);
  assert.equal(sim.ids['t-restante'].focado, true);
});

test('restante no painel: a recusa do servidor aparece e o botão volta; sair esvazia o bloco', async () => {
  const falha = () => Promise.reject(Object.assign(new Error('Há um Pix do restante em andamento.'), { status: 409 }));
  const { ids, ouvintes } = montarRestante({ itens: [RESTANTE(3, { ...COBRADO, pode_encerrar: true })], aoPostar: falha });
  ouvintes['bz-painel:entrou'](); await esperar();
  const b = botaoDe(ids.restante.children[0], 'Encerrar por restante');
  b.clicar();
  assert.equal(b.disabled, true);
  await esperar();
  assert.equal(ids['restante-estado'].textContent, 'Há um Pix do restante em andamento.');
  assert.equal(b.disabled, false);
  ouvintes['bz-painel:saiu']();
  assert.equal(ids.restante.children.length, 0); assert.equal(ids['bloco-restante'].hidden, true);
});

test('restante no painel: o cancelamento parado aparece primeiro, conta no início e só é desfeito com a confirmação', async () => {
  const parados = [{ codigo: 'BZ-00009', pedida_em: '2026-12-03T12:00:00Z', contato: { nome: 'Bia', telefone: '+5567991234599' } }];
  const nao = montarRestante({ itens: [], parados, confirma: false });
  nao.ouvintes['bz-painel:entrou'](); await esperar();
  const cartaoParado = nao.ids.restante.children[0];
  assert.ok(temTexto(cartaoParado, /Cancelamento parado/) && temTexto(cartaoParado, /dia 2026-12-03/));
  assert.equal(nao.avisos.at(-1)[1].n, 1);
  assert.match(nao.ids['restante-estado'].textContent, /1 cancelamento parado/);
  botaoDe(cartaoParado, 'Desfazer cancelamento').clicar(); await esperar();
  assert.match(nao.perguntas[0], /BZ-00009.*seguir com o pedido.*Mercado Pago/);
  assert.equal(nao.chamadas.filter(c => c.metodo === 'POST').length, 0);

  const sim = montarRestante({ itens: [], parados });
  sim.ouvintes['bz-painel:entrou'](); await esperar();
  botaoDe(sim.ids.restante.children[0], 'Desfazer cancelamento').clicar(); await esperar();
  assert.deepEqual(sim.chamadas.filter(c => c.metodo === 'POST').map(c => c.corpo), [{ desistencia_desfazer: 'BZ-00009' }]);
  assert.match(sim.ids['restante-estado'].textContent, /^Cancelamento de BZ-00009 desfeito\./);
});

test('restante no painel: cancelamento de pedido encerrado não oferece desfazer; devolução enviada manda conferir antes de repetir', async () => {
  const comum = { pedida_em: '2026-12-03T12:00:00Z', contato: { nome: 'Bia', telefone: '+5567991234599' } };
  const tela = montarRestante({ itens: [], parados: [{ ...comum, codigo: 'BZ-00009', encerrado: true, enviada: false }, { ...comum, codigo: 'BZ-00010', encerrado: false, enviada: true }] });
  tela.ouvintes['bz-painel:entrou'](); await esperar();
  const [encerrado, enviada] = tela.ids.restante.children;
  assert.ok(temTexto(encerrado, /já encerrado: só devolva no Mercado Pago/));
  assert.ok(!temTexto(encerrado, /Desfazer cancelamento/));
  assert.ok(temTexto(enviada, /enviada e ainda não foi confirmada/) && temTexto(enviada, /antes de devolver de novo/));
  assert.ok(temTexto(enviada, /Desfazer cancelamento/));
});

test('encerrar pelo painel lembra de apagar a prévia publicada, com e sem restante', () => {
  const fonte = ler('api/_entrega/painel-entrega.mjs');
  for (const nome of ['LEMBRETE_DEVOLUCAO', 'LEMBRETE_RESTANTE']) assert.match(fonte.match(new RegExp('const ' + nome + " = '([^\\n]*)';"))[1], /Se há prévia publicada[^.]*, apague-a/, nome);
});
