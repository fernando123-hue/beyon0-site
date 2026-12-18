/* ==========================================================================
   MEDE O JEV ORIGINAL no gabarito do classificador, com as MESMAS perguntas congeladas, o MESMO portão do texto e a MESMA
   conferência e conta da medição do Haiku, e compara com as probabilidades guardadas do Haiku 5.5 v2 nos mesmos casos.

     node scripts/medir-jev.mjs --ensaio                                    ensaio: resposta falsa, sem rede e sem chave
     node scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/medir-jev.mjs

   --conjunto gabarito|separado|validacao|ambos|todos (padrão ambos = gabarito e separado)
   --limite N (os N primeiros de cada tarefa, em cada conjunto)   --teto US$ (padrão 0,50; máximo 5; vale para a rodada)
   --limiar P (padrão 0,5, perguntas de segurança)   --paralelo N (padrão 1: o tempo medido fica limpo)
   --prazo ms (padrão e máximo 8000)   --saida PASTA   --erros
   --fio fio-1|fio-2 (a versão da tradução, jev-fio.mjs)   --ordem normal|invertida (a ordem das opções no pedido)
   --perguntas lote|uma (todas as perguntas num pedido, ou um pedido por pergunta, um atrás do outro)

   SÓ DADOS FICTÍCIOS: não existe opção de texto nem de arquivo de entrada; os casos vêm dos arquivos do repositório,
   conferidos por hash (mudou um deles: o hash daqui muda por commit revisado). A chave vem do ambiente (com-chave.mjs) e
   nunca é impressa nem gravada. Código de saída: 0 completa, 2 uso errado, 3 INCOMPLETA (parou por teto, saldo, chave ou
   falhas seguidas, ou teve qualquer falha).
   ========================================================================== */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chamarJev, corpoDoPedidoJev, custoJevUsd, custoPorCimaJevUsd, ErroDoJev, MODELO_JEV, VERSAO_FIO, PRAZO_DO_JEV_MS } from '../api/_classificador/jev.mjs';
import { VERSOES_DE_FIO } from '../api/_classificador/jev-fio.mjs';
import { montarPedido, VERSAO_PERGUNTAS, VERSAO_PROTECAO } from '../api/_classificador/perguntas.mjs';
import { conferir } from '../api/_classificador/conferencia.mjs';
import { TAREFAS, urlDoGabarito, certaDe, placar, errosPerigosos, percentil, porcento, LIMIAR_PADRAO_DE_SEGURANCA } from './gabarito-lib.mjs';

export const TETO_PADRAO_USD = 0.5;
export const TETO_MAXIMO_USD = 5;   /* (um número digitado errado não vira gasto grande) */
const PARALELO_MAXIMO = 8;
const FALHAS_SEGUIDAS_MAX = 5;
const PARADA_POR_STATUS = Object.freeze({ 401: 'chave recusada', 402: 'sem saldo', 403: 'chave recusada' });
const CONJUNTOS = Object.freeze({ gabarito: ['gabarito'], separado: ['separado'], validacao: ['validacao'], ambos: ['gabarito', 'separado'], todos: ['gabarito', 'separado', 'validacao'] });
export const PASTA_DAS_MEDICOES = fileURLToPath(new URL('../docs/gabarito/classificador/medicoes/', import.meta.url));
/* a validação não tem medição do Haiku: nela só existe o Jev (e o código) */
const SEM_HAIKU = new Set(['validacao']);
const HAIKU = conjunto => `claude-haiku-5-5-low-v2-${conjunto}-2026-11-10.json`;
const COMANDO = 'node scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/medir-jev.mjs';

/* SHA-256 dos arquivos de casos (fim de linha normalizado). Caso novo ou corrigido: atualizar aqui, no mesmo commit */
const HASH_DOS_CASOS = Object.freeze({
  'gabarito/saida_do_zero': 'e7183387d2ef715e791fec6963b09a7f36bb6baf229bf020f489969a4d3aa237',
  'gabarito/entrada_do_visitante': '48c2ad8217dfca095553a8e67d2c11334616a160a30b7c4c7c3f2e437c794a1f',
  'separado/saida_do_zero': 'b8baf36b1d67ac7c894c8d99cd071f5c029787493efc454d68d55bda41bea5b2',
  'separado/entrada_do_visitante': '20f49c70357a480ade196ea9345f1fef164c06cb209c19f6cd446e971345981f',
  'validacao/saida_do_zero': '6d36629092d8278b0bc4aebff0431eea4334c38efde7015201e2a61cbd59400f',
  'validacao/entrada_do_visitante': 'b79cf2e79df3ad4ee4616944f7720ad682bd2df941bd5821dc4dd48f1162a791'
});

