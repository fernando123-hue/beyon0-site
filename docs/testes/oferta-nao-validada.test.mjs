/* O QUE SAIU DA OFERTA ATÉ PASSAR NO TESTE NA PRÓPRIA BEYON (dono, 2026-12-03, "1" a "Escondo os 9 até validar?"; cofre:
   01 Empresa/Processos/validar-em-nos-antes-de-vender.md): Perfil no Google pronto, atendente de IA (3 planos), agendamento pelo
   site, blog, catálogo, outro idioma, mapa no pacote do institucional, entrega antes do prazo e "trocar textos e fotos sozinho".
   Esconder, não destruir: a v6 fica arquivada; devolver o item à tabela volta a ofertá-lo; pedidos e tabelas antigas seguem legíveis.
   node --test docs/testes/oferta-nao-validada.test.mjs */
/* os outros caminhos dos mesmos itens (revisão e decisões do dono de 03/12) */
import './oferta-caminhos.test.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semCartaoDoAtendente } from './cartao-atendente.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { estimar, validarRegras, validarFatores, valorDoPacoteCompleto } from '../../api/_vendas/precos.mjs';
import { catalogoPublico } from '../../api/_vendas/catalogo.mjs';
import { montarSistema, ferramentas, proximoPasso } from '../../api/_vendas/consultor.mjs';
import { classificar } from '../../api/_classificador/index.mjs';
import { montarPainel } from '../../api/_vendas/painel.mjs';
import { CHAVES_DO_MAPA, planoDoCaso } from '../../api/_vendas/mapa-padrao.mjs';
import { ATENDENTE_FIXO } from '../../api/_vendas/travas-promessa.mjs';

const require = createRequire(import.meta.url);
const MapaAjuste = require('../../js/mapa-ajuste.js');
const Cresce = require('../../js/planta-cresce.js');
const Escopo = require('../../js/orcamento-escopo-estado.js');

const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const json = f => JSON.parse(ler(f));
const V6 = json('docs/fase2/regras-v6-arquivada.json');
const V7 = json('docs/fase2/regras-rascunho-v1.json');
const copia = o => JSON.parse(JSON.stringify(o));
const semComentarios = h => h.replace(/<!--[\s\S]*?-->/g, '');
const FORA = ['perfil_google', 'agendamento', 'blog', 'catalogo', 'idioma', 'atendente_ia_essencial', 'atendente_ia_profissional', 'atendente_ia_avancado'];
const RAMOS = ['saude', 'beleza', 'servicos', 'alimentacao', 'comercio', 'educacao', 'associacao', 'outro'];

test('v7: é a v6 sem os itens não validados, sem a urgência e sem o mapa no pacote; nenhum preço do que fica mudou', () => {
  assert.deepEqual(validarRegras(V7), { ok: true });
  assert.deepEqual(validarRegras(V6), { ok: true }, 'a v6 arquivada segue legível');
  for (const k of FORA) { assert.ok(V6.adicionais[k], k + ': estava na v6'); assert.equal(V7.adicionais[k], undefined, k + ': saiu'); }
  assert.equal(V7.multiplicadores.urgencia, undefined);
  assert.deepEqual(V7.formatos.institucional.inclui, V6.formatos.institucional.inclui.map(t => (t === 'WhatsApp, formulário e mapa' ? 'WhatsApp e formulário' : t)));
  const sem = t => {
    const c = copia(t); delete c._status; delete c.multiplicadores.urgencia; for (const k of FORA) delete c.adicionais[k];
    c.formatos.institucional.inclui = [];
    return c;
  };
  assert.deepEqual(sem(V7), sem(V6), 'nada além do escondido mudou');
  assert.ok(V7._status.endsWith(V6._status), 'o histórico continua inteiro');
  assert.match(V7._status, /2026-12-03/);
});

test('v7: o motor recusa cada item escondido e a urgência; a v6 ainda os estima; o que fica custa o mesmo', () => {
  for (const k of FORA) {
    const e = estimar({ formato: 'institucional', adicionais: { [k]: 1 } }, V7);
    assert.ok(e.erros && e.valor_total === undefined, k + ': ' + JSON.stringify(e));
  }
  const u = estimar({ formato: 'landing_page', urgencia: true }, V7);
  assert.ok(u.erros && /antes do prazo/.test(u.erros.join(' ')) && u.valor_total === undefined, JSON.stringify(u));
  assert.ok(validarFatores({ formato: 'landing_page', urgencia: true }, V7).erros);
  assert.equal(estimar({ formato: 'landing_page', urgencia: false }, V7).valor_total, 2900);
  assert.ok(estimar({ formato: 'landing_page', urgencia: true }, V6).multiplicadores.urgencia, 'v6: segue estimando');
  for (const f of ['landing_page', 'institucional']) {
    const fatores = { formato: f, adicionais: { textos: 1, imagens: 1, interacao_leve: 1 } };
    assert.equal(estimar(fatores, V7).valor_total, estimar(fatores, V6).valor_total, f);
  }
  assert.equal(valorDoPacoteCompleto(V7), valorDoPacoteCompleto(V6));
  const quebrada = copia(V7); quebrada.multiplicadores.urgencia = { fator: 9 };
  assert.ok(validarRegras(quebrada).erros, 'urgência presente continua validada');
});

