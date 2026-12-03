/* ==========================================================================
   O QUE ESTÁ À VENDA, LIDO DA TABELA ATIVA (dono, 2026-12-03: nove itens ficam fora até passar no teste na própria Beyon;
   cofre: 01 Empresa/Processos/validar-em-nos-antes-de-vender.md). Um lugar só para o Zero (consultor.mjs), o painel, a tela
   (estado.fora_da_oferta), o mapa vivo, o preço de uma aba velha, o pedido (pedido-oferta.mjs) e o gerador dos modelos.
   Devolver o item à tabela devolve a venda. PURO.
   ========================================================================== */
import { listaDoPacote } from './precos.mjs';

export const temAdicional = (regras, chave) => Object.hasOwn(regras?.adicionais || {}, chave);
export const temAtendente = regras => Object.keys(regras?.adicionais || {}).some(k => k.startsWith('atendente_ia_'));
export const temUrgencia = regras => !!regras?.multiplicadores?.urgencia;
const FALA_DE_MAPA = /\bmapa\b/i;
export const temMapa = regras => Object.values(regras?.formatos || {}).some(f => (f.inclui || []).some(t => FALA_DE_MAPA.test(t)));

/* as FUNÇÕES que a pessoa pode pedir (os códigos de api/_vendas/briefing.mjs) e que só se vendem se a tabela as traz. O nome é o
   que o gerador dos modelos lê */
const FUNCOES = Object.freeze({
  agendamento: [r => temAdicional(r, 'agendamento'), 'marcação de horário pelo site'],
  blog: [r => temAdicional(r, 'blog'), 'blog ou área de notícias'],
  catalogo: [r => temAdicional(r, 'catalogo'), 'catálogo de produtos'],
  idioma: [r => temAdicional(r, 'idioma'), 'site em outro idioma'],
  ia: [temAtendente, 'atendente de IA ou chat no site'],
  mapa: [temMapa, 'mapa no site']
});
/* sem tabela, tudo isso fica fora (fecha) */
export const foraDaOferta = regras => Object.keys(FUNCOES).filter(k => !regras || !FUNCOES[k][0](regras));
/* as telas já nascem escondendo todas (js/mapa-ajuste.js e js/orcamento-escopo-estado.js): o estado só manda a lista quando a
   tabela ativa difere disso */
export const ehOPadraoDaTela = fora => fora.length === Object.keys(FUNCOES).length;

/* os extras que saíram em 2026-12-03: uma aba aberta antes da troca ainda os manda marcados. O preço sai sem eles (a versão
   diferente avisa); chave que nunca foi item continua recusada pelo motor */
const RETIRADOS = Object.freeze(['perfil_google', 'agendamento', 'blog', 'catalogo', 'idioma', 'atendente_ia_essencial', 'atendente_ia_profissional', 'atendente_ia_avancado']);
export const semRetirados = (extras, tabela) => Object.fromEntries(Object.entries(extras).filter(([k]) => temAdicional(tabela, k) || !RETIRADOS.includes(k)));

/* o que o gerador dos modelos não pode prometer: o que está fora e o orçamento não cobrou (um orçamento antigo que cobrou, leva) */
export function naoPrometer(regras, fatores) {
  const cobrados = Object.entries(fatores?.adicionais || {}).filter(([, q]) => q > 0).map(([k]) => k);
  return foraDaOferta(regras).filter(k => !cobrados.includes(k) && !(k === 'ia' && cobrados.some(c => c.startsWith('atendente_ia_'))));
}
export const nomesDoQueNaoSeFaz = chaves => (chaves || []).filter(k => Object.hasOwn(FUNCOES, k)).map(k => FUNCOES[k][1]);

/* o que uma estimativa GRAVADA traz e a tabela ativa não vende: { extras (chaves), urgencia, mapa, formato, nomes } ou null */
export function oQueSaiu(estimativa, regras) {
  const f = estimativa?.fatores;
  if (!f || !regras) return null;
  const d = estimativa.detalhes || {};
  const extras = Object.entries(f.adicionais || {}).filter(([k, q]) => q > 0 && !temAdicional(regras, k)).map(([k]) => k);
  const urgencia = f.urgencia === true && !temUrgencia(regras);
  const mapa = !temMapa(regras) && [...listaDoPacote(d.formato?.no_pacote), ...listaDoPacote(d.formato?.inclui)].some(t => FALA_DE_MAPA.test(t));
  const formato = !Object.hasOwn(regras.formatos || {}, f.formato);
  if (!extras.length && !urgencia && !mapa && !formato) return null;
  const gravados = [...(d.itens || []), ...(d.fase_seguinte?.itens || [])];
  const nomes = [...extras.map(k => gravados.find(i => i.chave === k)?.nome || k), ...(urgencia ? ['entrega antes do prazo'] : []), ...(mapa ? ['mapa no site'] : [])];
  return { extras, urgencia, mapa, formato, nomes };
}
