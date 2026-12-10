/* ==========================================================================
   A ENTREGA PELO DONO, no painel (PR 3b-3; spec §5, §6, §8). Cada ação recebe o código JÁ normalizado (BZ-…) por api/painel.mjs, lê o que precisa
   (vendas_entrega_info), CONFERE com a mensagem certa para o dono (o banco confere de novo, como rede), calcula o prazo no servidor (a regra da captação) e chama
   a função do banco. O endereço gravado é sempre a ORIGEM do que o dono digitou (sem barra final, sem caminho). Nada aqui grava texto do cliente no log.
   D5: não existe aqui nada que aprove, publique ou encerre "por silêncio": pôr no ar exige a aprovação do cliente, e o motivo de encerrar é de lista fechada.
   (19/11) Pôr no ar exige também o RESTANTE pago (a ordem nova: ele é cobrado com o site pronto, na aprovação) e a entrega sem bloqueio (estorno, contestação).
   ========================================================================== */
import { criarTransporte } from '../_vendas/transporte.mjs';
import { configPagamentos } from '../_pagamentos/config.mjs';
import { criarServicoPagamentos } from '../_pagamentos/servico.mjs';
import { ORG } from '../_vendas/org.mjs';
import { pareceInjecao } from '../_vendas/seguranca.mjs';
import { problemaDaPrevia, problemaDoSite, origemDoSite } from './enderecos.mjs';
import { abrirPausa, iniciarPrazo, calcularEntregarAte, isoNoFuso, diasCorridosDesde, prazoVencido } from '../_material/prazo.mjs';
import { LIMITES } from './alarmes.mjs';
import ESQ from '../../js/orcamento-material-esquema.js';

export const MOTIVOS_DE_ENCERRAR = Object.freeze(['desistencia', 'atraso', 'producao_manual', 'outro', 'restante']);   /* lista fechada: nunca "sem resposta" (D5) e, desde 22/10, nunca "sem_material"; "restante" = aprovou e não pagou (nunca sozinho) */
export const MOMENTOS_DE_AVISO = Object.freeze(['previa', 'no_ar', 'material_parado', 'material_apagar']);
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const FALHA = () => json({ erro: 'Banco não configurado.' }, 503);   /* (uma resposta nova a cada uso: o corpo de uma Response só se lê uma vez) */

async function lerInfo(rpc, codigo) {
  try { return { info: await rpc('vendas_entrega_info', { org_slug: ORG, codigo }) }; }
  catch (e) {
    if (e && e.codigo === 'P0002') return { resposta: json({ erro: 'Pedido não encontrado.' }, 404) };
    console.error('[painel] entrega, leitura:', e && e.codigo);
    return { resposta: json({ erro: 'Não deu para ler a entrega agora.' }, 500) };
  }
}
/* o banco devolveu 55000 (passo), 40001 (a entrega mudou no meio) ou outro erro */
function erroDoBanco(e, rotulo, { prazo = false } = {}) {
  if (e && e.codigo === '55000') return json({ erro: 'O passo da entrega mudou: confira com "listar" e tente de novo.' }, 409);
  if (e && e.codigo === '40001') return json({ erro: 'A entrega mudou enquanto você agia. Rode de novo.' }, 409);
  if (e && e.codigo === 'P0002') return json({ erro: 'Pedido não encontrado.' }, 404);
  /* nas ações de prazo o 22023 é o relógio fora da janela (5 min) ou a data fora do padrão: não é erro de quem digitou */
  if (e && e.codigo === '22023' && prazo) return json({ erro: 'O banco recusou a hora desta ação (o relógio do servidor está fora da janela de 5 minutos do banco, ou a data do prazo não bate): confira o relógio e tente de novo.' }, 409);
  if (e && e.codigo === '22023') return json({ erro: 'Pedido inválido.' }, 400);
  console.error('[painel] ' + rotulo + ':', e && e.codigo);
  return json({ erro: 'Não deu para salvar agora.' }, 500);
}
const MOTIVO_RECUSA = {
  cedo: 'Ainda não é a hora: o prazo desta ação não chegou.',
  sem_numero: 'O número do WhatsApp ainda não está autorizado: o site não sai sem ele.',
  rodadas: 'O cliente já usou as rodadas de ajuste combinadas.',
  sem_importado: 'O pedido ainda não foi importado na captação: rode "importado BZ-… c-xxxxxx" antes.',
  endereco: 'O endereço não vale (o banco recusou).',
  estado: 'O material já não está em rascunho.',
  pagamento_em_andamento: 'Há um Pix do restante em andamento: espere ele expirar (30 minutos) ou cancele no Mercado Pago, e tente de novo.',
  dispensar: 'O número já está autorizado: o caminho é dispensar o material (dispensar BZ-…), não o aviso de material parado.',
  ja: 'Isso já foi registrado.',
  restante_pago: 'O restante deste pedido já foi pago: estorne o restante no Mercado Pago antes de encerrar (o pedido não fecha com o valor inteiro recebido e sem entrega).',
  sem_restante: 'O restante ainda não foi pago: o site só vai ao ar com ele pago (nem na conta da Beyon). A cobrança abriu quando o cliente aprovou a prévia.'
};
/* (19/11) "bloquear automaticamente a nossa entrega quando o cliente pedir reembolso": com a entrada estornada (inteira ou em parte), contestada ou com o projeto
   pausado, o banco recusa toda ação que anda com a entrega (55000). O painel lê `bloqueada` antes e diz o porquê; o banco é a trava de verdade */
