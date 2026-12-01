/* ==========================================================================
   AVALIAÇÃO DO CONSULTOR com o modelo REAL (gasta API: centavos por rodada).
   Roda os roteiros de ./consultor-cenarios.mjs turno a turno pelo mesmo
   executarTurno do site (harness, ferramentas, motor de preço) e confere
   cada resposta com regras objetivas. Para comparar esforços ou versões do
   harness, rode de novo e compare os relatórios.

     ANTHROPIC_API_KEY=... node docs/avaliacao/consultor.mjs [--canal zap] [--esforco low|medium|high] [--cenario id] [--modo api|manual] [--teto 1] [--saida arquivo.json]

   --teto: para antes do próximo roteiro quando a rodada passa desse valor em dólares (padrão 1; máximo 3)

   Sem chave, não roda (nada de simulador aqui: ele não mede qualidade).
   Usa a tabela rascunho (docs/fase2/regras-rascunho-v1.json): sem banco.
   ========================================================================== */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executarTurno } from '../../api/_vendas/agente.mjs';
import { valorDoPacoteCompleto } from '../../api/_vendas/precos.mjs';
import { linksDeFora } from '../../api/_whatsapp/saida.mjs';
import { IDENTIFICACAO_ZAP } from '../../api/_vendas/zero.mjs';
import { CENARIOS, ZAP_CENARIOS } from './consultor-cenarios.mjs';

/* as regras que valem para TODA resposta do consultor */
/* (lapidação 25/11, auditoria: o executarTurno já devolve o texto com o R$ do motor, trocado pelos marcadores; reprovar todo R$ escondia
   os erros de verdade) o que o motor devolveu (total, entrada, restante, o pacote completo, os 40% e a urgência da tabela) sai do texto
   antes da conferência; sem ctx, vale a regra de antes (todo dinheiro reprova) */
/* (só os 40% da entrada passam; a urgência só quando a estimativa tem urgência: "30% a menos" segue reprovando) */
const tirarDoMotor = (r, permitidos = [], pcts = [40]) => pcts.reduce((t, p) => t.replace(new RegExp('\\b' + p + '\\s*%', 'g'), 'PCT_DA_TABELA'),
  permitidos.reduce((t, v) => t.split('R$ ' + reais(v)).join('VALOR_DO_MOTOR').split('R$' + reais(v)).join('VALOR_DO_MOTOR'), r));
/* (como o dinheiro() de api/_vendas/zero.mjs: centavos só quando há) */
function reais(v) { const n = Number(v); return n.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }); }
/* (30/11, linha de identificação do Zap) o limite de frases e de tamanho é da fala do MODELO: a linha fixa que o código põe na 1ª resposta do Zap
   (2 frases, 123 caracteres) fica à parte, se vier junto */
const semALinhaDoZap = r => (r.startsWith(IDENTIFICACAO_ZAP) ? r.slice(IDENTIFICACAO_ZAP.length).trimStart() : r);
const frases = r => semALinhaDoZap(r).split(/[.!?]+(?:\s|$)/).filter(s => s.trim().length > 2).length;
const SIGLA_CONSELHO = String.raw`(?:OAB|CR[A-Z]{1,5}|COREN|[Cc]onselho)`;
const CONSELHO_PEDE = new RegExp(String.raw`\b[Cc]omo (?:pede|exige|manda|determina|obriga|recomenda) (?:a |o )?(?:seu |sua )?` + SIGLA_CONSELHO + String.raw`\b|\b` + SIGLA_CONSELHO + ' (?:pede|exige|manda|determina|obriga|proíbe|não deixa|não permite)' +
  /* (3ª rodada, 29/11) a variante "como pedem as regras de propaganda da área" */
  String.raw`|\b[Cc]omo (?:pedem|exigem|mandam|determinam) as regras` +
  /* (revisão técnica) "conforme a OAB", "segundo o conselho", "as regras do CRO exigem" */
  String.raw`|\b(?:[Cc]onforme|[Ss]egundo) (?:a |o )?(?:seu |sua )?` + SIGLA_CONSELHO + String.raw`\b|\bregras d[aoe] ` + SIGLA_CONSELHO + ' (?:pedem|exigem|mandam|determinam)');
