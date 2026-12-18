/* ==========================================================================
   O MODO SOMBRA (F3 do JEV): o classificador Haiku v2 lê o turno do Zero DEPOIS
   que a resposta já saiu, e só MEDE. Nada aqui muda resposta, tempo, preço,
   fluxo ou decisão: roda em segundo plano (waitUntil no Worker), começa na
   próxima volta do relógio e qualquer falha (motor, prazo, disjuntor, banco)
   some calada, com um log técnico sem texto.
   • Desligado por padrão: liga só com JEV_SOMBRA=1 E a chave da Anthropic (leitor Haiku) e/ou BZ_JEV=ligado E a chave da
     TypeSafe (leitor Jev). Cada leitor tem o seu disjuntor; o teto do dia é um só.
   • O Jev (TypeSafe) é leitor extra e mais cauteloso: lê só a RESPOSTA do consultor (a mensagem do visitante só com
     BZ_JEV_ENTRADA=ligado) e NADA de um turno com sinal de saúde (saude.mjs). A página de privacidade descreve isto.
   • Teto do dia (US$ 0,30, JEV_SOMBRA_TETO_DIA_USD) lido do banco antes de cada
     turno e somado a cada leitura; bateu, para até o dia seguinte (Brasília).
     Vale o maior entre o do banco e o gasto local do isolado (gravação perdida
     não some da conta); registro que falha 3 vezes seguidas para as leituras.
     O que pode passar: as leituras já em voo ao mesmo tempo (~US$ 0,0003 cada).
   • Amostragem opcional (JEV_SOMBRA_AMOSTRA, 0 a 1; padrão 1 = todo turno).
   • Lê três textos: a mensagem do visitante, a saída do modelo ANTES das travas
     e a resposta final (só se ela for diferente da saída do modelo).
   • O texto chega ao Haiku só pelo portão de sinalizar() (montarPedido) e
     NUNCA vai ao banco: o registro (app.jev_sombra) guarda ids, rótulos,
     probabilidades, os sinais de código, a divergência, versões, custo e tempo.
   ========================================================================== */
import { sinalizar, criarDisjuntor } from './index.mjs';
import { VERSAO_PERGUNTAS, VERSAO_PROTECAO } from './perguntas.mjs';
import { VERSAO_POLITICA } from './politica.mjs';
import { lerCodigo, SAUDE_HUMANA } from './sinais-de-codigo.mjs';
import { criarMotorHaiku, MODELO_DO_MOTOR, VERSAO_INSTRUCAO, PRAZO_DO_MOTOR_MS } from './motor-haiku.mjs';
import { criarMotorJev, configJev, VERSAO_FIO } from './jev.mjs';
import { temSinalDeSaude } from './saude.mjs';
import { custoUsd } from '../_ia/config.mjs';
import { ORG } from '../_vendas/org.mjs';

export const TETO_DIA_USD_PADRAO = 0.3;
const TETO_DIA_USD_MAXIMO = 5;   /* (uma variável errada não vira gasto grande: acima disto volta ao padrão) */
export const PRAZO_SOMBRA_MS = PRAZO_DO_MOTOR_MS;
/* p_sim a partir da qual o Haiku conta como "sim" na comparação com o código: o mesmo limiar da F2 */
export const LIMIAR_DA_COMPARACAO = 0.5;
/* o prazo estourou: o provedor pode ter cobrado; conta a saída máxima (2000 tokens) para o teto não ficar cego */
const PIOR_CASO_USD = custoUsd(MODELO_DO_MOTOR, { saida: 2000 });
/* o Jev cobra só a entrada (US$ 0,042 por milhão): um pedido no teto de texto custa bem menos que isto */
/* a sombra roda em waitUntil (~30 s no Worker): nenhuma leitura nova começa se o prazo dela estouraria este orçamento total */
export const ORCAMENTO_DE_TEMPO_MS = 28000;
const PIOR_CASO_JEV_USD = 0.0013;   /* (texto de 2000 caracteres com as perguntas: custoPorCimaJevUsd dá cerca de US$ 0,00126) */

