/* Desenho sob medida, Fase 3: o limite de saída da reação (a mesma chamada do Haiku da anotação) tem de caber na reação MAIS CHEIA, com as peças, o lugar e a
   lacuna somados (Fase 2). Se o modelo for cortado no meio, o JSON não fecha e a anotação inteira se perde. Sem chamada paga: o tamanho vem do pior JSON
   possível pelo esquema real (anotação no máximo, ajuste, 5 códigos mais longos do lugar, lugar, lacuna mais longa) e a estimativa de tokens é pelo pior
   caso (2 caracteres por token, JSON com sublinhado e acento), com folga de 40% por o tokenizador do modelo não ser conhecido aqui. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import P from '../../js/cena-pecas.js';
import { PAPEIS } from '../../api/_ia/config.mjs';
import { ANOTACAO_MAX, PECAS_DO_AJUSTE } from '../../api/_vendas/reacao.mjs';
import { TIPOS_DE_LACUNA } from '../../api/_vendas/reacao-pecas.mjs';

const maior = lista => lista.reduce((m, x) => (String(x).length > String(m).length ? x : m), '');
const CARACTERES_POR_TOKEN_PIOR_CASO = 2, FOLGA = 1.4;

function reacaoMaisCheia(lugar) {
  const codigos = P.pecasDoLugar(lugar).slice().sort((a, b) => b.length - a.length).slice(0, P.PECAS_MAX);
  return JSON.stringify({
    anotacao: 'ã'.repeat(ANOTACAO_MAX), entendeu: true, ajuste: { acao: 'entra', peca: maior(PECAS_DO_AJUSTE) },
    pecas: codigos, lugar_pecas: lugar, lacuna: maior(TIPOS_DE_LACUNA)
  });
}

test('a reação mais cheia (5 peças, lugar, lacuna, ajuste e anotação no máximo) cabe no limite de saída com folga', () => {
  const limite = PAPEIS.reacao.max_tokens;
  for (const l of P.LUGARES_NOVOS) {
    const json = reacaoMaisCheia(l);
    const estimado = Math.ceil(json.length / CARACTERES_POR_TOKEN_PIOR_CASO);
    assert.ok(estimado * FOLGA <= limite, l + ': ' + json.length + ' caracteres, até ~' + estimado + ' tokens (x' + FOLGA + ' = ' + Math.ceil(estimado * FOLGA) + '), limite ' + limite);
  }
});

test('o limite não cresce à toa: a reação é uma frase e uma lista curta (teto 400)', () => {
  assert.ok(PAPEIS.reacao.max_tokens <= 400);
});
