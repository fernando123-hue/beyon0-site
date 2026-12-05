/* OS PRAZOS DA PRIVACIDADE BATEM COM O CÓDIGO (PR 3b-2). Quando a página /privacidade (PR pequeno pr3b2-privacidade) já tem o item do material,
   os números que ela promete têm de ser os da limpeza e do esquema, e o link da caixa de autorização tem de apontar para #material.
   Enquanto a página não tem o item, o teste só confere que o link ainda aponta para o #orcamento que existe.  node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ESQ from '../../js/orcamento-material-esquema.js';

const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const PAG = ler('privacidade.html');
const TEM = PAG.includes('id="material"');
const ITEM = (PAG.match(/<li id="material">[\s\S]*?<\/li>/) || [''])[0].replace(/<[^>]+>/g, ' ');

test('o link da caixa de autorização aponta para a âncora que existe na página', () => {
  const m = ler('js/orcamento-material.js');
  assert.ok(m.includes(TEM ? '/privacidade#material' : '/privacidade#orcamento'), TEM ? 'a página já tem #material: atualize o href' : 'a página ainda não tem #material');
});

test('os prazos que a página promete são os do código (7, 30, 24 h)', { skip: TEM ? false : 'a página ainda não tem o item do material' }, () => {
  const L = ESQ.LIMITES;
  assert.ok(ITEM.includes(L.guarda_importado_dias + ' dias depois de ir para a produção'));
  assert.ok(ITEM.includes(L.guarda_nunca_importado_dias + ' dias depois do fim do pedido'));
  assert.ok(ITEM.includes(L.reserva_horas + ' horas'));
});

test('as pendências do dono citam a privacidade e o interruptor (o envio só liga depois do PR pequeno)', () => {
  const p = ler('docs/revisoes/pr1-pendencias.md');
  assert.match(p, /privacidade[^\n]*3b-2|3b-2[^\n]*privacidade/i, 'pr1-pendencias.md precisa citar o PR pequeno da privacidade em "Antes da 1ª promoção"');
  assert.match(p, /BZ_ENTREGA/);
});

test('a página diz como o contato sai: WhatsApp à mão, e-mail pode ser automático com limite por dia', () => {
  const texto = PAG.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  assert.doesNotMatch(texto, /nunca de forma automática/, 'o e-mail pode sair de forma automática: a página não pode negar');
  assert.match(texto, /No WhatsApp, quem envia é uma pessoa da Beyon Zero, uma mensagem de cada vez\./);
  assert.match(texto, /O primeiro e-mail pode ser enviado de forma automática, com limite de envios por dia\./);
  // "um a um" na base legal soava como envio sempre feito por uma pessoa, o que não vale mais para o e-mail
  assert.doesNotMatch(texto, /envio um a um/);
  assert.match(texto, /com garantias \(uma mensagem por vez, limite de envios por dia, prazos curtos de guarda e oposição imediata/);
});

/* Dono, 03/12: o 1º e-mail não diz mais de onde veio o contato, e o botão da assinatura dele leva só a /orcamento. O WhatsApp à mão
   ainda diz (captacao/mensagens/esqueleto/whatsapp.json: toda "apresentacao" aprovada tem {origem}). A origem e o jeito de parar ficam aqui */
/* os remendos de quebra de linha (nbsp e o span que segura "e-mail" inteiro) saem antes: não são texto */
const LIMPA = PAG.replace(/<span class="priv__junto">([^<]*)<\/span>/g, '$1').replace(/&nbsp;/g, ' ');
const semTags = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
/* nenhuma frase, com a redação que for, pode afirmar que uma mensagem conta a origem, a não ser a do WhatsApp (sem falar de e-mail).
   As negadas ("não diz") saem antes da conferência */
const CONTA = '(?:diz|dizem|conta|contam|informa|informam|cita|citam|traz|trazem|explica|explicam)';
const afirmaOrigem = new RegExp('(?<![\\p{L}])' + CONTA + '(?![\\p{L}])[^.]*?(?:de onde (?:veio|vem|achamos|tiramos|conseguimos|pegamos)|a origem)', 'iu');
const negada = new RegExp('não ' + CONTA, 'giu');

test('nenhuma frase diz que o e-mail, ou toda mensagem, conta de onde veio o contato', () => {
  const culpadas = semTags(LIMPA).split(/(?<=[.!?])\s+/).filter(f => {
    const limpa = f.replace(negada, 'NEGADO');
    return afirmaOrigem.test(limpa) && !(/WhatsApp/.test(limpa) && !/e-mail/i.test(limpa));
  });
  assert.deepEqual(culpadas, []);
});