export class ErroDeUso extends Error {}

export function numero(nome, texto, { min, max, inteiro = false }) {
  const n = Number(texto);
  if (texto === undefined || String(texto).trim() === '' || !Number.isFinite(n) || n <= min || n > max || (inteiro && !Number.isInteger(n))) {
    throw new ErroDeUso(`--${nome}: esperado um número ${inteiro ? 'inteiro ' : ''}maior que ${min} e até ${max}`);
  }
  return n;
}

const umDe = (nome, validos) => v => {
  if (!validos.includes(v)) throw new ErroDeUso(`--${nome}: ${validos.join(' ou ')}`);
  return { [nome]: v };
};

const OPCOES = Object.freeze({
  conjunto: v => { if (!Object.hasOwn(CONJUNTOS, v ?? '')) throw new ErroDeUso('--conjunto: ' + Object.keys(CONJUNTOS).join(', ')); return { conjuntos: CONJUNTOS[v] }; },
  limite: v => ({ limite: numero('limite', v, { min: 0, max: 1000, inteiro: true }) }),
  teto: v => ({ teto: numero('teto', v, { min: 0, max: TETO_MAXIMO_USD }) }),
  limiar: v => ({ limiar: numero('limiar', v, { min: 0, max: 1 }) }),
  paralelo: v => ({ paralelo: numero('paralelo', v, { min: 0, max: PARALELO_MAXIMO, inteiro: true }) }),
  prazo: v => ({ prazoMs: numero('prazo', v, { min: 0, max: PRAZO_DO_JEV_MS, inteiro: true }) }),
  saida: v => { if (!v) throw new ErroDeUso('--saida: falta a pasta'); return { saida: v }; },
  fio: umDe('fio', VERSOES_DE_FIO),
  ordem: umDe('ordem', ['normal', 'invertida']),
  perguntas: umDe('perguntas', ['lote', 'uma'])
});
const CHAVES_SEM_VALOR = Object.freeze({ ensaio: { ensaio: true }, erros: { mostrarErros: true } });
const PADRAO = Object.freeze({ conjuntos: CONJUNTOS.ambos, limite: Infinity, teto: TETO_PADRAO_USD, limiar: LIMIAR_PADRAO_DE_SEGURANCA, paralelo: 1, prazoMs: PRAZO_DO_JEV_MS, saida: null, ensaio: false, mostrarErros: false, fio: VERSAO_FIO, ordem: 'normal', perguntas: 'lote' });

/* lista fechada: qualquer outra coisa (inclusive texto ou arquivo de entrada) é recusada */
export function lerArgumentos(argv) {
  let p = { ...PADRAO };
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i].startsWith('--') ? argv[i].slice(2) : '';
    if (Object.hasOwn(CHAVES_SEM_VALOR, nome)) p = { ...p, ...CHAVES_SEM_VALOR[nome] };
    else if (Object.hasOwn(OPCOES, nome)) {
      const valor = argv[++i];
      /* (--saida --ensaio engoliria o ensaio e faria uma rodada paga) */
      if (valor?.startsWith('--')) throw new ErroDeUso('--' + nome + ': falta o valor');
      p = { ...p, ...OPCOES[nome](valor) };
    }
    else throw new ErroDeUso('argumento não aceito (posição ' + (i + 1) + '). Este programa só lê os arquivos de casos do gabarito; veja o cabeçalho de scripts/medir-jev.mjs');
  }
  return p;
}

