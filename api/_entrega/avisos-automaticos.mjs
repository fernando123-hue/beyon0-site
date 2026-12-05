/* ==========================================================================
   OS AVISOS AO CLIENTE ENVIADOS SOZINHOS (spec docs/superpowers/specs/2026-12-02-avisos-automaticos-design.md, saída A; decisões do
   dono de 04/12: e-mail pedido no passo do material, lembretes sem ele, textos do painel como base).
   Para cada aviso DEVIDO (a fila do painel: a regra de quando vale mora lá; a rotina lê só o que tem e-mail e ainda não saiu) de um pedido
   que tem o e-mail dos avisos: 1) RESERVA no banco (app.vendas_aviso_reservar: só quem reserva envia; o evento e a rotina podem chegar juntos); 2) cria o link de
   retomada (uso único, 7 dias; só o hash vai ao banco); 3) envia pelo Resend; 4) registra pelo MESMO caminho do dono
   (app.vendas_aviso_resultado → o registro do dono: é o registro do "no ar" que abre a contagem dos 3 dias do restante).
   • Interruptor: só com BZ_AVISOS=ligado (ou ligada), só em produção (a origem do link) e com a chave do Resend. Desligado, nada é lido nem reservado.
   • Recusa do Resend (HTTP): libera a reserva e conta a falha; 3 seguidas e o aviso fica só na fila do painel (o dono manda à mão).
     Tempo esgotado ou rede caída: o e-mail pode ter saído e repetir mandaria o mesmo aviso duas vezes; então a insistência PARA (resultado
     incerto = 3 falhas) e o aviso fica na fila do painel, para o dono decidir. Cada tentativa leva um link novo (e uma chave de idempotência nova).
   • Orçamento da rotina: cada aviso gasta 5 subpedidos (reservar, link, conferir, Resend, resultado); só começa um com folga para os cinco e para a
     retenção; o envio nunca fica sem o registro por falta de orçamento no meio.
   • Nunca lança, exceto SemOrcamento (o orçamento de subpedidos da rotina). Log sem e-mail, sem código e sem texto do cliente.
   • Sem e-mail do cliente o aviso segue na fila do painel, como sempre foi. Suspender o site continua sendo decisão do dono.
   ========================================================================== */
import { REMETENTE, RESEND_URL, RESPONDER_PARA, ORIGEM_SITE, TEMPO_MAXIMO_MS, htmlDe, emailPermitido } from '../_pagamentos/confirmacao.mjs';
import { ORG } from '../_vendas/org.mjs';
import { novoCodigoRetomada, hashDaRetomada, DIAS_RETOMADA } from '../_vendas/retomada.mjs';
import { ambienteDe } from '../_ambiente.mjs';
import { SemOrcamento } from '../_orcamento.mjs';
import { textoDo } from './avisos-textos.mjs';

/* o interruptor aceita "ligado" e "ligada" (a entrega usa "ligada": quem digita um no lugar do outro não fica com o recurso mudo) */
/* (a coleta do e-mail abre onde o envio pode existir: produção e o servidor local; numa prévia/staging a tela não promete o que nunca sairia) */
export const avisosHabilitados = env => /^ligad[oa]$/.test(String((env && env.BZ_AVISOS) || '').trim()) && ambienteDe(env) !== 'previa';
export const avisosLigados = env => avisosHabilitados(env) && ambienteDe(env) === 'producao';
const CHAVE_VALIDA = /^[A-Za-z0-9_-]{8,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_ITENS_POR_RODADA = 6;   /* 5 subpedidos por aviso: a rotina diária tem 45 e já gasta boa parte */
export const SUBPEDIDOS_POR_AVISO = 5;   /* reservar, criar o link, conferir o e-mail, enviar, gravar o resultado */
const FOLGA_FINAL = 1;   /* o que fica para as etapas da rotina que vêm depois dos avisos (a limpeza das métricas) */
export const linkDaRetomada = codigo => ORIGEM_SITE + '/orcamento#retomar=' + codigo;

/* o corpo do e-mail: "Olá,", o texto do aviso (o link numa linha só, no <a>), a saída para responder e a assinatura */
export function montarAviso(item, link) {
  const t = textoDo(item);
  if (!t) return null;
  const linhas = t.texto(link).split('\n'), paragrafos = ['Olá,'];
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i + 1] === link) { paragrafos.push({ texto: linhas[i], link }); i++; }
    else paragrafos.push(linhas[i]);
  }
  /* quem recebe pode não ser quem pediu (o endereço foi digitado por outra pessoa ou com um erro que passou nas duas digitações): diz por que chegou, como parar e que o link é só de quem pediu */
  paragrafos.push('O link é só seu. Não repasse para ninguém.',
    'Você recebeu este e-mail porque este endereço foi informado para os avisos de um pedido na Beyon Zero. Se não foi você, responda "não" a este e-mail e paramos de escrever.',
    'Para falar com a gente, é só responder este e-mail.', 'Beyon Zero\nbeyonzero.com.br');
  const texto = paragrafos.map(p => typeof p === 'string' ? p : p.texto + '\n' + p.link).join('\n\n') + '\n';
  return { assunto: t.assunto, texto, html: htmlDe(paragrafos) };
}

