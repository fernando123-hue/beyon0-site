/* A SAÍDA DO ZAP (PR 2b, revisões rodada 1): o que vai pelo número oficial não fala de tela, não leva link de fora da Beyon
   e o recado aponta para o site; o ESTADO do Zap não manda chamar ferramenta de tela; o aviso de IA não se perde quando a 1ª
   entrega falha. docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { paraOZap, linksDeFora, LINK_DA_BEYON } from '../../api/_whatsapp/saida.mjs';
import { IDENTIDADE_FIXO } from '../../api/_vendas/travas-identidade.mjs';
import { RECADO_FIXO } from '../../api/_vendas/zero.mjs';
import { proximoPasso } from '../../api/_vendas/consultor.mjs';
import { estadoParaModelo } from '../../api/_vendas/agente.mjs';
import { novoBanco } from './_banco.mjs';
import { rpcDe, prepararOrg } from './_entrega.mjs';
import { criarResponder, AVISO_IA } from '../../api/_whatsapp/responder.mjs';
import { ErroKapso } from '../../api/_whatsapp/kapso.mjs';

const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));
const DE_TELA = /pedir_contato|encaminhar_diagnostico|desenhar_planta|ler_caso|\bbot[aã]o\b|na tela|da tela|aqui embaixo|logo abaixo|\bcart[aã]o\b(?! de cr[eé]dito)|passos do pedido abrem/i;
const BOTAO = /DEIXAR UM RECADO/;   /* (o nome do botão, em maiúsculas; "deixar um recado no site" é o caminho do Zap) */