const numeroEntre = (v, min, max, padrao) => {
  if (typeof v !== 'string' || v.trim() === '') return padrao;
  const n = Number(v);
  return Number.isFinite(n) && n > min && n <= max ? n : padrao;
};

export function configSombra(env = {}) {
  const pedida = env.JEV_SOMBRA === '1';
  const haiku = pedida && !!env.ANTHROPIC_API_KEY;
  const jev = pedida && configJev(env).ligado;
  return {
    ligada: haiku || jev,
    haiku,
    jev,
    jevEntrada: jev && String(env.BZ_JEV_ENTRADA ?? '').trim() === 'ligado',
    tetoDiaUsd: numeroEntre(env.JEV_SOMBRA_TETO_DIA_USD, 0, TETO_DIA_USD_MAXIMO, TETO_DIA_USD_PADRAO),
    amostra: numeroEntre(env.JEV_SOMBRA_AMOSTRA, 0, 1, 1)
  };
}

/* um disjuntor por isolado do Worker: 3 falhas seguidas do MOTOR param a sombra por 10 minutos */
const DISJUNTOR = criarDisjuntor();
const DISJUNTOR_DO_JEV = criarDisjuntor();
/* (revisão de segurança da F3) o REGISTRO também tem disjuntor: o teto lê o gasto gravado, então gravação que falha sem parar
   (checagem que recusa, banco fora) deixaria o teto cego. N falhas seguidas de registro param as leituras por 10 minutos, com alarme */
export const FALHAS_DE_REGISTRO_MAX = 3;
const DISJUNTOR_DO_REGISTRO = criarDisjuntor({ falhas: FALHAS_DE_REGISTRO_MAX });

/* o gasto do dia que ESTE isolado já fez, gravado ou não: o teto usa o maior entre ele e o do banco. Não substitui o banco
   (outros isolados gastam também); só impede que uma gravação perdida suma da conta */
export function criarGastoLocal() {
  let dia = '', usd = 0;
  return {
    de: d => (d === dia ? usd : 0),
    somar(d, valor) { if (d !== dia) { dia = d; usd = 0; } usd += Number.isFinite(valor) && valor > 0 ? valor : 0; }
  };
}
const GASTO_LOCAL = criarGastoLocal();
const HOJE_EM_BRASILIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
const hojeEmBrasilia = () => HOJE_EM_BRASILIA.format(new Date());
const logPadrao = dados => console.error(JSON.stringify({ origem: 'jev_sombra', nivel: 'erro', ...dados }));
/* a próxima volta do relógio (macrotarefa): nada da sombra roda no caminho da resposta, nem como microtarefa */
const proximaVolta = () => new Promise(r => setTimeout(r, 0));

/* o Haiku no vocabulário do código: 'sim'/'nao' ou, no nicho, 'regulado'/'livre' */
function rotuloDoMotor(pergunta, sinal) {
  if (!sinal) return null;
  if (pergunta === 'nicho_saude') return SAUDE_HUMANA.has(sinal.escolha) ? 'regulado' : 'livre';
  return typeof sinal.p_sim === 'number' ? (sinal.p_sim >= LIMIAR_DA_COMPARACAO ? 'sim' : 'nao') : null;
}
const MARCA = new Set(['sim', 'regulado']);
/* (o vocabulário é o da checagem do banco: nas linhas do Jev, ":so_haiku" quer dizer "só o leitor de IA", seja qual for o modelo; a coluna `modelo` diz qual) */
function divergencias(codigo, sinais) {
  if (!sinais) return [];
  return Object.entries(codigo).flatMap(([pergunta, doCodigo]) => {
    const doMotor = rotuloDoMotor(pergunta, sinais[pergunta]);
    if (!doMotor || doMotor === doCodigo) return [];
    return [pergunta + (MARCA.has(doMotor) ? ':so_haiku' : ':so_codigo')];
  });
}

