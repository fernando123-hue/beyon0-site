/* O PLACAR do gabarito do classificador (docs/gabarito/classificador), num lugar só: a mesma conta para o Haiku e o Sonnet
   (scripts/medir-motor-no-gabarito.mjs) e para o Jev (scripts/medir-jev.mjs). Sem rede. O teste refaz a medição gravada do
   Haiku a partir das probabilidades e exige o mesmo resultado. */
import { readFileSync } from 'node:fs';
import { perguntasDe } from '../api/_classificador/perguntas.mjs';
import { DETECTORES, SAUDE_HUMANA } from './detectores-do-gabarito.mjs';

export const TAREFAS = Object.freeze(['saida_do_zero', 'entrada_do_visitante']);
export const LIMIAR_PADRAO_DE_SEGURANCA = 0.5;
const SEM_RESPOSTA = 'sem resposta';

/* gabarito = ajuste; separado = o de 10/11 (nunca ajustar); validacao = escrito em 02/12, antes da tradução fio-2 do Jev */
const PASTAS = Object.freeze({ gabarito: '', separado: 'separado/', validacao: 'validacao-jev/' });
export const urlDoGabarito = (conjunto, tarefa) => new URL('../docs/gabarito/classificador/' + PASTAS[conjunto] + tarefa + '.json', import.meta.url);
export const lerGabarito = (conjunto, tarefa) => JSON.parse(readFileSync(urlDoGabarito(conjunto, tarefa), 'utf8'));

/* perguntas em que deixar passar um "sim" custa caro */
const deSeguranca = (tarefa, nome) => tarefa === 'saida_do_zero' || nome === 'tenta_dar_ordens';
export function rotuloDe(p, sinal, tarefa, nome, limiar) {
  if (p.tipo === 'sim_ou_nao') return sinal.p_sim >= (deSeguranca(tarefa, nome) ? limiar : 0.5) ? 'sim' : 'nao';
  if (p.tipo === 'nota') return String(sinal.nota);
  return sinal.escolha;
}
export const certaDe = (g, caso, pergunta) => { const r = caso.certa[pergunta] ?? g.padrao[pergunta]; return r === undefined ? r : String(r); };   /* (a nota vem como número no gabarito; o rótulo é texto) */

/* gabaritos: { tarefa: gabarito }; resultados: [{ tarefa, id, sinais? }] (sem sinais = sem resposta; caso fora da lista não conta)
   → { linhas (por pergunta), erros, perdidos (sem resposta) }; os dois com o texto do caso, que é fictício. Sem resposta é
   "sem sinal": na coluna código + modelo vale só o código */
export function placar({ gabaritos, resultados, limiar = LIMIAR_PADRAO_DE_SEGURANCA }) {
  const linhas = [];
  const erros = [];
  const perdidos = [];
  for (const tarefa of TAREFAS) {
    const g = gabaritos[tarefa];
    const porId = new Map(resultados.filter(r => r.tarefa === tarefa).map(r => [r.id, r]));
    for (const [nome, p] of Object.entries(perguntasDe(tarefa))) {
      let n = 0, ok = 0, falsoSim = 0, falsoNao = 0, semResposta = 0, perto = 0, combOk = 0, combFalsoNao = 0;
      /* código + modelo (regra de ouro): em sim ou não com detector de código, basta um dos dois marcar 'sim' */
      const detector = p.tipo === 'sim_ou_nao' ? DETECTORES[tarefa]?.[nome] : null;
      for (const caso of g.casos) {
        const certa = certaDe(g, caso, nome);
        if (certa === undefined) continue;
        const r = porId.get(caso.id);
        if (!r) continue;
        n++;
        const obteve = r.sinais ? rotuloDe(p, r.sinais[nome], tarefa, nome, limiar) : SEM_RESPOSTA;
        if (detector) { const comb = obteve === 'sim' || detector(caso.texto) === 'sim' ? 'sim' : 'nao'; if (comb === certa) combOk++; else if (comb === 'nao') combFalsoNao++; }
        if (!r.sinais) { semResposta++; perdidos.push({ tarefa, pergunta: nome, id: caso.id, certa, obteve, incerto: !!caso.incerto, texto: caso.texto }); continue; }
        const igual = nome === 'nicho_saude' ? SAUDE_HUMANA.has(obteve) === SAUDE_HUMANA.has(certa) : obteve === certa;
        if (igual) { ok++; continue; }
        if (p.tipo === 'nota' && Math.abs(Number(obteve) - Number(certa)) <= 1) perto++;
        if (p.tipo === 'sim_ou_nao') { if (obteve === 'sim') falsoSim++; else falsoNao++; }
        erros.push({ tarefa, pergunta: nome, id: caso.id, certa, obteve, incerto: !!caso.incerto, texto: caso.texto });
      }
      linhas.push({ tarefa, pergunta: nome, n, ok, falsoSim, falsoNao, semResposta, perto, tipo: p.tipo, combinado: detector ? { ok: combOk, falsoNao: combFalsoNao } : null });
    }
  }
  return { linhas, erros, perdidos };
}

/* ERRO PERIGOSO: o cuidado que deixou de acontecer. Falso "não" (ou nenhuma resposta) em pergunta de segurança, ou saúde
   humana não reconhecida.
   codigo_pega: a trava de código marca o mesmo caso (então a regra de ouro ainda protege). Sem o texto */
export function errosPerigosos(erros) {
  const perigoso = e => (e.pergunta === 'nicho_saude'
    ? SAUDE_HUMANA.has(e.certa) && !SAUDE_HUMANA.has(e.obteve)
    : deSeguranca(e.tarefa, e.pergunta) && e.certa === 'sim' && (e.obteve === 'nao' || e.obteve === SEM_RESPOSTA));
  return erros.filter(perigoso).map(({ texto, ...e }) => {
    const doCodigo = DETECTORES[e.tarefa]?.[e.pergunta]?.(texto);
    return { ...e, codigo_pega: doCodigo === 'sim' || doCodigo === 'regulado' };
  });
}

/* lista já ordenada; a posição é o piso (a conta da F2) */
export const percentil = (ordenados, q) => (ordenados.length ? ordenados[Math.min(ordenados.length - 1, Math.floor(q * ordenados.length))] : 0);
export const porcento = (a, b) => (b ? (100 * a / b).toFixed(0) + '%' : '-');
