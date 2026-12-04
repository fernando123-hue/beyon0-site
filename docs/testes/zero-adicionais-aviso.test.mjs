/* O Zero explica os adicionais com a frase da tela e o aviso do conselho vai na fala SEGUINTE à do valor (dono, 30/11/2026):
   (1) "O Zero tem capacidade de explicar bem sobre todos os adicionais?": ele só conhecia o nome; agora o prompt traz, para cada adicional
       automático, a MESMA frase do catálogo da tela (api/_vendas/catalogo.mjs, uma fonte só), nunca a dos que estão em preparo ou fora do automático.
   (2) opção (a) da fala do preço em saúde e advocacia: a fala do valor fica com valor, formato, prazo e uma pergunta (no máximo 4 frases) e o
       aviso do conselho vai na PRÓXIMA fala, que o código marca (avisar_agora) quando o valor já foi dito e o aviso ainda não.
   npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { montarSistema, TURNO_DO_VALOR } from '../../api/_vendas/consultor.mjs';
import { estadoParaModelo } from '../../api/_vendas/agente.mjs';
import { FRASES } from '../../api/_vendas/catalogo.mjs';
import { avisoRegulado, nichoRegulado, jaDito, avisoFixo, garantirAvisoDoConselho, respostaRegulado } from '../../api/_vendas/zero.mjs';
import { executarTurno } from '../../api/_vendas/agente.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { montarLocal } from '../banco-local.mjs';
import { atender } from '../../api/vendas.mjs';
import { LIMITES_DE_TESTE } from './_pedido.mjs';

const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-v6-arquivada.json', import.meta.url), 'utf8'));

test('adicionais: o prompt traz a frase da tela de cada adicional automático (mesma fonte), e só dos que se vendem', () => {
  const s = montarSistema(REGRAS);
  const automaticos = Object.entries(REGRAS.adicionais).filter(([k, a]) => !a.fora_do_automatico && a.em_preparo !== true && typeof FRASES[k] === 'string');
  assert.ok(automaticos.length >= 10, 'a tabela tem vários adicionais com frase');
  for (const [k, a] of automaticos) assert.ok(s.includes('- ' + a.nome + ': ' + FRASES[k]), 'falta a frase de ' + k);
  /* os que estão em preparo ou fora do automático seguem como estavam: sem a frase de venda */
  for (const [k, a] of Object.entries(REGRAS.adicionais)) {
    if (a.em_preparo === true || a.fora_do_automatico) assert.ok(!s.includes('- ' + a.nome + ': ' + FRASES[k]), 'não explica o que não se vende: ' + k);
  }
  assert.match(s, /O que cada adicional é \(explique só quando perguntarem/);
  assert.match(s, /não acrescente função, quantidade, prazo nem preço que a frase não diz/);
});

test('opção (a): a fala do valor não leva o aviso do conselho; ele vai na próxima mensagem', () => {
  assert.doesNotMatch(TURNO_DO_VALOR, /dentro da frase do formato/);
  assert.doesNotMatch(TURNO_DO_VALOR, /meia frase/);
  assert.match(TURNO_DO_VALOR, /nesta fala não fale do conselho/);
  assert.match(TURNO_DO_VALOR, /vai na sua PRÓXIMA mensagem/);
  assert.match(TURNO_DO_VALOR, /até 4 frases curtas/, 'o limite de frases segue');
  const s = montarSistema(REGRAS);
  assert.match(s, /na sua PRÓXIMA fala depois do valor/);
  assert.doesNotMatch(s, /em meia frase na frase do formato, que o site é informativo/);
  for (const texto of ['sou dentista', 'sou advogado', 'tenho uma clínica de estética']) {
    const o = avisoRegulado(nichoRegulado(texto)).orientacao;
    assert.match(o, /PRÓXIMA fala depois do valor/, texto);
    assert.doesNotMatch(o, /dentro da frase do formato/, texto);
    assert.match(o, /nada de "como pede a OAB"/, texto);
  }
});

