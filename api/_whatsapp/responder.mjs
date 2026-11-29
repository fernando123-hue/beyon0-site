/* ==========================================================================
   O ZERO RESPONDE PELO WHATSAPP (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md).
   O servidor faz o papel do navegador: o número é um visitante anônimo do Zero com uma conversa do site, e a mensagem passa
   pelo MESMO atender de api/vendas.mjs (acao=mensagem): valem todas as travas do Zero.
   TEMPO (revisões, rodada 1): o waitUntil da Cloudflare corta em 30 s depois do 200. Tudo aqui cabe num orçamento de 25 s:
     1. guarda as mensagens (message_id único = repetido entre instâncias; tetos por número e do canal; o texto fica até ser
        respondido);
     2. pega a VEZ do número em passos curtos (token de posse); sem ela dentro do orçamento, a mensagem fica PENDENTE e quem
        tem a vez (ou a próxima mensagem do número) a responde junto;
     3. quem tem a vez junta TODAS as pendentes do número num turno só do Zero (rajada "oi" + "quero um site" = 1 resposta),
        enquanto couber no orçamento;
     4. sessão: renova o refresh guardado, ou cria visitante (guardado já) e conversa;
     5. o Zero com um IP próprio do número (ULA do HMAC: os freios por IP não viram um balde só) e com tempo limite;
     6. responde pela Kapso, marca as mensagens e devolve a vez gravando a sessão nova (sempre, mesmo na falha).
   Nunca lança: o webhook já respondeu 200. O log não leva número, texto, token nem refresh.
   ========================================================================== */
import { createHmac } from 'node:crypto';
import { ORG } from '../_vendas/org.mjs';
import { ErroKapso } from './kapso.mjs';

export const TETO_CANAL_PADRAO = 100;   /* respostas em 24 h: ~US$ 0,05 por turno → custo limitado, sem comer os US$ 25/dia do site */
export const TETO_NUMERO = 30;
export const ORCAMENTO_MS = 25e3;
const PASSO_VEZ_MS = 1500;
const VEZ_SEGUNDOS = 45;           /* maior que os 30 s do waitUntil: quem foi cortado no meio solta sozinho */
const RODADA_MINIMA_MS = 12e3;     /* só começa um turno do Zero com isto de orçamento */
const ENVIO_MS = 5e3;              /* o que fica guardado para a Kapso depois do Zero */
const RODADAS_MAX = 3;
const TEXTO_TURNO_MAX = 1900;      /* o Zero aceita até 2.000 caracteres por mensagem (limparMensagem) */
const TIPOS_CALADOS = new Set(['reaction', 'unsupported', 'system', 'ephemeral', 'request_welcome']);
const ZERO_COM_FRASE = new Set([409, 429, 503]);   /* frases de limite/etapa que fazem sentido no chat; o resto, a frase fixa */
const ZERO_LIMPA = new Set([401, 404, 409]);        /* a conversa não aceita mais: a próxima mensagem abre outra */
export const SO_TEXTO = 'Por aqui eu consigo ler só mensagem escrita. Me conta por texto o que você precisa?';
export const DEU_PROBLEMA = 'Tive um problema aqui do meu lado. Me manda a mensagem de novo daqui a pouco?';

/* o "IP" do número: fd00:XXXX:XXXX:XXXX::1, 48 bits do HMAC (normalizarIp corta em /64: um balde por número, estável).
   Efeito sabido: no Zap o freio por IP do site vira freio por número; o freio do canal são os tetos acima */
export function ipDoNumero(numero, segredo) {
  const h = createHmac('sha256', segredo).update('ip-numero:' + numero).digest('hex');
  return 'fd00:' + h.slice(0, 4) + ':' + h.slice(4, 8) + ':' + h.slice(8, 12) + '::1';
}

const esperarPadrao = ms => new Promise(ok => setTimeout(ok, ms));
const comPrazo = (promessa, ms) => new Promise((ok, falha) => {
  const t = setTimeout(() => falha(Object.assign(new Error('tempo'), { tempo: true })), Math.max(1, ms));
  promessa.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); falha(e); });
});
const motivoDe = e => (e instanceof ErroKapso ? e.motivo : e && e.tempo ? 'zero tempo' : e && e.codigo ? 'banco' : 'erro');

