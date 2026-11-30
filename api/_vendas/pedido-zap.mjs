/* ==========================================================================
   O PEDIDO PELO ZAP (etapa Z1, docs/specs/2026-11-30-zap-pedido-aceite.md): as peças comuns ao preparar (Z1b, a ferramenta)
   e ao "aceito" (Z1a, a ação interna pedido-zap em fluxo-pedido.mjs).
   • A MARCA do pedido preparado: o que o aceite cobre (a estimativa e o negócio). Se um turno do meio mudou o preço ou o caso,
     a marca não bate e o "aceito" não faz pedido: o Zero prepara e manda o aceite de novo (revisão da spec, 5).
   • O telefone do número do Zap, com o 9 do celular brasileiro que o WhatsApp às vezes tira (revisão da spec, 10): o freio
     por telefone reconhece o mesmo número vindo do site.
   ========================================================================== */
import { createHash } from 'node:crypto';

export const IDADE_ACEITE_S = 24 * 3600;
/* (as recusas do Zap: o responder lê o campo `zap` e decide; o texto nunca fala de tela) */
export const SEM_PEDIDO_ZAP = 'Não há pedido esperando o aceite nesta conversa.';
export const REENVIAR_ACEITE = 'O texto do aceite mudou: ele vai de novo.';
/* as recusas do banco no Zap (o resto segue com a frase do site, que a saída do Zap ajusta) */
const TELEFONE_ZAP = 'Este número já tem um pedido aberto ou chegou ao limite de pedidos de hoje. Se quiser falar com o dono, deixe um recado no site.';
const FILA_ZAP = 'Muita procura agora: a fila de modelos está cheia. Me chama de novo mais tarde, que eu sigo daqui.';
export const MOTIVOS_ZAP = Object.freeze({
  telefone_aberto: TELEFONE_ZAP, telefone_dia: TELEFONE_ZAP, fila_cheia: FILA_ZAP, limite_hora: FILA_ZAP,
  ja_enviado: 'O pedido desta conversa já foi feito.',
  freio_ip: 'Muitos pedidos por aqui hoje. Se quiser falar com o dono, deixe um recado no site.',
  tentativas: 'Muitas tentativas neste pedido. Se quiser falar com o dono, deixe um recado no site.'
});

/* a marca do que o aceite cobre: a estimativa (id e valor) e o caso (ramo e formato), num hash curto */
export function marcaDoPedidoZap(est) {
  const e = (est && est.estimativa) || {};
  const b = (est && est.conversa && est.conversa.briefing) || {};
  const partes = [e.id ?? null, e.valor_total ?? null, b.negocio?.segmento ?? null, b.projeto?.formato ?? null];
  return createHash('sha256').update(JSON.stringify(partes)).digest('hex').slice(0, 32);
}

/* o número do Zap (só dígitos, com o país) em E.164; celular do Brasil com 12 dígitos (55 + DDD + 8) ganha o 9 */
export function telefoneDoZap(numero) {
  const d = String(numero).replace(/\D/g, '');
  if (/^55[1-9][0-9][6-9][0-9]{7}$/.test(d)) return '+' + d.slice(0, 4) + '9' + d.slice(4);
  return '+' + d;
}