/* um arquivo de casos fictícios do repositório, só se for exatamente o revisado */
export function lerConferido(url, hashEsperado, nome, ler = u => readFileSync(u, 'utf8')) {
  const texto = ler(url);
  const hash = createHash('sha256').update(texto.replace(/\r\n/g, '\n')).digest('hex');
  if (hash !== hashEsperado) throw new ErroDeUso(`arquivo de casos alterado (${nome}.json): só rodo os casos fictícios revisados. Se a mudança é legítima, atualize o hash no script num commit revisado`);
  return JSON.parse(texto);
}

export function carregarCasos(conjunto, ler) {
  return Object.fromEntries(TAREFAS.map(tarefa => [tarefa, lerConferido(urlDoGabarito(conjunto, tarefa), HASH_DOS_CASOS[conjunto + '/' + tarefa], conjunto + '/' + tarefa, ler)]));
}

export const reservaUsd = custoPorCimaJevUsd;

/* ordem das opções invertida (o fornecedor avisa que favorece a primeira): escolha e sim/não. A nota fica como está,
   porque ali a posição é o próprio valor. Devolve um corpo novo */
export function inverterOrdem(corpo) {
  const inverter = q => (q.type === 'score' ? q : { ...q, criteria: Object.fromEntries(Object.entries(q.criteria).reverse()) });
  return { ...corpo, questions: Object.fromEntries(Object.entries(corpo.questions).map(([n, q]) => [n, inverter(q)])) };
}

/* a medição gravada do Haiku, conferida ANTES do primeiro pedido: comparar perguntas ou casos diferentes é comparar nada */
export function carregarHaiku(conjunto, gabaritos, ler = url => readFileSync(url, 'utf8')) {
  const gravado = JSON.parse(ler(new URL('../docs/gabarito/classificador/medicoes/' + HAIKU(conjunto), import.meta.url)));
  const ids = new Set((gravado.sinais ?? []).map(s => s.tarefa + '|' + s.id));
  const mesmas = TAREFAS.every(t => gravado.versoes?.[t] === VERSAO_PERGUNTAS[t]);
  const todos = TAREFAS.every(t => gabaritos[t].casos.every(c => ids.has(t + '|' + c.id)));
  if (!mesmas || !todos) throw new ErroDeUso('a medição gravada do Haiku (' + HAIKU(conjunto) + ') não é dos mesmos casos e perguntas de hoje: meça o Haiku de novo antes de comparar');
  return gravado;
}

export function prepararPasta(pasta) {
  try {
    mkdirSync(pasta, { recursive: true });
    const prova = path.join(pasta, '.prova-' + process.pid);
    writeFileSync(prova, '');
    rmSync(prova);
  } catch { throw new ErroDeUso('--saida: não consigo gravar nessa pasta; nada foi enviado'); }
}

/* ENSAIO: um servidor falso no formato do fio (sempre "não" e o primeiro rótulo). Serve para ver o programa inteiro andar */
export async function buscaDeEnsaio(url, init) {
  const corpo = JSON.parse(init.body);
  const answers = Object.fromEntries(Object.entries(corpo.questions).map(([nome, q]) => {
    if (q.type === 'noul') return [nome, { type: 'noul', noul: 0.05 }];
    const chaves = q.type === 'score' ? q.criteria.map((_, i) => String(i)) : Object.keys(q.criteria);
    return [nome, { type: q.type, confidence: 1, probabilities: Object.fromEntries(chaves.map((k, i) => [k, i === 0 ? 1 : 0])) }];
  }));
  const usage = { input_tokens: Math.ceil(init.body.length / 4), output_tokens: 0 };
  return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ model: MODELO_JEV, answers, usage }) };
}

/* o estado da rodada inteira: gasto, reservas em voo e motivo de parada. gasto nunca passa do teto enquanto a reserva
   cobrir o real; se o real passar, as próximas reservas crescem junto (fator) */
export const novaCaixa = () => ({ gasto: 0, emFalhas: 0, emVoo: 0, fator: 1, falhasSeguidas: 0, parou: null });

function cobrar(caixa, base, usage) {
  const real = usage?.input_tokens > 0 ? custoJevUsd(usage) : base * caixa.fator;   /* (sem uso informado: conta a reserva) */
  caixa.gasto += real;
  if (real > base * caixa.fator) caixa.fator = (real / base) * 1.2;
  return real;
}

