/* ==========================================================================
   CAMADA DE IA — configuração (um lugar só; docs/fase2/01-ARQUITETURA.md).
   Decisão do dono (2026-10-31): o ZERO (o consultor do site) conversa com o Claude
   Sonnet 5.5 em esforço médio; a extração do briefing, o atendente do cliente e as
   chamadas baratas seguem no Haiku 5.5. Antes (modo econômico, 2026-10-08) a conversa
   também era do Haiku. Os tetos abaixo foram revistos para o custo do Sonnet.
   Decisão do dono (2026-10-06): Claude Opus 5.5 com esforço alto na geração
   das 3 direções ("tão boas que se vendam sozinhas"). MODO ECONÔMICO (dono,
   2026-10-08, até haver dinheiro para a API): a conversa e a extração do
   briefing no Claude Haiku 5.5 (~20× mais barato que o Sonnet 5.5). Os
   ajustes do modelo escolhido (PR 3a) não chamam IA: opções prontas e pedido
   escrito para o dono (api/_vendas/fluxo-ajustes.mjs).
   Preços oficiais por milhão de tokens (cache de 2026-10-06 da referência da
   API), usados só para MEDIR o custo de cada conversa e aplicar os tetos —
   não para cobrar ninguém.
   ========================================================================== */
import { ambienteDe } from '../_ambiente.mjs';
export const PAPEIS = {
  conversa: { modelo: 'claude-sonnet-5-5', esforco: 'medium', max_tokens: 4000, timeout_ms: 45000 },
  extracao: { modelo: 'claude-haiku-5-5', esforco: 'low', max_tokens: 3000, timeout_ms: 45000 },
  /* o atendente do site do cliente: resposta curta, sem pensar muito; o código confere tudo o que sai (api/_atendente/agente.mjs) */
  atendente: { modelo: 'claude-haiku-5-5', esforco: 'low', max_tokens: 800, timeout_ms: 15000, tentativas: 0 },
  /* (mapa vivo, fase 1b) a anotação enquanto a pessoa digita: uma frase, rápida, sem nova tentativa (a tela não espera por ela). No registro
     (app.ia_chamadas, que só aceita os três papéis do banco) entra como 'extracao' (fluxo.mjs, PAPEL_NO_REGISTRO) */
  /* max_tokens 260 (era 200; Desenho sob medida, Fase 3): a reação mais cheia com peças, lugar e lacuna tem ~285 caracteres (~145 tokens no pior caso estimado); docs/testes/reacao-max-tokens.test.mjs */
  reacao: { modelo: 'claude-haiku-5-5', esforco: 'low', max_tokens: 260, timeout_ms: 4000, tentativas: 0 },
  /* (sem nova tentativa automática do SDK: 2 × 240 s não cabem nos 300 s da função; a tela oferece "gerar de novo". No nicho regulado o gerador faz 2ª chamada
     só se couber em 280 s, e a posse da direção dura 10 min (fluxo.mjs, POSSE_VIVA_S), mais que os ~6,5 min do pior caso) */
  geracao: { modelo: 'claude-opus-5-5', esforco: 'high', max_tokens: 24000, timeout_ms: 190000, tentativas: 0 }
};
/* (17/11, o dono viu um modelo falhar na tela: nunca mais) o Opus ganha 190 s e deixa 90 s da função para a RESERVA: o mesmo pedido no Sonnet 5.5 (70 s), pedido com
   { reserva: true }. O papel segue 'geracao' (o registro das chamadas, app.ia_chamadas, só aceita os três papéis do banco). Se a reserva também cair, o código monta a
   direção (api/_vendas/reserva.mjs): o visitante nunca vê falha (gerarDirecaoGarantida, gerador.mjs) */
export const RESERVA_DO_PAPEL = { geracao: { modelo: 'claude-sonnet-5-5', esforco: 'medium', max_tokens: 12000, timeout_ms: 70000, tentativas: 0 } };
export const TENTATIVAS_PADRAO = 2;

/* as três direções: geradas pela API na hora ("api") ou produzidas pelo dono no Claude Code, em até 24 horas úteis
   ("manual", a fila do dono). BZ_DIRECOES nas vars do wrangler.jsonc; lido a cada uso. A produção gera pela API desde a
   decisão do dono de 2026-11-15 (de 2026-10-08 até ali era "manual", sem verba para a API); o staging e as prévias seguem
   "manual". Sem chave da Anthropic os modelos saem SEMPRE pela fila manual (spec do orçamento sem IA §7); o simulador local
   (BZ_IA=simulada / BZ_LOCAL=1) continua gerando para os testes e o servidor local. A mesma condição de criarIA
   (api/_ia/provedor.mjs): na produção o simulador nunca liga, então lá "simulada" sem chave também é fila
   manual (senão as direções ficariam presas em "gerando", sem modelo para gerá-las) */
