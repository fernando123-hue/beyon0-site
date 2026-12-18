/* ==========================================================================
   /api/vendas?acao=… — a API do agente de vendas (uma função; cada ação é um
   passo do fluxo, em api/_vendas/fluxo.mjs).
     GET  estado, pagamento, pagamento-config, sessao-config, catalogo
     POST sessao, retomar, renovar, mensagem, gerar, gerar-direcao, escolher,
          ajustar, desfazer, pedido-livre, escopo, confirmar, pagar, simular, confirmar-pacote, detalhes, extras-sugeridos, alternar-extra,
          material-salvar, material-reservar, material-conferir, material-remover, material-enviar, aviso-email (PR 3b-2: o material da entrega;
          só com BZ_ENTREGA=ligada), link-pedido, sair-do-aparelho, outro-aparelho, abrir-pedido (PR 3b-2: o link do pedido),
          previa-ajustes, previa-aprovar (PR 3b-3: a lista de ajustes e a aprovação da prévia; só com BZ_ENTREGA=ligada),
          recado (o único lugar de feedback do site: sem sessão, com anti-robô e freios; api/_vendas/fluxo-recado.mjs)
   (PR 2a: o contato vem pelos detalhes; a ação "contato" saiu, porque passava por cima dos freios do pedido)
   (PR 3a: o ajuste pela IA, "alterar", saiu; os ajustes são opções prontas e o pedido livre vai para a fila do dono)
   Fronteira: freio por IP, JSON obrigatório (um formulário de outro site não
   chega aqui), corpo limitado, token do visitante em cada ação (exceto criar
   ou retomar a sessão), erro interno genérico (detalhe só no log, sem dado pessoal).
   ========================================================================== */
import { criarFluxo, traduzirErro } from './_vendas/fluxo.mjs';
import { identidadeLigada } from './_vendas/identidade.mjs';
import { criarTransporte, ErroBanco } from './_vendas/transporte.mjs';
import { aquecerBanco, avisarFalha } from './_vendas/aquecer-banco.mjs';
import { criarVisitantes } from './_vendas/visitante.mjs';
import { configPagamentos, configPublica } from './_pagamentos/config.mjs';
import { criarServicoPagamentos } from './_pagamentos/servico.mjs';
import { avisarDonoPagamento } from './_aviso.mjs';
import { confirmacaoDoAmbiente } from './_pagamentos/confirmacao.mjs';
import { criarIA } from './_ia/provedor.mjs';
import { modoDirecoes } from './_ia/config.mjs';
import { ambienteDe } from './_ambiente.mjs';
import { criarFreio, ipDe } from './_freio.mjs';
import { randomUUID } from 'node:crypto';
import { criarArmazem } from './_material/armazem.mjs';
import { configTurnstile, verificarHumano } from './_vendas/turnstile.mjs';
import { sombraDoAmbiente } from './_classificador/sombra.mjs';
import { criarTranscritor, transcrever } from './_vendas/voz.mjs';
import { chatLimpoLigado, chatModelosLigado, chatResumoLigado } from './_vendas/consultor.mjs';

