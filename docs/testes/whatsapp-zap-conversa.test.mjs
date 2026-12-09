/* O PEDIDO PELO ZAP, parte da conversa (etapa Z1b, docs/specs/2026-11-30-zap-pedido-aceite.md): a ferramenta preparar_pedido só no
   Zap, o ESTADO de espera do ACEITO, a mensagem do aceite (resumo + texto a2 exato) com a entrega gravada só depois do envio, e a
   conversa inteira pelo responder com o Zero DE VERDADE (banco local, IA simulada, remetente falso): valor → "quero" → aceite →
   "ACEITO" → pedido feito → a conversa continua. npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { montarLocal } from '../banco-local.mjs';
import { atender, OPCOES_ZAP } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { criarResponder, ACEITO, PEDIDO_FEITO, mensagemDoAceite } from '../../api/_whatsapp/responder.mjs';
import { ferramentas, proximoPasso, ESPERA_ACEITE } from '../../api/_vendas/consultor.mjs';
import { dadosDoPreparo } from '../../api/_vendas/agente.mjs';
import { TEXTO_ACEITE_ZAP, hashDoAceite } from '../../api/_vendas/aceite.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));
let local, deps;
before(async () => {
  local = await montarLocal();
  deps = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'manual', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE };
});
const um = async (sql, params) => (await local.db.query(sql, params)).rows[0];
const nomes = l => l.map(f => f.name);

test('preparar_pedido: só no Zap, só com o preço aberto, no fim da lista; o site segue igual', () => {
  const site = nomes(ferramentas(REGRAS, { etapa: 'estimativa' }));
  const zap = nomes(ferramentas(REGRAS, { etapa: 'estimativa', canal: 'zap' }));
  assert.ok(!site.includes('preparar_pedido'));
  assert.equal(zap.at(-1), 'preparar_pedido');
  assert.ok(!nomes(ferramentas(REGRAS, { etapa: 'gerando', canal: 'zap' })).includes('preparar_pedido'), 'depois do pedido não existe');
});

test('dados do preparo: os limites do formulário; texto redigido (telefone vira marcador)', () => {
  assert.deepEqual(dadosDoPreparo({ negocio: 'Salão Bela', vende: 'Corte e escova' }).dados, { negocio: 'Salão Bela', vende: 'Corte e escova', nome: '' });
  assert.ok(dadosDoPreparo({ negocio: 'X', vende: 'Corte' }).erro);
  assert.ok(dadosDoPreparo({ negocio: 'Salão', vende: 'x'.repeat(201) }).erro);
  assert.doesNotMatch(dadosDoPreparo({ negocio: 'Salão', vende: 'Corte, chama 41 99999-8888' }).dados.vende, /99999/);
});

test('ESTADO do Zap: com o pedido preparado e o preço aberto, espera o ACEITO; sem ele, o funil de sempre', () => {
  const base = { regras: REGRAS, etapa: 'estimativa', estimativa: { id: 'e', fatores: { formato: 'institucional' }, detalhes: { itens: [] } }, canal: 'zap' };
  assert.equal(proximoPasso({ ...base, briefing: { negocio: { segmento: 'salão' }, pedido_zap: { negocio: 'X' } } }), ESPERA_ACEITE);
  assert.notEqual(proximoPasso({ ...base, briefing: { negocio: { segmento: 'salão' } } }), ESPERA_ACEITE);
  assert.notEqual(proximoPasso({ ...base, canal: 'site', briefing: { pedido_zap: { negocio: 'X' } } }), ESPERA_ACEITE, 'o site não lê a chave');
});

test('o "aceito": lista fechada, só a mensagem inteira', () => {
  for (const ok of ['ACEITO', 'aceito', 'Aceito!', 'sim, aceito', 'ok aceito', 'Concordo.', 'de acordo']) assert.ok(ACEITO.test(ok), ok);
  for (const nao of ['aceito, mas antes uma dúvida', 'não aceito', 'aceito?? quanto custa', 'eu aceito o desconto', 'quero']) assert.ok(!ACEITO.test(nao), nao);
});

test('a mensagem do aceite: o resumo passa pela saída do Zap (link de fora some) e termina no texto a2 exato', () => {
  const t = mensagemDoAceite({ negocio: 'Salão bit.ly/x', vende: 'Corte' });
  assert.ok(t.endsWith('\n\n' + TEXTO_ACEITE_ZAP));
  assert.doesNotMatch(t, /bit\.ly/);
  assert.match(t, /Negócio: Salão/);
  assert.equal(mensagemDoAceite(null), TEXTO_ACEITE_ZAP, 'o reenvio: só o texto');
});

/* a conversa inteira pelo responder, com o Zero de verdade no canal Zap */
function responderDoZap({ envioFalha = false, ia = null, semId = false } = {}) {
  const enviados = [], linhas = [];
  let n = 0, falhas = envioFalha ? 1 : 0;   /* (o envio recusa só o 1º aceite; o reenvio passa) */
  const responder = criarResponder({
    banco: local.rpc, segredo: 'w'.repeat(40), log: (...a) => linhas.push(a.join(' ')), esperar: async () => {},
    criarVisitantes: () => local.auth,
    chamarZero: req => atender(req, {}, 'POST', ia ? { ...deps, ia } : deps, undefined, OPCOES_ZAP),
    envio: { async enviarTexto(e) { if (falhas > 0 && e.texto.includes(TEXTO_ACEITE_ZAP)) { falhas--; throw new Error('falhou'); } enviados.push(e); return { ok: true, id: semId ? null : 'wamid.saida' + (++n) }; } }
  });
  return { responder, enviados, linhas };
}
const msg = (de, texto) => ({ id: 'wamid.' + randomUUID(), de, texto, tipo: 'text', numeroId: '123456789012345', conversaId: 'conv_x', nova: false, horario: Date.now() });

