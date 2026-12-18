/* ==========================================================================
   O MOTOR DO JEV ORIGINAL (TypeSafe, POST /v1/systemone). DESLIGADO por padrão.
   Só a sombra (sombra.mjs) o liga, em segundo plano, depois da resposta ao visitante;
   fora dela, só a medição fora da linha (scripts/medir-jev.mjs) e os testes o importam.
   • Mesma porta dos outros motores: { nome, chamar(pedido) } de sinalizar()
     (index.mjs). Ele só dá SINAL: as regras são a base, a política só
     acrescenta cuidado e nenhum modelo escolhe formato, preço ou desconto.
   • O texto só sai depois do portão (montarPedido: redigir, corte, marcadores).
   • No site, jevDoAmbiente() só devolve motor com BZ_JEV=ligado E a chave
     TYPESAFE_API_KEY. Antes de ligar com dado real: docs/jev/PLANO-DE-TESTES.md
     (privacidade e registro LGPD).
   • Erros nunca carregam a chave, o texto, o corpo da resposta nem a causa
     original (a API devolve o que recebeu no 422, e o fetch cita o cabeçalho).
   • Sem SDK: fetch.
   ========================================================================== */
import { PRAZO_EM_LINHA_MS } from './index.mjs';
import { DADO } from './perguntas.mjs';
import { traducaoDe } from './jev-fio.mjs';

export const MODELO_JEV = 'jev-1.16.0';   /* (versão fixa, nunca apelido: calibração não sobrevive a troca de modelo) */
export const ENDERECO_JEV = 'https://api.typesafe.ai/v1/systemone';
export const PRECO_JEV_USD_POR_MILHAO_ENTRADA = 0.042;   /* a saída é grátis */
/* a versão da TRADUÇÃO para o fio em uso (jev-fio.mjs). O teste fixa o hash do corpo: mudou, suba e meça de novo */
export const VERSAO_FIO = 'fio-2';
export const PRAZO_DO_JEV_MS = 8000;   /* o prazo TOTAL, com as novas tentativas; o mesmo teto de sinalizar() */
const TENTATIVAS = 3;
const ESPERA_BASE_MS = 500;
const RESPOSTA_MAX = 64 * 1024;
/* o valor "por cima" conta 1 token por byte do state e da pergunta, MAIS esta folga, para CADA pergunta */
const FOLGA_DE_TOKENS_POR_PERGUNTA = 512;

const CHAVE_DO_STATE = Object.freeze({ saida_do_zero: 'resposta', entrada_do_visitante: 'mensagem' });
const TIPO_NO_FIO = Object.freeze({ sim_ou_nao: 'noul', escolha: 'choice', nota: 'score' });
const MOTIVOS = Object.freeze({ 400: 'pedido recusado', 401: 'chave recusada', 402: 'sem saldo', 403: 'acesso negado', 413: 'pedido grande demais', 415: 'formato recusado', 422: 'pedido inválido', 429: 'limite de taxa', 529: 'serviço sobrecarregado' });
const COM_NOVA_TENTATIVA = new Set([429, 529]);

/* motivo: sempre uma frase NOSSA; cobravel: o provedor pode ter cobrado (quem mede conta a reserva) */
export class ErroDoJev extends Error {
  constructor(motivo, { status = null, cobravel = false } = {}) {
    super('jev: ' + motivo + (status ? ' (HTTP ' + status + ')' : ''));
    this.name = 'ErroDoJev';
    this.motivo = motivo;
    this.status = status;
    this.cobravel = cobravel;
  }
}

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const probabilidade = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

export function custoJevUsd(usage) {
  const entrada = Number(usage?.input_tokens);
  return Number.isFinite(entrada) && entrada > 0 ? entrada * PRECO_JEV_USD_POR_MILHAO_ENTRADA / 1e6 : 0;
}

/* o quanto um pedido pode custar, por cima de propósito: para o teto contar antes de enviar e quando o uso não vem */
export function custoPorCimaJevUsd(corpo) {
  const bytes = v => new TextEncoder().encode(JSON.stringify(v)).length;
  const tokens = Object.values(corpo.questions).reduce((t, q) => t + bytes(corpo.state) + bytes(q) + FOLGA_DE_TOKENS_POR_PERGUNTA, 0);
  return custoJevUsd({ input_tokens: tokens });
}