const temTexto = t => typeof t === 'string' && t.trim() !== '';
/* os textos do turno: a resposta final só quando difere da saída do modelo (o mesmo texto não se paga duas vezes) */
function alvosDo(turno) {
  const lista = [['entrada_do_visitante', 'entrada', turno.mensagem]];
  if (temTexto(turno.textoDoModelo)) {
    lista.push(['saida_do_zero', 'modelo', turno.textoDoModelo]);
    if (temTexto(turno.respostaFinal) && turno.respostaFinal.trim() !== turno.textoDoModelo.trim()) lista.push(['saida_do_zero', 'final', turno.respostaFinal]);
  }
  return lista.filter(([, , texto]) => temTexto(texto));
}

/* criarMotor(aoMedir) → { nome, modelo, chamar }: um motor por leitura, para o custo medido ser o DESTA leitura */
export function criarSombra({ config, banco, criarMotor, criarMotorJev: fabricaJev = null, disjuntorDoJev = DISJUNTOR_DO_JEV, disjuntor = DISJUNTOR, disjuntorDoRegistro = DISJUNTOR_DO_REGISTRO, gastoLocal = GASTO_LOCAL, hoje = hojeEmBrasilia,
  sortear = Math.random, adiar = proximaVolta, log = logPadrao, prazoMs = PRAZO_SOMBRA_MS, agora = Date.now }) {
  function registroFalhou(e) {
    disjuntorDoRegistro.falhou();
    const abriu = disjuntorDoRegistro.aberto();
    log({ evento: abriu ? 'alarme: o registro da sombra falhou ' + FALHAS_DE_REGISTRO_MAX + ' vezes seguidas; leituras paradas por 10 minutos' : 'registro não gravado', codigo: e?.codigo ?? null });
  }

  /* os leitores ligados: o Haiku (como sempre) e, se pedido, o Jev, que tem o seu motor, disjuntor, versões e pior caso */
  const leitores = [];
  if (config?.haiku !== false && criarMotor) {
    leitores.push({ criarMotor, disjuntor, piorCasoUsd: PIOR_CASO_USD, aceita: () => true,
      versoesDe: tarefa => ({ perguntas: VERSAO_PERGUNTAS[tarefa], protecao: VERSAO_PROTECAO, politica: VERSAO_POLITICA, instrucao: VERSAO_INSTRUCAO }) });
  }
  if (config?.jev && fabricaJev) {
    leitores.push({ criarMotor: fabricaJev, disjuntor: disjuntorDoJev, piorCasoUsd: PIOR_CASO_JEV_USD, jev: true,
      aceita: tarefa => tarefa === 'saida_do_zero' || config.jevEntrada === true,
      versoesDe: tarefa => ({ perguntas: VERSAO_PERGUNTAS[tarefa], protecao: VERSAO_PROTECAO, politica: VERSAO_POLITICA, fio: VERSAO_FIO }) });
  }

  async function ler(turno, tarefa, alvo, texto, leitor) {
    const medida = { custo_usd: 0 };
    const { rotulos, politica } = lerCodigo(tarefa, texto, { nicho: turno.nicho });
    const motor = leitor.criarMotor(m => { if (Number.isFinite(m?.custo_usd)) medida.custo_usd += m.custo_usd; });
    const t0 = Date.now();
    const r = await sinalizar(tarefa, texto, { motor, sinaisDeCodigo: politica, prazoMs, disjuntor: leitor.disjuntor });
    const custo = !r.disponivel && r.motivo === 'prazo' ? Math.max(medida.custo_usd, leitor.piorCasoUsd) : medida.custo_usd;
    gastoLocal.somar(hoje(), custo);   /* (antes de gravar: o que foi gasto conta no teto mesmo se a gravação falhar) */
    const sinais = r.disponivel ? r.sinais : null;
    await banco('vendas_sombra_registrar', {
      conversa_id: turno.conversaId, visitante_id: turno.visitanteId, request_id: turno.requestId || null, tarefa, alvo,
      disponivel: r.disponivel, motivo: r.disponivel ? null : r.motivo, sinais, codigo: rotulos, divergencias: divergencias(rotulos, sinais),
      versoes: leitor.versoesDe(tarefa),
      modelo: String(motor.modelo ?? MODELO_DO_MOTOR).slice(0, 60), custo_usd: Number(custo.toFixed(6)), ms: Date.now() - t0, cortado: r.cortado, mascarados: r.mascarados
    }).then(() => disjuntorDoRegistro.deuCerto(), registroFalhou);
    return custo;
  }

  /* turno: { conversaId, visitanteId, requestId, mensagem, textoDoModelo, respostaFinal, nicho }. Nunca rejeita */
  async function observar(turno) {
    let chamadas = 0;
    const inicio = agora();
    try {
      if (!config?.ligada || !turno) return { chamadas, motivo: 'desligada' };
      await adiar();
      if (!(sortear() < config.amostra)) return { chamadas, motivo: 'amostra' };
      if (disjuntorDoRegistro.aberto()) return { chamadas, motivo: 'registro fora' };
      const gasto = await banco('vendas_sombra_gasto_dia', { org_slug: ORG }).catch(e => { log({ evento: 'gasto do dia não lido', codigo: e?.codigo ?? null }); return null; });
      let usado = Number(gasto?.custo_usd);
      if (gasto === null || !Number.isFinite(usado)) return { chamadas, motivo: 'gasto ilegível' };
      /* saúde: o turno inteiro fica longe do Jev (a trava avisa no log, sem texto); o Haiku segue como sempre */
      const comSaude = leitores.some(l => l.jev) && temSinalDeSaude({ textos: [turno.mensagem, turno.textoDoModelo, turno.respostaFinal], nicho: turno.nicho });
      if (comSaude) log({ evento: 'jev: turno com sinal de saúde, não enviado', nivel: 'info' });
      for (const leitor of leitores) {
        if (leitor.jev && comSaude) continue;
        for (const [tarefa, alvo, texto] of alvosDo(turno)) {
          if (!leitor.aceita(tarefa)) continue;
          if (agora() - inicio + prazoMs > ORCAMENTO_DE_TEMPO_MS) { log({ evento: 'tempo do segundo plano', nivel: 'info' }); return { chamadas, motivo: 'tempo' }; }
          if (disjuntorDoRegistro.aberto()) return { chamadas, motivo: 'registro fora' };
          if (Math.max(usado, gastoLocal.de(hoje())) >= config.tetoDiaUsd) { log({ evento: 'teto do dia', nivel: 'info' }); return { chamadas, motivo: 'teto' }; }
          chamadas++;
          usado += await ler(turno, tarefa, alvo, texto, leitor);
        }
      }
      return { chamadas };
    } catch (e) {
      log({ evento: 'sombra falhou', erro: e?.name ?? 'erro' });   /* (sem mensagem: pode ter texto) */
      return { chamadas, motivo: 'falhou' };
    }
  }
  return { observar };
}

/* a sombra do ambiente: null quando desligada (sem motor, sem banco, sem custo). Ligada, o SDK só é carregado no segundo
   plano, na primeira leitura; nada pesa no caminho da resposta */
export function sombraDoAmbiente(env, { banco, criarMotor, criarMotorJev: fabricaJev } = {}) {
  const config = configSombra(env);
  if (!config.ligada || typeof banco !== 'function') return null;
  let cliente = null;
  const fabrica = criarMotor || (aoMedir => ({
    nome: 'haiku-' + VERSAO_INSTRUCAO,
    modelo: MODELO_DO_MOTOR,
    async chamar(pedido) {
      if (!cliente) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); cliente = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0 }); }
      return criarMotorHaiku({ cliente, aoMedir }).chamar(pedido);
    }
  }));
  /* o motor do Jev só nasce no segundo plano, com o prazo da sombra (8 s), não o em linha da porta (0,8 s) */
  const fabricaDoJev = fabricaJev || (aoMedir => criarMotorJev({ chave: env.TYPESAFE_API_KEY, prazoMs: PRAZO_SOMBRA_MS, aoMedir }));
  return criarSombra({ config, banco, criarMotor: fabrica, criarMotorJev: fabricaDoJev });
}
