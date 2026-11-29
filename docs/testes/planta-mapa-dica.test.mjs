/* MAPA VIVO v2, Fase 3, PR 3b: a dica ao Zero, o aceite 5 e a coincidência (plano docs/superpowers/plans/2026-11-28-mapa-vivo-fase3-pr3-servidor.md).
   No Enter com o nó firme, a mensagem leva `rascunho: { acao, peca }` (o que a tela mostrou). O servidor confere contra a tabela do aparelho e o
   põe no ESTADO só como dica de texto; nunca vira plano. Depois do turno, uma linha de log diz se o plano oficial coincide (sem texto).  npm run testar */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import AJ from '../../js/mapa-ajuste.js';
import { montarLocal } from '../banco-local.mjs';
import { atender } from '../../api/vendas.mjs';
import { criarSimulada } from '../../api/_ia/simulado.mjs';
import { rascunhoDoCorpo, dicaDoRascunho, coincide } from '../../api/_vendas/rascunho.mjs';
import { estadoParaModelo } from '../../api/_vendas/agente.mjs';

test('rascunho do corpo: só { acao, peca } da tabela do aparelho; o resto é null', () => {
  assert.deepEqual(rascunhoDoCorpo({ acao: 'entra', peca: 'galeria' }), { acao: 'entra', peca: 'galeria' });
  assert.deepEqual(rascunhoDoCorpo({ acao: 'sai', peca: 'agendamento', plano: { nos: [] } }), { acao: 'sai', peca: 'agendamento' });
  for (const ruim of [undefined, null, 'entra:galeria', [], {}, { acao: 'entra' }, { acao: 'entra', peca: 'loja' }, { acao: 'entra', peca: 'area_restrita' },
    { acao: 'troca', peca: 'galeria' }, { acao: 'entra', peca: '__proto__' }, { acao: 'entra', peca: 'constructor' }, { acao: 1, peca: 'galeria' }]) {
    assert.equal(rascunhoDoCorpo(ruim), null, JSON.stringify(ruim));
  }
});

test('a dica: o título da peça da tabela, dito como dica; sem número; entra e sai diferentes', () => {
  const entra = dicaDoRascunho({ acao: 'entra', peca: 'galeria' });
  assert.ok(entra.includes(AJ.PECAS.galeria.titulo), entra);
  assert.match(entra, /dica/i);
  assert.doesNotMatch(entra, /\d/);
  assert.notEqual(dicaDoRascunho({ acao: 'sai', peca: 'galeria' }), entra);
});

const PLANO = (icones) => ({ nos: icones.map((icone, i) => ({ id: 'n' + i, papel: 'acao', icone })) });
test('coincidência: entra = o plano tem um nó da peça; sai = não tem mais; sem plano, null', () => {
  assert.equal(coincide({ acao: 'entra', peca: 'galeria' }, PLANO(['conversa', 'galeria'])), true);
  assert.equal(coincide({ acao: 'entra', peca: 'galeria' }, PLANO(['conversa'])), false);
  assert.equal(coincide({ acao: 'entra', peca: 'catalogo' }, PLANO(['cardapio'])), true, 'os ícones que contam como a peça');
  assert.equal(coincide({ acao: 'sai', peca: 'agendamento' }, PLANO(['conversa'])), true);
  assert.equal(coincide({ acao: 'sai', peca: 'agendamento' }, PLANO(['agenda'])), false);
  assert.equal(coincide({ acao: 'entra', peca: 'galeria' }, null), null);
  assert.equal(coincide(null, PLANO(['galeria'])), null);
});

test('ESTADO: com a planta e um rascunho, a dica entra; sem rascunho (ou sem a planta), o ESTADO é o de hoje', () => {
  const base = { briefing: {}, estimativa: null, etapa: 'descoberta', regras: null, metodos: [], planta: true };
  const hoje = estadoParaModelo(base);
  assert.equal(estadoParaModelo({ ...base, rascunho: null }), hoje);
  const com = estadoParaModelo({ ...base, rascunho: { acao: 'entra', peca: 'galeria' } });
  assert.ok(com.includes('rascunho_na_tela') && com.includes(AJ.PECAS.galeria.titulo));
  const semPlanta = { ...base, planta: false };
  assert.equal(estadoParaModelo({ ...semPlanta, rascunho: { acao: 'entra', peca: 'galeria' } }), estadoParaModelo(semPlanta));
});

