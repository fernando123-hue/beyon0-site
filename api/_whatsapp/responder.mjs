/* ==========================================================================
   O ZERO RESPONDE PELO WHATSAPP (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md).
   O servidor faz o papel do navegador: o número é um visitante anônimo do Zero com uma conversa do site, e a mensagem passa
   pelo MESMO atender de api/vendas.mjs (acao=mensagem): valem todas as travas do Zero. Ordem:
     1. guarda a mensagem (message_id único no banco: o repetido que vale entre instâncias) e confere o teto do dia;
     2. não-texto = resposta fixa, sem IA;
     3. pega a VEZ do número (uma mensagem por número de cada vez: o refresh gira a cada uso e a conversa aceita uma IA por vez);
     4. renova a sessão (ou cria visitante + conversa na 1ª vez, ou quando a sessão se perdeu);
     5. chama o Zero com um IP próprio do número (ULA fd00::/8 do HMAC: os freios por IP não viram um balde só);
     6. responde pela Kapso; marca respondida/falhou; devolve a vez gravando a sessão nova (sempre, mesmo na falha).
   Nunca lança: o webhook já respondeu 200. O log não leva número, texto, token nem refresh.
   ========================================================================== */
import { createHmac } from 'node:crypto';
import { ORG } from '../_vendas/org.mjs';
import { ErroKapso } from './kapso.mjs';

export const TETO_DIA_PADRAO = 200;
const TENTATIVAS_VEZ = 30;
const ESPERA_VEZ_MS = 2000;
const VEZ_SEGUNDOS = 90;
export const SO_TEXTO = 'Por aqui eu consigo ler só mensagem escrita. Me conta por texto o que você precisa?';
export const DEU_PROBLEMA = 'Tive um problema aqui do meu lado. Me manda a mensagem de novo daqui a pouco?';

/* o "IP" do número: fd00:XXXX:XXXX:XXXX::1, 48 bits do HMAC (normalizarIp corta em /64: um balde por número, estável) */
export function ipDoNumero(numero, segredo) {
  const h = createHmac('sha256', segredo).update('ip-numero:' + numero).digest('hex');
  return 'fd00:' + h.slice(0, 4) + ':' + h.slice(4, 8) + ':' + h.slice(8, 12) + '::1';
}

const esperarPadrao = ms => new Promise(ok => setTimeout(ok, ms));

export function criarResponder({ banco, criarVisitantes, chamarZero, kapso, segredo, log, tetoDia = TETO_DIA_PADRAO, esperar = esperarPadrao, tentativasVez = TENTATIVAS_VEZ }) {
  const marcar = (id, estado, motivo) => banco('whatsapp_marcar', { message_id: id, estado, ...(motivo ? { motivo } : {}) }).catch(e => log('marcar falhou', { erro: e && e.codigo ? 'banco ' + e.codigo : 'erro' }));

  async function enviar(m, texto) {
    await kapso.enviarTexto({ numeroId: m.numeroId, para: m.de, texto });
  }

  async function pegarVez(numero) {
    for (let i = 0; i < tentativasVez; i++) {
      const v = await banco('whatsapp_pegar_vez', { numero, segundos: VEZ_SEGUNDOS });
      if (v && v.vez) return v;
      await esperar(ESPERA_VEZ_MS);
    }
    return null;
  }

  /* a sessão do visitante: renova o refresh guardado; sem ele (ou recusado), visitante e conversa novos */
  async function sessaoDe(vez, visitantes) {
    if (vez.refresh && vez.conversa_id) {
      const s = await visitantes.renovar(vez.refresh);
      if (s) return { token: s.token, refresh: s.refresh, visitante_id: vez.visitante_id, conversa_id: vez.conversa_id, nova: false };
      log('sessão perdida: conversa nova');
    }
    const s = await visitantes.criar();
    if (!s) return null;
    const c = await banco('vendas_iniciar', { org_slug: ORG, visitante_id: s.visitante_id, origem_meio: 'mensagem', origem_fonte: 'whatsapp' });
    return { token: s.token, refresh: s.refresh, visitante_id: s.visitante_id, conversa_id: c.conversa_id, nova: true };
  }

  /* o Zero pelo mesmo caminho do site; devolve o texto para o Zap (a resposta, ou a frase de recusa que a tela mostraria) */
  async function perguntarAoZero(sessao, texto, ip) {
    const r = await chamarZero(new Request('https://beyonzero.com.br/api/vendas?acao=mensagem', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + sessao.token, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ conversa_id: sessao.conversa_id, texto })
    }));
    let j = null;
    try { j = await r.json(); } catch { /* sem corpo legível: cai na frase fixa */ }
    if (r.ok && j && typeof j.resposta === 'string' && j.resposta.trim()) return { texto: j.resposta, motivo: null };
    if (r.status < 500 && j && typeof j.erro === 'string' && j.erro.trim()) return { texto: j.erro, motivo: 'zero ' + r.status };
    return { texto: DEU_PROBLEMA, motivo: 'zero ' + r.status };
  }

  return async function responder(m) {
    if (!m.de) { log('ignorada: sem número para responder'); return; }
    let recebida;
    try { recebida = await banco('whatsapp_receber', { message_id: m.id, numero: m.de }); }
    catch (e) { log('receber falhou', { erro: e && e.codigo ? 'banco ' + e.codigo : 'erro' }); return; }
    if (!recebida || !recebida.nova) { log('repetida (banco)'); return; }
    if (Number(recebida.ultimas_24h) > tetoDia) { log('teto do dia do canal'); await marcar(m.id, 'falhou', 'teto do dia'); return; }

    if (m.semTexto) {
      try { await enviar(m, SO_TEXTO); await marcar(m.id, 'respondida'); }
      catch (e) { log('envio falhou', { motivo: e instanceof ErroKapso ? e.motivo : 'erro' }); await marcar(m.id, 'falhou', e instanceof ErroKapso ? e.motivo : 'envio'); }
      return;
    }

    const vez = await pegarVez(m.de).catch(e => { log('vez falhou', { erro: e && e.codigo ? 'banco ' + e.codigo : 'erro' }); return null; });
    if (!vez) { log('sem a vez do número'); await marcar(m.id, 'falhou', 'ocupado'); return; }
    const ip = ipDoNumero(m.de, segredo);
    let sessao = null, limpar = false;
    try {
      sessao = await sessaoDe(vez, criarVisitantes(ip));
      if (!sessao) { await marcar(m.id, 'falhou', 'sem sessao'); return; }
      const z = await perguntarAoZero(sessao, m.texto, ip);
      if (z.motivo === 'zero 401') limpar = true;   /* o visitante não vale mais: a próxima abre conversa nova */
      await enviar(m, z.texto);
      await marcar(m.id, z.motivo === null || !z.motivo.startsWith('zero 5') ? 'respondida' : 'falhou', z.motivo);
      log('respondida', { nova: sessao.nova, motivo: z.motivo });
    } catch (e) {
      const motivo = e instanceof ErroKapso ? e.motivo : (e && e.codigo ? 'banco' : 'erro');
      log('responder falhou', { motivo });
      await marcar(m.id, 'falhou', motivo);
    } finally {
      const novo = sessao && !limpar ? { visitante_id: sessao.visitante_id, conversa_id: sessao.conversa_id, refresh: sessao.refresh } : {};
      await banco('whatsapp_devolver_vez', { numero: m.de, ...(limpar ? { limpar: true } : novo) })
        .catch(e => log('devolver a vez falhou', { erro: e && e.codigo ? 'banco ' + e.codigo : 'erro' }));
    }
  };
}
