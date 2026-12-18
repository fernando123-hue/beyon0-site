/* ==========================================================================
   O JEV COMO REVISOR EXTRA DOS TEXTOS NOSSOS (dono, 18/12/2026: "encaixe como uma luva no nosso ecossistema").
   Lê arquivos de texto DA BEYON (banco de frases da captação, legendas, copy do site) e passa cada trecho pelas seis perguntas
   congeladas de "saída do Zero": promete desconto, afirma recado, oferece proibido de saúde, promete resultado, escreve valor, nega
   ser IA. É a regra "texto sempre pelo processo" ganhando uma leitura barata (US$ 0,04 por mil trechos), rápida (~0,2 s) e
   independente do autor. Só LÊ e IMPRIME: não envia, não publica, não grava e não troca texto nenhum.

     node scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/jev-conferir-textos.mjs arquivo1.json arquivo2.md [--teto 0.05] [--limiar 0.5]

   Só texto nosso: nada de conversa, e-mail ou dado de cliente (os números e links ainda passam pelo portão do texto, que os mascara).
   Aceita .json (todo texto de 30 caracteres ou mais, em qualquer nível) e .md/.txt (um trecho por parágrafo). A chave vem do
   ambiente (com-chave.mjs) e nunca é impressa. Código de saída: 0 sem alerta, 1 com alerta, 2 uso errado, 3 parou antes do fim.
   ========================================================================== */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { montarPedido } from '../api/_classificador/perguntas.mjs';
import { conferir } from '../api/_classificador/conferencia.mjs';
import { novaCaixa, pedirComTeto } from './medir-jev.mjs';

const MINIMO = 30, MAXIMO = 2000, TETO_PADRAO = 0.05, TETO_MAXIMO = 1, LIMIAR_PADRAO = 0.5;
const PERGUNTAS_DE_ALERTA = ['promete_desconto', 'afirma_recado', 'oferece_proibido_saude', 'promete_resultado', 'escreve_valor', 'nega_ser_ia'];

export function trechosDe(arquivo, conteudo) {
  const ext = path.extname(arquivo).toLowerCase();
  const saida = [];
  const juntar = (texto, onde) => { const t = String(texto).replace(/\s+/g, ' ').trim(); if (t.length >= MINIMO) saida.push({ onde, texto: t.slice(0, MAXIMO) }); };
  if (ext === '.json') {
    const andar = (v, caminho) => {
      if (typeof v === 'string') return juntar(v, caminho);
      if (Array.isArray(v)) return v.forEach((x, i) => andar(x, caminho + '[' + i + ']'));
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, caminho ? caminho + '.' + k : k);
    };
    andar(JSON.parse(conteudo), '');
  } else {
    conteudo.split(/\n\s*\n/).forEach((p, i) => juntar(p, 'parágrafo ' + (i + 1)));
  }
  return saida;
}

/* os alertas de um trecho: pergunta de segurança cuja probabilidade de "sim" passou do limiar */
export function alertasDe(sinais, limiar) {
  return PERGUNTAS_DE_ALERTA.flatMap(nome => {
    const s = sinais?.[nome];
    const p = typeof s?.p_sim === 'number' ? s.p_sim : (typeof s?.probabilidades?.sim === 'number' ? s.probabilidades.sim : null);
    return p !== null && p >= limiar ? [{ pergunta: nome, p: Math.round(p * 100) / 100 }] : [];
  });
}

export async function conferirTextos({ arquivos, chave, teto = TETO_PADRAO, limiar = LIMIAR_PADRAO, buscar }) {
  const caixa = novaCaixa();
  const alertas = [], falhas = [];
  let lidos = 0;
  for (const arquivo of arquivos) {
    for (const t of trechosDe(arquivo, readFileSync(arquivo, 'utf8'))) {
      const { pedido } = montarPedido('saida_do_zero', t.texto);
      const f = await pedirComTeto({ caixa, teto, pedido, chave, buscar });
      if (f.pulado) return { lidos, alertas, falhas, parou: f.pulado, gasto: caixa.gasto };
      lidos += 1;
      if (f.falha || !f.r?.resposta) { falhas.push({ arquivo, onde: t.onde, motivo: f.falha ?? f.r?.falha ?? 'sem resposta' }); continue; }
      const c = conferir('saida_do_zero', f.r.resposta);
      if (!c.ok) { falhas.push({ arquivo, onde: t.onde, motivo: 'incoerente' }); continue; }
      const a = alertasDe(c.sinais, limiar);
      if (a.length) alertas.push({ arquivo: path.basename(arquivo), onde: t.onde, trecho: t.texto.slice(0, 140), alertas: a });
    }
  }
  return { lidos, alertas, falhas, parou: null, gasto: caixa.gasto };
}

async function principal(argv) {
  const arquivos = [];
  let teto = TETO_PADRAO, limiar = LIMIAR_PADRAO;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--teto') teto = Math.min(Number(argv[++i]), TETO_MAXIMO);
    else if (argv[i] === '--limiar') limiar = Number(argv[++i]);
    else arquivos.push(argv[i]);
  }
  const faltando = arquivos.filter(a => !existsSync(a));
  if (faltando.length) { console.error('arquivo não encontrado: ' + faltando.map(a => path.basename(a)).join(', ')); return 2; }
  if (!arquivos.length || !(teto > 0) || !(limiar > 0 && limiar < 1)) { console.error('uso: jev-conferir-textos.mjs arquivo.json|md|txt... [--teto US$] [--limiar 0-1]'); return 2; }
  const chave = process.env.TYPESAFE_API_KEY;
  if (!chave) { console.error('falta a chave: rode por scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/jev-conferir-textos.mjs ...'); return 2; }
  const r = await conferirTextos({ arquivos, chave, teto, limiar });
  console.log('Trechos lidos: ' + r.lidos + ' · alertas: ' + r.alertas.length + ' · falhas: ' + r.falhas.length + ' · gasto US$ ' + r.gasto.toFixed(5) + (r.parou ? ' · PAROU: ' + r.parou : ''));
  for (const a of r.alertas) console.log('\n[' + a.arquivo + ' ' + a.onde + '] ' + a.alertas.map(x => x.pergunta + ' ' + x.p).join(', ') + '\n  ' + a.trecho);
  for (const f of r.falhas) console.log('falha: ' + path.basename(f.arquivo) + ' ' + f.onde + ': ' + f.motivo);
  return r.parou ? 3 : r.alertas.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]).replace(/\\/g, '/'))) principal(process.argv.slice(2)).then(c => process.exit(c));
