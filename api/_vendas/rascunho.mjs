/* ==========================================================================
   MAPA VIVO v2, Fase 3, PR 3b: o RASCUNHO que a tela mostrou (plano docs/superpowers/plans/2026-11-28-mapa-vivo-fase3-pr3-servidor.md).
   No Enter com o nó firme, a mensagem leva `rascunho: { acao, peca }`. Aqui: a conferência contra a tabela do aparelho (js/mapa-ajuste.js), a
   dica que vai ao ESTADO (só texto, com o título da TABELA, nunca o que veio do corpo) e a coincidência com o plano oficial (para o log).
   A fronteira não muda: o plano oficial é só o do desenhar_planta validado; o rascunho nunca vira plano.
   ========================================================================== */
import AJUSTE from '../../js/mapa-ajuste.js';
import { PECAS_DO_AJUSTE } from './reacao.mjs';

const ACOES = Object.freeze(['entra', 'sai']);
const ehObjeto = o => !!o && typeof o === 'object' && !Array.isArray(o);

/* o corpo -> { acao, peca } do conjunto fechado, ou null (só as duas chaves; o resto do objeto é ignorado) */
export function rascunhoDoCorpo(x) {
  if (!ehObjeto(x) || typeof x.acao !== 'string' || typeof x.peca !== 'string') return null;
  if (!ACOES.includes(x.acao) || !PECAS_DO_AJUSTE.includes(x.peca)) return null;
  return { acao: x.acao, peca: x.peca };
}

/* a dica ao Zero: o que a tela já mostrou, com o título da tabela; o plano continua dele */
export function dicaDoRascunho(r) {
  const titulo = AJUSTE.PECAS[r.peca].titulo;
  const pedido = r.acao === 'entra' ? 'incluir "' + titulo + '"' : 'tirar "' + titulo + '"';
  return 'Só uma dica: antes desta resposta, a tela já mostrou no mapa, em esboço, o pedido de ' + pedido + '. O plano oficial é o seu (desenhar_planta);'
    + ' se fizer o ajuste, use a peça de sempre; se não fizer, diga em uma frase curta por quê.';
}

/* o plano oficial depois do turno bate com o rascunho? entra: tem um nó da peça; sai: não tem mais. Sem plano ou sem rascunho: null */
export function coincide(r, plano) {
  if (!r || !ehObjeto(plano) || !Array.isArray(plano.nos)) return null;
  const icones = AJUSTE.PECAS[r.peca].icones;
  const tem = plano.nos.some(n => n && icones.includes(n.icone));
  return r.acao === 'entra' ? tem : !tem;
}
