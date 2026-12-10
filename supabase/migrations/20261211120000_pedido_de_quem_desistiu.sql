-- ==========================================================================
-- O PEDIDO NOVO DE QUEM JÁ DESISTIU. Só leitura, para o aviso ao dono (api/_vendas/fluxo-pedido.mjs): não bloqueia, não grava nada e não muda
-- nada do que o cliente vê. "O mesmo contato" é o mesmo telefone do contato (app.leads) na mesma organização. Conta como desistência a pedida
-- pelo cliente (app.desistencias; a que o dono desfez sai da tabela) e a entrega encerrada com o motivo "desistencia". Responde só sim ou não.
-- Só o backend executa (service_role), e a conversa tem de ser a do visitante informado.
-- ==========================================================================
create function app.vendas_desistiu_antes(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_conversa uuid; v_telefone text;
begin
  select c.org_id, c.id, l.telefone into v_org, v_conversa, v_telefone
    from app.conversas c join app.leads l on l.org_id = c.org_id and l.id = c.lead_id
   where c.id = (p ->> 'conversa_id')::uuid and c.visitante_id = (p ->> 'visitante_id')::uuid;
  return jsonb_build_object('desistiu', v_telefone is not null and exists (
    select 1 from app.leads l join app.conversas a on a.org_id = l.org_id and a.lead_id = l.id
     where l.org_id = v_org and l.telefone = v_telefone and a.id <> v_conversa
       and (exists (select 1 from app.desistencias d where d.conversa_id = a.id)
         or exists (select 1 from app.entregas e where e.conversa_id = a.id and e.encerrada_motivo = 'desistencia'))));
end $$;
revoke all on function app.vendas_desistiu_antes(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_desistiu_antes(jsonb) to service_role;