async function ateOValor(responder, de) {
  await responder(msg(de, 'Tenho um salão de beleza chamado Salão Bela e quero um site institucional para agendamentos'));
  await responder(msg(de, 'Hoje as clientes chegam pelo Instagram e pela indicação'));
  const c = await um("select c.id, c.etapa from privado.whatsapp_contatos k join app.conversas c on c.id = k.conversa_id where k.numero = $1", [de]);
  const e = await um('select count(*)::int n from app.estimativas where conversa_id = $1', [c.id]);
  assert.ok(e.n >= 1, 'o Zero simulado estimou');
  return c.id;
}

test('ponta a ponta: valor → "quero" → aceite numa mensagem própria (entrega gravada) → ACEITO → pedido a2 → a conversa continua', async () => {
  const { responder, enviados, linhas } = responderDoZap();
  const de = '5541988880001';
  const conversa = await ateOValor(responder, de);
  const antes = enviados.length;
  await responder(msg(de, 'quero ver os modelos'));
  const novos = enviados.slice(antes);
  assert.equal(novos.length, 2, linhas.join('\n'));
  assert.ok(novos[1].texto.endsWith(TEXTO_ACEITE_ZAP), 'o aceite vem DEPOIS da fala, numa mensagem própria');
  const entrega = await um('select versao, hash, mensagem_id from privado.whatsapp_aceites where conversa_id = $1', [conversa]);
  assert.deepEqual(entrega, { versao: 'a2', hash: await hashDoAceite('a2'), mensagem_id: 'wamid.saida' + enviados.length });
  await responder(msg(de, 'ACEITO'));
  assert.equal(enviados.at(-1).texto, PEDIDO_FEITO);
  const pd = await um('select c.contato_aceite_versao v, c.etapa from app.conversas c where c.id = $1', [conversa]);
  assert.deepEqual(pd, { v: 'a2', etapa: 'gerando' });
  assert.ok(await um("select 1 as x from app.eventos_funil where conversa_id = $1 and tipo = 'aceite_zap'", [conversa]));
  await responder(msg(de, 'E demora muito?'));
  assert.notEqual(enviados.at(-1).texto, PEDIDO_FEITO);
  assert.ok(enviados.at(-1).texto.trim().length > 0);
  const mesma = await um('select conversa_id from privado.whatsapp_contatos where numero = $1', [de]);
  assert.equal(mesma.conversa_id, conversa, 'a sessão continua na mesma conversa');
});

test('sem a entrega (o envio do aceite falhou): nada gravado; o ACEITO manda o texto de novo, com o resumo, e só o ACEITO seguinte faz o pedido', async () => {
  const { responder, enviados } = responderDoZap({ envioFalha: true });
  const de = '5541988880002';
  const conversa = await ateOValor(responder, de);
  await responder(msg(de, 'quero'));
  assert.equal(await um('select 1 as x from privado.whatsapp_aceites where conversa_id = $1', [conversa]), undefined);
  await responder(msg(de, 'aceito'));
  assert.equal(await um('select 1 as x from app.pedidos where conversa_id = $1', [conversa]), undefined, 'sem entrega, nada de pedido');
  assert.match(enviados.at(-2).texto, /não chegou antes/);
  assert.ok(enviados.at(-1).texto.endsWith(TEXTO_ACEITE_ZAP) && /Resumo do pedido/.test(enviados.at(-1).texto), 'o aceite vai de novo, com o resumo');
  assert.ok(await um('select 1 as x from privado.whatsapp_aceites where conversa_id = $1', [conversa]), 'e agora a entrega está gravada');
  await responder(msg(de, 'aceito'));
  assert.equal(enviados.at(-1).texto, PEDIDO_FEITO);
  assert.ok(await um('select 1 as x from app.pedidos where conversa_id = $1', [conversa]));
});

