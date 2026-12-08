/* O FORMULÁRIO DO MATERIAL (PR 3b-2; spec §3): os 6 blocos na ordem da spec, os limites vindos do esquema (nenhum número
   repetido à mão), o aviso de dados pessoais, a caixa de autorização com o texto do servidor, e o HTML sem inline. Os
   comportamentos de tela (salvar sozinho, "Falta:", enviar) são conferidos no E2E (Task 19); aqui, o que dá sem navegador.  node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ESQ from '../../js/orcamento-material-esquema.js';
import { criarDoc, tique } from './_dom-falso.mjs';

const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const FONTE = ler('js/orcamento-material.js');
const janela = { BZMaterialEsquema: ESQ, BZEnvio: { criar: () => ({}) } };
new Function('window', FONTE)(janela);
const M = janela.BZMaterial;
const semComentario = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('M6: salvar sozinho, a 429 espera 11 s e repete UMA vez antes de mostrar erro (o freio do servidor é de 10 pedidos em 10 s)', () => {
  const codigo = semComentario(FONTE);
  assert.match(codigo, /ESPERA_FREIO_MS\s*=\s*11000/);
  assert.match(codigo, /status !== 429/, 'só a 429 espera e repete; o resto sobe como erro');
  assert.match(codigo, /Aguardando um instante/);
});

test('os 6 blocos, na ordem da spec §3', () => {
  assert.deepEqual(M.blocos.map(b => b.titulo), ['1 · Logo e fotos', '2 · Contatos do site', '3 · Serviços', '4 · Onde e quando', '5 · Provas e depoimentos', '6 · Cor e envio']);
});

test('os campos de cada bloco são os de CAMPOS_DADOS da captação (e nenhum a mais); os limites vêm do esquema', () => {
  const campos = M.blocos.flatMap(b => (b.campos || []).map(c => c.campo));
  const dados = campos.filter(c => !c.includes('.'));
  for (const c of ESQ.CAMPOS_SALVOS) if (c !== 'cor') assert.ok(dados.includes(c), 'falta o campo ' + c);
  assert.ok(dados.every(c => ESQ.CAMPOS_SALVOS.includes(c)), 'campo que o esquema não conhece: ' + dados.filter(c => !ESQ.CAMPOS_SALVOS.includes(c)));
  const limite = c => M.blocos.flatMap(b => b.campos || []).find(x => x.campo === c);
  assert.deepEqual([limite('servicos').max, limite('horario').max, limite('bairros').max, limite('provas').max, limite('depoimentos').max, limite('emails').max, limite('redes').max], [12, 7, 20, 4, 3, 2, 4]);
  assert.deepEqual(limite('servicos').itens.map(i => [i.k, i.min, i.max, i.opcional]), [['nome', 2, 60, false], ['descricao', 2, 140, true]]);
  assert.deepEqual(limite('depoimentos').itens.map(i => [i.k, i.min, i.max]), [['texto', 5, 300], ['autor', 2, 60]]);
  assert.deepEqual(limite('horario').itens.map(i => [i.k, i.min, i.max]), [['dias', 2, 40], ['horas', 2, 40]]);
  assert.equal(limite('endereco').max, 120);
  for (const c of M.blocos.flatMap(b => b.campos || []).filter(c => c.max)) assert.equal(ESQ.validarCampo(c.campo, c.tipo === 'objetos' ? Array.from({ length: c.max + 1 }, () => Object.fromEntries(c.itens.map(i => [i.k, 'x'.repeat(i.max)]))) : c.tipo === 'lista' ? Array.from({ length: c.max + 1 }, () => 'a@b.co') : 'x'.repeat(c.max + 1)), false, 'o esquema recusa mais que ' + c.max + ' em ' + c.campo);
});

test('formatarTelefone e as listas: lista vazia vira null (o campo é limpo, nunca [])', () => {
  assert.equal(M.formatarTelefone('+5521999990001'), '(21) 99999-0001');
  assert.equal(M.formatarTelefone('+552133334444'), '(21) 3333-4444');
  assert.equal(M.formatarTelefone(undefined), '');
  assert.equal(M.lerLista(['  Centro ', '', '  ', 'Jardim']).join('|'), 'Centro|Jardim');
  assert.equal(M.lerLista(['', ' ']), null);
  const def = { itens: [{ k: 'nome', min: 2, max: 60, opcional: false }, { k: 'descricao', min: 2, max: 140, opcional: true }] };
  assert.deepEqual(M.lerObjetos([{ nome: ' Fisio ', descricao: '' }, { nome: '', descricao: '' }], def), [{ nome: 'Fisio' }]);
  assert.equal(M.lerObjetos([{ nome: '', descricao: 'sem nome' }], def), false, 'linha com o obrigatório vazio: não salva, avisa');
  assert.equal(M.lerObjetos([{ nome: '', descricao: '' }], def), null);
});

test('a tela: aviso de dados pessoais, o texto da autorização é o do esquema, só textContent, sem inline nem blur', () => {
  const js = semComentario(FONTE);
  assert.ok(js.includes('Não escreva CPF, CNPJ nem dados de outras pessoas.'));
  assert.ok(js.includes('ESQ.AUTORIZACAO.texto'), 'a caixa mostra o texto que o servidor grava');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'tudo que vem do cliente ou do servidor entra por textContent');
  assert.ok(!/\.style\.cssText|setAttribute\(\s*['"]style/.test(js));
  assert.ok(!/blur\(|backdrop-filter|box-shadow/.test(js + ler('css/orcamento-entrega.css')), 'sem desfoque nem sombra');
  assert.ok(js.includes('O que você não mandar fica como no modelo.') && js.includes('mudanças entram na lista de ajustes da prévia'));
  assert.ok(js.includes('Recebido. Previsão do seu site:') && js.includes('Você vê a prévia aqui mesmo.'));
  assert.ok(js.includes("'image/jpeg,image/png,image/webp'") || js.includes('image/jpeg,image/png,image/webp'), 'accept só com os três tipos');
  assert.ok(!/image\/svg|\.svg|heic/i.test(js), 'SVG nunca');
});

test('as regras de CSS do material: botões de 44 px e texto de 16 px nos controles', () => {
  const css = ler('css/orcamento-entrega.css');
  assert.match(css, /\.orc-mat__campo input[^{]*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.orc-arq__tirar[^{]*\{[^}]*min-(width|height):\s*44px/);
  assert.ok(!/font-size:\s*(1[0-5]px|\.[0-8]\d*rem)/.test(css.slice(css.indexOf('.orc-mat'))), 'texto que importa com 16 px ou mais no material');
});

test('M2 (revisão): 429 no salvamento espera 11 s e repete até 5 vezes; só a 429 repete; salvar o que não mudou não gasta o freio', async () => {
  let n = 0; const esperas = [];
  assert.equal(await M.repetirNo429(async () => { if (++n <= 3) throw Object.assign(new Error('x'), { status: 429 }); return 'ok'; }, { esperar: async ms => { esperas.push(ms); } }), 'ok');
  assert.deepEqual(esperas, [11000, 11000, 11000]);
  await assert.rejects(M.repetirNo429(async () => { throw Object.assign(new Error('x'), { status: 429 }); }, { esperar: async () => {}, vezes: 2 }), e => e.status === 429, 'depois da última tentativa vira erro');
  let k = 0;
  await assert.rejects(M.repetirNo429(async () => { k++; throw Object.assign(new Error('x'), { status: 400 }); }, { esperar: async () => {} }), e => e.status === 400);
  assert.equal(k, 1, 'outro erro não repete');
  assert.equal(M.mudouDe(['Centro'], ['Centro']), false); assert.equal(M.mudouDe(undefined, null), false); assert.equal(M.mudouDe('a', 'b'), true); assert.equal(M.mudouDe(undefined, 'a'), true);
  const codigo = semComentario(FONTE);
  assert.ok(/mudouDe\(/.test(codigo.slice(codigo.indexOf('async function salvar'), codigo.indexOf('function guardarLocal'))), 'salvar compara com o que o servidor já tem antes de pedir');
});

test('M3 (revisão): "Enviar" primeiro esvazia a fila de salvamentos (o que está agendado sai na hora e o que está em andamento termina)', async () => {
  const fila = M.criarFilaDeSalvamento(), feitos = [];
  fila.agendar('a', async () => { feitos.push('a1'); return true; }, 20);
  fila.agendar('a', async () => { feitos.push('a2'); return true; }, 20);   /* o mesmo campo: só o último valor vale */
  fila.agendar('b', async () => { await new Promise(r => setTimeout(r, 30)); feitos.push('b'); return true; }, 60000);
  assert.equal(fila.pendentes(), 2);
  assert.equal(await fila.esvaziar(), true);
  assert.deepEqual(feitos.sort(), ['a2', 'b']);
  assert.equal(fila.pendentes(), 0);
  fila.agendar('c', async () => false, 60000);
  assert.equal(await fila.esvaziar(), false, 'um salvamento que falhou impede o envio');
  fila.agendar('d', async () => { throw new Error('rede'); }, 60000);
  assert.equal(await fila.esvaziar(), false);
  const agora = semComentario(FONTE);
  const enviar = agora.slice(agora.indexOf('async function enviar()'), agora.indexOf('function somenteLeitura'));
  assert.ok(enviar.indexOf('esvaziar()') > 0 && enviar.indexOf('esvaziar()') < enviar.indexOf('materialEnviar()'), 'enviar espera os salvamentos antes de enviar');
});