test('a página não promete que toda mensagem diz a origem; a origem e o como parar continuam nela', () => {
  const texto = semTags(LIMPA);
  assert.match(texto, /Dos dados do negócio, as mensagens citam no máximo o nome, o tipo e a cidade\./);
  assert.match(texto, /A primeira mensagem de WhatsApp diz de onde veio o contato\./);
  assert.match(texto, /com limite de envios por dia. Ele não diz de onde veio o contato: a origem é a explicada acima, em “De onde vem o contato”\./);
  assert.match(texto, /De onde vem o contato: do cadastro público de empresas da Receita Federal/);
  assert.match(texto, /responda “não” \(no WhatsApp\) ou “sair” \(no e-mail\) à própria mensagem/);
});

test('privacidade a um toque a partir de /orcamento, para onde o botão da assinatura do e-mail leva', () => {
  assert.match(ler('orcamento.html'), /<footer class="footer orc-rodape">(?:(?!<\/footer>)[\s\S])*<a href="\/privacidade">Privacidade<\/a>/);
});

/* (revisão 03/12, M3) a seção de quem foi procurado ficava a 11 telas no celular (21 a 320 px): um atalho no alto leva até ela */
test('logo depois de "Em uma frase", um atalho leva à seção de quando a Beyon Zero procura o negócio', () => {
  assert.equal(PAG.split('id="quando-procuramos"').length - 1, 1);
  assert.match(LIMPA, /<h2 id="quando-procuramos">Quando a Beyon Zero procura o seu negócio<\/h2>/);
  assert.match(LIMPA, /<h2>Em uma frase<\/h2>\s*<p>(?:(?!<\/p>)[\s\S])*<\/p>\s*<p class="priv__atalho">Recebeu um e-mail ou uma mensagem nossa oferecendo um site\? <a href="#quando-procuramos">Veja de onde veio o contato e como pedir para parar\.<\/a><\/p>/);
});

/* (2ª revisão 03/12, N1) as âncoras caem em itens de lista, separados por um vão menor que a folga das âncoras: sem o recuo,
   sobrava meia linha do item anterior no alto da tela. O item pousa a uma distância do alto que cabe dentro do vão */
test('âncora em item de /privacidade pousa dentro do vão da lista, sem sobra do item anterior', () => {
  const css = ler('privacidade.css');
  const rem = re => Number((css.match(re) || [])[1]);
  const folga = rem(/^html \{ scroll-padding-top: ([\d.]+)rem; \}/m);
  const recuo = rem(/\.priv li\[id\] \{ scroll-margin-top: (-?[\d.]+)rem; \}/);
  const vao = rem(/\.priv ul \{[^}]*gap: ([\d]*\.?\d+)rem/);
  const pouso = folga + recuo;
  assert.ok(pouso >= 0 && pouso <= vao, 'folga ' + folga + ' + recuo ' + recuo + ' = ' + pouso + 'rem; o vão é ' + vao + 'rem');
});

/* (2ª revisão 03/12, P1) com a rolagem suave ligada desde a chegada, quem entrava direto numa âncora parava mais de
   1000 px abaixo do trecho pedido a 320 (o trecho nem aparecia): a fonte troca durante a rolagem. A página chega com a
   rolagem direta; o deslize do toque no atalho volta depois que ela e as fontes assentam (js/privacidade.js) */
test('as páginas de texto chegam com rolagem direta: a âncora pousa no trecho pedido', () => {
  const css = ler('privacidade.css');
  assert.match(css, /^html \{[^}]*scroll-behavior: auto;[^}]*\}/m);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{ html\.rola-suave:not\(\.menos-movimento\) \{ scroll-behavior: smooth; \} \}/);
  assert.equal((css.match(/scroll-behavior: smooth/g) || []).length, 1, 'rolagem suave só na regra de depois de assentar');
  for (const pagina of ['privacidade.html', 'condicoes.html', '404.html']) {
    const html = ler(pagina);
    const tokens = html.indexOf('css/tokens.css');
    const texto = html.indexOf('privacidade.css');
    assert.ok(tokens >= 0 && texto > tokens, pagina + ': privacidade.css tem de vir depois de tokens.css');
  }
});

