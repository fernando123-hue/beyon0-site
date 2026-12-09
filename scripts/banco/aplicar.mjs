/* Aplica no banco de PRODUÇÃO as migrations que já estão na main (dono, 08/12/2026). Quem chama é o workflow "Banco",
   só depois da CI verde da main (docs/PROCESSO.md, passo 5). Na máquina de ninguém: a senha mora no GitHub.
   - Cada arquivo roda inteiro numa transação, junto com o registro dele; deu erro, nada fica pela metade.
   - Migration que apaga ou perde dado não roda (riscos.mjs): volta ao dono, e nada depois dela roda.
   - O repositório é público, então o registro do GitHub também: aqui sai o nome do arquivo, o código do erro e a
     linha. A mensagem do banco nunca sai, porque pode trazer dado de cliente. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { riscosDoSql } from './riscos.mjs';

/* tudo até aqui foi aplicado à mão, pelo SQL Editor */
export const ATE_AQUI_A_MAO = '20261207120000';
/* arquivos DEPOIS do corte que alguém aplicou à mão (os que voltam ao dono): entram aqui por PR */
export const A_MAO = Object.freeze([]);

const NOME = /^\d{14}_[a-z0-9_]+\.sql$/;
const TABELA = 'privado.migracoes_automaticas';
const PREPARO = `
  create table if not exists ${TABELA} (
    arquivo text primary key, sha256 text not null, commit_sha text not null, aplicada_em timestamptz not null default now());
  alter table ${TABELA} enable row level security;
  revoke all on table ${TABELA} from public, anon, authenticated, service_role;`;

const resumo = sql => createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');

export function lerMigrations(pasta) {
  return fs.readdirSync(pasta).filter(f => NOME.test(f)).sort()
    .map(nome => ({ nome, sql: fs.readFileSync(path.join(pasta, nome), 'utf8') }));
}

export function planejar({ arquivos, registradas, aMao = A_MAO }) {
  const depoisDoCorte = arquivos
    .filter(a => a.nome.slice(0, 14) > ATE_AQUI_A_MAO && !aMao.includes(a.nome))
    .map(a => ({ ...a, sha256: resumo(a.sql) }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  return {
    pendentes: depoisDoCorte.filter(a => !registradas.has(a.nome)),
    alteradas: depoisDoCorte.filter(a => registradas.has(a.nome) && registradas.get(a.nome) !== a.sha256).map(a => a.nome)
  };
}

async function lerRegistro(banco) {
  const [t] = await banco.consultar('select to_regclass($1) is not null as existe', [TABELA]);
  if (!t.existe) return new Map();
  const linhas = await banco.consultar(`select arquivo, sha256 from ${TABELA}`, []);
  return new Map(linhas.map(l => [l.arquivo, l.sha256]));
}

/* a linha do arquivo onde o banco apontou o erro, quando ele aponta */
const linhaDoErro = (sql, posicao) => (posicao ? ', linha ' + sql.slice(0, Number(posicao)).split('\n').length : '');

async function aplicarUma(banco, m, commit) {
  await banco.executar('begin');
  try {
    await banco.executar("set local lock_timeout = '10s'; set local statement_timeout = '120s'");
    await banco.consultar("select pg_advisory_xact_lock(hashtext('beyon.migracoes'))", []);
    const ja = await banco.consultar(`select 1 from ${TABELA} where arquivo = $1`, [m.nome]);
    if (ja.length) { await banco.executar('rollback'); return false; }
    await banco.executar(m.sql);
    await banco.consultar(`insert into ${TABELA} (arquivo, sha256, commit_sha) values ($1, $2, $3)`, [m.nome, m.sha256, commit]);
    await banco.executar('commit');
    return true;
  } catch (erro) {
    await banco.executar('rollback').catch(() => {});   // (a conexão pode ter caído; o banco desfaz sozinho)
    throw new Error(`${m.nome} falhou (código ${erro.code || 'sem código'}${linhaDoErro(m.sql, erro.position)}). Nada dela ficou no banco.`);
  }
}

export async function rodar({ banco, arquivos, modo, commit, log, aMao = A_MAO }) {
  if (modo !== 'conferir' && modo !== 'aplicar') throw new Error('modo desconhecido');
  const { pendentes, alteradas } = planejar({ arquivos, registradas: await lerRegistro(banco), aMao });
  if (alteradas.length) throw new Error(`${alteradas.join(', ')} mudou depois de aplicada: correção é migration nova.`);
  log(pendentes.length ? 'Falta aplicar: ' + pendentes.map(m => m.nome).join(', ') : 'Nada para aplicar: o banco está em dia.');
  const aplicadas = [];
  if (modo === 'aplicar' && pendentes.length) {
    await banco.executar(PREPARO);
    for (const m of pendentes) {
      const riscos = riscosDoSql(m.sql);
      if (riscos.length) throw new Error(`${m.nome} não roda sozinha, é do dono.\n  ${riscos.join('\n  ')}`);
      if (await aplicarUma(banco, m, commit)) { aplicadas.push(m.nome); log('Aplicada: ' + m.nome); }
    }
  }
  return { pendentes: pendentes.map(m => m.nome), aplicadas };
}

/* endereço público do projeto (o mesmo da tela "Connect" da Supabase, Session pooler); o segredo é só a senha */
const ENDERECO = Object.freeze({
  host: 'aws-1-sa-east-1.pooler.supabase.com', port: 5432, database: 'postgres', user: 'postgres.prqazutpncgjgurkuotz'
});

async function principal() {
  const senha = (process.env.BANCO_SENHA || '').trim();
  if (!senha) throw new Error('Falta a senha do banco no GitHub (ação do dono: guardar-senha-do-banco).');
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  const { default: pg } = await import('pg');   // (só aqui: os testes usam o PGlite)
  const cliente = new pg.Client({
    ...ENDERECO, password: senha, connectionTimeoutMillis: 15000,
    ssl: { ca: fs.readFileSync(path.join(aqui, 'supabase-ca.crt'), 'utf8'), rejectUnauthorized: true, servername: ENDERECO.host }
  });
  cliente.on('error', () => {});   // (queda no meio aparece no comando que falhar)
  try { await cliente.connect(); }
  catch (erro) { throw new Error(`Não conectou no banco (código ${erro.code || 'sem código'}).`); }
  try {
    await rodar({
      banco: {
        executar: async sql => { await cliente.query(sql); },
        consultar: async (sql, params) => (await cliente.query(sql, params)).rows
      },
      arquivos: lerMigrations(path.join(aqui, '../../supabase/migrations')),
      modo: process.env.MODO || 'conferir',
      commit: process.env.COMMIT || 'sem-commit',
      log: linha => console.log(linha)
    });
  } finally { await cliente.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch(erro => {
    /* só as mensagens escritas aqui; um erro inesperado pode carregar dado do banco */
    const nossa = erro.constructor === Error && !erro.code;
    console.error('::error::' + (nossa ? erro.message.replace(/\n/g, '%0A') : `Falha inesperada (código ${erro.code || 'sem código'}).`));
    process.exitCode = 1;
  });
}
