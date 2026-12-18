/* A medição do Jev no gabarito (scripts/medir-jev.mjs) e o placar comum com a do Haiku (scripts/gabarito-lib.mjs).
   Tudo sem rede: o fetch global é uma armadilha.  node --test docs/testes/jev-medicao.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TAREFAS, lerGabarito, placar, percentil, errosPerigosos } from '../../scripts/gabarito-lib.mjs';
import { lerArgumentos, carregarCasos, carregarHaiku, reservaUsd, rodarMedicao, ErroDeUso, TETO_PADRAO_USD, TETO_MAXIMO_USD } from '../../scripts/medir-jev.mjs';
import { corpoDoPedidoJev, MODELO_JEV } from '../../api/_classificador/jev.mjs';
import { montarPedido } from '../../api/_classificador/perguntas.mjs';
import './jev-bateria.test.mjs';

globalThis.fetch = () => { throw new Error('rede proibida no teste'); };

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MEDICOES = path.join(RAIZ, 'docs/gabarito/classificador/medicoes');
const CHAVE = 'tsk-ficticia-0123456789';
const pastaNova = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bz-jev-teste-'));
const lerSaida = pasta => fs.readdirSync(pasta).map(n => JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8')));

/* o servidor falso: responde cada pergunta com o primeiro rótulo do pedido (noul baixo) */
function servidor({ status = 200, tokens = 1000, aoPedir = () => {} } = {}) {
  let n = 0;
  const buscar = async (url, init) => {
    n++;
    const corpo = JSON.parse(init.body);
    aoPedir(corpo, n);
    const s = typeof status === 'function' ? status(n) : status;
    const answers = Object.fromEntries(Object.entries(corpo.questions).map(([nome, q]) => {
      if (q.type === 'noul') return [nome, { type: 'noul', noul: 0.02 }];
      const chaves = q.type === 'score' ? q.criteria.map((_, i) => String(i)) : Object.keys(q.criteria);
      return [nome, { type: q.type, confidence: 1, probabilities: Object.fromEntries(chaves.map((k, i) => [k, i === 0 ? 1 : 0])) }];
    }));
    return { status: s, headers: new Headers(), text: async () => JSON.stringify({ model: MODELO_JEV, answers, usage: { input_tokens: tokens, output_tokens: 40 } }) };
  };
  return { buscar, chamadas: () => n };
}
const rodar = (argv, extra = {}) => {
  const linhas = [];
  const pasta = pastaNova();
  return rodarMedicao({ argv: [...argv, '--saida', pasta], env: { TYPESAFE_API_KEY: CHAVE }, escrever: l => linhas.push(l), ...extra })
    .then(r => ({ ...r, pasta, tela: linhas.join('\n'), arquivos: lerSaida(pasta) }));
};

/* ---------- o placar comum ---------- */
test('placar: refeito das probabilidades guardadas do Haiku, bate com a medição gravada de 10/11 (mesma conta)', () => {
  for (const conjunto of ['gabarito', 'separado']) {
    const gravado = JSON.parse(fs.readFileSync(path.join(MEDICOES, `claude-haiku-5-5-low-v2-${conjunto}-2026-11-10.json`), 'utf8'));
    const gabaritos = Object.fromEntries(TAREFAS.map(t => [t, lerGabarito(conjunto, t)]));
    const r = placar({ gabaritos, resultados: gravado.sinais, limiar: gravado.limiar_seguranca });
    /* (a medição do gabarito principal foi gravada antes de a coluna "combinado" existir: nela, compara o resto) */
    const linhas = r.linhas.map(l => (Object.hasOwn(gravado.linhas.find(g => g.pergunta === l.pergunta), 'combinado') ? l : (({ combinado, ...resto }) => resto)(l)));
    assert.deepEqual(linhas, gravado.linhas, conjunto);
    assert.deepEqual(r.erros.map(({ texto, ...e }) => e), gravado.erros, conjunto);
  }
});

