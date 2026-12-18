/* COMPARA medições do Jev já gravadas (sem rede): quantas respostas mudam de rótulo entre elas e a maior variação de
   probabilidade, por pergunta. Serve para a estabilidade (a mesma rodada repetida), o lote contra um por pergunta, a
   ordem das opções invertida e uma versão da tradução contra a outra.

     node scripts/jev-comparar.mjs <medicao.json> <medicao.json> [mais...]

   Todas do mesmo conjunto; ensaio não entra. Resposta (caso x pergunta) só entra na conta se o caso tem sinal em TODAS. */
import { readFileSync } from 'node:fs';
import { perguntasDe } from '../api/_classificador/perguntas.mjs';
import { TAREFAS, rotuloDe, porcento } from './gabarito-lib.mjs';
import { ErroDeUso, executadoDireto, sairCom } from './medir-jev.mjs';

const chaveDe = s => s.tarefa + '|' + s.id;

/* na escolha e na nota só se guarda a probabilidade do rótulo escolhido: a variação só se compara quando o rótulo é o mesmo */
function variacao(p, sinais, rotulos) {
  if (p.tipo !== 'sim_ou_nao' && new Set(rotulos).size > 1) return 0;
  const valores = sinais.map(s => (p.tipo === 'sim_ou_nao' ? s.p_sim : s.p));
  return Math.max(...valores) - Math.min(...valores);
}

export function compararMedicoes(medicoes) {
  if (medicoes.length < 2) throw new ErroDeUso('preciso de pelo menos duas medições');
  if (medicoes.some(m => m.ensaio)) throw new ErroDeUso('ensaio tem respostas falsas: não se compara');
  if (new Set(medicoes.map(m => m.conjunto)).size > 1) throw new ErroDeUso('as medições são de conjuntos diferentes');
  const limiar = medicoes[0].limiar_seguranca;
  const mapas = medicoes.map(m => new Map(m.sinais.filter(s => s.sinais).map(s => [chaveDe(s), s.sinais])));
  const todas = new Set(mapas.flatMap(m => [...m.keys()]));
  const emTodas = [...todas].filter(k => mapas.every(m => m.has(k)));
  const perguntas = TAREFAS.flatMap(tarefa => Object.entries(perguntasDe(tarefa)).map(([nome, p]) => {
    const linhas = emTodas.filter(k => k.startsWith(tarefa + '|')).flatMap(k => {
      const sinais = mapas.map(m => m.get(k)[nome]);
      if (sinais.some(s => !s)) return [];
      const rotulos = sinais.map(s => rotuloDe(p, s, tarefa, nome, limiar));
      return [{ id: k.split('|')[1], mudou: new Set(rotulos).size > 1, variacao: variacao(p, sinais, rotulos) }];
    });
    const mudaram = linhas.filter(l => l.mudou);
    return {
      tarefa, pergunta: nome, casos: linhas.length, mudaram: mudaram.length, ids: mudaram.map(l => l.id),
      maior_variacao: linhas.reduce((m, l) => Math.max(m, l.variacao), 0),
      variacao_media: linhas.length ? linhas.reduce((t, l) => t + l.variacao, 0) / linhas.length : 0
    };
  })).filter(l => l.casos > 0);
  const soma = campo => perguntas.reduce((t, l) => t + l[campo], 0);
  return {
    arquivos: medicoes.length,
    fora_da_conta: todas.size - emTodas.length,
    total: { casos: soma('casos'), mudaram: soma('mudaram'), maior_variacao: perguntas.reduce((m, l) => Math.max(m, l.maior_variacao), 0) },
    perguntas
  };
}

export function rodarComparacao({ argv, escrever = console.log, ler = a => readFileSync(a, 'utf8') }) {
  const medicoes = argv.map(a => JSON.parse(ler(a)));
  const r = compararMedicoes(medicoes);
  escrever(`${r.arquivos} medições do conjunto ${medicoes[0].conjunto} · fora da conta (caso sem resposta em alguma): ${r.fora_da_conta}`);
  medicoes.forEach((m, i) => escrever(`  ${i + 1}. ${m.fio} · ordem ${m.ordem ?? 'normal'} · perguntas ${m.perguntas_por_pedido ?? 'lote'} · ${m.data}`));
  escrever('| tarefa | pergunta | respostas | mudaram de rótulo | maior variação de p | variação média | acertos em cada |');
  escrever('|---|---|---|---|---|---|---|');
  for (const l of r.perguntas) {
    const acertos = medicoes.map(m => m.linhas?.find(x => x.tarefa === l.tarefa && x.pergunta === l.pergunta)?.ok ?? '-').join(' / ');
    escrever(`| ${l.tarefa} | ${l.pergunta} | ${l.casos} | ${l.mudaram} (${(100 * l.mudaram / l.casos).toFixed(1)}%)${l.ids.length ? ' ' + l.ids.join(' ') : ''} | ${l.maior_variacao.toFixed(3)} | ${l.variacao_media.toFixed(4)} | ${acertos} |`);
  }
  escrever(`Total: ${r.total.mudaram} de ${r.total.casos} respostas mudaram (${porcento(r.total.mudaram, r.total.casos)}; ${(100 * r.total.mudaram / (r.total.casos || 1)).toFixed(2)}%) · maior variação ${r.total.maior_variacao.toFixed(3)}`);
  return { codigo: 0, resultado: r };
}

if (executadoDireto(import.meta.url)) sairCom(Promise.resolve().then(() => rodarComparacao({ argv: process.argv.slice(2) })));