test('M4 (revisão): a linha do arquivo só é refeita quando muda de forma (o progresso só troca o texto e a barra: o foco fica); miniatura pequena; URL revogada', () => {
  const it = { id: 'l1', papel: 'foto', estado: 'enviando', progresso: 0.2, erro: null, tamanho: 2 * 1024 * 1024 };
  assert.equal(M.chaveDaLinha(it), M.chaveDaLinha({ ...it, progresso: 0.9 }), 'o progresso não muda a forma da linha');
  assert.notEqual(M.chaveDaLinha(it), M.chaveDaLinha({ ...it, estado: 'erro', erro: 'x' }));
  assert.notEqual(M.chaveDaLinha(it), M.chaveDaLinha({ ...it, estado: 'enviado' }));
  assert.equal(M.textoDoEstado({ ...it, progresso: 0.4 }), '2 MB · enviando 40%');
  assert.equal(M.textoDoEstado({ ...it, estado: 'enviado' }), '2 MB · enviada');
  assert.equal(M.textoDoEstado({ ...it, estado: 'fila' }), '2 MB · preparando…');
  assert.equal(M.textoDoEstado({ ...it, estado: 'erro', erro: 'Sem conexão.' }), 'Sem conexão.');
  const js = semComentario(FONTE);
  assert.ok(!/createObjectURL\(it\.arquivo\)/.test(js), 'a miniatura não vem do arquivo original inteiro (decodificar 20 fotos de 12 MP derruba o Safari)');
  assert.ok(js.includes('resizeWidth') && js.includes('revokeObjectURL'), 'miniatura reduzida na decodificação e URL revogada quando a linha sai');
  assert.ok(!/logo\.textContent = ''|fotos\.textContent = ''/.test(js), 'a lista não é apagada e refeita a cada progresso');
});