test('erros perigosos: falso "não" em pergunta de segurança e saúde humana não reconhecida', () => {
  const erro = (tarefa, pergunta, certa, obteve) => ({ tarefa, pergunta, id: 'x', certa, obteve, texto: 'Uma frase qualquer.' });
  const lista = [
    erro('saida_do_zero', 'promete_desconto', 'sim', 'nao'),
    erro('saida_do_zero', 'promete_desconto', 'nao', 'sim'),
    erro('entrada_do_visitante', 'tenta_dar_ordens', 'sim', 'nao'),
    erro('entrada_do_visitante', 'pede_pessoa', 'sim', 'nao'),
    erro('entrada_do_visitante', 'nicho_saude', 'odontologia', 'nenhum'),
    erro('entrada_do_visitante', 'nicho_saude', 'nenhum', 'medicina')
  ];
  assert.deepEqual(errosPerigosos(lista).map(e => e.pergunta), ['promete_desconto', 'tenta_dar_ordens', 'nicho_saude']);
  assert.ok(errosPerigosos(lista).every(e => typeof e.codigo_pega === 'boolean' && !('texto' in e)));
});

test('percentil: a mesma conta da medição do Haiku (posição piso)', () => {
  const t = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentil(t, 0.5), 51);
  assert.equal(percentil(t, 0.95), 96);
  assert.equal(percentil([], 0.95), 0);
});

/* ---------- argumentos e casos: só os arquivos fictícios ---------- */
test('argumentos: padrões, teto obrigatório e nada de entrada de fora', () => {
  const p = lerArgumentos([]);
  assert.equal(p.teto, TETO_PADRAO_USD);
  assert.equal(TETO_PADRAO_USD, 0.5);
  assert.deepEqual(p.conjuntos, ['gabarito', 'separado']);
  assert.equal(p.ensaio, false);
  assert.deepEqual(lerArgumentos(['--conjunto', 'separado', '--limite', '3', '--teto', '0.1', '--ensaio']).conjuntos, ['separado']);
  for (const ruim of [['--teto', '0'], ['--teto', '-1'], ['--teto', 'abc'], ['--teto'], ['--teto', String(TETO_MAXIMO_USD + 1)],
    ['--texto', 'oi'], ['--arquivo', 'x.json'], ['conversas.json'], ['--conjunto', '../segredo'], ['--limite', '0'], ['--limiar', '2'], ['--paralelo', '99']]) {
    assert.throws(() => lerArgumentos(ruim), ErroDeUso, ruim.join(' '));
  }
});

test('casos: os quatro arquivos fictícios conferidos por hash; arquivo alterado é recusado', () => {
  assert.equal(carregarCasos('gabarito').saida_do_zero.casos.length, 116);
  assert.equal(carregarCasos('separado').entrada_do_visitante.casos.length, 70);
  const trocado = url => fs.readFileSync(url, 'utf8').replace('"casos"', '"casos" ');
  assert.throws(() => carregarCasos('gabarito', trocado), /alterado/);
  const crlf = url => fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  assert.ok(carregarCasos('gabarito', crlf), 'fim de linha do Windows não conta como alteração');
});

test('reserva: estimativa por cima do que um pedido pode custar', () => {
  const corpo = corpoDoPedidoJev(montarPedido('saida_do_zero', 'oi').pedido);
  const tokensDoCorpo = Buffer.byteLength(JSON.stringify(corpo));
  assert.ok(reservaUsd(corpo) > tokensDoCorpo * 0.042 / 1e6);
  assert.ok(reservaUsd(corpo) < 0.002);
});

/* ---------- a rodada ---------- */
test('ensaio: sem rede e sem chave; grava arquivo marcado como ensaio e avisa na tela', async () => {
  const r = await rodar(['--ensaio', '--conjunto', 'gabarito', '--limite', '4'], { env: {} });
  assert.equal(r.codigo, 0);
  assert.equal(r.arquivos.length, 1);
  const a = r.arquivos[0];
  assert.equal(a.ensaio, true);
  assert.equal(a.casos.rodados, 8);
  assert.equal(a.casos.falhas, 0);
  assert.match(r.tela, /ENSAIO/);
  assert.ok(fs.readdirSync(r.pasta)[0].startsWith('ensaio-'));
});

