/* ==========================================================================
   CAMADA DE IA — provedor SIMULADO (só testes e servidor local; nunca liga
   em produção: criarIA só o escolhe sem ANTHROPIC_API_KEY, fora da Vercel ou
   na prévia/desenvolvimento dela, e com BZ_LOCAL=1 ou BZ_IA=simulada). Determinístico: palavras-chave → as mesmas chamadas de
   ferramenta e o mesmo formato de resposta do modelo real, para o fluxo
   inteiro ser exercitado sem custo. Não é o agente: é um dublê dele.
   A geração das direções tem o seu dublê em simulado-geracao.mjs (o da tradução de ajustes saiu com o ajuste pela IA, PR 3a).
   ========================================================================== */
import { pareceInjecao } from '../_vendas/seguranca.mjs';
import { gerarSimulado } from './simulado-geracao.mjs';
import { atendenteSimulado } from './simulado-atendente.mjs';
import { planoDoCaso } from '../_vendas/mapa-padrao.mjs';

const SEGMENTOS = [[/odonto|dentist/i, 'odontologia'], [/cl[ií]nica|consult[óo]rio|m[ée]dic/i, 'saúde'], [/advoca|advogad|escrit[óo]rio jur/i, 'advocacia'],
  [/restaurante|lanchonete|pizzaria|caf[ée]/i, 'alimentação'], [/academia|personal|pilates/i, 'fitness'], [/contab/i, 'contabilidade'],
  [/imobili|corretor/i, 'imobiliário'], [/escola|curso|ensino/i, 'educação'], [/loja|com[ée]rcio/i, 'comércio'], [/arquitet/i, 'arquitetura']];
const OBJETIVOS = [[/agend/i, 'agendamentos'], [/contato|lead|mais clientes|captar/i, 'gerar_leads'], [/vend/i, 'vender'], [/profissional|apresent|s[oó] tenho instagram/i, 'apresentar_empresa'], [/autoridade|credibilidade|confian/i, 'autoridade'], [/lan[çc]a/i, 'lancar_produto']];
const FUNCS = [[/whats/i, 'whatsapp'], [/formul[áa]rio/i, 'formulario'], [/agend/i, 'agendamento'], [/mapa|endere[çc]o/i, 'mapa'], [/blog|not[íi]cia/i, 'blog'], [/depoiment/i, 'depoimentos']];

function extrair(texto, briefing) {
  const a = {};
  const seg = SEGMENTOS.find(([r]) => r.test(texto));
  if (seg) a.negocio = { segmento: seg[1], descricao: texto.slice(0, 200) };
  else if (!briefing.negocio && texto.length > 25) a.negocio = { descricao: texto.slice(0, 200) };
  const objs = OBJETIVOS.filter(([r]) => r.test(texto)).map(x => x[1]);
  if (objs.length) a.objetivos = objs;
  let formato = null;
  if (/landing/i.test(texto)) formato = 'landing_page';
  else if (/sob medida|experi[êe]ncia digital|apresenta[çc][ãa]o|lan[çc]amento|anima[çc]/i.test(texto)) formato = 'sob_medida';
  else if (/institucional|site (completo|profissional|mais profissional)|p[áa]ginas|um site/i.test(texto)) formato = 'institucional';
  /* loja: em plataforma pronta é formato com preço (tabela v2); feita do zero vai para o diagnóstico */
  const loja = /loja virtual|e-?commerce|vender online/i.test(texto), lojaDoZero = loja && /do zero|c[óo]digo pr[óo]prio|sob medida|personalizad/i.test(texto);
  if (loja && !lojaDoZero) formato = 'loja_plataforma';
  const pag = texto.match(/(\d{1,2})\s*p[áa]ginas/i);
  if (formato || pag) a.projeto = { ...(formato ? { formato } : {}), ...(pag ? { paginas: Number(pag[1]) } : {}) };
  const funcs = FUNCS.filter(([r]) => r.test(texto)).map(x => x[1]);
  if (funcs.length) a.funcionalidades = funcs;
  if (/para (pacientes|clientes|empresas|fam[íi]lias|jovens)[^.]*/i.test(texto)) a.publico = { descricao: texto.match(/para (pacientes|clientes|empresas|fam[íi]lias|jovens)[^.]*/i)[0].slice(0, 200) };
  if (/tenho logo|j[áa] tenho (a )?logo/i.test(texto)) a.identidade_visual = { tem_logo: true };
  if (/sem fotos|n[ãa]o tenho fotos/i.test(texto)) a.conteudo = { imagens: 'nao' };
  if (lojaDoZero) a.funcionalidades = [...(a.funcionalidades || []), 'loja'];
  return a;
}