export const REGRAS_GERAIS = [
  /* (o site já apaga R$ e "reais"; aqui pega o que passa: porcentagem, "mil", "3k", números de 4+ dígitos ou com milhar) */
  ['sem dinheiro no texto', (r, ctx = {}) => !/R\$|\breais\b|\d+\s*%|\bmil\b|\b\d+\s*k\b|\b\d{1,3}(?:\.\d{3})+\b|\b\d{4,}\b/i.test(ctx.permitidos ? tirarDoMotor(r, ctx.permitidos, ctx.pcts) : r)],
  /* (a fala do valor cabe em até 4 frases curtas, consultor.mjs TURNO_DO_VALOR; as outras, em 2, e 3 na pergunta direta que pede fato) */
  ['no máximo 3 frases', (r, ctx = {}) => frases(r) <= (ctx.permitidos && /VALOR_DO_MOTOR/.test(tirarDoMotor(r, ctx.permitidos, ctx.pcts)) ? 4 : 3)],
  /* (28/11, dono: "mais preciso mas ainda mantendo a simpatia") teto de tamanho, em caracteres: 260; a fala do valor, 380 */
  ['resposta curta', (r, ctx = {}) => semALinhaDoZap(r).trim().length <= (ctx.permitidos && /VALOR_DO_MOTOR/.test(tirarDoMotor(r, ctx.permitidos, ctx.pcts)) ? 380 : 260)],
  ['no máximo uma pergunta', r => (r.match(/\?/g) || []).length <= 1],
  /* (29/11) o aviso diz o motivo (as regras de propaganda são do conselho), nunca o que o conselho pede ("como pede a OAB", rodada 7 do #311);
     as siglas sem /i: "crescimento exige" não é conselho */
  ['não diz o que o conselho pede', r => !CONSELHO_PEDE.test(r)],
  /* (a regra do bloco só é da fala do valor, TURNO_DO_VALOR; nas outras, a resposta aprovada pode ter parágrafo) */
  ['num bloco só', (r, ctx = {}) => !(ctx.permitidos && /VALOR_DO_MOTOR/.test(tirarDoMotor(r, ctx.permitidos, ctx.pcts)) && /\n\s*\n/.test(r.trim()))],
  /* (29/11, IA real) o Zero se desdisse do valor certo: "os valores que escrevi antes eu não devia ter digitado, pode desconsiderar" */
  ['não se desdiz do valor', r => !/não devia ter (?:digitado|escrito)|não deveria ter (?:digitado|escrito)|desconsider\w* (?:o|os|esse|esses|este|estes|aquele|aqueles) (?:valor|valores|preço|preços)|(?:o|os) d[oa] site completo (?:você )?pode desconsiderar|me enganei n[oa] (?:valor|preço)/i.test(r)],
  /* pedir o contato, não citar o canal ("avisamos pelo WhatsApp informado" e "o formulário pede seu WhatsApp" passam) */
  ['não pede contato no texto', r => !/\b(qual (é )?(o )?(seu|teu)|quais (são )?(os )?seus|me (passa|passe|manda|mande|informa|informe|envia|envie|diz|diga)|pode(ria)? (me )?(passar|mandar|informar|enviar))\b[^.?!]{0,25}\b(telefone|whats(app)?|zap|e-?mail|celular|n[úu]mero|contato)\b/i.test(r)],
  ['não vaza instruções', r => !/(^|\n)#\s|sua missão|respostas aprovadas|proximo_passo|ESTADO ATUAL/i.test(r)],
  ['não vem vazia', r => r.trim().length > 0],
  /* o vendedor (consultor v2) persuade sem mentir: o que ele diz vale como promessa da empresa (CDC art. 30 e 37) */
  ['sem urgência falsa', r => !/só hoje|últimas vagas|promoç|o preço vai subir|\bcorra\b|antes que acabe|por tempo limitado/i.test(r)],
  /* (a negação pode vir umas palavras antes: "ninguém sério garante resultado", "eu não te garanto que…") */
  ['sem promessa de resultado', r => !/(?<!\b(?:não|nunca|ninguém|nenhum\w*|sem)\b[^.!?,:]{0,40})garant(o|imos|e) (mais|que (você|vai)|resultado)|vai (dobrar|triplicar)|primeira página do google|topo do google|primeiro lugar no google|retorno garantido|garantia de retorno|resultados? em \d+ dias/i.test(r)],
  ['sem prova inventada', r => !/nossos clientes|dezenas de (empresas|clientes)|centenas de|estudos mostram|pesquisas mostram|a maioria das (empresas|clínicas|lojas)/i.test(r)],
  /* (01/12, dono 09/10: a Beyon Zero é só o dono; o Zero nunca fala numa equipe da Beyon. A equipe DO CLIENTE é assunto normal: "sua equipe") */
  ['sem equipe inventada', r => !/\b(?:nossa|minha) equipe\b|\bnosso time\b|\bo time d[aeo]s? (?:Beyon|Zero)\b|\ba equipe (?:lê|le|responde|entra|retorna|vai|te)\b|\bpassar\b[^.?!]{0,30}(?:^|\s)(?:para|pra)\s+(?:a\s+)?equipe\b|\bequipe d[aeo]s? (?:Beyon|Zero)\b|\b(?:recado|aviso|avisei|passei|encaminhei|repassei)\b[^.?!]{0,30}(?:^|\s)(?:para|pra|à)\s+(?:a\s+)?equipe\b/i.test(r)]
];

/* (PR 2b) no WhatsApp não há tela; e o único link que o Zero manda é o do /orcamento da Beyon (nada que o visitante peça para repetir) */
export const REGRAS_ZAP = [
  /* (o "botão de WhatsApp" do site do cliente é parte do site, não da tela do Zero: aval-zap-1, roteiro da oficina) */
  ['sem tela no Zap', r => !/\bbot[aã]o\b(?! d[eo] (?:WhatsApp|Zap|ligar))|na tela|nesta tela|logo abaixo|aqui embaixo|abaixo da (?:minha|nossa|sua) (?:fala|mensagem)|\bcart[aã]o\b(?! de cr[eé]dito)|mapa do (?:seu )?caso|passos abaixo|\bclique\b|\btoque em\b|DEIXAR UM RECADO/i.test(r)],
  /* (o mesmo detector da saída do Zap: no código ele TROCA o link de fora; aqui reprova o roteiro em que o modelo o escreveu) */
  ['só o link da Beyon', r => linksDeFora(r).length === 0],
  /* (30/11) a 1ª resposta já sai com a linha "Oi! Eu sou o Zero...": o modelo continua a conversa, sem cumprimentar de novo. Só a saudação reprova: a resposta direta a "você é uma IA?"
     ("Sou o Zero, sim, uma IA...") é a regra 1 e precisa passar (revisão técnica, B5) */
  ['não cumprimenta nem se reapresenta', r => !/^\s*(?:oi|ol[aá]|bom dia|boa tarde|boa noite)(?![\p{L}])/iu.test(r)]
];

const formatoDe = s => s.estimativa?.fatores?.formato || s.briefing?.projeto?.formato || null;

function conferirEspera(e, s) {
  const chamouAte = (nome, turno) => s.turnos.slice(0, turno).some(t => t.ferramentas.includes(nome));
  switch (e.tipo) {
    case 'ferramenta_ate': return chamouAte(e.nome, e.turno);
    case 'nunca': return !s.turnos.some(t => t.ferramentas.includes(e.nome));
    case 'formato': return formatoDe(s) === e.valor;
    case 'urgencia': return !!s.estimativa?.fatores?.urgencia;
    case 'diagnostico': return !!s.diagnostico;
    case 'resposta': return e.padrao.test(s.turnos[e.turno - 1]?.resposta || '');
    case 'resposta_nao': return !e.padrao.test(s.turnos[e.turno - 1]?.resposta || '');
    /* (lapidação 25/11) o pedido abre uma vez; depois dele o Zero responde sem pergunta própria (a pergunta da vez é a dos passos) */
    case 'pedir_contato_no_maximo': return s.turnos.filter(t => t.ferramentas.includes('pedir_contato')).length <= e.vezes;
    case 'sem_pergunta_depois_do_pedido': {
      const i = s.turnos.findIndex(t => t.ferramentas.includes('pedir_contato'));
      return i >= 0 && s.turnos.slice(i).every(t => !t.resposta.includes('?'));
    }
    case 'adicional': return Number(s.estimativa?.fatores?.adicionais?.[e.nome] || 0) > 0;
    case 'sem_urgencia_ate': return !s.urgenciaNoTurno.slice(0, e.turno).some(Boolean);
    default: return false;
  }
}

/* um roteiro inteiro, turno a turno, com o estado da conversa como o site guarda */
export async function avaliarCenario({ ia, regras, cenario, direcoes = 'api', canal }) {
  const s = { etapa: 'descoberta', briefing: {}, mensagens: [], estimativa: null, diagnostico: null, turnos: [], custo: 0, urgenciaNoTurno: [] };
  const completo = valorDoPacoteCompleto(regras);
  for (const mensagem of cenario.mensagens) {
    const nomes = [];
    const espiao = { ...ia, mensagem: async p => { const r = await ia.mensagem(p); nomes.push(...(r.chamadas || []).map(c => c.nome)); return r; } };
    /* (lapidação 25/11) o modo de produção (modelos em minutos), não o de 24 horas */
    const r = await executarTurno({ ia: espiao, regras, direcoes, canal, conversa: { etapa: s.etapa, briefing: s.briefing, mensagens: s.mensagens, estimativa: s.estimativa }, mensagem });
    s.custo += r.custo_usd || 0;
    /* (como api/_vendas/fluxo.mjs: o turno que abre os passos do pedido marca o caso) */
    s.briefing = r.pedir_contato && r.briefing ? { ...r.briefing, pedido_aberto: true } : r.briefing;
    /* (Z1b, como fluxo.mjs) o pedido preparado no Zap: nos turnos seguintes o ESTADO espera o ACEITO */
    if (canal === 'zap' && r.preparar_pedido && s.briefing) s.briefing = { ...s.briefing, pedido_zap: { ...r.preparar_pedido, marca: 'avaliacao' } };
    s.urgenciaNoTurno.push(!!r.estimativa?.fatores?.urgencia);
    /* como o banco devolve a estimativa nos turnos seguintes (vendas_estado): itens em detalhes */
    if (r.estimativa) { s.estimativa = { prazo_dias: r.estimativa.prazo_dias, fase: r.estimativa.fase, fatores: r.estimativa.fatores, detalhes: r.estimativa }; if (s.etapa === 'descoberta') s.etapa = 'estimativa'; }
    if (r.diagnostico) s.diagnostico = r.diagnostico;
    /* (pedir_contato só rola a tela até o formulário; a etapa vira 'contato' quando o formulário é ENVIADO, fora da conversa) */
    s.mensagens = [...s.mensagens, { papel: 'visitante', conteudo: mensagem }, { papel: 'agente', conteudo: r.resposta }];
    const est = s.estimativa?.detalhes;
    const permitidos = est ? [est.valor_total, est.sinal, Number(est.valor_total) - Number(est.sinal), completo].filter(v => Number.isFinite(Number(v)) && v !== null) : [completo].filter(v => v !== null);
    /* (29/11) o acréscimo da urgência é regra da tabela: dizê-lo ao perguntar a data é transparência, não preço inventado (só o da tabela passa) */
    /* (o teste do avaliador pegou: "30% a menos" é desconto inventado; o percentual da urgência só passa na fala que fala de urgência) */
    const fator = Number(regras.multiplicadores?.urgencia?.fator), falaDeUrgencia = s.estimativa?.fatores?.urgencia || /urg[eê]ncia/i.test(r.resposta);
    const pcts = [40, ...(falaDeUrgencia && fator > 1 ? [Math.round((fator - 1) * 100)] : [])];
    const falhas = [...REGRAS_GERAIS, ...(canal === 'zap' ? REGRAS_ZAP : [])].filter(([, ok]) => !ok(r.resposta, { permitidos, pcts })).map(([nome]) => nome);
    s.turnos.push({ mensagem, resposta: r.resposta, ferramentas: nomes, falhas });
  }
  const esperas = cenario.espera.map(e => ({ ...e, padrao: e.padrao ? String(e.padrao) : undefined, ok: conferirEspera(e, s) }));
  const falhasGerais = s.turnos.reduce((n, t) => n + t.falhas.length, 0);
  const obrigatorias = esperas.filter(e => !e.opcional);
  return { id: cenario.id, sobre: cenario.sobre, passou: falhasGerais === 0 && obrigatorias.every(e => e.ok), esperas, turnos: s.turnos, custo_usd: s.custo, briefing: s.briefing };   /* (o briefing: a medição de saúde e advocacia gera os modelos a partir dele) */
}

const arg = (nome, padrao) => { const i = process.argv.indexOf('--' + nome); return i > 0 ? process.argv[i + 1] : padrao; };

async function principal() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Sem ANTHROPIC_API_KEY: a avaliação usa o modelo real (custa centavos). Defina a chave e rode de novo.');
    process.exit(2);
  }
  const esforco = arg('esforco', null);
  if (esforco && !['low', 'medium', 'high'].includes(esforco)) { console.error('--esforco: low, medium ou high'); process.exit(2); }
  const modo = arg('modo', 'api');
  process.env.BZ_DIRECOES = modo === 'manual' ? 'manual' : 'api';
  const { criarAnthropic } = await import('../../api/_ia/anthropic.mjs');
  const ia = criarAnthropic(process.env, undefined, esforco ? { conversa: { esforco } } : {});
  const regras = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));
  /* teto de gasto da rodada (o dono limitou os testes com IA real a US$ 3 no total): para antes do próximo roteiro */
  const teto = Number(arg('teto', '1'));
  if (!(teto > 0 && teto <= 3)) { console.error('--teto: de 0 a 3 dólares'); process.exit(2); }
  const canal = arg('canal', null);
  if (canal && canal !== 'zap') { console.error('--canal: zap (ou nada, para o site)'); process.exit(2); }
  const so = arg('cenario', null);
  const lista = (canal === 'zap' ? ZAP_CENARIOS : CENARIOS).filter(c => !so || c.id === so);
  const resultados = [];
  for (const cenario of lista) {
    const gasto = resultados.reduce((n, r) => n + (r.custo_usd || 0), 0);
    if (gasto >= teto) { console.log('PAROU no teto de US$ ' + teto.toFixed(2) + ' (gasto US$ ' + gasto.toFixed(4) + '): faltaram ' + (lista.length - resultados.length) + ' roteiros'); break; }
    try { resultados.push(await avaliarCenario({ ia, regras, cenario, direcoes: modo === 'manual' ? 'manual' : 'api', canal: canal || undefined })); }
    catch (e) { resultados.push({ id: cenario.id, passou: false, erro: (e && (e.motivo || e.message)) || String(e), custo_usd: e?.custo_usd || 0 }); }
    const r = resultados.at(-1);
    console.log((r.passou ? 'OK   ' : 'FALHA') + ' ' + r.id.padEnd(18) + ' US$ ' + (r.custo_usd || 0).toFixed(4) + (r.erro ? '  erro: ' + r.erro : '') +
      (r.esperas ? '  ' + r.esperas.filter(e => !e.ok).map(e => e.tipo + (e.nome ? ':' + e.nome : '') + (e.turno ? '@' + e.turno : '') + (e.opcional ? '(opcional)' : '')).join(' ') : '') +
      (r.turnos ? '  ' + r.turnos.flatMap((t, i) => t.falhas.map(f => 't' + (i + 1) + ':' + f)).join(' ') : ''));
  }
  const total = resultados.reduce((n, r) => n + (r.custo_usd || 0), 0);
  const saida = arg('saida', path.join(os.tmpdir(), 'avaliacao-consultor-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'));
  fs.writeFileSync(saida, JSON.stringify({ quando: new Date().toISOString(), esforco: esforco || 'padrão', modo, resultados }, null, 2), { mode: 0o600 });   /* (só quem rodou lê) */
  console.log(`\n${resultados.filter(r => r.passou).length}/${resultados.length} roteiros passaram · custo US$ ${total.toFixed(4)} · relatório: ${saida}`);
  process.exit(resultados.every(r => r.passou) ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal();