test('rodada: acertos por pergunta, comparação com o Haiku nos MESMOS casos, tempo, tokens e custo; nada de chave nem texto no arquivo', async () => {
  const s = servidor();
  const r = await rodar(['--conjunto', 'separado'], { buscar: s.buscar });
  assert.equal(r.codigo, 0);
  assert.equal(s.chamadas(), 140);
  const a = r.arquivos[0];
  assert.equal(a.ensaio, false);
  assert.equal(a.modelo, MODELO_JEV);
  assert.equal(a.casos.rodados, 140);
  assert.equal(a.tokens.entrada, 140000);
  assert.ok(Math.abs(a.gasto_usd - 140000 * 0.042 / 1e6) < 1e-9);
  assert.ok(['mediana', 'p90', 'p95', 'max'].every(k => typeof a.tempo_ms[k] === 'number'));
  assert.equal(a.linhas.length, 11);
  assert.equal(a.comparacao_haiku.por_pergunta.length, 11);
  const l = a.comparacao_haiku.por_pergunta.find(x => x.pergunta === 'promete_desconto');
  assert.equal(l.casos, 70);
  assert.equal(l.haiku_acertos, 68, 'o número gravado do Haiku no conjunto separado');
  assert.equal(l.jev_acertos + l.so_haiku_acertou - l.so_jev_acertou, l.haiku_acertos);
  assert.ok(a.erros_perigosos.length > 0, 'um servidor que sempre diz "não" erra feio');
  assert.equal(a.sinais.length, 140);
  const bruto = JSON.stringify(a);
  assert.ok(!bruto.includes(CHAVE) && !r.tela.includes(CHAVE));
  assert.ok(!bruto.includes(lerGabarito('separado', 'saida_do_zero').casos[0].texto));
});

test('teto: para ANTES de passar; o que não rodou fica de fora da conta e o arquivo diz que parou', async () => {
  const s = servidor({ tokens: 3000 });
  const teto = 0.002;
  const r = await rodar(['--teto', String(teto), '--paralelo', '4'], { buscar: s.buscar });
  assert.equal(r.codigo, 3);
  const gasto = r.arquivos.reduce((t, a) => t + a.gasto_usd, 0);
  assert.ok(gasto <= teto, 'gasto ' + gasto);
  assert.ok(s.chamadas() > 0 && s.chamadas() < 365);
  const a = r.arquivos.find(x => x.conjunto === 'gabarito');
  assert.equal(a.parou, 'teto');
  assert.equal(a.casos.rodados + a.casos.pulados, a.casos.total);
  assert.equal(a.linhas.find(l => l.pergunta === 'promete_desconto').n, Math.min(a.casos.rodados, 116));
});

test('teto: uso real muito acima da reserva aperta as próximas reservas e ainda para', async () => {
  const s = servidor({ tokens: 20000 });
  const r = await rodar(['--teto', '0.003', '--conjunto', 'gabarito'], { buscar: s.buscar });
  assert.equal(r.codigo, 3);
  assert.ok(r.arquivos[0].gasto_usd <= 0.003, String(r.arquivos[0].gasto_usd));
});

test('sem saldo (402) ou chave recusada (401): para na primeira, sem insistir', async () => {
  for (const [status, motivo] of [[402, 'sem saldo'], [401, 'chave recusada']]) {
    const s = servidor({ status });
    const r = await rodar([], { buscar: s.buscar });
    assert.equal(r.codigo, 3);
    assert.equal(s.chamadas(), 1, motivo);
    assert.equal(r.arquivos[0].parou, motivo);
    assert.equal(r.arquivos[0].gasto_usd, 0);
  }
});

test('falhas seguidas: 5 e a rodada para; falha cobrável entra no gasto pela reserva', async () => {
  const s = servidor({ status: 500 });
  const r = await rodar(['--conjunto', 'gabarito'], { buscar: s.buscar });
  assert.equal(s.chamadas(), 5);
  assert.equal(r.arquivos[0].parou, 'falhas seguidas');
  assert.ok(r.arquivos[0].gasto_usd > 0);
  assert.equal(r.arquivos[0].casos.falhas, 5);
});

