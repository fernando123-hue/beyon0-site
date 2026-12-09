/* ==========================================================================
   A TABELA DE ROTAS DO WORKER: /api/<nome> → a função que já existe em api/<nome>.mjs.
   Na frente de todo handler: nome só da tabela (404), método da tabela (405), na Cloudflare o IP vem SÓ do
   cf-connecting-ip validado e os cabeçalhos de IP do cliente são apagados (403 sem ele), corpo limitado POR ROTA
   (3 × o limite do handler: 1 unidade de texto do JS ≤ 3 bytes em UTF-8), erro interno genérico, cabeçalhos da API.
   O servidor local (docs/servidor.mjs) passa por aqui também.
   ========================================================================== */
import { randomUUID } from 'node:crypto';
import * as vendas from '../api/vendas.mjs';
import * as pagamentos from '../api/pagamentos.mjs';
import * as rotinas from '../api/rotinas.mjs';
import * as evento from '../api/evento.mjs';
import * as leads from '../api/leads.mjs';
import * as painel from '../api/painel.mjs';
import * as atendente from '../api/atendente.mjs';
import * as whatsapp from '../api/whatsapp.mjs';
import { LIMITE_BYTES as LIMITE_EVENTO } from '../api/_valida.mjs';
import { naCloudflare } from '../api/_ambiente.mjs';
import { normalizarIp } from '../api/_vendas/ip.mjs';
import { tokenDe } from '../api/_supabase.mjs';
import { VOZ_MAX_BYTES } from '../api/_vendas/voz.mjs';

const BYTES_POR_UNIDADE = 3;
const LIMITE_ROTINAS = 4096;
export const ROTAS = Object.freeze({
  /* ctx: true = a rota recebe o ctx do Worker como 3º argumento, para o waitUntil: vendas (a sombra do JEV, o aquecimento do
     banco e o e-mail ao dono) e pagamentos (o e-mail ao dono sai depois da resposta ao Mercado Pago). As outras não recebem:
     rotinas e as demais leem o 3º argumento como dependências de teste, e pagamentos também (por isso o ctx dele vai no 4º) */
  /* corpo: o áudio do microfone (acao=transcrever) é binário e passa de 48 KB; ele ganha o teto próprio, MAS só com um token de
     visitante de forma válida: sem isso, 401 antes de ler um byte (um anônimo não faz o Worker guardar 2 MB por requisição) */
  vendas:     { limite: BYTES_POR_UNIDADE * vendas.LIMITE_BYTES, corpo: (url, request) => (url.searchParams.get('acao') === 'transcrever' ? (tokenDe(request) ? { limite: VOZ_MAX_BYTES } : { resposta: json({ erro: 'Sessão inválida ou expirada.' }, 401) }) : null), ctx: true, GET: (r, e, c) => vendas.atender(r, e, 'GET', undefined, c), POST: (r, e, c) => vendas.atender(r, e, 'POST', undefined, c) },
  pagamentos: { limite: BYTES_POR_UNIDADE * pagamentos.LIMITE_BYTES, ctx: true, GET: (r, e, c) => pagamentos.receber(r, e, {}, c), POST: (r, e, c) => pagamentos.receber(r, e, {}, c) },
  rotinas:    { limite: LIMITE_ROTINAS, GET: rotinas.executar, POST: rotinas.executar },
  evento:     { limite: BYTES_POR_UNIDADE * LIMITE_EVENTO, POST: evento.receber },
  leads:      { limite: BYTES_POR_UNIDADE * leads.LIMITE_BYTES, GET: leads.listar, POST: leads.criar },
  painel:     { limite: BYTES_POR_UNIDADE * painel.CORPO_MAX, GET: painel.ler, POST: painel.mudar },
  /* o atendente do site do CLIENTE: OPTIONS só aqui (preflight do navegador); a própria rota confere a origem contra os domínios do cliente */
  atendente:  { limite: BYTES_POR_UNIDADE * atendente.LIMITE_BYTES, GET: atendente.GET, POST: atendente.POST, OPTIONS: atendente.OPTIONS },
  /* o WhatsApp da Beyon pela API oficial da Meta (spec 2026-12-02). Desligada ou com configuração incompleta, OCULTA: todo método dá 404, igual a
     rota que não existe. O limite é em bytes DIRETOS (api/whatsapp.mjs explica a conta), sem a multiplicação por 3. ctx: o Zero trabalha no waitUntil */
  whatsapp:   { limite: whatsapp.LIMITE_BYTES, ctx: true, oculta: env => whatsapp.oculta(env), GET: whatsapp.GET, POST: whatsapp.POST }
});
const METODOS = ['GET', 'POST', 'OPTIONS'];
/* o HSTS igual ao das páginas (_headers): o _headers não vale para a resposta do Worker */
const CABECALHOS_API = { 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000' };

const json = (dados, status, extra = {}) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CABECALHOS_API, ...extra } });
const log = dados => console.error(JSON.stringify({ origem: 'worker', nivel: 'erro', ...dados }));

