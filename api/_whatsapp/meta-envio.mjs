/* ==========================================================================
   ENVIAR PELA API OFICIAL DA META (Cloud API, Graph API). AINDA SEM LIGAÇÃO: nada no Worker o importa até o PR da porta.
   POST https://graph.facebook.com/<versão>/<phone_number_id>/messages, Authorization: Bearer <token>, corpo
   { messaging_product: "whatsapp", to, type: "text", text: { body } }. Confira a versão vigente na doc da Meta antes de ligar
   (VERSAO_GRAPH): o ensaio com o número de teste prova o formato.
   Texto livre só vale na janela de 24 h depois da mensagem da pessoa (o Zero só responde: sempre dentro dela).
   O id do número vai SEMPRE por encodeURIComponent. O token nunca vai ao log nem ao erro.
   Mesma forma do remetente que o responder já espera: enviarTexto({ numeroId, para, texto }) → { ok: true, id | null } ou ErroEnvio.
   ========================================================================== */
import { ErroEnvio, TEXTO_MAX_ENVIO } from './saida.mjs';

export const VERSAO_GRAPH = 'v21.0';
export const BASE_META = 'https://graph.facebook.com/' + VERSAO_GRAPH;
export const TEMPO_MS = 4e3;   /* abaixo do ENVIO_MS (5 s) do responder. "meta tempo" é AMBÍGUO (a Meta pode ter aceitado): quem usa não reenvia sozinho */
const ID_ENVIADA = /^[A-Za-z0-9._:=+/-]{1,200}$/;
const ID_NUMERO = /^[0-9]{5,25}$/;   /* o phone_number_id da Meta é numérico: "." e ".." mudariam o caminho do envio (revisão 09/12) */
const TOKEN_MIN = 20;

/* devolve null sem token (o canal fica fechado: o responder não nasce sem remetente) */
export function criarEnvioMeta({ token, buscar = fetch, base = BASE_META } = {}) {
  if (typeof token !== 'string' || token.length < TOKEN_MIN) return null;
  /* só o endereço da Meta; um endereço de teste só vale com um buscar injetado (nunca com o fetch de verdade) */
  if ((typeof base !== 'string' || !base.startsWith('https://graph.facebook.com/')) && buscar === fetch) return null;
  return {
    async enviarTexto({ numeroId, para, texto }) {
      if (typeof numeroId !== 'string' || !ID_NUMERO.test(numeroId) || typeof para !== 'string' || !/^[0-9]{6,20}$/.test(para)) throw new ErroEnvio('destino invalido');
      let corpo = String(texto || '').slice(0, TEXTO_MAX_ENVIO);
      if (/[\ud800-\udbff]$/.test(corpo)) corpo = corpo.slice(0, -1);   /* não corta um par substituto (emoji) no meio */
      if (!corpo.trim()) throw new ErroEnvio('texto vazio');
      let r;
      try {
        r = await buscar(base + '/' + encodeURIComponent(numeroId) + '/messages', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'text', text: { body: corpo } }),
          redirect: 'error',
          signal: AbortSignal.timeout(TEMPO_MS)
        });
      } catch (e) {
        throw new ErroEnvio(e && e.name === 'TimeoutError' ? 'meta tempo' : 'meta rede');
      }
      if (!r.ok) { try { await r.body?.cancel(); } catch { /* sem corpo */ } throw new ErroEnvio('meta ' + r.status); }   /* o corpo do erro pode ecoar dados: não é lido */
      let id = null;
      try { const j = await r.json(); const x = j && Array.isArray(j.messages) && j.messages[0] && j.messages[0].id; if (typeof x === 'string' && ID_ENVIADA.test(x)) id = x; } catch { /* corpo ilegível: sem id */ }
      return { ok: true, id };
    }
  };
}