export const modoDirecoes = (env = process.env) => {
  if (String(env.BZ_DIRECOES || '').trim().toLowerCase() === 'manual') return 'manual';
  if (env.ANTHROPIC_API_KEY) return 'api';
  const simulada = env.BZ_LOCAL === '1' || env.BZ_IA === 'simulada';
  return simulada && ambienteDe(env) !== 'producao' ? 'api' : 'manual';
};

/* US$ por milhão de tokens: entrada, saída, leitura de cache, escrita de cache (~1,25× a entrada). `longo`: a tabela que
   vale quando a entrada inteira do pedido (sem cache + lida + escrita) passa de `ate_tokens` */
export const PRECO_POR_MILHAO = {
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, cache_leitura: 0.01, cache_escrita: 0.125,
    ate_tokens: 100000, longo: { entrada: 0.5, saida: 2.5, cache_leitura: 0.05, cache_escrita: 0.625 } },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cache_leitura: 0.2, cache_escrita: 2.5 },
  /* o reserva do Zero na queda do Sonnet 5.5 (MODELO_RESERVA, abaixo): mesmo preço por token */
  'claude-sonnet-5': { entrada: 2, saida: 10, cache_leitura: 0.2, cache_escrita: 2.5 },
  'claude-opus-5-5': { entrada: 4, saida: 20, cache_leitura: 0.2, cache_escrita: 5 },
  'claude-haiku-4-5': { entrada: 1, saida: 5, cache_leitura: 0.1, cache_escrita: 1.25 }
};

/* o fallback do servidor (beta server-side-fallback-2026-07-01, modo "default") existe só nestes; no Haiku 5.5 o
   parâmetro não vale (referência da API, "Migrating to Claude Haiku 5.5": recusa sem fallback do servidor) */
export const COM_FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

/* o MODELO RESERVA na QUEDA (auto-reparo, 15/11; docs/superpowers/specs/2026-11-15-auto-reparo-design.md, camada 2): o fallback do
   servidor acima só cobre RECUSA; com o modelo fora do ar ou sobrecarregado (5xx/529, rede), depois das repetições do SDK, a
   chamada tenta UMA vez no reserva (api/_ia/anthropic.mjs). Só o Zero: o Sonnet 5 tem o mesmo preço por token. Fora, de propósito:
   o Haiku (o reserva possível custaria 10× a 20× mais: decisão de dinheiro do dono) e o Opus (a geração está em modo manual) */
export const MODELO_RESERVA = Object.freeze({ 'claude-sonnet-5-5': 'claude-sonnet-5' });

/* tetos de custo (operacionais, não comerciais): passou, o agente para com elegância e oferece o WhatsApp */
export const TETOS = {
  /* por conversa (descoberta + direções + alterações). Era 1,5 com a conversa no Haiku. Com o Sonnet 5.5 médio, uma conversa
     longa (30 turnos de 2 rodadas, sistema em cache de ~7 mil tokens, raciocínio médio) fica perto de US$ 1,0 (docs/testes/zero.test.mjs
     mede), e as 3 direções no Opus (US$ 0,4 a 0,7 cada geração) vêm por cima: 1,5 não sobrava. A MEDIR com chamadas reais */
  conversa_usd: 2,
  dia_usd: 25,                // somando todas as conversas do dia
  turnos_por_conversa: 40,
  /* = app.vendas_iniciar_geracao (max_geracoes; o código sempre passa, o 3 do banco é só o padrão de quem não passa).
     Dono, 15/11: a 1ª geração e um "gerar de novo"; mudar além disso é pela etapa de ajustes (era 3). A fila manual: 1 */
  geracoes_por_conversa: 2,
  /* conversas que USAM a IA, por IP por dia, contadas no banco (o teto do dia é global: sem isto, um IP o esgotava).
     8 × conversa_usd (2) = US$ 16 < dia_usd: um IP sozinho não derruba o agente para todos */
  conversas_por_ip_dia: 8,
  /* o mesmo teto, agora também por /48 do IPv6 (auditoria run-1, pista 1): a casa ou a empresa recebe um /48 inteiro
     (65.536 redes /64) e trocava de /64 à vontade, fugindo do teto acima. Maior que o do /64 (mais de um aparelho por
     casa), mas ainda abaixo do dia: 12 × conversa_usd (2) = US$ 24 < dia_usd (25), no limite; quem subir a
     conversa_usd é avisado por docs/testes/auditoria-correcoes.test.mjs. Estreita, não resolve: quem tem vários IPv4
     segue de fora (regra de limite da zona na Cloudflare na criação da sessão e limite de gasto na Anthropic, com o dono) */
  conversas_por_ip48_dia: 12
};

