/* ==========================================================================
   /api/whatsapp: a PORTA do WhatsApp da Beyon pela API oficial da Meta (Cloud API).
   Spec: docs/specs/2026-12-02-whatsapp-canal-fechado.md ("O que a porta nova precisa trazer"). O Zero responde pelo mesmo caminho do site.
   Ordem das defesas:
     1. desligada ou com configuração incompleta = 404 em todo método (o roteador a oculta: igual a rota que não existe);
        só a palavra exata "ligado" em WHATSAPP_LIGADO liga; segredos de 32+ caracteres; o do resumo do número é PRÓPRIO;
     2. GET (verificação do webhook) e POST; outro método = 405;
     3. teto do corpo (LIMITE_BYTES): o ROTEADOR lê o corpo em fluxo e recusa (413) acima dele, ANTES de chamar esta função (quem chama
        direto, sem roteador, passa pelo mesmo teto aqui, por Content-Length e pelo tamanho lido); depois o freio por IP, antes da
        assinatura. Por isso o freio não protege a LEITURA do corpo: a muralha dela é a regra de limite da zona Cloudflare, que precisa
        cobrir /api/whatsapp antes de ligar (docs/fundacao/02-OPERACAO.md §4.3);
     4. POST: assinatura X-Hub-Signature-256 sobre o corpo CRU, em tempo constante (401);
     5. só mensagem recebida do NOSSO número; formato conferido; mensagem velha, de outro número ou estranha = 200 ignorada
        (assinado é a Meta: nova tentativa não melhora nada);
     6. repetido pelo id da mensagem do corpo assinado (marcado só depois da assinatura); o descarte durável é o message_id único no banco;
     7. 200 rápido (a Meta quer 200 em poucos segundos e reenvia por horas se não vier): o Zero trabalha no waitUntil. A Meta só reenvia
        quando NÃO recebe 200, então o 200 já dado encerra o reenvio dela; o que falha depois é do responder: se o banco não guarda a
        mensagem, ele pede à pessoa que mande de novo (mensagem nova, id novo). Se o trabalho LANÇAR, o id é esquecido da memória da
        instância (higiene: um replay manual do mesmo corpo assinado não vira "repetido" sem nunca ter sido tratado).
   O log nunca leva número, texto, id da mensagem nem corpo. O canal só RESPONDE: nada aqui envia por conta própria.
   ========================================================================== */
import { assinaturaValida, verificacaoDoWebhook, lerCorpo, criarRepetidos, SEGREDO_MIN, ID_NUMERO } from './_whatsapp/meta-entrada.mjs';
import { criarEnvioMeta, VERSAO_GRAPH } from './_whatsapp/meta-envio.mjs';
import { criarResponder, TETO_CANAL_PADRAO } from './_whatsapp/responder.mjs';
import { criarFreio, ipDe } from './_freio.mjs';
import { criarTransporte } from './_vendas/transporte.mjs';
import { criarVisitantes } from './_vendas/visitante.mjs';
import { atender, OPCOES_ZAP } from './vendas.mjs';

/* O TETO DO CORPO, decidido de propósito (a decisão antiga era 64 KB): a Meta entrega várias mensagens num pedido, e o nosso limite de
   lote é MENSAGENS_MAX (50) de até 4096 caracteres. No PIOR caso o JSON vem com escape \uXXXX (6 bytes por caractere fora do ASCII; um
   emoji são 2 unidades = 12 bytes, a mesma média por unidade): 50 × 4096 × 6 = 1 228 800 bytes, mais cerca de 700 bytes de metadados
   por mensagem. Abaixo disso um lote legítimo seria recusado (413) e a Meta o reenviaria em vão. A conta fecha em 1,5 MiB (a Worker
   guarda isso sem esforço; o custo do teto alto é só a leitura antes da assinatura, ver item 3). Provado com o corpo escapado em whatsapp-porta.test.mjs */
export const LIMITE_BYTES = 1572864;
const FREIO_MAX = 600;                  /* a Meta manda de poucos IPs: o freio só segura rajada absurda (429 conta para a pausa do webhook) */
const FREIO_JANELA_MS = 60e3;
const LOG_FREIO_MS = 60e3;
const TOKEN_MIN = 20;
const VERSAO = /^v[0-9]{1,2}\.[0-9]$/;

const freio = criarFreio({ max: FREIO_MAX, janelaMs: FREIO_JANELA_MS });
const repetidosDaInstancia = criarRepetidos();
let ultimoLogFreio = -Infinity;
let ultimoLogAssinatura = -Infinity;
let avisouConfiguracao = false;

const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const logPadrao = (...a) => console.error('[whatsapp]', ...a);
const naoEncontrado = () => json({ erro: 'Não encontrado.' }, 404);
const forte = s => typeof s === 'string' && s.length >= SEGREDO_MIN;

export const ligado = env => !!env && env.WHATSAPP_LIGADO === 'ligado';

/* a configuração inteira, ou null (canal fechado). Falha fechado: faltando QUALQUER peça, a rota não existe. O segredo do resumo do número
   é de outro papel (não o da assinatura nem o da verificação): igual a eles = incompleto. A versão da Graph vem da variável, se for bem formada */
