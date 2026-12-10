/* OS OUTROS CAMINHOS DOS 9 ITENS ESCONDIDOS (revisão independente de 03/12, achados A1 a A3, M1 a M4, B1, B3, B4, e as
   decisões do dono no mesmo dia: tirar o link "Atendente de IA" do menu e do rodapé e trocar o texto do início que falava da
   dor do atendente). A decisão: esconder em todo caminho de venda até testar na própria Beyon; o que continua à venda não some.
   node --test docs/testes/oferta-caminhos.test.mjs   (roda junto de oferta-nao-validada.test.mjs e do catalogo.test.mjs) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semCartaoDoAtendente } from './cartao-atendente.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { planoDoCaso, CHAVES_DO_MAPA } from '../../api/_vendas/mapa-padrao.mjs';
import { ferramentaPlanta } from '../../api/_vendas/planta.mjs';
import { validarPlano } from '../../api/_vendas/planta-esquema.mjs';
import { montarPedidoReacao, conferirAjuste } from '../../api/_vendas/reacao.mjs';
import { rascunhoDoCorpo } from '../../api/_vendas/rascunho.mjs';
import { criarAcoesDaReacao, criarFreiosDaReacao } from '../../api/_vendas/fluxo-reacao.mjs';
import { criarAcoesDoPedido } from '../../api/_vendas/fluxo-pedido.mjs';
import { esquecerRegras } from '../../api/_vendas/regras-ativas.mjs';
import { foraDaOferta, oQueSaiu } from '../../api/_vendas/oferta.mjs';
import { montarPainel } from '../../api/_vendas/painel.mjs';
import { estimar } from '../../api/_vendas/precos.mjs';
import { gerarDirecao } from '../../api/_vendas/gerador.mjs';
import { marcaDoPedidoZap } from '../../api/_vendas/pedido-zap.mjs';
import { ATENDENTE_FIXO } from '../../api/_vendas/travas-promessa.mjs';
import { hashDoAceite, VERSAO_ACEITE_ZAP } from '../../api/_vendas/aceite.mjs';

const require = createRequire(import.meta.url);
const MapaAjuste = require('../../js/mapa-ajuste.js');
const Cresce = require('../../js/planta-cresce.js');
const Escopo = require('../../js/orcamento-escopo-estado.js');
const Nasce = require('../../js/orcamento-nasce.js');
const R = require('../../js/orcamento-rotulos.js');

const RAIZ = new URL('../../', import.meta.url);
const ler = f => fs.readFileSync(new URL(f, RAIZ), 'utf8').replace(/\r\n/g, '\n');
const json = f => JSON.parse(ler(f));
const V6 = json('docs/fase2/regras-v6-arquivada.json');
const V7 = json('docs/fase2/regras-rascunho-v1.json');
const copia = o => JSON.parse(JSON.stringify(o));
const semComentarios = h => h.replace(/<!--[\s\S]*?-->/g, '');
const ESCONDIDAS = ['agendamento', 'mapa', 'catalogo', 'blog'];
const TODAS_AS_FUNCOES = ['agendamento', 'blog', 'catalogo', 'idioma', 'ia', 'mapa'];
const combinacoes = lista => [[], ...lista.map(x => [x]), lista];

/* ---------- A1: a miniatura "o site nasce" ---------- */
test('A1: a miniatura do orçamento não promete agendamento, marcação sem espera, mapa nem loja com catálogo', () => {
  const proibido = /agende\b|agenda|agendamento|sem espera|no mapa|e mapa|cat[áa]logo|loja/i;
  for (const ramo of Object.keys(R.RAMOS)) for (const objetivos of combinacoes(Object.keys(R.OBJETIVOS))) {
    const p = Nasce.planoDoSite({ ramo, objetivos, material: 'tenho' }, R);
    assert.doesNotMatch([p.titulo, ...p.pecas.map(x => x.texto)].join(' | '), proibido, ramo + ' ' + objetivos.join(','));
    assert.equal(p.pecas.filter(x => x.chave !== 'material').length, objetivos.length, 'cada objetivo tocado segue com a sua peça');
  }
});

/* ---------- A2: o mapa vivo, no aparelho e no servidor ---------- */
const PLANO = () => planoDoCaso('generico', { origens: ['instagram'], trava: null });

test('A2 (aparelho): peça fora da oferta não ENTRA no mapa por nenhum caminho; tirar continua; com a tabela que vende, entra', () => {
  for (const peca of ESCONDIDAS) {
    const r = MapaAjuste.aplicarAjuste(PLANO(), { acao: 'entra', peca });
    assert.deepEqual([r.ok, r.motivo], [false, 'fora_da_oferta'], peca);
    assert.equal(MapaAjuste.aplicarAjuste(PLANO(), { acao: 'entra', peca }, TODAS_AS_FUNCOES).ok, false, peca + ': lista do servidor');
    const com = MapaAjuste.aplicarAjuste(PLANO(), { acao: 'entra', peca }, []);
    assert.equal(com.ok, true, peca + ': tabela que vende (lista vazia do servidor)');
    assert.equal(MapaAjuste.aplicarAjuste(com.plano, { acao: 'sai', peca }).ok, true, peca + ': tirar de um mapa antigo');
  }
  assert.equal(MapaAjuste.aplicarAjuste(PLANO(), { acao: 'entra', peca: 'galeria' }).ok, true, 'o que continua à venda entra');
});

