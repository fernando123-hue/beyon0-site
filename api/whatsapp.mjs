/* ==========================================================================
   /api/whatsapp — o WEBHOOK da Kapso (WhatsApp da Beyon, API oficial da Meta).
   PR 1: a porta de entrada. Entende a mensagem e entrega a um processar, que
   por enquanto só anota (o Zero responde no PR 2). Desligado por padrão.
   Ordem das defesas (docs/specs/2026-11-29-whatsapp-webhook.md):
     1. desligado = 404 em todo método (o roteador a oculta: igual a rota que não existe); ligado
        sem segredo (32+) = 404 também, com um aviso no log por instância;
     2. só POST; freio por IP antes da assinatura; corpo limitado;
     3. assinatura X-Webhook-Signature sobre o corpo CRU, tempo constante (401);
     4. só whatsapp.message.received; lote, formato estranho e mensagem velha =
        200 ignorado (assinado é a Kapso: nova tentativa não melhora nada);
     5. repetido pelo id da mensagem (está no corpo assinado; a X-Idempotency-Key
        não está, e trocá-la furaria o descarte) = 200;
     6. 200 rápido: o processar roda no waitUntil (a Kapso exige 200 em 10 s e
        pausa o webhook com muita falha).
   O log nunca leva número, texto, id da mensagem nem corpo.
   ========================================================================== */
import { assinaturaValida, lerMensagem, criarRepetidos, resumoDoNumero } from './_whatsapp/entrada.mjs';
import { criarFreio, ipDe } from './_freio.mjs';
import { criarKapso } from './_whatsapp/kapso.mjs';
import { criarResponder, TETO_CANAL_PADRAO } from './_whatsapp/responder.mjs';
import { criarTransporte } from './_vendas/transporte.mjs';
import { criarVisitantes } from './_vendas/visitante.mjs';
import { atender, OPCOES_ZAP } from './vendas.mjs';

export const LIMITE_BYTES = 65536;
const SEGREDO_MIN = 32;
const EVENTO_MENSAGEM = 'whatsapp.message.received';
const EVENTO_FORMATO = /^[a-z._]{1,60}$/;
const LOTE_MAX = 50;
/* a Kapso manda de poucos IPs: o freio só segura rajada absurda (429 conta para a pausa automática do webhook) */
const freio = criarFreio({ max: 600, janelaMs: 60e3 });
const repetidosDaInstancia = criarRepetidos();
let avisouSemSegredo = false;
const LOG_FREIO_MS = 60e3;
let ultimoLogFreio = -Infinity;
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const logPadrao = (...a) => console.error('[whatsapp]', ...a);
const naoEncontrado = () => json({ erro: 'Não encontrado.' }, 404);

/* sem a chave da Kapso ou sem o banco, o processar só anota que chegou (sem conteúdo), como no PR 1 */
const anotar = (log, segredo) => async lista => { for (const m of lista) log('recebida', { tipo: m.tipo, tamanho: m.texto ? m.texto.length : 0, numero: resumoDoNumero(m.de, segredo), nova: m.nova }); };

/* (PR 2a) o processar de verdade: o Zero responde pelo mesmo caminho do site (api/_whatsapp/responder.mjs) */
function processarDoAmbiente(env, ctx, log, segredo) {
  const banco = criarTransporte(env);
  const kapso = criarKapso({ chave: env.KAPSO_API_KEY });
  if (!banco || !kapso) return anotar(log, segredo);
  const teto = Number.parseInt(env.WHATSAPP_TETO_DIA, 10);   /* respostas do canal em 24 h */
  return criarResponder({
    banco, kapso, segredo, log,
    criarVisitantes: ip => criarVisitantes(env, { ip }),
    chamarZero: req => atender(req, env, 'POST', undefined, ctx, OPCOES_ZAP),
    tetoCanal: Number.isInteger(teto) && teto > 0 ? teto : TETO_CANAL_PADRAO
  });
}

export const ligado = env => !!env && env.WHATSAPP_LIGADO === 'ligado';
const segredoValido = s => typeof s === 'string' && s.length >= SEGREDO_MIN;

/* para o roteador (cloudflare/rotas.mjs): oculta = responde igual a rota que não existe em QUALQUER método. Desligada, ou
   ligada sem segredo (revisão técnica e de segurança, rodada 3: GET/OPTIONS davam 405 com allow nesse estado). O aviso
   "sem segredo" sai aqui, uma vez por instância, porque o roteador não chega ao receber */
