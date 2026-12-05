/* ==========================================================================
   /api/rotinas — as ROTINAS DIÁRIAS do servidor, chamadas pelo cron da Vercel
   (vercel.json → crons) com o segredo do cron no cabeçalho. Uma porta só
   para o que roda sozinho, pelas MESMAS funções do banco que a API usa (a
   rotina não tem caminho próprio para contornar regra nenhuma).
     1. retenção que a página de privacidade promete (app.vendas_reter): texto das conversas de quem não fechou em
        60 dias, o contato dele em 12 meses, e o texto da conversa de quem pagou em 30 dias (menos contestação)
     2. retenção das métricas (~13 meses; antes era feita ao ABRIR o painel)
     1b. o recado (o único lugar de feedback do site): apagado 60 dias depois de criado, lido ou não (app.rotinas_recados)
     1c. o WhatsApp da Beyon (PR 2a): mensagens recebidas em 7 dias, contatos 60 dias depois da última mensagem (app.rotinas_whatsapp)
     2b. o pedido de modelos (PR 2a): vence o pedido herdado que ficou "aguardando" (desde 30/10 todo pedido nasce confirmado; sem efeito novo) e apaga o hash do telefone e as redes no prazo
     2c. (PR 3b-2) a limpeza e a reconciliação do armazém do material (reserva vencida, objeto sem linha, importado há 7 dias)
     2d. (PR 3b-3) os alarmes de prazo da entrega (prazo vencido, 30 dias sem material, 3 dias do restante) e a retenção da lista de ajustes: 1 subpedido.
         D5: nada aqui muda o passo de uma entrega; o pedido parado esperando o material nunca é encerrado
     3. a SAÚDE: app.rotinas_conferir grava a execução e os alertas do dia
        (pagamento que pede uma pessoa, teto de IA, IA falhando, freio por IP,
        rotina que falhou). O resumo fica no log e no banco (o painel mostra); aviso: e-mail (api/_aviso.mjs) até o app
        (app próprio em desenvolvimento), então a rotina não envia nada a ninguém.
   A reconciliação de pagamentos segue no seu cron (/api/pagamentos?acao=reconciliar).
   ORÇAMENTO (Cloudflare grátis: 50 subpedidos por invocação, api/_orcamento.mjs): cada chamada ao banco e às métricas é
   contada POR EXECUÇÃO e a rotina para em 45 (1 fica guardado para a conferência da saúde). A etapa que não
   coube vira alerta (como as falhas), nunca silêncio, e o resumo diz `parcial: true`.
   Uso: GET /api/rotinas?acao=diaria  com  Authorization: Bearer <CRON_SECRET>
   ========================================================================== */
import { limparMaterial } from './_material/limpeza.mjs';
import { contarAlarmes } from './_entrega/alarmes.mjs';
import { criarArmazem } from './_material/armazem.mjs';
import { conferirCron, segredoDoCron } from './_cron.mjs';
import { criarTransporte } from './_vendas/transporte.mjs';
import { banco as bancoMetricas } from './_banco.mjs';
import { TETOS, modoDirecoes } from './_ia/config.mjs';
import { soltarAbandonadas } from './_vendas/abandonadas.mjs';
import { ORG } from './_vendas/org.mjs';
import { avisosLigados, enviarAvisos, criarEnviador } from './_entrega/avisos-automaticos.mjs';
import { orcamentoDe, SemOrcamento, ORCAMENTO_SUBPEDIDOS } from './_orcamento.mjs';

const RESERVA_FINAL = 1;   /* subpedidos guardados para o fim, que não pode faltar: rotinas_conferir (antes eram 3, com o aviso e rotinas_avisado) */
const RETENCAO_METRICAS_DIAS = 400;   /* ~13 meses (docs/metricas/README.md); antes rodava ao abrir o painel */
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const log = dados => console.log(JSON.stringify({ origem: 'rotinas', ...dados }));

export const GET = request => executar(request, process.env);
export const POST = request => executar(request, process.env);