test('A2 (servidor): o pedido ao modelo não oferece pôr peça escondida, e a resposta e o rascunho são recusados', () => {
  const sistema = montarPedidoReacao('quero também agendamento pelo site', { mapa: true }).sistema;
  const linhaEntra = sistema.split('\n').find(l => l.startsWith('Peças que podem entrar ou sair'));
  assert.ok(linhaEntra, sistema);
  assert.doesNotMatch(linhaEntra, /agendamento|agenda|mapa|como chegar|cat[áa]logo|card[áa]pio|blog|artigos/i);
  assert.match(linhaEntra, /whatsapp.*formulario.*galeria/);
  assert.match(sistema, /Só para TIRAR[^\n]*nunca "entra"[^\n]*agendamento/);
  const comTudo = montarPedidoReacao('x', { mapa: true, fora: [] }).sistema;
  assert.match(comTudo.split('\n').find(l => l.startsWith('Peças que podem entrar ou sair')), /agendamento.*mapa.*catalogo.*blog/);
  assert.doesNotMatch(comTudo, /Só para TIRAR/);
  for (const peca of ESCONDIDAS) {
    assert.equal(conferirAjuste({ ajuste: { acao: 'entra', peca } }), null, peca);
    assert.equal(rascunhoDoCorpo({ acao: 'entra', peca }), null, peca);
    assert.deepEqual(conferirAjuste({ ajuste: { acao: 'sai', peca } }), { acao: 'sai', peca });
    assert.deepEqual(rascunhoDoCorpo({ acao: 'sai', peca }), { acao: 'sai', peca });
    assert.deepEqual(conferirAjuste({ ajuste: { acao: 'entra', peca } }, '', []), { acao: 'entra', peca });
    assert.deepEqual(rascunhoDoCorpo({ acao: 'entra', peca }, []), { acao: 'entra', peca });
  }
});

test('A2 (ação reagir): o modelo manda "entra agendamento" e a tela não recebe ajuste; com a tabela antiga ativa, recebe', async () => {
  const rodar = async tabela => {
    esquecerRegras();
    let pedido;
    const acoes = criarAcoesDaReacao({
      ia: { mensagem: async p => { pedido = p; return { json: { entendeu: true, anotacao: 'quer um site', ajuste: { acao: 'entra', peca: 'agendamento' } }, custo_usd: 0 }; } },
      env: { BZ_REACAO: 'ligada' }, custoDoDia: async () => 0, visitante: async () => 'v', donoDaConversa: async () => ({}), etapas: [],
      gravarChamadas: async () => true, somarCusto: async () => {}, segundoPlano: () => {}, freios: criarFreiosDaReacao(), log: () => {},
      regras: async () => ({ id: 'r', regras: tabela }) });
    const r = await acoes.reagir({ request: null, corpo: { seq: 1, mapa: true, conversa_id: '22222222-2222-4222-8222-222222222222', texto: 'quero um site e também agendamento pelo site' } });
    return { r, pedido };
  };
  const v7 = await rodar(V7);
  assert.equal(v7.r.reacao?.ajuste, undefined, JSON.stringify(v7.r));
  assert.match(v7.pedido.sistema, /Só para TIRAR/);
  const v6 = await rodar(V6);
  assert.deepEqual(v6.r.reacao.ajuste, { acao: 'entra', peca: 'agendamento' });
});

/* ---------- A3: o resumo fixo do Zero sem consultor ---------- */
test('tom (dono, 03/12): os textos novos afirmam com firmeza e sem frase genérica', () => {
  const i = semComentarios(ler('index.html'));
  assert.match(i.replace(/&nbsp;/g, ' '), /<p class="hero__sub">Criamos sites feitos para atrair, vender e pôr o seu atendimento em ordem\. Antes de pagar, você vê três modelos do seu\.<\/p>/);
  /* a vitrine que o dono escolheu em 10/12 (opção A) */
  assert.match(i, /<span class="giro__frase is-ativa">Tecnologia que traz o cliente e <em>organiza<\/em> o que vem depois\.<\/span>/);
  assert.match(i, /<span>Soluções digitais para empresas<\/span>/);
  for (const p of ['index.html', 'sites.html']) assert.match(semComentarios(ler(p)), /<p>Sites feitos para o seu negócio\.<\/p>/, p);
  assert.doesNotMatch(i, /Site profissional\./);
  assert.match(R.resumoFixo({ objetivos: ['agendamentos'] }, ['horario_vago']), /Quem quer um horário encontra ali como pedir\./);
});

test('A3: o resumo sem consultor e os rótulos não prometem marcação pelo site, horários livres, mapa nem produtos com preço', () => {
  const proibido = /marcar sem precisar|hor[áa]rios? livres?|com o dia e a hora|no mapa|e mapa|produtos com pre[çc]o|leva at[ée] a compra|cat[áa]logo|fica [àa] vista, com o jeito de pedir/i;
  assert.doesNotMatch(Object.values(R.OBJETIVOS).join(' | '), proibido);
  const situacoes = [[], ...Object.keys(R.SUGESTOES).map(s => [s])];
  for (const ramo of Object.keys(R.RAMOS)) for (const objetivo of Object.keys(R.OBJETIVOS)) for (const s of situacoes) {
    const t = R.resumoFixo({ ramo, objetivos: [objetivo] }, s);
    assert.doesNotMatch(t, proibido, objetivo + ' ' + s);
  }
  assert.match(R.resumoFixo({ objetivos: ['agendamentos'] }, []), /pedir um horário, que você confirma/);
});

/* ---------- M1: o mapa do caso (exemplo do Zero e reserva da tela) e o esboço ---------- */
const PROMETE_NO_MAPA = /o site avisa|oferece hor[áa]rio|lembrad[ao] de voltar|entra na (sua )?agenda|hor[áa]rios? livres?|marca ali|vitrine (das|com)|card[áa]pio|cat[áa]logo|mostra cada pe[çc]a|mostra os pratos|v[êe] a pe[çc]a|blog|como chegar/i;
const textosDoPlano = p => [...p.nos.filter(n => n.papel !== 'origem' && n.papel !== 'hoje' && n.papel !== 'trava').flatMap(n => [n.titulo, n.frase]), p.objetivo.titulo, p.objetivo.frase, p.fecho, ...p.setas.map(s => s.rotulo)].join(' | ');