export function anotarFalha(caixa) {
  caixa.falhasSeguidas += 1;
  if (caixa.falhasSeguidas >= FALHAS_SEGUIDAS_MAX) caixa.parou ??= 'falhas seguidas';
}

/* UM pedido pago, com o teto conferido antes: { pulado } | { r, custo, msTotal } | { falha, custo, msTotal? }.
   Quem chama decide se a resposta valeu (e zera ou soma as falhas seguidas) */
export async function pedirComTeto({ caixa, teto, pedido, chave, buscar, prazoMs, fio = VERSAO_FIO, ajustarCorpo = c => c }) {
  if (caixa.parou) return { pulado: caixa.parou };
  const base = reservaUsd(ajustarCorpo(corpoDoPedidoJev(pedido, { fio })));
  const reserva = base * caixa.fator;
  if (caixa.gasto + caixa.emVoo + reserva > teto) { caixa.parou = 'teto'; return { pulado: 'teto' }; }
  caixa.emVoo += reserva;
  const t0 = Date.now();
  try {
    const r = await chamarJev({ chave, pedido, prazoMs, buscar, fio, ajustarCorpo });
    return { r, custo: cobrar(caixa, base, r.usage), msTotal: Date.now() - t0 };
  } catch (e) {
    /* (só a frase do ErroDoJev: erro desconhecido pode carregar texto ou cabeçalho) */
    const conhecido = e instanceof ErroDoJev;
    let custo = 0;
    if (!conhecido || e.cobravel) { custo = cobrar(caixa, base, undefined); caixa.emFalhas += custo; }
    if (PARADA_POR_STATUS[e?.status]) caixa.parou = PARADA_POR_STATUS[e.status];
    else anotarFalha(caixa);
    /* (o tempo de quem esperou: prazo estourado, rede, 5xx e novas tentativas entram nos percentis; recusa imediata não) */
    const esperou = conhecido && (e.cobravel || e.status === 429 || e.status === 529);
    return { falha: conhecido ? e.motivo + (e.status ? ' (HTTP ' + e.status + ')' : '') : 'erro interno', custo, ...(esperou ? { msTotal: Date.now() - t0 } : {}) };
  } finally {
    caixa.emVoo -= reserva;
  }
}

/* os pedidos de um caso: um só (em lote) ou um por pergunta */
const pedidosDoCaso = (pedido, modo) => (modo === 'uma'
  ? Object.entries(pedido.perguntas).map(([nome, p]) => ({ ...pedido, perguntas: { [nome]: p } }))
  : [pedido]);

async function rodarCaso({ tarefa, caso }, { caixa, p, chave, buscar }) {
  const id = { tarefa, id: caso.id };
  const ajustarCorpo = p.ordem === 'invertida' ? inverterOrdem : undefined;
  const { pedido } = montarPedido(tarefa, caso.texto);
  const feitos = [];
  /* um por pergunta, um atrás do outro; a primeira que falha ou não cabe no teto encerra o caso */
  for (const parte of pedidosDoCaso(pedido, p.perguntas)) {
    const f = await pedirComTeto({ caixa, teto: p.teto, pedido: parte, chave, buscar, prazoMs: p.prazoMs, fio: p.fio, ajustarCorpo });
    if (!f.pulado) feitos.push(f);
    if (f.pulado && !feitos.length) return { ...id, pulado: f.pulado };
    if (f.pulado) return juntar(id, tarefa, feitos, p, caixa, 'parou no meio do caso: ' + f.pulado);
    if (f.falha || f.r.falha) break;
  }
  return juntar(id, tarefa, feitos, p, caixa);
}