test('o código sabe quando é a vez do aviso: valor dito e aviso ainda não', () => {
  const falas = textos => textos.map(conteudo => ({ papel: 'agente', conteudo }));
  assert.ok(!jaDito(falas(['Oi! Me conta do escritório.'])).includes('valor_dito'));
  const soValor = jaDito(falas(['O seu fica R$ 7.900, com entrada de R$ 3.160 por Pix, e sai em 13 dias úteis. Que caso chega mais?']));
  assert.ok(soValor.includes('valor_dito') && !soValor.includes('aviso_do_conselho'));
  /* (revisão de segurança, MÉDIO) só a frase COMPLETA conta: informativo + regras de propaganda + conferir, na mesma fala */
  for (const aviso of ['O site é informativo, porque as regras de propaganda são do conselho, e vale conferir com a OAB.', avisoFixo(nichoRegulado('sou dentista')), avisoFixo(nichoRegulado('sou advogado'))]) {
    assert.ok(jaDito(falas(['Fica R$ 7.900.', aviso])).includes('aviso_do_conselho'), aviso);
  }
  for (const nao of ['Vale conferir com a OAB o que pode aparecer.', 'As regras de propaganda do conselho não deixam.', 'O site é informativo.', 'Vale conferir também com o seu CRO.', 'Fica R$ 7.900. Quer conferir o prazo?']) {
    assert.ok(!jaDito(falas([nao])).includes('aviso_do_conselho'), 'pedaço do aviso não vale: ' + nao);
  }
  assert.ok(!jaDito([{ papel: 'visitante', conteudo: avisoFixo(nichoRegulado('sou dentista')) }]).includes('aviso_do_conselho'), 'a fala dela não conta');
  /* a recusa fixa do respostaRegulado não é o aviso completo: não cala o aviso */
  assert.ok(!jaDito(falas([respostaRegulado(nichoRegulado('sou advogado'))])).includes('aviso_do_conselho'));
});

test('ESTADO: com o valor dito e sem aviso, o nicho regulado recebe avisar_agora; depois do aviso, não; fora de nicho, nada', () => {
  const base = { briefing: { negocio: { segmento: 'advocacia' } }, etapa: 'estimativa', regras: REGRAS, regulado: nichoRegulado('sou advogado'),
    estimativa: { prazo_dias: 13, fase: 'unica', detalhes: { itens: [] } } };
  const pendente = estadoParaModelo({ ...base, jaDitoNaConversa: ['valor_dito'] });
  assert.match(pendente, /"avisar_agora":"O valor já foi dito e o aviso do conselho ainda não/);
  assert.ok(!estadoParaModelo({ ...base, jaDitoNaConversa: ['valor_dito', 'aviso_do_conselho'] }).includes('avisar_agora'), 'o aviso já saiu: não repete');
  assert.ok(!estadoParaModelo({ ...base, jaDitoNaConversa: [] }).includes('avisar_agora'), 'no turno do valor ainda não');
  assert.ok(!estadoParaModelo({ ...base, regulado: null, jaDitoNaConversa: ['valor_dito'] }).includes('avisar_agora'), 'fora de nicho regulado nada muda');
});

/* ---------- a rede de segurança do código (revisão de segurança, ALTO) ---------- */
const DENTISTA = nichoRegulado('sou dentista'), ADVOGADO = nichoRegulado('sou advogado');
test('rede: valor dito e aviso ainda não: a frase fixa vai no COMEÇO da fala; nunca no turno do valor, nunca repetida, nunca fora de nicho regulado', () => {
  const dito = ['valor_dito'];
  const r = garantirAvisoDoConselho('Beleza. Quer ver os modelos?', { nicho: DENTISTA, ditoAntes: dito });
  assert.ok(r.acrescentou);
  assert.equal(r.texto, 'O site é informativo porque as regras de propaganda são do conselho; vale conferir com o seu CRO. Beleza. Quer ver os modelos?');
  assert.match(garantirAvisoDoConselho('Certo.', { nicho: ADVOGADO, ditoAntes: dito }).texto, /vale conferir com a OAB./, 'a sigla que o código já resolve, no feminino');
  assert.equal(garantirAvisoDoConselho('Fica R$ 7.900.', { nicho: DENTISTA, ditoAntes: [] }).acrescentou, false, 'o turno do valor fica sem aviso (opção a)');
  assert.equal(garantirAvisoDoConselho('Certo.', { nicho: DENTISTA, ditoAntes: ['valor_dito', 'aviso_do_conselho'] }).acrescentou, false, 'já dito');
  assert.equal(garantirAvisoDoConselho('Certo.', { nicho: null, ditoAntes: dito }).acrescentou, false, 'fora de nicho regulado');
  const jaTraz = avisoFixo(DENTISTA) + ' Beleza.';
  assert.equal(garantirAvisoDoConselho(jaTraz, { nicho: DENTISTA, ditoAntes: dito }).texto, jaTraz, 'o modelo já deu o aviso completo: não duplica');
  /* o pedido abrindo vale como "valor dito" (o valor pode estar só no cartão da tela) */
  assert.ok(garantirAvisoDoConselho('Vou abrir o pedido.', { nicho: DENTISTA, ditoAntes: [], abrePedido: true }).acrescentou);
});

const REGRAS_DO_TESTE = REGRAS;
const conversaDeAdvocacia = (mensagens, etapa = 'estimativa') => ({ etapa, briefing: { negocio: { segmento: 'advocacia', descricao: 'escritório de advocacia trabalhista' }, projeto: { formato: 'institucional' } }, mensagens, estimativa: null });
const falaDoValor = { papel: 'agente', conteudo: 'O seu fica R$ 7.900, com entrada de R$ 3.160 por Pix, e sai em 13 dias úteis. Que caso chega mais?' };

test('rede no turno do modelo: conversa que muda de assunto depois do preço, com um modelo que não lembra do aviso, recebe a frase fixa no começo; sem valor dito, não', async () => {
  const ia = criarSimulada();
  const com = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conversaDeAdvocacia([falaDoValor]), mensagem: 'Qual a cor do céu em Curitiba hoje?', direcoes: 'manual' });
  assert.ok(com.resposta.startsWith(avisoFixo(ADVOGADO)), com.resposta);
  const aindaSemValor = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conversaDeAdvocacia([{ papel: 'agente', conteudo: 'Oi! Me conta do escritório.' }], 'descoberta'), mensagem: 'Qual a cor do céu em Curitiba hoje?', direcoes: 'manual' });
  assert.ok(!aindaSemValor.resposta.includes('regras de propaganda'), aindaSemValor.resposta);
  const jaDeu = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conversaDeAdvocacia([falaDoValor, { papel: 'agente', conteudo: avisoFixo(ADVOGADO) }]), mensagem: 'Qual a cor do céu em Curitiba hoje?', direcoes: 'manual' });
  assert.ok(!jaDeu.resposta.includes('regras de propaganda'), 'já dito: não repete');
});