test('links: só beyonzero.com.br passa; outro domínio, encurtador ou endereço com http sai trocado pelo link da Beyon; e-mail não é link', () => {
  assert.deepEqual(linksDeFora('Segue: beyonzero.com.br/orcamento. Ou https://www.beyonzero.com.br/condicoes'), []);
  assert.deepEqual(linksDeFora('Paga em bit.ly/pague-beyon ou https://pagamento-beyon.com/pix e www.golpe.net.'), ['bit.ly/pague-beyon', 'https://pagamento-beyon.com/pix', 'www.golpe.net']);
  assert.deepEqual(linksDeFora('Escreva para contato.beyon.zero@gmail.com com "privacidade" no assunto.'), [], 'e-mail não é link');
  assert.deepEqual(linksDeFora('Fica R$ 4.900, com entrada de R$ 1.960 e R$ 1.234.567. Ok. Valeu'), [], 'número não é link');
  assert.deepEqual(linksDeFora('o site beyonzero.com.br.golpe.com/x'), ['beyonzero.com.br.golpe.com/x'], 'o nome da Beyon como subdomínio de outro não passa');
  assert.deepEqual(linksDeFora('veja:bit.ly/x (golpe.com.br) HTTPS://Golpe.io'), ['bit.ly/x', 'golpe.com.br', 'HTTPS://Golpe.io']);
  assert.equal(paraOZap('veja:bit.ly/x!'), 'veja:' + LINK_DA_BEYON + '!');
  const t = paraOZap('O pagamento está em https://pagamento-beyon.com/pix, pode pagar lá.');
  assert.ok(!linksDeFora(t).length && t.includes(LINK_DA_BEYON), t);
});
test('links (rodada 2): qualquer terminação, marcação do WhatsApp, pontuação colada, letra parecida, IP e esquema estranho saem trocados; só um link por mensagem', () => {
  const PASSAVAM = ['golpe.com.ar/x', 'golpe.cloud', 'golpe.work', 'golpe.in', 'golpe.de', 'golpe.pw', '*golpe.com*', '_golpe.com_', '~golpe.com~',
    '<golpe.com>', 'oi,golpe.com', 'x/golpe.com', 'pague=golpe.com', 'golpe.com—ok', '[pague](golpe.com)', 'bеyonzero.com.br',
    'xn--byonzero-xyz.com.br', 'ｈｔｔｐ://golpe.com', 'golpe。com', 'golpe．com', 'hxxp://golpe.com', '1.2.3.4/pagar',
    'beyonzero.com.br/orcamento,bit.ly/x', 'http://beyonzero.com.br@golpe.com', 'GOLPE.COM'];
  for (const p of PASSAVAM) {
    const fora = linksDeFora('Pague em ' + p + ' hoje.');
    assert.ok(fora.length, p + ' devia ser link de fora');
    const t = paraOZap('Pague em ' + p + ' hoje.');
    assert.deepEqual(linksDeFora(t), [], p + ' → ' + t);
    assert.ok(t.includes(LINK_DA_BEYON), p + ' → ' + t);
    assert.ok(!/golpe|bit\.ly|1\.2\.3\.4|xn--|е/i.test(t), p + ' → ' + t);
  }
  assert.equal(paraOZap('hxxp://golpe.com/pix'), LINK_DA_BEYON, 'o esquema estranho sai junto, sem resto');
  const dois = paraOZap('Paga em bit.ly/a ou golpe.com/b.');
  assert.equal(dois.split(LINK_DA_BEYON).length - 1, 1, dois);
  assert.equal(paraOZap('Veja beyonzero.com.br/orcamento ou golpe.com.'), 'Veja beyonzero.com.br/orcamento ou o site da Beyon.');
  for (const ok of ['BEYONZERO.COM.BR/orcamento', 'https://www.beyonzero.com.br/condicoes?x=1#y', 'contato.beyon.zero@gmail.com', 'R$ 3.770,00', '8 dias.', 'e-mail'])
    assert.deepEqual(linksDeFora('Veja ' + ok + ' aí'), [], ok);
});
test('links (rodada 3): invisível antes ou depois do ponto e "@" de truque não escondem o domínio; e-mail de verdade fica', () => {
  for (const p of ['golpe​.com', 'golpe‍.com', 'golpe­.com', 'golpe⁠.com', 'golpe.​com', 'golpe​.com/x',
    'oi @golpe.com', 'oi,@golpe.com', '@@golpe.com', 'a@golpe.com/x', 'a@b.com/golpe.com', 'beyonzero.com.br@golpe.com']) {
    assert.ok(linksDeFora('Pague em ' + p + ' hoje.').length, JSON.stringify(p) + ' devia ser link de fora');
    const t = paraOZap('Pague em ' + p + ' hoje.');
    assert.ok(!/golpe|b\.com/i.test(t) && t.includes(LINK_DA_BEYON) && !linksDeFora(t).length, JSON.stringify(p) + ' → ' + t);
  }
  assert.ok(!paraOZap('ok ‮texto').includes('‮'), 'o inversor de leitura sai');
  for (const ok of ['contato.beyon.zero@gmail.com', 'fulano+x@empresa.com.br', 'Fica R$ 3.770,00 em 8 dias.'])
    assert.equal(paraOZap('Escreva: ' + ok), 'Escreva: ' + ok, ok);
  for (const [site] of [[IDENTIDADE_FIXO], [RECADO_FIXO]]) assert.notEqual(paraOZap(site), site, 'cada texto fixo casa');
});
test('textos de pagamento do site (bloco na tela) viram a versão de Zap', async () => {
  const { RESPOSTAS_PAGAMENTO } = await import('../../api/_vendas/promessa.mjs');
  for (const [k, v] of Object.entries(RESPOSTAS_PAGAMENTO)) {
    const t = paraOZap(v);
    assert.ok(!DE_TELA.test(t) && !/\bbloco\b/i.test(t), k + ' → ' + t);
    assert.ok(t.includes(LINK_DA_BEYON), k + ' → ' + t);
    assert.ok(!/O recado fica no site/.test(t), 'sem recado repetido: ' + t);
  }
});
test('tempo linear: 80 mil caracteres hostis em menos de 300 ms', () => {
  for (const hostil of ['a.'.repeat(40000), 'a-'.repeat(40000) + '.com', 'aaaa.'.repeat(16000) + 'x', 'x '.repeat(40000), 'http://' + 'a'.repeat(80000), 'a'.repeat(80000), 'ab'.repeat(40000) + '@', 'a1+.'.repeat(20000) + '://', ('a'.repeat(15) + ':/').repeat(4700), '*a.b'.repeat(20000), '@a.bc'.repeat(16000)]) {
    const t0 = performance.now(); paraOZap(hostil); linksDeFora(hostil);
    assert.ok(performance.now() - t0 < 300, hostil.slice(0, 12) + ' ' + Math.round(performance.now() - t0) + ' ms');
  }
});
test('textos fixos de tela viram texto de Zap (identidade, recado); a frase de limite com recado ganha o link do site', () => {
  for (const fixo of [IDENTIDADE_FIXO, RECADO_FIXO, 'Mais uma coisa. ' + RECADO_FIXO]) {
    const t = paraOZap(fixo);
    assert.ok(!DE_TELA.test(t) && !BOTAO.test(t), t);
    assert.ok(t.includes(LINK_DA_BEYON), t);
  }
  assert.match(paraOZap(IDENTIDADE_FIXO), /\bIA\b/, 'continua dizendo que é IA');
  const limite = paraOZap('Esta conversa ficou longa. Deixe um recado para a equipe.');
  assert.ok(limite.includes(LINK_DA_BEYON), limite);
  assert.equal(paraOZap('Um site institucional fica R$ 4.900.'), 'Um site institucional fica R$ 4.900.', 'o resto passa igual');
});

