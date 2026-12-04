/* ==========================================================================
   OS AVISOS AO CLIENTE ENVIADOS SOZINHOS (spec docs/superpowers/specs/2026-12-02-avisos-automaticos-design.md, saída A; decisões do
   dono de 04/12: e-mail pedido no passo do material, lembretes sem ele, textos do painel como base).
   Para cada aviso DEVIDO (a fila do painel, app.vendas_avisos_lista: a regra de quando vale mora lá) de um pedido que tem o e-mail dos
   avisos: 1) RESERVA no banco (app.vendas_aviso_reservar: só quem reserva envia; o evento e a rotina podem chegar juntos); 2) cria o link de
   retomada (uso único, 7 dias; só o hash vai ao banco); 3) envia pelo Resend; 4) registra pelo MESMO caminho do dono
   (app.vendas_aviso_resultado → app.vendas_aviso_feito: é o registro do "no ar" que abre a contagem dos 3 dias do restante).
   • Interruptor: só com BZ_AVISOS=ligado, só em produção (a origem do link) e com a chave do Resend. Desligado, nada é lido nem reservado.
   • Recusa do Resend (HTTP): libera a reserva e conta a falha; 3 seguidas e o aviso fica só na fila do painel (o dono manda à mão).
     Tempo esgotado ou rede caída: o e-mail pode ter saído, então a reserva fica até vencer (1 h) e a idempotência do Resend cobre a repetição.
   • Nunca lança, exceto SemOrcamento (o orçamento de subpedidos da rotina). Log sem e-mail, sem código e sem texto do cliente.
   • Sem e-mail do cliente o aviso segue na fila do painel, como sempre foi. Suspender o site continua sendo decisão do dono.
   ========================================================================== */
import { REMETENTE, RESEND_URL, RESPONDER_PARA, ORIGEM_SITE, TEMPO_MAXIMO_MS, htmlDe, emailPermitido } from '../_pagamentos/confirmacao.mjs';
import { ORG } from '../_vendas/org.mjs';
import { novoCodigoRetomada, hashDaRetomada, DIAS_RETOMADA } from '../_vendas/retomada.mjs';
import { ambienteDe } from '../_ambiente.mjs';
import { SemOrcamento } from '../_orcamento.mjs';
import { textoDo } from './avisos-textos.mjs';

export const avisosLigados = env => String((env && env.BZ_AVISOS) || '').trim() === 'ligado' && ambienteDe(env) === 'producao';
const CHAVE_VALIDA = /^[A-Za-z0-9_-]{8,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_ITENS_POR_RODADA = 6;   /* até 4 subpedidos por aviso: a rotina diária tem 45 e já gasta a maior parte */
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
  paragrafos.push('Para falar com a gente, é só responder este e-mail.', 'Beyon Zero\nbeyonzero.com.br');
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
          body: JSON.stringify({ from: REMETENTE, to: [para], reply_to: RESPONDER_PARA, subject: assunto, html, text: texto }),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (e) {
        if (e instanceof SemOrcamento) throw e;
        return { enviado: false, recusado: false, motivo: motivoDoErro(e) };
      }
      if (!r.ok) return { enviado: false, recusado: true, motivo: 'http ' + r.status };
      return { enviado: true };
    }
  };
}

const log = (nivel, dados) => (nivel === 'erro' ? console.error : console.warn)(JSON.stringify({ origem: 'avisos', nivel, ...dados }));

/* a rodada: lê a fila, reserva e envia. `conversaId` limita a UM pedido (o evento do painel); sem ele, a fila inteira (a rotina) */
export async function enviarAvisos({ banco, env, enviador, conversaId = null, maxItens = MAX_ITENS_POR_RODADA }) {
  const resumo = { enviados: 0, sem_email: 0, recusados: 0, incertos: 0, pulados: 0 };
  if (!avisosLigados(env)) return { ...resumo, desligado: true };
  if (!enviador || !enviador.ligado) { log('aviso', { evento: 'avisos não enviados: sem RESEND_API_KEY' }); return { ...resumo, desligado: true }; }
  let itens;
  try { itens = ((await banco('vendas_avisos_lista', { org_slug: ORG })) || {}).itens || []; }
  catch (e) {
    if (e instanceof SemOrcamento) throw e;
    log('erro', { evento: 'a fila de avisos não foi lida', codigo: (e && e.codigo) || 'erro' });
    return resumo;
  }
  const fila = itens.filter(i => i && UUID.test(String(i.conversa_id)) && (!conversaId || i.conversa_id === conversaId) && textoDo(i)).slice(0, maxItens);
  for (const item of fila) {
    const rv = await tentar(() => banco('vendas_aviso_reservar', { org_slug: ORG, conversa_id: item.conversa_id, momento: item.momento }), 'a reserva falhou');
    if (!rv || !rv.ok) { if (rv && rv.motivo === 'sem_email') resumo.sem_email++; else resumo.pulados++; continue; }
    const resultado = enviado => tentar(() => banco('vendas_aviso_resultado', { org_slug: ORG, conversa_id: item.conversa_id, momento: item.momento, enviado }), 'o resultado não foi gravado');
    /* o link de retomada: se o banco recusar, o aviso volta à fila (a reserva é liberada), nada sai sem o link */
    const codigo = novoCodigoRetomada();
    const criou = await tentar(() => banco('vendas_criar_retomada', { org_slug: ORG, conversa_id: item.conversa_id, codigo_hash: hashDaRetomada(codigo), dias: DIAS_RETOMADA }), 'o link de retomada não foi criado');
    if (!criou) { await resultado(false); resumo.recusados++; continue; }
    const msg = montarAviso({ momento: item.momento, passo: rv.passo || item.passo }, linkDaRetomada(codigo));
    if (!msg) { await resultado(false); resumo.recusados++; continue; }
    const r = await enviador.enviar({ para: rv.email, ...msg, idempotencia: 'aviso/' + item.conversa_id + '/' + item.momento });
    if (r.enviado) { await resultado(true); resumo.enviados++; continue; }
    log('erro', { evento: 'aviso não saiu', falha: true, momento: item.momento, motivo: r.motivo, conversa_id: item.conversa_id });
    if (r.recusado) { await resultado(false); resumo.recusados++; } else resumo.incertos++;   /* (incerto: a reserva fica; o Resend repete com a mesma chave) */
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