/* o mais caro da tabela, por item: um modelo fora da tabela (o servidor da Anthropic pode responder com outro)
   conta como o mais caro, nunca como zero, para os tetos não ficarem cegos */
const MAIS_CARO = Object.values(PRECO_POR_MILHAO).reduce((m, p) => ({
  entrada: Math.max(m.entrada, p.entrada), saida: Math.max(m.saida, p.saida),
  cache_leitura: Math.max(m.cache_leitura, p.cache_leitura), cache_escrita: Math.max(m.cache_escrita, p.cache_escrita)
}), { entrada: 0, saida: 0, cache_leitura: 0, cache_escrita: 0 });

/* o valor que se RESERVA no teto antes de cada chamada (app.vendas_reservar_custo). Realista, não o pior caso: com o
   pior caso (~US$ 0,56 por direção no Opus) a 3ª direção era recusada sempre que a conversa já tinha gastado mais de
   US$ 0,38 (revisões do PR 15). Base: o teto da estimativa de docs/fase2/00-AUDITORIA-E-ANALISE.md (3 direções no Opus
   ~US$ 0,40 a 0,70 → até ~0,23 cada). Extração no Haiku 5.5: um turno com o sistema em cache fica na casa de US$ 0,001 a
   0,005; 0,01 cobre com folga. Conversa no Sonnet 5.5 médio (Zero): uma rodada com o sistema em cache, o estado e o
   raciocínio fica em ~US$ 0,02; 0,05 cobre com folga (o backlog do Zero pedia ~0,05). A MEDIR: com chamadas reais, trocar pelo p95 de app.ia_chamadas por
   papel. O que passar da reserva ainda é somado depois (o estouro fica pequeno) */
/* conversa_planta: o turno com a planta ligada e o preço aberto pode gastar até 4 chamadas (a reserva é UMA por turno): o pior caso medido é ~US$ 0,20 (4 voltas no max_tokens),
   o realista ~0,06. Só esses turnos reservam 0,20; com a flag desligada vale o 'conversa' de sempre (api/_vendas/fluxo.mjs) */
/* geracao: o PIOR caso de uma chamada de Opus (24000 tokens de saída, ~US$ 0,48), por decisão da revisão de segurança do PR #173 (N1/N6). Esse valor é também o
   que se grava em app.ia_chamadas na reivindicação da direção (fluxo.mjs): a chamada cortada, de quem fecha a aba e não volta, passa a contar no teto do dia.
   Terminando normal, a conta do dia fica no maior entre este valor e o custo real (as chamadas reais são abatidas dele). Por isso o teto do dia (dia_usd)
   conta US$ 0,50 por direção gerada, não o gasto real (~US$ 0,20): 3 direções = US$ 1,50 por pedido. Sobe o dia_usd se isso apertar a venda */
export const RESERVA_USD = { conversa: 0.05, conversa_planta: 0.2, extracao: 0.01, atendente: 0.003, geracao: 0.5 };
export function reservaUsd(papel) {
  return RESERVA_USD[papel] ?? 0.25;
}

export function custoUsd(modelo, uso) {
  const tabela = PRECO_POR_MILHAO[modelo] || MAIS_CARO;
  if (!uso) return 0;
  const entradaToda = (uso.entrada || 0) + (uso.cache_leitura || 0) + (uso.cache_escrita || 0);
  const p = tabela.longo && entradaToda > tabela.ate_tokens ? tabela.longo : tabela;
  const m = 1e6;
  return (uso.entrada || 0) * p.entrada / m + (uso.saida || 0) * p.saida / m
    + (uso.cache_leitura || 0) * p.cache_leitura / m + (uso.cache_escrita || 0) * p.cache_escrita / m;
}