const motivoDoErro = e => (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) ? 'tempo' : 'rede';

/* envia UM e-mail pelo Resend. { enviado: true } | { enviado: false, recusado: true|false, motivo }; nunca lança (só SemOrcamento) */
export function criarEnviador({ chave, fetch: buscar = globalThis.fetch, timeoutMs = TEMPO_MAXIMO_MS } = {}) {
  const ligado = typeof chave === 'string' && CHAVE_VALIDA.test(chave) && typeof buscar === 'function';
  return {
    ligado,
    contado: contar => criarEnviador({ chave, fetch: contar(buscar), timeoutMs }),
    async enviar({ para, assunto, texto, html, idempotencia }) {
      if (!ligado) return { enviado: false, recusado: false, motivo: 'sem chave' };
      if (!emailPermitido(para)) return { enviado: false, recusado: true, motivo: 'e-mail inválido' };
      let r;
      try {
        r = await buscar(RESEND_URL, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + chave, 'content-type': 'application/json', 'idempotency-key': idempotencia },
          body: JSON.stringify({ from: REMETENTE, to: [para], reply_to: RESPONDER_PARA, subject: assunto, html, text: texto, headers: { 'List-Unsubscribe': '<mailto:' + RESPONDER_PARA + '?subject=Parar%20os%20avisos>' } }),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (e) {
        if (e instanceof SemOrcamento) throw e;
        return { enviado: false, recusado: false, motivo: motivoDoErro(e) };
      }
      if (r.ok) return { enviado: true };
      /* 429: o Resend não aceitou agora, nada saiu e não é culpa do aviso (não conta falha; a rodada para). 5xx: pode ter enfileirado, então é INCERTO (como o tempo
         esgotado). O resto (4xx): recusa de verdade, conta 1 das 3 falhas */
      if (r.status === 429) return { enviado: false, recusado: false, transitorio: true, motivo: 'http 429' };
      if (r.status >= 500) return { enviado: false, recusado: false, motivo: 'http ' + r.status };
      return { enviado: false, recusado: true, motivo: 'http ' + r.status };
    }
  };
}

const log = (nivel, dados) => (nivel === 'erro' ? console.error : console.warn)(JSON.stringify({ origem: 'avisos', nivel, ...dados }));

/* a rodada: lê a fila, reserva e envia. `conversaId` limita a UM pedido (o evento do painel); sem ele, a fila inteira (a rotina) */
export async function enviarAvisos({ banco, env, enviador, conversaId = null, maxItens = MAX_ITENS_POR_RODADA, restantes = () => Infinity }) {
  const resumo = { enviados: 0, sem_email: 0, recusados: 0, incertos: 0, pulados: 0, sem_orcamento: 0, sem_registro: 0, transitorios: 0 };   /* sem_orcamento: quantos ficaram para a próxima rotina */
  if (!avisosLigados(env)) return { ...resumo, desligado: true };
  if (!enviador || !enviador.ligado) { log('aviso', { evento: 'avisos não enviados: sem RESEND_API_KEY' }); return { ...resumo, desligado: true }; }
  let itens;
  try { itens = ((await banco('rotinas_avisos_devidos', { org_slug: ORG })) || {}).itens || []; }
  catch (e) {
    if (e instanceof SemOrcamento) throw e;
    log('erro', { evento: 'a fila de avisos não foi lida', codigo: (e && e.codigo) || 'erro' });
    return resumo;
  }
  const fila = itens.filter(i => i && UUID.test(String(i.conversa_id)) && (!conversaId || i.conversa_id === conversaId) && textoDo(i)).slice(0, maxItens);
  for (let n = 0; n < fila.length; n++) {
    const item = fila[n];
    if (restantes() < SUBPEDIDOS_POR_AVISO + FOLGA_FINAL) { resumo.sem_orcamento = fila.length - n; break; }
    const rv = await tentar(() => banco('vendas_aviso_reservar', { org_slug: ORG, conversa_id: item.conversa_id, momento: item.momento }), 'a reserva falhou');
    if (!rv || !rv.ok) { if (rv && rv.motivo === 'sem_email') resumo.sem_email++; else resumo.pulados++; continue; }
    const resultado = (enviado, modo = null) => tentar(() => banco('vendas_aviso_resultado', { org_slug: ORG, conversa_id: item.conversa_id, momento: item.momento, desde: rv.desde, enviado, ...(modo ? { [modo]: true } : {}) }), 'o resultado não foi gravado');
    /* o link de retomada: se o banco recusar, o aviso volta à fila (a reserva é liberada), nada sai sem o link */
    const codigo = novoCodigoRetomada();
    let criou = true;
    try { await banco('vendas_criar_retomada', { org_slug: ORG, conversa_id: item.conversa_id, codigo_hash: hashDaRetomada(codigo), dias: DIAS_RETOMADA }); }
    catch (e) {
      if (e instanceof SemOrcamento) throw e;
      criou = false;
      /* só a queda do banco (sem resposta, 5xx, 429) devolve a reserva sem contar falha; qualquer outro erro (conversa que não pode mais ser retomada, regra,
         permissão) é recusa de verdade: conta falha e o aviso para em 3, em vez de voltar à fila para sempre */
      const queda = e && (e.codigo === '08006' || /^HTTP(5\d\d|429)$/.test(String(e.codigo)));
      const definitivo = !queda;
      log('erro', { evento: 'o link de retomada não foi criado', codigo: (e && e.codigo) || 'erro' });
      await resultado(false, definitivo ? null : 'transitorio');
      if (definitivo) resumo.recusados++; else resumo.pulados++;
    }
    if (!criou) continue;
    const msg = montarAviso({ momento: item.momento, passo: rv.passo || item.passo }, linkDaRetomada(codigo));
    if (!msg) { await resultado(false); resumo.recusados++; continue; }
    /* o cliente pode ter trocado ou tirado o e-mail desde a reserva (e a troca apaga os links): confere de novo, com a entrega travada, antes de mandar o link novo */
    const conf = await tentar(() => banco('vendas_aviso_conferir', { org_slug: ORG, conversa_id: item.conversa_id, momento: item.momento, desde: rv.desde, email: rv.email }), 'a conferência falhou');
    if (!conf || !conf.ok) { await resultado(false, 'transitorio'); resumo.pulados++; continue; }
    const r = await enviador.enviar({ para: rv.email, ...msg, idempotencia: 'aviso/' + item.conversa_id + '/' + item.momento + '/' + hashDaRetomada(codigo).slice(0, 16) });   /* (o corpo leva o link novo: a chave acompanha) */
    if (r.enviado) {
      const reg = await resultado(true);
      /* o e-mail JÁ saiu; se o registro do dono falhou (pedido bloqueado entre a reserva e agora) o aviso segue na fila do painel: fica no log, sem dado pessoal */
      if (!reg || !reg.ok || (reg.registro && reg.registro.ok === false)) { log('erro', { evento: 'aviso enviado, mas não registrado', falha: true, momento: item.momento, conversa_id: item.conversa_id }); resumo.sem_registro++; }
      resumo.enviados++; continue;
    }
    log('erro', { evento: 'aviso não saiu', falha: true, momento: item.momento, motivo: r.motivo, conversa_id: item.conversa_id });
    if (r.transitorio) { await resultado(false, 'transitorio'); resumo.transitorios++; break; }   /* (limite do Resend: a reserva é devolvida sem falha e a rodada para) */
    if (r.recusado) { await resultado(false); resumo.recusados++; } else { await resultado(false, 'incerto'); resumo.incertos++; }   /* (incerto: a insistência para; o dono decide pela fila do painel) */
  }
  return resumo;
}

/* uma chamada ao banco que nunca derruba a rodada (só SemOrcamento sobe); null = falhou, já registrado no log */
async function tentar(fn, evento) {
  try { return await fn(); }
  catch (e) {
    if (e instanceof SemOrcamento) throw e;
    log('erro', { evento, codigo: (e && e.codigo) || 'erro' });
    return null;
  }
}