/* t = o que esta versão da tradução escreve de outro jeito nesta pergunta; o aviso de que o texto é dado fica sempre no fim */
function perguntaNoFio(p, t = {}) {
  const base = { type: TIPO_NO_FIO[p.tipo], instructions: t.instrucoes ? t.instrucoes + ' ' + DADO : p.instrucoes };
  if (p.tipo === 'sim_ou_nao') return { ...base, criteria: { true: t.se_sim ?? p.se_sim, false: t.se_nao ?? p.se_nao } };
  if (p.tipo === 'escolha') return { ...base, criteria: { ...(t.opcoes ?? p.opcoes) } };
  return { ...base, criteria: [...(t.niveis ?? p.rotulos.map(r => 'nota ' + r))] };
}

/* pedido = montarPedido(...).pedido; todas as perguntas da tarefa vão numa chamada só */
export function corpoDoPedidoJev(pedido, { fio = VERSAO_FIO } = {}) {
  const traducao = traducaoDe(fio);
  if (!traducao) throw new ErroDoJev('tradução desconhecida');
  const chave = CHAVE_DO_STATE[pedido?.tarefa];
  if (!chave || typeof pedido.texto !== 'string' || !pedido.texto.startsWith('<<<DADO>>>') || !pedido.texto.endsWith('<<<FIM>>>')) throw new ErroDoJev('pedido sem o portão de proteção');
  return {
    model: MODELO_JEV,
    state: { [chave]: pedido.texto },
    questions: Object.fromEntries(Object.entries(pedido.perguntas).map(([nome, p]) => [nome, perguntaNoFio(p, traducao[nome])]))
  };
}

function distribuicao(p, a) {
  if (!objeto(a) || (a.type !== undefined && a.type !== TIPO_NO_FIO[p.tipo])) return null;
  if (p.tipo === 'sim_ou_nao') return probabilidade(a.noul) ? { sim: a.noul, nao: 1 - a.noul } : null;
  if (!objeto(a.probabilities)) return null;
  if (p.tipo === 'escolha') return { ...a.probabilities };
  const niveis = Object.entries(a.probabilities).map(([nivel, v]) => [/^\d$/.test(nivel) ? p.rotulos[Number(nivel)] : undefined, v]);
  return niveis.every(([rotulo]) => rotulo !== undefined) ? Object.fromEntries(niveis) : null;
}

/* a resposta do fio no formato de conferir(): { pergunta: { rotulo: probabilidade } }, ou null se não der para ler.
   Só as perguntas feitas são copiadas; rótulos e soma quem confere é conferencia.mjs */
export function lerRespostaJev(pedido, dados) {
  if (!objeto(dados) || !objeto(dados.answers)) return null;
  const lidas = Object.entries(pedido.perguntas).map(([nome, p]) => [nome, distribuicao(p, dados.answers[nome])]);
  return lidas.every(([, d]) => d !== null) ? Object.fromEntries(lidas) : null;
}

/* retry-after em segundos ou data; ausente ou ilegível = null */
function esperaPedida(cabecalhos, agora) {
  const v = cabecalhos?.get?.('retry-after');
  if (!v) return null;
  const segundos = Number(v);
  if (Number.isFinite(segundos)) return Math.max(0, segundos * 1000);
  const quando = Date.parse(v);
  return Number.isFinite(quando) ? Math.max(0, quando - agora()) : null;
}

/* uma tentativa, com prazo que vale mesmo se o fetch ignorar o sinal (cobre também a leitura do corpo) */
async function tentar(buscar, init, ms) {
  const controle = new AbortController();
  let relogio;
  const estouro = new Promise((_, falha) => { relogio = setTimeout(() => { controle.abort(); falha(new ErroDoJev('prazo', { cobravel: true })); }, ms); });
  const pedido = (async () => {
    const r = await buscar(ENDERECO_JEV, { ...init, signal: controle.signal });
    if (r.status !== 200) { r.body?.cancel?.().catch(() => {}); return { status: r.status, headers: r.headers, texto: '' }; }
    return { status: 200, headers: r.headers, texto: await r.text() };
  })();
  try { return await Promise.race([pedido, estouro]); }
  catch (e) { throw e instanceof ErroDoJev ? e : new ErroDoJev('rede', { cobravel: true }); }
  finally { clearTimeout(relogio); pedido.catch(() => {}); }
}

function lerCorpo(pedido, texto) {
  const semResposta = (falha, usage) => ({ resposta: null, falha, usage });
  if (texto.length > RESPOSTA_MAX) return semResposta('resposta grande demais');
  let dados;
  try { dados = JSON.parse(texto); } catch { return semResposta('resposta ilegível'); }
  const usage = objeto(dados?.usage) ? { input_tokens: Number(dados.usage.input_tokens) || 0, output_tokens: Number(dados.usage.output_tokens) || 0 } : undefined;
  if (dados?.model !== MODELO_JEV) return semResposta('modelo diferente do fixado', usage);
  const resposta = lerRespostaJev(pedido, dados);
  return resposta ? { resposta, falha: null, usage } : semResposta('resposta fora do formato', usage);
}

