/* ==========================================================================
   O SITE ATUAL DO CLIENTE, parte 2: A BUSCA GUARDADA (P2 da identidade; dono, 18/12/2026: "com cuidado pra gente não cair em nenhum link malicioso").
   Baixa o TEXTO de uma página pública, como dado, e mais nada: nunca executa, nunca segue download, nunca abre anexo.
   Ordem de cada salto, da mais barata à mais cara, e qualquer falha devolve só um CÓDIGO curto (nunca o endereço nem a mensagem do erro):
   1. o endereço passa na lista de recusa (site-atual.mjs: https, sem usuário, porta 443, nome público, nada de IP nem encurtador);
   2. o DNS resolve SÓ para internet pública (v4 e v6, sem rede privada, loopback, link local nem metadados de nuvem) ANTES de qualquer conexão;
   3. a busca vai sem cookie nem credencial, só GET, com redirecionamento MANUAL: cada salto volta ao passo 1 e ao 2, no máximo 3 saltos e só dentro
      do mesmo site (www, subdomínio); outro domínio é recusado;
   4. a resposta tem de ser 200, do tipo esperado (HTML ou CSS) e sem cara de download (content-disposition: attachment);
   5. o corpo é lido em fluxo e CORTADO no limite (o content-length não é confiado); o prazo vale para a operação inteira, corpo incluído.
   Limite conhecido, dito com franqueza: a conferência do DNS e a conexão do fetch são duas consultas (DNS rebinding). No Worker da Cloudflare a
   conexão a rede privada nem existe (o fetch do Worker não alcança 10.x, 127.x ou 169.254.x), então a conferência aqui é a segunda trava, não a única.
   Quem chama injeta `buscar` e `resolver` (nos testes, de mentira): nada aqui toca a rede por conta própria além do que o chamador deixa.
   ========================================================================== */
import { enderecoDoSite, ipPublico, mesmoSite } from './site-atual.mjs';

const MAX_SALTOS = 3, PRAZO_MS = 6000, LIMITE_HTML = 500000, LIMITE_CSS = 300000;
const TIPOS = { html: /^(?:text\/html|application\/xhtml\+xml)\b/i, css: /^text\/css\b/i };
const REDIRECIONAMENTOS = new Set([301, 302, 303, 307, 308]);
const CABECALHOS = { accept: 'text/html,application/xhtml+xml,text/css;q=0.9', 'accept-language': 'pt-BR,pt;q=0.9', 'user-agent': 'Mozilla/5.0 (compatible; BeyonZeroBot/1.0)' };

class Prazo extends Error {}
const recusa = motivo => ({ ok: false, motivo });
/* descartar um corpo NÃO se espera: o cancel de um servidor hostil pode nunca responder, e a resposta à pessoa não pode ficar presa nele */
function soltar(fluxo) {
  try { const p = fluxo && fluxo.cancel && fluxo.cancel(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* (já fechado) */ }
}

/* o DNS por DoH da Cloudflare (A e AAAA): só o nome do site sai, nada do cliente. Sem resposta = lista vazia = recusa. */
export async function resolverPublico(host, buscar = globalThis.fetch) {
  const consulta = tipo => buscar('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(host) + '&type=' + tipo, {
    headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(3000)
  }).then(r => (r.ok ? r.json() : Promise.reject(new Error('dns'))))
    .then(j => (Array.isArray(j && j.Answer) ? j.Answer.filter(a => (a.type === 1 || a.type === 28) && typeof a.data === 'string').map(a => a.data) : []));
  const feitas = await Promise.allSettled([consulta('A'), consulta('AAAA')]);
  /* (revisão de segurança, 18/12) uma das duas consultas falhou = recusa: o fetch podia usar justamente o endereço que ficou sem conferir */
  if (feitas.some(f => f.status === 'rejected')) throw new Error('dns');
  return feitas.flatMap(f => f.value);
}