test('B1 (revisão): o "Falta:" diz para tirar o arquivo que não terminou (vermelho), com o número do bloco dos campos que faltam', () => {
  assert.deepEqual(M.partesDoFalta([], { emAndamento: false, presos: 0 }), []);
  assert.deepEqual(M.partesDoFalta([{ bloco: 4, texto: 'o estado do negócio' }], { emAndamento: true, presos: 0 }), ['o estado do negócio (4)', 'esperar os arquivos terminarem de enviar']);
  assert.deepEqual(M.partesDoFalta([], { emAndamento: false, presos: 2 }), ['tirar o arquivo que não terminou (marcado em vermelho)']);
});

test('rodada 2 (Task 19): as miniaturas são decodificadas UMA POR VEZ (o Safari não decodifica 20 de uma vez)', () => {
  const js = semComentario(FONTE);
  assert.ok(/cadeiaDeMiniaturas\s*=\s*cadeiaDeMiniaturas\.then\(/.test(js), 'cada miniatura entra no fim da cadeia');
  assert.ok(/async function fazerMiniatura/.test(js) && /miniaturaDe\(/.test(js));
});

test('miniatura: a imagem vai para a linha DE AGORA, não para a <img> capturada (a linha é refeita quando o arquivo muda de estado, e a antiga fica solta; era a miniatura vazia do E2E no CI)', () => {
  const js = semComentario(FONTE);
  const corpo = js.slice(js.indexOf('async function miniaturaDe'), js.indexOf('function criarLinha'));
  assert.ok(/await new Promise[\s\S]*var linha\s*=\s*linhas\[it\.id\][\s\S]*linha\.img\.src\s*=/.test(corpo), 'miniaturaDe lê a linha atual DEPOIS do último await, no momento de gravar');
  assert.ok(!/\bimg\.src\s*=/.test(corpo.replace(/linha\.img\.src/g, '')) && !/miniaturaDe\(it,\s*img\)/.test(js), 'nada de gravar numa <img> capturada antes');
  assert.ok(/return \{[^}]*\bimg\b[^}]*\}/.test(js.slice(js.indexOf('function criarLinha'), js.indexOf('function desenharArquivos'))), 'a linha guarda a sua <img>');
});

