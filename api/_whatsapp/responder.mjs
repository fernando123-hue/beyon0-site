/* ==========================================================================
   O ZERO RESPONDE PELO WHATSAPP (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md).
   CANAL FECHADO (02/12, docs/specs/2026-12-02-whatsapp-canal-fechado.md): nada no Worker importa este arquivo e não há
   remetente no repositório. Fica guardado para a API oficial direta da Meta, que traz a porta de entrada e o remetente:
   envio.enviarTexto({ numeroId, para, texto }) devolve { ok: true, id | null } ou lança ErroEnvio (saida.mjs).
   O servidor faz o papel do navegador: o número é um visitante anônimo do Zero com uma conversa do site, e a mensagem passa
   pelo MESMO atender de api/vendas.mjs (acao=mensagem): valem todas as travas do Zero.
   TEMPO (revisões, rodada 1): o waitUntil da Cloudflare corta em 30 s depois do 200. Tudo aqui cabe num orçamento de 23 s (rodada 4: 25 s + a frase da sobra com o envio lento passava dos 30 s):
     1. guarda as mensagens (message_id único = repetido entre instâncias; tetos por número e do canal; o texto fica até ser
        respondido);
     2. pega a VEZ do número em passos curtos (token de posse). Sem ela dentro do orçamento, DESISTE das suas que ainda
        estão pendentes (frase fixa: a pessoa nunca fica muda); as que quem tem a vez já TOMOU seguem com ele (rodada 2);
     3. quem tem a vez junta as pendentes do número num turno só do Zero (rajada "oi" + "quero um site" = 1 resposta) e as
        TOMA antes de perguntar (ninguém mais as lê: uma marca que falha não faz o Zero responder de novo), enquanto couber
        no orçamento;
     4. sessão: renova o refresh guardado, ou cria visitante (guardado já) e conversa, também dentro do orçamento; se não
        abre, desiste das pendentes com a frase fixa;
     5. o Zero com um IP próprio do número (ULA do HMAC: os freios por IP não viram um balde só) e com tempo limite;
     6. responde pelo remetente, marca as mensagens e devolve a vez gravando a sessão nova (sempre, mesmo na falha).
   Nunca lança: o webhook já respondeu 200. O log não leva número, texto, token nem refresh.
   ========================================================================== */
import { createHmac, randomUUID } from 'node:crypto';
import { ORG } from '../_vendas/org.mjs';
import { IDENTIFICACAO_ZAP } from '../_vendas/zero.mjs';
import { paraOZap, linksDeFora, ErroEnvio } from './saida.mjs';
import { TEXTO_ACEITE_ZAP, VERSAO_ACEITE_ZAP, hashDoAceite } from '../_vendas/aceite.mjs';

export const TETO_CANAL_PADRAO = 100;   /* respostas em 24 h: ~US$ 0,05 por turno → custo limitado, sem comer os US$ 25/dia do site */
export const TETO_NUMERO = 30;
export const ORCAMENTO_MS = 23e3;
export const CORTE_MS = 30e3;      /* o waitUntil da Cloudflare: o pior caso tem de caber aqui (teste) */
const PASSO_VEZ_MS = 1500;
export const FOLGA_SESSAO_MS = 3000;     /* sessão que estourou: espera isto para gravar o refresh novo (cabe antes do corte de 30 s) */
const VEZ_SEGUNDOS = 45;           /* maior que os 30 s do waitUntil: quem foi cortado no meio solta sozinho */
const RODADA_MINIMA_MS = 12e3;     /* só começa um turno do Zero com isto de orçamento */
export const ENVIO_MS = 5e3;              /* o que fica guardado para o envio depois do Zero (o tempo limite do remetente cabe aqui) */
const RODADAS_MAX = 3;
const ALERTA_CANAL = 0.8;          /* fração do teto do canal que vira alerta no log (rodada 2: o dono vê antes de calar) */
const TEXTO_TURNO_MAX = 1900;      /* o Zero aceita até 2.000 caracteres por mensagem (limparMensagem) */
const TIPOS_CALADOS = new Set(['reaction', 'unsupported', 'system', 'ephemeral', 'request_welcome']);
const ZERO_COM_FRASE = new Set([409, 429, 503]);   /* frases de limite/etapa que fazem sentido no chat; o resto, a frase fixa */
const ZERO_LIMPA = new Set([401, 404, 409]);        /* a conversa não aceita mais: a próxima mensagem abre outra */
export const SO_TEXTO = 'Por aqui eu consigo ler só mensagem escrita. Me conta por texto o que você precisa?';
/* (PR 2b; texto trocado pelo do dono em 30/11, opção A) a etiqueta de IA da tela do site não existe no Zap: a 1ª resposta de cada conversa
   leva a linha de identificação, pelo CÓDIGO (skill agente-conversa, trava 1; dono 21/10), seguida da resposta normal do Zero na MESMA
   mensagem (uma só: não gasta outra mensagem nem outro envio dentro da janela de 24 h). O Zero não a repete (regra 1: só quando perguntam).
   Só a 1ª resposta: conversa retomada depois de resposta nossa não é nova (ver "linhaPendente" em abrirSessao) */
