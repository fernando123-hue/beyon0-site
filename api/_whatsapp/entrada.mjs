/* ==========================================================================
   A ENTRADA DO WHATSAPP (Kapso): assinatura, formato da mensagem e repetidos.
   Formatos conferidos nas docs da Kapso em 2026-11-29 (docs/specs/2026-11-29-whatsapp-webhook.md):
   X-Webhook-Signature = HMAC-SHA256 em hex do corpo CRU com o segredo do webhook, sem prefixo.
   ========================================================================== */
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const HEX_64 = /^[0-9a-f]{64}$/i;
/* ids da Meta/Kapso: wamid.<base64>, conv_<...>, números; nada de espaço nem caractere de controle */
const ID = /^[A-Za-z0-9._:=+\/-]{1,200}$/;
const NUMERO = /^[0-9]{6,20}$/;
const NUMERO_ID = /^[0-9]{5,30}$/;
const TIPO = /^[a-z_]{1,30}$/;
export const TEXTO_MAX = 4096;

export function assinaturaValida(corpoCru, assinatura, segredo) {
  if (typeof assinatura !== 'string' || !HEX_64.test(assinatura) || typeof segredo !== 'string' || !segredo) return false;
  const esperada = createHmac('sha256', segredo).update(corpoCru).digest();
  return timingSafeEqual(esperada, Buffer.from(assinatura, 'hex'));
}

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const proprio = (o, k) => (objeto(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const texto = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);

/* devolve { ok: true, mensagem } ou { ok: false, motivo } (o motivo vai ao log: nunca leva conteúdo) */
export function lerMensagem(corpo) {
  const m = proprio(corpo, 'message');
  if (!objeto(m)) return { ok: false, motivo: 'sem message' };
  const id = texto(proprio(m, 'id'), ID);
  if (!id) return { ok: false, motivo: 'message.id fora do formato' };
  const tipo = texto(proprio(m, 'type'), TIPO);
  if (!tipo) return { ok: false, motivo: 'message.type fora do formato' };
  const deCru = proprio(m, 'from');
  const de = deCru === undefined || deCru === null ? null : texto(deCru, NUMERO);
  if (deCru !== undefined && deCru !== null && !de) return { ok: false, motivo: 'message.from fora do formato' };
  const conversa = proprio(corpo, 'conversation');
  const numeroId = texto(proprio(corpo, 'phone_number_id'), NUMERO_ID) || texto(proprio(conversa, 'phone_number_id'), NUMERO_ID);
  if (!numeroId) return { ok: false, motivo: 'phone_number_id fora do formato' };
  const conversaId = texto(proprio(conversa, 'id'), ID);
  let corpoTexto = null;
  if (tipo === 'text') {
    const t = proprio(proprio(m, 'text'), 'body');
    if (typeof t !== 'string' || !t.length) return { ok: false, motivo: 'text.body fora do formato' };
    if (t.length > TEXTO_MAX) return { ok: false, motivo: 'text.body grande demais' };
    corpoTexto = t;
  }
  const mensagem = { id, de, texto: corpoTexto, tipo, numeroId, conversaId, nova: proprio(corpo, 'is_new_conversation') === true };
  return { ok: true, mensagem: corpoTexto === null ? { ...mensagem, semTexto: true } : mensagem };
}

/* repetidos na memória da instância (as novas tentativas da Kapso vêm em 10 s e 40 s). Não vale entre instâncias: o
   descarte durável vem com a tabela da conversa (PR 3). Devolve true quando a chave já foi vista dentro do prazo. */
export function criarRepetidos({ max = 5000, ttlMs = 15 * 60e3 } = {}) {
  const vistos = new Map();
  const visto = (chave, agora = Date.now()) => {
    const antes = vistos.get(chave);
    if (antes !== undefined && agora - antes <= ttlMs) return true;
    vistos.delete(chave);
    if (vistos.size >= max) vistos.delete(vistos.keys().next().value);   /* o mais antigo sai (Map guarda a ordem de entrada) */
    vistos.set(chave, agora);
    return false;
  };
  visto.tamanho = () => vistos.size;
  return visto;
}

/* para cruzar linhas do log sem guardar o número */
export const resumoDoNumero = de => (de ? createHash('sha256').update(de).digest('hex').slice(0, 8) : null);
