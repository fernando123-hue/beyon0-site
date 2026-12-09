/* ==========================================================================
   DESENHO SOB MEDIDA, FASE 2: o campo `pecas` na reação do consultor (a mesma chamada do Haiku da anotação, sem chamada nova; cofre: 01 Empresa/
   Desenho sob medida do Orçamento - plano 2026-12-09.md; catálogo em js/cena-pecas.js, spec em docs/specs/2026-12-09-desenho-sob-medida-pecas.md).
   O modelo só ESCOLHE códigos do catálogo (e o tipo da palavra que ficou sem peça); ninguém escreve texto de desenho. Aqui ficam o contexto que a
   tela manda (ramo + lugar da cena, ambos códigos), o trecho do pedido e a CONFERÊNCIA da saída: só passa código que existe no catálogo E é do
   lugar da cena (quem confere é o próprio catálogo, P.validar), o resto é descartado em silêncio, nunca lança. A lacuna (nada casou) sai só como
   { ramo, tipo }, ambos de listas fechadas: nunca a palavra, nunca a frase dela. O texto da pessoa chega ao modelo pela mesma porta da anotação
   (textoParaReacao: redigir, limparMensagem e pareceInjecao em reacao.mjs) e nada daqui vai ao banco. NADA ligado na tela nesta fase (a Fase 3 liga).
   ========================================================================== */
import P from '../../js/cena-pecas.js';

const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ehObjeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
const LIDOS_MAX = 50;   /* lista gigante do modelo: só os primeiros são lidos; o custo não cresce com o tamanho dela */

/* os tipos de peça do catálogo, na ordem em que aparecem: o que a lacuna pode dizer */
export const TIPOS_DE_LACUNA = Object.freeze([...new Set(P.PECAS.map(c => P.TABELA[c].tipo))]);

const lugaresDoRamo = ramo => P.LUGARES_NOVOS.filter(l => P.LUGAR_INFO[l].ramos.includes(ramo));

/* corpo.pecas da tela -> { ramo, lugar } (lugar pode ser null: o modelo escolhe) ou null (nada de peça é pedido).
   Só campos próprios; lugar presente mas fora do catálogo ou que não combina com o ramo derruba tudo */
export function contextoDePecas(c) {
  try {
    if (!ehObjeto(c) || !tem(c, 'ramo')) return null;
    const ramo = c.ramo;
    if (typeof ramo !== 'string' || !P.RAMOS.includes(ramo)) return null;
    const lugar = tem(c, 'lugar') ? c.lugar : null;
    if (lugar === null || lugar === undefined) return lugaresDoRamo(ramo).length ? Object.freeze({ ramo, lugar: null }) : null;   /* sem lugar da tela e sem lugar do catálogo neste ramo: enum vazio, nada de peça é pedido */
    if (typeof lugar !== 'string' || !lugaresDoRamo(ramo).includes(lugar)) return null;
    return Object.freeze({ ramo, lugar });
  } catch (e) { return null; }
}

const descreve = l => P.pecasDoLugar(l).map(c => c + ' (' + P.TABELA[c].nome + ', ' + P.TABELA[c].tipo + ')').join(', ');
/* o trecho de instruções que se soma ao do pedido */
export function sistemaDePecas(ctx) {
  const regras = [
    'Se o texto diz que o negócio tem, usa ou vende algo que casa com uma destas peças, devolva em pecas só os códigos, até 5, na ordem em que a pessoa fala. Nunca invente código e nunca escreva outra coisa em pecas.',
    'Peça que ela nega ("não atendo gatos") não entra.',
    'Se ela fala de algo que não tem peça na lista, devolva em lacuna só o tipo (' + TIPOS_DE_LACUNA.join(', ') + '), nunca a palavra dela. Sem nada assim, lacuna vazia.'
  ];
  if (ctx.lugar) return ['O desenho do lugar dele é feito de peças prontas. Peças deste lugar (' + ctx.lugar + '): ' + descreve(ctx.lugar) + '.', ...regras].join('\n');
  const ls = lugaresDoRamo(ctx.ramo);
  return ['O desenho do lugar dele é feito de peças prontas. Escolha em lugar_pecas o lugar que combina com o negócio, ou vazio se nenhum combina; as peças são só as do lugar escolhido.',
    ...ls.map(l => 'Lugar ' + l + ': ' + descreve(l) + '.'), ...regras].join('\n');
}

/* o esquema do pedido com as peças somadas ao de base (o de base não muda) */
export function esquemaComPecas(base, ctx) {
  const lugares = ctx.lugar ? [ctx.lugar] : lugaresDoRamo(ctx.ramo);
  const codigos = [...new Set(lugares.flatMap(l => P.pecasDoLugar(l)))];
  const propriedades = {
    ...base.properties,
    pecas: { type: 'array', items: { type: 'string', enum: codigos } },
    ...(ctx.lugar ? {} : { lugar_pecas: { type: 'string', enum: [...lugares, ''] } }),
    lacuna: { type: 'string', enum: [...TIPOS_DE_LACUNA, ''] }
  };
  return { ...base, required: [...base.required, 'pecas', ...(ctx.lugar ? [] : ['lugar_pecas']), 'lacuna'], properties: propriedades };
}

/* json do modelo + o contexto -> { lugar, pecas, descartadas, lacuna } congelado. Sem contexto, nada passa. Nunca lança */
export function conferirPecas(json, ctx) {
  const vazio = Object.freeze({ lugar: null, pecas: Object.freeze([]), descartadas: 0, lacuna: null });
  try {
    if (!ctx) return vazio;
    const lido = k => (ehObjeto(json) && tem(json, k) ? json[k] : undefined);
    let lugar = ctx.lugar;
    if (!lugar) { const m = lido('lugar_pecas'); lugar = typeof m === 'string' && lugaresDoRamo(ctx.ramo).includes(m) ? m : null; }
    const t = lido('lacuna');
    const lacuna = typeof t === 'string' && TIPOS_DE_LACUNA.includes(t) ? Object.freeze({ ramo: ctx.ramo, tipo: t }) : null;
    const bruto = lido('pecas');
    const lista = Array.isArray(bruto) ? bruto.slice(0, LIDOS_MAX) : [];
    const pecas = [];
    let descartadas = 0;
    for (let i = 0; i < lista.length; i++) {
      const c = lista[i];
      /* quem confere é o catálogo: o código existe E é do lugar da cena */
      if (typeof c === 'string' && !pecas.includes(c) && pecas.length < P.PECAS_MAX && P.validar({ lugar, pecas: [c] }).ok) pecas.push(c);
      else descartadas++;
    }
    return Object.freeze({ lugar: lugar || null, pecas: Object.freeze(pecas), descartadas, lacuna });
  } catch (e) { return vazio; }
}
