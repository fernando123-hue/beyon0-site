#!/usr/bin/env node
/* ==========================================================================
   Confere o "SEO básico e medição" de um site de cliente (docs/entrega/SEO-E-MEDICAO.md). Lê o robots.txt, o
   sitemap.xml e cada página do sitemap (mais a inicial). O `entregas.mjs no-ar` já roda isto sozinho e não marca
   o site no ar com falha; o `entregas.mjs previa` mostra o resultado sem barrar. À mão:

     node scripts/conferir-seo.mjs https://cliente.com.br                      o site no ar
     node scripts/conferir-seo.mjs https://v1.bz-c-xxxxxx.pages.dev --previa    a prévia (pode ter noindex)
     node scripts/conferir-seo.mjs --pasta <dir> --base https://cliente.com.br  os arquivos montados, sem rede

   Sai com código 1 se houver falha. Aviso não bloqueia: é para olhar e decidir.
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { conferirPorEndereco, enderecosDoSite, finalizar, relatorio } from './conferir-seo-lib.mjs';
import { paraTerminal } from './direcoes.mjs';   /* o texto vem do site (título, pergunta): nenhuma sequência de controle chega ao terminal */

function argumentos(argv) {
  const a = { previa: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pasta') a.pasta = argv[++i];
    else if (argv[i] === '--base') a.base = argv[++i];
    else if (argv[i] === '--previa') a.previa = true;
    else if (!a.base && /^https?:\/\//.test(argv[i])) a.base = argv[i];
    else throw new Error('argumento desconhecido: ' + argv[i]);
  }
  if (!a.base) throw new Error('uso: node scripts/conferir-seo.mjs <https://site> [--previa] | --pasta <dir> --base <https://site>');
  a.base = new URL('/', a.base).href;
  return a;
}

/* '/' → index.html; '/servicos' → servicos.html ou servicos/index.html (nunca fora da pasta) */
function arquivoDa(pasta, url) {
  const p = decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '');
  const candidatos = p === '' ? ['index.html'] : [p.slice(1) + '.html', path.join(p.slice(1), 'index.html'), p.slice(1)];
  const raiz = path.resolve(pasta) + path.sep;
  return candidatos.map(c => path.resolve(pasta, c)).find(f => f.startsWith(raiz) && fs.existsSync(f) && fs.statSync(f).isFile());
}

function pelaPasta({ pasta, base, previa }) {
  const ler = f => (fs.existsSync(path.join(pasta, f)) ? fs.readFileSync(path.join(pasta, f), 'utf8') : null);
  const robots = ler('robots.txt'), sitemap = ler('sitemap.xml');
  const paginas = enderecosDoSite(base, sitemap).map(url => {
    const f = arquivoDa(pasta, url);
    return f ? { url, html: fs.readFileSync(f, 'utf8') } : { url, faltou: true };
  });
  return { base, paginas: paginas.length, achados: finalizar({ base, dominio: new URL(base).host.replace(/^www\./, ''), robots, sitemap, paginas, previa }) };
}

async function principal() {
  const a = argumentos(process.argv.slice(2));
  const r = a.pasta ? pelaPasta(a) : await conferirPorEndereco({ url: a.base, previa: a.previa });
  const { falhas, avisos, linhas } = relatorio(r.achados);
  console.log('Conferência de SEO básico: ' + paraTerminal(r.base, 200) + (a.previa ? ' (prévia)' : '') + ' · ' + r.paginas + ' página(s)');
  linhas.forEach(l => console.log(paraTerminal(l, 400)));
  console.log(falhas.length ? '\n' + falhas.length + ' falha(s): o site ainda não cumpre o "SEO básico".' : '\nSem falha' + (avisos.length ? ' (' + avisos.length + ' aviso(s) para olhar).' : '.'));
  console.log('Fora do código (com o cliente, docs/entrega/SEO-E-MEDICAO.md §4): Search Console verificado com o sitemap enviado; GA4 recebendo visita depois do "sim".');
  process.exitCode = falhas.length ? 1 : 0;
}

principal().catch(e => { console.error(e.message); process.exitCode = 2; });
