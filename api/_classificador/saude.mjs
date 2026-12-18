/* ==========================================================================
   O BLOQUEIO DE SAÚDE do Jev (TypeSafe). Antes de o texto de um turno ir ao Jev, este filtro procura sinal de saúde: se achar,
   o turno INTEIRO não vai (nem a mensagem do visitante, nem a resposta do consultor). Motivo: dado de saúde é sensível (LGPD,
   art. 11), o legítimo interesse não o cobre, e a página de privacidade promete que a nossa trava tenta não enviar esse texto.
   • Melhor esforço, de propósito: lista de palavras e o nicho da sessão. Não pega todo jeito de escrever; a página diz isso.
   • Falso positivo só custa uma leitura a menos (a sombra só mede). Falso negativo é o risco, por isso a lista é larga.
   • Devolve sim ou não. Nunca guarda nem devolve o trecho que casou: o texto não vai a log nem ao banco.
   ========================================================================== */
import { CHAVES_DE_SAUDE, nichoRegulado } from '../_vendas/zero.mjs';

/* sem acento e em minúsculas: "saúde", "Saude" e "SAÚDE" são a mesma coisa */
const base = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RADICAIS = [
  'saude', 'doenca', 'doente', 'sintoma', 'diagnostic', 'tratamento', 'remedio', 'medicament', 'medic[oa]s?', 'cirurgi',
  'cancer', 'tumor', 'diabet', 'hipertens', 'depress', 'ansiedade', 'gravidez', 'gestante', 'gravida', 'hiv', 'covid',
  'dores?', 'exames?', 'pacientes?', 'laudos?', 'internad', 'internacao', 'hospital', 'quimioterap', 'radioterap',
  'psiquiatr', 'psicolog', 'terapia', 'terapeuta', 'deficiencia', 'alergi', 'cronic', 'plano de saude', 'convenio'
];
/* começo de palavra (não casa no meio: "dor" não pega "corredor"); o resto da palavra é livre */
const SINAL = new RegExp('(?:^|[^a-z0-9])(?:' + RADICAIS.join('|') + ')', 'i');

/* textos: a mensagem do visitante, a saída do modelo e a resposta final; nicho: o da sessão (regulado ou null) */
export function temSinalDeSaude({ textos = [], nicho = null } = {}) {
  const chave = typeof nicho === 'string' ? nicho : nicho?.chave;
  if (chave && CHAVES_DE_SAUDE.has(chave)) return true;
  return textos.some(t => {
    if (typeof t !== 'string' || t.trim() === '') return false;
    const regulado = nichoRegulado(t);
    return (regulado && CHAVES_DE_SAUDE.has(regulado.chave)) || SINAL.test(base(t));
  });
}
