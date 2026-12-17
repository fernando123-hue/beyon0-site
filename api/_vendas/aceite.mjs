/* ==========================================================================
   O ACEITE COM VERSÃO (spec docs/superpowers/specs/2026-11-13-orcamento-conversa-design.md §5 e Anexo B, N6/N6b).
   O texto do aceite mora no módulo comum (js/orcamento-rotulos.js, ACEITE). A tela manda a versão que mostrou; o servidor só aceita a
   VIGENTE (uma aba velha ou uma página em cache recebe 409 e recarrega) e grava, junto do aceite, a versão e o hash do texto,
   calculado AQUI (o conteúdo nunca vem do cliente: ele só diz qual viu).
   (Z1a, docs/specs/2026-11-30-zap-pedido-aceite.md) Cada canal tem o seu texto: o site vale só a versão da tela (a1), o Zap só a
   dele (a2, ACEITE_ZAP), que o código manda pelo número e cuja entrega fica marcada no banco.
   ========================================================================== */
import R from '../../js/orcamento-rotulos.js';

export const VERSAO_ACEITE = R.ACEITE.versao;
export const TEXTO_ACEITE = R.ACEITE.texto;
export const VERSAO_ACEITE_ZAP = R.ACEITE_ZAP.versao;
export const TEXTO_ACEITE_ZAP = R.ACEITE_ZAP.texto;
/* as condições aceitas no "Li e confirmo" do resumo (a versão é a data de /condicoes; o hash, o do texto dela) */
export const VERSAO_CONDICOES = R.CONDICOES.versao;
export const HASH_CONDICOES = R.CONDICOES.hash;
export const CONDICOES_MUDARAM = 'As condições foram atualizadas. Recarregue a página, confira o resumo e as condições de novo e confirme.';
export const condicoesVigentes = versao => versao === VERSAO_CONDICOES;
export const ACEITE_MUDOU = 'O texto do aceite foi atualizado. Recarregue a página e confira de novo antes de enviar.';

const TEXTOS = Object.freeze({ [VERSAO_ACEITE]: TEXTO_ACEITE, [VERSAO_ACEITE_ZAP]: TEXTO_ACEITE_ZAP });
const VIGENTE = Object.freeze({ site: VERSAO_ACEITE, zap: VERSAO_ACEITE_ZAP });

/* a versão vigente do canal ('zap' ou o site, o padrão) */
export const versaoVigente = canal => (canal === 'zap' ? VIGENTE.zap : VIGENTE.site);
export const aceiteVigente = (versao, canal) => versao === versaoVigente(canal);

/* SHA-256 do texto de uma versão conhecida (a do site, sem argumento), em hexadecimal (Web Crypto: o mesmo no Worker e no Node) */
const guardados = new Map();
export async function hashDoAceite(versao = VERSAO_ACEITE) {
  if (!Object.hasOwn(TEXTOS, versao)) throw new Error('versão de aceite desconhecida');
  if (guardados.has(versao)) return guardados.get(versao);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(TEXTOS[versao])));
  const hash = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  guardados.set(versao, hash);
  return hash;
}
