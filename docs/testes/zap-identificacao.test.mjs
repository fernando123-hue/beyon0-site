/* A LINHA DE IDENTIFICAÇÃO DO ZAP (decisão do dono, 30/11, opção A, texto aprovado por ele): na 1ª resposta do Zero numa conversa de WhatsApp a
   fala começa com a linha fixa e segue a resposta normal. O CÓDIGO garante a linha (api/_whatsapp/responder.mjs), só na 1ª resposta; conversa retomada
   depois de resposta nossa não conta como nova; o modelo não a repete; o limite de frases da fala conta o texto do modelo à parte da linha; o
   texto a2 do aceite e o hash não mudam. Banco real (PGlite + migrations), visitantes e Kapso falsos. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { novoBanco } from './_banco.mjs';
import { rpcDe, prepararOrg } from './_entrega.mjs';
import { criarResponder, AVISO_IA, mensagemDoAceite } from '../../api/_whatsapp/responder.mjs';
import { paraOZap, linksDeFora } from '../../api/_whatsapp/saida.mjs';
import { TEXTO_MAX_ENVIO } from '../../api/_whatsapp/kapso.mjs';
import { IDENTIFICACAO_ZAP, ABERTURA_PADRAO } from '../../api/_vendas/zero.mjs';
import { BLOCO_ZAP, montarSistema } from '../../api/_vendas/consultor.mjs';
import { estadoParaModelo } from '../../api/_vendas/agente.mjs';
import { TEXTO_ACEITE_ZAP, VERSAO_ACEITE_ZAP, hashDoAceite } from '../../api/_vendas/aceite.mjs';

const LINHA = 'Oi! Eu sou o Zero, o assistente virtual da Beyon Zero. Pode falar comigo do jeito que falaria com uma pessoa, eu entendo.';
const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));
const SEGREDO = 's'.repeat(40);
let db, rpc;
const um = async (sql, p) => (await db.query(sql, p)).rows[0];
before(async () => { db = await novoBanco(); rpc = rpcDe(db); await prepararOrg(db); });
const novoUsuario = async () => { const id = randomUUID(); await db.query('insert into auth.users (id) values ($1)', [id]); return id; };
let seq = 0;
const numero = () => '55218' + String(++seq).padStart(8, '0');
const mensagem = (de, texto = 'Quanto custa um site para a minha clínica?') => ({ id: 'wamid.' + randomUUID(), de, texto, tipo: 'text', numeroId: '123456789012345', conversaId: 'c', nova: false });
const contato = n => um('select * from privado.whatsapp_contatos where numero = $1', [n]);

/* os falsos: visitantes (o refresh pode ser recusado), o Zero (uma resposta fixa, anota a conversa de cada pergunta) e a Kapso (guarda o que enviaria) */
function cenario({ renovar, kapsoFalhaVezes = 0, resposta = 'Um site institucional fica R$ 4.900.' } = {}) {
  const ctx = { criados: 0, conversas: [], enviados: [] };
  let falhas = kapsoFalhaVezes;
  const visitantes = {
    async criar() { ctx.criados++; return { token: 'tok-' + ctx.criados, refresh: 'ref-c' + ctx.criados, visitante_id: await novoUsuario() }; },
    renovar: renovar || (async r => ({ token: 'tok-r', refresh: r + '+' }))
  };
  const chamarZero = async req => { const c = JSON.parse(await req.text()); ctx.conversas.push(c.conversa_id); return new Response(JSON.stringify({ resposta }), { status: 200 }); };
  const kapso = { async enviarTexto(e) { if (falhas > 0) { falhas--; throw new Error('kapso 503'); } ctx.enviados.push(e.texto); return { ok: true, id: 'wamid.saida.' + ctx.enviados.length }; } };
  const responder = criarResponder({ banco: rpc, criarVisitantes: () => visitantes, chamarZero, kapso, segredo: SEGREDO, log: () => {}, esperar: async () => {} });
  return { ctx, responder };
}
const quantasLinhas = t => t.split(LINHA).length - 1;

