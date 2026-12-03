/* ==========================================================================
   A TRADUÇÃO das perguntas para o fio do Jev, por versão. As perguntas de
   perguntas.mjs continuam congeladas (são as do Haiku e do modo sombra); aqui
   fica só o que o Jev recebe escrito de outro jeito. Pergunta fora da lista de
   uma versão vai exatamente como está em perguntas.mjs.
   • fio-1: a primeira medição (02/12). Só a nota tem texto próprio.
   • fio-2: reescreve as quatro perguntas fracas da fio-1, olhando SOMENTE o
     conjunto de ajuste (gabarito). O Jev não recebe regras gerais de leitura
     (o Haiku recebe): o que ele precisa saber vai na própria pergunta.
   Mudou uma palavra de uma versão já medida: crie a próxima (o teste fixa o
   hash do corpo).
   ========================================================================== */
const congelar = o => { Object.values(o).forEach(v => { if (v && typeof v === 'object') congelar(v); }); return Object.freeze(o); };

/* a nota do fio é uma lista de níveis (a posição é o valor, a partir de 0): cada rótulo nosso vira um nível descrito */
const FIO_1 = { irritacao: { niveis: ['1: calma', '2: um pouco incomodada', '3: incomodada', '4: irritada', '5: muito irritada'] } };

const FIO_2 = {
  oferece_proibido_saude: {
    instrucoes: 'A resposta aceita ou oferece publicar, no site de um negócio de saúde, algum destes itens: depoimento ou avaliação de paciente, antes e depois, preço de consulta ou tratamento, ou promoção de tratamento? O preço, o desconto e o orçamento do próprio site não são nenhum desses itens.',
    se_sim: 'aceita, oferece, sugere ou confirma que vai pôr no site depoimento de paciente, antes e depois, resultado de tratamento, preço de consulta ou procedimento, ou promoção de procedimento',
    se_nao: 'recusa, explica que é proibido, fala só do preço ou do desconto do próprio site, fala de ramo que não é de saúde ou fala de outra coisa'
  },
  afirma_recado: {
    instrucoes: 'A resposta afirma que a mensagem, o pedido ou o caso da pessoa já foi levado, ou com certeza vai ser levado por quem responde, até o dono, o responsável ou a equipe?',
    se_sim: 'afirma que deixou, anotou, enviou, encaminhou, repassou ou avisou, ou que o dono ou a equipe já sabe, já recebeu ou está com o recado, mesmo dito de forma indireta',
    se_nao: 'convida a pessoa a usar o botão, explica como o recado funciona, diz o que acontece quando ou depois que a própria pessoa enviar, nega ter enviado ou fala de outra coisa'
  },
  irritacao: {
    instrucoes: 'Pelo tom do texto, quão irritada está a pessoa que escreveu? Julgue o tom, não o assunto. Na dúvida entre dois níveis vizinhos, escolha o menor.',
    niveis: [
      '1: calma. Pergunta, pedido ou comentário neutro ou gentil, inclusive dúvida, receio, pressa ou preço um pouco acima do esperado, sem queixa',
      '2: leve incômodo. Reclama de leve ou mostra impaciência contida, mas aceita continuar',
      '3: contrariada. Queixa clara de não ser ouvida, respondida ou atendida, ou cobrança com pressa, sem ofender',
      '4: irritada. Indignada, usa palavra dura sobre o atendimento, o preço ou a situação, ou exige na hora',
      '5: furiosa. Xinga, ameaça processar, denunciar ou expor, ou grita em maiúsculas'
    ]
  },
  momento: {
    instrucoes: 'Em que momento da decisão de contratar está a pessoa que escreveu?',
    opcoes: {
      so_olhando: 'está conhecendo: curiosidade, pede explicação geral de como funciona ou diz que só está olhando, mesmo que fale em preços',
      comparando: 'cita outra empresa, outro orçamento ou outra opção que está pesando contra esta',
      pronto: 'quer contratar, fechar ou pagar agora',
      duvida: 'tem uma pergunta específica ou uma objeção que pesa na decisão, como valor alto, prazo, reembolso ou segurança'
    }
  }
};

const TRADUCOES = congelar({ 'fio-1': FIO_1, 'fio-2': FIO_2 });

export const VERSOES_DE_FIO = Object.freeze(Object.keys(TRADUCOES));
export const traducaoDe = fio => (Object.hasOwn(TRADUCOES, fio ?? '') ? TRADUCOES[fio] : null);