export function criarResponder({ banco, criarVisitantes, chamarZero, kapso, segredo, log, tetoCanal = TETO_CANAL_PADRAO, tetoNumero = TETO_NUMERO,
  esperar = esperarPadrao, agora = () => Date.now(), orcamentoMs = ORCAMENTO_MS, rodadaMinimaMs = RODADA_MINIMA_MS, envioMs = ENVIO_MS, passoVezMs = PASSO_VEZ_MS }) {
  const seguro = (rotulo, p) => p.catch(e => { log(rotulo + ' falhou', { motivo: motivoDe(e) }); return null; });
  const marcar = (ids, estado, motivo) => (ids.length ? seguro('marcar', banco('whatsapp_marcar', { ids, estado, ...(motivo ? { motivo } : {}) })) : null);
  const enviar = (m, texto) => kapso.enviarTexto({ numeroId: m.numeroId, para: m.de, texto });
  const avisarProblema = m => seguro('envio', enviar(m, DEU_PROBLEMA));

  async function pegarVez(numero, prazo) {
    while (agora() + rodadaMinimaMs <= prazo) {
      const v = await banco('whatsapp_pegar_vez', { numero, segundos: VEZ_SEGUNDOS });
      if (v && v.vez) return v;
      await esperar(passoVezMs);
    }
    return null;
  }

  /* a sessão do visitante, guardada em `s` aos poucos (o finally grava o que houver: visitante+refresh mesmo sem conversa) */
  async function abrirSessao(vez, visitantes, s) {
    if (vez.refresh) {
      const r = await visitantes.renovar(vez.refresh);
      if (r) Object.assign(s, { token: r.token, refresh: r.refresh, visitante_id: vez.visitante_id, conversa_id: vez.conversa_id });
      else log('sessão perdida: conversa nova');
    }
    if (!s.token) {
      const c = await visitantes.criar();
      if (!c) return false;
      Object.assign(s, { token: c.token, refresh: c.refresh, visitante_id: c.visitante_id, conversa_id: null, nova: true });
    }
    if (!s.conversa_id) {
      const c = await banco('vendas_iniciar', { org_slug: ORG, visitante_id: s.visitante_id, origem_meio: 'mensagem', origem_fonte: 'whatsapp' });
      s.conversa_id = c.conversa_id;
    }
    return true;
  }

  /* o Zero pelo mesmo caminho do site, com tempo limite; devolve { texto, motivo, falhou, limpar } */
  async function perguntarAoZero(s, texto, ip, prazoMs) {
    const r = await comPrazo(chamarZero(new Request('https://beyonzero.com.br/api/vendas?acao=mensagem', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + s.token, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ conversa_id: s.conversa_id, texto })
    })), prazoMs);
    let j = null;
    try { j = await r.json(); } catch { /* sem corpo legível: cai na frase fixa */ }
    const limpar = ZERO_LIMPA.has(r.status);
    if (r.ok && j && typeof j.resposta === 'string' && j.resposta.trim()) return { texto: j.resposta, motivo: null, falhou: false, limpar: false };
    if (ZERO_COM_FRASE.has(r.status) && j && typeof j.erro === 'string' && j.erro.trim()) return { texto: j.erro, motivo: 'zero ' + r.status, falhou: false, limpar };
    return { texto: DEU_PROBLEMA, motivo: 'zero ' + r.status, falhou: true, limpar };
  }

  /* junta as pendentes com texto até caber num turno (as que sobram ficam para a próxima rodada) */
  function juntar(itens) {
    const ids = [], partes = [];
    let total = 0;
    for (const it of itens) {
      if (typeof it.texto !== 'string') continue;
      if (partes.length && total + it.texto.length + 1 > TEXTO_TURNO_MAX) break;
      ids.push(it.message_id); partes.push(it.texto.slice(0, TEXTO_TURNO_MAX)); total += it.texto.length + 1;
    }
    return { ids, texto: partes.join('\n') };
  }

  async function rodadas(m, vez, prazo) {
    const ip = ipDoNumero(m.de, segredo);
    const s = {};
    let limpar = false, respondeu = false, tentou = false;
    try {
      const p0 = await banco('whatsapp_pendentes', { numero: m.de, posse: vez.posse });
      if (!p0 || !juntar(p0.itens || []).ids.length) return { respondeu, tentou, s, limpar };   /* outra vez já respondeu tudo */
      tentou = true;
      if (!(await abrirSessao(vez, criarVisitantes(ip), s))) { log('sem sessão'); return { respondeu, tentou, s, limpar }; }
      for (let i = 0; i < RODADAS_MAX && agora() + rodadaMinimaMs <= prazo; i++) {
        const p = await banco('whatsapp_pendentes', { numero: m.de, posse: vez.posse });
        const { ids, texto } = juntar((p && p.itens) || []);
        if (!ids.length) break;
        let z;
        try { z = await perguntarAoZero(s, texto, ip, prazo - agora() - envioMs); }
        catch (e) { z = { texto: DEU_PROBLEMA, motivo: motivoDe(e), falhou: true, limpar: false }; }
        try { await enviar(m, z.texto); respondeu = true; }
        catch (e) { log('envio falhou', { motivo: motivoDe(e) }); await marcar(ids, 'falhou', motivoDe(e)); break; }
        await marcar(ids, z.falhou ? 'falhou' : 'respondida', z.motivo);
        log('respondida', { nova: !!s.nova, juntas: ids.length, motivo: z.motivo });
        if (z.limpar) { limpar = true; break; }
      }
    } catch (e) {
      tentou = true;
      log('responder falhou', { motivo: motivoDe(e) });
    }
    return { respondeu, tentou, s, limpar };
  }

  /* mensagens: uma, ou o lote da Kapso (buffer ligado: a rajada chega junta) */
  return async function responder(entrada) {
    const inicio = agora(), prazo = inicio + orcamentoMs;
    const lista = (Array.isArray(entrada) ? entrada : [entrada]).filter(m => m && !TIPOS_CALADOS.has(m.tipo));
    const comNumero = lista.filter(m => m.de);
    if (comNumero.length < lista.length) log('ignorada: sem número para responder');
    const porNumero = new Map();
    for (const m of comNumero) {
      const r = await seguro('receber', banco('whatsapp_receber', { message_id: m.id, numero: m.de, ...(m.texto ? { texto: m.texto } : {}), teto_numero: tetoNumero, teto_canal: tetoCanal }));
      if (!r || !r.nova) { if (r) log('repetida (banco)'); continue; }
      if (r.barrada) { log('barrada: teto do ' + (r.barrada === 'numero' ? 'número' : 'canal')); continue; }
      if (m.semTexto) {
        try { await enviar(m, SO_TEXTO); await marcar([m.id], 'respondida'); }
        catch (e) { log('envio falhou', { motivo: motivoDe(e) }); await marcar([m.id], 'falhou', motivoDe(e)); }
        continue;
      }
      porNumero.set(m.de, m);   /* a última de cada número: o turno dele lê TODAS as pendentes no banco */
    }
    for (const m of porNumero.values()) {
      const vez = await seguro('vez', pegarVez(m.de, prazo));
      if (!vez) { log('pendente: a vez do número está em curso'); continue; }
      let resultado = { respondeu: false, tentou: true, s: {}, limpar: false };
      try { resultado = await rodadas(m, vez, prazo); }
      finally {
        const { s, limpar } = resultado;
        const sessao = limpar ? { limpar: true } : s.visitante_id && s.refresh ? { visitante_id: s.visitante_id, refresh: s.refresh, ...(s.conversa_id ? { conversa_id: s.conversa_id } : {}) } : {};
        await seguro('devolver a vez', banco('whatsapp_devolver_vez', { numero: m.de, posse: vez.posse, ...sessao }));
      }
      if (resultado.tentou && !resultado.respondeu) await avisarProblema(m);   /* a pessoa nunca fica sem resposta (revisão técnica, M3) */
    }
  };
}