test('revisão de segurança M1: o "aceito" mandado ANTES de a pessoa receber o texto do aceite (hora da mensagem) não faz pedido; o texto vai de novo', async () => {
  const { responder, enviados } = responderDoZap();
  const de = '5541988880003';
  const conversa = await ateOValor(responder, de);
  await responder(msg(de, 'quero'));
  await responder({ ...msg(de, 'aceito'), horario: Date.now() - 120e3 });   /* (a mensagem é de 2 min atrás: de antes da entrega) */
  assert.equal(await um('select 1 as x from app.pedidos where conversa_id = $1', [conversa]), undefined);
  assert.ok(enviados.at(-1).texto.endsWith(TEXTO_ACEITE_ZAP), 'o texto do aceite foi de novo');
  await responder({ ...msg(de, 'aceito'), horario: Date.now() });
  assert.equal(enviados.at(-1).texto, PEDIDO_FEITO);
});

test('revisão técnica 3: preparar_pedido ANTES do estimar no mesmo turno não vale (a marca seria da estimativa velha): sem aceite, sem pedido preparado', async () => {
  const resposta = (texto, chamadas = []) => ({ texto, json: null, chamadas, conteudo: [...(texto ? [{ type: 'text', text: texto }] : []), ...chamadas.map(c => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada }))], parada: chamadas.length ? 'ferramenta' : 'fim', modelo: 'simulado', uso: { entrada: 0, saida: 0 }, custo_usd: 0 });
  let chamado = 0;
  const base = criarSimulada();
  const ia = { ...base, async mensagem(pedido) {
    if (pedido.papel !== 'conversa') return base.mensagem(pedido);
    const tudo = JSON.stringify(pedido.mensagens);
    if (!tudo.includes('TROCA-DE-ORDEM')) return base.mensagem(pedido);
    chamado++;
    if (tudo.includes('tool_result')) return resposta('Combinado, vou refazer a conta.');
    return resposta('', [{ id: 'tu_a', nome: 'preparar_pedido', entrada: { negocio: 'Salão Bela', vende: 'Corte e escova' } }, { id: 'tu_b', nome: 'estimar', entrada: { formato: 'institucional', adicionais: {} } }]);
  } };
  const { responder, enviados } = responderDoZap({ ia });
  const de = '5541988880004';
  const conversa = await ateOValor(responder, de);
  const antes = enviados.length;
  await responder(msg(de, 'TROCA-DE-ORDEM'));
  assert.ok(chamado >= 1, 'o modelo de mentira recebeu o turno (o teste não está vazio)');
  assert.equal(enviados.length - antes, 1, 'só a fala: nenhum aceite foi mandado');
  const b = (await um('select briefing from app.conversas where id = $1', [conversa])).briefing;
  assert.equal(b.pedido_zap, undefined, 'nada de pedido preparado com a marca da estimativa velha');
});

test('envio aceito sem id da mensagem: a entrega do aceite é gravada com um id próprio ("envio.sem-id."), no formato que o banco aceita', async () => {
  const { responder, linhas } = responderDoZap({ semId: true });
  const de = '5541988880005';
  const conversa = await ateOValor(responder, de);
  await responder(msg(de, 'quero'));
  const entrega = await um('select mensagem_id from privado.whatsapp_aceites where conversa_id = $1', [conversa]);
  assert.match(entrega.mensagem_id, /^envio\.sem-id\.[0-9a-f-]{36}$/);
  assert.ok(linhas.some(l => /aceite sem id do envio/.test(l)), linhas.join('\n'));
});

/* o "aceito" só vale com a hora da PRÓPRIA mensagem (número finito, do corpo assinado): sem ela segue como texto comum para o Zero */
test('"aceito" sem horario numérico NÃO faz pedido: vai ao Zero como texto comum', async () => {
  const { responder, enviados } = responderDoZap();
  const de = '5541988880004';
  const conversa = await ateOValor(responder, de);
  await responder(msg(de, 'quero'));
  for (const horario of [undefined, null, NaN, '1733790000']) await responder({ ...msg(de, 'aceito'), horario });
  assert.equal(await um('select 1 as x from app.pedidos where conversa_id = $1', [conversa]), undefined, 'sem hora, nada de pedido');
  assert.ok(enviados.every(e => e.texto !== PEDIDO_FEITO), 'nenhuma mensagem de "pedido feito" saiu');
});