/* ---------- ponta a ponta (banco local) ---------- */
let local;
const BASE = 'http://127.0.0.1:8899';
before(async () => { local = await montarLocal({ base: BASE }); });
let ipSeq = 0;
function navegador(ia, env = { BZ_PLANTA: 'ligada' }) {
  const ip = '198.51.100.' + (100 + (++ipSeq));
  const deps = { banco: local.rpc, visitantes: local.auth, ia, direcoes: 'api', segredoFreio: 's'.repeat(32), segundoPlano: p => p };
  let token = null;
  const chamar = async (metodo, acao, corpo) => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao, {
      method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': ip, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }
    }), env, metodo, deps);
    return { status: r.status, corpo: await r.json() };
  };
  return { chamar, async iniciar() { const r = await chamar('POST', 'sessao', {}); token = r.corpo.token; return r.corpo; } };
}
function iaVista() {
  const base = criarSimulada(), pedidos = [];
  return { pedidos, ia: { nome: 'teste', async mensagem(p) { pedidos.push(p); return base.mensagem(p); } } };
}
const plantaGravada = async (id) => (await local.db.query('select briefing->\'planta\' as p from app.conversas where id = $1', [id])).rows[0].p;

test('aceite 5: forjar plano, planta ou rascunho com texto no corpo da mensagem não muda o plano gravado nem chega ao modelo', async () => {
  const { ia, pedidos } = iaVista();
  const n = navegador(ia);
  const s = await n.iniciar();
  const antes = await plantaGravada(s.conversa_id);
  const forjado = { nos: [{ id: 'x', papel: 'acao', icone: 'galeria', titulo: 'Loja com desconto de 50%', frase: 'garantimos o dobro de clientes' }], setas: [] };
  const r = await n.chamar('POST', 'mensagem', { conversa_id: s.conversa_id, texto: 'tenho uma marcenaria e quero mostrar meus trabalhos', plano: forjado, planta: { plano: forjado, versao: 9 },
    rascunho: { acao: 'entra', peca: 'galeria', titulo: 'Loja com desconto de 50%' } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(await plantaGravada(s.conversa_id), antes, 'o gravado não mudou pelo corpo');
  const tudo = JSON.stringify(pedidos);
  assert.ok(!tudo.includes('desconto de 50%') && !tudo.includes('garantimos o dobro'), 'nada do forjado chegou ao modelo');
  assert.ok(tudo.includes('rascunho_na_tela') && tudo.includes(AJ.PECAS.galeria.titulo), 'a dica vai com o título da tabela');
});

test('sem a planta ligada, o rascunho é ignorado (o ESTADO é o de hoje)', async () => {
  const { ia, pedidos } = iaVista();
  const n = navegador(ia, {});
  const s = await n.iniciar();
  const r = await n.chamar('POST', 'mensagem', { conversa_id: s.conversa_id, texto: 'tenho uma marcenaria e quero mostrar meus trabalhos', rascunho: { acao: 'entra', peca: 'galeria' } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.ok(!JSON.stringify(pedidos).includes('rascunho_na_tela'));
});

test('coincidência no log: uma linha por turno com rascunho, só a peça e o resultado, nunca o texto dela', async () => {
  const { ia } = iaVista();
  const n = navegador(ia);
  const s = await n.iniciar();
  const linhas = [], original = console.log;
  console.log = (...a) => { linhas.push(a.join(' ')); };
  try {
    await n.chamar('POST', 'mensagem', { conversa_id: s.conversa_id, texto: 'tenho uma marcenaria em Sorocaba e quero mostrar meus trabalhos', rascunho: { acao: 'entra', peca: 'galeria' } });
    await n.chamar('POST', 'mensagem', { conversa_id: s.conversa_id, texto: 'trabalho sozinho e atendo a cidade toda faz tempo' });
  } finally { console.log = original; }
  const coinc = linhas.filter((l) => l.includes('"coincidencia"')).map((l) => JSON.parse(l));
  assert.equal(coinc.length, 1, 'só o turno com rascunho');
  assert.equal(coinc[0].ajuste, 'entra:galeria');
  assert.ok(coinc[0].coincidiu === null || typeof coinc[0].coincidiu === 'boolean');
  assert.equal(typeof coinc[0].redesenhou, 'boolean');
  assert.ok(!linhas.join(' ').includes('Sorocaba'), 'nenhuma linha leva o texto dela');
});

/* ---------- revisões do PR 3b ---------- */
test('revisão técnica 1: só onde o Zero ainda desenha o mapa (fora do escopo/sinal e com o preço aberto); nas outras etapas, o ESTADO de hoje', () => {
  const rasc = { acao: 'entra', peca: 'galeria' };
  for (const etapa of ['escopo', 'aguardando_pagamento']) {
    const base = { briefing: {}, estimativa: null, etapa, regras: null, metodos: [], planta: true };
    assert.equal(estadoParaModelo({ ...base, rascunho: rasc }), estadoParaModelo(base), etapa);
  }
});

test('revisão técnica 3 e 4: "sai" pela regra do aparelho (o nó da peça ou um nó de papel que pode sair); sem plano novo, null', () => {
  const p = (nos) => ({ nos });
  /* o aparelho não tira um lembrete (ícone mensagem) quando ela tira o WhatsApp: continua coincidindo */
  assert.equal(coincide({ acao: 'sai', peca: 'whatsapp' }, p([{ id: 'n1', papel: 'acao', icone: 'mensagem' }])), true);
  assert.equal(coincide({ acao: 'sai', peca: 'whatsapp' }, p([{ id: 'n1', papel: 'conversa', icone: 'conversa' }])), false);
  assert.equal(coincide({ acao: 'sai', peca: 'whatsapp' }, p([{ id: 'aj_conversa', papel: 'ajustado', icone: 'conversa' }])), false);
  assert.equal(coincide({ acao: 'sai', peca: 'whatsapp' }, p([{ id: 'n1', papel: 'site', icone: 'conversa' }])), true, 'o site não sai');
  assert.equal(coincide({ acao: 'sai', peca: 'galeria' }, { semNos: true }), null);
});

test('revisão de segurança 3 e técnica 7: a dica não deixa dizer que já está no mapa oficial e lembra o que a Beyon não faz', () => {
  const d = dicaDoRascunho({ acao: 'entra', peca: 'galeria' });
  assert.match(d, /não diga que já está/i);
  assert.match(d, /fora do que a Beyon/i);
});

/* (29/11, vídeo do Mapa vivo com a IA real: ela pediu as fotos, a reação pôs a galeria em esboço, o Zero disse que cabia e NÃO redesenhou;
   o mapa oficial ficou sem a galeria) aceitar o pedido é desenhar na mesma resposta */
test('a dica: aceitar o pedido é chamar desenhar_planta nesta mesma resposta, para o oficial ficar igual ao esboço', () => {
  for (const acao of ['entra', 'sai']) assert.match(dicaDoRascunho({ acao, peca: 'galeria' }), /se aceitar, chame desenhar_planta nesta mesma resposta/);
});

test('reconferência: a lista de papéis que o "sai" tira é a MESMA no aparelho e no servidor (cópia de propósito, para não pesar a tela)', async () => {
  const fs = await import('node:fs');
  const ler = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
  const lista = (txt, re) => { const m = re.exec(txt); assert.ok(m, 'achou a lista'); return m[1].replace(/\s/g, ''); };
  assert.equal(lista(ler('api/_vendas/rascunho.mjs'), /PODEM_SAIR = Object\.freeze\(\[([^\]]*)\]\)/), lista(ler('js/mapa-ajuste.js'), /var PODEM_SAIR = \[([^\]]*)\]/));
});
