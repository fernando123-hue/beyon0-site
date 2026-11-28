/* Mapa vivo v2, FASE 5a ("É este o seu?", identidade sem rede; cofre: 01 Empresa/Mapa vivo v2 - especificação 2026-11-21.md, "FASE 5"):
   js/orcamento-identidade.js com um kit de conversa de mentira e o js/orcamento-nasce.js real num DOM de mentira. O que se prova (aceite 5a):
   endereço digitado vira cartão; nada vai à rede; texto sem endereço não gera cartão; "Não" some e não repergunta. E mais: e-mail, a Beyon,
   buscadores e marketplaces não viram cartão; o monograma é só traço (atributos, sem style, sem innerHTML); "Sim" põe o endereço na barra da
   miniatura e isso sobrevive ao repintar e a uma página nova na mesma aba; a página carrega o script antes do orcamento.js, e o render não faz
   duas perguntas de uma vez.
   npm run testar (por docs/testes/zero.test.mjs) */
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { criarDoc } from './_dom-falso.mjs';

const require = createRequire(import.meta.url);
const lerFonte = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CAMINHO = require.resolve('../../js/orcamento-identidade.js');
const CAMINHO_NASCE = require.resolve('../../js/orcamento-nasce.js');
const R = require('../../js/orcamento-rotulos.js');
const guardado = new Map();
let redes = 0;
const window = {
  sessionStorage: { getItem: k => (guardado.has(k) ? guardado.get(k) : null), setItem: (k, v) => guardado.set(k, String(v)) },
  fetch: () => { redes++; return Promise.reject(new Error('sem rede')); },
  XMLHttpRequest: function () { redes++; }
};
/* carrega os módulos do zero (como numa página nova; o sessionStorage fica) */
function carregar() {
  delete require.cache[CAMINHO];
  delete require.cache[CAMINHO_NASCE];
  window.BZOrcNasce = require(CAMINHO_NASCE);
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = window;
  try { return require(CAMINHO); } finally { if (antes) Object.defineProperty(globalThis, 'window', antes); else delete globalThis.window; }
}
const comum = t => t.replace(/ /g, ' ');

/* a miniatura como no orcamento.html: a barra (pontos, monograma escondido, nome), o título e a lista */
function pagina() {
  const doc = criarDoc();
  const mk = (tag, id, pai) => { const e = doc.createElement(tag); if (id) e.id = id; if (pai) pai.appendChild(e); return e; };
  const caixa = mk('div', 'o-nasce'); caixa.hidden = true;
  const barra = mk('div', '', caixa); barra.className = 'nasce__barra';
  mk('span', '', barra).className = 'nasce__pontos';
  const marca = mk('span', 'o-nasce-marca', barra); marca.className = 'nasce__marca'; marca.hidden = true;
  const nome = mk('span', 'o-nasce-nome', barra); nome.className = 'nasce__nome'; nome.textContent = 'Seu site';
  mk('p', 'o-nasce-titulo', caixa); mk('ul', 'o-nasce-pecas', caixa);
  return { doc, caixa, barra, marca, nome };
}

