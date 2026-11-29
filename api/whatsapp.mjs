/* ==========================================================================
   /api/whatsapp — o WEBHOOK da Kapso (WhatsApp da Beyon, API oficial da Meta).
   PR 1: a porta de entrada. Entende a mensagem e entrega a um processar, que
   por enquanto só anota (o Zero responde no PR 2). Desligado por padrão.
   Ordem das defesas (docs/specs/2026-11-29-whatsapp-webhook.md):
     1. desligado = 404; ligado sem segredo (32+) = 503;
     2. só POST; freio por IP; corpo limitado;
     3. assinatura X-Webhook-Signature sobre o corpo CRU, tempo constante (401);
     4. só whatsapp.message.received; lote e formato estranho = 200 ignorado
        (assinado é a Kapso: nova tentativa não melhora nada);
     5. repetido pela X-Idempotency-Key (ou pelo id da mensagem) = 200;
     6. 200 rápido: o processar roda no waitUntil (a Kapso exige 200 em 10 s e
        pausa o webhook com muita falha).
   O log nunca leva número, texto, id da mensagem nem corpo.
   ========================================================================== */
import { assinaturaValida, lerMensagem, criarRepetidos, resumoDoNumero } from './_whatsapp/entrada.mjs';
import { criarFreio, ipDe } from './_freio.mjs';

export const LIMITE_BYTES = 65536;
const SEGREDO_MIN = 32;
const IDEM_MAX = 200;
const EVENTO_MENSAGEM = 'whatsapp.message.received';
const freio = criarFreio({ max: 300, janelaMs: 60e3 });
const repetidosDaInstancia = criarRepetidos();
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const logPadrao = (...a) => console.error('[whatsapp]', ...a);

/* até o PR 2 o processar só anota que chegou (sem conteúdo) */
const anotar = log => async m => { log('recebida', { tipo: m.tipo, tamanho: m.texto ? m.texto.length : 0, numero: resumoDoNumero(m.de), nova: m.nova }); };

export const ligado = env => !!env && env.WHATSAPP_LIGADO === 'ligado';

export async function receber(request, env, ctx, deps = {}) {
  const log = deps.log || logPadrao;
  if (!ligado(env)) return json({ erro: 'Não encontrado.' }, 404);
  const segredo = env.KAPSO_WEBHOOK_SEGREDO;
  if (typeof segredo !== 'string' || segredo.length < SEGREDO_MIN) { log('desligado: sem segredo'); return json({ erro: 'Indisponível.' }, 503); }
  if (request.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  if (freio(ipDe(request))) return json({ erro: 'Muitas requisições.' }, 429);
  if (Number(request.headers.get('content-length') || 0) > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);
  const cru = Buffer.from(await request.arrayBuffer());
  if (cru.byteLength > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);

  if (!assinaturaValida(cru, request.headers.get('x-webhook-signature'), segredo)) { log('recusado: assinatura'); return json({ erro: 'Assinatura inválida.' }, 401); }

  const evento = request.headers.get('x-webhook-event') || '';
  let corpo;
  try { corpo = JSON.parse(cru.toString('utf8')); } catch { log('ignorado: formato', { motivo: 'JSON inválido' }); return json({ ok: true, ignorado: 'formato' }); }
  if (/^true$/i.test(request.headers.get('x-webhook-batch') || '') || (corpo && corpo.batch === true)) {
    log('ignorado: lote recusado: desligue o buffer do webhook no painel da Kapso');
    return json({ ok: true, ignorado: 'lote' });
  }
  if (evento !== EVENTO_MENSAGEM) { log('ignorado: evento', { evento: evento.slice(0, 60) }); return json({ ok: true, ignorado: 'evento' }); }
  const lido = lerMensagem(corpo);
  if (!lido.ok) { log('ignorado: formato', { motivo: lido.motivo }); return json({ ok: true, ignorado: 'formato' }); }

  const idem = (request.headers.get('x-idempotency-key') || '').slice(0, IDEM_MAX);
  const repetidos = deps.repetidos || repetidosDaInstancia;
  if (repetidos(idem ? 'k:' + idem : 'm:' + lido.mensagem.id)) return json({ ok: true, repetido: true });

  const processar = deps.processar || anotar(log);
  const trabalho = Promise.resolve().then(() => processar(lido.mensagem)).catch(e => { log('processar falhou', { erro: e && e.name ? e.name : 'erro' }); });
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(trabalho);
  else await trabalho;
  return json({ ok: true });
}

export const POST = (request, ctx) => receber(request, process.env, ctx);
