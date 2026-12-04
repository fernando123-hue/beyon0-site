/* ==========================================================================
   O PEDIDO DE UM PREÇO ANTIGO (revisão de 03/12, M4): a estimativa gravada antes da troca de tabela pode levar o que saiu da
   oferta (um extra, a entrega antes do prazo, o mapa do pacote). Ela não vira pedido: o servidor refaz a conta pela tabela
   ativa sem isso, grava o valor novo, diz o que mudou e a pessoa envia de novo, já vendo o que paga.
   Vale para os dois canais (site e WhatsApp). Sem nada fora da oferta, não muda nada.
   ========================================================================== */
import { Recusa } from './recusa.mjs';
import { ErroBanco } from './transporte.mjs';
import { regrasAtivas } from './regras-ativas.mjs';
import { estimar } from './precos.mjs';
import { semOrfaos, escolhasDe, comEscolhasGravadas } from './escolhas-extras.mjs';
import { oQueSaiu } from './oferta.mjs';

const ETAPAS_ANTES_DO_PEDIDO = ['descoberta', 'estimativa'];
const EM_ATUALIZACAO = 'A tabela de valores está em atualização. Deixe um recado.';
const PRECISA_DE_RECADO = 'O seu orçamento inclui um item que hoje não oferecemos. Deixe um recado.';
const TENTE_DE_NOVO = 'A tabela de valores mudou. Confira o valor e tente de novo, ou deixe um recado.';
const reais = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const juntar = x => (x.length < 2 ? x.join('') : x.slice(0, -1).join(', ') + ' e ' + x[x.length - 1]);

export async function conferirOfertaDoPedido(banco, { vid, conversaId, canal }) {
  const est = await banco('vendas_estado', { conversa_id: conversaId, visitante_id: vid });
  /* (sem preço, com pedido já feito ou fora das etapas do preço: quem recusa é o banco, como sempre) */
  if (!est?.estimativa?.fatores || est.pedido || !ETAPAS_ANTES_DO_PEDIDO.includes(est.conversa?.etapa)) return;
  const ativa = await regrasAtivas(banco);
  if (!ativa) throw new Recusa(503, EM_ATUALIZACAO, { recado: true });
  const tabela = ativa.regras;
  const saiu = oQueSaiu(est.estimativa, tabela);
  if (!saiu) return;
  if (saiu.formato) throw new Recusa(409, PRECISA_DE_RECADO, { recado: true });
  const f = est.estimativa.fatores;
  const adicionais = semOrfaos(Object.fromEntries(Object.entries(f.adicionais || {}).filter(([k]) => !saiu.extras.includes(k))), f.formato, tabela);
  const e = estimar({ ...f, adicionais, urgencia: f.urgencia === true && !saiu.urgencia }, tabela);
  if (e.erros || e.encaminhar_diagnostico) throw new Recusa(409, PRECISA_DE_RECADO, { recado: true });
  try {
    await banco('vendas_registrar_estimativa', { conversa_id: conversaId, visitante_id: vid, regras_id: ativa.id, fatores: e.fatores,
      valor_total: e.valor_total, sinal: e.sinal, prazo_dias: e.prazo_dias, fase: e.fase, detalhes: comEscolhasGravadas(e, escolhasDe(est.estimativa, tabela)) });
  } catch (x) {
    /* (a tabela trocou neste instante, a conversa andou em outra aba ou bateu o teto de estimativas: nada de pedido com o preço velho) */
    if (x instanceof ErroBanco && (x.codigo === '55000' || x.codigo === '23514')) throw new Recusa(409, TENTE_DE_NOVO, { recado: true });
    throw x;
  }
  const depois = canal === 'zap' ? ' Para seguir, é só me avisar: envio o aceite de novo.' : ' Confira e envie o pedido de novo.';
  throw new Recusa(409, 'Tiramos do seu orçamento o que hoje não oferecemos: ' + juntar(saiu.nomes) + '. Com isso, o valor é '
    + reais(e.valor_total) + ' e o prazo, ' + e.prazo_dias + ' dias úteis.' + depois);
}