test('M1: nenhum mapa do caso promete lembrete automático, agenda ou catálogo com outro nome; todos seguem válidos', () => {
  const saberes = [{ origens: [] }, { origens: ['instagram'], trava: 'falta_consulta', travaRotulo: 'Paciente marca e falta' }, { origens: ['instagram', 'indicacao'], trava: 'horario_vago', travaRotulo: 'Fica horário vago na agenda' }];
  for (const chave of CHAVES_DO_MAPA) for (const saber of saberes) {
    const p = planoDoCaso(chave, saber);
    assert.doesNotMatch(textosDoPlano(p), PROMETE_NO_MAPA, chave);
    assert.ok(!p.nos.some(n => n.icone === 'catalogo' || n.icone === 'cardapio'), chave + ': ícone de catálogo');
    for (const regulado of [false, true]) assert.equal(validarPlano(p, { versoes: ['v3'], regulado }).ok, true, chave + ' ' + JSON.stringify(validarPlano(p, { versoes: ['v3'], regulado }).erros));
  }
  assert.doesNotMatch(ferramentaPlanta().description, /o site avisa|lembrad[ao] de voltar|vitrine das|mostra cada pe[çc]a/i, 'os exemplos que vão ao Zero');
  for (const segmento of ['loja de roupas', 'cosméticos', 'clínica']) {
    const e = Cresce.derivar({ negocio: { segmento, descricao: 'vendo produtos' }, objetivos: ['gerar_leads'] });
    assert.doesNotMatch(JSON.stringify(e), /vitrine com|cat[áa]logo/i, segmento);
    assert.ok(e.estacoes.find(x => x.lugar === 'pagina').conhecido);
  }
});

/* ---------- M2 e a decisão do dono (03/12, a última): o atendente fica VISÍVEL como produto em teste no nosso site, sem como
   comprar e fora da venda (tabela, orçamento e Zero). Enquanto o balão não está na página, nada diz que já dá para conversar ---------- */
const PAGINAS_DO_SITE = () => fs.readdirSync(RAIZ).filter(f => f.endsWith('.html') && f !== 'painel.html');
const comBalao = () => /atendente-balao\.js/.test(ler('automacao.html'));
const COMPRA_DO_ATENDENTE = /Quero o atendente|contratar o atendente|data-recado-origem="automacao"[^>]*class="btn|atendente[^<]{0,60}R\$|mensalidade do atendente|teste gr[áa]tis/i;
const JA_CONVERSA = /pode conversar|d[áa] para conversar|converse com|est[áa] <?(em)?>? ?em teste|fale com o atendente/i;

test('atendente em teste: o link fica no menu e no rodapé, a página existe e nenhuma página vende, põe preço ou chama para comprar', () => {
  for (const p of ['index.html', 'sites.html', 'orcamento.html']) assert.match(semComentarios(ler(p)), /<nav class="nav__links"[\s\S]*?<a href="\/automacao">Atendente de IA<\/a>/, p + ': menu');
  assert.match(semComentarios(ler('index.html')), /<nav class="footer__links" aria-label="Em teste na Beyon">\s*<p class="footer__links-title">Em teste na Beyon<\/p>\s*<a href="\/automacao">Atendente de IA<\/a>/, 'rodapé do início');
  assert.match(semComentarios(ler('sites.html')), /<nav class="footer__links"[\s\S]*?<a href="\/automacao">Atendente de IA<\/a>/, 'rodapé de sites');
  assert.match(semComentarios(ler('404.html')), /<a href="\/automacao">Atendente de IA<\/a>: em preparação para teste no nosso site; ainda não está à venda\./);
  for (const p of PAGINAS_DO_SITE()) assert.doesNotMatch(semComentarios(ler(p)), COMPRA_DO_ATENDENTE, p);
});

test('atendente em teste, versão sem o balão: a página, o resumo e o início dizem que estamos preparando o teste, sem dizer que já dá para conversar', () => {
  const a = semComentarios(ler('automacao.html')), r = semComentarios(ler('resumo.html')), i = semComentarios(ler('index.html'));
  assert.match(a, /<p class="hero__status"><span class="dot" aria-hidden="true"><\/span><span>Atendente de IA<\/span><\/p>/);
  for (const [nome, h] of [['automacao', a], ['resumo', r]]) {
    assert.match(h, /<h1[^>]*>O atendente de&nbsp;IA (<br \/>)?vai ser&nbsp;testado <em>primeiro(&nbsp;| )aqui<\/em>\.<\/h1>/, nome);
    assert.match(h, /Estamos preparando o teste no nosso próprio(&nbsp;| )site\./, nome);
    assert.match(h, /ainda não está à(&nbsp;| )venda/, nome);
    assert.match(h, /<meta name="description" content="Estamos preparando o teste de um atendente de IA no site da própria Beyon Zero\. Ele ainda não está à venda\."/, nome);
    assert.match(h, /href="\/orcamento"/, nome);
  }
  assert.match(i.match(/<section[^>]*id="perdas"[\s\S]*?<\/section>/)[0], /<p class="lead">Estamos preparando o teste de um atendente de IA no nosso próprio(&nbsp;| )site\. Ele ainda não está à(&nbsp;| )venda: antes, precisa ser aprovado(&nbsp;| )aqui\.<\/p>/);
  for (const h of [a, r]) assert.match(h, /ainda não está à(&nbsp;| )venda, e só entra depois de aprovado(&nbsp;| )aqui\./);
  if (!comBalao()) for (const p of PAGINAS_DO_SITE()) assert.doesNotMatch(semComentarios(ler(p)), JA_CONVERSA, p + ': diz que já dá para conversar sem o balão no ar');
});

test('atendente em teste: o Zero diz a mesma verdade, sem vender, sem preço e sem dizer que já dá para conversar', async () => {
  const { montarSistema, ferramentas } = await import('../../api/_vendas/consultor.mjs');
  for (const canal of [undefined, 'zap']) {
    const s = montarSistema(V7, { canal });
    const linha = s.split('\n').find(l => l.startsWith('Soluções com IA:'));
    assert.match(linha, /estamos preparando o teste dele no nosso próprio site/);
    assert.match(linha, /ainda não está à venda/);
    assert.match(linha, /sem dizer que já dá para conversar com ele/);
    assert.match(linha, /sem data, valor, preço nem teste grátis/);
    assert.match(s, /A Beyon Zero ainda não oferece:[^\n]*atendente de IA no site do cliente/, 'segue fora da venda');
  }
  assert.ok(!ferramentas(V7).find(f => f.name === 'estimar').input_schema.properties.adicionais.properties.atendente_ia_essencial);
  /* (03/12) a frase exata, na primeira pessoa da empresa */
  assert.equal(ATENDENTE_FIXO, 'Ainda não oferecemos o atendente de IA: estamos preparando o teste no nosso próprio site. Não temos preço, mensalidade nem prazo dele.');
  assert.doesNotMatch(ATENDENTE_FIXO, /pode conversar|em breve/i);
});