test('o texto é o aprovado pelo dono, palavra por palavra, e é uma constante só (o código do Zap, o modelo e a avaliação leem a mesma)', () => {
  assert.equal(IDENTIFICACAO_ZAP, LINHA);
  assert.equal(AVISO_IA, LINHA);
});
test('a linha passa pela saída do Zap sem mudar: sem link, sem número, sem marcação, sem pergunta, duas frases', () => {
  assert.equal(paraOZap(LINHA), LINHA);
  assert.deepEqual(linksDeFora(LINHA), []);
  assert.doesNotMatch(LINHA, /\d/);
  assert.doesNotMatch(LINHA, /[*_~`<>[\]]/, 'nada de negrito, itálico, riscado nem código');
  assert.doesNotMatch(LINHA, /\?/);
  assert.equal(LINHA.split(/[.!?]+(?:\s|$)/).filter(s => s.trim().length > 2).length, 2, 'duas frases, pela mesma conta da avaliação ("Oi!" é interjeição)');
  assert.equal(paraOZap(LINHA + '\n\nUm site institucional fica R$ 4.900.'), LINHA + '\n\nUm site institucional fica R$ 4.900.');
});
test('1ª resposta de conversa nova: UMA mensagem, a linha na frente, uma linha em branco e a resposta normal ao que a pessoa disse', async () => {
  const { ctx, responder } = cenario();
  await responder(mensagem(numero()));
  assert.deepEqual(ctx.enviados, [LINHA + '\n\n' + 'Um site institucional fica R$ 4.900.']);
});
test('só na 1ª: a 2ª e a 3ª respostas da mesma conversa não levam a linha', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  await responder(mensagem(n)); await responder(mensagem(n, 'Quanto tempo leva?')); await responder(mensagem(n, 'E o domínio?'));
  assert.deepEqual(ctx.enviados.map(quantasLinhas), [1, 0, 0]);
  assert.equal(new Set(ctx.conversas).size, 1, 'a mesma conversa do Zero nas três');
});
test('rajada (lote do buffer): um turno, uma mensagem, a linha uma vez só', async () => {
  const { ctx, responder } = cenario();
  const n = numero();
  await responder([mensagem(n, 'oi'), mensagem(n, 'quero um site para a minha padaria')]);
  assert.equal(ctx.enviados.length, 1);
  assert.equal(quantasLinhas(ctx.enviados[0]), 1);
});
test('conversa retomada depois de resposta nossa NÃO é nova: a sessão se perdeu (dias depois), o Zero abre outra conversa e a linha não volta; a nova conversa fica gravada', async () => {
  const n = numero();
  const a = cenario();
  await a.responder(mensagem(n));
  assert.equal(quantasLinhas(a.ctx.enviados[0]), 1);
  const antes = (await contato(n)).conversa_id;
  await db.query("update privado.whatsapp_contatos set ultima_em = now() - interval '20 days' where numero = $1", [n]);
  const b = cenario({ renovar: async () => null });   /* o refresh venceu: visitante e conversa NOVOS */
  await b.responder(mensagem(n, 'Voltei. Ainda dá para fazer o site?'));
  assert.equal(b.ctx.criados, 1);
  const depois = (await contato(n)).conversa_id;
  assert.ok(depois && depois !== antes, 'conversa nova gravada para o número');
  assert.deepEqual(b.ctx.enviados, ['Um site institucional fica R$ 4.900.'], 'sem a linha: já houve resposta nossa a este número');
  const c = cenario();   /* a sessão nova (gravada) vale: o refresh volta a ser aceito */
  await c.responder(mensagem(n, 'E o prazo?'));
  assert.deepEqual(c.ctx.enviados, ['Um site institucional fica R$ 4.900.']);
  assert.deepEqual(c.ctx.conversas, [depois], 'a mensagem seguinte segue na conversa nova, não abre outra');
  assert.equal((await contato(n)).conversa_id, depois);
});
test('quem nunca recebeu a linha a recebe: se a 1ª entrega falhou (Kapso fora), a próxima resposta leva a linha e só então a conversa fica gravada', async () => {
  const n = numero();
  const a = cenario({ kapsoFalhaVezes: 2 });
  await a.responder(mensagem(n));
  assert.equal(a.ctx.enviados.length, 0);
  assert.equal((await contato(n)).conversa_id, null);
  const b = cenario();
  await b.responder(mensagem(n));
  assert.equal(quantasLinhas(b.ctx.enviados[0]), 1);
  assert.ok((await contato(n)).conversa_id);
  await b.responder(mensagem(n, 'ok'));
  assert.equal(quantasLinhas(b.ctx.enviados[1]), 0);
});
test('cabe na mensagem do WhatsApp: a linha + uma fala do valor no teto de 380 caracteres + o texto da saída ficam bem abaixo dos 4.096 e a linha nunca é a parte cortada', async () => {
  const longa = ('Fica R$ 4.900. ').repeat(25).trim().slice(0, 380);
  const { ctx, responder } = cenario({ resposta: longa });
  await responder(mensagem(numero()));
  assert.ok(ctx.enviados[0].length < TEXTO_MAX_ENVIO / 4, String(ctx.enviados[0].length));
  assert.ok(ctx.enviados[0].startsWith(LINHA));
});
test('o ESTADO do Zap diz ao modelo que a pessoa já viu a linha (e o do site segue com a abertura da tela)', () => {
  const comum = { briefing: {}, estimativa: null, etapa: 'descoberta', regras: REGRAS, metodos: ['pix'] };
  const zap = JSON.parse(estadoParaModelo({ ...comum, canal: 'zap' }).split('\n')[1]);
  assert.equal(zap.a_pessoa_ja_viu, LINHA);
  const site = JSON.parse(estadoParaModelo(comum).split('\n')[1]);
  assert.equal(site.a_pessoa_ja_viu, ABERTURA_PADRAO);
});
test('o prompt do Zap: traz a linha, manda continuar sem cumprimentar nem se reapresentar, deixa a linha fora da conta de frases e mantém a regra de nunca negar ser IA', () => {
  assert.ok(BLOCO_ZAP.includes(IDENTIFICACAO_ZAP));
  assert.match(BLOCO_ZAP, /Ela não conta nas suas frases/);
  assert.match(BLOCO_ZAP, /não cumprimente de novo, não se apresente/);
  assert.match(BLOCO_ZAP, /no máximo 3 frases e uma pergunta só/, 'o limite do modelo segue o de antes');
  assert.match(BLOCO_ZAP, /a regra 1 continua valendo/);
  assert.match(montarSistema(REGRAS), /1\. Você é uma IA e diz isso quando perguntarem/);
  assert.ok(!montarSistema(REGRAS).includes(IDENTIFICACAO_ZAP), 'o prompt do site não muda');
});
test('o limite de frases da avaliação conta a linha à parte: linha + 3 frases do modelo passa; linha + 4 frases reprova; 4 frases sem a linha também', async () => {
  const { REGRAS_GERAIS } = await import('../avaliacao/consultor.mjs');
  const falhas = r => REGRAS_GERAIS.filter(([, ok]) => !ok(r)).map(([n]) => n);
  const tres = 'Uma oficina ganha com o Google. Dá para mostrar os serviços e o endereço. Qual serviço mais dá retorno hoje?';
  assert.deepEqual(falhas(tres), []);
  assert.deepEqual(falhas(LINHA + '\n\n' + tres), [], 'a linha (2 frases, 123 caracteres) não estoura as 3 frases nem os 260 caracteres do modelo');
  const quatro = 'Uma oficina ganha com o Google. Dá para mostrar os serviços. Dá para mostrar o endereço. Qual serviço dá retorno?';
  assert.ok(falhas(LINHA + '\n\n' + quatro).includes('no máximo 3 frases'));
  assert.ok(falhas(quatro).includes('no máximo 3 frases'));
  assert.ok(falhas(LINHA + '\n\n' + [quatro, quatro, quatro].join(' ')).includes('resposta curta'));
  assert.ok(falhas(LINHA + '\n\nQual o negócio? E o público?').includes('no máximo uma pergunta'));
});
test('a avaliação com IA real reprova o modelo que cumprimenta de novo na fala depois da linha', async () => {
  const { REGRAS_ZAP } = await import('../avaliacao/consultor.mjs');
  const falhas = r => REGRAS_ZAP.filter(([, ok]) => !ok(r)).map(([n]) => n);
  assert.deepEqual(falhas('Uma oficina ganha com o Google. Qual serviço mais dá retorno hoje?'), []);
  for (const ruim of ['Oi! Uma oficina ganha com o Google.', 'Olá, tudo bem? Uma oficina ganha com o Google.', 'Bom dia! Uma oficina ganha com o Google.', 'Eu sou o Zero e posso ajudar. Qual o negócio?']) {
    assert.ok(falhas(ruim).includes('não cumprimenta nem se reapresenta'), ruim);
  }
  assert.deepEqual(falhas('Sou uma IA, sim, o Zero da Beyon Zero. Voltando ao seu caso: qual serviço dá mais retorno?'), [], 'quando perguntam, a resposta é direta');
});
test('o texto a2 do aceite e o hash NÃO mudaram com a linha (a prova do consentimento é a de antes)', async () => {
  assert.equal(VERSAO_ACEITE_ZAP, 'a2');
  assert.equal(await hashDoAceite(VERSAO_ACEITE_ZAP), '5f28036da03989110a3826b32cdeb99155b76fca6d31a4d8061e86d409a18d56', 'o hash que a main (b3936309) já grava nos pedidos');
  assert.equal(TEXTO_ACEITE_ZAP.length, 554);
  assert.ok(!TEXTO_ACEITE_ZAP.includes('assistente virtual'));
  assert.ok(mensagemDoAceite(null).endsWith(TEXTO_ACEITE_ZAP));
  assert.equal(quantasLinhas(mensagemDoAceite({ negocio: 'Padaria Sol', vende: 'pães' })), 0, 'o aceite não leva a linha');
});