describe('achar o endereço no que ela escreveu', () => {
  const A = carregar();
  test('site: com ou sem https e www, em minúsculas, com o final .com.br e os outros da lista; a inicial do nome', () => {
    const casos = [
      ['Meu site é marcenariadojoao.com.br', 'marcenariadojoao.com.br', 'M'],
      ['tenho o https://www.Loja-Bela.com/produtos faz tempo', 'loja-bela.com', 'L'],
      ['olha: www.3irmaos.net.br.', '3irmaos.net.br', '3'],
      ['é studio.arte.art.br, ok?', 'studio.arte.art.br', 'S'],
      ['Uso o clinicavida.med.br', 'clinicavida.med.br', 'C'],
      ['o endereço:pizzaria.app', 'pizzaria.app', 'P']
    ];
    for (const [texto, mostra, inicial] of casos) assert.deepEqual({ ...A.acharEndereco(texto) }, { tipo: 'site', mostra, inicial }, texto);
  });
  test('perfil: @ ou endereço de rede social com o nome; a inicial é a do nome', () => {
    const casos = [
      ['me acha no @minhaloja', '@minhaloja', 'M'],
      ['Instagram: @_doce.da.ana_', '@_doce.da.ana_', 'D'],
      ['https://instagram.com/oficina.zeca/', '@oficina.zeca', 'O'],
      ['www.tiktok.com/@salaobela', '@salaobela', 'S'],
      ['facebook.com/padaria123 e só', '@padaria123', 'P'],
      ['Nosso Instagram é @loja.', '@loja', 'L'],
      ['@doce.da.ana, e o zap', '@doce.da.ana', 'D']
    ];
    for (const [texto, mostra, inicial] of casos) assert.deepEqual({ ...A.acharEndereco(texto) }, { tipo: 'perfil', mostra, inicial }, texto);
  });
  test('o site vem antes do perfil quando há os dois', () => {
    assert.equal(A.acharEndereco('@loja e loja.com.br').mostra, 'loja.com.br');
  });
  test('nada vira cartão: sem endereço, e-mail, marcadores, a Beyon, buscadores, e-mail grátis, WhatsApp, marketplaces, rede sem nome, número', () => {
    const recusados = [
      'Tenho uma padaria e quero vender mais', '', '   ', 'joao@loja.com.br', 'me manda em [e-mail]', 'vi no beyonzero.com.br',
      'pesquisei no google.com.br', 'meu email é gmail.com', 'chama no wa.me/5511999999999', 'vendo no ifood.com.br',
      'anuncio no mercadolivre.com.br e na shopee.com.br', 'instagram.com', 'instagram.com/p/abc123', 'facebook.com/profile.php',
      'custa 1.500 reais', 'fiz.isso ontem', 'versão 2.0 do app', 'site.combr', 'a@b', '@', '@a', 'x'.repeat(5000),
      /* (sem espaço depois do ponto: o nome do site com menos de 3 letras não vale; revisão técnica) */
      'Sr.Me', 'ok.info', 'e.g. ex.me', 'a.io'
    ];
    for (const t of recusados) assert.equal(A.acharEndereco(t), null, t.slice(0, 60));
    for (const t of [null, undefined, 7, {}, ['loja.com']]) assert.equal(A.acharEndereco(t), null, String(t));
  });
  test('texto gigante: só o começo é lido (um texto enorme não custa CPU), e o endereço tem teto de tamanho', () => {
    assert.equal(A.acharEndereco('x '.repeat(3000) + 'loja.com.br'), null);
    assert.equal(A.acharEndereco('a'.repeat(70) + '.com.br'), null, 'rótulo de domínio com mais de 63 caracteres não vale');
  });
});

describe('o monograma', () => {
  test('SVG em traço: um quadrado de cantos redondos (o círculo com C lia como ©) e a inicial, só por atributos e textContent; decorativo', () => {
    const A = carregar();
    const { doc } = pagina();
    const svg = A.monograma(doc, 'M');
    assert.equal(svg.tagName, 'svg');
    assert.equal(svg.getAttribute('aria-hidden'), 'true');
    assert.deepEqual(svg.children.map(c => c.tagName), ['rect', 'text']);
    assert.equal(svg.children[0].getAttribute('fill'), 'none');
    assert.equal(svg.children[1].getAttribute('fill'), 'none', 'a letra é traço, não cheia');
    assert.ok(svg.children[1].getAttribute('stroke'));
    assert.equal(svg.children[1].textContent, 'M');
    assert.equal(A.monograma(doc, '<'), null, 'só letra ou número');
    assert.equal(A.monograma(doc, 'MM'), null);
  });
});