const BLOQUEADA = 'Entrega BLOQUEADA: o pagamento deste pedido foi estornado, contestado ou está em disputa no Mercado Pago (o projeto está pausado). Nada avança nem vai ao ar. Confira no Mercado Pago; se houver devolução, encerre o pedido (encerrar BZ-… desistencia).';
const barrarBloqueada = info => (info && info.bloqueada ? json({ erro: BLOQUEADA }, 409) : null);
const RECUSA_GENERICA = 'O banco recusou esta ação: confira o passo da entrega na lista e tente de novo.';
/* a recusa de regra do banco ({ ok:false, motivo }) vira 409 com a frase em português; só o endereço fora do padrão é 422. `frases` troca a frase de um motivo para esta ação */
function recusar(r, frases = {}) {
  const motivo = r && r.motivo;
  return json({ erro: frases[motivo] || MOTIVO_RECUSA[motivo] || RECUSA_GENERICA }, motivo === 'endereco' ? 422 : 409);
}
/* encerrar por restante não pago (e registrar a cobrança, que vem antes): as recusas do banco com a frase de quem está no painel */
const FRASES_RESTANTE = Object.freeze({
  nao_aprovada: 'Encerrar por restante só vale com a prévia aprovada e o restante em aberto.',
  sem_cobranca: 'Antes registre a cobrança do restante: as 24 horas contam a partir dela.',
  cedo: 'Ainda não: só 24 horas depois da cobrança registrada.',
  desistencia: 'O cliente pediu para desistir e o pedido não fechou. Confira no Mercado Pago se a entrada voltou (se não voltou, devolva) e depois encerre pelo terminal, com o motivo desistência (encerrar BZ-… desistencia).',
  em_verificacao: 'Há um pagamento do restante em verificação: confira no Mercado Pago antes de encerrar.',
  restante_pago: 'O restante deste pedido já foi pago.',
  bloqueada: BLOQUEADA,
  ja: 'A cobrança deste pedido já foi registrada.'
});
/* desfazer a desistência parada: cada recusa diz que nada mudou e o que olhar */
const FRASES_DESFAZER = Object.freeze({
  nao_ha: 'Este pedido não tem um cancelamento parado.',
  encerrado: 'Este pedido já está encerrado: não há o que desfazer. Devolva a entrada no Mercado Pago.',
  devolvida: 'O Mercado Pago mostra a entrada como devolvida: o cancelamento não pode ser desfeito.',
  estado: 'O Mercado Pago não mostra a entrada paga e inteira (devolvida em parte, contestada ou diferente do pedido): nada foi desfeito. Confira lá.',
  sem_consulta: 'Não deu para consultar o Mercado Pago agora: nada foi desfeito. Tente de novo em alguns minutos.',
  em_andamento: 'A devolução está sendo tentada agora: espere alguns minutos e atualize.',
  a_confirmar: 'Um pedido de devolução foi enviado ao Mercado Pago e ainda pode se concluir: nada foi desfeito. Confira lá e tente de novo 24 horas depois do último envio.',
  mudou: 'O cancelamento mudou enquanto você agia: atualize e confira.'
});
const LEMBRETE_DEVOLUCAO = 'Se houve devolução, registre também na captação (desistiu / devolucao): são duas marcações. Se há prévia publicada deste pedido, apague-a.';
const LEMBRETE_RESTANTE = 'Guarde a sua cópia de trabalho (o site e o material), fora do Supabase, por 6 meses: o cliente pode voltar pagando só o restante. Se há prévia publicada deste pedido, apague-a.';
/* "ainda cedo" do dispensar e do aviso de material parado: os dois contam LIMITES.material_dias depois da entrada */
const fraseDoDia30 = dias => 'Ainda não: só depois de ' + LIMITES.material_dias + ' dias da entrada (hoje são ' + dias + ').';
const fraseCedo = dias => 'O aviso de material parado é a partir do dia ' + LIMITES.material_dias + ' depois da entrada (captação: o aviso só vale depois desse dia; hoje são ' + dias + ').';