const esperar = ms => new Promise(r => setTimeout(r, ms));
/* (função solta de propósito: no Worker, fetch guardado num objeto e chamado como método lança "Illegal invocation") */
const buscarPadrao = (url, init) => fetch(url, init);

/* uma chamada (com até 3 tentativas em 429/529): { resposta | null, falha, usage, ms (da tentativa que respondeu), msTotal, tentativas }.
   Qualquer outro status, rede ou prazo lança ErroDoJev. fio e ajustarCorpo: só a medição usa (outra versão da tradução,
   ordem das opções invertida) */
export async function chamarJev({ chave, pedido, prazoMs = PRAZO_DO_JEV_MS, buscar = buscarPadrao, dormir = esperar, agora = Date.now, fio = VERSAO_FIO, ajustarCorpo = c => c }) {
  const segredo = typeof chave === 'string' ? chave.trim() : '';
  if (!segredo) throw new ErroDoJev('sem chave');
  const prazo = Number.isFinite(prazoMs) && prazoMs > 0 ? Math.min(prazoMs, PRAZO_DO_JEV_MS) : PRAZO_DO_JEV_MS;
  const init = { method: 'POST', redirect: 'manual', headers: { Authorization: 'Bearer ' + segredo, 'Content-Type': 'application/json' }, body: JSON.stringify(ajustarCorpo(corpoDoPedidoJev(pedido, { fio }))) };
  const inicio = agora();
  for (let n = 1; ; n++) {
    const t0 = agora();
    const r = await tentar(buscar, init, Math.max(1, prazo - (t0 - inicio)));
    if (r.status === 200) return { ...lerCorpo(pedido, r.texto), ms: agora() - t0, msTotal: agora() - inicio, tentativas: n };
    const erro = new ErroDoJev(MOTIVOS[r.status] ?? 'falha do serviço', { status: r.status, cobravel: r.status >= 500 && r.status !== 529 });
    if (!COM_NOVA_TENTATIVA.has(r.status) || n >= TENTATIVAS) throw erro;
    const espera = esperaPedida(r.headers, agora) ?? ESPERA_BASE_MS * 2 ** (n - 1);
    if (espera >= prazo - (agora() - inicio)) throw erro;
    await dormir(espera);
  }
}

/* o motor no contrato de sinalizar(). A chave fica no fechamento, nunca no objeto. aoMedir({ custo_usd, estimado, ms, usage,
   tentativas, falha }) a cada resposta E a cada falha que o provedor pode ter cobrado (sem uso informado: o valor por cima);
   um medidor que lança não derruba a chamada */
export function criarMotorJev({ chave, prazoMs, buscar, dormir, aoMedir = null }) {
  if (typeof chave !== 'string' || !chave.trim()) throw new ErroDoJev('sem chave');
  const medir = medida => { try { aoMedir?.(medida); } catch { /* (medir é extra: nunca derruba) */ } };
  const porCima = pedido => custoPorCimaJevUsd(corpoDoPedidoJev(pedido));
  return Object.freeze({
    nome: 'jev',
    modelo: MODELO_JEV,
    async chamar(pedido) {
      let r;
      try { r = await chamarJev({ chave, pedido, prazoMs, buscar, dormir }); }
      catch (e) {
        if (e.cobravel) medir({ custo_usd: porCima(pedido), estimado: true, falha: e.motivo });
        throw e;
      }
      const estimado = !(r.usage?.input_tokens > 0);
      medir({ custo_usd: estimado ? porCima(pedido) : custoJevUsd(r.usage), estimado, ms: r.msTotal, usage: r.usage, tentativas: r.tentativas, falha: r.falha });
      return r.resposta;
    }
  });
}

/* o interruptor do site: DESLIGADO por padrão. Só BZ_JEV exatamente "ligado" E a chave presente. Nunca devolve a chave */
export function configJev(env = {}) {
  const pedido = String(env.BZ_JEV ?? '').trim() === 'ligado';
  const temChave = !!String(env.TYPESAFE_API_KEY ?? '').trim();
  return Object.freeze({ ligado: pedido && temChave, motivo: !pedido ? 'desligado' : temChave ? null : 'sem chave' });
}

/* o motor do ambiente: null quando desligado. O prazo padrão é o em linha da porta: quem desistiu não deixa pedido andando */
export function jevDoAmbiente(env = {}, opcoes = {}) {
  return configJev(env).ligado ? criarMotorJev({ prazoMs: PRAZO_EM_LINHA_MS, ...opcoes, chave: env.TYPESAFE_API_KEY }) : null;
}