describe('a pergunta "É este o seu?" na conversa', () => {
  let A, falas, lis, grupos, consultor, P;
  beforeEach(() => {
    guardado.clear(); redes = 0;
    A = carregar();
    P = pagina();
    window.document = P.doc;
    falas = []; lis = []; grupos = []; consultor = true;
    window.BZToques = {
      comConsultor: () => consultor,
      kit: {
        fala: t => { falas.push(t); const li = P.doc.createElement('li'); const p = P.doc.createElement('p'); p.id = 'f' + falas.length; li.appendChild(p); lis.push(li); return li; },
        opcoes: (rotulo, itens, aoEscolher, o) => { grupos.push({ rotulo, itens, aoEscolher, o }); },
        focarSaida: () => {}
      }
    };
  });
  let n = 0;
  const conversa = (visitante, extra = {}) => ({
    reacao: true, conversa: { id: 'c-' + (++n) },
    mensagens: [{ papel: 'visitante', conteudo: visitante }, { papel: 'agente', conteudo: 'Que bom!' }], ...extra
  });

  test('endereço digitado vira cartão: o monograma, "É este o seu? endereço" e dois botões; nada vai à rede', () => {
    assert.equal(A.atualizar(conversa('Meu site é marcenariadojoao.com.br')), true);
    assert.deepEqual(falas.map(comum), ['É este o seu? marcenariadojoao.com.br']);
    assert.ok(falas[0].startsWith('É este o seu? '), 'a pergunta não quebra no meio; a linha só quebra antes do endereço');
    assert.deepEqual(grupos[0].itens.map(i => i.rotulo), ['Sim, é este', 'Não']);
    assert.deepEqual(grupos[0].o, { falaId: 'f1' });
    const svg = lis[0].children[0];
    assert.equal(svg.tagName, 'svg');
    assert.equal(svg.getAttribute('class'), 'msg__marca');
    assert.equal(redes, 0);
  });

  test('texto sem endereço não gera cartão (e não marca: pergunta quando o endereço vier)', () => {
    const c = conversa('Tenho uma padaria');
    assert.equal(A.atualizar(c), false);
    assert.equal(guardado.size, 0);
    c.mensagens = [...c.mensagens, { papel: 'visitante', conteudo: 'o site é padaria.com.br' }, { papel: 'agente', conteudo: 'Anotei.' }];
    assert.equal(A.atualizar(c), true);
    assert.equal(comum(falas[0]), 'É este o seu? padaria.com.br');
  });

  test('o endereço só vale nas falas DELA: o que o Zero escreveu não vira cartão', () => {
    const c = conversa('Tenho uma padaria');
    c.mensagens[1] = { papel: 'agente', conteudo: 'Um site como padaria.com.br?' };
    assert.equal(A.atualizar(c), false);
  });

  test('sem reacao: true, sem conversa, sem consultor, sem os toques ou antes da 1ª resposta do Zero: nada', () => {
    assert.equal(A.atualizar({ ...conversa('loja.com.br'), reacao: undefined }), false);
    assert.equal(A.atualizar({ ...conversa('loja.com.br'), conversa: undefined }), false);
    assert.equal(A.atualizar({ ...conversa('loja.com.br'), mensagens: [{ papel: 'visitante', conteudo: 'loja.com.br' }] }), false);
    assert.equal(A.atualizar({ ...conversa('loja.com.br'), mensagens: 'loja.com.br' }), false);
    consultor = false;
    assert.equal(A.atualizar(conversa('loja.com.br')), false);
    consultor = true;
    const t = window.BZToques; window.BZToques = undefined;
    assert.equal(A.atualizar(conversa('loja.com.br')), false);
    window.BZToques = t;
    for (const e of [null, undefined, 'x', []]) assert.equal(A.atualizar(e), false);
    assert.equal(falas.length, 0);
    assert.equal(guardado.size, 0);
  });

  test('"Sim, é este": a barra da miniatura mostra o endereço e o monograma; repintar a miniatura não apaga', () => {
    const c = conversa('meu insta é @doce.ana');
    A.atualizar(c);
    grupos[0].aoEscolher('sim');
    assert.equal(P.nome.textContent, '@doce.ana');
    assert.ok(P.nome.classList.contains('is-endereco'));
    assert.equal(P.marca.hidden, false);
    assert.equal(P.marca.children[0].tagName, 'svg');
    assert.equal(P.marca.children[0].children[1].textContent, 'D');
    assert.ok(P.barra.classList.contains('tem-marca'));
    window.BZOrcNasce.pintar(P.doc, window.BZOrcNasce.planoDoSite({ ramo: 'alimentacao', objetivos: [] }, R));
    assert.equal(P.nome.textContent, '@doce.ana', 'o endereço confirmado vence o nome do ramo');
    assert.equal(redes, 0);
  });

  test('"Não" não muda nada e não repergunta (nem com outro endereço, nem numa página nova na mesma aba)', () => {
    const c = conversa('loja.com.br');
    A.atualizar(c);
    grupos[0].aoEscolher('nao');
    assert.equal(P.nome.textContent, 'Seu site');
    assert.equal(P.marca.hidden, true);
    c.mensagens = [...c.mensagens, { papel: 'visitante', conteudo: 'ou outraloja.com' }, { papel: 'agente', conteudo: 'Certo.' }];
    assert.equal(A.atualizar(c), false);
    A = carregar();
    assert.equal(A.atualizar(c), false);
    assert.equal(falas.length, 1);
  });

  test('o "Sim" fica na mesma aba: numa página nova o endereço volta à barra sem perguntar de novo', () => {
    const c = conversa('loja.com.br');
    A.atualizar(c);
    grupos[0].aoEscolher('sim');
    A = carregar();
    P = pagina();
    window.document = P.doc;
    assert.equal(A.atualizar(c), false, 'não pergunta de novo');
    assert.equal(falas.length, 1);
    assert.equal(P.nome.textContent, 'loja.com.br');
    assert.equal(P.marca.hidden, false);
  });

  test('só as falas com papel "visitante" contam (papel estranho ou ausente, não)', () => {
    const c = conversa('Tenho uma padaria');
    c.mensagens = [{ papel: 'sistema', conteudo: 'loja.com.br' }, { conteudo: 'outra.com.br' }, ...c.mensagens];
    assert.equal(A.atualizar(c), false);
  });

  test('render repetido depois do "Sim": o monograma da barra não é redesenhado', () => {
    const c = conversa('loja.com.br');
    A.atualizar(c);
    grupos[0].aoEscolher('sim');
    const svg = P.marca.children[0];
    A.atualizar(c); A.atualizar(c);
    assert.equal(P.marca.children.length, 1);
    assert.equal(P.marca.children[0], svg, 'o mesmo nó');
  });

  test('recarregar com o cartão aberto (sem responder) não pergunta de novo nesta aba, como a pergunta de coerência', () => {
    const c = conversa('loja.com.br');
    assert.equal(A.atualizar(c), true);
    A = carregar();
    assert.equal(A.atualizar(c), false);
    assert.equal(P.nome.textContent, 'Seu site');
  });

  test('a fala sem insertBefore (kit diferente) ainda pergunta, sem o monograma e sem erro', () => {
    window.BZToques.kit.fala = tx => { falas.push(tx); return {}; };
    assert.equal(A.atualizar(conversa('loja.com.br')), true);
    assert.deepEqual(grupos[0].o, {});
  });

  test('o que está guardado é conferido de novo: um valor forjado no sessionStorage não vai para a barra', () => {
    const c = conversa('Tenho uma padaria');
    guardado.set('bz-identidade-' + c.conversa.id, 'sim:<img src=x>');
    A.atualizar(c);
    assert.equal(P.nome.textContent, 'Seu site');
    assert.equal(P.marca.hidden, true);
  });
});