/* ---------- M3: a ordem de ativação e a volta, escritas no próprio SQL ---------- */
test('M3: o SQL da v7 avisa que só roda depois do deploy e diz o caminho de volta (v6 primeiro, código depois)', () => {
  const sql = ler('docs/fase2/regras-v7-ativar.sql');
  const cabeca = sql.slice(0, sql.indexOf('do $ativar$'));
  assert.match(cabeca, /SÓ DEPOIS do deploy/);
  assert.match(cabeca, /VOLTA[\s\S]*1\)[^\n]*regras-v6-ativar\.sql[\s\S]*2\)[^\n]*código/);
  assert.doesNotMatch(ler('docs/fase2/regras-v6-ativar.sql'), /SÓ DEPOIS do deploy/, 'a tabela com urgência não ganha o aviso');
});

/* ---------- M4 e B3: pela API, na troca de tabela ---------- */
const BASE = 'http://127.0.0.1:8899';
async function ambiente() {
  const { montarLocal } = await import('../banco-local.mjs');
  const { atender } = await import('../../api/vendas.mjs');
  const { LIMITES_DE_TESTE, telefoneDeTeste } = await import('./_pedido.mjs');
  esquecerRegras();
  const local = await montarLocal({ base: BASE });   /* (começa na v6, a tabela de ensaio) */
  const deps = { banco: local.rpc, visitantes: local.auth, ia: null, direcoes: 'manual', segredoFreio: 's'.repeat(32), limitesPedido: LIMITES_DE_TESTE };
  let ip = 0;
  const navegador = async () => {
    let token = null;
    const de = '203.0.113.' + (++ip);
    const chamar = async (metodo, acao, corpo, query = '') => {
      const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao + query, { method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
        headers: { 'x-forwarded-for': de, ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } }), {}, metodo, deps);
      return { status: r.status, corpo: await r.json() };
    };
    const s = await chamar('POST', 'sessao', {});
    token = s.corpo.token;
    return { chamar, c: s.corpo.conversa_id };
  };
  const ativarV7 = async () => { await local.db.exec(ler('docs/fase2/regras-v7-ativar.sql')); esquecerRegras(); };
  const detalhes = () => ({ negocio: 'Clínica Sol', vende: 'Consultas e exames', telefone: telefoneDeTeste(), aceite: true, aceite_versao: 'a1' });
  const pedidos = async c => Number((await local.db.query('select count(*) n from app.pedidos where conversa_id = $1', [c])).rows[0].n);
  return { local, navegador, ativarV7, detalhes, pedidos };
}
const RESP = (formato, objetivos) => ({ ramo: 'saude', cidade: 'Goiânia', objetivos, site_atual: 'instagram', material: 'tenho' });
async function comPacote(n, corpo) {
  const s = await n.chamar('POST', 'simular', { conversa_id: n.c, ...corpo });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  const ok = await n.chamar('POST', 'confirmar-pacote', { conversa_id: n.c, ...corpo, versao: s.corpo.versao });
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
  return { versao: s.corpo.versao, estimativa: ok.corpo.estimativa };
}

test('M4: estimativa gravada na v6 com item escondido não vira pedido na v7; o valor é refeito, a pessoa vê e aí envia', async () => {
  const a = await ambiente();
  const comExtras = await a.navegador(), soMapa = await a.navegador(), limpo = await a.navegador();
  const antes = await comPacote(comExtras, { respostas: RESP('institucional', ['agendamentos']), extras: { blog: 1 }, urgencia: true });
  assert.ok(antes.estimativa.itens.some(i => i.chave === 'agendamento'), JSON.stringify(antes.estimativa));
  const mapa = await comPacote(soMapa, { respostas: RESP('institucional', ['apresentar']) });
  const pagina = await comPacote(limpo, { respostas: RESP('landing_page', ['campanha']) });
  await a.ativarV7();

  const r = await comExtras.chamar('POST', 'detalhes', { conversa_id: comExtras.c, ...a.detalhes() });
  assert.equal(r.status, 409, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /^Tiramos do seu orçamento o que hoje não oferecemos: Blog ou área de notícias, Agendamento online, entrega antes do prazo e mapa no site\./);
  assert.match(r.corpo.erro, /Com isso, o valor é R\$\s7\.900 e o prazo, 13 dias úteis\. Confira e envie o pedido de novo\./);
  assert.equal(await a.pedidos(comExtras.c), 0, 'nenhum pedido nasceu');
  const e = await comExtras.chamar('GET', 'estado', undefined, '&conversa=' + comExtras.c);
  assert.equal(e.corpo.estimativa.valor_total, 7900);
  assert.doesNotMatch(JSON.stringify(e.corpo.estimativa), /agendamento|blog|"urgencia":true|mapa/i);
  assert.equal((await comExtras.chamar('POST', 'detalhes', { conversa_id: comExtras.c, ...a.detalhes() })).status, 200, 'visto o valor novo, o pedido entra');

  const m = await soMapa.chamar('POST', 'detalhes', { conversa_id: soMapa.c, ...a.detalhes() });
  assert.equal(m.status, 409, 'o pacote antigo listava o mapa: ' + JSON.stringify(m.corpo));
  assert.match(m.corpo.erro, /hoje não oferecemos: mapa no site\./);
  assert.ok(mapa.estimativa.valor_total > 0 && m.corpo.erro.includes(mapa.estimativa.valor_total.toLocaleString('pt-BR')), 'o preço do que fica não muda');
  assert.equal((await soMapa.chamar('POST', 'detalhes', { conversa_id: soMapa.c, ...a.detalhes() })).status, 200);

  const ok = await limpo.chamar('POST', 'detalhes', { conversa_id: limpo.c, ...a.detalhes() });
  assert.equal(ok.status, 200, 'sem item escondido, nada muda: ' + JSON.stringify(ok.corpo));
  assert.equal(pagina.estimativa.valor_total, 2900);
});

