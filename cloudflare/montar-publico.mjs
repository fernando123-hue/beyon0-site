/* O QUE SOBE COMO ASSET: lista de PERMISSÃO (arquivo novo não sobe sem entrar aqui; o verificador acusa o 404 na
   prévia). Fonte: git ls-files (só o versionado). Sem git: erro, nunca "copia tudo".
   Nos .html copiados, cada JS/CSS local ganha ?v=<hash do conteúdo>: o _headers dá cache curto a /js/* e /css/* e o HTML
   novo nunca junta JS/CSS velho (docs/testes/travessia-cache.test.mjs). O HTML do repositório não muda; vendor/ fica como
   está (tem o próprio cache) e endereço externo não é tocado.
   COMPACTAR (10/11, medido): o JS/CSS próprio sobe sem comentários e sem espaços, ANTES do hash. Os comentários do
   repositório (a memória do projeto) ficam onde estão; só a cópia publicada encolhe. Celular em 4G lento, 1ª visita,
   mediana de 7: 372 → 255 KB e LCP 3,25 → 2,80 s. Sem renomear nada (os scripts clássicos dividem globais entre si),
   sem baixar sintaxe (esnext). vendor/ já vem compactado e fica intacto. Falha de compactação é erro de montagem. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

/* O SUPABASE DE CADA AMBIENTE na CSP do /orcamento (envio das fotos direto para o armazenamento): o repositório traz o
   endereço EXATO da produção, que é o que vale sem variável. O Workers Builds preenche WORKERS_CI_BRANCH; fora da branch
   producao (staging e prévias) a cópia publicada leva o projeto de ensaio. Sem curinga: uma página injetada não manda
   arquivo para o projeto de um estranho. Endereço de projeto não é segredo (vai no cabeçalho de toda visita). */
export const SUPABASE_PRODUCAO = 'prqazutpncgjgurkuotz';
export const SUPABASE_ENSAIO = 'iydhpnmtegdzayaiboif';
export const projetoDoAmbiente = env => (env && env.WORKERS_CI_BRANCH && env.WORKERS_CI_BRANCH !== 'producao' ? SUPABASE_ENSAIO : SUPABASE_PRODUCAO);
const endereco = projeto => 'https://' + projeto + '.supabase.co/';
function trocarProjeto(destino, arquivos, projeto) {
  if (projeto !== SUPABASE_PRODUCAO && projeto !== SUPABASE_ENSAIO) throw new Error('montar-publico: projeto do Supabase desconhecido: ' + projeto);
  if (projeto === SUPABASE_PRODUCAO) return;
  for (const a of arquivos.filter(x => x === '_headers' || x.endsWith('.html'))) {
    const alvo = path.join(destino, a);
    const texto = fs.readFileSync(alvo, 'utf8');
    const temProducao = texto.includes(endereco(SUPABASE_PRODUCAO));
    /* o formato do endereço mudou e a troca não pegaria nada: erro, nunca um ensaio calado com o banco de produção */
    if (!temProducao && a === '_headers') throw new Error('montar-publico: _headers sem o endereço de produção, nada a trocar pelo de ensaio');
    if (temProducao) fs.writeFileSync(alvo, texto.split(endereco(SUPABASE_PRODUCAO)).join(endereco(projeto)));
  }
}

const COMPACTAVEL = /^(js\/.+\.js|css\/.+\.css|[a-z0-9-]+\.css)$/;
export function compactar(arquivo, fonte) {
  const loader = arquivo.endsWith('.css') ? 'css' : 'js';
  const r = transformSync(fonte, { loader, minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, legalComments: 'none', target: 'esnext', charset: 'utf8', sourcefile: arquivo });
  if (r.warnings.length) throw new Error('montar-publico: ' + arquivo + ' compacta com aviso: ' + r.warnings.map(w => w.text).join(' | '));
  return r.code;
}

