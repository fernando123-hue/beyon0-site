/* ==========================================================================
   O BLOQUEIO DE SAÚDE do Jev (TypeSafe). Antes de o texto de um turno ir ao Jev, este filtro procura sinal de saúde: se achar,
   o turno INTEIRO não vai (nem a mensagem do visitante, nem a resposta do consultor). Motivo: dado de saúde é sensível (LGPD,
   art. 11), o legítimo interesse não o cobre, e a página de privacidade promete que a nossa trava tenta não enviar esse texto.
   • Melhor esforço, de propósito: lista de palavras e o nicho da sessão. Não pega todo jeito de escrever; a página diz isso.
   • Falso positivo só custa uma leitura a menos (a sombra só mede). Falso negativo é o risco, por isso a lista é larga.
   • O texto é limpo como o portão limpa (protegerTexto): sem acento, largura total e compatibilidade (NFKD), sem caractere
     de formato, uso privado ou substituto. Assim "cânc​er" com um caractere invisível no meio não escapa e depois chega
     inteiro ao Jev.
   • Devolve sim ou não. Nunca guarda nem devolve o trecho que casou: o texto não vai a log nem ao banco.
   • Só olha os textos do turno, não o histórico da conversa.
   ========================================================================== */
import { CHAVES_DE_SAUDE, nichoRegulado } from '../_vendas/zero.mjs';

/* sem acento, sem largura total ("ｓａｕｄｅ"), sem invisível (zero-width, hífen suave), em minúsculas */
const base = t => String(t ?? '').normalize('NFKD').replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, '').replace(/[̀-ͯ]/g, '').toLowerCase();

/* começo de palavra; o fim livre só onde a raiz é longa e sem ambiguidade. Raízes curtas (dor, pain, avc, aids...) pedem fim de palavra:
   "dor" não pega "dormir" nem "corredor"; "pain" não pega "painel" */
const RAIZ_LONGA = [
  'saude', 'doenca', 'doente', 'sintoma', 'diagnostic', 'tratamento', 'remedio', 'medicament', 'cirurgi', 'cancer', 'tumor',
  'diabet', 'hipertens', 'depress', 'ansiedade', 'gravidez', 'gestante', 'gravida', 'covid', 'internad', 'internacao',
  'hospital', 'quimioterap', 'radioterap', 'psiquiatr', 'psicolog', 'terapia', 'terapeuta', 'deficiencia', 'alergi', 'cronic',
  'plano de saude', 'convenio', 'leucemia', 'anorexia', 'bulimia', 'epilepsia', 'autis', 'infarto', 'pressao alta', 'vacina',
  'clinica', 'doutor', 'health', 'disease', 'illness', 'doctor', 'medical', 'therap', 'symptom',
  'medicin', 'consultorio', 'farmaci', 'dentist', 'odont', 'enferm', 'fisioterap', 'nutricion', 'fonoaudi', 'ginecolog', 'pediatr',
  'cardiolog', 'dermatolog', 'ortoped', 'oftalmolog', 'neurolog', 'urolog', 'endocrin', 'oncolog', 'febre', 'gripe', 'infec',
  'prontuario', 'prescri', 'receita medic', 'epilep', 'asma', 'colesterol', 'obesidade', 'suicid', 'transtorno', 'bipolar',
  'esquizofren', 'burnout', 'menopausa', 'gestacao', 'aborto', 'hormon'
];
const RAIZ_CURTA = ['dor', 'dores', 'medico', 'medica', 'medicos', 'medicas', 'exame', 'exames', 'paciente', 'pacientes', 'laudo', 'laudos',
  'hiv', 'aids', 'avc', 'tdah', 'pain', 'sick'];
const SINAL = new RegExp('(?:^|[^a-z0-9])(?:' + RAIZ_LONGA.join('|') + '|(?:' + RAIZ_CURTA.join('|') + ')(?![a-z0-9]))', 'i');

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