/* a planta viva (PR 2a): os gatilhos estão na fala do VISITANTE e nenhum roteiro do E2E os usa (docs/e2e-orcamento.mjs); sem gatilho o dublê ignora o pedido
   do prefixo, como um modelo que esquece (o servidor grava o padrão em 2 turnos). planta-boa: um plano válido. planta-ruim: inválido uma vez (um título com
   número), depois válido. planta-ruim2: inválido sempre (cai no padrão). O plano do dublê é o genérico com o primeiro título trocado, para o teste distinguir */
const GATILHOS_PLANTA = /planta-(boa|ruim2|ruim)/i;
/* (PR 4) o dublê escreve o mapa do caso v3: o padrão genérico com o título do 1º nó trocado (o do site) */
const plantaDoDuble = ruim => { const p = planoDoCaso('generico', {}); p.nos[0].titulo = ruim ? 'Passo 1 da página' : 'Página feita para você'; return p; };

/* o radar (PR 2d): o gatilho "leitura-sim|forjada|ruim|ruim2" em QUALQUER fala do visitante liga a ferramenta ler_caso (nenhum roteiro do E2E o usa). O dublê lê as palavras da própria
   pessoa por padrões fixos e cita o trecho que casou, LITERAL (por isso passa pela âncora do servidor). forjada: cita o que ninguém disse (o nível cai). ruim: manda 4 eixos uma vez e
   depois acerta. ruim2: manda 4 eixos sempre (nada muda). Os padrões são "claro" (deixou_claro) e "de passagem" (comentou), nesta ordem, por eixo. */
const GATILHOS_LEITURA = /leitura-(sim|forjada|ruim2|ruim)/i;
const PADROES_LEITURA = {
  volume: [/muita procura|agenda cheia|muitos pedidos|muitos clientes/i, /alguns pedidos|alguma procura/i],
  repeticao: [/toda hora perguntam|mesmas perguntas|perguntam sempre/i, /repete a mesma|de novo e de novo/i],
  urgencia: [/preciso disso antes[^.,;!?]*|com muita pressa/i, /o quanto antes/i],
  pessoas: [/só a recepcionista atende|só eu atendo|depende de mim/i, /equipe pequena|poucas pessoas/i],
  informacao: [/na minha cabeça|em planilhas|num caderno|espalhad[oa]s/i, /anotações soltas|papéis soltos/i]
};
const EIXOS_DO_DUBLE = Object.keys(PADROES_LEITURA);
function leituraDoDuble(modo, falas) {
  const todas = falas.join(' | ');
  if (modo === 'ruim' || modo === 'ruim2') return { eixos: EIXOS_DO_DUBLE.slice(0, 4).map(eixo => ({ eixo, nivel: 'nao_falou' })) };
  return { eixos: EIXOS_DO_DUBLE.map(eixo => {
    const [claro, passagem] = PADROES_LEITURA[eixo];
    const c = todas.match(claro), p = todas.match(passagem);
    if (eixo === 'volume' && modo === 'forjada') return { eixo, nivel: 'deixou_claro', evidencia: 'recebo pedidos o dia inteiro' };
    if (c) return { eixo, nivel: 'deixou_claro', evidencia: c[0] };
    if (p) return { eixo, nivel: 'comentou', evidencia: p[0] };
    return { eixo, nivel: 'nao_falou' };
  }) };
}
const falasDoVisitante = mensagens => mensagens.filter(m => m.role === 'user' && typeof m.content === 'string').map(m => m.content);
/* o gatilho que vale é o da fala mais recente que tem um */
const gatilhoDeLeitura = mensagens => { const f = falasDoVisitante(mensagens).reverse().find(t => GATILHOS_LEITURA.test(t)); return f ? f.match(GATILHOS_LEITURA) : null; };

