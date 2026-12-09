/* Aplica no banco de PRODUÇÃO as migrations que já estão na main (dono, 08/12/2026). Quem chama é o workflow "Banco",
   só depois da CI verde da main (docs/PROCESSO.md, passo 5). Na máquina de ninguém: a senha mora no GitHub.
   - Cada arquivo roda inteiro numa transação, junto com o registro dele; deu erro, nada fica pela metade.
   - Migration que apaga ou perde dado não roda: volta ao dono, e nada depois dela roda. Duas travas: a leitura do
     texto (riscos.mjs) e, antes de confirmar, o próprio banco (linha apagada ou trocada, tabela ou coluna que sumiu).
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

/* o que existe no banco: cada tabela com o arquivo físico dela (muda no truncate e na reescrita) e cada coluna */
const RETRATO = `
  select c.oid::int8::text as tabela, c.relfilenode::int8::text as fisico, a.attnum::int4 as coluna
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relkind in ('r', 'p', 'm') and n.nspname <> 'information_schema' and left(n.nspname, 3) <> 'pg_'`;
const LINHAS_MEXIDAS = 'select coalesce(sum(n_tup_upd + n_tup_del), 0)::int4 as n from pg_stat_xact_user_tables';
const TRANSACAO = 'select pg_current_xact_id()::text as id';

const resumo = sql => createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
const eDoDono = (nome, motivos) => new Error(`${nome} não roda sozinha, é do dono.\n  ${motivos.join('\n  ')}`);

export function lerMigrations(pasta) {
  const sqls = fs.readdirSync(pasta).filter(f => f.toLowerCase().endsWith('.sql')).sort();
  const tortos = sqls.filter(f => !NOME.test(f));
  if (tortos.length) throw new Error(`${tortos.join(', ')} está com nome fora do padrão e ficaria sem aplicar.`);
  return sqls.map(nome => ({ nome, sql: fs.readFileSync(path.join(pasta, nome), 'utf8') }));
}

