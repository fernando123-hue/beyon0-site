/* ==========================================================================
   O FLUXO DE VENDAS — as ações da API /api/vendas (Fase 2, etapa 2).
   Cada ação: confere o visitante pelo token → valida a entrada (lista
   fechada) → aplica os tetos (taxa, turnos, custo) → chama a lógica de
   negócio e a IA → grava pelo banco (app.vendas_*, uma transação por passo).
   As dependências entram por parâmetro (banco, ia, visitantes, pagamentos): os
   testes trocam por dublês sem tocar no fluxo.
   Falha de IA: nada é inventado; a resposta é a recuperação elegante pedida
   na especificação, e o que a pessoa já contou continua no banco.
   ========================================================================== */
import { rascunhoDoCorpo, coincide } from './rascunho.mjs';
import { executarTurno, nichoDaSessao, nichoReguladoDaSessao } from './agente.mjs';
import { estimar, LANDING_GRANDE, CHAVE as CHAVE_EXTRA } from './precos.mjs';
import { gerarDirecaoGarantida } from './gerador.mjs';
import { montarEscopo } from './escopo.mjs';
import { limparMensagem, pareceInjecao, redigir, semInvisiveis } from './seguranca.mjs';
import { pedeValor, jaDito, avisoFixo, avisoPendente, NICHO_GENERICO } from './zero.mjs';
import { ehUuid } from '../_valida-app.mjs';
import { rotuloLivre } from '../_valida.mjs';
import { TETOS, reservaUsd } from '../_ia/config.mjs';
import { ErroIA } from '../_ia/provedor.mjs';
import { ErroBanco } from './transporte.mjs';
import { ErroPagamento } from '../_pagamentos/servico.mjs';
import { criarFreio, ipDe } from '../_freio.mjs';
import { chaveDoIp, chaveDoIp48 } from './ip.mjs';
import { AuthIndisponivel } from '../_supabase.mjs';
import { ETAPAS_SO_DUVIDAS, precoAberto } from './consultor.mjs';
import { montarPainel } from './painel.mjs';
import { classificar } from '../_classificador/index.mjs';
import { catalogoPublico, respostasParaBriefing, nomeDeTela, landingMaxExtras } from './catalogo.mjs';
import { limparAtualizacao } from './briefing.mjs';
import { Recusa } from './recusa.mjs';
import { regrasAtivas, esquecerRegras } from './regras-ativas.mjs';
import { criarAcoesDoPedido } from './fluxo-pedido.mjs';
import { marcaDoPedidoZap } from './pedido-zap.mjs';
import { foraDaOferta, ehOPadraoDaTela, semRetirados, naoPrometer } from './oferta.mjs';
import { criarAcoesDaRetomada } from './fluxo-retomada.mjs';
import { criarAcoesDosAjustes } from './fluxo-ajustes.mjs';
import { criarAcoesDosExtras } from './fluxo-extras.mjs';
import { mesmoJson } from './json-igual.mjs';
import { condicoesVigentes, CONDICOES_MUDARAM, VERSAO_CONDICOES, HASH_CONDICOES } from './aceite.mjs';
import { escolhasDe, reaplicarEscolhas } from './escolhas-extras.mjs';
import { PEDIDOS } from './pedido.mjs';
import { soltarAbandonadasComFreio } from './abandonadas.mjs';
import { criarAcoesDoMaterial } from './fluxo-material.mjs';
import { criarAcoesDoLink } from './fluxo-link.mjs';
import { criarAcoesDaPrevia } from './fluxo-previa.mjs';
import { criarAcoesDoRecado } from './fluxo-recado.mjs';
import { criarAcoesDaReacao } from './fluxo-reacao.mjs';
import { criarAcoesDoSite } from './fluxo-site.mjs';   /* (P2 da identidade) ler o site atual: só as cores, nada guardado */
import { reacaoLigada } from './reacao.mjs';
import { coerenciaDaConversa } from './coerencia.mjs';
import { entregaLigada, FRASE_DESLIGADA } from '../_material/interruptor.mjs';
import { avisosHabilitados } from '../_entrega/avisos-automaticos.mjs';
import { plantaLigada, semChavesDaPlanta, montarPlanta, leituraParaTela } from './planta.mjs';
import { identidadeLigada } from './identidade.mjs';
import { avisarDono, avisarDonoPagamento } from '../_aviso.mjs';
import { respostasParciais, situacaoDeCodigos, ehFalaDoMudar, MOLDE_MUDAR } from './respostas.mjs';
import { respostasParaBriefingParcial, respostasDoBriefing } from './catalogo.mjs';
import { valorLiberado } from './agente.mjs';
import { fluxoConversa, chatLimpoLigado } from './consultor.mjs';
import { recomendar } from './recomendacao.mjs';

import { ORG } from './org.mjs';

/* os passos em que o e-mail dos avisos pode ser informado ou trocado (os mesmos de privado.entrega_trava na migration 20261204120000) e aqueles em que ele ainda existe para ser mostrado ou tirado */
const PASSOS_ABERTOS = ['material', 'producao', 'previa', 'ajustes', 'aprovada', 'no_ar'];
const PASSOS_DOS_AVISOS = [...PASSOS_ABERTOS, 'suspensa', 'concluida', 'encerrada'];
export { ORG };
export const RECUPERACAO = 'Não consegui concluir a análise neste momento. Suas informações foram preservadas. Vamos continuar de onde paramos.';
const ORIGENS = ['anuncio', 'busca', 'social', 'mensagem', 'email', 'referencia', 'direto'];
/* etapas em que a conversa com o agente ainda vale: até o sinal, e no escopo e no sinal só para dúvidas (ETAPAS_SO_DUVIDAS);
   depois do sinal pago, o fluxo segue pelos blocos da página */
const CONVERSA_ABERTA = ['descoberta', 'estimativa', 'contato', 'direcoes', 'escolhida', 'alteracoes', ...ETAPAS_SO_DUVIDAS];
/* (Z1a) no Zap a conversa continua enquanto os modelos são gerados: não há tela de "Pedido recebido" (revisão da spec, 1) */
const CONVERSA_ABERTA_ZAP = Object.freeze([...CONVERSA_ABERTA, 'gerando']);
/* a trava de "uma resposta de IA por vez" dura o pior caso que cabe na função (300 s na Vercel) */
const TRAVA_IA_S = 300;
const RESERVA_S = 600;   /* a reserva de custo vence sozinha se a função cair no meio (a geração cabe em 300 s) */
/* (revisão de segurança do PR #173, A2) a posse de uma direção em geração: uma direção que foi reivindicada há menos disto pode estar rodando (o pior
   caso, nicho regulado com 2 chamadas, leva ~6,5 min); além disto a chamada morreu (a aba fechou e a Cloudflare cortou o pedido). NUNCA é reivindicada de
   novo (vence_s de um ano): no máximo 1 chamada ao Opus por direção. Quem quiser outra tenta pela 2ª geração (TETOS.geracoes_por_conversa) */
const POSSE_VIVA_S = 600;
const POSSE_NUNCA_VENCE_S = 31536000;
const USO_IP48_IA = 'ia48';   /* o "uso" da chave /48 do consultor em privado.freio_ip (o do pedido é 'pedido48': contadores separados) */
const LIMITE_CONVERSA = 'Chegamos ao limite desta conversa por aqui. Deixe um recado: o seu briefing já está salvo.';
const ALARME_CUSTO_DIA = 0.8;
const LIMITE_DIA = 'O consultor está com muita procura agora. Seu briefing está salvo; tente de novo mais tarde ou deixe um recado.';

/* respostas de erro: o que o visitante vê (sem detalhe interno). A classe mora em recusa.mjs (o fluxo do pedido
   também a usa); daqui ela continua exportada para quem já a importava */
export { Recusa };
export function traduzirErro(e) {
  if (e instanceof Recusa) return e;
  if (e instanceof ErroPagamento) return new Recusa(e.status, e.message, e.extra);
  if (e instanceof ErroIA) return new Recusa(503, RECUPERACAO, { recuperavel: true });
  /* tempo máximo de uma chamada ao Supabase esgotado: lentidão passageira, não erro interno */
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return new Recusa(503, 'O serviço está lento agora. Suas informações foram preservadas; tente de novo em instantes.', { recuperavel: true });
  /* o Auth do Supabase instável (429, 5xx, rede): passageiro, nunca "sessão expirada" nem erro interno (auditoria 2026-10-09) */
  if (e instanceof AuthIndisponivel) return new Recusa(503, e.paraVisitante || 'O serviço está instável agora. Suas informações foram preservadas; tente de novo em instantes.', e.recuperavel ? { recuperavel: true } : { recado: true });
  if (e instanceof ErroBanco) {
    if (e.codigo === 'P0002') return new Recusa(404, 'Não encontrado.');
    if (e.codigo === '55000') return new Recusa(409, 'Esta etapa ainda não está disponível.');
    if (e.codigo === '23514') return new Recusa(409, 'Limite atingido para esta conversa.');
    if (e.codigo === '22023') return new Recusa(400, 'Dados inválidos.');
    /* (PR2a-22P02) texto que não converte (uuid, número) no banco: entrada inválida, não erro interno */
    if (e.codigo === '22P02') return new Recusa(400, 'Dados inválidos.');
    if (e.codigo === '55P03') return new Recusa(409, 'Ainda estou respondendo à mensagem anterior. Um instante.');
    if (e.codigo === '40001') return new Recusa(409, 'A proposta mudou enquanto eu preparava isso (outra aba?). Confira e tente de novo.');
  }
  return null;
}

const exigir = (cond, status, msg) => { if (!cond) throw new Recusa(status, msg); };
/* o registro (app.ia_chamadas) só aceita os três papéis do banco: a reação (fase 1b, Haiku) entra como extração */
const PAPEL_NO_REGISTRO = { reacao: 'extracao' };

/* as regras comerciais ATIVAS vêm de api/_vendas/regras-ativas.mjs. Com { cache: true } só no catálogo, no preço ao
   vivo e no "Quero" (PR37-T4); a conversa e o ajuste leem sempre do banco */
const CACHE = { cache: true };

/* ---------- o ORÇAMENTO SEM IA (spec docs/specs/2026-10-11-orcamento-sem-ia.md): as escolhas viram fatores AQUI; o
   navegador nunca manda preço, fator nem complexidade ---------- */