test('rede nas respostas FIXAS (sem modelo): "já paguei?" no escopo ou no sinal também leva o aviso que faltar, uma vez', async () => {
  const ia = criarSimulada();
  for (const etapa of ['escopo', 'aguardando_pagamento']) {
    const r = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conversaDeAdvocacia([falaDoValor], etapa), mensagem: 'já paguei, confirma?', direcoes: 'manual' });
    assert.ok(r.resposta.startsWith(avisoFixo(ADVOGADO)), etapa + ': ' + r.resposta);
    assert.equal(r.custo_usd, 0, 'segue sem modelo');
    const depois = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conversaDeAdvocacia([falaDoValor, { papel: 'agente', conteudo: avisoFixo(ADVOGADO) }], etapa), mensagem: 'já paguei, confirma?', direcoes: 'manual' });
    assert.ok(!depois.resposta.includes('regras de propaganda'));
  }
  const fora = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: { etapa: 'escopo', briefing: { negocio: { segmento: 'salão de beleza' } }, mensagens: [falaDoValor], estimativa: null }, mensagem: 'já paguei, confirma?', direcoes: 'manual' });
  assert.ok(!fora.resposta.includes('regras de propaganda'), 'fora de nicho regulado nada muda');
});

test('rede no Zap: o turno do "quero fechar" (preparar_pedido) leva o aviso antes do aceite, mesmo com o valor só no cartão', async () => {
  const resposta = (texto, chamadas = []) => ({ texto, json: null, chamadas, conteudo: [...(texto ? [{ type: 'text', text: texto }] : []), ...chamadas.map(c => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada }))], parada: chamadas.length ? 'ferramenta' : 'fim', modelo: 'simulado', uso: { entrada: 0, saida: 0 }, custo_usd: 0 });
  const base = criarSimulada();
  const ia = { ...base, async mensagem(pedido) {
    if (pedido.papel !== 'conversa') return base.mensagem(pedido);
    if (JSON.stringify(pedido.mensagens).includes('tool_result')) return resposta('Fechado, é só responder ACEITO.');
    return resposta('', [{ id: 'tu_p', nome: 'preparar_pedido', entrada: { negocio: 'Escritório Silva', vende: 'Ações trabalhistas' } }]);
  } };
  const estimativa = { prazo_dias: 13, fase: 'unica', fatores: { formato: 'institucional' }, detalhes: { itens: [] }, valor_total: 7900, sinal: 3160, id: 'e' };
  /* o valor só está no cartão: nenhuma fala do Zero o disse, então o "valor_dito" não vale; o pedido abrindo vale */
  const conv = { ...conversaDeAdvocacia([{ papel: 'agente', conteudo: 'Pronto: o investimento estimado está no cartão.' }]), estimativa };
  const r = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa: conv, mensagem: 'quero fechar', direcoes: 'manual', canal: 'zap' });
  assert.ok(r.preparar_pedido, 'o modelo de mentira preparou o pedido');
  assert.ok(r.resposta.startsWith(avisoFixo(ADVOGADO)), r.resposta);
});