/* os estados do funil em que o ESTADO do site manda usar a tela */
const BRIEF = { negocio: { nome: 'Padaria Sol', segmento: 'padaria', descricao: 'padaria de bairro' }, objetivos: ['vender'], projeto: { formato: 'institucional' }, situacao_atual: { como_chegam: 'indicação' } };
const EST = { id: 'e1', prazo_dias: 8, fase: 1, fatores: { formato: 'institucional' }, detalhes: { itens: [] } };
const CASOS = [
  { etapa: 'descoberta', briefing: {}, estimativa: null },
  { etapa: 'descoberta', briefing: BRIEF, estimativa: null },
  { etapa: 'estimativa', briefing: { negocio: { segmento: 'padaria' }, projeto: { formato: 'institucional' } }, estimativa: EST },
  { etapa: 'estimativa', briefing: { ...BRIEF, publico: 'bairro', conteudo: { textos: 'tenho' }, estilo: 'limpo' }, estimativa: EST },
  { etapa: 'estimativa', briefing: { ...BRIEF, pedido_aberto: true }, estimativa: EST },
  { etapa: 'descoberta', briefing: { ...BRIEF, funcionalidades: ['loja'] }, estimativa: null },
  { etapa: 'descoberta', briefing: { ...BRIEF, funcionalidades: ['area_restrita'] }, estimativa: null },
  { etapa: 'contato', briefing: BRIEF, estimativa: EST }
];
test('o ESTADO do Zap não manda usar a tela em nenhum ponto do funil (e o do site segue igual)', () => {
  let doSiteComTela = 0;
  for (const c of CASOS) {
    const site = proximoPasso({ regras: REGRAS, ...c, planta: true, leitura: true });
    const zap = proximoPasso({ regras: REGRAS, ...c, planta: true, leitura: true, canal: 'zap' });
    if (DE_TELA.test(site) || BOTAO.test(site)) doSiteComTela++;
    assert.ok(!DE_TELA.test(zap) && !BOTAO.test(zap), JSON.stringify(c.briefing).slice(0, 60) + ' → ' + zap.slice(0, 300));
    assert.equal(proximoPasso({ regras: REGRAS, ...c, planta: true, leitura: true, canal: 'site' }), site);
  }
  assert.ok(doSiteComTela >= 3, 'os casos de teste acionam os textos de tela do site: ' + doSiteComTela);
  const e = estadoParaModelo({ ...CASOS[3], regras: REGRAS, canal: 'zap', planta: true, leitura: true });
  assert.ok(!DE_TELA.test(JSON.stringify(e)), JSON.stringify(e).slice(0, 300));
});

let db, rpc;
before(async () => { db = await novoBanco(); rpc = rpcDe(db); await prepararOrg(db); });
const novoUsuario = async () => { const id = randomUUID(); await db.query('insert into auth.users (id) values ($1)', [id]); return id; };
const contato = async n => (await db.query('select * from privado.whatsapp_contatos where numero = $1', [n])).rows[0];
function cenario({ kapsoFalhaVezes = 0 } = {}) {
  const enviados = [];
  let falhas = kapsoFalhaVezes;
  const responder = criarResponder({
    banco: rpc, segredo: 's'.repeat(40), log: () => {}, esperar: async () => {},
    criarVisitantes: () => ({ async criar() { return { token: 't', refresh: 'r0', visitante_id: await novoUsuario() }; }, async renovar(r) { return { token: 't', refresh: r + '+' }; } }),
    chamarZero: async () => new Response(JSON.stringify({ resposta: 'Fica R$ 900. Me deixa o recado em bit.ly/xx' }), { status: 200 }),
    kapso: { async enviarTexto(e) { if (falhas > 0) { falhas--; throw new ErroKapso('kapso 503'); } enviados.push(e.texto); } }
  });
  return { responder, enviados };
}
const msg = (de, texto = 'Quero um site') => ({ id: 'wamid.' + randomUUID(), de, texto, tipo: 'text', numeroId: '123456789012345', conversaId: 'c', nova: false });
test('a 1ª entrega falhou: a conversa não fica gravada para o número, e a próxima resposta leva o aviso de IA', async () => {
  const n = '5521966660001';
  const a = cenario({ kapsoFalhaVezes: 2 });
  await a.responder(msg(n));
  const c = await contato(n);
  assert.ok(c.visitante_id && c.refresh && c.conversa_id === null, 'visitante guardado, conversa não');
  const b = cenario();
  await b.responder(msg(n));
  assert.ok(b.enviados[0].startsWith(AVISO_IA), b.enviados[0]);
  assert.ok((await contato(n)).conversa_id, 'agora a conversa fica');
});
test('pelo responder, o texto do Zero passa pela saída do Zap (link de fora trocado)', async () => {
  const a = cenario();
  await a.responder(msg('5521966660002'));
  assert.equal(a.enviados.length, 1);
  assert.deepEqual(linksDeFora(a.enviados[0]), [], a.enviados[0]);
  assert.ok(a.enviados[0].includes(LINK_DA_BEYON));
});