/* por conversa, no módulo: o fluxo é criado a cada pedido (vendas.mjs), um freio dentro dele zeraria sempre.
   Por instância, como o freio por IP; o freio DE VERDADE dos pedidos é o do banco, nos detalhes. Um freio para cada
   ação (PR37-T4/S2): quem mexe muito no preço ao vivo não fica sem poder gravar o "Quero" */
const freioSimular = criarFreio({ max: 60, janelaMs: 60 * 60e3 });
const freioConfirmar = criarFreio({ max: 20, janelaMs: 60 * 60e3 });
const freioCatalogo = criarFreio({ max: 60, janelaMs: 60 * 60e3 });
const PACOTE_FECHADO = 'O pacote já foi fechado. Para mudar, deixe um recado.';
const TABELA_MUDOU = 'A tabela de valores mudou enquanto você montava o orçamento. Confira o valor novo.';
const ETAPAS_PACOTE = ['descoberta', 'estimativa'];
/* (orçamento como conversa, spec 2026-11-13 §6.1) depois da 1ª mensagem do fluxo novo, as respostas que MUDAM o caso (ramo, objetivos, site, material)
   valem no máximo 4 vezes por conversa. O contador mora no briefing (fluxo_mudancas, chave só do código): não depende da janela de mensagens nem do texto */
const MUDAR_MAX = 4;
const MUDAR_DEMAIS = 'Você já mudou as respostas algumas vezes. Conte aqui na conversa o que mudou, ou deixe um recado.';
const mudancasFeitas = b => (b && Number.isInteger(b.fluxo_mudancas) ? b.fluxo_mudancas : 0);
const DETALHE_GOOGLE = 'ser achado no Google';
/* (mapa vivo, fase 4) a dúvida de coerência do ramo tocado com o que ela escreveu: só no fluxo novo, ao lado do reacao: true (api/_vendas/coerencia.mjs) */
const coerenciaNoEstado = (briefing, mensagens) => { const c = fluxoConversa(briefing) ? coerenciaDaConversa(briefing, mensagens) : null; return c ? { coerencia: c } : {}; };
const ordenada = l => JSON.stringify([...(l || [])].sort());
const CAMPOS_TOCADOS = ['ramo', 'objetivos', 'site_atual', 'material'];
const semChave = (o, chave) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== chave));
/* um campo tocado é diferente do que ela tocou antes? (compara com fluxo_toques, o que ELA tocou, e não com o briefing, que o modelo também enriquece) */
function difereDoTocado(k, dados, tocadas) {
  if (k === 'objetivos') return ordenada(dados.objetivos) !== ordenada(tocadas.objetivos);
  if (k === 'ramo') return dados.ramo !== tocadas.ramo || (dados.ramo === 'outro' && (dados.outro || '') !== (tocadas.outro || ''));
  return dados[k] !== tocadas[k];
}
/* as respostas tocadas entram no briefing lido no começo do turno. Na 1ª mensagem do fluxo novo, todas. Depois, só o campo que ela MUDOU em relação ao
   que tinha tocado (reenviar a mesma resposta não mexe em nada, não apaga o que o modelo registrou e não conta): esse vence (é a resposta explícita dela;
   as listas são trocadas, nunca somadas) e não deixa resto da resposta anterior (o detalhe "ser achado no Google" sai com o objetivo; a descrição do
   negócio sai com a troca do ramo). O nome e a cidade, que vêm da conversa, ficam. Marca o fluxo novo, guarda os toques e conta as mudanças */
function fundirRespostas(briefing, dados) {
  const antes = briefing || {};
  const primeira = antes.fluxo_conversa !== true;
  const tocadas = antes.fluxo_toques && typeof antes.fluxo_toques === 'object' ? antes.fluxo_toques : {};
  /* um campo que ela nunca tinha tocado (escreveu em vez de tocar e tocou depois) entra sem contar como mudança e sem apagar nada */
  const campos = CAMPOS_TOCADOS.filter(k => dados[k] !== undefined && (primeira || tocadas[k] === undefined || difereDoTocado(k, dados, tocadas)));
  const trocados = primeira ? [] : campos.filter(k => tocadas[k] !== undefined);
  const aplicar = Object.fromEntries(campos.map(k => [k, dados[k]]));
  if (campos.includes('ramo') && dados.outro) aplicar.outro = dados.outro;
  /* a equipe tocada (dono 27/11) entra uma vez, sem contar como mudança (não está no "Mudar"; depois, quem corrige é a conversa) */
  if (dados.equipe && tocadas.equipe === undefined) aplicar.equipe = dados.equipe;
  /* a situação tocada também só vale quando muda (o reenvio não desfaz o que o modelo refinou) */
  const situacaoNova = dados.situacao && ordenada(dados.situacao) !== ordenada(tocadas.situacao) ? dados.situacao : null;
  if (situacaoNova) aplicar.situacao = situacaoNova;
  /* as cores do logo (P1a da identidade): valem quando mudam (outro logo), entram como o resto do que ela tocou e não gastam as mudanças do "Mudar" */
  if (dados.cores && ordenada(dados.cores) !== ordenada(tocadas.cores)) aplicar.cores = dados.cores;
  const novo = respostasParaBriefingParcial(aplicar, situacaoNova ? situacaoDeCodigos(situacaoNova) : null);
  let b = { ...antes };
  for (const [k, v] of Object.entries(novo)) {
    b[k] = Array.isArray(v) ? v : (v && typeof v === 'object' ? { ...(b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? b[k] : {}), ...v } : v);
  }
  if (trocados.includes('ramo') && b.negocio && 'descricao' in b.negocio) b = { ...b, negocio: semChave(b.negocio, 'descricao') };
  if (trocados.includes('objetivos') && !dados.objetivos.includes('achado_google') && b.objetivo_detalhe === DETALHE_GOOGLE) b = semChave(b, 'objetivo_detalhe');
  const mudou = trocados.length > 0;
  const toques = { ...tocadas, ...aplicar };
  return { briefing: { ...b, fluxo_conversa: true, fluxo_toques: toques, ...(mudou ? { fluxo_mudancas: mudancasFeitas(antes) + 1 } : {}) }, mudou };
}   /* = app.vendas_registrar_respostas: depois do contato o pacote não muda por aqui */
const CONFIANCA_FORMULARIO = 0.4;   /* fixa: o formulário dá o começo do briefing; nunca vem do corpo */
const TABELA_EM_ATUALIZACAO = 'A tabela de valores está em atualização. Deixe um recado.';

/* (PR 2a, revisão final M1) a situação do pedido nas ações do visitante. Regra do dono: "Descartar encerra o pedido e
   para o que faltava fazer": descartado, NENHUMA ação seguinte passa (gerar, gerar-direcao, escolher, ajustar, desfazer, pedido-livre, escopo,
   pagar). Arquivado (resolvido por fora) não bloqueia; só não gera de novo, como todo pedido que não está confirmado */
const PEDIDO_ENCERRADO = 'Este pedido foi encerrado. Deixe um recado.';
const NAO_GERA = {
  aguardando: ['O pedido ainda não está na fila. Deixe um recado.', undefined],
  expirado: [PEDIDO_ENCERRADO, { recado: true }],
  descartado: [PEDIDO_ENCERRADO, { recado: true }],
  arquivado: ['Este pedido segue com a Beyon Zero. Se precisar, deixe um recado.', { recado: true }]
};
/* (dono, 15/11) passou do teto de gerações (TETOS.geracoes_por_conversa; 1 na fila manual): mudar o modelo é nos ajustes. Sem
   contar as vezes na frase (o teto muda com o modo); o recado fica à mão para quem não tem nenhum modelo pronto */
export const GERACOES_ESGOTADAS = 'Por aqui não dá para fazer os modelos de novo. Escolha o que chegou mais perto e peça as mudanças nos ajustes; se nenhum ficou pronto, deixe um recado e a gente resolve com você.';
const semMaisGeracoes = (e) => { if (e instanceof ErroBanco && e.codigo === '23514') throw new Recusa(409, GERACOES_ESGOTADAS, { recado: true }); throw e; };
/* sem pedido (o fluxo antigo, contato direto) ou em situação desconhecida: a frase de sempre */
const SEM_CONFIRMACAO = ['O pedido ainda não foi confirmado.', undefined];
function exigirNaoDescartado(est) {
  if (est.pedido && est.pedido.status === 'descartado') throw new Recusa(409, PEDIDO_ENCERRADO, { recado: true });
}
/* (PR 3b-3; ordem nova do dono, 19/11) o que se cobra com a conversa em produção é o RESTANTE: só com o interruptor ligado, só com o site PRONTO (a prévia final aprovada; no_ar e
   suspensa: as entregas antigas, que foram ao ar antes da ordem nova), só por Pix. A decisão é pela entrega (passo) e pela etapa
   da conversa, nunca por "existe entrega" (uma entrega encerrada não é entrada paga nem site pronto). O VALOR e a parcela são do banco (pagamentos_iniciar_tentativa), nunca do
   corpo; aqui só a frase certa antes dele. Fora dessas etapas nada muda: a entrada segue o caminho de sempre */
const RESTANTE_TRAVADO = 'Não foi possível abrir o pagamento do restante agora. A Beyon Zero confere o seu pedido: deixe um recado com o seu WhatsApp ou e-mail e a gente resolve com você.';
function exigirRestanteAberto(est, corpo, env) {
  const etapa = est.conversa.etapa, passo = est.entrega && est.entrega.passo;
  if (etapa !== 'em_producao' && !(etapa === 'encerrada' && passo)) return;
  if (!entregaLigada(env)) throw new Recusa(503, FRASE_DESLIGADA, { recado: true });
  if (passo === 'concluida') throw new Recusa(409, 'O restante deste pedido já foi pago.');
  if (passo === 'encerrada') throw new Recusa(409, PEDIDO_ENCERRADO, { recado: true });
  if (passo !== 'aprovada' && passo !== 'no_ar' && passo !== 'suspensa') throw new Recusa(409, 'O restante abre quando você aprovar a prévia final do site.');
  if (corpo?.metodo !== 'pix') throw new Recusa(400, 'O restante é pago por Pix.');
}

/* null: o pedido está confirmado e pode gerar; senão, a recusa com a frase da situação */
function recusaDoGerar(pedido) {
  const status = pedido && pedido.status;
  if (status === 'confirmado') return null;
  const [frase, extra] = Object.hasOwn(NAO_GERA, String(status)) ? NAO_GERA[status] : SEM_CONFIRMACAO;
  return new Recusa(409, frase, extra);
}

/* os extras do corpo: só chave e quantidade inteira (o resto é ignorado; o motor confere contra a tabela) */
function extrasDoCorpo(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([k, q]) => CHAVE_EXTRA.test(k) && Number.isInteger(q)));
}

