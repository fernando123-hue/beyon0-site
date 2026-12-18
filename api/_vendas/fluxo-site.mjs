/* ==========================================================================
   A ação `ler-site` (P2 da identidade; dono, 18/12/2026: "Pode ler o site, mas com cuidado pra gente não cair em nenhum link malicioso").
   A pessoa digita o endereço do site que a empresa tem hoje; o servidor baixa só o TEXTO da página (e até 2 arquivos de estilo do MESMO site),
   acha as cores e devolve SÓ elas: { site: { cores: ['#rrggbb', ...] }, motivo: null }. Nada fica guardado: nem o endereço, nem a página, nem as
   cores. A pessoa vê as cores achadas, tira as que não são da marca e manda as que ficaram pelo canal que já existe (respostas.cores, P1a).
   Ordem do caminho, da mais barata à mais cara: interruptor (BZ_IDENTIDADE) → sessão (401) → endereço (lista de recusa, pura) → freio por visitante
   → conversa dela, aberta (404/409) → freios por IP e por conversa → busca guardada → extrator. Tudo o que não é erro de quem chama volta como
   "sem leitura" (200, site: null, motivo): a tela segue sem o site e o Zero diz isso. O endereço e o nome do site NÃO vão ao log: só o motivo.
   Limite conhecido: os freios são por isolado do Worker (como os da reação); por cima deles valem o freio geral por IP e o anti-robô da sessão.
   ========================================================================== */
import { Recusa } from './recusa.mjs';
import { ehUuid } from '../_valida-app.mjs';
import { criarFreio, ipDe } from '../_freio.mjs';
import { identidadeLigada } from './identidade.mjs';
import { enderecoDoSite } from './site-atual.mjs';
import { buscarSite } from './site-atual-busca.mjs';
import { extrairDoHtml, extrairDoCss, juntarCores } from './site-atual-extrator.mjs';

const DIA_MS = 24 * 60 * 60e3, DEZ_MIN = 10 * 60e3;
export const LIMITES_SITE = Object.freeze({ visitante: { max: 6, janelaMs: DEZ_MIN }, ip: { max: 12, janelaMs: DEZ_MIN }, por_conversa: 5 });
const exigir = (cond, status, msg) => { if (!cond) throw new Recusa(status, msg); };

/* por isolado, no módulo: o fluxo é criado a cada pedido (vendas.mjs) e um freio dentro dele zeraria sempre */
export const criarFreiosDoSite = () => ({
  visitante: criarFreio(LIMITES_SITE.visitante),
  ip: criarFreio(LIMITES_SITE.ip),
  conversa: criarFreio({ max: LIMITES_SITE.por_conversa, janelaMs: DIA_MS })
});
const FREIOS = criarFreiosDoSite();
const logPadrao = dados => console.error(JSON.stringify({ origem: 'site-atual', ...dados }));

export function criarAcoesDoSite({ env, visitante, donoDaConversa, etapas, requestId = null, leitor = {}, freios = FREIOS, log = logPadrao }) {
  const sem = motivo => ({ site: null, motivo });

  async function lerSite({ request, corpo }) {
    if (!identidadeLigada(env)) return sem('desligada');
    const vid = await visitante(request);
    exigir(ehUuid(corpo?.conversa_id), 400, 'Conversa inválida.');
    /* (o endereço digitado errado não gasta a cota de ninguém: a conferência é pura, sem banco e sem rede) */
    const e = enderecoDoSite(corpo?.endereco);
    if (!e.ok) return sem('endereco');
    if (freios.visitante(vid)) return sem('limite');
    await donoDaConversa(vid, corpo.conversa_id, etapas);
    if (freios.ip(request ? ipDe(request) : 'sem-ip') || freios.conversa(corpo.conversa_id)) return sem('limite');

    const t0 = Date.now();
    const opcoes = { buscar: leitor.buscar, resolver: leitor.resolver, ...(leitor.prazoMs ? { prazoMs: leitor.prazoMs } : {}) };
    const pagina = await buscarSite(e.url, opcoes);
    if (!pagina.ok) { log({ nivel: 'aviso', evento: 'leitura do site', motivo: pagina.motivo, ms: Date.now() - t0, request_id: requestId }); return sem(pagina.motivo); }
    const doHtml = extrairDoHtml(pagina.texto, pagina.url);
    /* os arquivos de estilo do mesmo site (já filtrados pelo extrator), cada um pelo MESMO guarda; um que falhar só não conta */
    const folhas = await Promise.all(doHtml.folhas.map(u => buscarSite(u, { ...opcoes, tipo: 'css' }).catch(() => ({ ok: false }))));
    const doCss = folhas.filter(f => f.ok).map(f => extrairDoCss(f.texto));
    const cores = juntarCores([doHtml.cores, ...doCss]);
    log({ nivel: 'info', evento: 'leitura do site', motivo: cores.length ? 'ok' : 'sem_cores', cores: cores.length, folhas: doCss.length, ms: Date.now() - t0, request_id: requestId });
    return cores.length ? { site: { cores }, motivo: null } : sem('sem_cores');
  }

  return { lerSite };
}