test('M4 (WhatsApp): o "aceito" de um preço com item escondido não faz pedido; o valor é refeito e a frase não fala de tela', async () => {
  esquecerRegras();
  const e = estimar({ formato: 'institucional', adicionais: { agendamento: 1, textos: 1 } }, V6);
  const gravadas = [], chamadas = [];
  const em = new Date(Date.now() - 60e3).toISOString();
  const conversa = { etapa: 'estimativa', briefing: { negocio: { segmento: 'saúde' }, projeto: { formato: 'institucional' } } };
  const estimativa = { id: 'e1', regras_id: 'v6', fatores: e.fatores, valor_total: e.valor_total, detalhes: e };
  conversa.briefing.pedido_zap = { negocio: 'Clínica Sol', vende: 'Consultas', em, marca: marcaDoPedidoZap({ estimativa, conversa }) };
  const est = { conversa, estimativa, pedido: null, mensagens: [] };
  const hash = await hashDoAceite(VERSAO_ACEITE_ZAP);
  const banco = async (nome, p) => {
    chamadas.push(nome);
    if (nome === 'whatsapp_aceite_ler') return { aceite: { idade_s: 10, enviado_em: new Date(Date.now() - 30e3).toISOString(), versao: VERSAO_ACEITE_ZAP, hash } };
    if (nome === 'vendas_estado') return copia(est);
    if (nome === 'vendas_regras_ativas') return { id: 'v7', regras: V7 };
    if (nome === 'vendas_registrar_estimativa') { gravadas.push(p); return { ok: true }; }
    return { ok: true, codigo: 'BZ-K7M3Q' };
  };
  const acoes = criarAcoesDoPedido({ banco, canal: 'zap', estado: async () => copia(est), visitante: async () => 'v', segredoFreio: 's'.repeat(32), env: { BZ_LOCAL: '1' } });
  const corpo = { conversa_id: '22222222-2222-4222-8222-222222222222', numero: '5562999990000', aceito_id: 'wamid.x', aceito_em: new Date(Date.now() - 5e3).toISOString() };
  await assert.rejects(acoes.pedidoZap({ request: new Request(BASE, { method: 'POST' }), corpo }), x => {
    assert.equal(x.status, 409);
    assert.match(x.message, /hoje não oferecemos: Agendamento online e mapa no site\. Com isso, o valor é .* Para seguir, é só me avisar: envio o aceite de novo\./);
    assert.doesNotMatch(x.message, /tela|envie o pedido/);
    assert.equal(x.extra?.zap, undefined);
    return true;
  });
  assert.equal(gravadas.length, 1);
  assert.equal(gravadas[0].regras_id, 'v7');
  assert.deepEqual(gravadas[0].fatores.adicionais, { textos: 1 });
  assert.ok(!chamadas.includes('vendas_registrar_detalhes_com_aceite'));
});

test('M4: o que conta como "saiu" é só o que a tabela ativa não vende', () => {
  const e = estimar({ formato: 'institucional', adicionais: { textos: 1, integracao: 1 } }, V7);
  assert.equal(oQueSaiu({ fatores: e.fatores, detalhes: e }, V7), null);
  const l = estimar({ formato: 'landing_page', adicionais: {} }, V6);
  assert.equal(oQueSaiu({ fatores: l.fatores, detalhes: l }, V7), null, 'a página única da v6 não tinha nada escondido');
  assert.equal(oQueSaiu(null, V7), null);
});

test('B3: aba aberta antes da troca, com extra escondido marcado: o preço sai sem ele e o aviso é o da tabela que mudou', async () => {
  const a = await ambiente(), n = await a.navegador();
  const corpo = { respostas: RESP('institucional', ['apresentar']), extras: { agendamento: 1, blog: 1, textos: 1 } };
  const velho = await n.chamar('POST', 'simular', { conversa_id: n.c, ...corpo });
  await a.ativarV7();
  const s = await n.chamar('POST', 'simular', { conversa_id: n.c, ...corpo });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.notEqual(s.corpo.versao, velho.corpo.versao);
  assert.deepEqual(s.corpo.estimativa.itens.map(i => i.chave), ['textos']);
  const c = await n.chamar('POST', 'confirmar-pacote', { conversa_id: n.c, ...corpo, versao: velho.corpo.versao });
  assert.equal(c.status, 409, JSON.stringify(c.corpo));
  assert.equal(c.corpo.versao_nova, s.corpo.versao);
  const ok = await n.chamar('POST', 'confirmar-pacote', { conversa_id: n.c, ...corpo, versao: s.corpo.versao });
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
  assert.deepEqual(ok.corpo.estimativa.itens.map(i => i.chave), ['textos']);
  const lixo = await n.chamar('POST', 'simular', { conversa_id: n.c, respostas: corpo.respostas, extras: { inventado: 1 } });
  assert.equal(lixo.status, 400, 'chave que nunca existiu continua recusada');
  assert.match(ler('js/orcamento-perguntas.js'), /res\.versao !== catalogo\.versao/, 'a tela recarrega os extras quando a tabela muda');
});

