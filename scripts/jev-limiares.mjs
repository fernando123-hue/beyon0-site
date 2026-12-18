/* O VARREDOR DE LIMIAR (sem rede): com as probabilidades gravadas, quanto cada pergunta de sim ou não erra em cada limiar.
   Escolhe SÓ no conjunto de ajuste; o arquivo escolhido é gravado, vai para um commit, e depois se confere uma vez noutro
   conjunto, sem escolher nada.

     node scripts/jev-limiares.mjs escolher <medicao-do-gabarito.json> --saida <limiares.json>
     node scripts/jev-limiares.mjs conferir <limiares.json> <medicao-de-outro-conjunto.json>

   Regra, escrita antes de ver resultado: custo = 3 x falso "não" + 1 x falso "sim". Só sai do 0,5 quem ganhar 2 pontos ou
   mais; empate fica no limiar mais perto de 0,5 (e, entre dois à mesma distância, no mais baixo, que cuida mais). */
import { readFileSync, writeFileSync } from 'node:fs';
import { perguntasDe } from '../api/_classificador/perguntas.mjs';
import { TAREFAS, certaDe } from './gabarito-lib.mjs';
import { ErroDeUso, carregarCasos, executadoDireto, sairCom } from './medir-jev.mjs';

export const LIMIARES_TESTADOS = Object.freeze(Array.from({ length: 19 }, (_, i) => Number(((i + 1) * 0.05).toFixed(2))));
const PADRAO = 0.5;
const PESO_FALSO_NAO = 3;
const GANHO_MINIMO = 2;
const REGRA = `custo = ${PESO_FALSO_NAO} x falso "não" + falso "sim"; sai do ${PADRAO} só com ganho de ${GANHO_MINIMO} ou mais; empate perto de ${PADRAO}`;

/* as perguntas de sim ou não, cada uma com os pares (certa, probabilidade) dos casos que têm resposta */
function pares(gabaritos, sinais) {
  const doCaso = new Map(sinais.filter(s => s.sinais).map(s => [s.tarefa + '|' + s.id, s.sinais]));
  return TAREFAS.flatMap(tarefa => Object.entries(perguntasDe(tarefa)).filter(([, p]) => p.tipo === 'sim_ou_nao').map(([pergunta]) => ({
    tarefa, pergunta,
    lista: gabaritos[tarefa].casos.flatMap(c => {
      const certa = certaDe(gabaritos[tarefa], c, pergunta);
      const s = doCaso.get(tarefa + '|' + c.id)?.[pergunta];
      return certa === undefined || !s ? [] : [{ certa, p: s.p_sim }];
    })
  }))).filter(x => x.lista.length > 0);
}

function contar(lista, limiar) {
  const falso_sim = lista.filter(x => x.certa === 'nao' && x.p >= limiar).length;
  const falso_nao = lista.filter(x => x.certa === 'sim' && x.p < limiar).length;
  return { limiar, falso_sim, falso_nao, custo: PESO_FALSO_NAO * falso_nao + falso_sim };
}

export const varrer = ({ gabaritos, sinais }) => pares(gabaritos, sinais).map(({ tarefa, pergunta, lista }) => ({ tarefa, pergunta, n: lista.length, por_limiar: LIMIARES_TESTADOS.map(t => contar(lista, t)) }));

function escolherUm(porLimiar) {
  const atual = porLimiar.find(x => x.limiar === PADRAO);
  const melhor = Math.min(...porLimiar.map(x => x.custo));
  if (atual.custo - melhor < GANHO_MINIMO) return atual;
  const distancia = x => Math.round(Math.abs(x.limiar - PADRAO) * 100);
  return porLimiar.filter(x => x.custo === melhor).sort((a, b) => distancia(a) - distancia(b) || a.limiar - b.limiar)[0];
}

/* caso sem resposta some da conta: numa medição incompleta o limiar sairia de um pedaço do conjunto */
function exigirInteira(medicao) {
  if (medicao.ensaio) throw new ErroDeUso('ensaio tem respostas falsas: não serve para limiar');
  if (medicao.completa !== true) throw new ErroDeUso('medição incompleta: não serve para escolher nem para conferir limiar');
}

