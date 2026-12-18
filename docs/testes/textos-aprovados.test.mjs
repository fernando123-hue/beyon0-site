/* TEXTOS APROVADOS PELO DONO EM 04/12 (a coluna "Recomendado" da lista do acabamento no celular, itens 1, 2, 3, 5, 6b, 7, 8, 9 e 10,
   mais a troca de "botão de conversa" por "botão de contato" do item 6). Cada frase vale como está escrita, e onde há cópia que o
   Google lê as duas mudam juntas. As outras frases do item 6a não entraram: não batem com o que a medição e o recado gravam.
   node --test docs/testes/textos-aprovados.test.mjs   (roda junto do giro.test.mjs) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const RAIZ = new URL('../../', import.meta.url);
const ler = f => fs.readFileSync(new URL(f, RAIZ), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = h => h.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const pagina = f => semComentarios(ler(f)).replace(/&nbsp;/g, ' ');
const PUBLICAS = () => fs.readdirSync(RAIZ).filter(f => f.endsWith('.html') && f !== 'painel.html');
/* a pergunta como a pessoa vê (sem a quebra de linha) e como o Google lê (JSON-LD) */
function pergunta(h, nome) {
  const vistas = [...h.matchAll(/<span class="qa__q">([\s\S]*?)<\/span><span class="qa__mark"[\s\S]*?<div class="qa__a"><p>([\s\S]*?)<\/p>/g)]
    .map(([, q, a]) => [q.replace(/<br[^>]*>/g, '').replace(/\s+/g, ' ').trim(), a.trim()]);
  const lidas = [...h.matchAll(/"@type": "Question", "name": "([^"]*)", "acceptedAnswer": \{ "@type": "Answer", "text": "([^"]*)"/g)].map(([, q, a]) => [q, a]);
  return { vista: vistas.find(([q]) => q === nome)?.[1], lida: lidas.find(([q]) => q === nome)?.[1] };
}

test('1: no rodapé do início o atendente sai de "Serviços" e ganha o grupo "Em teste na Beyon"', () => {
  const h = pagina('index.html');
  assert.match(h, /<nav class="footer__links" aria-label="Serviços">\s*<p class="footer__links-title">Serviços<\/p>\s*<a href="\/sites">Sites<\/a>\s*<\/nav>\s*<nav class="footer__links" aria-label="Em teste na Beyon">\s*<p class="footer__links-title">Em teste na Beyon<\/p>\s*<a href="\/automacao">Atendente de IA<\/a>\s*<\/nav>/);
  assert.match(semComentarios(ler('css/base.css')), /\.footer__coluna \{ display: grid; gap: 2rem; align-content: start; \}/, 'os dois grupos ocupam uma coluna só, com o mesmo vão das outras');
});

test('2: "Você atende em qualquer cidade?" não promete videochamada, na página e no texto que o Google lê', () => {
  const resposta = 'Sim, o Brasil inteiro. Você conta o que precisa, vê a prévia e recebe o site pela internet, de onde estiver.';
  assert.deepEqual(pergunta(pagina('sites.html'), 'Você atende em qualquer cidade?'), { vista: resposta, lida: resposta });
  for (const p of PUBLICAS()) assert.doesNotMatch(pagina(p), /videochamada|acesso remoto/i, p);
  assert.match(pagina('sites.html'), /Isso se combina na primeira conversa/, 'a troca desta frase não foi aprovada');
});

test('3: o site de exemplo não promete tempo nem anuncia ofertas', () => {
  const js = ler('js/peca-sites.js');
  const NICHOS = vm.runInNewContext('(' + js.match(/var NICHOS = (\{[\s\S]*?\n  \});/)[1] + ')');
  assert.equal(NICHOS.padrao.t.join(''), 'Seu cliente te encontra, entende e fala com você.');
  assert.equal(NICHOS.padrao.comNome.join(''), '{n}: o cliente encontra, entende e fala com você.');
  assert.equal(NICHOS.servicos.t.join(''), '{n}: o serviço certo e o orçamento a um toque.');
  assert.equal(NICHOS.comercio.form, 'Falar com a loja');
  const h = pagina('sites.html');
  assert.match(h, /<span>Seu cliente te encontra, entende e <\/span><b>fala com você<\/b><span>\.<\/span>/, 'o exemplo que está no HTML (antes do script) diz o mesmo');
  for (const f of [js, h]) assert.doesNotMatch(f, /Receber ofertas|chama em[  ]1[  ]minuto|orçamento na[  ]hora/);
});

