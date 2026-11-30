/* Sabotagem do PR "o Zero explica os adicionais e o aviso do conselho vai na fala seguinte" (30/11/2026): cada mutação TEM de derrubar o
   teste novo (docs/testes/zero-adicionais-aviso.test.mjs); o arquivo volta ao que era no fim. Rode SOZINHA (mexe em arquivos de api/).
   node docs/sabota-zero-adicionais.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const TESTE = 'docs/testes/zero-adicionais-aviso.test.mjs';
const MUTACOES = [
  ['o aviso volta a ser mandado mesmo depois de dito (some a condição do aviso já dito)', 'api/_vendas/agente.mjs', " && !jaDitoNaConversa.includes('aviso_do_conselho')", ''],
  ['o aviso nunca é a vez (avisarAgora ignorado)', 'api/_vendas/zero.mjs', '...(avisarAgora ? {', '...(false ? {'],
  ['o prompt perde as frases dos adicionais', 'api/_vendas/consultor.mjs', ".filter(([k, a]) => !a.fora_do_automatico && a.em_preparo !== true && typeof FRASE_DO_EXTRA[k] === 'string')", '.filter(() => false)'],
  ['o prompt explica também o que está em preparo', 'api/_vendas/consultor.mjs', ".filter(([k, a]) => !a.fora_do_automatico && a.em_preparo !== true && typeof FRASE_DO_EXTRA[k] === 'string')", ".filter(([k, a]) => !a.fora_do_automatico && typeof FRASE_DO_EXTRA[k] === 'string')"],
  ['a fala do valor volta a levar o aviso', 'api/_vendas/consultor.mjs', 'nesta fala não fale do conselho nem diga "informativo": o aviso do conselho', 'nesta fala fale do conselho dentro da frase do formato: o aviso do conselho'],
  ['o detector de "aviso dado" não vê a sigla', 'api/_vendas/zero.mjs', '(?:conselho|cro|crm|crp|crn|crefito|oab|', '(?:conselho|cro|crm|crp|crn|crefito|'],
  ['o aviso dito pelo motivo da recusa não conta', 'api/_vendas/zero.mjs', "['aviso_do_conselho', /\\bregras de propaganda\\b|", "['aviso_do_conselho', /\\bnunca_acontece\\b|"]
];

let falhou = 0;
for (const [nome, arq, de, para] of MUTACOES) {
  const original = readFileSync(arq, 'utf8');
  if (original.split(de).length !== 2) { console.log('NÃO ACHEI o trecho de: ' + nome); falhou++; continue; }
  try {
    writeFileSync(arq, original.replace(de, () => para));
    const r = spawnSync(process.execPath, ['--test', TESTE], { encoding: 'utf8' });
    const derrubou = r.status !== 0;
    console.log((derrubou ? 'PEGOU  ' : 'PASSOU DIREITO (ruim) ') + nome);
    if (!derrubou) falhou++;
  } finally { writeFileSync(arq, original); }
}
console.log(falhou ? '\n' + falhou + ' mutação(ões) escaparam' : '\nTodas as mutações foram pegas');
process.exit(falhou ? 1 : 0);
