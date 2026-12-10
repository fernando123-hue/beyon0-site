-- ==========================================================================
-- A DEVOLUÇÃO QUE NÃO SAIU (09/12/2026). Aplicar DEPOIS de 20261209120000_origem_sai_na_retencao.sql.
-- A desistência continua `pedida` quando a devolução falha. Aqui o pedido deixa de ficar parado por causa disso:
--   1. a leitura do cliente mantém o link enquanto a nova tentativa é aceita (as mesmas condições de app.desistencia_preparar).
--   2. esgotada a nova tentativa, o motivo é "devolucao" (antes "prazo": quem pediu dentro dos 7 dias não ouve que o prazo passou); a última vem marcada.
--   3. o dono desfaz a desistência parada: o SERVIDOR consulta o Mercado Pago antes (api/_pagamentos/desistencia.mjs) e só chama o banco se nada voltou.
--      A linha sai e o rastro (quando foi pedida, quantas falhas) fica nos eventos do pedido.
--   6. pedido já encerrado não se desfaz (não há o que seguir); a entrada precisa constar paga no banco; e a devolução feita à mão fora do prazo da
--      reconciliação volta para ela quando a entrada consta estornada.
--   4. app.desistencia_ver: o que o servidor precisa para o item 3 e para o reembolso manual usar a mesma chave da desistência.
--   5. um pedido de devolução aceito (ou sem resposta) pode ainda não aparecer no provedor: `envios` conta os que não foram recusados, e com algum
--      assim o banco só desfaz 24 horas depois do último envio.
-- As camadas atuais de app.desistencia_preparar, app.desistencia_pendentes e app.vendas_estado são estas (embrulham as anteriores; uma futura embrulha estas).
-- ==========================================================================

-- (linha que já existe quando a migration entra conta como um envio feito agora: o código de antes não anotava)
alter table app.desistencias add column envios integer not null default 1 check (envios >= 0);
alter table app.desistencias alter column envios set default 0;
alter table app.desistencias add column enviada_em timestamptz default now();
alter table app.desistencias alter column enviada_em drop default;