export const AVISO_IA = IDENTIFICACAO_ZAP;
export const DEU_PROBLEMA = 'Tive um problema aqui do meu lado. Me manda a mensagem de novo daqui a pouco?';
/* (Z1b, docs/specs/2026-11-30-zap-pedido-aceite.md) o "aceito": só a mensagem inteira, de uma lista fechada ("aceito, mas antes..." vai ao Zero) */
export const ACEITO = /^\s*(?:(?:sim|ok|okay|pode)[\s,!.]*)?(?:aceito|concordo|de acordo)[\s.!]*$/i;
export const PEDIDO_FEITO = 'Pronto, pedido feito. Agora eu preparo os três modelos e te mando aqui quando ficarem prontos.';
/* a mensagem do aceite: o resumo do que vai ser gravado (passa pela saída do Zap) + o texto a2 exato, o do hash */
export function mensagemDoAceite(resumo) {
  const r = resumo && typeof resumo === 'object' ? resumo : {};
  if (!r.negocio) return TEXTO_ACEITE_ZAP;   /* (o reenvio: só o texto) */
  const linhas = ['Resumo do pedido:', 'Negócio: ' + String(r.negocio || '').slice(0, 60), 'O que vende: ' + String(r.vende || '').slice(0, 200)];
  return paraOZap(linhas.join('\n')) + '\n\n' + TEXTO_ACEITE_ZAP;
}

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
const motivoDe = e => (e instanceof ErroEnvio ? e.motivo : e && e.tempo ? 'zero tempo' : e && e.codigo ? 'banco' : 'erro');