test('o deslize do atalho só liga depois de a página carregar e as fontes assentarem', async () => {
  const classes = new Set();
  const ouvintes = {};
  let assentar;
  const document = {
    documentElement: { classList: { add: c => classes.add(c) } },
    fonts: { ready: new Promise(ok => { assentar = ok; }) },
    querySelectorAll: () => [],
  };
  const window = { addEventListener: (nome, f) => { ouvintes[nome] = f; } };
  new Function('window', 'document', ler('js/privacidade.js'))(window, document);
  assert.equal(classes.has('rola-suave'), false, 'antes do load');
  ouvintes.load();
  await new Promise(ok => setImmediate(ok));
  assert.equal(classes.has('rola-suave'), false, 'com a fonte ainda chegando');
  assentar();
  await new Promise(ok => setImmediate(ok));
  assert.equal(classes.has('rola-suave'), true);
});

/* (revisão 03/12, M2) abrir o e-mail pede uma imagem a este site: a página diz. O que sustenta o "não usa para saber se foi aberto":
   o endereço é fixo (captacao/mensagens/assinatura-email.mjs, sem parâmetro) e o pedido da imagem não passa por código nosso
   (run_worker_first só /api/*, docs/testes/worker.test.mjs) */
test('a página diz que a logo da assinatura é carregada deste site, o que a Cloudflare recebe e que não serve para saber se abriu', () => {
  const secao = LIMPA.slice(LIMPA.indexOf('id="quando-procuramos"'));
  const item = semTags((secao.slice(0, secao.indexOf('<h2')).match(/<li><strong>A logo na assinatura do e-mail:<\/strong>(?:(?!<\/li>)[\s\S])*<\/li>/) || [''])[0]);
  for (const trecho of ['a logo no fim dos nossos e-mails é uma imagem guardada neste site',
    'a Cloudflare, que hospeda o site, recebe dados técnicos desse pedido, como o endereço IP',
    'em alguns programas, como o Gmail, quem pede a imagem é o servidor do próprio programa',
    'Há uma versão escura e uma clara, as mesmas para todos: o endereço delas não identifica você nem o negócio',
    'a Beyon Zero não as usa para saber se o e-mail foi aberto']) assert.ok(item.includes(trecho), 'o item da logo sem: ' + trecho);
  assert.match(semTags(LIMPA), /ao abrir cada página, como todo servidor de internet, e ao carregar a logo da assinatura dos nossos e-mails/);
});

/* os avisos por e-mail (PR #377): o que a página promete é o que o código e o banco fazem */
test('a página dos avisos por e-mail promete os prazos, o link e a retirada que o banco e o código cumprem', () => {
  const item = (PAG.match(/<li id="avisos">[\s\S]*?<\/li>/) || [''])[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(item, 'a página precisa do item #avisos');
  const sql = ler('supabase/migrations/20261204120000_avisos_automaticos.sql');
  /* retenção: 30 dias (concluído/encerrado), 90 dias (suspenso), 12 meses sem atividade */
  assert.match(sql, /passo in \('concluida', 'encerrada'\) and updated_at < now\(\) - interval '30 days'/);
  assert.match(sql, /passo = 'suspensa' and updated_at < now\(\) - interval '90 days'/);
  assert.match(sql, /interval '12 months'/);
  for (const t of ['30 dias depois do fim do pedido', '90 dias depois de o pedido ficar suspenso', '12 meses', 'duas vezes', 'Resend', 'consentimento', 'não o repasse', 'tirando o e-mail na própria tela'])
    assert.ok(item.includes(t), 'o item #avisos precisa dizer: ' + t);
  /* o link de 7 dias é o do código (DIAS_RETOMADA) e o e-mail promete "vale por 7 dias" */
  const { DIAS_RETOMADA } = { DIAS_RETOMADA: Number((ler('api/_vendas/retomada.mjs').match(/DIAS_RETOMADA\s*=\s*(\d+)/) || [])[1]) };
  assert.equal(DIAS_RETOMADA, 7); assert.ok(item.includes('vale por ' + DIAS_RETOMADA + ' dias'));
  /* a base legal e a seção "Por quanto tempo" também falam dos avisos; o Resend recebe o e-mail dos avisos */
  assert.ok(PAG.includes('Avisos do pedido por e-mail: o seu consentimento (artigo 7º, inciso I)'));
  assert.ok(PAG.includes('O e-mail dos avisos do pedido sai 30 dias depois do fim do pedido'));
  assert.ok(PAG.includes('o envio dos avisos do pedido, que recebe o e-mail que você informou'));
  /* a tela diz o que a página diz: o e-mail é pedido duas vezes e pode ser tirado */
  const tela = ler('js/orcamento-material.js');
  assert.ok(tela.includes('Repita o e-mail') && tela.includes('Tirar o e-mail'));
});