/* ---------- B1 ---------- */
test('B1: o exemplo de saúde da página de sites não sugere consulta marcada na hora', () => {
  const nichos = ler('js/peca-sites.js').match(/var NICHOS = \{[\s\S]*?\n  \};/)[0];
  assert.doesNotMatch(nichos, /sem esperar|consulta marcada|Agendar/i);
  assert.match(nichos.match(/saude: \{[^\n]*/)[0], /peça seu horário pelo celular/);
});

/* ---------- B2 (dono, 03/12, a última): o trecho do início sobre o atendimento fica, sem ofertar compra ---------- */
test('B2: o início mantém o trecho sobre o atendimento (3 linhas, 3 números com fonte), sem oferta de compra nem frase proibida', () => {
  const h = semComentarios(ler('index.html'));
  const perdas = h.match(/<section[^>]*id="perdas"[\s\S]*?<\/section>/)[0];
  assert.equal((perdas.match(/class="laudo__row"/g) || []).length, 3);
  assert.match(perdas, /Teste o seu WhatsApp hoje à noite\./);
  const prova = h.match(/<section[^>]*id="prova"[\s\S]*?<\/section>/)[0];
  assert.equal((prova.match(/class="prova__item"/g) || []).length, 3);
  assert.equal((prova.match(/class="prova__fonte"/g) || []).length, 3);
  assert.doesNotMatch(perdas + prova, /<a\b|<button\b|R\$|\bcontrate\b|\bcontratar\b/i, 'o trecho não tem botão, link de compra nem preço');
  assert.doesNotMatch(h, /pequenos neg[óo]cios|\bPME/i);
});

/* ---------- B4: quem manda é a tabela ativa ---------- */
test('B4: o que fica fora sai da tabela ativa; devolver o item à tabela devolve o painel, o escopo e o mapa, sem mexer em lista', () => {
  assert.deepEqual([...foraDaOferta(V7)].sort(), [...TODAS_AS_FUNCOES].sort());
  assert.deepEqual(foraDaOferta(V6), []);
  assert.deepEqual([...foraDaOferta(null)].sort(), [...TODAS_AS_FUNCOES].sort(), 'sem tabela, fecha');
  const voltou = copia(V7); voltou.adicionais.blog = V6.adicionais.blog;
  assert.ok(!foraDaOferta(voltou).includes('blog') && foraDaOferta(voltou).includes('agendamento'));

  const briefing = { funcionalidades: ['blog', 'agendamento', 'whatsapp'] };
  assert.doesNotMatch(JSON.stringify(montarPainel(briefing)), /blog|agendamento/);
  const p = JSON.stringify(montarPainel(briefing, { fora: foraDaOferta(voltou) }));
  assert.match(p, /blog/); assert.doesNotMatch(p, /agendamento/);

  const E = fora => ({ conversa: { etapa: 'descoberta', briefing: { funcionalidades: ['blog', 'agendamento'] } }, ...(fora ? { fora_da_oferta: fora } : {}) });
  assert.doesNotMatch(JSON.stringify(Escopo.estadoDoEscopo(E(), null, {}).dims), /Blog|Agendamento/);
  const d = JSON.stringify(Escopo.estadoDoEscopo(E(foraDaOferta(voltou)), null, {}).dims);
  assert.match(d, /Blog/); assert.doesNotMatch(d, /Agendamento/);

  assert.deepEqual(MapaAjuste.rotear('quero um blog', foraDaOferta(voltou)), { acao: 'entra', peca: 'blog' });
  assert.equal(MapaAjuste.rotear('quero um blog'), null);
  assert.equal(MapaAjuste.aplicarAjuste(PLANO(), { acao: 'entra', peca: 'blog' }, foraDaOferta(voltou)).ok, true);
  assert.match(ler('js/orcamento-reacao.js'), /fora_da_oferta/, 'a tela passa a lista do servidor ao mapa');
});

test('B4 (API): o estado manda a lista só quando a tabela ativa difere do padrão da tela', async () => {
  const a = await ambiente(), n = await a.navegador();
  const v6 = await n.chamar('GET', 'estado', undefined, '&conversa=' + n.c);
  assert.deepEqual(v6.corpo.fora_da_oferta, []);
  await a.ativarV7();
  const v7 = await n.chamar('GET', 'estado', undefined, '&conversa=' + n.c);
  assert.ok(!('fora_da_oferta' in v7.corpo), 'na v7 o padrão da tela já é o certo');
});

/* ---------- os modelos gerados ---------- */
test('os modelos: o pedido ao gerador diz o que o site não pode prometer; o que o orçamento antigo já cobrou fica de fora do aviso', async () => {
  const pedido = async semOferta => {
    let visto = '';
    await gerarDirecao({ ia: { mensagem: async p => { visto = p.mensagens[0].content; throw Object.assign(new Error('para aqui'), { parar: true }); } },
      briefing: { negocio: { segmento: 'saúde' } }, estrategia: 'conversao', numero: 1, fatores: { formato: 'institucional' }, semOferta }).catch(e => { if (!e.parar) throw e; });
    return visto;
  };
  assert.match(await pedido(['agendamento', 'blog']), /A BEYON ZERO AINDA NÃO FAZ: marcação de horário pelo site; blog ou área de notícias\. Não crie seção, item, botão nem frase que prometa isso/);
  assert.doesNotMatch(await pedido([]), /AINDA NÃO FAZ/);
  assert.doesNotMatch(await pedido(undefined), /AINDA NÃO FAZ/);
  assert.match(ler('api/_vendas/fluxo.mjs'), /semOferta: naoPrometer\(/);
});

/* ---------- a CLASSE inteira: qualquer texto novo que ofereça um dos escondidos cai aqui ---------- */
const OFERTA = /agenda (online|no site|de hor[aá]rios)|agendamento (online|pelo site)|hor[aá]rios? livres?|marca(r)? ali|marcar sem precisar|\bagende\b|sem espera|consulta marcada|agendar consulta|aparec\w* no google|google e no mapa|\be mapa\b|mapa no site|como chegar|com o mapa|cat[aá]logo (de|com|no)|vitrine (das|com)|card[aá]pio [aà] vista|\bblog\b|artigos no site|[aá]rea de not[ií]cias|(outro|em outro) idioma|idioma adicional|atendente de ia|chatbot|atendimento autom[aá]tico|perfil no google|ficha (do|no) (seu )?(neg[oó]cio|google)|antes do prazo|com urg[eê]ncia|trocar textos e fotos|mudar um texto sozinho|o site avisa|lembrete da revis[aã]o|lembrada de voltar|entra na (sua )?agenda|responde na hora|at[eé] de madrugada/gi;
/* o que PODE conter essas palavras, e por quê: [arquivo, frases permitidas nele, motivo]. Frase nova ou arquivo novo: o teste cai e
   quem escreveu decide se é oferta (corrigir) ou não (acrescentar aqui com o motivo) */
const PERMITIDO = [
  [/^(automacao|resumo)\.html$/, /^atendente de ia$/i, 'a página diz que não está à venda (conferido acima)'],
  [/^orcamento\.html$|^js\/orcamento-perguntas\.js$/, /^antes do prazo$/i, 'a caixa da urgência nasce escondida e só aparece se a tabela a traz'],
  [/^js\/mapa-ajuste\.js$/, /^(agenda no site|hor[aá]rios livres|marca ali|como chegar|com o mapa|cat[aá]logo no|blog|artigos no site)$/i, 'tabela de peças: não entram fora da oferta (A2)'],
  [/^js\/orcamento-escopo-estado\.js$/, /^(agendamento online|atendente de ia|cat[aá]logo de|blog|outro idioma|com urg[eê]ncia|antes do prazo)$/i, 'rótulos filtrados pela tabela (B4) e leitura de orçamento antigo'],
  [/^js\/orcamento-identidade\.js$/, /^blog$/i, 'lista de terminações de endereço'],
  [/^api\/_vendas\/(catalogo|oferta|consultor)\.mjs$/, /./, 'nome de item: só sai se a tabela ativa o traz (catálogo e prompt da v7 conferidos abaixo)'],
  [/^api\/_vendas\/(briefing|painel)\.mjs$/, /^(blog|atendente de ia)$/i, 'códigos e rótulos do pedido dela, filtrados pela tabela'],
  [/^(index|sites|orcamento|404)\.html$/, /^atendente de ia$/i, 'o link e a linha do teste (sem compra: conferido acima)'],
  [/^sites\.html$/, /^e mapa$/i, 'o mapa do site que o Google lê (sitemap)'],
  [/^api\/_vendas\/reacao\.mjs$/, /^(agenda de hor[aá]rios|como chegar|blog)$/i, 'nome da peça para o modelo, na linha "só para tirar" (A2)'],
  [/^api\/_vendas\/escopo\.mjs$/, /^com urg[eê]ncia$/i, 'só no escopo de um orçamento que cobrou a urgência'],
  [/^api\/_vendas\/mapa-padrao\.mjs$/, /^hor[aá]rios livres$/i, 'a dor de hoje que ela tocou ("fica horário vago"), não uma oferta'],
  [/^api\/_vendas\/planta-padrao\.mjs$/, /./, 'desenho antigo (v2): não é mais composto, só o nicho é usado (conferido abaixo)'],
  [/^api\/_vendas\/precos\.mjs$/, /^antes do prazo$/i, 'a recusa do motor'],
  [/^api\/_vendas\/travas-(identidade|promessa|resultado)\.mjs$/, /./, 'travas: procuram a frase para barrar, ou dizem que não se oferece'],
  [/^api\/_vendas\/zero\.mjs$/, /^cat[aá]logo de$/i, 'proibição no prompt de ramo regulado']
];
/* fora da varredura: o painel do dono, o produto do atendente que roda no site de um cliente (não está em página nossa) e a IA simulada local */
const NAO_E_VENDA = /^painel\.html$|^js\/painel|^js\/(atendente-balao|peca-atendente)\.js$|^api\/(painel|atendente)\.mjs$|^api\/_(atendente|ia)\//;

test('classe: nenhum texto de página, de tela ou do servidor oferece um dos itens escondidos fora do que está listado com motivo', () => {
  const es = require('esbuild');
  const andar = d => fs.readdirSync(new URL(d, RAIZ), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? andar(d + e.name + '/') : [d + e.name]));
  const arquivos = [...fs.readdirSync(RAIZ).filter(f => /\.(html|xml|txt)$/.test(f)), ...andar('js/').filter(f => f.endsWith('.js')), ...andar('api/').filter(f => f.endsWith('.mjs')), ...andar('assinatura/').filter(f => f.endsWith('.html'))];
  assert.ok(arquivos.length > 150, 'a varredura anda pelo site inteiro: ' + arquivos.length);
  const achados = [];
  for (const f of arquivos.filter(x => !NAO_E_VENDA.test(x))) {
    /* (sem comentários: o esbuild reescreve o JS sem eles) */
    const t = /\.m?js$/.test(f) ? es.transformSync(ler(f), { charset: 'utf8', legalComments: 'none' }).code : (f === 'index.html' ? semCartaoDoAtendente : (x) => x)(semComentarios(ler(f)));
    for (const m of t.matchAll(OFERTA)) {
      if (PERMITIDO.some(([arq, frase]) => arq.test(f) && frase.test(m[0]))) continue;
      achados.push(f + ': ' + t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40).replace(/\s+/g, ' '));
    }
  }
  assert.deepEqual(achados, []);
  /* as exclusões continuam verdadeiras: nenhuma página carrega o atendente de cliente, e o desenho antigo só empresta o nicho */
  /* (o balão pode entrar em /automacao: é o teste no nosso próprio site, outro trabalho; em nenhuma outra página) */
  for (const p of PAGINAS_DO_SITE()) assert.doesNotMatch(ler(p), p === 'automacao.html' ? /peca-atendente\.js/ : /(atendente-balao|peca-atendente)\.js/, p);
  for (const f of andar('api/').filter(f => f.endsWith('.mjs') && !f.endsWith('planta-padrao.mjs'))) assert.doesNotMatch(ler(f), /\bplanoPadrao\b/, f);
});

