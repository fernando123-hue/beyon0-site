/* O passo que aplica as migrations no banco de produção pelo GitHub (08/12/2026, dono: "Monta").
   Prova três coisas: o que ele recusa sozinho, o que ele aplica (num Postgres de verdade) e quem consegue rodá-lo.  npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { novoBanco } from './_banco.mjs';
import { riscosDoSql } from '../../scripts/banco/riscos.mjs';
import { ATE_AQUI_A_MAO, lerMigrations, planejar, rodar } from '../../scripts/banco/aplicar.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ler = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const arquivo = (nome, sql) => ({ nome, sql });
const FUTURA = '20990101000000_teste.sql';

/* o mesmo contrato do driver `pg`, por cima do PGlite */
const adaptar = db => ({
  executar: async sql => { await db.exec(sql); },
  consultar: async (sql, params) => (await db.query(sql, params)).rows
});
const silencio = () => {};

/* ======================= o que ele recusa ======================= */
test('recusa o que apaga ou perde dado, ou não desfaz em caso de erro', () => {
  for (const sql of [
    'delete from app.x;',
    '/* c */ -- c\n  DELETE FROM app.x',
    'update app.x set a = 1;',
    'truncate app.x;',
    'drop table app.x;',
    'drop table if exists app.x;',
    'drop schema app cascade;',
    'drop type app.t;',
    'drop view app.v cascade;',
    'alter table app.x drop column a;',
    'alter table app.x drop a;',
    'alter table app.x add column b int, drop column a;',
    'alter table app.x alter column a type int;',
    'alter table app.x alter a set data type int using a::int;',
    'begin; select 1; commit;',
    'create index concurrently i on app.x (a);',
    'vacuum;',
    'do $$ begin delete from app.x; end $$;',
    'with a as (delete from app.x returning 1) select * from a;',
    'insert into app.x values (1) on conflict (a) do update set a = 2;',
    'select 1; drop table app.x;',
    "select E'a\\'b'; delete from app.x;"
  ]) assert.notDeepEqual(riscosDoSql(sql), [], 'deveria recusar: ' + sql);
});

test('aceita o que é normal numa migration: corpo de função, comentário, texto e permissões', () => {
  for (const sql of [
    'create function f() returns void language plpgsql as $$ begin delete from app.x; update app.x set a = 1; end $$;',
    'create or replace function f() returns void language sql as $f$ truncate app.x; $f$;',
    "-- drop table app.x\n/* delete from /* aninhado */ app.x */ select 1;",
    "comment on table app.x is 'drop table; delete from app.x';",
    'alter table app.x drop constraint c, alter column a drop not null, alter column b drop default;',
    'drop function if exists app.f(jsonb);',
    'drop trigger if exists t on app.x;',
    'grant select, update, delete on app.x to service_role;',
    'create table app.y (a uuid references auth.users (id) on delete cascade on update cascade);',
    'create trigger t before delete on app.x for each row execute function f();',
    'create policy p on app.x for delete to authenticated using (true);',
    'insert into app.x (a) values (1) on conflict (a) do nothing;'
  ]) assert.deepEqual(riscosDoSql(sql), [], 'deveria aceitar: ' + sql);
});

const bloco = corpo => 'do $$\ndeclare f text;\nbegin\n' + corpo + '\nend $$;';

test('bloco do $$: aceita só o laço de permissões usado nas migrations, lendo o que ele executa', () => {
  assert.deepEqual(riscosDoSql(bloco(`  foreach f in array array['a', 'b'] loop
    execute format('revoke all on function app.%I(jsonb) from public, anon, authenticated', f);   -- (comentário)
    execute format('grant execute on function app.%I(jsonb) to service_role', f);
    execute format('alter table app.%I enable row level security', f);
    execute format('create policy ler on app.%I for select to authenticated using (true)', f);
    execute format('create trigger carimbar before update on app.%I for each row execute function privado.carimbar()', f);
  end loop;`)), []);
  for (const corpo of [
    "  update app.pagamentos set status_em = now();",
    "  perform privado.limpar();",
    "  execute 'drop table app.x';",
    "  execute format('drop table app.%I', f);",
    "  execute format('alter table app.%I drop column a', f);",
    "  execute format('grant select on app.x to anon; drop table app.x');",
    "  execute format('grant select on %s to anon', f);",
    "  execute f;",
    "  for f in select 1 loop null; end loop;"
  ]) assert.notDeepEqual(riscosDoSql(bloco(corpo)), [], 'deveria recusar: ' + corpo);
});

test('a primeira migration que o passo vai aplicar passa na conferência', () => {
  assert.deepEqual(riscosDoSql(ler('supabase/migrations/20261208120000_aviso_entrada_paga.sql')), []);
});

/* ======================= o que ele aplica ======================= */
test('o plano ignora o que já foi aplicado à mão e acusa migration aplicada que mudou depois', () => {
  const arquivos = [arquivo('20990101000000_b.sql', 'select 2;'), arquivo('20200101000000_a.sql', 'select 1;'),
    arquivo('20990101000001_c.sql', 'select 3;')];
  const p = planejar({ arquivos, registradas: new Map(), aMao: ['20990101000001_c.sql'] });
  assert.deepEqual(p.pendentes.map(m => m.nome), ['20990101000000_b.sql']);
  assert.deepEqual(p.alteradas, []);
  const mudou = planejar({ arquivos, registradas: new Map([['20990101000000_b.sql', 'outro']]), aMao: [] });
  assert.deepEqual(mudou.alteradas, ['20990101000000_b.sql']);
});

