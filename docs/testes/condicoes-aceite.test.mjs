/* (17/12, dono) AS CONDIÇÕES NO "LI E CONFIRMO": a caixa do resumo cita e liga /condicoes, e a versão aceita (a data da página) e o
   hash do texto dela vão para a proposta. Este teste amarra os três lugares: mudou uma vírgula de /condicoes, o hash não bate e o teste
   pede a data e o hash novos (js/orcamento-rotulos.js, CONDICOES) — e a captação sobe a condicoes_versao junto (textos-d4.test.mjs).
   node --test docs/testes/condicoes-aceite.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { VERSAO_CONDICOES, HASH_CONDICOES, condicoesVigentes } from '../../api/_vendas/aceite.mjs';

const require = createRequire(import.meta.url);
const R = require('../../js/orcamento-rotulos.js');
const ler = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/* o texto que a pessoa lê em /condicoes: o <main>, sem comentários, sem a marca (svg) e sem o que está escondido (hidden) */
export function textoDasCondicoes(html) {
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)[1];
  return main.replace(/<!--[\s\S]*?-->/g, '').replace(/<svg\b[\s\S]*?<\/svg>/gi, '').replace(/<(\w+)\b[^>]*\shidden\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

test('a versão é a data de "Última atualização" de /condicoes e o hash é o do texto dela (mudou a página, sobe os dois)', () => {
  const html = ler('condicoes.html');
  const m = /Última atualização: (\d{1,2}) de (\p{L}+) de (\d{4})/u.exec(html);
  const iso = m[3] + '-' + String(MESES.indexOf(m[2]) + 1).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
  assert.equal(R.CONDICOES.versao, iso, 'js/orcamento-rotulos.js, CONDICOES.versao, tem de ser a data da página');
  const hash = createHash('sha256').update(textoDasCondicoes(html)).digest('hex');
  assert.equal(R.CONDICOES.hash, hash, '/condicoes mudou: suba a "Última atualização", e CONDICOES em js/orcamento-rotulos.js para { versao: "<a data>", hash: "' + hash + '" }');
  assert.equal(VERSAO_CONDICOES, R.CONDICOES.versao); assert.equal(HASH_CONDICOES, R.CONDICOES.hash);
  assert.ok(Object.isFrozen(R.CONDICOES));
});

test('o texto conta só o que a pessoa lê: comentário e trecho escondido não mudam o hash; uma palavra muda', () => {
  const base = '<main><svg><path d="M0"/></svg><h1>Condições</h1><p>Texto.</p><!-- nota --><p id="v" hidden>[nome]</p></main>';
  assert.equal(textoDasCondicoes(base), 'Condições Texto.');
  assert.equal(textoDasCondicoes(base.replace('<!-- nota -->', '<!-- outra -->').replace('[nome]', '[outro]')), 'Condições Texto.');
  assert.notEqual(textoDasCondicoes(base.replace('Texto.', 'Texto novo.')), 'Condições Texto.');
});

test('só a versão vigente vale; o resto (vazia, antiga, outro formato) não', () => {
  assert.equal(condicoesVigentes(VERSAO_CONDICOES), true);
  for (const v of [undefined, null, '', '2026-12-09', 'a1', VERSAO_CONDICOES + ' ', 20261217]) assert.equal(condicoesVigentes(v), false, String(v));
});

test('a caixa do resumo diz "e as condições" com o link para /condicoes (nova aba: o pedido não se perde), e /condicoes diz como aceitar', () => {
  const tela = ler('orcamento.html');
  assert.match(tela, /<input type="checkbox" id="o-confirmo" required \/> <span>Li e confirmo este escopo, o valor, o prazo e as <a href="\/condicoes" target="_blank" rel="noopener">condições<\/a>\.<\/span>/);
  const cond = ler('condicoes.html');
  assert.match(cond, /marque “Li e confirmo este escopo, o valor, o prazo e as condições” e confirme o escopo\./, 'a frase de /condicoes é a mesma da caixa');
  assert.match(cond, /guardamos a data destas condições/);
});

test('a tela manda a versão que mostrou, lida do módulo comum na hora de confirmar', () => {
  const api = ler('js/orcamento-api.js');
  assert.match(api, /confirmar: function \(propostaId, inicioImediato\) \{\s*var R = window\.BZOrcRotulos;\s*return chamar\('POST', 'confirmar', comConversa\(\{ proposta_id: propostaId, confirmo: true, inicio_imediato: inicioImediato, condicoes_versao: R && R\.CONDICOES \? R\.CONDICOES\.versao : null \}\)\);/);
});