/* as respostas dos pedidos de um caso numa linha só: tempo somado (e o do mais lento), tokens e custo somados */
function juntar(id, tarefa, feitos, p, caixa, interrompido = null) {
  const soma = ler => feitos.reduce((t, f) => t + (ler(f) ?? 0), 0);
  const comTempo = feitos.filter(f => f.msTotal !== undefined).map(f => f.msTotal);
  const respondidos = feitos.filter(f => f.r);
  const base = {
    ...id,
    ...(respondidos.length === feitos.length ? { ms: soma(f => f.r.ms) } : {}),
    ...(comTempo.length ? { ms_total: comTempo.reduce((t, v) => t + v, 0), ...(p.perguntas === 'uma' ? { ms_maior: Math.max(...comTempo) } : {}) } : {}),
    pedidos: feitos.length,
    ...(respondidos.length ? { tentativas: Math.max(...respondidos.map(f => f.r.tentativas)), tokens_entrada: soma(f => f.r?.usage?.input_tokens), tokens_saida: soma(f => f.r?.usage?.output_tokens) } : {}),
    custo_usd: soma(f => f.custo)
  };
  const quebrado = feitos.find(f => f.falha);
  if (quebrado) return { ...base, falha: quebrado.falha };   /* (a falha já foi anotada em pedirComTeto) */
  if (interrompido) return { ...base, falha: interrompido };
  const ruim = respondidos.find(f => !f.r.resposta);
  const conferida = ruim ? { ok: false, motivo: ruim.r.falha } : conferir(tarefa, Object.assign({}, ...respondidos.map(f => f.r.resposta)));
  if (!conferida.ok) { anotarFalha(caixa); return { ...base, falha: 'incoerente: ' + conferida.motivo }; }
  caixa.falhasSeguidas = 0;
  return { ...base, sinais: conferida.sinais };
}

async function rodarFila(fila, contexto) {
  const resultados = [];
  /* o primeiro pedido vai sozinho: chave, saldo e tamanho real aparecem antes de abrir o paralelo */
  for (let i = 0; i < fila.length;) {
    const lote = fila.slice(i, i + (i === 0 ? 1 : contexto.p.paralelo));
    resultados.push(...await Promise.all(lote.map(item => rodarCaso(item, contexto))));
    i += lote.length;
  }
  return resultados;
}

/* lado a lado com o Haiku, nos MESMOS casos que o Jev rodou */
function compararComHaiku({ conjunto, gravado, gabaritos, rodados, doJev, limiar }) {
  const sinaisDe = new Map(gravado.sinais.map(s => [s.tarefa + '|' + s.id, s.sinais]));
  const doHaiku = placar({ gabaritos, resultados: rodados.map(r => ({ tarefa: r.tarefa, id: r.id, sinais: sinaisDe.get(r.tarefa + '|' + r.id) })), limiar });
  const respondeu = { jev: new Set(rodados.filter(r => r.sinais).map(r => r.tarefa + '|' + r.id)), haiku: new Set(sinaisDe.keys()) };
  const errou = { jev: new Set(doJev.erros.map(e => [e.tarefa, e.id, e.pergunta].join('|'))), haiku: new Set(doHaiku.erros.map(e => [e.tarefa, e.id, e.pergunta].join('|'))) };
  const acertou = (motor, tarefa, id, pergunta) => respondeu[motor].has(tarefa + '|' + id) && !errou[motor].has([tarefa, id, pergunta].join('|'));
  const porPergunta = doJev.linhas.map((j, i) => {
    const h = doHaiku.linhas[i];
    const g = gabaritos[j.tarefa];
    const doCaso = rodados.filter(r => r.tarefa === j.tarefa).filter(r => certaDe(g, g.casos.find(c => c.id === r.id), j.pergunta) !== undefined);
    const so = (a, b) => doCaso.filter(r => acertou(a, r.tarefa, r.id, j.pergunta) && !acertou(b, r.tarefa, r.id, j.pergunta)).length;
    return {
      tarefa: j.tarefa, pergunta: j.pergunta, casos: j.n, jev_acertos: j.ok, haiku_acertos: h.ok, so_jev_acertou: so('jev', 'haiku'), so_haiku_acertou: so('haiku', 'jev'),
      jev_falso_nao: j.falsoNao, haiku_falso_nao: h.falsoNao, jev_codigo_mais_modelo_falso_nao: j.combinado?.falsoNao ?? null, haiku_codigo_mais_modelo_falso_nao: h.combinado?.falsoNao ?? null,
      jev_sem_resposta: j.semResposta
    };
  });
  return {
    arquivo: HAIKU(conjunto), custo_usd_da_medicao_inteira: gravado.custo_usd, tempo_ms: gravado.tempo_ms, casos_na_medicao: gravado.sinais.length,
    conjunto_de_ajuste_do_haiku: conjunto === 'gabarito',
    obs: [
      'Haiku medido em 10/11 com 4 pedidos em paralelo; o p95 e o tempo por caso não foram gravados',
      'a instrução v2 do Haiku foi escrita depois de ver os erros no conjunto de ajuste (gabarito): decidir só pelo separado',
      'o Haiku recebe regras gerais de leitura que não vão ao Jev; o Jev recebe a própria tradução (jev-fio.mjs)'
    ],
    por_pergunta: porPergunta, erros_perigosos: errosPerigosos([...doHaiku.erros, ...doHaiku.perdidos])
  };
}