/* assinatura/: só as duas logos do e-mail sobem, pelo nome */
const PERMITIDOS = [/^[a-z0-9-]+\.html$/, /^[a-z0-9-]+\.css$/, /^css\//, /^js\//, /^vendor\//, /^assets\//, /^assinatura\/beyon-zero-(escura|clara)\.png$/, /^(robots\.txt|sitemap\.xml|favicon\.ico|_headers)$/];
const NEGADOS = [/^js\/nucleo\/lab\.js$/, /^vendor\/three\/(entrada\.js|README\.md)$/, /^assets\/README\.txt$/, /(^|\/)\.env/, /\.(sql|dump|7z|log)$/];
export const ehPublico = arq => PERMITIDOS.some(r => r.test(arq)) && !NEGADOS.some(r => r.test(arq));

const TAMANHO_DO_HASH = 10;
/* atributo src/href (não data-src) com caminho local (sem esquema, sem //), entre aspas, terminado em .js/.css, sem query */
const REFERENCIA = /(\s)(src|href)=(["'])(\.\/)?(\/?)([a-z0-9_][a-z0-9_./-]*\.(?:js|css))\3/g;
/* depois da troca, qualquer src/href local de JS/CSS sem ?v (fora vendor/) é erro: a montagem nunca o deixa passar calada */
const QUALQUER = /\s(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi;
const externa = u => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(u);

function versionarHtml(html, pagina, { destino, publicos, hashes }) {
  const saida = html.replace(REFERENCIA, (inteira, espaco, atributo, aspas, ponto, barra, caminho) => {
    const arquivo = barra ? caminho : path.posix.join(path.posix.dirname(pagina), caminho);
    if (arquivo.startsWith('vendor/')) return inteira;
    if (!publicos.has(arquivo)) throw new Error('montar-publico: ' + pagina + ' pede ' + barra + caminho + ', que não sobe (seria 404 no ar)');
    if (!hashes.has(arquivo)) hashes.set(arquivo, createHash('sha256').update(fs.readFileSync(path.join(destino, arquivo))).digest('hex').slice(0, TAMANHO_DO_HASH));
    return espaco + atributo + '=' + aspas + (ponto || '') + barra + caminho + '?v=' + hashes.get(arquivo) + aspas;
  });
  for (const [, u] of saida.matchAll(QUALQUER)) {
    if (externa(u) || !/\.(js|css)([?#]|$)/i.test(u) || /^(\.\/|\/)?vendor\//.test(u) || /\?v=[0-9a-f]+$/.test(u)) continue;
    throw new Error('montar-publico: ' + pagina + ' pede ' + u + ' sem ?v (a montagem só versiona "js/x.js", "/css/x.css", "./x.css" entre aspas, sem query)');
  }
  return saida;
}

export function montarPublico({ raiz, destino, arquivos, projeto = SUPABASE_PRODUCAO }) {
  fs.rmSync(destino, { recursive: true, force: true });
  const copiados = arquivos.filter(ehPublico);
  for (const a of copiados) {
    const alvo = path.join(destino, a);
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    if (COMPACTAVEL.test(a)) fs.writeFileSync(alvo, compactar(a, fs.readFileSync(path.join(raiz, a), 'utf8')));
    else fs.copyFileSync(path.join(raiz, a), alvo);
  }
  const contexto = { destino, publicos: new Set(copiados), hashes: new Map() };
  for (const pagina of copiados.filter(a => a.endsWith('.html'))) {
    const alvo = path.join(destino, pagina);
    fs.writeFileSync(alvo, versionarHtml(fs.readFileSync(alvo, 'utf8'), pagina, contexto));
  }
  trocarProjeto(destino, copiados, projeto);
  return copiados;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {   /* (só quando rodado como comando) */
  const raiz = process.cwd();
  const arquivos = execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8' }).split('\0').filter(Boolean);
  const projeto = projetoDoAmbiente(process.env);
  const n = montarPublico({ raiz, destino: path.join(raiz, 'publico'), arquivos, projeto }).length;
  console.log('[montar-publico] ' + n + ' arquivos em publico/ (Supabase: ' + (projeto === SUPABASE_PRODUCAO ? 'produção' : 'ensaio') + ')');
}
