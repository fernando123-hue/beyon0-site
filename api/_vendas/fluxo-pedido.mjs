/* ==========================================================================
   OS DETALHES DO PEDIDO (orçamento sem IA, PR 2a; spec docs/specs/2026-10-11-orcamento-sem-ia.md §0, §3 e §7).
   A ação "detalhes": confere o visitante, valida o corpo (esquema fechado, redigir em todo texto), faz no
   servidor o HMAC do telefone e a chave do IP (o banco nunca recebe nenhum dos dois em claro para os freios) e
   grava por app.vendas_registrar_detalhes, que aplica os freios numa transação: uma vez por conversa, IP,
   telefone e o teto da fila do dono. O pedido nasce confirmado (migration 20261030120000: sem WhatsApp e sem clique do dono) e o dono recebe o aviso
   "Pedido novo na fila" pelo aviso ao dono (api/_aviso.mjs: e-mail até o app).
   ========================================================================== */
import { Recusa } from './recusa.mjs';
import { ErroBanco } from './transporte.mjs';
import { validarDetalhes, chaveDoTelefone, PEDIDOS } from './pedido.mjs';
import { ambienteDe } from '../_ambiente.mjs';
import { chaveDoIp, chaveDoIp48 } from './ip.mjs';
import { ipDe } from '../_freio.mjs';
import { ehUuid } from '../_valida-app.mjs';
import { avisarDono, avisarDonoPagamento } from '../_aviso.mjs';
import { aceiteVigente, ACEITE_MUDOU, VERSAO_ACEITE_ZAP, hashDoAceite, versaoVigente } from './aceite.mjs';
import { conferirOfertaDoPedido } from './pedido-oferta.mjs';
import { marcaDoPedidoZap, telefoneDoZap, SEM_PEDIDO_ZAP, REENVIAR_ACEITE, MOTIVOS_ZAP, IDADE_ACEITE_S } from './pedido-zap.mjs';

const FORA_DA_ETAPA = 'Os detalhes vêm depois do preço e só uma vez. Se precisar mudar algo, deixe um recado.';
/* (a mesma frase para "pedido aberto" e "limite do dia": não diz a ninguém qual dos dois um número tem) */
const TELEFONE = 'Este telefone já tem um pedido aberto ou chegou ao limite de pedidos de hoje. Deixe um recado.';
const MOTIVOS = {
  ja_enviado: { status: 409, texto: FORA_DA_ETAPA },
  fila_cheia: { status: 503, texto: 'Muita procura agora: a fila de modelos está cheia. Deixe um recado com o seu WhatsApp ou e-mail e a gente responde.', extra: { fila_cheia: true, recado: true } },
  /* (limite global por hora: a mesma saída da fila cheia, sem dizer qual dos dois foi) */
  limite_hora: { status: 503, texto: 'Muita procura agora: a fila de modelos está cheia. Deixe um recado com o seu WhatsApp ou e-mail e a gente responde.', extra: { fila_cheia: true, recado: true } },
  telefone_aberto: { status: 409, texto: TELEFONE, extra: { recado: true } },
  telefone_dia: { status: 409, texto: TELEFONE, extra: { recado: true } },
  freio_ip: { status: 429, texto: 'Muitos pedidos deste endereço hoje. Deixe um recado: a gente responde no contato que você deixar.', extra: { recado: true } },
  /* (revisão final, M2) a mesma conversa tentou demais: não diz nada do número */
  tentativas: { status: 429, texto: 'Muitas tentativas neste pedido. Deixe um recado: a gente responde no contato que você deixar.', extra: { recado: true } }
};

/* a recusa de um motivo do banco; motivo que este servidor não conhece (migration à frente do código) vira o 409 de
   "só uma vez", com log, para não sumir (PR2a-motivo-log). O log leva o request_id do pedido (PR2b1-motivo-request) */