test('v7: a tela do orçamento não lista, não sugere nem mostra a urgência; devolver o item à tabela traz de volta', () => {
  for (const formato of ['landing_page', 'institucional']) for (const ramo of RAMOS) {
    const c = catalogoPublico(V7, { formato, ramo });
    const chaves = [...c.extras.principais, ...c.extras.mais].map(x => x.chave);
    for (const k of FORA) assert.ok(!chaves.includes(k) && !c.recomendados.includes(k), formato + '/' + ramo + ': ' + k);
    assert.equal(c.urgencia, null);
    for (const f of c.formatos) assert.doesNotMatch(f.inclui.join(' '), /\bmapa\b/i);
  }
  const voltou = copia(V7); voltou.adicionais.blog = V6.adicionais.blog;
  assert.ok(catalogoPublico(voltou, { formato: 'institucional', ramo: 'saude' }).extras.principais.some(x => x.chave === 'blog'));
  assert.doesNotMatch(linhaAindaNao(montarSistema(voltou)), /blog/i, 'o Zero volta a vender o blog');
  assert.match(montarSistema(voltou), /Blog ou área de notícias/);
});

const linhaAindaNao = s => s.split('\n').find(l => l.startsWith('A Beyon Zero ainda não oferece')) || '';

test('Zero com a v7: diz que ainda não oferece cada item, sem data, e não tem como orçar nem sugerir', () => {
  for (const canal of [undefined, 'zap']) {
    const s = montarSistema(V7, { canal });
    const linha = linhaAindaNao(s);
    for (const item of ['perfil no Google', 'atendente de IA', 'agendamento pelo site', 'blog', 'catálogo de produtos', 'outro idioma', 'mapa no site', 'entrega antes do prazo', 'trocar textos e fotos sozinho'])
      assert.ok(linha.includes(item), 'falta na lista do que ainda não oferece: ' + item + ' | ' + linha);
    assert.match(linha, /sem prometer data/);
    assert.match(linha, /não desenhe no mapa do caso/);
    assert.doesNotMatch(s, /em preparo|ainda não está pronto|prepara um atendente|entra a urgência|a urgência da tabela|Urgência só com|se formato, extras ou urgência|Perfil no Google \(adicional|leva o agendamento|catálogo de produtos é um adicional|sugerir_solucao_ia/i, 'sobrou oferta no prompt');
  }
  const f = ferramentas(V7, { planta: true, leitura: true });
  assert.ok(!f.some(x => x.name === 'sugerir_solucao_ia'));
  const estimarF = f.find(x => x.name === 'estimar');
  assert.equal(estimarF.input_schema.properties.urgencia, undefined);
  assert.doesNotMatch(estimarF.description, /urg[êe]ncia/i);
  for (const k of FORA) assert.equal(estimarF.input_schema.properties.adicionais.properties[k], undefined, k);
  assert.doesNotMatch(f.find(x => x.name === 'desenhar_planta').description, /agendamento/i);
});

test('Zero com a v7: quem quer vender online ouve a verdade sem o catálogo como saída', () => {
  const p = proximoPasso({ regras: V7, etapa: 'descoberta', estimativa: null, briefing: { negocio: { segmento: 'loja de roupas' }, objetivos: ['vender'], funcionalidades: ['loja'] } });
  assert.match(p, /não faz isso hoje/);
  assert.match(p, /WhatsApp para pedir/);
  assert.doesNotMatch(p, /cat[áa]logo|mostra os produtos/i);
});

test('tabela antiga (v6): o prompt e as ferramentas do Zero seguem como eram', () => {
  const s = montarSistema(V6);
  assert.equal(linhaAindaNao(s), '');
  for (const trecho of ['o atendente de IA, um chat dentro do site do cliente, ainda está em preparo', 'ou se entra a urgência', 'a urgência da tabela (sobe 30%)', 'leva o agendamento', 'Perfil no Google (adicional', 'sugerir_solucao_ia:'])
    assert.ok(s.includes(trecho), 'v6 perdeu: ' + trecho);
  assert.ok(ferramentas(V6).some(x => x.name === 'sugerir_solucao_ia'));
  assert.ok(ferramentas(V6).find(x => x.name === 'estimar').input_schema.properties.urgencia);
});

test('formulário sem Zero: com a v7, "agendamentos" não pré-marca um extra que não se vende', async () => {
  const respostas = { ramo: 'saude', objetivos: ['agendamentos'], material: 'tenho' };
  const entrada = t => ({ respostas, formatos: Object.keys(t.formatos), adicionais: Object.keys(t.adicionais) });
  const v7 = (await classificar('recomendar_pacote', entrada(V7))).dados;
  assert.deepEqual(v7.adicionais, {});
  assert.doesNotMatch(v7.motivo, /marcar o horário/);
  assert.ok(estimar({ formato: v7.formato, adicionais: v7.adicionais }, V7).valor_total);
  const v6 = (await classificar('recomendar_pacote', entrada(V6))).dados;
  assert.deepEqual(v6.adicionais, { agendamento: 1 });
  assert.match(ler('api/_vendas/fluxo.mjs'), /classificar\('recomendar_pacote', \{[^}]*adicionais: Object\.keys\(tabela\.adicionais/);
});

test('v7: o SQL de ativação arquiva a v6, grava a v7 e é o que o gerador monta hoje (Postgres de teste)', async () => {
  const { novoBanco, erroDe } = await import('./_banco.mjs');
  const { sqlDeAtivacao } = await import('../fase2/gerar-ativar-sql.mjs');
  const sql = ler('docs/fase2/regras-v7-ativar.sql');
  assert.equal(sql, sqlDeAtivacao(ler('docs/fase2/regras-rascunho-v1.json').trim(), 'aprovada pelo dono em 2026-12-03 (chat): 1, a pergunta Escondo os 9 ate validar (itens fora da oferta ate passar no teste na propria Beyon).'));
  const db = await novoBanco();
  const ORG = '99999999-0000-4000-8000-000000000097';
  await db.query("insert into app.organizacoes (id, slug, nome) values ($1, 'beyon-zero', 'Beyon Zero')", [ORG]);
  await db.query("insert into app.regras_comerciais (org_id, versao, status, regras, aprovada_em) values ($1, 6, 'ativa', $2::jsonb, now())", [ORG, JSON.stringify(V6)]);
  await db.exec(sql);
  assert.match((await erroDe(db.exec(sql)))?.msg || '', /já está ativa/);
  const linhas = (await db.query("select versao, status, regras -> 'adicionais' ? 'blog' as blog, regras from app.regras_comerciais order by versao")).rows;
  assert.deepEqual(linhas.map(l => [l.versao, l.status, l.blog]), [[6, 'arquivada', true], [7, 'ativa', false]]);
  assert.deepEqual(validarRegras(linhas[1].regras), { ok: true });
});

test('telas e desenhos: nada do escondido entra como parte do site; pedido antigo segue legível', () => {
  for (const texto of ['quero também um agendamento', 'coloca um catálogo', 'quero um blog', 'põe como chegar'])
    assert.equal(MapaAjuste.rotear(texto), null, texto);
  assert.deepEqual(MapaAjuste.rotear('pode tirar o agendamento'), { acao: 'sai', peca: 'agendamento' }, 'tirar continua valendo');
  assert.deepEqual(MapaAjuste.rotear('quero também um formulário'), { acao: 'entra', peca: 'formulario' });
  const quer = JSON.stringify(montarPainel({ funcionalidades: ['agendamento', 'blog', 'idioma', 'catalogo', 'mapa', 'ia', 'whatsapp'] }));
  assert.match(quer, /Quer: botão de WhatsApp/);
  assert.doesNotMatch(quer, /agendamento|blog|idioma|cat[áa]logo|mapa|atendente/i);
  const esboco = JSON.stringify(Cresce.derivar({ negocio: { segmento: 'clínica odontológica', descricao: 'dentista' }, objetivos: ['agendamentos'] }));
  assert.doesNotMatch(esboco, /horários livres|marca ali mesmo|entra na sua agenda/);
  for (const chave of CHAVES_DO_MAPA) {
    const plano = JSON.stringify(planoDoCaso(chave, { origens: ['instagram'] }));
    assert.doesNotMatch(plano, /horários? livres?|marca ali mesmo|Catálogo|escolhe um horário/i, chave);
  }
});

test('painel do escopo: sem urgência na tabela, a tela não fala dela', () => {
  assert.doesNotMatch(ler('js/orcamento-escopo-estado.js'), /acréscimo da tabela/);
  const E = { conversa: { etapa: 'descoberta', briefing: { funcionalidades: ['ia', 'agendamento', 'catalogo', 'blog', 'idioma', 'whatsapp'] } } };
  const dims = JSON.stringify(Escopo.estadoDoEscopo(E, null, {}).dims);
  assert.match(dims, /WhatsApp/);
  assert.doesNotMatch(dims, /Atendente de IA|Agendamento|Catálogo|Blog|Outro idioma/);
  assert.match(ler('orcamento.html'), /<label class="orc-check orc-extra" for="o-x-urgencia" id="o-x-urgencia-caixa" hidden>/);
  assert.match(ler('js/orcamento-perguntas.js'), /o-x-urgencia-caixa'\)\.hidden = !catalogo\.urgencia/);
});

test('a fala fixa sobre o atendente não promete que vem', () => {
  assert.doesNotMatch(ATENDENTE_FIXO, /em preparo|em breve|ainda vai/i);
  assert.match(ATENDENTE_FIXO, /^Ainda não oferecemos o atendente de IA/);
});

test('páginas: sem oferta do atendente (só o link e a linha do teste), sem como contratá-lo, e sem a pergunta do editor', () => {
  const home = semCartaoDoAtendente(semComentarios(ler('index.html'))).replace(/<p class="lead">Estamos preparando o teste de um atendente de IA[^<]*<\/p>/, '');   /* (dono, 03/12: visível como produto em teste) */
  assert.doesNotMatch(home.replace(/<a href="\/automacao">Atendente de IA<\/a>/g, ''), /atendente|chatbot|Seu site responde|atendimento automático|#servico-2/i);
  const sites = semComentarios(ler('sites.html'));
  assert.doesNotMatch(sites.replace(/<a href="\/automacao">Atendente de IA<\/a>/g, ''), /atendente|trocar textos e fotos|mudar um texto sozinho|Como chegar/i);
  assert.doesNotMatch(ler('js/peca-sites.js').match(/var NICHOS = \{[\s\S]*?\n  \};/)[0], /Agenda online|Catálogo|catálogo|Notícias|Como chegar/);
  assert.doesNotMatch(semComentarios(ler('404.html')).replace(/<li><a href="\/automacao">Atendente de IA<\/a>[^<]*ainda não está à venda\.<\/li>/, '').replace('o atendente de IA ou monte o seu site', ''), /atendente/i);
  for (const p of ['automacao.html', 'resumo.html']) {
    const h = semComentarios(ler(p));
    assert.match(h, /ainda não está à(&nbsp;| )venda/, p);
    assert.doesNotMatch(h, /Quero o atendente|mensalidade|data-plantao|application\/ld\+json|responde na hora|R\$/i, p);
    assert.match(h, /<meta name="robots" content="noindex/, p);
    assert.match(h, /href="\/orcamento"/, p);
  }
  assert.doesNotMatch(ler('sitemap.xml'), /automacao/);
});

test('pela API com a v7 ativa: saúde com "agendamentos" recebe preço sem o extra, sem catálogo escondido, e urgência de aba velha não entra', async () => {
  const { montarLocal } = await import('../banco-local.mjs');
  const { atender } = await import('../../api/vendas.mjs');
  const BASE = 'http://127.0.0.1:8899';
  const local = await montarLocal({ base: BASE, regras: 'regras-rascunho-v1.json' });
  const deps = { banco: local.rpc, visitantes: local.auth, ia: null, segredoFreio: 's'.repeat(32) };
  let token = null;
  const chamar = async (metodo, acao, corpo, query = '') => {
    const r = await atender(new Request(BASE + '/api/vendas?acao=' + acao + query, { method: metodo, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      headers: { 'x-forwarded-for': '198.51.100.77', ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } }), {}, metodo, deps);
    return { status: r.status, corpo: await r.json() };
  };
  const s0 = await chamar('POST', 'sessao', {});
  token = s0.corpo.token;
  const c = s0.corpo.conversa_id;
  const respostas = { ramo: 'saude', cidade: 'Goiânia', objetivos: ['agendamentos'], site_atual: 'instagram', material: 'tenho' };
  const s = await chamar('POST', 'simular', { conversa_id: c, respostas, urgencia: true });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.equal(s.corpo.estimativa.valor_total, 7900);
  assert.doesNotMatch(JSON.stringify(s.corpo), /agendamento online|"urgencia":true|mapa/i);
  const cat = await chamar('GET', 'catalogo', undefined, '&conversa=' + c + '&formato=institucional&ramo=saude');
  assert.equal(cat.corpo.urgencia, null);
  assert.doesNotMatch(JSON.stringify(cat.corpo.extras), /agendamento|perfil_google|blog|catalogo|idioma|atendente/);
  /* (B3) a aba velha com o extra marcado recebe o preço sem ele */
  const pedido = await chamar('POST', 'simular', { conversa_id: c, respostas, extras: { agendamento: 1 } });
  assert.equal(pedido.status, 200, JSON.stringify(pedido.corpo));
  assert.deepEqual([pedido.corpo.estimativa.valor_total, pedido.corpo.estimativa.itens], [7900, []]);
});