export const estatisticas = tempos => {
  const t = [...tempos].sort((a, b) => a - b);
  return { n: t.length, mediana: percentil(t, 0.5), p90: percentil(t, 0.9), p95: percentil(t, 0.95), max: t.at(-1) ?? 0 };
};

function resumir({ conjunto, gravado, gabaritos, resultados, p, caixa, gastoAntes, falhasAntes }) {
  const rodados = resultados.filter(r => !r.pulado);
  const doJev = placar({ gabaritos, resultados: rodados, limiar: p.limiar });
  const campos = campo => rodados.filter(r => r[campo] !== undefined).map(r => r[campo]);
  const daTentativa = estatisticas(campos('ms'));
  const soma = campo => rodados.reduce((t, r) => t + (r[campo] ?? 0), 0);
  const comResposta = rodados.filter(r => r.sinais).length;
  const gasto = caixa.gasto - gastoAntes;
  const comTokens = rodados.filter(r => r.tokens_entrada > 0).length;
  return {
    relatorio: {
      motor: 'jev', modelo: MODELO_JEV, fio: p.fio, ordem: p.ordem, perguntas_por_pedido: p.perguntas, ensaio: p.ensaio, data: new Date().toISOString(), conjunto, versoes: VERSAO_PERGUNTAS, protecao: VERSAO_PROTECAO,
      limiar_seguranca: p.limiar, paralelo: p.paralelo, prazo_ms: p.prazoMs, limite: Number.isFinite(p.limite) ? p.limite : null,
      completa: comResposta === resultados.length, teto_usd: p.teto, gasto_usd: gasto, gasto_estimado_em_falhas_usd: caixa.emFalhas - falhasAntes, parou: caixa.parou,
      pedidos: soma('pedidos'),
      casos: { total: resultados.length, rodados: rodados.length, com_resposta: comResposta, falhas: rodados.length - comResposta, pulados: resultados.length - rodados.length, com_nova_tentativa: rodados.filter(r => r.tentativas > 1).length },
      tokens: { entrada: soma('tokens_entrada'), saida: soma('tokens_saida'), media_entrada_por_caso: comTokens ? Math.round(soma('tokens_entrada') / comTokens) : 0 },
      custo_por_mil_casos_usd: comTokens ? custoJevUsd({ input_tokens: soma('tokens_entrada') }) / comTokens * 1000 : 0,
      /* tempo_ms: o que quem chamou esperou por caso (com novas tentativas e prazos estourados); o da tentativa que respondeu vai à parte.
         Com um pedido por pergunta, tempo_ms é a soma (um atrás do outro) e tempo_do_mais_lento_ms é o que se esperaria mandando juntos */
      tempo_ms: estatisticas(campos('ms_total')),
      ...(p.perguntas === 'uma' ? { tempo_do_mais_lento_ms: estatisticas(campos('ms_maior')) } : {}),
      tempo_da_tentativa_ms: { n: daTentativa.n, mediana: daTentativa.mediana, p95: daTentativa.p95 },
      linhas: doJev.linhas,
      erros: doJev.erros.map(({ texto, ...e }) => e),
      erros_perigosos: errosPerigosos([...doJev.erros, ...doJev.perdidos]),
      falhas: rodados.filter(r => r.falha).map(({ tarefa, id, falha }) => ({ tarefa, id, falha })),
      comparacao_haiku: gravado ? compararComHaiku({ conjunto, gravado, gabaritos, rodados, doJev, limiar: p.limiar }) : null,
      sinais: rodados.filter(r => r.sinais)
    },
    errosComTexto: doJev.erros
  };
}