export function recusaDoMotivo(r, requestId, canal) {
  const motivo = String(r && r.motivo);
  if (!Object.hasOwn(MOTIVOS, motivo)) console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'detalhes: motivo desconhecido', motivo: motivo.slice(0, 40) }));
  const m = Object.hasOwn(MOTIVOS, motivo) ? MOTIVOS[motivo] : MOTIVOS.ja_enviado;
  /* (Z1a) no Zap as frases não falam de tela nem pedem "o seu WhatsApp" dentro do WhatsApp */
  const texto = canal === 'zap' && Object.hasOwn(MOTIVOS_ZAP, motivo) ? MOTIVOS_ZAP[motivo] : m.texto;
  return new Recusa(m.status, texto, m.extra);
}

/* o aviso ao dono vai em segundo plano (waitUntil no Worker): a pessoa não espera o e-mail sair. A promessa nunca rejeita */
const soltarAviso = p => { Promise.resolve(p).catch(() => {}); };

export function criarAcoesDoPedido({ banco, visitante, segredoFreio, env, limites = PEDIDOS, requestId, avisar = avisarDono, segundoPlano = soltarAviso, regulado = null, canal, estado = null, avisarDoPedido = avisarDonoPagamento }) {
  const avisarAoFundo = tipo => segundoPlano(Promise.resolve(tipo).then(t => avisar(env, t)).catch(() => false));
  /* (spec 2026-11-15 §9) saúde e advocacia: o aviso diz o ramo. A leitura roda no fundo, junto do aviso; uma falha nela vira o aviso comum */
  const tipoDoPedido = (vid, conversaId) => typeof regulado !== 'function' ? 'pedido'
    : Promise.resolve().then(() => regulado(vid, conversaId)).then(sim => (sim ? 'pedido_regulado' : 'pedido'), () => 'pedido');
  /* o telefone digitado aparece num pedido com desistência recente (o banco decide): o dono fica sabendo. Só aviso, no fundo: o pedido segue igual e a pessoa não espera nem vê nada */
  const avisarSeJaDesistiu = (vid, conversaId, codigo) => segundoPlano(Promise.resolve()
    .then(() => banco('vendas_desistiu_antes', { conversa_id: conversaId, visitante_id: vid }))
    .then(r => !!r && r.desistiu === true && avisarDoPedido(env, { codigo, evento: 'pedido_de_quem_desistiu' }))
    .catch(e => {
      console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'aviso de desistência anterior não saiu', codigo: (e && e.codigo) || 'interno' }));
      return false;
    }));
  const local = !!env && ambienteDe(env) === 'local';   /* sem o ambiente: fecha */
  /* um freio do pedido faltando: nada é gravado, a pessoa recebe a saída pelo recado e o log diz qual */
  function indisponivel(evento) {
    console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento }));
    throw new Recusa(503, 'O pedido de modelos está indisponível agora. Deixe um recado.', { recado: true });
  }
  /* o pedido pelo mesmo caminho nos dois canais: validação, freios por telefone e IP, triagem e o banco, com a versão e o hash
     do aceite do canal (o texto nunca vem do cliente) */
  async function registrar(request, vid, corpo, canalDoAceite) {
    const v = await validarDetalhes(corpo);
    if (v.erros) throw new Recusa(400, v.erros[0]);
    if (!aceiteVigente(corpo.aceite_versao, canalDoAceite)) throw new Recusa(409, ACEITE_MUDOU);
    const d = v.dados;
    const telefoneHash = chaveDoTelefone(d.telefone, segredoFreio, env || {});
    /* (na Vercel sem FREIO_SEGREDO nem SUPABASE_CHAVE_SECRETA: sem freio por telefone, nada é gravado) */
    if (!telefoneHash) indisponivel('detalhes sem o segredo do freio');
    const ip = ipDe(request), agora = new Date();
    const chaveIp = chaveDoIp(ip, segredoFreio, agora, 'pedido');
    /* (revisão final, M3a) na Vercel, sem a chave do IP (cabeçalho ausente ou que não é IP) o freio do IP sumiria em
       silêncio: fecha como sem o segredo. No servidor local (BZ_LOCAL, fora da Vercel) segue sem esse freio */
    if (!chaveIp && !local) indisponivel('detalhes sem a chave do IP');
    /* (03/12) um preço gravado antes de a oferta mudar não vira pedido sem a pessoa ver o valor refeito (pedido-oferta.mjs) */
    await conferirOfertaDoPedido(banco, { vid, conversaId: corpo.conversa_id, canal: canalDoAceite });
    let r;
    try {
      r = await banco('vendas_registrar_detalhes_com_aceite', {
        conversa_id: corpo.conversa_id, visitante_id: vid, nome: d.nome, telefone: d.telefone, aceite: true,
        aceite_versao: corpo.aceite_versao, aceite_hash: await hashDoAceite(corpo.aceite_versao),
        briefing: d.briefing, redes: d.redes, suspeito: d.suspeito, telefone_hash: telefoneHash,
        chave_ip: chaveIp, chave_ip48: chaveDoIp48(ip, segredoFreio, agora, 'pedido48'), max_por_ip48: limites.por_ip48_dia,
        max_por_ip: limites.por_ip_dia, max_por_hora: limites.pedidos_por_hora, max_por_telefone_dia: limites.por_telefone_dia, max_tentativas: limites.tentativas_por_conversa,
        teto_fila: limites.fila_confirmados, horas: limites.horas_para_confirmar
      });
    } catch (e) {
      if (e instanceof ErroBanco && e.codigo === '55000') throw canalDoAceite === 'zap' ? new Recusa(409, SEM_PEDIDO_ZAP, { zap: 'sem_pedido' }) : new Recusa(409, FORA_DA_ETAPA);
      throw e;
    }
    if (!r || r.ok !== true) {
      if (r && (r.motivo === 'fila_cheia' || r.motivo === 'limite_hora')) {
        console.log(JSON.stringify({ origem: 'pedido', nivel: 'aviso', request_id: requestId, evento: 'pedido recusado', motivo: r.motivo }));   /* (rastro no log: o aviso ao dono hoje não tem canal) */
        avisarAoFundo('fila_cheia');   /* (aviso urgente, sem dado pessoal) */
      }
      throw recusaDoMotivo(r, requestId, canalDoAceite);
    }
    /* (o pedido já está no banco e no painel; o aviso é texto fixo, sem dado do cliente, e hoje não tem canal; a última vaga vira o aviso urgente) */
    avisarAoFundo(r.fila_cheia ? 'fila_cheia' : tipoDoPedido(vid, corpo.conversa_id));
    avisarSeJaDesistiu(vid, corpo.conversa_id, r.codigo);
    return { codigo: r.codigo, status: 'confirmado' };
  }

  const HORA_ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
  const FOLGA_RELOGIO_MS = 5000;
  const semPedidoZap = () => new Recusa(409, SEM_PEDIDO_ZAP, { zap: 'sem_pedido' });

  return {
    async detalhes({ request, corpo }) {
      const vid = await visitante(request);
      if (!ehUuid(corpo?.conversa_id)) throw new Recusa(400, 'Conversa inválida.');
      /* (orçamento como conversa, spec §5) a versão do texto do aceite que a tela mostrou: só a vigente vale (aba velha, página em cache: recarrega).
         Uma versão velha é recusada antes da validação, que chama a triagem por IA (não gasta modelo); sem versão nenhuma, a validação diz o que
         falta (o aceite) e só depois vem a recusa da versão. O formulário é só do site: a versão do Zap aqui é recusada */
      const versao = corpo?.aceite_versao;
      if (versao !== undefined && !aceiteVigente(versao, 'site')) throw new Recusa(409, ACEITE_MUDOU);
      return registrar(request, vid, corpo, 'site');
    },

    /* (Z1a, docs/specs/2026-11-30-zap-pedido-aceite.md) o "aceito" do Zap vira pedido. AÇÃO INTERNA: só a chamada do responder do
       WhatsApp chega aqui (api/vendas.mjs, ACOES_ZAP, com OPCOES_ZAP); pela rota pública ela não existe. O número e o id da mensagem
       do "aceito" vêm do responder; os dados, do que o código guardou no preparar (pedido_zap); a entrega do aceite, do banco */
    async pedidoZap({ request, corpo }) {
      if (canal !== 'zap' || typeof estado !== 'function') throw new Recusa(404, 'Ação desconhecida.');
      const vid = await visitante(request);
      const numero = corpo?.numero, aceitoId = corpo?.aceito_id, aceitoEm = corpo?.aceito_em;
      if (!ehUuid(corpo?.conversa_id) || typeof numero !== 'string' || !/^[0-9]{6,20}$/.test(numero) || typeof aceitoId !== 'string' || !/^[A-Za-z0-9._:=+/-]{1,200}$/.test(aceitoId)
        || typeof aceitoEm !== 'string' || !HORA_ISO.test(aceitoEm)) {
        throw new Recusa(400, 'Pedido inválido.');
      }
      const conversaId = corpo.conversa_id;
      const est = await estado(vid, conversaId);   /* (também confere que a conversa é deste visitante) */
      if (est.pedido) throw semPedidoZap();
      const pz = est.conversa?.briefing?.pedido_zap;
      if (!pz || typeof pz !== 'object' || pz.marca !== marcaDoPedidoZap(est)) throw semPedidoZap();
      const lido = await banco('whatsapp_aceite_ler', { numero, conversa_id: conversaId });
      const a = lido && lido.aceite;
      /* (revisões) a entrega é depois do preparo e o "aceito" é depois da entrega (a hora da mensagem do Zap), com folga de relógio entre o
         Worker, o banco e o WhatsApp; um "aceito" do futuro não vale */
      const entregue = Date.parse(a && a.enviado_em), aceito = Date.parse(aceitoEm);
      /* (revisões, Z1b) a entrega não saiu, venceu ou é anterior ao preparo, ou o "aceito" veio ANTES de a pessoa receber o texto: a pessoa não pode ficar sem saída, então o texto vai de novo (com o resumo) */
      const semEntrega = () => new Recusa(409, SEM_PEDIDO_ZAP, { zap: 'sem_entrega', resumo_pedido: { negocio: String(pz.negocio || ''), vende: String(pz.vende || '') } });
      if (!a || !(a.idade_s >= 0 && a.idade_s <= IDADE_ACEITE_S) || !(entregue >= Date.parse(pz.em) - FOLGA_RELOGIO_MS) || !(aceito >= entregue - FOLGA_RELOGIO_MS)) throw semEntrega();
      if (!(aceito <= Date.now() + 60e3)) throw semPedidoZap();
      /* o texto mudou entre a entrega e o "aceito" (deploy no meio): manda o vigente de novo, nunca grava o hash errado */
      if (a.versao !== versaoVigente('zap') || a.hash !== await hashDoAceite(a.versao)) throw new Recusa(409, REENVIAR_ACEITE, { zap: 'reenviar' });
      const r = await registrar(request, vid, {
        conversa_id: conversaId, negocio: String(pz.negocio || ''), vende: String(pz.vende || ''), nome: String(pz.nome || ''),
        telefone: telefoneDoZap(numero), aceite: true, aceite_versao: VERSAO_ACEITE_ZAP
      }, 'zap');
      /* a prova (ids das duas mensagens e horários, sem texto). O pedido já existe: uma falha aqui fica no log e não desfaz o pedido */
      /* (revisão de segurança, M1) uma nova tentativa; sem a prova, o log diz (o pedido já guarda a versão e o hash do texto) */
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        try {
          const u = await banco('whatsapp_aceite_usado', { numero, conversa_id: conversaId, aceito_id: aceitoId, aceito_em: new Date(aceito).toISOString() });
          if (u && u.ok === true) break;
          if (tentativa === 2) console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'prova do aceite do Zap não gravada', codigo: 'sem_entrega' }));
        } catch (e) {
          if (tentativa === 2) console.error(JSON.stringify({ origem: 'vendas', nivel: 'erro', request_id: requestId || null, evento: 'prova do aceite do Zap não gravada', codigo: (e && e.codigo) || 'interno' }));
        }
      }
      return r;
    }
  };
}
