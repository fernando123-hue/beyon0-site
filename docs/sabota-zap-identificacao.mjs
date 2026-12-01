/* Sabotagem do PR "a linha de identificação do Zero no Zap" (30/11/2026): cada mutação TEM de derrubar o teste novo
   (docs/testes/zap-identificacao.test.mjs); o arquivo volta ao que era no fim. Rode SOZINHA (mexe em arquivos de api/ e docs/).
   node docs/sabota-zap-identificacao.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const TESTE = 'docs/testes/zap-identificacao.test.mjs';
const R = 'api/_whatsapp/responder.mjs';
const ENVIO = String.raw`avisar ? AVISO_IA + '\n\n' + z.texto : z.texto`;
const MUTACOES = [
  /* a linha some */
  ['a linha deixa de ser posta (o código não garante mais)', R, ENVIO, 'z.texto'],
  ['a linha vem DEPOIS da resposta', R, ENVIO, String.raw`avisar ? z.texto + '\n\n' + AVISO_IA : z.texto`],
  ['a linha vira só o "Oi!" (texto trocado no código do Zap)', R, 'export const AVISO_IA = IDENTIFICACAO_ZAP;', "export const AVISO_IA = 'Oi!';"],
  ['o texto do dono muda uma palavra', 'api/_vendas/zero.mjs', 'Pode falar comigo do jeito que falaria com uma pessoa, eu entendo.', 'Pode escrever comigo do jeito que falaria com uma pessoa, eu entendo.'],
  /* a linha se repete */
  ['a linha vai em TODA resposta', R, 'const avisar = !!s.linhaPendente;', 'const avisar = true;'],
  ['a linha não é "gasta" depois de enviada (as rodadas e a gravação da conversa)', R, 'if (avisar) s.linhaPendente = false;', ''],
  /* a linha em conversa já iniciada */
  ['a linha vai também em conversa que já tem sessão gravada', R, 'const avisar = !!s.linhaPendente;', 'const avisar = !!s.linhaPendente || !!s.conversa_id;'],
  ['conversa retomada (sessão perdida) vale como nova: a linha volta', R, 'const jaRespondida = !!vez.conversa_id;', 'const jaRespondida = false;'],
  ['conversa nova pede a linha sempre, mesmo já respondida', R, 's.linhaPendente = !jaRespondida;', 's.linhaPendente = true;'],
  ['quem nunca recebeu a linha (1ª entrega falhou) passa a valer como respondido', R, 'const jaRespondida = !!vez.conversa_id;', 'const jaRespondida = !!vez.visitante_id;'],
  ['a conversa é gravada mesmo sem a linha entregue', R, 'const conversa = s.conversa_id && !s.linhaPendente ?', 'const conversa = s.conversa_id ?'],
  ['o contato já respondido é trocado por visitante sem conversa quando a conversa nova não abre', R, 's.refresh && !semConversaNova ? {', 's.refresh ? {'],
  /* o modelo e a avaliação */
  ['o modelo volta a ver o aviso antigo/abertura da tela no Zap', 'api/_vendas/agente.mjs', 'canal === CANAL_ZAP ? IDENTIFICACAO_ZAP : ABERTURA_PADRAO', 'ABERTURA_PADRAO'],
  ['o prompt do Zap não diz que a linha fica fora da conta de frases', 'api/_vendas/consultor.mjs', ' Ela não conta nas suas frases.', ''],
  ['o prompt do Zap deixa o modelo cumprimentar de novo', 'api/_vendas/consultor.mjs', 'não cumprimente de novo, não se apresente e não repita a linha', 'cumprimente e se apresente de novo'],
  ['a avaliação conta a linha nas frases e nos caracteres do modelo', 'docs/avaliacao/consultor.mjs', 'const semALinhaDoZap = r => (r.startsWith(IDENTIFICACAO_ZAP) ?', 'const semALinhaDoZap = r => (false ?'],
  ['a avaliação não reprova mais o modelo que cumprimenta de novo', 'docs/avaliacao/consultor.mjs', "['não cumprimenta nem se reapresenta', r => !/", "['não cumprimenta nem se reapresenta', r => true || !/"],
  /* o aceite não muda */
  ['o texto a2 do aceite ganha a linha (muda o texto e o hash)', 'api/_vendas/aceite.mjs', 'export const TEXTO_ACEITE_ZAP = R.ACEITE_ZAP.texto;', "export const TEXTO_ACEITE_ZAP = 'Oi! Eu sou o Zero. ' + R.ACEITE_ZAP.texto;"],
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