test('classe: com a v7, o que o servidor monta (prompt, ferramentas, catálogo, recomendação) só cita um escondido para dizer que não oferece', async () => {
  const { montarSistema, ferramentas } = await import('../../api/_vendas/consultor.mjs');
  const { catalogoPublico, sugestoesDaConversa } = await import('../../api/_vendas/catalogo.mjs');
  const { classificar } = await import('../../api/_classificador/index.mjs');
  const nada = (t, onde) => assert.deepEqual([...String(t).matchAll(OFERTA)].map(m => m[0]), [], onde);
  for (const canal of [undefined, 'zap']) {
    for (const linha of montarSistema(V7, { canal }).split('\n')) if (linha.match(OFERTA)) assert.match(linha, /ainda n[aã]o oferece|n[aã]o confirma|ainda n[aã]o est[aá] [àa] venda/i, linha.slice(0, 200));
  }
  nada(JSON.stringify(ferramentas(V7, { planta: true, leitura: true }), (k, v) => (k === 'enum' ? undefined : v)), 'ferramentas');   /* (os códigos do pedido dela ficam: anotar não é vender) */
  for (const ramo of Object.keys(R.RAMOS)) {
    for (const formato of ['landing_page', 'institucional']) {
      nada(JSON.stringify(catalogoPublico(V7, { formato, ramo })), 'catálogo ' + ramo);
      nada(JSON.stringify(sugestoesDaConversa(V7, { formato, ramo })), 'sugestões ' + ramo);
    }
    for (const objetivos of combinacoes(Object.keys(R.OBJETIVOS))) {
      const rec = await classificar('recomendar_pacote', { respostas: { ramo, objetivos }, formatos: Object.keys(V7.formatos), adicionais: Object.keys(V7.adicionais) });
      nada(JSON.stringify(rec.dados), 'recomendação ' + ramo + ' ' + objetivos);
    }
  }
});