/* o aviso prévio do apagamento do material (22/10, projeto parado há 5 meses): as recusas do banco com a frase certa (as de material parado falariam da entrada) */
const FRASES_APAGAR = Object.freeze({
  estado: 'O aviso prévio do apagamento só existe enquanto o projeto espera o material (passo "material").',
  sem_aviso: 'Registre antes o aviso de material parado (aviso BZ-… material-parado): o tempo de "parado" só começa nele.',
  nada: 'O cliente não mandou nada que possa ser apagado: não há o que avisar.',
  cedo: 'Ainda não: o aviso prévio é devido quando o projeto completa 5 meses parado (datas de Campo Grande), ou já foi dado depois da última mexida do cliente.',
  dispensar: 'O número já está autorizado: o caminho é dispensar o material (dispensar BZ-…), não apagá-lo.',
  ja: 'O aviso prévio do apagamento já foi registrado.'
});

/* M1 (clientes/entrega.mjs:162): o prazo corre até a PRÉVIA sair; vencido, ela não sai: o dono combina a nova data com o cliente, ou devolve a entrada se ele cancelar (21/11, dono). Desde 20/11 (dono) ele PARA na aprovação da prévia: depois dela o site só espera o restante e não há mais prazo nosso a vencer */
const instanteOk = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
/* o prazo guardado tem de ter datas que se leem: a conta (Intl) lança com data torta e o dono veria 500 */
function prazoLegivel(prazo) {
  if (!prazo || typeof prazo !== 'object' || !instanteOk(prazo.conta_desde)) return false;
  if (prazo.pausas !== undefined && !Array.isArray(prazo.pausas)) return false;
  return (prazo.pausas || []).every(p => p && instanteOk(p.desde) && (p.ate === null || instanteOk(p.ate)));
}
const PRAZO_TORTO = () => json({ erro: 'O prazo desta entrega tem uma data que não dá para ler: confira o prazo na lista de entregas antes de publicar.' }, 409);
/* a conta do prazo (Intl) lança RangeError com data torta que o prazoLegivel não vê (ex.: novas_datas): vira 409 com a frase, nunca exceção.
   Devolve a resposta que barra, ou null se pode seguir */
function barrarPeloPrazo(info, agora, oQue) {
  try {
    if (!prazoLegivel(info.prazo)) return PRAZO_TORTO();
    return prazoVencido(info.prazo, { prazoDias: info.prazo_dias }, agora) ? json({ erro: fraseDoAtraso(info, oQue) }, 409) : null;
  } catch (e) { if (e instanceof RangeError) return PRAZO_TORTO(); throw e; }
}
const fraseDoAtraso = (info, oQue) => 'O prazo combinado (' + info.entrega_ate + ') venceu: ' + oQue + ' agora esconderia o atraso. Avise o cliente e pergunte se ele segue (21/11, dono: o atraso não devolve a entrada por regra). Se ele pedir para cancelar, é a devolução por atraso: devolva a entrada, rode "encerrar BZ-… atraso" e registre a devolução na captação. Se o cliente quiser seguir: o site ainda não recebe a nova data (é pendência), e é preciso registrar a nova data antes de publicar.';