export function oculta(env, log = logPadrao) {
  if (!ligado(env)) return true;
  if (segredoValido(env.KAPSO_WEBHOOK_SEGREDO)) return false;
  if (!avisouSemSegredo) { avisouSemSegredo = true; log('desligado: sem segredo (KAPSO_WEBHOOK_SEGREDO com 32+ caracteres)'); }
  return true;
}

export async function receber(request, env, ctx, deps = {}) {
  const log = deps.log || logPadrao;
  if (!ligado(env)) return naoEncontrado();
  if (!segredoValido(env.KAPSO_WEBHOOK_SEGREDO)) { if (deps.log) log('desligado: sem segredo (KAPSO_WEBHOOK_SEGREDO com 32+ caracteres)'); return naoEncontrado(); }
  const segredo = env.KAPSO_WEBHOOK_SEGREDO;
  if (request.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  if (freio(ipDe(request), deps.agora)) {
    const t = deps.agora ?? Date.now();
    if (t - ultimoLogFreio >= LOG_FREIO_MS) { ultimoLogFreio = t; log('freado: rajada acima de 600/min do mesmo IP'); }   /* (revisão técnica 2) uma linha por minuto, não uma por pedido */
    return json({ erro: 'Muitas requisições.' }, 429);
  }
  if (Number(request.headers.get('content-length') || 0) > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);
  const cru = Buffer.from(await request.arrayBuffer());
  if (cru.byteLength > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);

  if (!assinaturaValida(cru, request.headers.get('x-webhook-signature'), segredo)) { log('recusado: assinatura'); return json({ erro: 'Assinatura inválida.' }, 401); }

  const eventoCru = request.headers.get('x-webhook-event') || '';
  const evento = EVENTO_FORMATO.test(eventoCru) ? eventoCru : 'outro';
  let corpo;
  try { corpo = JSON.parse(cru.toString('utf8')); } catch { log('ignorado: formato', { motivo: 'JSON inválido' }); return json({ ok: true, ignorado: 'formato' }); }
  /* (PR 2a) o LOTE do buffer da Kapso: a rajada do mesmo número chega junta e vira um turno só do Zero. O evento do lote vem
     no cabeçalho ou no "type" do corpo (assinado) */
  const lote = /^true$/i.test(request.headers.get('x-webhook-batch') || '') || (corpo && corpo.batch === true);
  const tipoDoCorpo = lote && corpo && typeof corpo.type === 'string' ? corpo.type : null;
  if (evento !== EVENTO_MENSAGEM && tipoDoCorpo !== EVENTO_MENSAGEM) { log('ignorado: evento', { evento }); return json({ ok: true, ignorado: 'evento' }); }
  const itens = lote ? (corpo && Array.isArray(corpo.data) ? corpo.data : null) : [corpo];
  if (!itens || !itens.length || itens.length > LOTE_MAX) { log('ignorado: formato', { motivo: 'lote fora do formato' }); return json({ ok: true, ignorado: 'formato' }); }
  const agora = deps.agora ?? Date.now();
  const repetidos = deps.repetidos || repetidosDaInstancia;
  const mensagens = [];
  let repetidas = 0;
  for (const item of itens) {
    const lido = lerMensagem(item, agora);
    if (!lido.ok) { log('ignorado: formato', { motivo: lido.motivo }); continue; }
    if (lido.aviso) log('aviso: ' + lido.aviso + ' (a defesa da idade não valeu nesta mensagem)');
    if (repetidos('m:' + lido.mensagem.id, agora)) { repetidas++; continue; }
    mensagens.push(lido.mensagem);
  }
  if (!mensagens.length) return json(repetidas ? { ok: true, repetido: true } : { ok: true, ignorado: 'formato' });

  /* o processar roda depois do 200 (se ele falhar, a Kapso NÃO tenta de novo): o responder guarda a mensagem antes e trata
     a própria falha, dentro do orçamento do waitUntil */
  const processar = deps.processar || processarDoAmbiente(env, ctx, log, segredo);
  const trabalho = Promise.resolve().then(() => processar(mensagens)).catch(e => { log('processar falhou', { erro: e && e.name ? e.name : 'erro' }); });
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(trabalho);
  else await trabalho;
  return json({ ok: true });
}

export const POST = (request, ctx) => receber(request, process.env, ctx);