/* decisão do dono (2026-10-12): a landing page vai até 3 páginas (até 2 extras); de 4 em diante, só o site com várias
   páginas. Nada troca de formato sozinho: a tela recebe o motivo e o formato que serve, e a pessoa escolhe */
function landingGrandeDemais(formato, adicionais, tabela) {
  if (formato !== 'landing_page' || !tabela.formatos.landing_page) return false;
  const extrasPag = Number.isInteger(adicionais.pagina_extra) && adicionais.pagina_extra > 0 ? adicionais.pagina_extra : 0;
  return extrasPag > landingMaxExtras(tabela.formatos.landing_page);
}

/* o que a tela recebe da recomendação (sem as respostas validadas nem os adicionais internos) */
const publicaRec = rec => ({ formato: rec.formato, alternativa: rec.alternativa, fale_comigo: rec.fale_comigo, sugestoes: rec.sugestoes,
  motivo: rec.motivo, assumido: rec.assumido });

/* o segundo plano padrão (servidor local, testes): a promessa segue sozinha; no Worker, vendas.mjs entrega o ctx.waitUntil */
const soltar = p => { Promise.resolve(p).catch(() => {}); };

/* Estes dois passos são decididos pelo estado lido ANTES de gravar: dois toques ao mesmo tempo, ou uma leitura que falhou, não podem virar dois e-mails.
   Memória da instância do Worker (melhor esforço, como o ULTIMO_AVISO do api/_aviso.mjs), com teto */
const SO_UMA_VEZ = new Set(['modelo_escolhido', 'pix_gerado']);
const PASSOS_JA_AVISADOS = new Set();
const MAX_PASSOS_NA_MEMORIA = 500;
export const esquecerAvisosDePassos = () => PASSOS_JA_AVISADOS.clear();