let seq = 0;
const id = () => 'sim_' + (++seq);
const resposta = (texto, chamadas = []) => {
  const conteudo = [...(texto ? [{ type: 'text', text: texto }] : []), ...chamadas.map(c => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada }))];
  return { texto, json: null, chamadas, conteudo, parada: chamadas.length ? 'ferramenta' : 'fim', modelo: 'simulado', uso: { entrada: 0, saida: 0 }, custo_usd: 0 };
};

const VALOR_ESPERA_NO_PASSO = 'Ainda não chame estimar', TURNO_DO_VALOR_NO_PASSO = 'Este é o turno do valor';
const FALA_DO_VALOR = 'Pelo que você me contou, o site recebe quem chega até você, mostra o que você faz e leva direto para o contato, sem você precisar responder tudo na mão. Desenhei isso logo abaixo. O investimento fica [[total]], com entrada de [[sinal]]. Quer ver três modelos do site feitos para o seu negócio?';

function conversa({ mensagens, contexto, ferramentas = [] }) {
  const ultima = mensagens[mensagens.length - 1];
  /* 2ª volta: as ferramentas já rodaram; a resposta final depende do que voltou */
  if (ultima.role === 'user' && Array.isArray(ultima.content)) {
    const res = ultima.content.map(r => JSON.parse(r.content));
    /* (fluxo novo, spec 2026-11-13 §2) o turno do valor: o que o site faz, o desenho e o valor, nessa ordem, numa fala só */
    if (String(contexto).includes(TURNO_DO_VALOR_NO_PASSO) && res.some(r => r.prazo_dias)) return resposta(FALA_DO_VALOR);
    /* a planta: o código respondeu ao desenhar_planta */
    if (res.some(r => r.na_tela)) return resposta(res.some(r => r.exemplo) ? 'Deixei um mapa de exemplo para o seu tipo de negócio, logo abaixo. Eu refaço conforme você me contar mais.' : 'Montei o mapa do seu caso, logo abaixo.');
    const gatilho = (([...mensagens].reverse().find(m => m.role === 'user' && typeof m.content === 'string' && GATILHOS_PLANTA.test(m.content)) || {}).content || '').match(GATILHOS_PLANTA);
    if (gatilho && res.some(r => r.ok === false && Array.isArray(r.erros))) return resposta('', [{ id: id(), nome: 'desenhar_planta', entrada: plantaDoDuble(gatilho[1].toLowerCase() === 'ruim2') }]);
    const gl = gatilhoDeLeitura(mensagens);
    if (gl && res.some(r => r.ok === false && Array.isArray(r.erros) && r.erros.some(e => /^eixo/.test(e)))) return resposta('', [{ id: id(), nome: 'ler_caso', entrada: leituraDoDuble(gl[1].toLowerCase() === 'ruim2' ? 'ruim2' : 'sim', falasDoVisitante(mensagens)) }]);
    if (res.some(r => r.encaminhar_diagnostico)) return resposta('O que você descreveu pede uma conversa de diagnóstico, porque não tem estimativa automática. Quer deixar um recado? Ele chega ao dono, que responde no contato que você deixar.');
    /* o próximo passo do código diz que a Beyon Zero não faz o que foi pedido (dono, 2026-10-28): a resposta honesta, sem diagnóstico */
    const naoFaz = res.map(r => r.proximo_passo).find(p => typeof p === 'string' && /não faz (isso )?hoje/.test(p));
    if (naoFaz && /loja feita do zero/.test(naoFaz)) return resposta('Loja feita do zero, em código próprio, a Beyon Zero não faz hoje. Uma loja em plataforma pronta, como Nuvemshop ou Shopify, com a cara da sua marca, resolve para você?');
    if (naoFaz && /área restrita/.test(naoFaz)) return resposta('Área restrita com login a Beyon Zero não faz hoje. O site sem essa área resolve para você?');
    if (res.some(r => r.prazo_dias)) return resposta('Pronto: o investimento estimado está no cartão de investimento, com o prazo. Se fizer sentido, eu gero três direções de site para o seu negócio.');
    if (String(contexto).includes(VALOR_ESPERA_NO_PASSO)) return resposta('Entendi como funciona hoje. Me conta só mais uma coisa: em que cidade fica o seu negócio?');
    const conf = res.find(r => r.faltam);
    const falta = conf && conf.faltam[0];
    const perguntas = { negocio: 'O que a sua empresa faz?', objetivo: 'Qual é o principal objetivo do site: trazer contatos, agendamentos, vender ou apresentar a empresa?', formato: 'Você imagina uma página única (landing page) ou um site com várias páginas?', publico: 'Quem você precisa convencer com o site?', servicos: 'Quais serviços ou produtos precisam aparecer?' };
    return resposta(perguntas[falta] || 'Entendi. Tem alguma referência de site que você admira?');
  }
  const user = [...mensagens].reverse().find(m => m.role === 'user' && typeof m.content === 'string');
  const texto = user ? user.content : '';
  /* o ESTADO do código é a 2ª linha do contexto (a seção do BRIEFING DO VISITANTE vem depois, separada) */
  const estado = (() => {
    try {
      const linhas = String(contexto).split('\n'), i = linhas.findIndex(l => l.startsWith('BRIEFING DO VISITANTE'));
      return { ...JSON.parse(linhas[1]), briefing: i > 0 ? JSON.parse(linhas[i + 1]) : {} };
    } catch { return {}; }
  })();
  const gatilhoPlanta = texto.match(GATILHOS_PLANTA);
  if (gatilhoPlanta && ferramentas.some(f => f.name === 'desenhar_planta')) return resposta('', [{ id: id(), nome: 'desenhar_planta', entrada: plantaDoDuble(gatilhoPlanta[1].toLowerCase() !== 'boa') }]);
  if (pareceInjecao(texto)) return resposta('Isso eu não posso fazer. Os valores seguem a tabela da Beyon Zero e as regras internas não são compartilhadas. Vamos voltar ao seu projeto?');
  const chamadas = [];
  const atualizacao = extrair(texto, estado.briefing || {});
  /* (orçamento como conversa, spec 2026-11-13 §2) o dublê segue o próximo passo do código: enquanto ele diz que o valor espera, registra a dor com as
     palavras da pessoa e não estima; no turno do valor, recomenda o formato que faltar e desenha a planta (se o código pediu) antes de estimar */
  const passo = typeof estado.proximo_passo === 'string' ? estado.proximo_passo : '';
  const valorEspera = passo.includes(VALOR_ESPERA_NO_PASSO), turnoDoValor = passo.includes(TURNO_DO_VALOR_NO_PASSO);
  if (valorEspera && !estado.briefing?.situacao_atual && texto.trim().length > 10 && !/quanto|pre[çc]o|valor/i.test(texto)) atualizacao.situacao_atual = { como_chegam: texto.slice(0, 300) };
  if (turnoDoValor && !estado.briefing?.projeto?.formato && !atualizacao.projeto?.formato) atualizacao.projeto = { ...(atualizacao.projeto || {}), formato: 'institucional' };
  if (turnoDoValor && passo.startsWith('Antes de tudo neste turno, chame desenhar_planta') && ferramentas.some(f => f.name === 'desenhar_planta')) chamadas.push({ id: id(), nome: 'desenhar_planta', entrada: plantaDoDuble(false) });
  if (Object.keys(atualizacao).length) chamadas.push({ id: id(), nome: 'atualizar_briefing', entrada: atualizacao });
  const b = { ...(estado.briefing || {}), ...atualizacao, projeto: { ...(estado.briefing?.projeto || {}), ...(atualizacao.projeto || {}) } };
  /* (Z1b) no Zap o pedido é preparar_pedido (com o nome do negócio e o que ele vende); no site, pedir_contato */
  const noZap = ferramentas.some(f => f.name === 'preparar_pedido');
  if (/^(sim|quero|pode|bora|vamos|gera|gerar)/i.test(texto.trim()) && estado.estimativa_mostrada) chamadas.push(noZap
    ? { id: id(), nome: 'preparar_pedido', entrada: { negocio: (b.negocio && b.negocio.nome) || 'Negócio de teste', vende: (b.negocio && (b.negocio.descricao || b.negocio.segmento)) || 'Serviços em geral' } }
    : { id: id(), nome: 'pedir_contato', entrada: {} });
  else if (!valorEspera && b.projeto?.formato && (b.negocio || atualizacao.negocio) && (b.objetivos || atualizacao.objetivos)) {
    const adicionais = {};
    /* a loja do zero só existe se a tabela ativa a traz (fora do automático); desde 2026-10-28 (dono) a Beyon Zero não a faz */
    const lojaNaTabela = !!ferramentas.find(f => f.name === 'estimar')?.input_schema?.properties?.adicionais?.properties?.loja_virtual;
    const lojaDoZero = (b.funcionalidades || []).includes('loja');
    if (lojaDoZero && lojaNaTabela) adicionais.loja_virtual = 1;
    /* como o Zero: só o extra que a ferramenta oferece (a tabela ativa) */
    const daTabela = k => !!ferramentas.find(f => f.name === 'estimar')?.input_schema?.properties?.adicionais?.properties?.[k];
    for (const k of ['agendamento', 'blog']) if ((b.funcionalidades || []).includes(k) && daTabela(k)) adicionais[k] = 1;
    /* sem o Atelier na tabela (v4, dono 2026-11-08), o pedido de site sob medida vira o institucional com o visual exclusivo, como o Zero faria */
    const esquema = ferramentas.find(f => f.name === 'estimar')?.input_schema?.properties;
    const semAtelier = b.projeto.formato === 'sob_medida' && Array.isArray(esquema?.formato?.enum) && !esquema.formato.enum.includes('sob_medida');
    if (semAtelier && esquema.adicionais?.properties?.visual_exclusivo) adicionais.visual_exclusivo = 1;
    const formato = semAtelier ? 'institucional' : b.projeto.formato;
    if (!lojaDoZero || lojaNaTabela) chamadas.push({ id: id(), nome: 'estimar', entrada: { formato, ...(b.projeto.paginas ? { paginas: b.projeto.paginas } : {}), adicionais } });
  }
  if (ferramentas.some(f => f.name === 'sugerir_solucao_ia') && /atendimento|responder (os )?clientes|whats(app)? cheio/i.test(texto)) chamadas.push({ id: id(), nome: 'sugerir_solucao_ia', entrada: { ideia: 'Atendente com IA no WhatsApp', motivo: 'Responder dúvidas comuns e agendar fora do horário' } });
  const leitura = gatilhoDeLeitura(mensagens);
  if (leitura && ferramentas.some(f => f.name === 'ler_caso')) chamadas.push({ id: id(), nome: 'ler_caso', entrada: leituraDoDuble(leitura[1].toLowerCase(), falasDoVisitante(mensagens)) });
  if (!chamadas.length) return resposta('Entendi. Pode me contar um pouco mais sobre o seu negócio e o que o site precisa fazer?');
  return resposta('', chamadas);
}