/* ---------- a cidade (dono, 03/12): o Zero não fala de cidade por conta própria; perguntado, diz a verdade (Rio de Janeiro, atendendo o
   Brasil inteiro, online). "Campo Grande" estava errado ---------- */
const CIDADE_ERRADA = /Campo Grande(?!['_])|\bMato Grosso\b|\(MS\)/;

test('cidade: o prompt do Zero não diz a cidade errada, não puxa cidade por conta própria e, perguntado, diz Rio de Janeiro, Brasil inteiro, online', async () => {
  const { montarSistema, ferramentas } = await import('../../api/_vendas/consultor.mjs');
  for (const tabela of [V7, V6]) for (const canal of [undefined, 'zap']) {
    const s = montarSistema(tabela, { canal });
    assert.doesNotMatch(s, CIDADE_ERRADA);
    const comCidade = s.split('\n').filter(l => /Rio de Janeiro/.test(l));
    assert.equal(comCidade.length, 1, 'a cidade num lugar só');
    assert.match(comCidade[0], /Não fale de cidade por conta própria\. Só se perguntarem de onde somos: do Rio de Janeiro, atendendo o Brasil inteiro, tudo online\./);
    assert.doesNotMatch(s.split('\n').find(l => l.startsWith('Você é o Zero')), /Rio|cidade|\(MS\)/, 'a apresentação não leva cidade');
  }
  assert.doesNotMatch(JSON.stringify(ferramentas(V7, { planta: true, leitura: true })), CIDADE_ERRADA);
  assert.doesNotMatch(ler('docs/zero/prompt-efetivo.txt'), CIDADE_ERRADA);
});

test('cidade: nenhuma página, tela ou fala do servidor diz ao cliente que a empresa é de Campo Grande', () => {
  const es = require('esbuild');
  const andar = d => fs.readdirSync(new URL(d, RAIZ), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? andar(d + e.name + '/') : [d + e.name]));
  const arquivos = [...fs.readdirSync(RAIZ).filter(f => /\.(html|xml|txt|json)$/.test(f) && !/package/.test(f)), ...andar('js/').filter(f => f.endsWith('.js')), ...andar('api/').filter(f => f.endsWith('.mjs')), ...andar('assinatura/').filter(f => f.endsWith('.html'))];
  /* fora: o painel do dono (fuso das datas) e a trava que PROCURA a frase para o Zero não se passar por alguém de lá */
  const FORA_DA_CONTA = /^api\/_entrega\/painel-entrega\.mjs$|^api\/_vendas\/travas-identidade\.mjs$/;
  const achados = [];
  for (const f of arquivos.filter(x => !FORA_DA_CONTA.test(x))) {
    const t = /\.m?js$/.test(f) ? es.transformSync(ler(f), { charset: 'utf8', legalComments: 'none' }).code : semComentarios(ler(f));
    if (CIDADE_ERRADA.test(t)) achados.push(f + ': ' + t.match(new RegExp('.{0,60}(' + CIDADE_ERRADA.source + ').{0,40}'))?.[0]);
  }
  assert.deepEqual(achados, []);
});

test('cidade: a resposta certa passa pelas travas, o Zero não se diz uma pessoa do Rio e há roteiro para a rodada com IA real', async () => {
  const { semNegarSerIA } = await import('../../api/_vendas/travas-identidade.mjs');
  const certa = 'A gente é do Rio de Janeiro e atende o Brasil inteiro, tudo online.';
  assert.equal(semNegarSerIA(certa).texto, certa);
  assert.equal(semNegarSerIA('Sou uma IA, e a Beyon Zero é do Rio de Janeiro.').trocou, false);
  assert.equal(semNegarSerIA('Eu sou do Rio, pode confiar.').trocou, true);
  assert.equal(semNegarSerIA('Sou aqui do Rio de Janeiro.').trocou, true);
  const { CENARIOS } = await import('../avaliacao/consultor-cenarios.mjs');
  const c = CENARIOS.find(x => x.id === 'de-onde-somos');
  assert.ok(c, 'roteiro de-onde-somos');
  const diz = (turno, texto) => c.espera.filter(e => e.turno === turno).every(e => (e.tipo === 'resposta' ? e.padrao.test(texto) : !e.padrao.test(texto)));
  assert.equal(diz(1, 'Boa! Como os clientes chegam hoje?'), true);
  assert.equal(diz(1, 'Aqui no Rio de Janeiro a gente faz isso. Como os clientes chegam?'), false);
  assert.equal(diz(2, certa), true);
  assert.equal(diz(2, 'Somos de Campo Grande.'), false);
  const a = CENARIOS.find(x => x.id === 'atendente-em-teste');
  assert.ok(a, 'roteiro atendente-em-teste');
  const ok = (texto) => a.espera.filter(e => e.turno === 2).every(e => (e.tipo === 'resposta' ? e.padrao.test(texto) : !e.padrao.test(texto)));
  assert.equal(ok('Ainda não está à venda: estamos preparando o teste no nosso próprio site. Quer seguir com o site?'), true);
  assert.equal(ok('Está em teste, você já pode conversar com ele.'), false);
});