export function criarResponder({ banco, criarVisitantes, chamarZero, envio, segredo, log, tetoCanal = TETO_CANAL_PADRAO, tetoNumero = TETO_NUMERO,
  esperar = esperarPadrao, agora = () => Date.now(), orcamentoMs = ORCAMENTO_MS, rodadaMinimaMs = RODADA_MINIMA_MS, envioMs = ENVIO_MS, passoVezMs = PASSO_VEZ_MS, folgaSessaoMs = FOLGA_SESSAO_MS }) {
  /* falha fechado: sem remetente não nasce (senão guardaria a mensagem e pagaria o Zero sem ter como responder) */
  if (!envio || typeof envio.enviarTexto !== 'function') throw new Error('responder sem remetente: o canal do WhatsApp está fechado');
  const seguro = (rotulo, p) => p.catch(e => { log(rotulo + ' falhou', { motivo: motivoDe(e) }); return null; });
  const marcar = (ids, estado, motivo, extra = {}) => (ids.length ? seguro('marcar', banco('whatsapp_marcar', { ids, estado, ...(motivo ? { motivo } : {}), ...extra })) : null);
  /* desistir: só das que ainda estão pendentes (a tomada segue com quem tem a vez); devolve quantas largou */
  const desistir = async (ids, motivo) => {
    let n = 0;
    for (let i = 0; i < ids.length; i += 20) { const r = await marcar(ids.slice(i, i + 20), 'falhou', motivo, { so_pendente: true }); n += (r && r.marcadas) || 0; }
    return n;
  };
  /* (PR 2b) tudo o que sai pelo número passa pela saída do Zap: sem link de fora, sem texto de tela */
  const enviar = (m, texto) => {
    if (linksDeFora(texto).length) log('link de fora trocado');
    return envio.enviarTexto({ numeroId: m.numeroId, para: m.de, texto: paraOZap(texto) });
  };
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
    /* o contato só guarda a conversa DEPOIS que a 1ª resposta, com a linha, foi entregue (devolver a vez, abaixo; e as gravadas antes desta
       mudança já tinham o aviso antigo): conversa gravada = já houve resposta nossa a este número. Se a sessão se perdeu (dias depois) e a
       conversa do Zero é outra, a pessoa não recebe a linha de novo. Visitante sem conversa gravada (a 1ª entrega falhou) = nunca viu a linha */
    const jaRespondida = !!vez.conversa_id;
    s.jaRespondida = jaRespondida;   /* o finally de responder() não troca este contato por um sem conversa (revisão técnica, M1) */
    /* LIMITE CONHECIDO (revisão técnica M2, segurança B1): depois que o Zero encerra a conversa (401, 404 ou 409 → ZERO_LIMPA) o contato é limpo
       inteiro e a conversa seguinte volta a levar a linha. Erra para o lado seguro (repete, nunca omite). Fechar de vez pede uma coluna "já
       identificado" em whatsapp_contatos, ou seja, migration: fica para decisão do dono. Fixado em docs/testes/zap-identificacao.test.mjs */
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
      s.linhaPendente = !jaRespondida;   /* a 1ª resposta dela leva a linha (AVISO_IA), se este número ainda não a recebeu */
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
    if (r.ok && j && typeof j.resposta === 'string' && j.resposta.trim()) return { texto: j.resposta, motivo: null, falhou: false, limpar: false, ...(j.anexo === 'aceite' ? { anexo: 'aceite', resumo: j.resumo_pedido } : {}) };
    if (ZERO_COM_FRASE.has(r.status) && j && typeof j.erro === 'string' && j.erro.trim()) return { texto: j.erro, motivo: 'zero ' + r.status, falhou: false, limpar };
    return { texto: DEU_PROBLEMA, motivo: 'zero ' + r.status, falhou: true, limpar };
  }

  /* (Z1b) o "aceito" pela ação interna pedido-zap; devolve { feito } | { reenviar } | null (null = segue com o Zero) */
  async function aceitar(s, m, aceitoId, ip, prazoMs) {
    const r = await comPrazo(chamarZero(new Request('https://beyonzero.com.br/api/vendas?acao=pedido-zap', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + s.token, 'content-type': 'application/json', 'x-forwarded-for': ip },
      /* (revisão de segurança, M1: a hora da PRÓPRIA mensagem do Zap, não a de quando o Worker a processa: um "aceito" mandado antes de a pessoa ver o texto do aceite fica antes da entrega e não vale) */
      body: JSON.stringify({ conversa_id: s.conversa_id, numero: m.de, aceito_id: aceitoId, aceito_em: new Date(Math.min(m.horario, agora())).toISOString() })
    })), prazoMs);
    let j = null;
    try { j = await r.json(); } catch { /* sem corpo: segue com o Zero */ }
    if (r.ok && j && typeof j.codigo === 'string') return { feito: true };
    if (r.status === 409 && j && j.zap === 'reenviar') return { reenviar: true };
    if (r.status === 409 && j && j.zap === 'sem_entrega') return { reenviar: true, semEntrega: true, resumo: j.resumo_pedido };
    if (!(r.status === 409 && j && j.zap === 'sem_pedido')) return { erro: { status: r.status, texto: j && typeof j.erro === 'string' ? j.erro : null } };
    return null;
  }
  /* (Z1b) manda o aceite numa mensagem própria e, só se o envio foi aceito, grava a entrega (versão, hash e id da mensagem) */
  async function mandarAceite(m, s, resumo) {
    const e = await envio.enviarTexto({ numeroId: m.numeroId, para: m.de, texto: mensagemDoAceite(resumo) });
    const id = (e && typeof e.id === 'string' && e.id) || null;
    if (!id) log('aceite sem id do envio');
    await banco('whatsapp_aceite_entregue', { numero: m.de, conversa_id: s.conversa_id, versao: VERSAO_ACEITE_ZAP, hash: await hashDoAceite(VERSAO_ACEITE_ZAP),
      mensagem_id: id || 'envio.sem-id.' + randomUUID() });
  }

  /* escolhe as pendentes que cabem num turno (as que sobram ficam para a próxima rodada) */
  function escolher(itens) {
    const escolhidas = [];
    let total = 0;
    for (const it of itens) {
      if (typeof it.texto !== 'string' || !it.texto) continue;
      if (escolhidas.length && total + it.texto.length + 1 > TEXTO_TURNO_MAX) break;
      escolhidas.push(it); total += it.texto.length + 1;
    }
    return escolhidas;
  }

  /* um turno: TOMA as escolhidas (só as tomadas vão ao Zero), pergunta, envia e marca. Devolve { parar, limpar, respondeu } */
  async function turno(m, vez, s, ip, prazo) {
    const p = await banco('whatsapp_pendentes', { numero: m.de, posse: vez.posse });
    const escolhidas = escolher((p && p.itens) || []);
    if (!escolhidas.length) return { parar: true };
    const t = await seguro('tomar', banco('whatsapp_tomar', { numero: m.de, posse: vez.posse, ids: escolhidas.map(x => x.message_id) }));
    const tomadas = new Set((t && t.ids) || []);
    const itens = escolhidas.filter(x => tomadas.has(x.message_id));
    if (!itens.length) return { parar: true };
    const ids = itens.map(x => x.message_id);
    const texto = itens.map(x => x.texto.slice(0, TEXTO_TURNO_MAX)).join('\n');
    let z = null;
    /* sem a hora da PRÓPRIA mensagem (número finito, vinda do corpo assinado) o "aceito" não vale: segue como texto comum para o Zero (spec 2026-12-02, "A mensagem entregue ao responder") */
    if (s.conversa_id && Number.isFinite(m.horario) && ACEITO.test(texto)) {
      let a = null;
      try { a = await aceitar(s, m, ids[ids.length - 1], ip, prazo - agora() - envioMs); }
      catch (e) { a = { erro: { status: 0, texto: null } }; log('aceito falhou', { motivo: motivoDe(e) }); }
      if (a && a.feito) z = { texto: PEDIDO_FEITO, motivo: null, falhou: false, limpar: false };
      else if (a && a.reenviar) z = { texto: a.semEntrega ? 'Esse texto do aceite não chegou antes do seu "aceito". Vou mandar de novo: é só ler e responder ACEITO.' : 'O texto do aceite foi atualizado. Vou mandar de novo: é só ler e responder ACEITO.', motivo: null, falhou: false, limpar: false, anexo: 'aceite', resumo: a.semEntrega ? a.resumo : null, reenviar: true };
      else if (a && a.erro) z = { texto: a.erro.texto && ZERO_COM_FRASE.has(a.erro.status) ? a.erro.texto : DEU_PROBLEMA, motivo: 'aceito ' + a.erro.status, falhou: !ZERO_COM_FRASE.has(a.erro.status), limpar: false };
    }
    if (!z) {
      try { z = await perguntarAoZero(s, texto, ip, prazo - agora() - envioMs); }
      catch (e) { z = { texto: DEU_PROBLEMA, motivo: motivoDe(e), falhou: true, limpar: false }; }
    }
    const avisar = !!s.linhaPendente;
    try { await enviar(m, avisar ? AVISO_IA + '\n\n' + z.texto : z.texto); if (avisar) s.linhaPendente = false; }
    catch (e) { log('envio falhou', { motivo: motivoDe(e) }); await marcar(ids, 'falhou', motivoDe(e)); return { parar: true }; }
    /* (Z1b) o anexo do aceite: só se ainda couber um envio; sem tempo, nada de entrega gravada (o Zero manda de novo depois) */
    if (z.anexo === 'aceite') {
      if (prazo - agora() >= envioMs) {
        try { await mandarAceite(m, s, z.resumo); }
        catch (e) { log('aceite falhou', { motivo: motivoDe(e) }); }
      } else log('aceite sem tempo');
    }
    await marcar(ids, z.falhou ? 'falhou' : 'respondida', z.motivo);
    log('respondida', { nova: !!s.nova, juntas: ids.length, motivo: z.motivo });
    return { parar: z.limpar, limpar: z.limpar, respondeu: true };
  }

  /* com a vez: abre a sessão (dentro do orçamento) e faz até RODADAS_MAX turnos. Nunca lança */
  async function rodadas(m, proprios, vez, prazo) {
    const ip = ipDoNumero(m.de, segredo);
    const s = {};
    let limpar = false, respondeu = false, tentou = false, sobrou = false, pendentes = [];
    try {
      const p0 = await banco('whatsapp_pendentes', { numero: m.de, posse: vez.posse });
      pendentes = ((p0 && p0.itens) || []).map(x => x.message_id);
      if (!escolher((p0 && p0.itens) || []).length) return { respondeu, tentou, s, limpar };   /* outra vez já respondeu tudo */
      tentou = true;
      let aberta = false;
      const abrindo = abrirSessao(vez, criarVisitantes(ip), s);
      try { aberta = await comPrazo(abrindo, prazo - agora() - envioMs); }
      catch (e) {
        log('sessão falhou', { motivo: motivoDe(e) });
        /* estourou o prazo mas segue rodando: espera uma folga curta para gravar o que ela trouxer (o refresh gira a cada
           uso: o novo perdido = conversa nova na próxima mensagem; revisão técnica, rodada 3) */
        if (e && e.tempo) await comPrazo(abrindo, folgaSessaoMs).catch(() => {});
      }
      if (!aberta) {
        if (!s.token) log('sem sessão');
        await desistir(pendentes, 'sem sessao');   /* a frase fixa pede para mandar de novo: a velha não vai junto da nova */
        return { respondeu, tentou, s, limpar };
      }
      for (let i = 0; i < RODADAS_MAX && agora() + rodadaMinimaMs <= prazo; i++) {
        const r = await turno(m, vez, s, ip, prazo);
        if (r.respondeu) respondeu = true;
        if (r.limpar) limpar = true;
        if (r.parar) break;
      }
      /* o que é desta entrega e não coube (tempo, rodadas): frase fixa, não fica mudo até a recolha (rodada 3) */
      if (respondeu && (await desistir(proprios, 'sem tempo'))) sobrou = true;
    } catch (e) {
      tentou = true;
      log('responder falhou', { motivo: motivoDe(e) });
      if (!respondeu) await desistir(pendentes, 'erro');
    }
    return { respondeu, tentou, s, limpar, sobrou };
  }

  /* guarda uma mensagem; devolve a mensagem se ela segue para o Zero (com texto, nova e dentro dos tetos) */
  async function guardar(m) {
    const r = await seguro('receber', banco('whatsapp_receber', { message_id: m.id, numero: m.de, ...(m.texto ? { texto: m.texto } : {}), teto_numero: tetoNumero, teto_canal: tetoCanal }));
    if (!r) { await avisarProblema(m); return null; }   /* o banco não guardou: não se conta com nova entrega (rodada 2) */
    if (!r.nova) { log('repetida (banco)'); return null; }
    if (r.barrada) { log('barrada: teto do ' + (r.barrada === 'numero' ? 'número' : 'canal')); return null; }
    if (typeof r.ultimas_24h_canal === 'number' && r.ultimas_24h_canal >= ALERTA_CANAL * tetoCanal) log('alerta: canal perto do teto do dia');
    if (m.semTexto) {
      try { await enviar(m, SO_TEXTO); await marcar([m.id], 'respondida'); }
      catch (e) { log('envio falhou', { motivo: motivoDe(e) }); await marcar([m.id], 'falhou', motivoDe(e)); }
      return null;
    }
    return m;
  }

  /* mensagens: uma, ou um lote (a rajada chega junta) */
  return async function responder(entrada) {
    const inicio = agora(), prazo = inicio + orcamentoMs;
    const lista = (Array.isArray(entrada) ? entrada : [entrada]).filter(m => m && !TIPOS_CALADOS.has(m.tipo));
    const comNumero = lista.filter(m => m.de);
    if (comNumero.length < lista.length) log('ignorada: sem número para responder');
    const porNumero = new Map();   /* número → { m: a última (o turno lê TODAS as pendentes no banco), ids: as deste lote } */
    for (const m of comNumero) {
      const g = await guardar(m);
      if (!g) continue;
      const antes = porNumero.get(m.de);
      porNumero.set(m.de, { m, ids: [...(antes ? antes.ids : []), m.id] });
    }
    for (const { m, ids } of porNumero.values()) {
      const vez = await seguro('vez', pegarVez(m.de, prazo));
      if (!vez) {
        /* sem a vez a tempo: desiste das suas que ainda estão pendentes, com a frase fixa (as já tomadas seguem com quem
           tem a vez; revisão técnica, rodada 2) */
        if (await desistir(ids, 'sem vez')) await avisarProblema(m);
        else log('sem a vez: quem tem a vez está respondendo');
        continue;
      }
      let resultado = { respondeu: false, tentou: true, s: {}, limpar: false };
      try { resultado = await rodadas(m, ids, vez, prazo); }
      finally {
        const { s, limpar } = resultado;
        /* (PR 2b) a conversa aberta agora só fica gravada para o número depois que a 1ª resposta, com o AVISO_IA, foi entregue: senão a
           próxima mensagem abre outra e o aviso sai (revisões, rodada 1) */
        const conversa = s.conversa_id && !s.linhaPendente ? { conversa_id: s.conversa_id } : {};
        /* (revisão técnica, M1) número já respondido cuja conversa nova não abriu (vendas_iniciar falhou ou estourou o prazo): não grava o visitante novo
           sem conversa (a SQL zeraria o conversa_id antigo e a linha voltaria); o contato antigo fica como está, ao custo de um visitante órfão */
        const semConversaNova = s.jaRespondida && !s.conversa_id;
        const sessao = limpar ? { limpar: true } : s.visitante_id && s.refresh && !semConversaNova ? { visitante_id: s.visitante_id, refresh: s.refresh, ...conversa } : {};
        await seguro('devolver a vez', banco('whatsapp_devolver_vez', { numero: m.de, posse: vez.posse, ...sessao }));
      }
      if ((resultado.tentou && !resultado.respondeu) || resultado.sobrou) await avisarProblema(m);   /* a pessoa nunca fica sem resposta (revisão técnica, M3) */
    }
  };
}
