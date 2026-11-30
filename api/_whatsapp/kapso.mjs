/* ==========================================================================
   ENVIAR PELA KAPSO (API oficial do WhatsApp da Meta). Doc lida em 2026-11-29: docs.kapso.ai/docs/whatsapp/send-messages/text
   POST https://api.kapso.ai/meta/whatsapp/v24.0/{phone_number_id}/messages, X-API-Key, corpo da Cloud API da Meta.
   Texto livre só vale na janela de 24 h depois da mensagem da pessoa (o Zero só responde: sempre dentro dela).
   O id do número vai SEMPRE por encodeURIComponent (revisão de segurança do PR 1: a régua dos ids aceita "." e "/").
   ========================================================================== */
export const BASE_KAPSO = 'https://api.kapso.ai/meta/whatsapp/v24.0';
export const TEXTO_MAX_ENVIO = 4096;
export const TEMPO_MS = 5e3;   /* cabe no orçamento de 23 s do responder (o waitUntil corta em 30 s) */
const ID_ENVIADA = /^[A-Za-z0-9._:=+/-]{1,200}$/;

export class ErroKapso extends Error {
  constructor(motivo) { super(motivo); this.name = 'ErroKapso'; this.motivo = motivo; }
}

/* devolve { ok: true, id } ou lança ErroKapso com um motivo curto (sem conteúdo: vai ao banco e ao log) */
export function criarKapso({ chave, buscar = fetch, base = BASE_KAPSO } = {}) {
  if (typeof chave !== 'string' || chave.length < 16) return null;
  return {
    async enviarTexto({ numeroId, para, texto }) {
      if (typeof numeroId !== 'string' || !numeroId || typeof para !== 'string' || !/^[0-9]{6,20}$/.test(para)) throw new ErroKapso('destino invalido');
      const corpo = String(texto || '').slice(0, TEXTO_MAX_ENVIO);
      if (!corpo.trim()) throw new ErroKapso('texto vazio');
      let r;
      try {
        r = await buscar(base + '/' + encodeURIComponent(numeroId) + '/messages', {
          method: 'POST',
          headers: { 'x-api-key': chave, 'content-type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'text', text: { body: corpo } }),
          signal: AbortSignal.timeout(TEMPO_MS)
        });
      } catch (e) {
        throw new ErroKapso(e && e.name === 'TimeoutError' ? 'kapso tempo' : 'kapso rede');
      }
      if (!r.ok) throw new ErroKapso('kapso ' + r.status);
      /* (Z1b) o id da mensagem enviada (resposta da Cloud API: messages[0].id), para a prova do aceite; sem ele, null */
      let id = null;
      try { const j = await r.json(); const x = j && Array.isArray(j.messages) && j.messages[0] && j.messages[0].id; if (typeof x === 'string' && ID_ENVIADA.test(x)) id = x; } catch { /* corpo ilegível: sem id */ }
      return { ok: true, id };
    }
  };
}