export function configuracao(env) {
  if (!ligado(env)) return null;
  const { META_APP_SEGREDO: segredoDoApp, META_VERIFICACAO: verificacao, META_TOKEN: token, META_NUMERO_ID: numeroId, WHATSAPP_RESUMO_SEGREDO: resumo } = env;
  if (!forte(segredoDoApp) || !forte(verificacao) || !forte(resumo)) return null;
  if (resumo === segredoDoApp || resumo === verificacao || segredoDoApp === verificacao) return null;
  if (typeof token !== 'string' || token.length < TOKEN_MIN || typeof numeroId !== 'string' || !ID_NUMERO.test(numeroId)) return null;
  if (!criarTransporte(env)) return null;
  const versao = typeof env.META_VERSAO_GRAPH === 'string' && VERSAO.test(env.META_VERSAO_GRAPH) ? env.META_VERSAO_GRAPH : VERSAO_GRAPH;
  return { segredoDoApp, verificacao, token, numeroId, resumo, versao };
}

/* para o roteador (cloudflare/rotas.mjs): oculta = responde igual a rota que não existe em QUALQUER método (sem 405 com allow que a anuncie).
   Ligada mas incompleta avisa UMA vez por instância (sem dizer qual peça falta no log público: só que está incompleta) */
export function oculta(env, log = logPadrao) {
  if (configuracao(env)) return false;
  if (ligado(env) && !avisouConfiguracao) { avisouConfiguracao = true; log('desligado: configuração incompleta'); }
  return true;
}

/* o processar de verdade: o Zero responde pelo mesmo caminho do site (api/_whatsapp/responder.mjs) */
function processarDoAmbiente(env, ctx, log, cfg) {
  const envio = criarEnvioMeta({ token: cfg.token, base: 'https://graph.facebook.com/' + cfg.versao });
  const banco = criarTransporte(env);
  if (!envio || !banco) throw new Error('canal sem remetente ou banco');
  const teto = Number.parseInt(env.WHATSAPP_TETO_DIA, 10);   /* respostas do canal em 24 h */
  return criarResponder({
    banco, envio, segredo: cfg.resumo, log,
    criarVisitantes: ip => criarVisitantes(env, { ip }),
    chamarZero: req => atender(req, env, 'POST', undefined, ctx, OPCOES_ZAP),
    tetoCanal: Number.isInteger(teto) && teto > 0 ? teto : TETO_CANAL_PADRAO
  });
}

function verificar(request, cfg) {
  const v = verificacaoDoWebhook(new URL(request.url).searchParams, cfg.verificacao);
  /* a Meta quer o desafio como texto puro (só dígitos: conferido em verificacaoDoWebhook) */
  return v.ok ? new Response(v.desafio, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : json({ erro: 'Proibido.' }, 403);
}

export async function receber(request, env, ctx, deps = {}) {
  const log = deps.log || logPadrao;
  const cfg = configuracao(env);
  if (!cfg) return naoEncontrado();
  if (request.method !== 'GET' && request.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  const agora = deps.agora ?? Date.now();
  if (freio(ipDe(request), agora)) {
    if (agora - ultimoLogFreio >= LOG_FREIO_MS) { ultimoLogFreio = agora; log('freado: rajada acima de ' + FREIO_MAX + '/min do mesmo IP'); }   /* uma linha por minuto, não uma por pedido */
    return json({ erro: 'Muitas requisições.' }, 429);
  }
  if (request.method === 'GET') return verificar(request, cfg);

  if (Number(request.headers.get('content-length') || 0) > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);
  const cru = new Uint8Array(await request.arrayBuffer());
  if (cru.byteLength > LIMITE_BYTES) return json({ erro: 'Corpo grande demais.' }, 413);
  if (!assinaturaValida(cru, request.headers.get('x-hub-signature-256'), cfg.segredoDoApp)) {
    if (agora - ultimoLogAssinatura >= LOG_FREIO_MS) { ultimoLogAssinatura = agora; log('recusado: assinatura'); }   /* uma linha por minuto: assinatura falsa em rajada não enche o log */
    return json({ erro: 'Assinatura inválida.' }, 401);
  }

  let corpo;
  try { corpo = JSON.parse(new TextDecoder().decode(cru)); } catch { log('ignorado: formato', { motivo: 'JSON inválido' }); return json({ ok: true, ignorado: 'formato' }); }
  const { mensagens: lidas, ignoradas } = lerCorpo(corpo, agora, { numeroIdEsperado: cfg.numeroId });
  for (const motivo of new Set(ignoradas)) log('ignorado', { motivo });
  const repetidos = deps.repetidos || repetidosDaInstancia;
  const novas = [];
  let repetidas = 0;
  for (const m of lidas) {
    if (repetidos('m:' + m.id, agora)) { repetidas++; continue; }
    novas.push(m);
  }
  if (!novas.length) return json(repetidas ? { ok: true, repetido: true } : { ok: true, ignorado: 'formato' });

  /* o trabalho roda depois do 200: o responder guarda a mensagem antes e trata a própria falha, dentro do orçamento do waitUntil.
     Se ele LANÇAR (nada garantido), os ids são esquecidos e o reenvio da Meta passa pela primeira barreira de novo */
  const trabalho = Promise.resolve()
    .then(() => (deps.processar || processarDoAmbiente(env, ctx, log, cfg))(novas))
    .catch(e => { for (const m of novas) repetidos.esquecer?.('m:' + m.id); log('processar falhou', { erro: e && e.name ? e.name : 'erro' }); });
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(trabalho);
  else await trabalho;
  return json({ ok: true });
}

export const GET = (request, env, ctx) => receber(request, env, ctx);
export const POST = (request, env, ctx) => receber(request, env, ctx);