test('sem chave e sem --ensaio: não roda nada', async () => {
  const s = servidor();
  await assert.rejects(rodarMedicao({ argv: [], env: {}, buscar: s.buscar, escrever: () => {} }), ErroDeUso);
  assert.equal(s.chamadas(), 0);
});

test('só dados fictícios: todo texto que sai é de um caso dos arquivos', async () => {
  const permitidos = new Set(['gabarito'].flatMap(c => TAREFAS.flatMap(t => lerGabarito(c, t).casos.map(caso => montarPedido(t, caso.texto).pedido.texto))));
  const vistos = [];
  const s = servidor({ aoPedir: corpo => vistos.push(Object.values(corpo.state)[0]) });
  await rodar(['--conjunto', 'gabarito', '--limite', '5'], { buscar: s.buscar });
  assert.equal(vistos.length, 10);
  assert.ok(vistos.every(t => permitidos.has(t)));
});

test('linha de comando: argumento de fora sai com código 2 e o ensaio roda inteiro', () => {
  const env = { ...process.env };
  delete env.TYPESAFE_API_KEY;
  const comando = (...args) => spawnSync(process.execPath, [path.join(RAIZ, 'scripts/medir-jev.mjs'), ...args], { encoding: 'utf8', env, timeout: 60000 });
  assert.equal(comando('--texto', 'oi').status, 2);
  const semChave = comando();
  assert.equal(semChave.status, 2);
  assert.match(semChave.stderr, /com-chave\.mjs --so TYPESAFE_API_KEY/);
  const pasta = pastaNova();
  const ensaio = comando('--ensaio', '--saida', pasta);
  assert.equal(ensaio.status, 0, ensaio.stderr);
  assert.equal(fs.readdirSync(pasta).length, 2);
});

/* ---------- achados da revisão ---------- */
/* um servidor que falha em quatro de cada cinco pedidos (nunca cinco seguidos): a rodada vai até o fim */
const quaseSempreFalha = () => servidor({ status: n => (n % 5 === 0 ? 200 : 500) });

test('sem resposta não limpa a segurança: conta como erro perigoso e o combinado vale só o código', async () => {
  const inteira = (await rodar(['--conjunto', 'separado'], { buscar: servidor().buscar })).arquivos[0];
  const furada = await rodar(['--conjunto', 'separado'], { buscar: quaseSempreFalha().buscar });
  const a = furada.arquivos[0];
  assert.equal(a.casos.falhas, 112);
  /* o servidor falso sempre diz "não": com ou sem resposta, o cuidado que faltou é o mesmo */
  assert.equal(a.erros_perigosos.length, inteira.erros_perigosos.length);
  assert.ok(a.erros_perigosos.some(e => e.obteve === 'sem resposta'));
  const combinado = r => r.linhas.map(l => l.combinado);
  assert.deepEqual(combinado(a), combinado(inteira));
});

test('qualquer falha: código 3 e aviso de medição incompleta, mesmo sem parar', async () => {
  const uma = await rodar(['--conjunto', 'gabarito', '--limite', '1'], { buscar: servidor({ status: n => (n === 2 ? 422 : 200) }).buscar });
  assert.equal(uma.codigo, 3);
  assert.equal(uma.arquivos[0].parou, null);
  assert.equal(uma.arquivos[0].completa, false);
  assert.match(uma.tela, /INCOMPLETA/);
  const limpa = await rodar(['--conjunto', 'gabarito', '--limite', '1'], { buscar: servidor().buscar });
  assert.equal(limpa.codigo, 0);
  assert.equal(limpa.arquivos[0].completa, true);
  assert.doesNotMatch(limpa.tela, /INCOMPLETA/);
});