/* url JÁ normalizada (https) -> { ok:true, url, texto, cortado } | { ok:false, motivo } ; motivo: endereco rede redirecionamento status tipo prazo falha */
export async function buscarSite(url, opcoes = {}) {
  const { buscar = globalThis.fetch, resolver = resolverPublico, prazoMs = PRAZO_MS, tipo = 'html' } = opcoes;
  const limiteBytes = opcoes.limiteBytes || (tipo === 'css' ? LIMITE_CSS : LIMITE_HTML);
  if (typeof url !== 'string' || !/^https:\/\//.test(url)) return recusa('endereco');
  const inicio = enderecoDoSite(url);
  if (!inicio.ok) return recusa('endereco');

  const controle = new AbortController();
  let estourou = false, cronometro;
  const prazo = new Promise((_, rej) => { cronometro = setTimeout(() => { estourou = true; controle.abort(); rej(new Prazo()); }, prazoMs); });
  prazo.catch(() => {});   /* (a rejeição só é lida dentro da corrida; sem isto o Node a trata como não tratada) */
  const dentroDoPrazo = p => Promise.race([Promise.resolve(p), prazo]);
  const motivoDe = padrao => (estourou ? 'prazo' : padrao);

  try {
    let atual = inicio.url;
    for (let salto = 0; salto <= MAX_SALTOS; salto++) {
      const host = new URL(atual).hostname;
      let ips;
      try { ips = await dentroDoPrazo(resolver(host)); } catch { return recusa(motivoDe('rede')); }
      if (!Array.isArray(ips) || !ips.length || !ips.every(ipPublico)) return recusa('rede');

      let r;
      try {
        r = await dentroDoPrazo(buscar(atual, { method: 'GET', redirect: 'manual', headers: CABECALHOS, signal: controle.signal }));
      } catch { return recusa(motivoDe('falha')); }

      if (REDIRECIONAMENTOS.has(r.status)) {
        soltar(r.body);
        const destino = r.headers.get('location');
        if (!destino || salto === MAX_SALTOS) return recusa('redirecionamento');
        let u;
        try { u = new URL(destino, atual); } catch { return recusa('redirecionamento'); }
        if (u.protocol !== 'https:') return recusa('redirecionamento');
        const e = enderecoDoSite(u.href);
        if (!e.ok || !mesmoSite(e.host, inicio.host)) return recusa('redirecionamento');
        /* a consulta (?lang=pt) é inofensiva e muitos sites só respondem com ela: volta no salto; o mesmo endereço de novo é laço */
        const proximo = e.url + (u.search && u.search.length <= 200 ? u.search : '');
        if (proximo === atual) return recusa('redirecionamento');
        atual = proximo;
        continue;
      }
      if (r.status !== 200) { soltar(r.body); return recusa([401, 403, 429].includes(r.status) ? 'bloqueado' : 'status'); }   /* (o site barrou o leitor: a tela diz outra coisa que "não existe") */
      const cab = r.headers.get('content-type') || '';
      if (!TIPOS[tipo].test(cab) || /attachment/i.test(r.headers.get('content-disposition') || '')) {
        soltar(r.body);
        return recusa('tipo');
      }
      return await lerCorpo(r, limiteBytes, dentroDoPrazo, atual, motivoDe);
    }
    return recusa('redirecionamento');
  } finally {
    clearTimeout(cronometro);
    controle.abort();   /* (solta qualquer conexão que sobrou) */
  }
}

/* o corpo em fluxo, parando no limite; o prazo vale para cada leitura */
async function lerCorpo(r, limiteBytes, dentroDoPrazo, url, motivoDe) {
  const leitor = r.body && r.body.getReader ? r.body.getReader() : null;
  if (!leitor) return recusa('falha');
  const decodificador = new TextDecoder('utf-8', { fatal: false });
  let texto = '', lidos = 0, cortado = false;
  try {
    for (;;) {
      const { done, value } = await dentroDoPrazo(leitor.read());
      if (done) break;
      lidos += value.byteLength;
      texto += decodificador.decode(value, { stream: true });
      if (lidos >= limiteBytes) { cortado = true; break; }
    }
  } catch { soltar(leitor); return recusa(motivoDe('falha')); }
  if (cortado) soltar(leitor);
  texto += decodificador.decode();
  return { ok: true, url, texto: texto.slice(0, limiteBytes), cortado };
}