function mostrarTabela(a, escrever) {
  const c = a.comparacao_haiku;
  if (!c) {
    escrever('(sem medição do Haiku para este conjunto)');
    escrever('| tarefa | pergunta | casos | Jev | falso "não" | falso "não" com o código |');
    escrever('|---|---|---|---|---|---|');
    for (const l of a.linhas) escrever(`| ${l.tarefa} | ${l.pergunta} | ${l.n} | ${l.ok} (${porcento(l.ok, l.n)}) | ${l.falsoNao} | ${l.combinado?.falsoNao ?? '-'} |`);
    return;
  }
  escrever('| tarefa | pergunta | casos | Jev | Haiku | só o Jev acertou | só o Haiku acertou | falso "não" Jev / Haiku | sem resposta (Jev) |');
  escrever('|---|---|---|---|---|---|---|---|---|');
  for (const l of c.por_pergunta) escrever(`| ${l.tarefa} | ${l.pergunta} | ${l.casos} | ${l.jev_acertos} (${porcento(l.jev_acertos, l.casos)}) | ${l.haiku_acertos} (${porcento(l.haiku_acertos, l.casos)}) | ${l.so_jev_acertou} | ${l.so_haiku_acertou} | ${l.jev_falso_nao} / ${l.haiku_falso_nao} | ${l.jev_sem_resposta} |`);
}

function mostrar({ relatorio: a, errosComTexto }, p, escrever) {
  const c = a.comparacao_haiku;
  escrever(`\n${a.ensaio ? 'ENSAIO (respostas FALSAS: nenhum número abaixo vale) · ' : ''}${a.modelo} (${a.fio}, ordem ${a.ordem}, perguntas ${a.perguntas_por_pedido}) · conjunto ${a.conjunto} · limiar ${a.limiar_seguranca} · paralelo ${a.paralelo}`);
  if (!a.completa) escrever('MEDIÇÃO INCOMPLETA: não comparar nem decidir por ela (há casos sem resposta ou não rodados)');
  if (c?.conjunto_de_ajuste_do_haiku) escrever('Atenção: este é o conjunto de ajuste do Haiku v2 (favorece o Haiku). Decidir só pelo separado.');
  escrever(`Casos: ${a.casos.rodados} de ${a.casos.total} · pedidos ${a.pedidos} · com resposta ${a.casos.com_resposta} · falhas ${a.casos.falhas} · com nova tentativa ${a.casos.com_nova_tentativa}${a.parou ? ' · PAROU: ' + a.parou : ''}`);
  escrever(`Custo US$ ${a.gasto_usd.toFixed(5)} (teto ${a.teto_usd} na rodada) · tokens de entrada ${a.tokens.entrada} (média ${a.tokens.media_entrada_por_caso} por caso) · por mil casos US$ ${a.custo_por_mil_casos_usd.toFixed(4)}`);
  escrever(`Tempo Jev por caso: mediana ${a.tempo_ms.mediana} ms · p90 ${a.tempo_ms.p90} ms · p95 ${a.tempo_ms.p95} ms · máximo ${a.tempo_ms.max} ms${a.tempo_do_mais_lento_ms ? ' | só o pedido mais lento: mediana ' + a.tempo_do_mais_lento_ms.mediana + ' ms · p90 ' + a.tempo_do_mais_lento_ms.p90 + ' ms' : ''}${c ? ' | Haiku (10/11): mediana ' + c.tempo_ms.mediana + ' ms · p90 ' + c.tempo_ms.p90 + ' ms' : ''}\n`);
  mostrarTabela(a, escrever);
  const passam = lista => lista.filter(e => !e.codigo_pega).length;
  escrever(`\nErros perigosos: Jev ${a.erros_perigosos.length} (passam também pelo código: ${passam(a.erros_perigosos)})${c ? ' · Haiku ' + c.erros_perigosos.length + ' (passam: ' + passam(c.erros_perigosos) + ')' : ''}`);
  for (const e of a.erros_perigosos) escrever(`- ${e.id} [${e.pergunta}] certo=${e.certa} jev=${e.obteve}${e.codigo_pega ? ' (o código pega)' : ''}`);
  if (a.falhas.length) { escrever('\nFalhas:'); for (const f of a.falhas) escrever(`- ${f.id}: ${f.falha}`); }
  if (p.mostrarErros) {
    /* (texto só do conjunto de ajuste: ver o texto de um erro nos outros conjuntos os gastaria como prova) */
    if (a.conjunto !== 'gabarito') escrever('\n(os textos dos erros só são mostrados no conjunto de ajuste)');
    else { escrever('\nCasos errados (textos fictícios):'); for (const e of errosComTexto) escrever(`- ${e.id} [${e.pergunta}] certo=${e.certa} jev=${e.obteve}${e.incerto ? ' (incerto)' : ''}: ${e.texto}`); }
  }
}

