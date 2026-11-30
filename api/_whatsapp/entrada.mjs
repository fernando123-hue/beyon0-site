/* ==========================================================================
   A ENTRADA DO WHATSAPP (Kapso): assinatura, formato da mensagem e repetidos.
   Formatos conferidos nas docs da Kapso em 2026-11-29 (docs/specs/2026-11-29-whatsapp-webhook.md):
   X-Webhook-Signature = HMAC-SHA256 em hex do corpo CRU com o segredo do webhook, sem prefixo.
   ========================================================================== */
import { createHmac, timingSafeEqual } from 'node:crypto';

const HEX_64 = /^[0-9a-f]{64}$/i;
/* ids da Meta/Kapso: wamid.<base64>, conv_<...>, números, UUID; nada de espaço nem caractere de controle (revisão técnica:
   o phone_number_id usa a mesma régua dos ids, para um formato inesperado não descartar mensagem verdadeira) */
const ID = /^[A-Za-z0-9._:=+\/-]{1,200}$/;
const NUMERO = /^\+?([0-9]{6,20})$/;
const TIPO = /^[a-z_]{1,30}$/;
const SEGUNDOS = /^[0-9]{9,11}$/;
const MILISSEGUNDOS = /^[0-9]{13}$/;
const ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,9})?)?(Z|[+-][0-9]{2}:?[0-9]{2})$/;
export const TEXTO_MAX = 4096;
/* (revisão de segurança) a Kapso não assina horário: uma entrega capturada valeria para sempre. Mensagem com o horário
   da própria mensagem (message.timestamp, dentro do corpo assinado) mais velho que isto é descartada */
export const IDADE_MAX_MS = 15 * 60e3;
export const FUTURO_MAX_MS = 5 * 60e3;

export function assinaturaValida(corpoCru, assinatura, segredo) {
  if (typeof assinatura !== 'string' || !HEX_64.test(assinatura) || typeof segredo !== 'string' || !segredo) return false;
  const esperada = createHmac('sha256', segredo).update(corpoCru).digest();
  return timingSafeEqual(esperada, Buffer.from(assinatura, 'hex'));
}

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const proprio = (o, k) => (objeto(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const texto = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);
const ausente = v => v === undefined || v === null;

/* o horário da mensagem em ms: segundos da Meta (9-11 dígitos), ms (13 dígitos) ou ISO 8601; null quando não dá para ler */
function horarioEmMs(ts) {
  const s = typeof ts === 'number' && Number.isFinite(ts) ? String(Math.trunc(ts)) : ts;
  if (typeof s !== 'string') return null;
  if (SEGUNDOS.test(s)) return Number(s) * 1000;
  if (MILISSEGUNDOS.test(s)) return Number(s);
  if (ISO.test(s)) { const ms = Date.parse(s); return Number.isFinite(ms) ? ms : null; }
  return null;
}

/* { motivo } = descartar; { aviso } = aceita, mas a idade não foi conferida (revisão de segurança, rodada 2: formato novo do
   horário não pode desligar a defesa calado: vai ao log). Sem o campo (a doc não garante) não há aviso */
function conferirIdade(m, agora) {
  const ts = proprio(m, 'timestamp');
  if (ausente(ts)) return {};
  const ms = horarioEmMs(ts);
  if (ms === null) return { aviso: 'horário não conferível' };
  if (agora - ms > IDADE_MAX_MS) return { motivo: 'mensagem velha' };
  if (ms - agora > FUTURO_MAX_MS) return { motivo: 'mensagem do futuro' };
  return {};
}

/* devolve { ok: true, mensagem } ou { ok: false, motivo } (o motivo vai ao log: nunca leva conteúdo) */
export function lerMensagem(corpo, agora = Date.now()) {
  const m = proprio(corpo, 'message');
  if (!objeto(m)) return { ok: false, motivo: 'sem message' };
  const id = texto(proprio(m, 'id'), ID);
  if (!id) return { ok: false, motivo: 'message.id fora do formato' };
  const tipo = texto(proprio(m, 'type'), TIPO);
  if (!tipo) return { ok: false, motivo: 'message.type fora do formato' };
  const deCru = proprio(m, 'from');
  const deCasado = typeof deCru === 'string' ? NUMERO.exec(deCru) : null;
  if (!ausente(deCru) && !deCasado) return { ok: false, motivo: 'message.from fora do formato' };
  const conversa = proprio(corpo, 'conversation');
  const numeroId = texto(proprio(corpo, 'phone_number_id'), ID) || texto(proprio(conversa, 'phone_number_id'), ID);
  if (!numeroId) return { ok: false, motivo: 'phone_number_id fora do formato' };
  const idade = conferirIdade(m, agora);
  if (idade.motivo) return { ok: false, motivo: idade.motivo };
  let corpoTexto = null;
  if (tipo === 'text') {
    const t = proprio(proprio(m, 'text'), 'body');
    if (typeof t !== 'string' || !t.length) return { ok: false, motivo: 'text.body fora do formato' };
    if (t.length > TEXTO_MAX) return { ok: false, motivo: 'text.body grande demais' };
    corpoTexto = t;
  }
  const nova = proprio(corpo, 'is_new_conversation') === true || proprio(conversa, 'is_new_conversation') === true;
  const horario = ausente(proprio(m, 'timestamp')) ? null : horarioEmMs(proprio(m, 'timestamp'));
  const mensagem = { id, de: deCasado ? deCasado[1] : null, texto: corpoTexto, tipo, numeroId, conversaId: texto(proprio(conversa, 'id'), ID), nova, ...(horario === null ? {} : { horario }) };
  return { ok: true, mensagem: corpoTexto === null ? { ...mensagem, semTexto: true } : mensagem, ...(idade.aviso ? { aviso: idade.aviso } : {}) };
}

/* repetidos na memória da instância (as novas tentativas da Kapso vêm em 10 s e 40 s). Não vale entre instâncias: o
   descarte durável vem com a tabela da conversa (PR 2), antes de o Zero responder. Devolve true quando a chave já foi
   vista dentro do prazo. */
/* (revisão técnica, rodada 2) o prazo cobre a idade máxima MAIS a tolerância do futuro: com só 15 min, um reenvio entre 15 e
   20 min de uma mensagem "do futuro" passaria pela régua de idade com a chave já esquecida */
export function criarRepetidos({ max = 5000, ttlMs = IDADE_MAX_MS + FUTURO_MAX_MS } = {}) {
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

/* para cruzar linhas do log sem guardar o número (revisão de segurança: SHA-256 sem chave de um telefone se desfaz por força
   bruta; com o HMAC do segredo do servidor, quem só vê o log não consegue) */
export const resumoDoNumero = (de, segredo) => (de && segredo ? createHmac('sha256', segredo).update('log-numero:' + de).digest('hex').slice(0, 12) : null);