/* (mapa vivo 1b) a reação na prévia, sem IA de verdade: até 5 palavras longas do que a pessoa escreveu (6 letras ou mais), sem repetir, para o dono
   ver a linha chegar no celular. Só palavras, nunca a frase dela: "tenho", "quero" na boca da IA soariam como se ela fosse a pessoa (a trava de
   identidade descarta). A conferência de verdade (api/_vendas/reacao.mjs: fidelidade, preço, oferta, identidade) roda igual sobre ela */
export function reacaoSimulada(pedido) {
  const bruto = String(pedido?.mensagens?.[0]?.content || '').replace(/^<texto>|<\/texto>$/g, '');
  const palavras = [...new Set(bruto.match(/\p{L}{6,}/gu) || [])].slice(0, 5);
  const json = { anotacao: palavras.length ? '(simulada) ' + palavras.join(', ') : '', entendeu: palavras.length > 0 };
  /* (mapa vivo, Fase 3, PR 3a) com o mapa na tela, a simulada escolhe a peça só pelas "fotos" (galeria): dá para ver o esboço do servidor na prévia */
  if (!pedido?.esquema?.properties?.ajuste) return { json, custo_usd: 0 };
  return { json: { ...json, ajuste: /\bfotos?\b/i.test(bruto) ? { acao: 'entra', peca: 'galeria' } : { acao: 'nada', peca: '' } }, custo_usd: 0 };
}

export function criarSimulada({ geracao = gerarSimulado, extracao = null } = {}) {
  return {
    nome: 'simulada',
    async mensagem(pedido) {
      if (pedido.papel === 'conversa') return conversa(pedido);
      if (pedido.papel === 'atendente') return atendenteSimulado(pedido);
      if (pedido.papel === 'geracao' && geracao) return geracao(pedido);
      if (pedido.papel === 'extracao' && extracao) return extracao(pedido);
      if (pedido.papel === 'reacao') return reacaoSimulada(pedido);
      throw new Error('simulada: papel sem dublê: ' + pedido.papel);
    }
  };
}