export const ACOES = {
  GET: { estado: 'estado', pagamento: 'pagamento', 'pagamento-config': 'pagamentoConfig', 'sessao-config': 'sessaoConfig', catalogo: 'catalogo' },
  POST: { sessao: 'sessao', retomar: 'retomar', renovar: 'renovar', mensagem: 'mensagem', gerar: 'gerar', 'gerar-direcao': 'gerarDirecao',
    escolher: 'escolher',
    ajustar: 'ajustar', desfazer: 'desfazer', 'pedido-livre': 'pedidoLivre', escopo: 'escopo', confirmar: 'confirmar', pagar: 'pagar',
    simular: 'simular', 'confirmar-pacote': 'confirmarPacote', detalhes: 'detalhes',
    'extras-sugeridos': 'extrasSugeridos', 'alternar-extra': 'alternarExtra',   /* (24/11) os extras na conversa com o Zero: api/_vendas/fluxo-extras.mjs */
    reagir: 'reagir',   /* (mapa vivo, fase 1b) a anotação enquanto a pessoa digita: api/_vendas/fluxo-reacao.mjs */
    'ler-site': 'lerSite',   /* (P2 da identidade) as cores do site atual da empresa, só com BZ_IDENTIDADE ligada: api/_vendas/fluxo-site.mjs */
    'material-salvar': 'materialSalvar', 'material-reservar': 'materialReservar', 'material-conferir': 'materialConferir',
    'material-remover': 'materialRemover', 'material-enviar': 'materialEnviar',
    'aviso-email': 'avisoEmail',   /* (avisos automáticos, saída A) o e-mail em que o cliente quer receber os avisos do pedido: api/_vendas/fluxo-material.mjs */
    'link-pedido': 'linkPedido', 'sair-do-aparelho': 'sairDoAparelho', 'outro-aparelho': 'outroAparelho', 'abrir-pedido': 'abrirPedido',
    'previa-ajustes': 'previaAjustes', 'previa-aprovar': 'previaAprovar',
    desistir: 'desistir',   /* (20/11) a desistência dentro dos 7 dias: a entrada volta pelo Pix (api/_pagamentos/desistencia.mjs) */
    recado: 'recado',
    transcrever: 'transcrever' }   /* (o microfone do Zero: corpo de ÁUDIO, não JSON; api/_vendas/voz.mjs) */
};
/* (Z1a, docs/specs/2026-11-30-zap-pedido-aceite.md) só da chamada interna do WhatsApp: o "aceito" vira pedido */
export const ACOES_ZAP = Object.freeze({ 'pedido-zap': 'pedidoZap' });
const PRECISA_IA = new Set(['mensagem', 'gerarDirecao']);
export const LIMITE_BYTES = 16384;
export const freioGeral = criarFreio({ max: 90, janelaMs: 60e3 });
export const freioSessao = criarFreio({ max: 8, janelaMs: 10 * 60e3 });   /* criar visitante anônimo: poucos por IP */
/* o microfone: cada gravação custa uma transcrição; por IP e por visitante, além do freio geral */
export const freioVozIp = criarFreio({ max: 20, janelaMs: 10 * 60e3 });
export const freioVozVisitante = criarFreio({ max: 12, janelaMs: 10 * 60e3 });

/* toda resposta leva o x-request-id: o mesmo do log e do registro das chamadas de IA (app.ia_chamadas) */
const json = (dados, status = 200, requestId) => new Response(JSON.stringify(dados), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(requestId ? { 'x-request-id': requestId } : {}) }
});
/* log em uma linha JSON, sem dado pessoal: dá para filtrar por pedido no painel da Vercel */
const log = (nivel, dados) => console[nivel === 'erro' ? 'error' : 'log'](JSON.stringify({ origem: 'vendas', nivel, ...dados }));

export const GET = request => atender(request, process.env, 'GET');
export const POST = request => atender(request, process.env, 'POST');

/* ctx: o do Worker (cloudflare/rotas.mjs, rota com ctx: true); o waitUntil dele leva a sombra do JEV para depois da resposta */
/* opcoes: só de quem chama por dentro do servidor (nunca do pedido do visitante). canal: 'zap' = o WhatsApp da Beyon (PR 2b,
   docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md): o Zero sem tela. Nenhum cabeçalho, corpo ou URL liga isso */