test('3: o botão do formulário do exemplo cabe inteiro no celular ("Falar com a loja" tem 16 letras e saía cortado nas pontas)', () => {
  assert.match(semComentarios(ler('css/peca-sites.css')), /@container planta \(max-width: 599px\) \{[\s\S]*?\.planta\[data-tipo="landing_page"\] \.pl-btn--form \{ height: 88px; padding: 0 8px; font-size: 23px; letter-spacing: 0; \}/);
});

test('5: o texto de /sites que o Google lê não cita o formato que saiu da tabela', () => {
  const h = ler('sites.html');
  assert.ok(h.includes('"description": "Sites institucionais e landing pages, construídos com desempenho, acessibilidade e base técnica de SEO como requisito de projeto."'));
  assert.doesNotMatch(h, /experi[êe]ncias? digita/i);
});

test('6: a privacidade fala em botão de contato, diz que a medição do Google está desligada (e está) e mostra a data nova', () => {
  const h = pagina('privacidade.html');
  assert.ok(h.includes('se você tocou num botão de contato ou abriu o formulário'));
  assert.doesNotMatch(h, /botão de conversa/);
  assert.ok(h.includes('Hoje a medição do Google está desligada. Quando for ligada, o site pede o seu aceite e o link “Cookies” aparece no rodapé.'));
  assert.doesNotMatch(h, /Para os cookies, use o link/);
  assert.match(h, /Última atualização: 18 de dezembro de 2026/);   /* (10/12: o aviso interno de quem já desistiu; 18/12: o Jev, TypeSafe) */
  assert.ok(h.includes('Quando chega um pedido novo, o site confere se o mesmo WhatsApp está em um pedido com desistência nos últimos 90 dias e, se estiver, avisa a Beyon Zero. É só um aviso interno: não bloqueia o pedido nem muda o preço.'), 'a frase aprovada pelo dono em 10/12');
  /* a frase só é verdadeira enquanto não houver conta do Google no código e o link só aparecer com ela: ligou, o texto muda junto */
  const medicao = ler('js/medicao.js');
  assert.match(medicao, /ga4: '',\s*ads: '',/, 'ligar a medição do Google exige mudar a frase da privacidade');
  assert.match(medicao, /if \(!ATIVO\) return;[\s\S]*querySelectorAll\('\[data-consentimento-abrir\]'\)/);
});

test('7: as condições falam "nós" na nota fiscal', () => {
  assert.match(pagina('condicoes.html'), /<p>Por enquanto, não emitimos nota fiscal\. Você recebe o recibo do Pix\.<\/p>/);
});

test('8: a pergunta sobre ficar preso à Beyon Zero, na página e no texto que o Google lê', () => {
  const resposta = 'Não. Código, domínio e acessos são seus. Se quiser levar para outra pessoa, leva.';
  assert.deepEqual(pergunta(pagina('sites.html'), 'O site fica preso à Beyon Zero?'), { vista: resposta, lida: resposta });
  assert.doesNotMatch(pagina('sites.html'), /Vou depender de você/);
});

test('9: a garantia 04 (custos) saiu da home em 15/12; nada de "sistema" nem de "tudo rodando"', () => {
  const h = pagina('index.html');
  assert.ok(!h.includes('quanto custa mantê-lo no ar'));
  assert.doesNotMatch(h, /o sistema acessa|tudo rodando/);
});

test('10: o menu de /automacao tem "Início" acima de "Sites", e o botão continua logo depois dos dois', () => {
  assert.match(pagina('automacao.html'), /<nav class="nav__links" id="nav-links" aria-label="Navegação principal">\s*<a href="\/">Início<\/a>\s*<a href="\/sites">Sites<\/a>\s*<a class="btn btn--sm btn--primary" href="\/orcamento">/);
  assert.match(semComentarios(ler('css/base.css')), /html\.tem-menu \.nav__links a:not\(\.btn\):nth-child\(-n\+2\) \+ \.btn \{ margin-top: 1\.6rem; \}/);
  /* nas páginas de menu cheio o botão vem depois do 3º link ou mais: a regra não as alcança */
  for (const p of ['index.html', 'sites.html']) {
    const menu = semComentarios(ler(p)).match(/<nav class="nav__links"[^>]*>([\s\S]*?)<\/nav>/)[1];
    assert.ok((menu.slice(0, menu.indexOf('class="btn')).match(/<a href=/g) || []).length >= 3, p);
  }
});

test('privacidade: o código da visita e o aceite do Google falam do recado e do orçamento, sem mensagem de WhatsApp pronta', () => {
  const p = pagina('privacidade.html');
  assert.ok(p.includes('Se você toca em “Deixar um recado”, a visita fica marcada com um código curto (por exemplo, “K7Q4M”); se você começa o orçamento, o mesmo código fica junto da conversa. Com ele sabemos de qual página e origem o contato veio.'), 'a frase aprovada do código da visita, palavra por palavra');
  assert.ok(p.includes('de onde a visita veio (por exemplo, um anúncio) e se você tocou em “Deixar um recado” ou em “Monte o seu site” (só o clique e de qual botão'), 'a frase aprovada do Google');
  assert.doesNotMatch(p, /mensagem pronta do WhatsApp|clicou para conversar no WhatsApp|apagar o código antes de enviar/);
});

/* dono, 08/12: com a contagem ligada, o código que vai no link do exemplo, da resposta e da indicação passa a ser guardado */
test('privacidade: o item das métricas avisa do código no link que mandamos, da campanha e do termo', () => {
  const item = pagina('privacidade.html').match(/<li><strong>Métricas do próprio site \(sem cookies\):<\/strong>[\s\S]*?<\/li>/)[0];
  assert.ok(item.includes('Se você chega por um link que mandamos (o do exemplo de site, o de uma resposta nossa ou o de uma indicação), o endereço leva um código. Com ele sabemos de qual negócio ou indicação veio a visita. Guardamos também o nome da campanha e o termo de busca que vierem no endereço.'), 'a frase aprovada do link, palavra por palavra');
});

test('privacidade: as frases do "não guarda" excetuam o recado, que fica guardado no banco', () => {
  const p = pagina('privacidade.html');
  assert.ok(p.includes('Fora do orçamento (página /orcamento) e do recado, este site não guarda o que você escreve'), 'a frase aprovada do resumo');
  assert.ok(p.includes('fora do orçamento e do recado (abaixo), não guarda nada do que você digita'), 'a mesma correção em "Navegar no site"');
});