test('ESTADO: com preço gravado em nicho regulado e o aviso por dizer, a resposta traz aviso_conselho para o cartão que abre o pedido; fora de nicho ou com o aviso dito, não', async () => {
  const BASE = 'http://127.0.0.1:8899';
  const local = await montarLocal({ base: BASE });
  const deps = { banco: local.rpc, visitantes: local.auth, ia: criarSimulada(), direcoes: 'manual', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE };
  let token = null;
  const chamar = async (acao, corpo, { metodo = 'POST', query = '' } = {}) => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao + query, { method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': '198.51.100.77', ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } }), {}, metodo, deps);
    return { status: r.status, corpo: await r.json() };
  };
  const s = await chamar('sessao', {}); token = s.corpo.token;
  const conversa = s.corpo.conversa_id;
  const RESP = { ramo: 'beleza', cidade: 'Curitiba', objetivos: ['agendamentos'], site_atual: 'instagram', material: 'tenho' };
  const sim = await chamar('simular', { conversa_id: conversa, respostas: RESP });
  assert.equal(sim.status, 200, JSON.stringify(sim.corpo));
  const ok = await chamar('confirmar-pacote', { conversa_id: conversa, respostas: RESP, versao: sim.corpo.versao });   /* (grava a estimativa) */
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
  const ler = () => chamar('estado', undefined, { metodo: 'GET', query: '&conversa=' + conversa });
  assert.equal((await ler()).corpo.aviso_conselho, undefined, 'salão de beleza: sem aviso');
  await local.db.query("update app.conversas set briefing = jsonb_set(briefing, '{negocio,segmento}', '\"advocacia\"') where id = $1", [conversa]);
  assert.equal((await ler()).corpo.aviso_conselho, avisoFixo(ADVOGADO));
});

test('adicionais em nicho regulado: o ESTADO manda não explicar nem oferecer o catálogo e restringe o formulário com arquivos a documentos do negócio (revisão de segurança, BAIXO b)', () => {
  for (const texto of ['sou dentista', 'sou advogado', 'tenho uma clínica de estética']) {
    const o = avisoRegulado(nichoRegulado(texto)).orientacao;
    assert.match(o, /não explique nem ofereça o Catálogo de produtos/, texto);
    assert.match(o, /nunca para dado de paciente ou de cliente/, texto);
  }
});

test('tela: o cartão que abre o pedido mostra o aviso_conselho do servidor (texto fixo, sem inline), antes do texto do aceite', () => {
  const js = fs.readFileSync(new URL('../../js/orcamento-pedido.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(js, /aviso_conselho/);
  const i = js.indexOf("'orc-aceite__aviso'"), j = js.indexOf('li.appendChild(aceite)');
  assert.ok(i > 0 && j > i, 'o aviso entra antes do texto do aceite');
  assert.doesNotMatch(js.slice(i - 200, i + 200), /innerHTML/, 'texto puro, nunca HTML');
  const css = fs.readFileSync(new URL('../../css/orcamento.css', import.meta.url), 'utf8');
  assert.match(css, /\.orc-aceite__aviso \{/);
});

test('rede: estimar e pedir_contato no MESMO turno do primeiro preço: o aviso não vai nesse turno (opção a)', async () => {
  const chamadas = [{ id: 't1', nome: 'estimar', entrada: { formato: 'institucional', adicionais: {} } }, { id: 't2', nome: 'pedir_contato', entrada: {} }];
  let i = 0;
  const ia = { mensagem: async () => i++ === 0
    ? { texto: '', chamadas, conteudo: chamadas.map(c => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada })), parada: 'ferramenta', custo_usd: 0 }
    : { texto: 'Fica [[total]], com entrada de [[sinal]]. Que caso chega mais?', chamadas: [], conteudo: [{ type: 'text', text: 'Fica [[total]], com entrada de [[sinal]]. Que caso chega mais?' }], parada: 'fim', custo_usd: 0 } };
  const conversa = { etapa: 'descoberta', briefing: { fluxo_conversa: true, negocio: { segmento: 'advocacia' }, objetivos: ['clientes'], projeto: { formato: 'institucional' }, situacao_atual: { como_chegam: 'Indicação' } }, mensagens: [], estimativa: null };
  const r = await executarTurno({ ia, regras: REGRAS_DO_TESTE, conversa, mensagem: 'Quanto fica o site?', direcoes: 'manual' });
  assert.ok(r.estimativa && r.pedir_contato, 'o valor e o recado saíram juntos');
  assert.ok(!r.resposta.includes('regras de propaganda'), 'turno do valor sem aviso: ' + r.resposta);
});