export function criarAcoesDoDono(env) {
  const rpc = criarTransporte(env);
  const agoraDe = () => { const a = new Date(); return { agora: a, iso: a.toISOString(), fuso: isoNoFuso(a) }; };
  const base = codigo => ({ org_slug: ORG, codigo });

  return {
    async previaPublicar(codigo, bruto) {
      if (!rpc) return FALHA();
      const { info, resposta } = await lerInfo(rpc, codigo); if (resposta) return resposta;
      if (!['producao', 'ajustes'].includes(info.passo)) return json({ erro: 'A entrega está em "' + info.passo + '": só se publica prévia quando ela está em produção ou em ajustes.' }, 409);
      const bloqueada = barrarBloqueada(info); if (bloqueada) return bloqueada;
      const problema = problemaDaPrevia(bruto.url, info.cliente_captacao);
      if (problema) return json({ erro: problema }, 422);
      const t = agoraDe();
      const atrasoPrevia = barrarPeloPrazo(info, t.agora, 'mostrar a prévia'); if (atrasoPrevia) return atrasoPrevia;   /* (M1) o prazo atual, ANTES de abrir a pausa (até a prévia sair o prazo corre; depois da aprovação, para) */
      try {
        const r = await rpc('vendas_previa_publicar', { ...base(codigo), url: new URL(bruto.url).origin, agora: t.iso, versao: info.versao, prazo: abrirPausa(info.prazo, t.fuso) });
        return r && r.ok ? json({ ok: true }) : recusar(r);
      } catch (e) { return erroDoBanco(e, 'prévia', { prazo: true }); }
    },

    async noAr(codigo, bruto) {
      if (!rpc) return FALHA();
      const { info, resposta } = await lerInfo(rpc, codigo); if (resposta) return resposta;
      if (info.passo !== 'aprovada') {
        return json({ erro: info.passo === 'previa' || info.passo === 'ajustes' || info.passo === 'producao'
          ? 'O cliente ainda não aprovou a prévia: o projeto para até ele responder (D5). Nada é publicado antes.'
          : 'A entrega está em "' + info.passo + '": só se põe no ar depois da aprovação.' }, 409);
      }
      const bloqueada = barrarBloqueada(info); if (bloqueada) return bloqueada;
      if (info.restante_pago !== true) return json({ erro: MOTIVO_RECUSA.sem_restante }, 409);   /* (19/11) o site só vai ao ar com o restante pago */
      const problema = problemaDoSite(bruto.url);
      if (problema) return json({ erro: problema }, 422);
      const t = agoraDe();
      /* (20/11, dono) sem conta de prazo aqui: o relógio do nosso prazo parou quando o cliente aprovou a prévia; a única condição para ir ao ar é o restante pago e limpo */
      try {
        const r = await rpc('vendas_no_ar', { ...base(codigo), url: origemDoSite(bruto.url), agora: t.iso, versao: info.versao });
        return r && r.ok ? json({ ok: true }) : recusar(r);
      } catch (e) { return erroDoBanco(e, 'no ar', { prazo: true }); }
    },

    async encerrar(codigo, bruto) {
      if (!rpc) return FALHA();
      if (!MOTIVOS_DE_ENCERRAR.includes(bruto.motivo)) return json({ erro: 'Motivo fora da lista: ' + MOTIVOS_DE_ENCERRAR.join(', ') + '. Não existe encerrar por silêncio do cliente (D5).' }, 400);
      try {
        const r = await rpc('vendas_encerrar', { ...base(codigo), motivo: bruto.motivo });
        const porRestante = bruto.motivo === 'restante';
        if (r && r.ok) return json({ ok: true, lembrete: porRestante ? LEMBRETE_RESTANTE : LEMBRETE_DEVOLUCAO });
        return recusar(r, porRestante ? FRASES_RESTANTE : {});
      } catch (e) { return erroDoBanco(e, 'encerrar'); }
    },

    async restanteCobrado(codigo) {
      if (!rpc) return FALHA();
      try {
        const r = await rpc('vendas_restante_cobrado', base(codigo));
        return r && r.ok ? json({ ok: true }) : recusar(r, FRASES_RESTANTE);
      } catch (e) { return erroDoBanco(e, 'cobrança do restante'); }
    },

    /* quem aprovou a prévia e ainda não pagou o restante: o contato é para o dono cobrar; nada aqui encerra */
    async restante() {
      if (!rpc) return FALHA();
      try {
        const [r, p] = await Promise.all([rpc('vendas_restante_lista', { org_slug: ORG }), rpc('desistencia_paradas', { org_slug: ORG })]);
        return json({ itens: r.itens || [], total: r.total || 0, parados: p.itens || [] });
      }
      catch (e) { console.error('[painel] restante:', e && e.codigo); return json({ erro: 'Não deu para ler os restantes agora.' }, 500); }
    },

    /* o cliente pediu para desistir, a devolução não saiu e ele vai seguir com o pedido: o serviço de pagamentos consulta o Mercado Pago antes */
    async desistenciaDesfazer(codigo) {
      if (!rpc) return FALHA();
      const cfg = configPagamentos(env);
      if (!cfg.ativo) return json({ erro: 'Pagamentos desligados: sem consultar o Mercado Pago nada é desfeito.' }, 503);
      try {
        const r = await criarServicoPagamentos({ banco: rpc, cfg }).desfazerDesistencia({ codigo });
        return r && r.ok ? json({ ok: true }) : recusar(r, FRASES_DESFAZER);
      } catch (e) { return erroDoBanco(e, 'desfazer a desistência'); }
    },

    async dispensar(codigo) {
      if (!rpc) return FALHA();
      const { info, resposta } = await lerInfo(rpc, codigo); if (resposta) return resposta;
      if (info.passo !== 'material') return json({ erro: 'A entrega está em "' + info.passo + '": só se dispensa o material de quem ainda não o enviou.' }, 409);
      const bloqueada = barrarBloqueada(info); if (bloqueada) return bloqueada;
      if (!instanteOk(info.entrada_em)) return json({ erro: 'A entrada desta entrega não tem data legível: confira na lista de entregas antes de dispensar o material.' }, 409);
      const dias = diasCorridosDesde(info.entrada_em);
      if (dias < LIMITES.material_dias) return json({ erro: fraseDoDia30(dias) }, 409);
      const falta = ESQ.faltas(info.material);
      if (falta.length) {
        return json({ erro: 'O número do WhatsApp ainda não está autorizado (falta: ' + falta.map(f => f.texto).join(', ') + '): sem a autorização expressa do cliente nada é publicado (captação, resposta 3). '
          + 'Registre o aviso de material parado (aviso BZ-… material-parado): o projeto fica parado até o cliente mandar o material ou autorizar.' }, 409);
      }
      const t = agoraDe();
      try {
        const prazo = iniciarPrazo({ entrada_em: info.entrada_em, numero_em: t.fuso });
        const entregaAte = calcularEntregarAte(prazo, { prazoDias: info.prazo_dias }, t.agora);
        const r = await rpc('vendas_material_dispensar', { ...base(codigo), agora: t.iso, versao: info.versao, prazo: { numero_em: t.fuso, conta_desde: prazo.conta_desde }, entrega_ate: entregaAte });
        if (r && r.ok) return json({ ok: true, entrega_ate: entregaAte, marcada_em: (info.material && info.material.autorizacao && info.material.autorizacao.marcada_em) || null });   /* (B5) a data REAL da marcação da caixa; o formulário leva a de hoje */
        return recusar(r, { cedo: fraseDoDia30(r && r.dias) });
      } catch (e) { return e instanceof RangeError ? PRAZO_TORTO() : erroDoBanco(e, 'dispensar', { prazo: true }); }
    },

    async avisoFeito(codigo, bruto) {
      if (!rpc) return FALHA();
      if (!MOMENTOS_DE_AVISO.includes(bruto.momento)) return json({ erro: 'Momento inválido: ' + MOMENTOS_DE_AVISO.join(', ') + '.' }, 400);
      try {
        const r = await rpc('vendas_aviso_feito', { ...base(codigo), momento: bruto.momento });
        if (r && r.ok) return json({ ok: true });
        return recusar(r, bruto.momento === 'material_apagar' ? FRASES_APAGAR : { cedo: fraseCedo(r && r.dias), estado: 'O aviso de material parado só existe enquanto o cliente ainda não enviou o material (passo "material").' });
      } catch (e) { return erroDoBanco(e, 'aviso'); }
    },

    /* a fila dos avisos da D1: o contato vai para o painel montar a mensagem (e o link de retomada de uso único, pelo `link_retomada` que já existe) */
    async avisos() {
      if (!rpc) return FALHA();
      try { const r = await rpc('vendas_avisos_lista', { org_slug: ORG }); return json({ itens: r.itens || [], total: r.total || 0 }); }
      catch (e) { console.error('[painel] avisos:', e && e.codigo); return json({ erro: 'Não deu para ler os avisos agora.' }, 500); }
    },

    /* a lista de ajustes como DADO: o selo de texto suspeito por item; a produção a lê dentro da moldura do briefing (scripts/entregas-lib.mjs) */
    async ajustes(codigo) {
      if (!rpc) return FALHA();
      try {
        const r = await rpc('vendas_ajustes_da_entrega', base(codigo));
        return json({ passo: r.passo, previa_url: r.previa_url, ajustes: (r.ajustes || []).map(a => ({ ...a, suspeito: pareceInjecao(String(a.texto || '')) })) });
      } catch (e) { return erroDoBanco(e, 'ajustes'); }
    }
  };
}