describe('fonte e página', () => {
  test('ES5, sem innerHTML, sem style, sem rede; o script depois dos toques e do nasce e antes do orcamento.js; o render não pergunta duas vezes', () => {
    const fonte = lerFonte('js/orcamento-identidade.js');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|=>|\blet\b|\bconst\b|fetch|XMLHttpRequest|sendBeacon|\.style\b|setAttribute\('style'/.test(fonte));
    const html = lerFonte('orcamento.html');
    const pos = s => html.indexOf('<script src="js/' + s + '" defer></script>');
    for (const s of ['orcamento-nasce.js', 'orcamento-toques.js', 'orcamento-identidade.js', 'orcamento.js']) assert.ok(pos(s) > 0, s);
    assert.ok(pos('orcamento-nasce.js') < pos('orcamento-identidade.js') && pos('orcamento-toques.js') < pos('orcamento-identidade.js') && pos('orcamento-identidade.js') < pos('orcamento.js'));
    assert.match(html, /<span class="nasce__marca" id="o-nasce-marca" hidden><\/span>/);
    const orc = lerFonte('js/orcamento.js');
    assert.match(orc, /var perguntou = window\.BZOrcCoerenciaTela \? window\.BZOrcCoerenciaTela\.atualizar\(E\) : false;/);
    assert.match(orc, /if \(window\.BZOrcIdentidade && !perguntou\) window\.BZOrcIdentidade\.atualizar\(E\);/);
  });
});