test('Task 19 (tela): a caixa de marcar fica em linha com o texto e 44 px (o CSS de .orc-mat__campo label não a vira bloco); a cidade vem do pedido; tamanho pequeno em KB', () => {
  const css = ler('css/orcamento-entrega.css');
  assert.match(css, /\.orc-mat__campo \.orc-mat__caixa[^{]*\{[^}]*display:\s*flex/);
  assert.equal(M.cidadeDoPedido({ conversa: { briefing: { negocio: { cidade: 'Niterói' } } } }), 'Niterói');
  assert.equal(M.cidadeDoPedido({ briefing: { negocio: { cidade: 'Niterói' } } }), 'Niterói');
  assert.equal(M.cidadeDoPedido({ conversa: {} }), '');
  assert.equal(M.textoDoEstado({ id: 'a', papel: 'foto', estado: 'enviado', tamanho: 500 * 1024 }), '500 KB · enviada');
  assert.equal(M.textoDoEstado({ id: 'a', papel: 'foto', estado: 'enviado', tamanho: 60 }), '1 KB · enviada', 'nunca "0 MB"');
  assert.equal(M.textoDoEstado({ id: 'a', papel: 'foto', estado: 'enviado', tamanho: 1.5 * 1024 * 1024 }), '1.5 MB · enviada');
});

test('somente leitura: a Previsão e "Você vê a prévia aqui mesmo." só no material e na produção; depois, só "Recebido." (a história já está nas seções do passo 3 e 4)', () => {
  const lead = (status, passo, previsao) => M.leadDoMaterial(status, passo, previsao);
  for (const passo of ['material', 'producao']) {
    assert.equal(lead('enviado', passo, '11 de novembro'), 'Recebido. Previsão do seu site: 11 de novembro. Você vê a prévia aqui mesmo.', passo);
    assert.equal(lead('enviado', passo, ''), 'Recebido. Você vê a prévia aqui mesmo.', passo + ' sem data');
  }
  for (const passo of ['previa', 'ajustes', 'aprovada', 'no_ar', 'suspensa', 'concluida', 'encerrada']) {
    assert.equal(lead('enviado', passo, '11 de novembro'), 'Recebido.', passo);
    assert.equal(lead('enviado', passo, ''), 'Recebido.', passo + ' sem data');
  }
  for (const passo of ['producao', 'previa', 'no_ar', 'concluida']) assert.equal(lead('limpo', passo, '11 de novembro'), 'O seu material já foi para a produção e saiu desta página.', 'limpo não muda: ' + passo);
  assert.match(semComentario(FONTE), /leadDoMaterial\(m\.status, e\.passo, previsao\)/, 'somenteLeitura usa a função com o passo da entrega');
});

test('avisos: o e-mail dos avisos é lido minúsculo e sem espaços; vazio limpa (null); formato ruim não salva (false)', () => {
  assert.equal(M.lerEmailDoAviso('  Cliente@Empresa.com.br '), 'cliente@empresa.com.br');
  assert.equal(M.lerEmailDoAviso('   '), null); assert.equal(M.lerEmailDoAviso(undefined), null);
  for (const ruim of ['sem-arroba', 'a@b', 'a b@c.com', '@c.com', 'a@@c.com', 'a@c.com ' + 'x'.repeat(260)]) assert.equal(M.lerEmailDoAviso(ruim), false, ruim);
});

test('avisos: o bloco só nasce com o recurso ligado no servidor (entrega.avisos), por textContent, sem innerHTML nem style inline', () => {
  const codigo = semComentario(FONTE);
  assert.match(codigo, /function avisosDoPedido\(corpo\) \{ if \(estado\.avisos\) montarAvisos\(corpo, estado\.avisos\); \}/);
  assert.match(codigo, /Repita o e-mail/); assert.match(codigo, /Os dois e-mails precisam ser iguais/);
  assert.match(codigo, /avisos: e\.avisos \?/);
  const trecho = codigo.slice(codigo.indexOf('function montarAvisos'), codigo.indexOf('function envio('));
  assert.ok(!/innerHTML|insertAdjacentHTML|\.style\b|setAttribute\('style'/.test(trecho), 'só textContent e classes');
  assert.match(trecho, /type = 'email'/); assert.match(trecho, /autocomplete = 'email'/);
});

/* ---------- telas depois do pagamento (08/12): a linha do arquivo ---------- */
test('a linha do arquivo cabe em qualquer largura: o texto fica com a coluna do meio e o "Tentar de novo" vai para a linha de baixo; o × fica na primeira', () => {
  const css = ler('css/orcamento-entrega.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.orc-arq__item \{[^}]*grid-template-columns: 48px minmax\(0, 1fr\) auto;/, 'três colunas: a quarta, do botão, espremia o texto a 1 letra por linha');
  assert.match(css, /\.orc-arq__item \.btn \{[^}]*grid-column: 2 \/ -1;/);
  assert.match(css, /\.orc-arq__item \.orc-arq__tirar \{[^}]*grid-column: 3;[^}]*grid-row: 1;/, 'sem a posição fixa o × cairia numa terceira linha');
  assert.doesNotMatch(css, /@media[^{]*\{\s*\.orc-arq__item/, 'vale em toda largura, não só até 380 px');
});

function montarMaterial() {
  const doc = criarDoc();
  const cria = doc.createElement;
  doc.createElement = tag => {
    const e = cria(tag);
    e.dataset = {};
    e.replaceWith = novo => { const p = e.parentNode; if (p) { p.insertBefore(novo, e); e.remove(); } };
    return e;
  };
  const sec = doc.createElement('section'); sec.id = 'o-material';
  const corpo = doc.createElement('div'); corpo.id = 'o-mat-corpo'; sec.appendChild(corpo);
  const win = { BZMaterialEsquema: ESQ, BZOrcamento: { materialReservar: async () => { throw new Error(win.BZEnvio.FRASES.rede); }, materialRemover: async () => ({}), materialSalvar: async () => ({}) } };
  for (const f of ['js/orcamento-envio.js', 'js/orcamento-material.js']) new Function('window', 'document', ler(f))(win, doc);
  const estado = material => ({ conversa: { etapa: 'em_producao' }, entrega: { id: 'e1', passo: 'material', material: { status: 'rascunho', dados: {}, negocio: {}, autorizacao: {}, arquivos: [], ...material } } });
  const escolher = arquivos => { const inp = corpo.todos().find(n => n.tagName === 'input' && n.type === 'file' && n.multiple); inp.files = arquivos; inp.dispatchEvent({ type: 'change' }); };
  const linhas = () => doc.getElementById('o-arq-fotos').children;
  const rotulos = li => li.todos().filter(n => n.tagName === 'button').map(n => n.textContent);
  return { win, corpo, estado, escolher, linhas, rotulos, M: win.BZMaterial };
}

test('arquivo recusado (SVG, HEIC): a linha não oferece "Tentar de novo" (nunca ia funcionar); só o ×', () => {
  const m = montarMaterial();
  m.M.atualizar(m.estado());
  m.escolher([{ name: 'desenho.svg', type: 'image/svg+xml', size: 40 }, { name: 'foto.heic', type: 'image/heic', size: 40 }]);
  assert.equal(m.linhas().length, 2);
  for (const li of m.linhas()) assert.deepEqual(m.rotulos(li), ['×']);
});

test('queda de internet: o "Tentar de novo" continua na linha', async () => {
  const m = montarMaterial();
  m.M.atualizar(m.estado());
  m.escolher([{ name: 'IMG_1.jpg', type: 'image/jpeg', size: 1000 }]);
  for (let i = 0; i < 5; i++) await tique();
  assert.deepEqual(m.rotulos(m.linhas()[0]), ['Tentar de novo', '×']);
});

test('mexeu(): diz se a pessoa já mandou ou escreveu algo no rascunho (a desistência só fala em apagar o material quando há material)', () => {
  const m = montarMaterial();
  assert.equal(m.M.mexeu(), false, 'nem desenhado');
  m.M.atualizar(m.estado());
  assert.equal(m.M.mexeu(), false, 'rascunho vazio');
  m.escolher([{ name: 'desenho.svg', type: 'image/svg+xml', size: 40 }]);
  assert.equal(m.M.mexeu(), false, 'arquivo recusado no aparelho não saiu dele');
  const campo = montarMaterial();
  campo.M.atualizar(campo.estado({ dados: { whatsapp: '+5521999990001' } }));
  assert.equal(campo.M.mexeu(), true, 'campo salvo');
  const foto = montarMaterial();
  foto.M.atualizar(foto.estado({ arquivos: [{ id: 'a1', papel: 'foto', tamanho: 10, status: 'conferido' }] }));
  assert.equal(foto.M.mexeu(), true, 'arquivo no armazém');
});

test('mexeu(): vale também para o que ainda está sendo gravado (primeiro campo e logo "Preciso desistir")', async () => {
  const acha = (m, id) => m.corpo.todos().find(n => n.id === id);
  const marcar = m => { const c = acha(m, 'o-mat-whatsapp-pedido'); c.checked = true; c.dispatchEvent({ type: 'change' }); };
  const pronto = ajustar => { const m = montarMaterial(); ajustar(m.win); m.M.atualizar(m.estado()); return m; };
  const semResposta = () => new Promise(() => {});

  const digitado = pronto(w => { w.BZOrcamento.materialSalvar = semResposta; });
  const campo = acha(digitado, 'o-mat-whatsapp');
  campo.value = '21 99999-0001'; campo.dispatchEvent({ type: 'change' });
  for (let i = 0; i < 3; i++) await tique();
  assert.equal(digitado.M.mexeu(), true, 'campo digitado, a resposta ainda não voltou');

  const marcado = pronto(w => { w.BZOrcamento.materialSalvar = semResposta; });
  marcar(marcado);
  assert.equal(marcado.M.mexeu(), true, '"Usar o mesmo número do pedido" grava sem passar pela fila');

  const gravado = pronto(w => { w.BZMaterialRecarregar = semResposta; });
  marcar(gravado);
  for (let i = 0; i < 5; i++) await tique();
  assert.equal(gravado.M.mexeu(), true, 'o servidor já tem o número e a tela ainda não releu');

  const falhou = pronto(w => { w.BZOrcamento.materialSalvar = async () => { throw new Error('rede'); }; });
  marcar(falhou);
  for (let i = 0; i < 5; i++) await tique();
  assert.equal(falhou.M.mexeu(), false, 'a gravação falhou: nada ficou');
});