export function planejar({ arquivos, registradas, aMao = A_MAO }) {
  const nomes = new Set(arquivos.map(a => a.nome));
  const sumidas = [...registradas.keys()].filter(nome => !nomes.has(nome));
  if (sumidas.length) throw new Error(`${sumidas.join(', ')} já foi aplicada e sumiu da pasta (apagada ou renomeada).`);
  const depoisDoCorte = arquivos
    .filter(a => a.nome.slice(0, 14) > ATE_AQUI_A_MAO && !aMao.includes(a.nome))
    .map(a => ({ ...a, sha256: resumo(a.sql) }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const pendentes = depoisDoCorte.filter(a => !registradas.has(a.nome));
  const ultima = [...registradas.keys()].sort().at(-1) ?? '';
  const atrasadas = pendentes.filter(a => a.nome < ultima).map(a => a.nome);
  if (atrasadas.length) throw new Error(`${atrasadas.join(', ')} é mais antiga que ${ultima}, já aplicada: renomeie com a data de hoje.`);
  return {
    pendentes,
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

async function fotografar(banco) {
  const linhas = await banco.consultar(RETRATO, []);
  const [mexidas] = await banco.consultar(LINHAS_MEXIDAS, []);
  const [transacao] = await banco.consultar(TRANSACAO, []);
  return {
    tabelas: new Set(linhas.map(l => `${l.tabela}:${l.fisico}`)),
    colunas: new Set(linhas.map(l => `${l.tabela}.${l.coluna}`)),
    mexidas: mexidas.n,
    transacao: transacao.id
  };
}

/* o que a migration estragou, comparando antes e depois; vazio = pode confirmar */
function perdas(antes, depois) {
  const falta = (de, em) => [...de].some(x => !em.has(x));
  return [
    depois.mexidas > antes.mexidas && 'apagou ou trocou linhas que já existiam',
    falta(antes.tabelas, depois.tabelas) && 'apagou, esvaziou ou reescreveu uma tabela',
    falta(antes.colunas, depois.colunas) && 'removeu uma coluna'
  ].filter(Boolean);
}

async function aplicarUma(banco, m, commit) {
  let confirmando = false;
  await banco.executar('begin');
  try {
    await banco.executar("set local lock_timeout = '10s'; set local statement_timeout = '120s'; set local standard_conforming_strings = on");
    await banco.consultar("select pg_advisory_xact_lock(hashtext('beyon.migracoes'))", []);
    const ja = await banco.consultar(`select 1 from ${TABELA} where arquivo = $1`, [m.nome]);
    if (ja.length) { await banco.executar('rollback'); return false; }
    const antes = await fotografar(banco);
    await banco.executar(m.sql);
    await banco.executar('set constraints all immediate');   // (gatilho adiado dispara agora, antes da conferência)
    const depois = await fotografar(banco);
    if (depois.transacao !== antes.transacao)
      throw Object.assign(new Error(`${m.nome} encerrou a transação no meio: confira no banco o que ficou antes de rodar de novo.`), { nossa: true });
    const estragos = perdas(antes, depois);
    if (estragos.length) throw Object.assign(eDoDono(m.nome, estragos), { nossa: true });
    await banco.consultar(`insert into ${TABELA} (arquivo, sha256, commit_sha) values ($1, $2, $3)`, [m.nome, m.sha256, commit]);
    confirmando = true;
    await banco.executar('commit');
    return true;
  } catch (erro) {
    await banco.executar('rollback').catch(() => {});   // (a conexão pode ter caído; o banco desfaz sozinho)
    if (erro.nossa) throw erro;
    const resto = confirmando
      ? 'A queda foi na confirmação: confira no banco se ela entrou antes de rodar de novo.'
      : 'Nada dela ficou no banco.';
    throw new Error(`${m.nome} falhou (código ${erro.code || 'sem código'}${linhaDoErro(m.sql, erro.position)}). ${resto}`);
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
      if (riscos.length) throw eDoDono(m.nome, riscos);
      if (await aplicarUma(banco, m, commit)) { aplicadas.push(m.nome); log('Aplicada: ' + m.nome); }
    }
  }
  return { pendentes: pendentes.map(m => m.nome), aplicadas };
}

/* "conferir" com coisa faltando sai vermelho: verde quer dizer banco em dia */
export const codigoDeSaida = (modo, { pendentes }) => (modo === 'conferir' && pendentes.length ? 1 : 0);

/* endereço público do projeto (o mesmo da tela "Connect" da Supabase, Session pooler); o segredo é só a senha */
const ENDERECO = Object.freeze({
  host: 'aws-1-sa-east-1.pooler.supabase.com', port: 5432, database: 'postgres', user: 'postgres.prqazutpncgjgurkuotz'
});

const AQUI = path.dirname(fileURLToPath(import.meta.url));

async function conectarNaSupabase(senha) {
  const { default: pg } = await import('pg');   // (só aqui: os testes usam o PGlite)
  const cliente = new pg.Client({
    ...ENDERECO, password: senha, connectionTimeoutMillis: 15000,
    ssl: { ca: fs.readFileSync(path.join(AQUI, 'supabase-ca.crt'), 'utf8'), rejectUnauthorized: true, servername: ENDERECO.host }
  });
  cliente.on('error', () => {});   // (queda no meio aparece no comando que falhar)
  try { await cliente.connect(); }
  catch (erro) { throw new Error(`Não conectou no banco (código ${erro.code || 'sem código'}).`); }
  return cliente;
}

/* o que o workflow roda; devolve o código de saída */
export async function principal({ env = process.env, conectar = conectarNaSupabase, log = linha => console.log(linha) } = {}) {
  const senha = (env.BANCO_SENHA || '').trim();
  if (!senha) throw new Error('Falta a senha do banco no GitHub (ação do dono: ligar-banco-automatico).');
  const modo = env.MODO || 'conferir';
  const cliente = await conectar(senha);
  try {
    const resultado = await rodar({
      banco: {
        executar: async sql => { await cliente.query(sql); },
        consultar: async (sql, params) => (await cliente.query(sql, params)).rows
      },
      arquivos: lerMigrations(path.join(AQUI, '../../supabase/migrations')),
      modo,
      commit: env.COMMIT || 'sem-commit',
      log
    });
    return codigoDeSaida(modo, resultado);
  } finally { await cliente.end(); }
}

/* só as mensagens escritas aqui; um erro inesperado pode carregar dado do banco */
export const mensagemPublica = erro => (erro.constructor === Error && !erro.code
  ? erro.message.replace(/\n/g, '%0A')
  : `Falha inesperada (código ${erro.code || 'sem código'}).`);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then(
    codigo => { process.exitCode = codigo; },
    erro => { console.error('::error::' + mensagemPublica(erro)); process.exitCode = 1; });
}