-- ---------- o servidor anota o pedido de devolução ANTES de mandar (caindo no meio, fica anotado) e desconta o que o provedor recusar ----------
create function app.desistencia_envio(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_recusado boolean := coalesce((p ->> 'recusado')::boolean, false);
begin
  update app.desistencias
     set envios = greatest(envios + case when v_recusado then -1 else 1 end, 0), enviada_em = case when v_recusado then enviada_em else now() end
   where id = (p ->> 'desistencia_id')::uuid;
  if not found then raise exception 'desistência não encontrada' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.desistencia_envio(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_envio(jsonb) to service_role;

-- parada = pedida, sem tentativa em curso, num pedido que ainda está aberto (ou encerrado por restante)
create function privado.desistencia_parada(d app.desistencias, e app.entregas) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(d.status = 'pedida' and (d.iniciada_em is null or now() - d.iniciada_em >= privado.desistencia_trava())
                  and (e.passo <> 'encerrada' or privado.encerrada_por_restante(e)), false);
$$;
revoke all on function privado.desistencia_parada(app.desistencias, app.entregas) from public, anon, authenticated, service_role;

-- ---------- o motivo da retomada esgotada e a marca da última tentativa ----------
alter function app.desistencia_preparar(jsonb) rename to desistencia_preparar_antes_falha;
revoke all on function app.desistencia_preparar_antes_falha(jsonb) from public, anon, authenticated, service_role;

create function app.desistencia_preparar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; d app.desistencias;
begin
  r := app.desistencia_preparar_antes_falha(p);   -- (o dono da conversa é conferido lá: de outro visitante, P0002)
  select * into d from app.desistencias where conversa_id = (p ->> 'conversa_id')::uuid and status = 'pedida';
  if not found then return r; end if;
  if r ->> 'motivo' = 'prazo' then return jsonb_set(r, '{motivo}', '"devolucao"'); end if;   -- (com a linha pedida, "prazo" só vem do limite da retomada)
  if r ->> 'ok' = 'true' and d.falhas >= 2 then r := r || jsonb_build_object('ultima', true); end if;
  return r;
end $$;
revoke all on function app.desistencia_preparar(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_preparar(jsonb) to service_role;

-- ---------- a leitura do cliente ----------
alter function app.vendas_estado(jsonb) rename to vendas_estado_antes_falha;
revoke all on function app.vendas_estado_antes_falha(jsonb) from public, anon, authenticated, service_role;

create function app.vendas_estado(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; e app.entregas;
begin
  r := app.vendas_estado_antes_falha(p);   -- (o dono da conversa é conferido lá: de outro visitante, P0002)
  if jsonb_typeof(r -> 'entrega') = 'object' and r #>> '{conversa,etapa}' in ('em_producao', 'encerrada') then
    select * into e from app.entregas where conversa_id = (r #>> '{conversa,id}')::uuid;
    if found and (r #>> '{conversa,etapa}' = 'em_producao' or privado.encerrada_por_restante(e))
       and exists (select 1 from app.desistencias d where d.proposta_id = e.proposta_id and privado.desistencia_parada(d, e)
                     and d.falhas < 3 and (d.falhas > 0 or d.envios = 0)   -- (devolução enviada e sem resposta ainda: a pessoa leu que não precisa fazer nada)
                     and now() <= d.pedida_em + privado.desistencia_retomada())
       and privado.desistencia_motivo(e, true) is null then
      r := jsonb_set(r, '{entrega,pode_desistir}', 'true'::jsonb);
    end if;
  end if;
  return r;
end $$;
revoke all on function app.vendas_estado(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_estado(jsonb) to service_role;

-- ---------- o servidor lê uma desistência: pela order (reembolso manual) ou pelo código do pedido (o dono) ----------
create function app.desistencia_ver(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  select jsonb_build_object('achou', true, 'desistencia_id', d.id, 'status', d.status, 'tentativa_id', d.tentativa_id,
                            'tentativas', d.tentativas, 'order_id', d.order_id, 'valor', d.valor::text) into r
    from app.desistencias d
    left join app.pedidos pd on pd.conversa_id = d.conversa_id
    left join app.organizacoes o on o.id = d.org_id
   where case when p ? 'order_id' then d.order_id = p ->> 'order_id'
              else o.slug = p ->> 'org_slug' and pd.codigo = p ->> 'codigo' end;
  return coalesce(r, jsonb_build_object('achou', false));
end $$;
revoke all on function app.desistencia_ver(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_ver(jsonb) to service_role;

-- ---------- o dono desfaz (o servidor já conferiu no provedor que nada voltou) ----------
-- `tentativas` é a versão lida antes da consulta: uma nova tentativa do cliente no meio muda o número e nada é desfeito
create function app.desistencia_desfazer(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d app.desistencias; e app.entregas;
begin
  select x.* into d from app.desistencias x join app.organizacoes o on o.id = x.org_id
   where x.id = (p ->> 'desistencia_id')::uuid and o.slug = p ->> 'org_slug';
  if not found then return jsonb_build_object('ok', false, 'motivo', 'mudou'); end if;
  perform 1 from app.conversas where id = d.conversa_id for update;   -- (a mesma ordem de travas de desistencia_preparar: conversa, desistência, entrega)
  select * into d from app.desistencias where id = d.id for update;
  if not found or d.status <> 'pedida' or d.tentativas is distinct from (p ->> 'tentativas')::integer then
    return jsonb_build_object('ok', false, 'motivo', 'mudou');
  end if;
  select * into e from app.entregas where conversa_id = d.conversa_id for update;
  if d.iniciada_em is not null and now() - d.iniciada_em < privado.desistencia_trava() then
    return jsonb_build_object('ok', false, 'motivo', 'em_andamento');
  end if;
  if not privado.desistencia_parada(d, e) then return jsonb_build_object('ok', false, 'motivo', 'mudou'); end if;
  if e.passo = 'encerrada' then return jsonb_build_object('ok', false, 'motivo', 'encerrado'); end if;
  if not privado.sinal_pago(e.proposta_id) then return jsonb_build_object('ok', false, 'motivo', 'estado'); end if;   -- (o estorno pode ter chegado depois da consulta do servidor)
  if d.envios > 0 and now() - d.enviada_em < privado.desistencia_retomada() then return jsonb_build_object('ok', false, 'motivo', 'a_confirmar'); end if;
  perform privado.evento(d.org_id, d.conversa_id, 'aviso_registrado', jsonb_build_object('momento', 'desistencia_desfeita',
    'pedida_em', d.pedida_em, 'falhas', d.falhas, 'tentativas', d.tentativas, 'envios', d.envios, 'falha', d.falha));
  delete from app.desistencias where id = d.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.desistencia_desfazer(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_desfazer(jsonb) to service_role;

-- ---------- o painel: as desistências paradas ----------
create function app.desistencia_paradas(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_itens jsonb;
begin
  select id into v_org from app.organizacoes where slug = p ->> 'org_slug';
  if not found then raise exception 'organização não encontrada' using errcode = 'P0002'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('codigo', pd.codigo, 'pedida_em', d.pedida_em, 'encerrado', e.passo = 'encerrada', 'enviada', d.envios > 0,
           'contato', jsonb_build_object('nome', l.nome, 'telefone', l.telefone)) order by d.pedida_em), '[]'::jsonb) into v_itens
    from app.desistencias d
    join app.entregas e on e.conversa_id = d.conversa_id
    join app.conversas c on c.id = d.conversa_id
    join app.pedidos pd on pd.conversa_id = d.conversa_id
    left join app.leads l on l.org_id = c.org_id and l.id = c.lead_id
   where d.org_id = v_org and privado.desistencia_parada(d, e)
     and (e.passo <> 'encerrada' or privado.sinal_pago(e.proposta_id));   -- (encerrado e já sem entrada a devolver: nada a fazer)
  return jsonb_build_object('itens', v_itens);
end $$;
revoke all on function app.desistencia_paradas(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_paradas(jsonb) to service_role;

-- ---------- a devolução feita à mão depois de a reconciliação desistir da linha (3 dias) ----------
alter function app.desistencia_pendentes(jsonb) rename to desistencia_pendentes_antes_falha;
revoke all on function app.desistencia_pendentes_antes_falha(jsonb) from public, anon, authenticated, service_role;

create function app.desistencia_pendentes(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; d app.desistencias; v_codigo text; v_itens jsonb;
begin
  r := app.desistencia_pendentes_antes_falha(p);
  v_itens := r -> 'itens';
  for d in select x.* from app.desistencias x
            where x.status = 'pedida' and (x.iniciada_em is null or now() - x.iniciada_em >= privado.desistencia_trava())
              and now() - x.pedida_em >= interval '3 days'
              and exists (select 1 from app.pagamentos pg where pg.proposta_id = x.proposta_id and pg.parcela = 'sinal' and pg.status = 'estornado')
            order by x.pedida_em limit 3 for update skip locked loop
    select codigo into v_codigo from app.pedidos where conversa_id = d.conversa_id;
    if v_codigo is null then continue; end if;
    update app.desistencias set iniciada_em = now() where id = d.id;
    v_itens := v_itens || jsonb_build_object('desistencia_id', d.id, 'status', d.status, 'tentativa_id', d.tentativa_id, 'order_id', d.order_id, 'valor', d.valor::text, 'codigo', v_codigo);
  end loop;
  return jsonb_set(r, '{itens}', v_itens);
end $$;
revoke all on function app.desistencia_pendentes(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_pendentes(jsonb) to service_role;
