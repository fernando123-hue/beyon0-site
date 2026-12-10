-- ==========================================================================
-- O PEDIDO NOVO COM O TELEFONE DE UMA DESISTÊNCIA RECENTE. Só leitura, para o aviso ao dono (api/_vendas/fluxo-pedido.mjs): não bloqueia, não grava
-- nada e não muda nada do que o cliente vê. A comparação é o telefone digitado no contato (app.leads) na mesma organização; o número não é
-- verificado, então o resultado não prova que é a mesma pessoa. Conta como desistência, só dos ÚLTIMOS 90 DIAS:
--   • a pedida pelo cliente (app.desistencias), pela data da conclusão ou, enquanto não concluiu, pela do pedido. O pedido AINDA NÃO CONCLUÍDO
--     (em andamento, ou com a devolução que falhou) CONTA DE PROPÓSITO: a pessoa pediu para desistir. A que o dono desfez sai da tabela;
--   • a entrega encerrada com o motivo "desistencia", pela data do encerramento.
-- Responde só sim ou não. Só o backend executa (service_role), e a conversa tem de ser a do visitante informado.
-- ==========================================================================
create function app.vendas_desistiu_antes(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_conversa uuid; v_telefone text; v_desde timestamptz := now() - interval '90 days';
begin
  select c.org_id, c.id, l.telefone into v_org, v_conversa, v_telefone
    from app.conversas c join app.leads l on l.org_id = c.org_id and l.id = c.lead_id
   where c.id = (p ->> 'conversa_id')::uuid and c.visitante_id = (p ->> 'visitante_id')::uuid;
  return jsonb_build_object('desistiu', v_telefone is not null and exists (
    select 1 from app.leads l join app.conversas a on a.org_id = l.org_id and a.lead_id = l.id
     where l.org_id = v_org and l.telefone = v_telefone and a.id <> v_conversa
       and (exists (select 1 from app.desistencias d where d.conversa_id = a.id and coalesce(d.concluida_em, d.pedida_em) >= v_desde)
         or exists (select 1 from app.entregas e where e.conversa_id = a.id and e.encerrada_motivo = 'desistencia' and e.encerrada_em >= v_desde))));
end $$;
revoke all on function app.vendas_desistiu_antes(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_desistiu_antes(jsonb) to service_role;
