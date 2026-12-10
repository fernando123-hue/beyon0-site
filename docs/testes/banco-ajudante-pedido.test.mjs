/* O ajudante pedidoConfirmado (docs/testes/_banco.mjs) sorteia o código do pedido: com mais de cem pedidos no mesmo
   banco o sorteio às vezes repete, e a suíte falhava sem nada estar quebrado (a função de produção já sorteia de novo).
   Aqui o sorteio é trocado por um que repete de propósito.  npm run testar */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, como, pedidoConfirmado } from './_banco.mjs';

const ORG = '99999999-0000-4000-8000-000000000099';

test('pedidoConfirmado: código repetido no sorteio é sorteado de novo, e os dois pedidos nascem', async () => {
  const db = await novoBanco();
  await db.exec(`insert into app.organizacoes (id, slug, nome) values ('${ORG}', 'beyon-zero', 'Beyon Zero')`);
  const rpc = (nome, p) => como(db, 'service_role', q => q(`select app.${nome}($1::jsonb) as r`, [JSON.stringify(p)])).then(x => x.rows[0].r);
  const conversa = async v => {
    await db.exec(`insert into auth.users (id, email) values ('${v}', null)`);
    return (await rpc('vendas_iniciar', { org_slug: 'beyon-zero', visitante_id: v, origem_meio: 'direto' })).conversa_id;
  };
  const um = await conversa('eeeeeeee-0000-4000-8000-0000000000e1'), dois = await conversa('ffffffff-0000-4000-8000-0000000000f2');
  await db.exec(`
    create sequence public.sorteio;
    create or replace function privado.novo_codigo_pedido() returns text language sql volatile as
      $$ select case when nextval('public.sorteio') < 3 then 'BZ-AAAAA' else 'BZ-CCCCC' end $$;`);
  await pedidoConfirmado(db, um);
  await pedidoConfirmado(db, dois);
  const codigos = (await db.query('select codigo from app.pedidos order by codigo')).rows.map(r => r.codigo);
  assert.deepEqual(codigos, ['BZ-AAAAA', 'BZ-CCCCC']);
});