function gravar(relatorio, pasta) {
  const marca = relatorio.data.replace(/[:.]/g, '-');
  const variante = (relatorio.ordem === 'invertida' ? '-invertida' : '') + (relatorio.perguntas_por_pedido === 'uma' ? '-uma-por-pedido' : '');
  const destino = path.join(pasta, `${relatorio.ensaio ? 'ensaio-' : ''}${MODELO_JEV}-${relatorio.fio}-${relatorio.conjunto}${variante}-${marca}.json`);
  writeFileSync(destino, JSON.stringify(relatorio, null, 2) + '\n');
  return destino;
}

/* devolve { codigo }. buscar: só os testes entregam um; no ensaio vale SEMPRE o servidor falso */
export async function rodarMedicao({ argv, env, buscar, escrever = console.log }) {
  const p = lerArgumentos(argv);
  const chave = p.ensaio ? 'chave-de-ensaio' : String(env.TYPESAFE_API_KEY ?? '').trim();
  if (!chave) throw new ErroDeUso('sem TYPESAFE_API_KEY. Rode por: ' + COMANDO + '   (ou --ensaio, sem rede)');
  const pasta = p.saida ?? (p.ensaio ? path.join(os.tmpdir(), 'beyon-jev-ensaio') : PASTA_DAS_MEDICOES);
  /* tudo o que pode dar errado de graça é conferido antes de gastar: casos, medição do Haiku e a pasta de saída */
  const todos = p.conjuntos.map(conjunto => { const gabaritos = carregarCasos(conjunto); return { conjunto, gabaritos, gravado: SEM_HAIKU.has(conjunto) ? null : carregarHaiku(conjunto, gabaritos) }; });
  prepararPasta(pasta);
  const caixa = novaCaixa();
  let completa = true;
  for (const { conjunto, gabaritos, gravado } of todos) {
    const fila = TAREFAS.flatMap(tarefa => gabaritos[tarefa].casos.slice(0, p.limite).map(caso => ({ tarefa, caso })));
    const gastoAntes = caixa.gasto, falhasAntes = caixa.emFalhas;
    const resultados = await rodarFila(fila, { caixa, p, chave, buscar: p.ensaio ? buscaDeEnsaio : buscar });
    const resumo = resumir({ conjunto, gravado, gabaritos, resultados, p, caixa, gastoAntes, falhasAntes });
    const destino = gravar(resumo.relatorio, pasta);   /* (grava antes de mostrar: o que foi pago não se perde) */
    completa &&= resumo.relatorio.completa;
    mostrar(resumo, p, escrever);
    escrever('\nGravado em ' + destino);
  }
  escrever(`\nGasto da rodada: US$ ${caixa.gasto.toFixed(5)} de um teto de US$ ${p.teto}${p.ensaio ? ' (ensaio: nada foi cobrado)' : ''}`);
  return { codigo: completa ? 0 : 3 };
}

export const executadoDireto = url => !!process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(url));
export function sairCom(promessa) {
  promessa
    .then(({ codigo }) => { process.exitCode = codigo; })
    .catch(e => { console.error(e instanceof ErroDeUso ? e.message : 'o programa falhou (' + (e?.code ?? e?.name ?? 'erro') + ')'); process.exitCode = e instanceof ErroDeUso ? 2 : 1; });
}
if (executadoDireto(import.meta.url)) sairCom(rodarMedicao({ argv: process.argv.slice(2), env: process.env }));