async function lerLimitado(request, limite) {
  if (!request.body) return new Uint8Array(0);
  const leitor = request.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) { await leitor.cancel(); return null; }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  partes.reduce((pos, p) => { tudo.set(p, pos); return pos + p.byteLength; }, 0);
  return tudo;
}

/* na Cloudflare: só o cf-connecting-ip (a borda sobrescreve o que o cliente mandar); o x-forwarded-for do cliente
   (a Cloudflare ACRESCENTA a ele, o 1º item é do atacante) e todo cabeçalho de IP que só outra plataforma garante
   (todo x-vercel-*, x-real-ip, true-client-ip, forwarded) somem: código futuro não pode confiar num valor forjado */
const CABECALHOS_DE_IP_ALHEIOS = /^(?:x-vercel-.*|x-real-ip|true-client-ip|forwarded)$/;
function cabecalhosDeIp(request, env) {
  const h = new Headers(request.headers);
  if (!naCloudflare(env)) return h;
  const ip = (h.get('cf-connecting-ip') || '').trim();
  for (const nome of [...h.keys()]) if (CABECALHOS_DE_IP_ALHEIOS.test(nome)) h.delete(nome);
  h.delete('x-forwarded-for');
  if (!ip || !normalizarIp(ip)) return null;
  h.set('x-forwarded-for', ip);
  return h;
}

const comCabecalhosDaApi = resposta => {
  const h = new Headers(resposta.headers);
  for (const [k, v] of Object.entries(CABECALHOS_API)) h.set(k, v);
  if (!h.has('cache-control')) h.set('cache-control', 'no-store');
  return new Response(resposta.body, { status: resposta.status, statusText: resposta.statusText, headers: h });
};

export function criarRoteador(rotas = ROTAS) {
  /* ctx: o do Worker (waitUntil), entregue só às rotas com ctx: true. No servidor local não há ctx */
  return async function rotear(request, env, ctx) {
    const url = new URL(request.url);
    const m = /^\/api\/([a-z]+)\/?$/.exec(url.pathname);
    const rota = m && Object.hasOwn(rotas, m[1]) ? rotas[m[1]] : null;
    /* oculta(env): a rota desligada responde igual a uma que não existe, em QUALQUER método (sem 405 com allow que a anuncie) */
    if (!rota || (typeof rota.oculta === 'function' && rota.oculta(env))) return json({ erro: 'Não encontrado.' }, 404);
    const fn = METODOS.includes(request.method) && Object.hasOwn(rota, request.method) ? rota[request.method] : null;
    if (!fn) return json({ erro: 'Método não permitido.' }, 405, { allow: METODOS.filter(x => Object.hasOwn(rota, x)).join(', ') });
    try {   /* (a leitura do corpo também: se o cliente cortar no meio, sai o 500 com request_id, não a falha crua do runtime) */
      const headers = cabecalhosDeIp(request, env);
      if (!headers) return json({ erro: 'Proibido.' }, 403);
      let corpo;
      if (request.method === 'POST') {
        const especial = typeof rota.corpo === 'function' ? rota.corpo(url, request) : null;
        if (especial && especial.resposta) return especial.resposta;
        const limite = especial && especial.limite ? especial.limite : rota.limite;
        if (Number(request.headers.get('content-length') || 0) > limite) return json({ erro: 'Corpo grande demais.' }, 413);
        corpo = await lerLimitado(request, limite);
        if (corpo === null) return json({ erro: 'Corpo grande demais.' }, 413);
      }
      /* um Request NOVO: o corpo já foi lido; o handler lê o dele normalmente */
      const novo = new Request(url, { method: request.method, headers, body: corpo && corpo.byteLength ? corpo : undefined });
      return comCabecalhosDaApi(await (rota.ctx === true ? fn(novo, env, ctx) : fn(novo, env)));
    } catch (e) {
      const id = randomUUID();
      log({ request_id: id, rota: m[1], erro: e && e.name ? e.name : 'erro' });   /* (sem mensagem: pode ter dado pessoal) */
      return json({ erro: 'Erro interno.', pedido: id }, 500, { 'x-request-id': id });
    }
  };
}

export const rotear = criarRoteador();
