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

/* Dono, 03/12: o 1º e-mail não diz mais de onde veio o contato e o rodapé dele leva só a /orcamento. O WhatsApp à mão ainda diz
   (captacao/mensagens/esqueleto/whatsapp.json: toda "apresentacao" aprovada tem {origem}). A origem e o jeito de parar ficam aqui */
test('a página não promete que toda mensagem diz a origem; a origem e o como parar continuam nela', () => {
  const texto = PAG.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  assert.doesNotMatch(texto, /e diz de onde veio o contato/);
  assert.match(texto, /Dos dados do negócio, as mensagens citam no máximo o nome, o tipo e a cidade\./);
  assert.match(texto, /A primeira mensagem de WhatsApp diz de onde veio o contato\./);
  assert.match(texto, /com limite de envios por dia. Ele não diz de onde veio o contato: a origem é a explicada acima, em “De onde vem o contato”\./);
  assert.match(texto, /De onde vem o contato: do cadastro público de empresas da Receita Federal/);
  assert.match(texto, /responda “não” \(no WhatsApp\) ou “sair” \(no e-mail\) à própria mensagem/);
});

test('privacidade a um toque a partir de /orcamento, para onde o rodapé do e-mail leva', () => {
  assert.match(ler('orcamento.html'), /<footer class="footer orc-rodape">(?:(?!<\/footer>)[\s\S])*<a href="\/privacidade">Privacidade<\/a>/);
});
