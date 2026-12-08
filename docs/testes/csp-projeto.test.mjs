/* O endereço EXATO do Supabase na CSP do /orcamento, por ambiente: o repositório traz o da produção; a montagem do
   staging e das prévias troca pelo do projeto de ensaio. Sem curinga em lugar nenhum. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { montarPublico, projetoDoAmbiente, SUPABASE_PRODUCAO, SUPABASE_ENSAIO } from '../../cloudflare/montar-publico.mjs';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const ARQUIVOS = ['orcamento.html', 'sites.html', '_headers'];
const enderecos = texto => [...texto.matchAll(/https:\/\/[^\s;"']*supabase\.co[^\s;"']*/g)].map(m => m[0]);
const envio = projeto => 'https://' + projeto + '.supabase.co/storage/v1/object/upload/sign/';

/* monta só os arquivos que levam a CSP; os JS/CSS que as páginas pedem entram junto para o versionamento não reclamar */
function montar(projeto) {
  const destino = mkdtempSync(path.join(tmpdir(), 'bz-csp-'));
  const fontes = ARQUIVOS.filter(a => a.endsWith('.html')).map(a => readFileSync(path.join(RAIZ, a), 'utf8')).join('\n');
  const pedidos = [...fontes.matchAll(/(?:src|href)="(?:\.\/|\/)?((?:js|css|vendor)\/[^"?#]+\.(?:js|css)|[a-z0-9-]+\.css)"/g)].map(m => m[1]);
  montarPublico({ raiz: RAIZ, destino, arquivos: [...new Set([...ARQUIVOS, ...pedidos])], ...(projeto ? { projeto } : {}) });
  const ler = a => readFileSync(path.join(destino, a), 'utf8');
  const saida = { orcamento: ler('orcamento.html'), cabecalhos: ler('_headers') };
  rmSync(destino, { recursive: true, force: true });
  return saida;
}

test('o ambiente decide o projeto: só um build do Workers fora da producao usa o de ensaio', () => {
  assert.equal(projetoDoAmbiente({}), SUPABASE_PRODUCAO, 'sem variável vale a produção');
  assert.equal(projetoDoAmbiente(undefined), SUPABASE_PRODUCAO);
  assert.equal(projetoDoAmbiente({ WORKERS_CI_BRANCH: 'producao' }), SUPABASE_PRODUCAO);
  assert.equal(projetoDoAmbiente({ WORKERS_CI_BRANCH: 'main' }), SUPABASE_ENSAIO);
  assert.equal(projetoDoAmbiente({ WORKERS_CI_BRANCH: 'uma-branch' }), SUPABASE_ENSAIO);
  assert.notEqual(SUPABASE_PRODUCAO, SUPABASE_ENSAIO);
});

test('a montagem de produção leva só o endereço exato da produção', () => {
  const { orcamento, cabecalhos } = montar();
  assert.deepEqual(enderecos(cabecalhos), [envio(SUPABASE_PRODUCAO)]);
  assert.deepEqual(enderecos(orcamento), [envio(SUPABASE_PRODUCAO)]);
});

test('a montagem do ensaio troca nos dois lugares e não deixa o de produção', () => {
  const { orcamento, cabecalhos } = montar(SUPABASE_ENSAIO);
  assert.deepEqual(enderecos(cabecalhos), [envio(SUPABASE_ENSAIO)]);
  assert.deepEqual(enderecos(orcamento), [envio(SUPABASE_ENSAIO)]);
});

test('um projeto fora dos dois conhecidos faz a montagem falhar', () => {
  assert.throws(() => montar('aaaaaaaaaaaaaaaaaaaa'), /projeto/i);
});

test('no ensaio, um _headers sem o endereço de produção faz a montagem falhar em vez de não trocar nada', () => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'bz-csp-raiz-'));
  const destino = mkdtempSync(path.join(tmpdir(), 'bz-csp-'));
  try {
    writeFileSync(path.join(raiz, '_headers'), "/orcamento\n  Content-Security-Policy: connect-src 'self'\n");
    assert.throws(() => montarPublico({ raiz, destino, arquivos: ['_headers'], projeto: SUPABASE_ENSAIO }), /endereço de produção/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
    rmSync(destino, { recursive: true, force: true });
  }
});
