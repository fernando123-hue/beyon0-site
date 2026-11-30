/* O Zero explica os adicionais com a frase da tela e o aviso do conselho vai na fala SEGUINTE à do valor (dono, 30/11/2026):
   (1) "O Zero tem capacidade de explicar bem sobre todos os adicionais?": ele só conhecia o nome; agora o prompt traz, para cada adicional
       automático, a MESMA frase do catálogo da tela (api/_vendas/catalogo.mjs, uma fonte só), nunca a dos que estão em preparo ou fora do automático.
   (2) opção (a) da fala do preço em saúde e advocacia: a fala do valor fica com valor, formato, prazo e uma pergunta (no máximo 4 frases) e o
       aviso do conselho vai na PRÓXIMA fala, que o código marca (avisar_agora) quando o valor já foi dito e o aviso ainda não.
   npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { montarSistema, TURNO_DO_VALOR } from '../../api/_vendas/consultor.mjs';
import { estadoParaModelo } from '../../api/_vendas/agente.mjs';
import { FRASES } from '../../api/_vendas/catalogo.mjs';
import { avisoRegulado, nichoRegulado, jaDito } from '../../api/_vendas/zero.mjs';

const REGRAS = JSON.parse(fs.readFileSync(new URL('../fase2/regras-rascunho-v1.json', import.meta.url), 'utf8'));

test('adicionais: o prompt traz a frase da tela de cada adicional automático (mesma fonte), e só dos que se vendem', () => {
  const s = montarSistema(REGRAS);
  const automaticos = Object.entries(REGRAS.adicionais).filter(([k, a]) => !a.fora_do_automatico && a.em_preparo !== true && typeof FRASES[k] === 'string');
  assert.ok(automaticos.length >= 10, 'a tabela tem vários adicionais com frase');
  for (const [k, a] of automaticos) assert.ok(s.includes('- ' + a.nome + ': ' + FRASES[k]), 'falta a frase de ' + k);
  /* os que estão em preparo ou fora do automático seguem como estavam: sem a frase de venda */
  for (const [k, a] of Object.entries(REGRAS.adicionais)) {
    if (a.em_preparo === true || a.fora_do_automatico) assert.ok(!s.includes('- ' + a.nome + ': ' + FRASES[k]), 'não explica o que não se vende: ' + k);
  }
  assert.match(s, /O que cada adicional é \(explique só quando perguntarem/);
  assert.match(s, /não acrescente função, quantidade, prazo nem preço que a frase não diz/);
});

test('opção (a): a fala do valor não leva o aviso do conselho; ele vai na próxima mensagem', () => {
  assert.doesNotMatch(TURNO_DO_VALOR, /dentro da frase do formato/);
  assert.doesNotMatch(TURNO_DO_VALOR, /meia frase/);
  assert.match(TURNO_DO_VALOR, /nesta fala não fale do conselho/);
  assert.match(TURNO_DO_VALOR, /vai na sua PRÓXIMA mensagem/);
  assert.match(TURNO_DO_VALOR, /até 4 frases curtas/, 'o limite de frases segue');
  const s = montarSistema(REGRAS);
  assert.match(s, /na sua PRÓXIMA fala depois do valor/);
  assert.doesNotMatch(s, /em meia frase na frase do formato, que o site é informativo/);
  for (const texto of ['sou dentista', 'sou advogado', 'tenho uma clínica de estética']) {
    const o = avisoRegulado(nichoRegulado(texto)).orientacao;
    assert.match(o, /PRÓXIMA fala depois do valor/, texto);
    assert.doesNotMatch(o, /dentro da frase do formato/, texto);
    assert.match(o, /nada de "como pede a OAB"/, texto);
  }
});

test('o código sabe quando é a vez do aviso: valor dito e aviso ainda não', () => {
  const falas = textos => textos.map(conteudo => ({ papel: 'agente', conteudo }));
  assert.ok(!jaDito(falas(['Oi! Me conta do escritório.'])).includes('valor_dito'));
  const soValor = jaDito(falas(['O seu fica R$ 7.900, com entrada de R$ 3.160 por Pix, e sai em 13 dias úteis. Que caso chega mais?']));
  assert.ok(soValor.includes('valor_dito') && !soValor.includes('aviso_do_conselho'));
  for (const aviso of ['O site é informativo, porque as regras de propaganda são do conselho.', 'Vale conferir com a OAB o que pode aparecer.', 'Vale conferir também com o seu CRO.']) {
    assert.ok(jaDito(falas(['Fica R$ 7.900.', aviso])).includes('aviso_do_conselho'), aviso);
  }
  assert.ok(!jaDito(falas(['Fica R$ 7.900. Quer conferir o prazo?'])).includes('aviso_do_conselho'), 'conferir o prazo não é o aviso');
});

test('ESTADO: com o valor dito e sem aviso, o nicho regulado recebe avisar_agora; depois do aviso, não; fora de nicho, nada', () => {
  const base = { briefing: { negocio: { segmento: 'advocacia' } }, etapa: 'estimativa', regras: REGRAS, regulado: nichoRegulado('sou advogado'),
    estimativa: { prazo_dias: 13, fase: 'unica', detalhes: { itens: [] } } };
  const pendente = estadoParaModelo({ ...base, jaDitoNaConversa: ['valor_dito'] });
  assert.match(pendente, /"avisar_agora":"O valor já foi dito e o aviso do conselho ainda não/);
  assert.ok(!estadoParaModelo({ ...base, jaDitoNaConversa: ['valor_dito', 'aviso_do_conselho'] }).includes('avisar_agora'), 'o aviso já saiu: não repete');
  assert.ok(!estadoParaModelo({ ...base, jaDitoNaConversa: [] }).includes('avisar_agora'), 'no turno do valor ainda não');
  assert.ok(!estadoParaModelo({ ...base, regulado: null, jaDitoNaConversa: ['valor_dito'] }).includes('avisar_agora'), 'fora de nicho regulado nada muda');
});