export const OPCOES_ZAP = Object.freeze({ canal: 'zap' });
export async function atender(request, env, metodo, deps, ctx, opcoes = {}) {
  const requestId = randomUUID();
  const responder = (dados, status) => json(dados, status, requestId);
  const query = new URL(request.url).searchParams;
  const nome = query.get('acao');
  /* (Z1a) as ações internas do Zap: só com o PRÓPRIO objeto OPCOES_ZAP (quem chama por dentro é a porta do WhatsApp, hoje fechada: não há quem as chame); pela rota pública não existem */
  const internas = opcoes === OPCOES_ZAP && metodo === 'POST' ? ACOES_ZAP : null;
  const acao = Object.hasOwn(ACOES, metodo) && Object.hasOwn(ACOES[metodo], nome) ? ACOES[metodo][nome]
    : internas && Object.hasOwn(internas, nome) ? internas[nome] : null;   /* (não "constructor", "__proto__"…) */
  if (!acao) return responder({ erro: 'Ação inválida.' }, 404);
  const ip = ipDe(request);
  const criaSessao = acao === 'sessao' || acao === 'retomar' || acao === 'abrirPedido';   /* (a retomada também cria um visitante anônimo e testa códigos: mesma cota) */
  if (freioGeral(ip) || (criaSessao && freioSessao(ip))) return responder({ erro: 'Muitas requisições. Espere um minuto.' }, 429);

  let corpo = null;
  if (metodo === 'POST' && acao !== 'transcrever') {   /* (o áudio tem corpo próprio, lido com teto em voz.mjs) */
    if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return responder({ erro: 'Envie JSON.' }, 415);
    const texto = await request.text();
    if (texto.length > LIMITE_BYTES) return responder({ erro: 'Corpo grande demais.' }, 413);
    try { corpo = texto ? JSON.parse(texto) : {}; } catch { return responder({ erro: 'JSON inválido.' }, 400); }
  }

  /* a configuração pública do pagamento (Public Key e ambiente): sem sessão, sem segredo */
  if (acao === 'pagamentoConfig') return responder(configPublica(deps && deps.cfgPagamentos ? deps.cfgPagamentos : configPagamentos(env)));
  /* a chave PÚBLICA do anti-robô (api/_vendas/turnstile.mjs): sem sessão, sem segredo */
  const cfgTurnstile = deps && deps.cfgTurnstile ? deps.cfgTurnstile : configTurnstile(env);
  /* consultor: se há IA para a conversa (a tela sem IA mostra só o formulário do orçamento). BZ_SEM_CONSULTOR=1 só
     no servidor local (docs/servidor.mjs, BZ_LOCAL) e nunca na Vercel: o E2E testa a tela sem consultor com a IA
     simulada ainda ligada para gerar os modelos */
  const semConsultorLocal = env.BZ_LOCAL === '1' && env.BZ_SEM_CONSULTOR === '1' && ambienteDe(env) === 'local';
  if (acao === 'sessaoConfig') {
    /* (o recado e o orçamento pedem a configuração ao abrir: a conexão com o banco acorda antes do 1º envio; api/_vendas/aquecer-banco.mjs) */
    if (!deps && ctx && typeof ctx.waitUntil === 'function') {
      try { aquecerBanco(criarTransporte(env), p => ctx.waitUntil(p)); } catch (e) { avisarFalha('aquecer o banco falhou', e); }   /* (configuração quebrada não derruba o GET) */
    }
    const transcritorCfg = deps ? deps.transcritor : criarTranscritor(env);
    const consultor = semConsultorLocal ? false : deps ? !!deps.ia : !!(await criarIA(env));
    /* (orçamento no chat, parte 1) chat_limpo só com a chave E o consultor: sem IA a página segue pelos botões. Desligada, o campo nem existe (a resposta é a de hoje) */
    return responder({ turnstile: cfgTurnstile.siteKey, consultor, voz: !!transcritorCfg, ...(consultor && identidadeLigada(env) ? { identidade: true } : {}), ...(consultor && chatLimpoLigado(env) ? { chat_limpo: true, ...(chatModelosLigado(env) ? { chat_modelos: true, ...(chatResumoLigado(env) ? { chat_resumo: true } : {}) } : {}) } : {}) });
  }

  /* segredoFreio: o HMAC do IP no freio diário (api/_vendas/ip.mjs); um segredo próprio, ou o do servidor do Supabase */
  const d = deps || { banco: criarTransporte(env), visitantes: criarVisitantes(env, { ip }), ia: await criarIA(env), segredoFreio: env.FREIO_SEGREDO || env.SUPABASE_CHAVE_SECRETA, armazem: criarArmazem(env) };
  const segundoPlano = (deps && deps.segundoPlano) || (ctx && typeof ctx.waitUntil === 'function' ? p => ctx.waitUntil(p) : undefined);
  if (!deps && d.banco) {
    const cfg = configPagamentos(env);
    if (cfg.ativo) d.pagamentos = criarServicoPagamentos({ banco: d.banco, cfg, confirmacao: confirmacaoDoAmbiente(env), segundoPlano, avisar: alerta => avisarDonoPagamento(env, alerta) });
    else if (cfg.motivo) log('erro', { request_id: requestId, evento: 'pagamentos desligados', motivo: cfg.motivo });
  }
  /* (F3 do JEV) o modo sombra, só no turno do Zero e só com JEV_SOMBRA=1 e a chave: senão null, zero chamadas */
  if (!deps && acao === 'mensagem' && d.banco) d.sombra = sombraDoAmbiente(env, { banco: d.banco });
  if (!d.banco || !d.visitantes) { log('erro', { request_id: requestId, evento: 'banco ou autenticação não configurados' }); return responder({ erro: 'Serviço indisponível.' }, 503); }
  if (PRECISA_IA.has(acao) && !d.ia) { log('erro', { request_id: requestId, evento: 'IA não configurada (ANTHROPIC_API_KEY)' }); return responder({ erro: 'O consultor está indisponível agora. Deixe um recado.', recado: true }, 503); }

  /* o microfone: sem JSON, sem Turnstile (quem grava já tem sessão, que passou pelo anti-robô) */
  if (acao === 'transcrever') {
    if (freioVozIp(ip)) return responder({ erro: 'Muitas gravações seguidas. Espere alguns minutos ou escreva a mensagem.' }, 429);
    const r = await transcrever({ request, transcritor: deps ? deps.transcritor : criarTranscritor(env), visitantes: d.visitantes, freios: { visitante: freioVozVisitante }, log, requestId });
    return responder(r.corpo, r.status);
  }

  /* o visitante anônimo (sessão nova ou retomada) só nasce depois do anti-robô */
  if (criaSessao || acao === 'recado') {   /* (o recado, texto livre e sem sessão, passa pelo mesmo anti-robô) */
    const humano = await verificarHumano(cfgTurnstile, corpo && corpo.turnstile, (deps && deps.buscarTurnstile) || fetch);
    if (!humano.ok) {
      log('erro', { request_id: requestId, evento: 'anti-robô', motivo: humano.motivo, codigos: humano.codigos || null, config: cfgTurnstile.motivo || null });
      if (humano.motivo === 'nao_configurado' || humano.motivo === 'indisponivel') {
        /* (o recado não aponta para si mesmo: sem a verificação, ele só pede para tentar de novo) */
        return responder(acao === 'recado' ? { erro: 'Não consegui receber o recado agora. Tente de novo em instantes.' }
          : { erro: 'O orçamento está indisponível agora. Deixe um recado.', recado: true }, 503);
      }
      return responder({ erro: 'Não foi possível confirmar que você não é um robô. Recarregue a página e tente de novo.' }, 403);
    }
  }

  try {
    return responder(await criarFluxo({ ...d, env: d.env || env, direcoes: d.direcoes || modoDirecoes(env), requestId, segundoPlano, canal: opcoes === OPCOES_ZAP ? OPCOES_ZAP.canal : undefined })[acao]({ request, query, corpo }));
  } catch (e) {
    const r = traduzirErro(e);
    /* a falha passageira (IA, Auth, banco lento) também fica no log, com o motivo técnico (a pessoa só lê a frase) */
    if (r && r.status >= 500 && e !== r) log('erro', { request_id: requestId, acao, evento: 'falha recuperável', erro: e && e.message ? e.message.slice(0, 120) : 'erro' });
    /* o 22P02 (texto que o banco não converte em uuid ou número) é 400 para a pessoa, mas é sinal de bug ou de sondagem:
       fica no log, com o código e a ação e SEM a mensagem do banco (ela cita o valor que o visitante mandou) */
    if (e instanceof ErroBanco && e.codigo === '22P02') console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso', evento: 'parâmetro malformado no banco (22P02)', request_id: requestId, acao, codigo: '22P02' }));
    if (r) return responder({ erro: r.message, ...(r.extra || {}) }, r.status);
    log('erro', { request_id: requestId, acao, codigo: e && e.codigo ? e.codigo : null, erro: e && e.message ? e.message.slice(0, 120) : 'erro' });
    return responder({ erro: 'Erro interno.', pedido: requestId }, 500);   /* (o código do pedido: a pessoa cita, a equipe acha no log) */
  }
}