test('conferir não grava nada; aplicar aplica uma vez só e registra', async () => {
  const db = await novoBanco({ ate: ATE_AQUI_A_MAO });
  const banco = adaptar(db), arquivos = lerMigrations(path.join(RAIZ, 'supabase/migrations'))
    .filter(a => a.nome <= '20261208120000_aviso_entrada_paga.sql');
  const existe = async nome => (await db.query('select to_regprocedure($1) is not null e', [nome])).rows[0].e;

  const antes = await rodar({ banco, arquivos, modo: 'conferir', commit: 'abc', log: silencio });
  assert.deepEqual(antes.pendentes, ['20261208120000_aviso_entrada_paga.sql']);
  assert.deepEqual(antes.aplicadas, []);
  assert.equal(await existe('app.pagamentos_aplicar_1207(jsonb)'), false);
  assert.equal((await db.query("select to_regclass('privado.migracoes_automaticas') is null n")).rows[0].n, true);

  const r = await rodar({ banco, arquivos, modo: 'aplicar', commit: 'abc', log: silencio });
  assert.deepEqual(r.aplicadas, ['20261208120000_aviso_entrada_paga.sql']);
  assert.equal(await existe('app.pagamentos_aplicar_1207(jsonb)'), true);

  const denovo = await rodar({ banco, arquivos, modo: 'aplicar', commit: 'abc', log: silencio });
  assert.deepEqual(denovo.aplicadas, []);

  const t = (await db.query(`select relrowsecurity rls,
      has_table_privilege('anon', c.oid, 'select') anon, has_table_privilege('authenticated', c.oid, 'select') logado,
      has_table_privilege('service_role', c.oid, 'insert') servico
    from pg_class c where c.oid = 'privado.migracoes_automaticas'::regclass`)).rows[0];
  assert.deepEqual(t, { rls: true, anon: false, logado: false, servico: false });
});

test('erro no meio desfaz a migration inteira, para ali e não mostra dado no registro público', async () => {
  const db = await novoBanco({ ate: ATE_AQUI_A_MAO });
  const falha = arquivo('20990101000000_quebra.sql',
    "create table privado.metade (a int);\nselect 'segredo@cliente.com'::int;");
  const depois = arquivo('20990101000001_depois.sql', 'create table privado.depois (a int);');
  const linhas = [];
  await assert.rejects(
    rodar({ banco: adaptar(db), arquivos: [falha, depois], modo: 'aplicar', commit: 'abc', log: l => linhas.push(l) }),
    e => /20990101000000_quebra\.sql/.test(e.message) && /22P02/.test(e.message) && !/segredo/.test(e.message));
  assert.ok(!linhas.join('\n').includes('segredo'));
  const r = await db.query("select to_regclass('privado.metade') m, to_regclass('privado.depois') d, (select count(*)::int from privado.migracoes_automaticas) n");
  assert.deepEqual(r.rows[0], { m: null, d: null, n: 0 });
});

test('migration arriscada não roda, nem as que vêm depois dela', async () => {
  const db = await novoBanco({ ate: ATE_AQUI_A_MAO });
  const arquivos = [arquivo(FUTURA, 'create table privado.antes (a int);'),
    arquivo('20990101000001_apaga.sql', 'drop table privado.antes;'),
    arquivo('20990101000002_depois.sql', 'create table privado.depois (a int);')];
  await assert.rejects(rodar({ banco: adaptar(db), arquivos, modo: 'aplicar', commit: 'abc', log: silencio }), /20990101000001_apaga\.sql.*dono/s);
  const r = await db.query("select to_regclass('privado.antes') is not null a, to_regclass('privado.depois') d");
  assert.deepEqual(r.rows[0], { a: true, d: null });
});

test('migration já aplicada e editada depois: para tudo', async () => {
  const db = await novoBanco({ ate: ATE_AQUI_A_MAO });
  const banco = adaptar(db);
  await rodar({ banco, arquivos: [arquivo(FUTURA, 'select 1;')], modo: 'aplicar', commit: 'abc', log: silencio });
  await assert.rejects(rodar({ banco, arquivos: [arquivo(FUTURA, 'select 2;')], modo: 'aplicar', commit: 'abc', log: silencio }), /mudou depois de aplicada/);
});

/* ======================= quem consegue rodar ======================= */
test('o workflow só roda depois da CI verde da main, e a senha só entra no passo que aplica', () => {
  const y = ler('.github/workflows/banco.yml').replace(/\r\n/g, '\n');
  assert.match(y, /workflow_run:\n\s+workflows: \[CI\]\n\s+types: \[completed\]\n\s+branches: \[main\]/);
  assert.doesNotMatch(y, /^\s+(push|pull_request|pull_request_target|schedule):/m);
  for (const trava of ["conclusion == 'success'", "workflow_run.event == 'push'", 'head_repository.full_name == github.repository', "github.ref == 'refs/heads/main'"])
    assert.ok(y.includes(trava), 'falta a trava: ' + trava);
  assert.match(y, /environment: producao-banco/);
  assert.equal(y.match(/secrets\./g).length, 1, 'um segredo só, num lugar só');
  assert.match(y, /npm ci --ignore-scripts/);
  assert.ok(y.indexOf('secrets.BANCO_SENHA') > y.indexOf('npm ci'), 'a instalação roda sem a senha');
  for (const uso of y.match(/uses: .+/g)) assert.match(uso, /@[0-9a-f]{40} /, 'action fixada por SHA: ' + uso);
});

test('a conexão exige o certificado da Supabase', () => {
  const fonte = ler('scripts/banco/aplicar.mjs');
  assert.match(fonte, /rejectUnauthorized: true/);
  assert.match(ler('scripts/banco/supabase-ca.crt'), /BEGIN CERTIFICATE/);
});