export function criarFluxo({ banco, ia: iaBase, visitantes, pagamentos, segredoFreio, requestId, direcoes, env, limitesPedido = PEDIDOS, armazem, sombra = null, segundoPlano = soltar, avisar = avisarDono, avisarDoPasso = avisarDonoPagamento, canal, leitorDeSite }) {
  /* as direções: geradas pela API na hora (a produção desde 2026-11-15), ou na FILA MANUAL (o dono produz no Claude Code,
     em até 24 horas úteis; a produção de 2026-10-08 a 2026-11-15, e hoje o staging). Os testes passam o modo; o site lê BZ_DIRECOES */
  const modo = direcoes === 'manual' || direcoes === 'api' ? direcoes : 'manual';
  /* o REGISTRO das chamadas de IA (app.ia_chamadas): cada chamada ao modelo vira uma linha — papel, modelo,
     tokens, custo, ferramentas pedidas, tempo, erro — sem o texto de ninguém; gravado no fim da ação, dê certo ou não */
  const chamadas = [];
  /* (PR #173, N1) o que já foi gravado em app.ia_chamadas, ANTES da chamada ao Opus, como gasto provisório da direção (registrarProvisorio): as chamadas
     reais da geração abatem dele, então a conta do dia fica no maior entre o provisório e o real, nunca nos dois somados */
  let provisorioAberto = 0;
  const arredondar = x => Math.round(x * 1e6) / 1e6;
  function abaterDoProvisorio(papel, custo) {
    if (papel !== 'geracao' || !(provisorioAberto > 0) || !(custo > 0)) return custo;
    const abate = Math.min(provisorioAberto, custo);
    provisorioAberto = arredondar(provisorioAberto - abate);
    return arredondar(custo - abate);
  }
  const ia = iaBase && { ...iaBase, async mensagem(p) {
    const t0 = Date.now();
    try {
      const r = await iaBase.mensagem(p);
      chamadas.push({ papel: PAPEL_NO_REGISTRO[p.papel] ?? p.papel, modelo: r.modelo, parada: r.parada, custo_usd: abaterDoProvisorio(p.papel, r.custo_usd || 0), tokens_entrada: r.uso?.entrada ?? null,
        tokens_saida: r.uso?.saida ?? null, ferramentas: (r.chamadas || []).map(c => c.nome), ms: Date.now() - t0 });
      return r;
    } catch (e) {
      const custo = abaterDoProvisorio(p.papel, (e && e.custo_usd) || 0);
      /* (revisão do PR #274, achado 1) o disjuntor (vendas_ia_disponivel) lia as 5 últimas linhas da organização SEM olhar o papel: a falha da
         reação (muitas por minuto, prazo de 4 s) não pode fechá-lo para o Zero inteiro. Falha dela sem custo não vira linha; com custo, vira
         linha sem erro, só para o gasto do dia enxergar. O efeito inverso (reações boas escondendo uma queda do Sonnet/Opus) é
         fechado pela migration 20261127120000_disjuntor_sem_reacao (o disjuntor ignora 'extracao'); BZ_REACAO em produção só
         depois de ela estar aplicada no banco de produção (aplicada em 29/11; a produção liga a reação desde 30/11) */
      if (p.papel === 'reacao') { if (custo > 0) chamadas.push({ papel: PAPEL_NO_REGISTRO.reacao, custo_usd: custo, ms: Date.now() - t0 }); }
      else chamadas.push({ papel: PAPEL_NO_REGISTRO[p.papel] ?? p.papel, erro: e instanceof ErroIA ? e.motivo : 'interno', custo_usd: custo, ms: Date.now() - t0 });
      throw e;
    }
  } };
  /* true: nada a gravar ou gravado; false: o banco falhou (o registro daquelas chamadas se perde; quem chama decide o que fazer) */
  async function gravarChamadas(conversaId, vid) {
    if (!chamadas.length) return true;
    return banco('vendas_registrar_ia', { conversa_id: conversaId, visitante_id: vid, request_id: requestId || null, chamadas: chamadas.splice(0) })
      .then(() => true, e => {
        console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'registro de IA não gravado', codigo: e && e.codigo }));
        return false;
      });
  }
  /* (PR #173, N1) a direção reivindicada vai gastar até o pior caso de uma chamada de Opus, e se a aba fechar a Cloudflare corta o pedido sem nada rodar depois
     (nem o finally que grava o registro). Por isso o gasto PROVISÓRIO entra em app.ia_chamadas antes da chamada: o teto do dia (privado.gasto_ia_dia) enxerga
     a chamada cortada. Lança se o banco falhar: quem chama não chama o modelo sem esta marca (falha fechada) */
  async function registrarProvisorio(conversaId, vid) {
    const valor = reservaUsd('geracao');
    await banco('vendas_registrar_ia', { conversa_id: conversaId, visitante_id: vid, request_id: requestId || null,
      chamadas: [{ papel: 'geracao', modelo: 'provisorio', custo_usd: valor, ms: 0 }] });
    provisorioAberto = valor;
  }
  async function visitante(request) {
    const id = await visitantes.quem(request);
    exigir(id, 401, 'Sessão inválida ou expirada.');
    return id;
  }
  async function estado(vid, conversa_id) {
    return banco('vendas_estado', { conversa_id, visitante_id: vid });
  }
  /* (dono, 15/11) no modo api o dono não produz nada: quando nenhuma direção está mais em geração, o pedido sai da fila do dono e da conta da
     "fila cheia". Com ao menos uma pronta, pela mesma marca do "Já avisei" do painel (as prontas ficam entregues). Com as três falhas, pelo gatilho do
     banco (a conversa volta a "contato"); com 2 prontas e 1 falha também sai, mas o lembrete de 2 dias não dispara (só vale com as três prontas) e o
     painel não mostra o "uma direção falhou". Quem viu os modelos e sumiu não segura vaga de cliente novo. Falhar aqui não derruba a geração que
     já deu certo: só registra */
  async function soltarDaFila(vid, conversaId) {
    try {
      const e = await estado(vid, conversaId);
      if ((e.direcoes || []).some(d => d.status === 'gerando')) return;
      await banco('vendas_marcar_avisado', { conversa_id: conversaId, org_slug: ORG });
    } catch (x) {
      console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso', evento: 'não tirou o pedido da fila', request_id: requestId || null, codigo: (x && x.codigo) || 'interno' }));
    }
  }
  /* (PR #173, A1) o pedido abandonado no modo api (a aba fechou, ou o teto barrou a direção) sai da fila meia hora depois: api/_vendas/abandonadas.mjs.
     Devolve quantos pedidos saíram; falhar aqui nunca derruba a leitura do estado */
  async function varrerAbandonadas() {
    try { return (await soltarAbandonadasComFreio({ banco })).liberados; }
    catch (x) {
      console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso', evento: 'não varreu os pedidos abandonados', request_id: requestId || null, codigo: (x && x.codigo) || 'interno' }));
      return 0;
    }
  }
  /* a consulta LEVE (PR37-T4/S2): a conversa é deste visitante e está numa das etapas; devolve a etapa e o último
     pacote gravado. Etapa fora da lista = o pacote já foi fechado */
  async function donoDaConversa(vid, conversaId, etapas) {
    try { return await banco('vendas_conversa_dono', { conversa_id: conversaId, visitante_id: vid, etapas }); }
    catch (e) { if (e instanceof ErroBanco && e.codigo === '55000') throw new Recusa(409, PACOTE_FECHADO); throw e; }
  }
  /* o que o modelo cobrou entra no teto da conversa, também quando a chamada falhou (recusa, formato, ajuste
     recusado): sem isso, pedidos que falham gastavam fora da conta */
  async function somarCusto(conversaId, vid, custo) {
    if (!(custo > 0)) return;
    await banco('vendas_somar_custo', { conversa_id: conversaId, visitante_id: vid, custo_usd: custo })
      .catch(e => console.error('[vendas] custo não somado:', e && e.codigo));
  }
  /* a trava de "uma resposta de IA por vez", que na 1ª vez da conversa também conta o IP do dia (só um HMAC chega ao banco).
     O IPv6 conta pelo /64 e também pelo /48 (auditoria run-1, pista 1: a casa ou a empresa recebe um /48 inteiro e trocava
     de /64 à vontade). O /48 tem o seu próprio "uso" (ia48), para não dividir o contador de privado.freio_ip com o pedido
     (pedido48); as duas chaves saem do MESMO instante, para não caírem em dias diferentes na virada da meia-noite */
  async function reservarIa(conversaId, vid, request) {
    const ip = request ? ipDe(request) : null, agora = new Date();
    const r = await banco('vendas_reservar_ia', { conversa_id: conversaId, visitante_id: vid, max_turnos: TETOS.turnos_por_conversa, teto_usd: TETOS.conversa_usd,
      segundos: TRAVA_IA_S, chave_ip: request ? chaveDoIp(ip, segredoFreio, agora) : null, max_por_ip: TETOS.conversas_por_ip_dia,
      chave_ip48: request ? chaveDoIp48(ip, segredoFreio, agora, USO_IP48_IA) : null, max_por_ip48: TETOS.conversas_por_ip48_dia });
    if (r && r.ok === false && r.freio_ip) throw new Recusa(429, 'Muitas conversas deste endereço hoje. Deixe um recado: a gente responde no contato que você deixar.', { recado: true });
  }
  /* RESERVA um valor REALISTA da chamada (RESERVA_USD em api/_ia/config.mjs) no teto antes de chamar o modelo
     (app.vendas_reservar_custo, numa transação que trava a organização): chamadas em paralelo não passam mais todas pela
     mesma leitura. Começa só se (gasto + reservas) está abaixo do teto da conversa e do dia; o estouro fica no que as
     chamadas já em voo gastarem além das suas reservas (o freio de última instância é o limite de gasto no console da
     Anthropic). A reserva sai no fim, depois de somar o custo real E de gravar o registro da chamada (app.ia_chamadas):
     o teto do dia lê esse registro (auditoria run-1, pista 2), então liberar a reserva antes dele deixaria o gasto fora
     da conta nos dois lugares por um instante. Se a gravação do registro falhar, a reserva NÃO é liberada: ela vence
     sozinha em RESERVA_S, e a falha não zera a conta na hora. O que sobra aberto: com o registro perdido, o gasto daquela
     chamada deixa de contar no dia quando a reserva vence (sub-contagem pequena; o limite de gasto no console da
     Anthropic é o freio final). Erro do banco na reserva FECHA (503, sem chamar o
     modelo); só a função ainda inexistente (migration a aplicar) segue sem reserva, com log */
  async function comReserva(conversaId, vid, papel, fn) {
    const valor = reservaUsd(papel);
    let reserva = null;
    try {
      const r = await banco('vendas_reservar_custo', { conversa_id: conversaId, visitante_id: vid, valor_usd: valor,
        teto_conversa_usd: TETOS.conversa_usd, teto_dia_usd: TETOS.dia_usd, segundos: RESERVA_S });
      if (r && r.ok === false) throw r.motivo === 'dia' ? new Recusa(503, LIMITE_DIA, { recado: true }) : new Recusa(429, LIMITE_CONVERSA, { recado: true });
      reserva = r && r.reserva_id;
      if (!reserva) throw Object.assign(new Error('reserva sem id'), { codigo: 'SEM_RESERVA' });   /* (resposta inesperada: fecha) */
    } catch (e) {
      if (e instanceof Recusa || (e && e.codigo === 'P0002')) throw e;
      /* só a função ainda inexistente (migration a aplicar) segue como antes; qualquer outro erro do banco FECHA: sem
         reserva não se chama o modelo (revisões do PR 15) */
      const semFuncao = e && (e.codigo === '42883' || e.codigo === 'PGRST202');
      console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: semFuncao ? 'reserva de custo indisponível (função ausente): segue sem reserva' : 'reserva de custo falhou: não chama o modelo', codigo: e && e.codigo }));
      if (!semFuncao) throw new Recusa(503, 'O consultor está indisponível agora. Seu briefing está salvo; tente de novo em instantes ou deixe um recado.', { recado: true });
    }
    try { return await fn(); }
    finally {
      /* (os dois chamadores, mensagem() e gerarDirecao(), deixam o registro só para cá: um gravarChamadas deles esvaziaria a
         lista e a falha do banco passaria despercebida, liberando a reserva na hora) */
      const registrado = await gravarChamadas(conversaId, vid);
      if (reserva && registrado) await banco('vendas_liberar_reserva', { reserva_id: reserva, conversa_id: conversaId, visitante_id: vid })
        .catch(e => console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'reserva não liberada (vence sozinha)', codigo: e && e.codigo })));
    }
  }
  async function dentroDoCusto(est) {
    if (Number(est.conversa.custo_ia_usd) >= TETOS.conversa_usd) throw new Recusa(429, LIMITE_CONVERSA, { recado: true });
    const dia = await banco('vendas_custo_dia', { org_slug: ORG });
    if (Number(dia.custo_usd) >= TETOS.dia_usd) throw new Recusa(503, LIMITE_DIA, { recado: true });
    /* (orçamento como conversa, spec 2026-11-13 §6.4) com a IA aberta a todo visitante, o dono sabe antes do teto: um aviso a 80% do dia
       (o aviso tem freio de 1 por hora por tipo; em segundo plano, nunca segura a resposta). Não muda nenhum limite */
    if (Number(dia.custo_usd) >= ALARME_CUSTO_DIA * TETOS.dia_usd) segundoPlano(Promise.resolve().then(() => avisar(env, 'custo_dia')).catch(() => false));
    /* o disjuntor: o provedor de IA falhou nas últimas 5 chamadas (10 min) → não chama, oferece o recado */
    /* (consulta que falha — ex.: migration ainda não aplicada — não derruba o agente: na dúvida, chama; o log avisa) */
    const disjuntor = await banco('vendas_ia_disponivel', { org_slug: ORG })
      .catch(e => { console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'disjuntor não consultado', codigo: e && e.codigo })); return null; });
    if (disjuntor && disjuntor.disponivel === false) throw new Recusa(503, 'O consultor está fora do ar por alguns minutos. Seu briefing está salvo; tente de novo daqui a pouco ou deixe um recado.', { recado: true });
  }

  /* (chat limpo) as respostas para o desenho de cima: só com a chave e no fluxo novo; sem nada respondido, nem a chave existe */
  function desenhoDoBriefing(briefing) {
    if (!chatLimpoLigado(env) || !fluxoConversa(briefing)) return {};
    const r = respostasDoBriefing(briefing);
    return r ? { respostas_desenho: r } : {};
  }
  /* a 1ª mensagem escrita da conversa nova, com a chave do chat limpo, entra no fluxo novo (a trava do preço). Desligada, no Zap, com toques junto, com mensagens
     anteriores, depois do pacote ou com estimativa: nada muda */
  function marcaFluxoEscrito(est, resp) {
    return chatLimpoLigado(env) && canal !== 'zap' && !resp && !(est.mensagens || []).length && ETAPAS_PACOTE.includes(est.conversa.etapa) &&
      precoAberto(est.conversa.etapa, est.pedido?.status) && !est.estimativa && !fluxoConversa(est.conversa.briefing);
  }

  /* um turno com a trava da IA já reservada. O que se GRAVA é o texto redigido (sem telefone, e-mail,
     documento ou cartão), o mesmo que o modelo recebe */
  async function turno(vid, conversaId, est, regras, msg, { respondeDor = false, rascunho = null } = {}) {
    let r;
    try {
      r = await executarTurno({ ia, direcoes: modo, metodos: pagamentos?.metodos, planta: plantaLigada(env), identidade: identidadeLigada(env), canal, regras: regras.regras, conversa: { etapa: est.conversa.etapa, turnos: est.conversa.turnos, pedido_status: est.pedido?.status, briefing: est.conversa.briefing, mensagens: est.mensagens, estimativa: est.estimativa }, mensagem: msg, rascunho });
    } catch (e) {
      await somarCusto(conversaId, vid, e && e.custo_usd);   /* (as rodadas pagas antes da falha, de qualquer tipo de erro) */
      if (e instanceof ErroIA) await banco('vendas_registrar_evento', { conversa_id: conversaId, visitante_id: vid, tipo: 'ia_falhou', dados: { motivo: e.motivo } }).catch(() => {});
      throw e;
    }
    /* o custo do turno é gravado junto com as mensagens; se a gravação falhar, ele entra assim mesmo. No escopo e no sinal
       (só dúvidas) o briefing e a confiança ficam como estão: o escopo já foi montado com eles */
    /* (Z1a, revisão técnica M1) no Zap a conversa segue em 'gerando', mas o caso do pedido já foi para o gerador: ninguém o reescreve */
    const soDuvidas = ETAPAS_SO_DUVIDAS.includes(est.conversa.etapa) || (canal === 'zap' && est.conversa.etapa === 'gerando');
    /* (fluxo novo) a rede da dor: a mensagem respondeu à pergunta fixa "como os clientes chegam e o que mais dá trabalho" e o modelo não a registrou;
       o código grava a própria resposta dela, redigida (nunca inventa), para o turno do valor não depender do modelo (spec §2) */
    /* (um pedido de preço ou um texto com cara de ordem ao sistema não é a resposta da dor: aí o portão segue pelos dois pedidos de preço) */
    if (respondeDor && r.briefing && !r.briefing.situacao_atual && !pedeValor(msg) && !pareceInjecao(semInvisiveis(msg))) {
      const situacao = limparAtualizacao({ situacao_atual: { como_chegam: redigir(semInvisiveis(msg)) } }).situacao_atual;
      if (situacao) r = { ...r, briefing: { ...r.briefing, situacao_atual: situacao } };
    }
    /* (lapidação 25/11) o turno que abre os passos do pedido marca o caso: nos turnos seguintes o ESTADO diz que os passos estão na tela
       e o Zero responde sem pergunta própria (a conversa real teve duas vozes pedindo duas coisas). Chave só do código, nunca vai ao modelo */
    if (!soDuvidas && r.pedir_contato && r.briefing && r.briefing.pedido_aberto !== true && precoAberto(est.conversa.etapa, est.pedido?.status)) {
      r = { ...r, briefing: { ...r.briefing, pedido_aberto: true } };
    }
    /* (Z1b) o pedido preparado pelo Zap: o código guarda os dados e a MARCA do que o aceite cobre (a estimativa gravada e o caso final do
       turno); a resposta leva o anexo, que o responder manda numa mensagem própria. Só com o preço aberto e no Zap */
    const preparou = !soDuvidas && canal === 'zap' && r.preparar_pedido && r.briefing && est.estimativa && precoAberto(est.conversa.etapa, est.pedido?.status);
    if (preparou) {
      const marca = marcaDoPedidoZap({ estimativa: est.estimativa, conversa: { briefing: r.briefing } });
      r = { ...r, briefing: { ...r.briefing, pedido_zap: { ...r.preparar_pedido, em: new Date().toISOString(), marca } } };
    }
    await banco('vendas_registrar_turno', { conversa_id: conversaId, visitante_id: vid, mensagem_visitante: redigir(msg), mensagem_agente: r.resposta,
      ...(soDuvidas ? {} : { briefing: r.briefing, confianca: r.confianca }), custo_usd: r.custo_usd })
      .catch(async e => { await somarCusto(conversaId, vid, r.custo_usd); throw e; });
    /* (planta viva) o log do Worker é da Cloudflare e o agente não o alcança; mesmo assim cada desenho gravado deixa uma linha JSON, sem texto de ninguém:
       origem, versão, tentativas e os códigos dos motivos (a medição de verdade é pelo banco, que guarda os mesmos campos) */
    const gravada = r.briefing && r.briefing.planta;
    const redesenhou = !!(gravada && Number(gravada.versao) > (Number(est.conversa.briefing && est.conversa.briefing.planta && est.conversa.briefing.planta.versao) || 0));
    if (!soDuvidas && redesenhou) {
      console.log(JSON.stringify({ origem: 'vendas', nivel: 'info', request_id: requestId || null, evento: 'planta', planta_origem: gravada.origem, versao: gravada.versao, tentativas: gravada.tentativas, motivos: gravada.motivos }));
    }
    /* (mapa vivo, Fase 3, PR 3b) a coincidência do plano oficial depois do turno com o esboço que a tela mostrou: só a peça e o resultado, sem texto */
    if (!soDuvidas && rascunho && plantaLigada(env)) {
      console.log(JSON.stringify({ origem: 'vendas', nivel: 'info', request_id: requestId || null, evento: 'coincidencia', ajuste: rascunho.acao + ':' + rascunho.peca,
        coincidiu: redesenhou ? coincide(rascunho, gravada.plano) : null, redesenhou }));   /* (revisão técnica 4) sem plano novo, o turno não confirmou nada: null */
    }
    /* (radar) o que o validador desceu na leitura deste turno: só códigos (eixo, nível de e para, motivo), nunca texto de ninguém; a rodada real mede por aqui quanto o modelo infla */
    if (!soDuvidas && r.leitura_rebaixos && r.leitura_rebaixos.length) {
      console.log(JSON.stringify({ origem: 'vendas', nivel: 'info', request_id: requestId || null, evento: 'leitura', rebaixos: r.leitura_rebaixos.map(x => [x.eixo, x.de, x.para, x.motivo]) }));
    }
    /* a estimativa e o formulário só até a confirmação do pedido (ETAPAS_COM_PRECO, e pedido ainda não confirmado: a
       conversa volta a "contato" com o pedido confirmado se as três direções falham): o agente já não os devolve depois,
       e o banco recusa a estimativa (55000); esta é a camada do meio, para o estado que o turno leu no começo */
    const comPreco = precoAberto(est.conversa.etapa, est.pedido?.status);
    let estimativa = null;
    if (r.estimativa && !soDuvidas && comPreco) {
      /* (cartões de extras) um toque que entrou enquanto o modelo pensava vale: as escolhas de AGORA, relidas do banco, por cima (escolhas-extras.mjs) */
      const agora = (await estado(vid, conversaId)).estimativa;
      const e = reaplicarEscolhas(r.estimativa, escolhasDe(est.estimativa, regras.regras), escolhasDe(agora, regras.regras), regras.regras);
      await banco('vendas_registrar_estimativa', { conversa_id: conversaId, visitante_id: vid, regras_id: regras.id, fatores: e.fatores,
        valor_total: e.valor_total, sinal: e.sinal, prazo_dias: e.prazo_dias, fase: e.fase, detalhes: e });
      estimativa = cartao(e);
    }
    const saida = { resposta: r.resposta, estimativa, pedir_contato: !soDuvidas && comPreco && r.pedir_contato, diagnostico: r.diagnostico, sugestoes_ia: r.sugestoes_ia, confianca: r.confianca,
      ...(preparou ? { anexo: 'aceite', resumo_pedido: { negocio: r.preparar_pedido.negocio, vende: r.preparar_pedido.vende } } : {}) };
    observarNaSombra({ conversaId, vid, msg, r });
    return saida;
  }

  /* (F3 do JEV) o modo sombra: o Haiku lê o turno em SEGUNDO PLANO, depois de tudo gravado, e só mede (app.jev_sombra, sem texto).
     Desligada (o padrão), sombra é null e nada acontece. Nunca lança, nunca espera: a resposta acima já está pronta */
  function observarNaSombra({ conversaId, vid, msg, r }) {
    if (!sombra) return;
    try {
      segundoPlano(sombra.observar({ conversaId, visitanteId: vid, requestId, mensagem: msg, textoDoModelo: r.sombra?.textoDoModelo ?? null,
        respostaFinal: r.sombra ? r.resposta : null, nicho: r.sombra?.nicho ?? null }));
    } catch (e) {
      console.error(JSON.stringify({ origem: 'jev_sombra', nivel: 'erro', request_id: requestId || null, evento: 'segundo plano recusou', erro: e?.name ?? 'erro' }));
    }
  }

  /* respostas + escolhas → recomendação e estimativa pelo motor, contra a tabela ATIVA (nada grava aqui) */
  async function pacote(corpo, opcoes) {
    const regras = await regrasAtivas(banco, opcoes);
    exigir(regras, 503, TABELA_EM_ATUALIZACAO);
    const tabela = regras.regras;
    const rec = (await classificar('recomendar_pacote', { respostas: corpo?.respostas, formatos: Object.keys(tabela.formatos), adicionais: Object.keys(tabela.adicionais) })).dados;
    exigir(!rec.erros, 400, 'Respostas inválidas.');
    const formato = typeof corpo?.formato === 'string' && Object.hasOwn(tabela.formatos, corpo.formato) ? corpo.formato : rec.formato;
    /* os adicionais da recomendação só entram se a pessoa ficou no formato recomendado; os extras dela vencem os da recomendação */
    /* (03/12) o extra que saiu da oferta, marcado numa aba aberta antes da troca, não entra na conta (a versão diferente avisa) */
    const adicionais = { ...(formato === rec.formato ? rec.adicionais : {}), ...semRetirados(extrasDoCorpo(corpo?.extras), tabela) };
    if (landingGrandeDemais(formato, adicionais, tabela)) throw new Recusa(400, LANDING_GRANDE, { formato_sugerido: 'institucional' });
    /* (tabela sem urgência, v7: uma aba aberta antes da troca ainda pode mandá-la; o preço sai sem ela e a versão diferente avisa) */
    const e = estimar({ formato, adicionais, urgencia: corpo?.urgencia === true && !!tabela.multiplicadores?.urgencia }, tabela);
    if (e.erros) throw new Recusa(400, e.erros[0]);
    return { regras, rec, e, formato };
  }

  /* os detalhes e o pedido (PR 2a): api/_vendas/fluxo-pedido.mjs */
  /* (spec 2026-11-15 §9) o pedido de saúde ou advocacia: o aviso ao dono diz o ramo (ciência, não aprovação: nada espera o dono) */
  const regulado = async (vid, conversaId) => { const est = await estado(vid, conversaId); return !!nichoReguladoDaSessao({ briefing: est.conversa?.briefing, mensagens: est.mensagens }); };
  const acoesDoPedido = criarAcoesDoPedido({ banco, visitante, segredoFreio, env, limites: limitesPedido, requestId, segundoPlano, regulado, canal, estado });
  /* os PASSOS DA VENDA (10/12): aviso só ao dono, só com o código do pedido, em segundo plano. Quem chama só chama depois de o passo estar gravado e uma vez por
     acontecimento; nada daqui chega ao cliente, e a falha do aviso (lançando, rejeitando ou o segundo plano recusando) só vai para o log, sem dado */
  function avisarPasso(passo, codigo, parcela) {
    if (codigo && SO_UMA_VEZ.has(passo)) {
      const chave = [passo, codigo, parcela || ''].join(':');
      if (PASSOS_JA_AVISADOS.has(chave)) return;
      if (PASSOS_JA_AVISADOS.size >= MAX_PASSOS_NA_MEMORIA) PASSOS_JA_AVISADOS.clear();
      PASSOS_JA_AVISADOS.add(chave);
    }
    const falhou = e => console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'aviso de passo não saiu', passo, erro: (e && e.name) || 'erro' }));
    try { segundoPlano(Promise.resolve().then(() => avisarDoPasso(env, { codigo, evento: passo, ...(parcela ? { parcela } : {}) })).catch(falhou)); }
    catch (e) { falhou(e); }
  }

  return {
    ...acoesDoPedido,
    ...criarAcoesDaRetomada({ banco, visitantes }),
    ...criarAcoesDosAjustes({ banco, visitante, estado, exigirNaoDescartado, avisarPasso }),
    ...criarAcoesDosExtras({ banco, visitante, estado, donoDaConversa, cartao }),
    ...criarAcoesDoMaterial({ banco, visitante, estado, armazem, segredoFreio, requestId, env, avisarPasso }),
    ...criarAcoesDoLink({ banco, visitante, visitantes, segredoFreio, env }),
    ...criarAcoesDaPrevia({ banco, visitante, estado, env, avisarPasso }),
    ...criarAcoesDoRecado({ banco, visitantes, segredoFreio, env, segundoPlano }),
    ...criarAcoesDoSite({ env, visitante, donoDaConversa, etapas: CONVERSA_ABERTA, requestId, leitor: leitorDeSite }),
    ...criarAcoesDaReacao({ ia, env, custoDoDia: () => banco('vendas_custo_dia', { org_slug: ORG }).then(d => d.custo_usd), visitante, donoDaConversa, etapas: CONVERSA_ABERTA, gravarChamadas, somarCusto, segundoPlano, requestId, regras: () => regrasAtivas(banco, CACHE) }),

    /* começar: cria o visitante anônimo e a conversa, com a origem da visita (das métricas, sem dado pessoal) */
    async sessao({ corpo }) {
      const s = await visitantes.criar();
      exigir(s, 503, 'Serviço indisponível. Tente de novo em instantes.');
      const o = corpo && typeof corpo === 'object' ? corpo : {};
      const c = await banco('vendas_iniciar', {
        org_slug: ORG, visitante_id: s.visitante_id,
        origem_meio: ORIGENS.includes(o.meio) ? o.meio : 'direto', origem_fonte: rotuloLivre(o.fonte, 40).toLowerCase(),
        campanha: rotuloLivre(o.campanha, 80), termo: rotuloLivre(o.termo, 80),
        codigo_visita: /^[ACDEFGHJKMNPQRTUVWXY34679]{5}$/.test(o.codigo || '') ? o.codigo : null
      });
      return { token: s.token, refresh: s.refresh, expira_em: s.expira_em, conversa_id: c.conversa_id };
    },

    async renovar({ corpo }) {
      const s = await visitantes.renovar(corpo && corpo.refresh);
      exigir(s, 401, 'Sessão expirada.');
      return { token: s.token, refresh: s.refresh, expira_em: s.expira_em };
    },

    async estado({ request, query }) {
      const vid = await visitante(request);
      exigir(ehUuid(query.get('conversa')), 400, 'Conversa inválida.');
      const { fila_confirmados: naFilaBruta, ...e } = await estado(vid, query.get('conversa'));
      delete e.conversa.custo_ia_usd;   /* (métrica interna) */
      /* (PR #173, A1) fila cheia no modo api: antes de esconder o formulário, solta o pedido abandonado (direção que não vai mais terminar) */
      let naFila = naFilaBruta;
      if (modo === 'api' && Number(naFilaBruta) >= limitesPedido.fila_confirmados && await varrerAbandonadas() > 0) {
        naFila = (await estado(vid, query.get('conversa'))).fila_confirmados;   /* (N4) a fila de verdade depois da varredura, não uma conta de cabeça */
      }
      /* (PR 2a) a tela oferece o recado ANTES dos detalhes quando a fila do dono está cheia; o número em si é interno */
      /* (PR 3b-2, M5) a entrega só aparece com o interruptor ligado; desligado, a tela mostra a saída pelo recado */
      if (!entregaLigada(env)) delete e.entrega;
      /* (avisos automáticos) com BZ_AVISOS ligado a tela sabe se já há e-mail dos avisos (o e-mail inteiro, só para o dono da conversa: quem o digitou confere cada
         letra). Em pedido aberto o cliente pode informar, trocar e tirar; suspenso ou concluído, só tirar (a retirada vale em qualquer passo) */
      if (e.entrega && avisosHabilitados(env) && PASSOS_DOS_AVISOS.includes(e.entrega.passo)) {
        let v = null;
        try { v = await banco('vendas_aviso_email_ver', { conversa_id: query.get('conversa'), visitante_id: vid }); } catch { /* sem a leitura, a tela só mostra o campo vazio */ }
        const pode = PASSOS_ABERTOS.includes(e.entrega.passo), tem = !!(v && v.tem);
        if (pode || tem) e.entrega.avisos = { tem, pode_trocar: pode, ...(tem ? { email: String(v.email) } : {}) };
      }
      /* (peças da conversa, fatia 1) o painel é derivado do briefing, em esquema fechado, a cada leitura: nada novo no banco */
      /* (planta viva, PR 2a) planta, leitura e planta_pedidos NUNCA saem de conversa.briefing (flag ligada ou não): plano gravado com a flag desligada não pode
         aparecer na resposta. Com a flag ligada o estado devolve, ao lado do painel, a planta e a leitura REVALIDADAS (motivos e tentativas ficam no banco)
         e planta_editavel (o preço ainda aberto). Sem nenhuma das chaves no briefing, o objeto é o mesmo de antes: a resposta é byte a byte a de hoje */
      const briefingBruto = e.conversa?.briefing;
      const briefingLimpo = semChavesDaPlanta(briefingBruto);
      if (e.conversa && briefingLimpo !== briefingBruto) e.conversa = { ...e.conversa, briefing: briefingLimpo };
      const planta = plantaLigada(env) ? ((regulado) => ({ planta: montarPlanta(briefingBruto, { regulado, turnos: e.conversa?.turnos, mensagensNaJanela: (e.mensagens || []).length }), leitura: leituraParaTela(briefingBruto, { regulado }), planta_editavel: precoAberto(e.conversa?.etapa, e.pedido?.status) }))(!!nichoDaSessao({ briefing: e.conversa?.briefing, mensagens: e.mensagens })) : null;
      /* (03/12) o que a tabela ativa não vende (api/_vendas/oferta.mjs): o painel não o lista como parte do site, e a tela recebe a lista
         só quando difere do padrão dela. Sem a tabela, fica o padrão (tudo escondido) */
      const fora = foraDaOferta((await regrasAtivas(banco, CACHE).catch(() => null))?.regras ?? null);
      /* (dono, 15/11) com os modelos prontos, o Zero recomenda um, pelo objetivo que a pessoa deu (regra fixa, api/_vendas/recomendacao.mjs) */
      const recomendacao = recomendar(e.conversa?.briefing, e.direcoes);
      /* (opção a do dono, revisão de segurança) o aviso do conselho que ainda não foi dito: o cartão que abre o pedido o mostra, sem turno de modelo */
      const nichoDoAviso = e.estimativa ? (nichoDaSessao({ briefing: briefingBruto, mensagens: e.mensagens }) || (nichoReguladoDaSessao({ briefing: briefingBruto, mensagens: e.mensagens }) ? NICHO_GENERICO : null)) : null;
      const avisoNoCartao = nichoDoAviso && avisoPendente(nichoDoAviso, jaDito(e.mensagens)) ? avisoFixo(nichoDoAviso) : null;
      return { ...e, ...(recomendacao ? { recomendacao } : {}), ...(avisoNoCartao ? { aviso_conselho: avisoNoCartao } : {}), painel: montarPainel(e.conversa?.briefing, { regulado: !!nichoDaSessao({ briefing: e.conversa?.briefing, mensagens: e.mensagens }), fora }), ...(ehOPadraoDaTela(fora) ? {} : { fora_da_oferta: fora }), fila_cheia: Number(naFila) >= limitesPedido.fila_confirmados, modo_direcoes: modo, entrega_ligada: entregaLigada(env),
        ...(planta ? { ...(planta.planta ? { planta: planta.planta } : {}), ...(planta.leitura ? { leitura: planta.leitura } : {}), planta_editavel: planta.planta_editavel, ...(reacaoLigada(env) ? { reacao: true, ...coerenciaNoEstado(briefingBruto, e.mensagens) } : {}) } : {}),
        /* (fluxo novo, spec §2) a tela segura o valor até o caso ser entendido; fora do fluxo novo a chave não existe (a resposta é a de hoje) */
        ...(fluxoConversa(briefingBruto) ? { valor_liberado: valorLiberado({ briefing: briefingBruto, estimativa: e.estimativa, mensagens: e.mensagens }) } : {}),
        /* (orçamento no chat, parte 1) sem os toques, o desenho de cima nasce do que o Zero registrou: as respostas da tela, só códigos das listas fechadas */
        ...desenhoDoBriefing(briefingBruto) };   /* (a tela troca "alguns minutos" por "até 24 horas úteis") */
    },

    /* o catálogo público da tabela ativa (o "Quer ajustar?"): só com a sessão e a conversa deste visitante, antes do contato */
    async catalogo({ request, query }) {
      const vid = await visitante(request);
      exigir(ehUuid(query.get('conversa')), 400, 'Conversa inválida.');
      await donoDaConversa(vid, query.get('conversa'), ETAPAS_PACOTE);   /* (de outro visitante: 404; depois do contato: 409) */
      exigir(!freioCatalogo(query.get('conversa')), 429, 'Muitas consultas seguidas. Espere um pouco ou deixe um recado.');
      const regras = await regrasAtivas(banco, CACHE);
      exigir(regras, 503, TABELA_EM_ATUALIZACAO);
      return { versao: regras.id, ...catalogoPublico(regras.regras, { formato: query.get('formato'), ramo: query.get('ramo') }) };
    },

    /* o preço ao vivo: calcula, NÃO grava (spec §3) */
    async simular({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      await donoDaConversa(vid, corpo.conversa_id, ETAPAS_PACOTE);   /* (antes do freio: ninguém gasta a cota da conversa de outro) */
      exigir(!freioSimular(corpo.conversa_id), 429, 'Muitas simulações seguidas. Espere um pouco ou deixe um recado.');
      const { regras, rec, e } = await pacote(corpo, CACHE);
      const recomendacao = publicaRec(rec);
      if (e.encaminhar_diagnostico) return { versao: regras.id, recomendacao, estimativa: null, diagnostico: { itens: e.itens_diagnostico.map(i => nomeDeTela(i.chave, i.nome)) } };
      return { versao: regras.id, recomendacao, estimativa: cartao(e), diagnostico: null };
    },

    /* grava o pacote UMA vez, com a versão da tabela que a pessoa viu (spec §3 e §7) */
    async confirmarPacote({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      const dono = await donoDaConversa(vid, corpo.conversa_id, ETAPAS_PACOTE);
      exigir(!freioConfirmar(corpo.conversa_id), 429, 'Muitas tentativas seguidas. Espere um pouco ou deixe um recado.');
      /* (fluxo novo sem consultor, spec §4) as sugestões tocadas no passo 4 viram a situação de hoje, pelos rótulos da lista fechada */
      const sit = corpo?.respostas && corpo.respostas.situacao !== undefined ? respostasParciais({ situacao: corpo.respostas.situacao }) : null;
      exigir(!sit || !sit.erro, 400, sit && sit.erro);
      const situacao = sit && sit.dados.situacao ? situacaoDeCodigos(sit.dados.situacao) : null;
      let { regras, rec, e, formato } = await pacote(corpo, CACHE);
      if (corpo?.versao !== regras.id) {
        /* a tabela guardada pode ter até 30 s: antes de dizer que a versão mudou, confere no banco. A leitura sem cache também
           renova o guardado. Só então vale o 409, e com a versão de agora (nunca com a que estava guardada) */
        ({ regras, rec, e, formato } = await pacote(corpo));
        if (corpo?.versao !== regras.id) throw new Recusa(409, TABELA_MUDOU, { versao_nova: regras.id });
      }
      exigir(!e.encaminhar_diagnostico, 409, 'Esse pacote precisa de uma conversa. Deixe um recado.');
      /* o mesmo pacote de novo (duplo toque, outra aba): nada a gravar (PR37-S3) */
      if (dono.estimativa && dono.estimativa.regras_id === regras.id && mesmoJson(dono.estimativa.fatores, e.fatores)) return { estimativa: cartao(e) };
      try {
        await banco('vendas_registrar_respostas', { conversa_id: corpo.conversa_id, visitante_id: vid,
          briefing: limparAtualizacao({ ...respostasParaBriefing(rec.respostas, formato), ...(situacao ? { situacao_atual: situacao } : {}) }), confianca: CONFIANCA_FORMULARIO });
        await banco('vendas_registrar_estimativa', { conversa_id: corpo.conversa_id, visitante_id: vid, regras_id: regras.id, fatores: e.fatores,
          valor_total: e.valor_total, sinal: e.sinal, prazo_dias: e.prazo_dias, fase: e.fase, detalhes: e });
      } catch (x) {
        if (!(x instanceof ErroBanco && x.codigo === '55000')) throw x;
        /* a tabela foi trocada há instantes (entre a leitura e a gravação) ou a conversa andou em outra aba */
        esquecerRegras();
        const agora = await regrasAtivas(banco);
        if (agora && agora.id !== regras.id) throw new Recusa(409, TABELA_MUDOU, { versao_nova: agora.id });
        throw new Recusa(409, PACOTE_FECHADO);
      }
      return { estimativa: cartao(e) };
    },

    /* um turno de conversa com o agente */
    async mensagem({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      /* (fluxo novo) as respostas tocadas, opcionais: esquema fechado, sem padrão; o erro não repete o valor */
      const resp = corpo?.respostas === undefined || corpo?.respostas === null ? null : respostasParciais(corpo.respostas);
      exigir(!resp || !resp.erro, 400, resp && resp.erro);
      /* (P1a da identidade) as cores do logo só valem com o interruptor ligado; desligado, o campo é tão desconhecido quanto qualquer outro (400, como hoje) */
      exigir(!resp || !resp.dados.cores || identidadeLigada(env), 400, 'Resposta fora da lista.');
      const msg = limparMensagem(corpo?.texto);
      exigir(msg, 400, 'Escreva uma mensagem de até 2.000 caracteres.');
      let est = await estado(vid, corpo.conversa_id);
      exigir((canal === 'zap' ? CONVERSA_ABERTA_ZAP : CONVERSA_ABERTA).includes(est.conversa.etapa), 409, 'Agora o seu orçamento segue pelas etapas abaixo da conversa.');
      if (resp) {
        /* só com o preço aberto: depois do pedido, ninguém reescreve o ramo ou os objetivos que o gerador e o painel leem */
        exigir(ETAPAS_PACOTE.includes(est.conversa.etapa) && precoAberto(est.conversa.etapa, est.pedido?.status), 409, 'Agora o seu orçamento segue pelas etapas abaixo da conversa.');
        if (msg.startsWith(MOLDE_MUDAR)) exigir(ehFalaDoMudar(msg, resp.dados), 400, 'Resposta fora da lista.');
        const fusao = fundirRespostas(est.conversa.briefing, resp.dados);
        if (fusao.mudou) exigir(mudancasFeitas(est.conversa.briefing) < MUDAR_MAX, 429, MUDAR_DEMAIS);
        if (resp.injecao) await banco('vendas_registrar_evento', { conversa_id: corpo.conversa_id, visitante_id: vid, tipo: 'tentativa_bloqueada' }).catch(() => {});
        est = { ...est, conversa: { ...est.conversa, briefing: fusao.briefing } };
      }
      /* (orçamento no chat, parte 1) sem os toques, a trava do preço não pode depender deles: com a chave, a 1ª mensagem ESCRITA da conversa nova marca o
         fluxo novo (sem fluxo_toques: nada foi tocado) e vale o portão que já existe (valorLiberado). Nunca no Zap, nunca numa conversa que já andou */
      if (marcaFluxoEscrito(est, resp)) est = { ...est, conversa: { ...est.conversa, briefing: { ...(est.conversa.briefing || {}), fluxo_conversa: true } } };
      const respondeDor = !!(resp && resp.dados.responde === 'dor');
      exigir(est.conversa.turnos < TETOS.turnos_por_conversa, 429, 'Esta conversa ficou longa. Deixe um recado: seu briefing já está salvo.');
      await dentroDoCusto(est);
      const regras = await regrasAtivas(banco);
      exigir(regras, 503, 'A tabela de valores está em atualização. Seu briefing está salvo; deixe um recado.');
      /* (mapa vivo, Fase 3, PR 3b) o esboço firme que a tela mostrou: só { acao, peca } da tabela do aparelho, e nunca o que está fora da
         oferta; qualquer outra coisa é ignorada (nunca vira plano) */
      const rascunho = rascunhoDoCorpo(corpo?.rascunho, foraDaOferta(regras.regras));
      if (pareceInjecao(msg)) await banco('vendas_registrar_evento', { conversa_id: corpo.conversa_id, visitante_id: vid, tipo: 'tentativa_bloqueada' }).catch(() => {});
      await reservarIa(corpo.conversa_id, vid, request);
      try {
        /* (planta viva) todo turno com a flag ligada e o preço aberto reserva o pior caso de 4 chamadas (a planta e a leitura, que já vem no 1º turno, dividem as rodadas); os outros, a reserva de sempre */
        const papelDaReserva = plantaLigada(env) && precoAberto(est.conversa.etapa, est.pedido?.status) ? 'conversa_planta' : 'conversa';
        return await comReserva(corpo.conversa_id, vid, papelDaReserva, () => turno(vid, corpo.conversa_id, est, regras, msg, { respondeDor, rascunho }));
      } finally {
        await banco('vendas_liberar_ia', { conversa_id: corpo.conversa_id, visitante_id: vid }).catch(() => {});
      }
    },

    /* pedir as 3 direções (devolve os ids; o navegador pede cada uma em paralelo). (PR 2a) Só com o pedido CONFIRMADO
       pelo WhatsApp, nos dois modos (decisão D2): sem pedido (o caminho antigo) ou esperando a confirmação, nada nasce.
       Uma frase por situação (aguardando, encerrado, arquivado); o banco também recusa (vendas_iniciar_geracao) */
    async gerar({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      const est = await estado(vid, corpo.conversa_id);
      const semConfirmacao = recusaDoGerar(est.pedido);
      if (semConfirmacao) throw semConfirmacao;
      /* (fila manual: não há gasto de API; o disjuntor ou o teto da IA não barram quem acabou de deixar o WhatsApp) */
      if (modo !== 'manual') await dentroDoCusto(est);
      /* no modo manual, uma geração por conversa: a 2ª só por pedido explícito ao dono (spec §0) */
      return banco('vendas_iniciar_geracao', { conversa_id: corpo.conversa_id, visitante_id: vid, max_geracoes: modo === 'manual' ? 1 : TETOS.geracoes_por_conversa })
        .catch(semMaisGeracoes);
    },

    /* gerar UMA direção (cabe nos 300 s da função) */
    async gerarDirecao({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id) && ehUuid(corpo?.direcao_id), 400, 'Dados inválidos.');
      const est = await estado(vid, corpo.conversa_id);
      exigirNaoDescartado(est);
      /* direção já pronta ou que falhou: nada a gerar, nada a reservar (o pedido que não custa modelo não segura a trava
         das reservas — revisão de segurança do PR 15) */
      const atual = (est.direcoes || []).find(d => d.id === corpo.direcao_id);
      exigir(atual, 404, 'Não encontrado.');
      if (atual.status !== 'gerando') return { status: atual.status };
      /* fila manual: nada a gerar aqui, o dono entrega pelo painel (vendas_concluir_direcao) */
      if (modo === 'manual') return { status: 'na_fila' };
      /* em geração por outro pedido (o navegador repede a cada 60 s): responde sem entrar na trava da organização
         (revisão de segurança do PR 16). Só a consulta ainda inexistente (migration a aplicar) segue para reivindicar */
      const emAndamento = () => banco('vendas_direcao_em_andamento', { conversa_id: corpo.conversa_id, visitante_id: vid, direcao_id: corpo.direcao_id, vence_s: POSSE_VIVA_S })
        .catch(e => { if (e && (e.codigo === '42883' || e.codigo === 'PGRST202')) return null; throw e; });
      const andamento = await emAndamento();
      if (andamento && andamento.em_andamento) return { status: 'em_andamento' };
      await dentroDoCusto(est);   /* (o Opus é a chamada mais cara: confere antes) */
      return comReserva(corpo.conversa_id, vid, 'geracao', async () => {
        const p = await banco('vendas_reivindicar_direcao', { conversa_id: corpo.conversa_id, visitante_id: vid, direcao_id: corpo.direcao_id, vence_s: POSSE_NUNCA_VENCE_S });
        if (!p.reivindicada) {
          if (p.status !== 'em_andamento') return { status: p.status };
          /* já foi reivindicada: ou outro pedido a está gerando agora, ou a chamada morreu (a aba fechou e a Cloudflare cortou o pedido). Morta: o Opus pode ter
             cobrado o que gerou até o corte, e nenhuma conta enxerga isso; soma o valor da reserva, falha a direção e deixa a pessoa refazer pela 2ª geração */
          const viva = await emAndamento();
          /* (N5) sem resposta da consulta (a função ainda não existe no banco): na dúvida a posse é de quem a tomou, falha fechada */
          if (!viva || viva.em_andamento) return { status: 'em_andamento' };
          /* o outro pedido terminou entre a reivindicação e esta conferência (pronta ou falhou): não é chamada morta, devolve o que ficou */
          if (viva.status && viva.status !== 'gerando') return { status: viva.status };
          /* o gasto da chamada cortada já está em app.ia_chamadas (registrarProvisorio, na reivindicação): aqui só entra na conta da conversa */
          await somarCusto(corpo.conversa_id, vid, reservaUsd('geracao'));
          await banco('vendas_concluir_direcao', { direcao_id: corpo.direcao_id, erro: 'geração interrompida (a página foi fechada antes de terminar)' });
          await soltarDaFila(vid, corpo.conversa_id);
          return { status: 'falhou', mensagem: RECUPERACAO };
        }
        /* (N1) o gasto provisório entra no registro ANTES do Opus: sem a marca, o modelo não é chamado (a direção, já reivindicada, falha e a pessoa refaz) */
        try { await registrarProvisorio(corpo.conversa_id, vid); }
        catch (x) {
          console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'gasto provisório da geração não gravado: não chama o modelo', codigo: (x && x.codigo) || 'interno' }));
          await banco('vendas_concluir_direcao', { direcao_id: p.direcao_id, erro: 'não foi possível gerar (registro)' });
          await soltarDaFila(vid, corpo.conversa_id);
          return { status: 'falhou', mensagem: RECUPERACAO };
        }
        try {
          /* (spec 2026-11-15 §5) saúde e advocacia: as regras do conselho no prompt e a conferência antes de gravar */
          const nicho = nichoReguladoDaSessao({ briefing: p.briefing, mensagens: est.mensagens });
          /* (03/12) o que os modelos não podem prometer (a tabela ativa não vende e este orçamento não cobrou); sem a tabela, nada disso */
          const ativa = await regrasAtivas(banco, CACHE).catch(() => null);
          const g = await gerarDirecaoGarantida({ ia, briefing: p.briefing, estrategia: p.estrategia, numero: p.numero, fatores: p.fatores, nicho, semente: String(corpo.conversa_id), identidade: identidadeLigada(env), hoje: new Date().toISOString().slice(0, 10), semOferta: naoPrometer(ativa?.regras ?? null, p.fatores),
            aoCair: ({ etapa, motivo }) => console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso', request_id: requestId || null, evento: 'degrau da geração caiu', etapa, motivo })) });
          if (g.degrau !== 'opus') console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso', request_id: requestId || null, evento: 'direção de reserva usada', degrau: g.degrau, motivos: g.motivos }));
          await somarCusto(corpo.conversa_id, vid, g.custo_usd);   /* (antes de gravar: a Opus já cobrou, dê certo ou não a gravação) */
          const fim = await banco('vendas_concluir_direcao', { direcao_id: p.direcao_id, conteudo: g.direcao, modelo: g.modelo });
          await soltarDaFila(vid, corpo.conversa_id);
          /* (N2) a direção já tinha sido fechada por fora (a varredura de abandonados, que não sabe há quanto tempo a chamada corre): o conteúdo não foi gravado,
             então não se diz "pronta" a um modelo que não existe; a pessoa refaz pela 2ª geração */
          if (fim && fim.ignorado && fim.status !== 'pronta') return { status: 'falhou', mensagem: RECUPERACAO };
          return { status: 'pronta' };
        } catch (e) {
          const motivo = e instanceof ErroIA ? e.motivo : 'falha';
          if (e instanceof ErroIA) await somarCusto(corpo.conversa_id, vid, e.custo_usd);
          await banco('vendas_concluir_direcao', { direcao_id: p.direcao_id, erro: 'não foi possível gerar (' + motivo + ')' });
          await soltarDaFila(vid, corpo.conversa_id);
          if (e instanceof ErroIA) return { status: 'falhou', mensagem: RECUPERACAO };
          throw e;
        }
      });   /* (o registro da chamada é gravado UMA vez, no finally de comReserva, antes de a reserva sair) */
    },

    async escolher({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id) && ehUuid(corpo?.direcao_id), 400, 'Dados inválidos.');
      const est = await estado(vid, corpo.conversa_id);
      exigirNaoDescartado(est);
      const r = await banco('vendas_escolher', { conversa_id: corpo.conversa_id, visitante_id: vid, direcao_id: corpo.direcao_id });
      if (!est.escolha) avisarPasso('modelo_escolhido', est.pedido?.codigo);   /* (trocar de modelo, tocar de novo ou escolher numa geração nova não é outro acontecimento) */
      return r;
    },

    /* o escopo final (montado pelo código; o preço é o da última estimativa, conferido pelo banco) */
    async escopo({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      const est = await estado(vid, corpo.conversa_id);
      exigirNaoDescartado(est);
      exigir(est.escolha && est.estimativa, 409, 'Escolha uma direção antes.');
      const direcao = est.versao_final || est.direcoes.find(d => d.id === est.escolha.direcao_id)?.conteudo;
      exigir(direcao, 409, 'Escolha uma direção antes.');
      /* quem volta depois que a retenção de 2 meses apagou o resumo do caso e os pedidos de ajuste (o contato fica 12
         meses): o escopo sairia sem o que foi combinado; melhor recomeçar (revisão técnica do PR 35) */
      const apagado = !Object.keys(est.conversa.briefing || {}).length || (est.alteracoes || []).some(a => a.pedido === '[apagado]');
      exigir(!apagado, 409, 'Este orçamento ficou parado por muito tempo e parte do que você contou foi apagada pelo nosso prazo de privacidade. Comece um novo orçamento ou deixe um recado.');
      const aplicadas = est.alteracoes.filter(a => a.status === 'aplicada').flatMap(a => (a.mudancas || []).filter(m => m.aplicada));
      /* (PR 3a) dos pedidos livres o resumo recebe só a situação (o texto da pessoa fica fora do contrato: spec §7) */
      const pedidosLivres = est.alteracoes.filter(a => a.origem === 'livre').map(a => ({ status: a.status }));
      const { titulo, escopo } = montarEscopo({ estimativa: est.estimativa.detalhes, direcao, alteracoesAplicadas: aplicadas, briefing: est.conversa.briefing, pedidosLivres });
      const r = await banco('vendas_apresentar_escopo', { conversa_id: corpo.conversa_id, visitante_id: vid, titulo, escopo, estimativa_id: est.estimativa.id });
      return { ...r, titulo, escopo };
    },

    /* a confirmação explícita (e a concordância para começar dentro dos 7 dias, CDC art. 49) */
    async confirmar({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id) && ehUuid(corpo?.proposta_id), 400, 'Dados inválidos.');
      exigir(corpo?.confirmo === true, 400, 'É preciso confirmar o escopo.');
      /* (17/12, dono) as condições de /condicoes fazem parte do que se confirma: só a versão vigente, e o banco grava a versão e o hash
         (calculado do texto da página, js/orcamento-rotulos.js; o cliente só diz qual viu). Uma aba velha recebe 409 e recarrega */
      exigir(condicoesVigentes(corpo?.condicoes_versao), 409, CONDICOES_MUDARAM);
      return banco('vendas_confirmar_escopo_com_condicoes', { conversa_id: corpo.conversa_id, visitante_id: vid, proposta_id: corpo.proposta_id, confirmo: true,
        inicio_imediato: corpo.inicio_imediato === true, condicoes_versao: VERSAO_CONDICOES, condicoes_hash: HASH_CONDICOES });
    },

    /* pagar o sinal (Pix ou cartão) pelo serviço de pagamentos. O navegador escolhe o MEIO e manda os dados do
       pagador e o token do cartão; o VALOR vem da proposta aceita, no banco (o corpo nunca define valor) */
    async pagar({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      exigir(pagamentos, 503, 'O pagamento online ainda não está disponível. Deixe um recado, com o seu WhatsApp ou e-mail, que a gente envia o link.');
      /* sem contato (ou com o contato anonimizado pela retenção de 12 meses), o cliente nasceria sem nome nem telefone */
      const est = await estado(vid, corpo.conversa_id);
      exigirNaoDescartado(est);
      exigirRestanteAberto(est, corpo, env);
      if (!est.conversa.tem_contato) throw new Recusa(409, 'Antes de pagar, precisamos do seu contato de novo: deixe um recado por aqui: ele chega junto com o seu pedido.', { recado: true });
      /* como estava a parcela ANTES (só no Pix): é o que diz se já houve um QR, para o aviso ao dono não repetir. Falhar aqui não impede pagar */
      const antes = corpo?.metodo === 'pix'
        ? await Promise.resolve().then(() => pagamentos.estado({ conversa_id: corpo.conversa_id, visitante_id: vid })).catch(() => null) : null;
      let r;
      try {
        r = await pagamentos.iniciar({ conversa_id: corpo.conversa_id, visitante_id: vid, metodo: corpo?.metodo, pagador: corpo?.pagador, cartao: corpo?.cartao });
      } catch (e) {
        /* o restante, recusado pelo banco (55000: a entrada estornada ou contestada, o pagamento já feito, em verificação…). Decide o CÓDIGO, nunca a mensagem: no transporte de
           produção ela é só "rpc nome: HTTP status". A equipe resolve; a pessoa lê uma frase e sai pelo recado */
        if (est.conversa.etapa === 'em_producao' && e instanceof ErroBanco && e.codigo === '55000') throw new Recusa(409, RESTANTE_TRAVADO, { recado: true });
        throw e;
      }
      /* o Pix gerado e ainda não pago: o mesmo QR de novo, ou um novo no lugar de um vencido, não avisa outra vez. Prova de que o anterior chegou a ter QR: `expira_em`,
         ou o status `aguardando` (o QR achado pela consulta ao provedor não traz `expira_em`). Se o QR surgir só pela atualização da tela, o aviso não sai: aceito */
      const nova = r?.tentativa, anterior = antes?.tentativa;
      if (nova?.metodo === 'pix' && nova.status === 'aguardando' && !(anterior?.metodo === 'pix' && (anterior.expira_em || anterior.status === 'aguardando'))) {
        avisarPasso('pix_gerado', est.pedido?.codigo, r.parcela === 'saldo' ? 'restante' : 'entrada');
      }
      return r;
    },

    /* (20/11) a desistência pelo cliente, dentro dos 7 dias (CDC art. 49): a entrada volta inteira pelo Pix. O corpo só traz a conversa e o "confirmo" do SEGUNDO clique
       (o painel de confirmação); valor, order, prazo e se pode ficam no servidor e no banco (api/_pagamentos/desistencia.mjs, app.desistencia_preparar) */
    async desistir({ request, corpo }) {
      const vid = await visitante(request);
      exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
      if (!entregaLigada(env)) throw new Recusa(503, FRASE_DESLIGADA, { recado: true });   /* (o interruptor da entrega vale antes de qualquer outra frase, como nas outras ações do pedido) */
      exigir(corpo?.confirmo === true, 400, 'Confirme o cancelamento para continuar.');
      exigir(pagamentos && typeof pagamentos.desistir === 'function', 503, 'O cancelamento por aqui não está disponível agora. Deixe um recado.');
      return pagamentos.desistir({ conversa_id: corpo.conversa_id, visitante_id: vid });
    },

    /* o estado do pagamento (a página consulta enquanto espera; o provedor é consultado no máximo a cada 10 s) */
    async pagamento({ request, query }) {
      const vid = await visitante(request);
      exigir(ehUuid(query.get('conversa')), 400, 'Conversa inválida.');
      exigir(pagamentos, 503, 'O pagamento online ainda não está disponível.');
      return pagamentos.estado({ conversa_id: query.get('conversa'), visitante_id: vid }, { atualizarProvedor: true });
    }
  };
}

/* o que o cartão da estimativa mostra (do motor; o modelo nunca escreveu estes números) */
export function cartao(e) {
  return {
    formato: e.formato.nome, valor_total: e.valor_total, sinal: e.sinal, sinal_percentual: e.sinal_percentual, prazo_dias: e.prazo_dias, fase: e.fase,
    itens: e.itens.map(i => ({ chave: i.chave, nome: i.nome, qtd: i.qtd })), fase_seguinte: e.fase_seguinte ? { itens: e.fase_seguinte.itens.map(i => ({ chave: i.chave, nome: i.nome, qtd: i.qtd })), valor_estimado: e.fase_seguinte.valor_estimado } : null
  };
}