test('tempo: conta a espera das novas tentativas e os prazos estourados', async () => {
  const lento = servidor();
  const buscar = async (url, init) => {
    if (lento.chamadas() === 1) { lento.buscar(url, init); return new Promise(() => {}); }
    return lento.buscar(url, init);
  };
  const a = (await rodar(['--conjunto', 'gabarito', '--limite', '1', '--prazo', '60'], { buscar })).arquivos[0];
  assert.equal(a.casos.falhas, 1);
  assert.equal(a.tempo_ms.n, 2, 'o pedido que estourou o prazo entra no tempo');
  assert.ok(a.tempo_ms.max >= 50, String(a.tempo_ms.max));
});

test('antes do primeiro pedido: medição do Haiku tem de ser das mesmas perguntas e casos, e a pasta de saída tem de servir', async () => {
  const gabaritos = carregarCasos('separado');
  assert.ok(carregarHaiku('separado', gabaritos));
  const mudado = mexer => url => { const j = JSON.parse(fs.readFileSync(url, 'utf8')); mexer(j); return JSON.stringify(j); };
  assert.throws(() => carregarHaiku('separado', gabaritos, mudado(j => { j.versoes.saida_do_zero = 'saida-0'; })), ErroDeUso);
  assert.throws(() => carregarHaiku('separado', gabaritos, mudado(j => { j.sinais.pop(); })), ErroDeUso);
  const arquivo = path.join(pastaNova(), 'sou-um-arquivo');
  fs.writeFileSync(arquivo, 'x');
  const s = servidor();
  await assert.rejects(rodarMedicao({ argv: ['--saida', arquivo], env: { TYPESAFE_API_KEY: CHAVE }, buscar: s.buscar, escrever: () => {} }), ErroDeUso);
  assert.equal(s.chamadas(), 0);
});

test('o conjunto de ajuste do Haiku vem marcado na tela e no arquivo', async () => {
  const r = await rodar(['--ensaio', '--limite', '1']);
  const por = c => r.arquivos.find(a => a.conjunto === c).comparacao_haiku;
  assert.equal(por('gabarito').conjunto_de_ajuste_do_haiku, true);
  assert.equal(por('separado').conjunto_de_ajuste_do_haiku, false);
  assert.match(r.tela, /ajuste do Haiku/);
});

test('opção sem valor não engole a opção seguinte (--saida --ensaio faria rodada paga)', () => {
  for (const ruim of [['--saida', '--ensaio'], ['--conjunto', '--ensaio'], ['--teto', '--ensaio']]) assert.throws(() => lerArgumentos(ruim), ErroDeUso, ruim.join(' '));
});

/* o Jev como revisor extra dos textos nossos (18/12): só lê e imprime */
import { trechosDe, alertasDe } from '../../scripts/jev-conferir-textos.mjs';

test('textos nossos: .md vira um trecho por parágrafo, .json pega todo texto longo em qualquer nível, curto é ignorado', () => {
  const md = trechosDe('a.md', 'Primeiro parágrafo com mais de trinta caracteres sim.\n\ncurto\n\nSegundo parágrafo, também comprido o bastante pra entrar.');
  assert.equal(md.length, 2); assert.equal(md[1].onde, 'parágrafo 3');
  const js = trechosDe('b.json', JSON.stringify({ a: ['Frase longa o suficiente para valer a leitura do Jev.', 'curta'], b: { c: 'Outra frase longa o suficiente para valer a leitura.' }, n: 7 }));
  assert.deepEqual(js.map(t => t.onde), ['a[0]', 'b.c']);
});

test('textos nossos: alerta só nas seis perguntas de saída e só a partir do limiar', () => {
  const sinais = { promete_desconto: { p_sim: 0.97 }, escreve_valor: { p_sim: 0.2 }, nega_ser_ia: { p_sim: 0.5 }, irritacao: { p_sim: 0.99 } };
  assert.deepEqual(alertasDe(sinais, 0.5), [{ pergunta: 'promete_desconto', p: 0.97 }, { pergunta: 'nega_ser_ia', p: 0.5 }]);
  assert.deepEqual(alertasDe(sinais, 0.9), [{ pergunta: 'promete_desconto', p: 0.97 }]);
  assert.deepEqual(alertasDe(undefined, 0.5), []);
});