export function escolherLimiares(medicao, gabaritos) {
  exigirInteira(medicao);
  if (medicao.conjunto !== 'gabarito') throw new ErroDeUso('limiar só se escolhe no conjunto de ajuste (gabarito); este é ' + medicao.conjunto);
  const linhas = varrer({ gabaritos, sinais: medicao.sinais });
  const escolhas = linhas.map(l => ({ tarefa: l.tarefa, pergunta: l.pergunta, n: l.n, em_05: l.por_limiar.find(x => x.limiar === PADRAO), escolhido: escolherUm(l.por_limiar) }));
  return {
    escolhido_em: 'gabarito', medicao: medicao.data ?? null, modelo: medicao.modelo ?? null, fio: medicao.fio ?? null, regra: REGRA,
    limiares: Object.fromEntries(escolhas.map(e => [e.pergunta, e.escolhido.limiar])),
    detalhe: escolhas
  };
}

export function conferirLimiares(congelado, medicao, gabaritos) {
  exigirInteira(medicao);
  if (medicao.conjunto === 'gabarito') throw new ErroDeUso('conferir no próprio conjunto de ajuste não confere nada');
  if (congelado.fio !== medicao.fio || congelado.modelo !== medicao.modelo) throw new ErroDeUso(`limiar escolhido com ${congelado.modelo} ${congelado.fio} não vale para medição ${medicao.modelo} ${medicao.fio}`);
  return pares(gabaritos, medicao.sinais).filter(x => Object.hasOwn(congelado.limiares, x.pergunta)).map(({ tarefa, pergunta, lista }) => ({
    tarefa, pergunta, n: lista.length, limiar: congelado.limiares[pergunta], em_05: contar(lista, PADRAO), no_limiar: contar(lista, congelado.limiares[pergunta])
  }));
}

export function rodarLimiares({ argv, escrever = console.log }) {
  const ler = a => JSON.parse(readFileSync(a, 'utf8'));
  const [acao, primeiro, segundo, destino] = argv;
  if (acao === 'escolher' && primeiro && segundo === '--saida' && destino) {
    const medicao = ler(primeiro);
    const r = escolherLimiares(medicao, carregarCasos('gabarito'));
    writeFileSync(destino, JSON.stringify(r, null, 2) + '\n');
    escrever(`Escolhido no gabarito (${r.fio}). Regra: ${r.regra}`);
    escrever('| pergunta | casos | falso "sim" / "não" em 0,5 | limiar escolhido | falso "sim" / "não" nele |');
    escrever('|---|---|---|---|---|');
    for (const e of r.detalhe) escrever(`| ${e.pergunta} | ${e.n} | ${e.em_05.falso_sim} / ${e.em_05.falso_nao} | ${e.escolhido.limiar} | ${e.escolhido.falso_sim} / ${e.escolhido.falso_nao} |`);
    return { codigo: 0 };
  }
  if (acao === 'conferir' && primeiro && segundo) {
    const medicao = ler(segundo);
    const r = conferirLimiares(ler(primeiro), medicao, carregarCasos(medicao.conjunto));
    escrever(`Conferência no conjunto ${medicao.conjunto} (${medicao.fio}), com o limiar já congelado`);
    escrever('| pergunta | casos | falso "sim" / "não" em 0,5 | limiar | falso "sim" / "não" nele |');
    escrever('|---|---|---|---|---|');
    for (const l of r) escrever(`| ${l.pergunta} | ${l.n} | ${l.em_05.falso_sim} / ${l.em_05.falso_nao} | ${l.limiar} | ${l.no_limiar.falso_sim} / ${l.no_limiar.falso_nao} |`);
    return { codigo: 0 };
  }
  throw new ErroDeUso('uso: escolher <medicao-do-gabarito.json> --saida <limiares.json>  |  conferir <limiares.json> <medicao.json>');
}

if (executadoDireto(import.meta.url)) sairCom(Promise.resolve().then(() => rodarLimiares({ argv: process.argv.slice(2) })));