export async function executar(request, env, deps = {}) {
  /* segredo curto ou ausente = rotina desligada (nunca "aberta"); tentativa errada freia por IP (api/_cron.mjs) */
  const acesso = conferirCron(request, segredoDoCron(env));
  if (acesso === 'freado') return json({ erro: 'Muitas tentativas.' }, 429);
  if (acesso !== 'ok') return json({ erro: 'Não autorizado.' }, 401);
  if (new URL(request.url).searchParams.get('acao') !== 'diaria') return json({ erro: 'Não encontrado.' }, 404);
  const bancoBase = deps.banco || criarTransporte(env);
  if (!bancoBase) { log({ nivel: 'erro', evento: 'sem banco' }); return json({ erro: 'Indisponível.' }, 503); }

  const gasto = orcamentoDe(deps.orcamento ?? ORCAMENTO_SUBPEDIDOS, RESERVA_FINAL);
  const banco = gasto.contar(bancoBase);   /* (as etapas comuns; a conferência usa a reserva) */
  const motivoDe = e => e instanceof SemOrcamento ? 'sem orçamento de subpedidos' : e && e.codigo ? 'banco ' + e.codigo : 'erro';
  let parcial = false;

  /* cada etapa roda mesmo que a anterior falhe; a falha vira alerta (a rotina não morre calada) */
  const falhas = [];
  const falhou = (etapa, e) => { if (e instanceof SemOrcamento) parcial = true; falhas.push(etapa + ' (' + motivoDe(e) + ')'); };
  let retencao = null;
  try { retencao = await banco('vendas_reter', {}); }
  catch (e) { falhou('retenção', e); }
  let recados = null;   /* o recado vence em 60 dias (app.rotinas_recados): 1 subpedido */
  try { recados = await banco('rotinas_recados', {}); }
  catch (e) { falhou('recados', e); }
  let atendente = null;   /* o atendente do site do cliente: conversas 60 dias (app.rotinas_atendente): 1 subpedido */
  try { atendente = await banco('rotinas_atendente', {}); }
  catch (e) { falhou('atendente', e); }
  let whatsapp = null;   /* (PR 2a do WhatsApp) mensagens recebidas 7 dias, contatos 60 dias depois da última (app.rotinas_whatsapp): 1 subpedido */
  try { whatsapp = await banco('rotinas_whatsapp', {}); }
  catch (e) { falhou('whatsapp', e); }
  let pedidos = null;
  try { pedidos = await banco('vendas_expirar_pedidos', {}); }
  catch (e) { falhou('pedidos', e); }
  /* (PR #173, A1) o pedido abandonado no modo api (a aba fechou antes de gerar): as direções que não vão mais terminar viram "falhou" e o pedido sai da fila do
     dono. Até 5 pedidos por rotina (4 subpedidos cada, dentro do orçamento). Na fila manual não se faz: a direção "gerando" é trabalho do dono */
  let abandonadas = null;
  if (modoDirecoes(env) === 'api') {
    try { abandonadas = await soltarAbandonadas({ banco }); }
    catch (e) { falhou('abandonadas', e); }
  }
  /* (PR 3b-2) a limpeza e a reconciliação do armazém: 3 subpedidos (2 ao banco, 1 remoção em lote), dentro do orçamento da rotina */
  let material = null;
  const armazem = deps.armazem !== undefined ? deps.armazem : criarArmazem(env);
  if (armazem) {
    try {
      material = await limparMaterial({ banco, armazem: { remover: gasto.contar(cs => armazem.remover(cs)) } });
      if (material.alarme) falhas.push('alarme: o balde de material está em ' + material.balde_pct + '% do teto');
    } catch (e) { falhou('material', e); }
  }
  /* (PR 3b-3) os alarmes de prazo da entrega: 1 subpedido (a lista e a retenção da lista de ajustes), a conta de dias úteis é do JS. D5: nada aqui muda o passo */
  let entregas = null;
  try {
    entregas = contarAlarmes((await banco('rotinas_entregas', {})).itens, new Date());
    /* um pedido com data ou dias que não se leem não pode sumir calado: vira falha da rotina (alerta rotina_falhou, só a contagem, sem dado pessoal) */
    if (entregas.ilegiveis > 0) falhas.push(entregas.ilegiveis + ' entrega(s) com prazo ilegível (veja "entregas.mjs listar")');
  }
  catch (e) { falhou('entregas', e); }
  /* a retenção do e-mail dos avisos (30 dias depois de concluído ou encerrado), ANTES dos avisos: é 1 subpedido que não pode faltar. Migration ainda não aplicada
     não é falha da rotina: só não há e-mail para apagar */
  try { await banco('rotinas_avisos_reter', {}); }
  catch (e) { if (!(e && (e.codigo === 'PGRST202' || e.codigo === '42883'))) falhou('retenção dos avisos', e); }
  /* (avisos automáticos, 04/12; spec 2026-12-02) os avisos devidos que a fila do painel traz, por e-mail, para quem informou o e-mail no passo do material. Só com
     BZ_AVISOS=ligado em produção; até 6 avisos por rotina, cada um com 4 subpedidos e só se sobrar folga (gasto.restantes). O que o evento do painel já mandou não repete (a reserva) */
  let avisos = null;
  if (avisosLigados(env)) {
    try { avisos = await enviarAvisos({ banco, env, enviador: criarEnviador({ chave: env.RESEND_API_KEY, fetch: deps.fetch }).contado(gasto.contar), restantes: gasto.restantes }); }
    catch (e) { falhou('avisos', e); }
    /* o e-mail saiu, mas o registro do dono foi recusado: o aviso segue na fila do painel (o dono NÃO deve mandar de novo) e, no "no ar", a contagem do restante não abriu */
    /* aviso que não saiu não pode morrer calado: só contagens (sem e-mail, sem código) */
    const naoSairam = avisos ? [[avisos.recusados, 'recusado(s)'], [avisos.incertos, 'incerto(s)'], [avisos.transitorios, 'no limite do provedor']].filter(([n]) => n > 0).map(([n, t]) => n + ' ' + t) : [];
    if (naoSairam.length) falhas.push('avisos por e-mail que não saíram: ' + naoSairam.join(', ') + ' (veja a fila de avisos do painel e o log)');
    if (avisos && avisos.sem_registro > 0) falhas.push(avisos.sem_registro + ' aviso(s) enviado(s) por e-mail sem registro (veja a fila de avisos do painel: não mande de novo)');
  }
  const metricas = deps.metricas || bancoMetricas(env);
  if (metricas && metricas.ligado) {
    try { await gasto.contar(iso => metricas.apagarAntigos(iso))(new Date(Date.now() - RETENCAO_METRICAS_DIAS * 864e5).toISOString()); }
    catch (e) { if (e instanceof SemOrcamento) parcial = true; falhas.push('retenção das métricas' + (e instanceof SemOrcamento ? ' (sem orçamento de subpedidos)' : '')); }
  }

  let saude;
  const bancoFinal = gasto.contarReservado(bancoBase);
  try { saude = await bancoFinal('rotinas_conferir', { org_slug: ORG, teto_dia_usd: TETOS.dia_usd, falha: falhas.join('; ') || null, entregas }); }
  catch (e) {
    log({ nivel: 'erro', evento: 'saúde não conferida', codigo: e && e.codigo });
    return json({ erro: 'Erro interno.' }, 500);
  }

  /* sem canal de aviso no celular (o app próprio ainda não existe): o resumo do dia fica no log e no banco, nada é enviado */
  log({ nivel: falhas.length ? 'erro' : 'info', evento: 'diária', retencao, recados, atendente, whatsapp, pedidos, abandonadas, alertas: saude.alertas.map(a => a.tipo), material, entregas, avisos, falhas, parcial, subpedidos: gasto.gastos() });
  if (parcial) log({ nivel: 'aviso', evento: 'rotina parcial', subpedidos: gasto.gastos() });
  return json({ ok: !falhas.length, parcial, retencao, recados, atendente, whatsapp, pedidos, material, saude });
}
