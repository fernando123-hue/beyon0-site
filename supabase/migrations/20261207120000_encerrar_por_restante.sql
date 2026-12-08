-- ==========================================================================
-- ENCERRAR POR RESTANTE NÃO PAGO (07/12/2026). Aplicar DEPOIS de 20261204120000_avisos_automaticos.sql.
-- /condicoes promete: 24 h para pagar o restante; sem o pagamento o projeto é encerrado; dá para voltar em até 6 meses pagando só o restante, com o site
-- guardado. NADA ENCERRA SOZINHO: o dono registra que cobrou e, 24 horas depois, pode encerrar.
--   1. app.entregas.cobrado_em e app.vendas_restante_cobrado: o instante em que o dono registrou a cobrança (uma vez; o segundo toque não empurra o prazo).
--   2. motivo "restante" em app.vendas_encerrar: só na prévia aprovada, com a cobrança de 24 h ou mais, sem Pix aberto, sem restante pago e sem bloqueio,
--      desistência em curso ou pagamento em verificação.
--   3. o material de um pedido encerrado assim sai do Supabase 30 dias depois do fim do pedido, como /privacidade diz (a não ser que a entrada tenha sido
--      devolvida: aí valem as regras curtas de sempre). Os 6 meses de /privacidade e /condicoes são da cópia de trabalho do dono, FORA do Supabase.
--      Com a entrada contestada ou estornada em parte, vale a guarda de 60 dias do pedido bloqueado, que /privacidade promete para esse caso.
--   4. a desistência de 7 dias continua aberta ao cliente encerrado por restante.
--   5. o Pix do restante que cai DEPOIS do encerramento já virava "duplicada" na trilha; agora também avisa o dono para devolver.
--   6. app.vendas_restante_lista: a fila do painel (quem aprovou e ainda não pagou).
-- Só `create or replace`/renomear com as MESMAS assinaturas e os mesmos privilégios (só service_role).
-- ==========================================================================

alter table app.entregas add column cobrado_em timestamptz;

alter table app.entregas drop constraint entregas_encerrada_motivo_check;
alter table app.entregas add constraint entregas_encerrada_motivo_check check (encerrada_motivo in ('desistencia', 'atraso', 'producao_manual', 'outro', 'restante'));

-- ---------- o pedido encerrado por restante, com a entrada ainda com a Beyon Zero ----------
create function privado.encerrada_por_restante(e app.entregas) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(e.passo = 'encerrada' and e.encerrada_motivo = 'restante', false);
$$;
revoke all on function privado.encerrada_por_restante(app.entregas) from public, anon, authenticated, service_role;

-- ---------- a cobrança registrada pelo dono ----------
-- (não mexe em updated_at: ele é a "versão" que as outras ações do painel conferem, e a cobrança não muda o pedido)
create function app.vendas_restante_cobrado(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e app.entregas;
begin
  e := privado.entrega_do_dono(p, array['aprovada']);   -- (bloqueada ou fora da prévia aprovada: 55000)
  if exists (select 1 from app.pagamentos where proposta_id = e.proposta_id and parcela = 'saldo' and status = 'pago') then
    return jsonb_build_object('ok', false, 'motivo', 'restante_pago');
  end if;
  if exists (select 1 from app.desistencias where proposta_id = e.proposta_id and status in ('pedida', 'estornada')) then
    return jsonb_build_object('ok', false, 'motivo', 'desistencia');
  end if;
  if e.cobrado_em is not null then return jsonb_build_object('ok', false, 'motivo', 'ja'); end if;
  update app.entregas set cobrado_em = now() where id = e.id;
  perform privado.evento(e.org_id, e.conversa_id, 'aviso_registrado', jsonb_build_object('momento', 'restante_cobranca'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.vendas_restante_cobrado(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_restante_cobrado(jsonb) to service_role;

-- ---------- encerrar: a de 20261119120000 com o motivo "restante" e as condições dele ----------
create or replace function app.vendas_encerrar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e app.entregas; v_motivo text := p ->> 'motivo';
begin
  if v_motivo is null or v_motivo not in ('desistencia', 'atraso', 'producao_manual', 'outro', 'restante') then
    raise exception 'encerrar: motivo fora da lista' using errcode = '22023';
  end if;
  e := privado.entrega_do_dono_travar(p, array['material', 'producao', 'previa', 'ajustes', 'aprovada', 'no_ar', 'suspensa']);
  if v_motivo = 'restante' and e.passo <> 'aprovada' then return jsonb_build_object('ok', false, 'motivo', 'nao_aprovada'); end if;
  -- (19/11) na ordem nova o restante pode estar PAGO com a entrega ainda aprovada: encerrar assim deixaria 100% do valor recebido sem entrega e sem
  -- ninguém lembrar a devolução. Primeiro o estorno do restante no Mercado Pago (o pagamento vira estornado), depois o encerrar
  if exists (select 1 from app.pagamentos where proposta_id = e.proposta_id and parcela = 'saldo' and status = 'pago') then
    return jsonb_build_object('ok', false, 'motivo', 'restante_pago');
  end if;
  if exists (select 1 from app.tentativas_pagamento t join app.pagamentos pg on pg.id = t.pagamento_id
              where pg.proposta_id = e.proposta_id and pg.parcela = 'saldo' and t.status in ('criada', 'processando', 'aguardando', 'requer_acao')) then
    return jsonb_build_object('ok', false, 'motivo', 'pagamento_em_andamento');
  end if;
  if v_motivo = 'restante' then
    if privado.entrega_bloqueada(e) then return jsonb_build_object('ok', false, 'motivo', 'bloqueada'); end if;
    if exists (select 1 from app.desistencias where proposta_id = e.proposta_id and status in ('pedida', 'estornada')) then
      return jsonb_build_object('ok', false, 'motivo', 'desistencia');
    end if;
    if exists (select 1 from app.tentativas_pagamento t join app.pagamentos pg on pg.id = t.pagamento_id
                where pg.proposta_id = e.proposta_id and pg.parcela = 'saldo' and t.status = 'divergente') then
      return jsonb_build_object('ok', false, 'motivo', 'em_verificacao');
    end if;
    if e.cobrado_em is null then return jsonb_build_object('ok', false, 'motivo', 'sem_cobranca'); end if;
    if now() < e.cobrado_em + interval '24 hours' then return jsonb_build_object('ok', false, 'motivo', 'cedo'); end if;
  end if;
  update app.pagamentos set status = 'cancelado' where proposta_id = e.proposta_id and parcela = 'saldo' and status = 'pendente';
  update app.entregas set passo = 'encerrada', encerrada_em = now(), encerrada_motivo = v_motivo, aviso_previa_desde = null, aviso_no_ar_desde = null, updated_at = now() where id = e.id;
  update app.conversas set etapa = 'encerrada', ultima_atividade = now() where id = e.conversa_id and etapa = 'em_producao';
  update app.projetos set status = 'cancelado' where id = (select projeto_id from app.propostas where id = e.proposta_id) and status in ('pronto_para_producao', 'em_producao', 'em_revisao', 'pausado');
  perform privado.encerrar_links_do_pedido(e.conversa_id, 30);
  perform privado.evento(e.org_id, e.conversa_id, 'entrega_encerrada', jsonb_build_object('motivo', v_motivo));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.vendas_encerrar(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_encerrar(jsonb) to service_role;

-- ---------- o material: a de 20261119120000 com a guarda de 30 dias do encerrado por restante (o prazo publicado em /privacidade) ----------
-- (sem a guarda ele cairia no "1 dia depois de encerrar" e nos "60 dias bloqueado", porque o projeto fica cancelado. Com a entrada devolvida, a guarda acaba)
create or replace function privado.material_vencido_pelo_fim(e app.entregas) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case
    when privado.encerrada_por_restante(e)
         and not exists (select 1 from app.pagamentos where proposta_id = e.proposta_id and parcela = 'sinal' and status = 'estornado')
      then case
        when exists (select 1 from app.pagamentos pg where pg.proposta_id = e.proposta_id and pg.parcela = 'sinal'
                       and (pg.status = 'contestado'
                            or exists (select 1 from app.tentativas_pagamento t where t.pagamento_id = pg.id and t.provedor_order_id = pg.gateway_ref
                                          and t.status in ('estornada_parcial', 'contestada'))))
          then privado.material_bloqueado_vencido(e)
        else e.encerrada_em < now() - interval '30 days'
      end
    else (e.passo = 'concluida' and e.updated_at < now() - interval '30 days')
         or (e.passo = 'encerrada' and e.updated_at < now() - interval '1 day')
         or privado.material_bloqueado_vencido(e)
  end, false);
$$;
revoke all on function privado.material_vencido_pelo_fim(app.entregas) from public, anon, authenticated, service_role;

-- ---------- a desistência: a regra de 20261120120000, aberta também ao encerrado por restante ----------
-- (nele o projeto está cancelado, o que conta como bloqueio; o que importa ali é a entrada continuar paga e inteira)
create or replace function privado.desistencia_motivo(e app.entregas, p_retomada boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare pg app.pagamentos; v_base timestamptz; v_restante boolean := privado.encerrada_por_restante(e);
begin
  if not v_restante and not e.passo = any (array['material', 'producao', 'previa', 'ajustes', 'aprovada']) then return 'passo'; end if;   -- no ar, suspensa, concluída, encerrada: o dono resolve
  if exists (select 1 from app.pagamentos where proposta_id = e.proposta_id and parcela = 'saldo' and status in ('pago', 'contestado', 'estornado')) then return 'restante'; end if;
  if p_retomada then return null; end if;
  if v_restante then
    if not privado.sinal_pago(e.proposta_id) then return 'bloqueada'; end if;
  elsif privado.entrega_bloqueada(e) then return 'bloqueada';
  end if;
  select * into pg from app.pagamentos where proposta_id = e.proposta_id and parcela = 'sinal' and status = 'pago';
  if not found or pg.gateway_ref is null or pg.pago_em is null then return 'entrada'; end if;
  select least(pr.respondida_em, pg.pago_em) into v_base from app.propostas pr where pr.id = e.proposta_id;
  if v_base is null or now() > v_base + privado.desistencia_prazo() then return 'prazo'; end if;
  return null;
end $$;
revoke all on function privado.desistencia_motivo(app.entregas, boolean) from public, anon, authenticated, service_role;

create or replace function app.desistencia_preparar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.conversas; e app.entregas; d app.desistencias; pg app.pagamentos; t app.tentativas_pagamento; v_motivo text; v_codigo text; v_achou boolean;
begin
  c := privado.conversa_do((p ->> 'conversa_id')::uuid, (p ->> 'visitante_id')::uuid);   -- trava 1: a conversa DESTE visitante (de outro: P0002)
  select * into d from app.desistencias where conversa_id = c.id for update;
  v_achou := found;
  if v_achou and d.status = 'concluida' then return jsonb_build_object('ok', false, 'motivo', 'ja_desistiu'); end if;
  -- a entrada já foi devolvida e o dono encerrou o pedido à mão: a desistência está feita
  if v_achou and d.status = 'estornada' and c.etapa = 'encerrada' then
    update app.desistencias set status = 'concluida', concluida_em = now() where id = d.id;
    return jsonb_build_object('ok', false, 'motivo', 'ja_desistiu');
  end if;
  -- (07/12) o encerrado por restante não perde o direito: a etapa "encerrada" passa só para ele
  if not (c.etapa = 'encerrada' and exists (select 1 from app.entregas x where x.conversa_id = c.id and privado.encerrada_por_restante(x))) then
    perform privado.exigir_etapa(c, array['em_producao']);
  end if;
  select * into e from app.entregas where conversa_id = c.id for update;   -- trava 2: a entrega
  if not found then return jsonb_build_object('ok', false, 'motivo', 'passo'); end if;
  select codigo into v_codigo from app.pedidos where conversa_id = c.id;
  if v_codigo is null then return jsonb_build_object('ok', false, 'motivo', 'passo'); end if;

  if v_achou then
    v_motivo := privado.desistencia_motivo(e, true);
    if v_motivo is not null then return jsonb_build_object('ok', false, 'motivo', v_motivo); end if;
    if d.status = 'pedida' then
      if d.iniciada_em is not null and now() - d.iniciada_em < privado.desistencia_trava() then return jsonb_build_object('ok', false, 'motivo', 'em_andamento'); end if;
      if d.falhas >= 3 or now() > d.pedida_em + privado.desistencia_retomada() then return jsonb_build_object('ok', false, 'motivo', 'prazo'); end if;
      update app.desistencias set iniciada_em = now(), tentativas = tentativas + 1 where id = d.id returning * into d;
    end if;
    return jsonb_build_object('ok', true, 'retomar', d.status = 'estornada', 'desistencia_id', d.id, 'tentativa_id', d.tentativa_id,
                              'order_id', d.order_id, 'valor', d.valor::text, 'codigo', v_codigo);
  end if;

  v_motivo := privado.desistencia_motivo(e, false);
  if v_motivo is not null then return jsonb_build_object('ok', false, 'motivo', v_motivo); end if;
  select * into pg from app.pagamentos where proposta_id = e.proposta_id and parcela = 'sinal' and status = 'pago' for update;   -- trava 3: o pagamento
  select * into t from app.tentativas_pagamento where pagamento_id = pg.id and provedor_order_id = pg.gateway_ref and status = 'aprovada';
  if not found then return jsonb_build_object('ok', false, 'motivo', 'entrada'); end if;
  insert into app.desistencias (org_id, proposta_id, conversa_id, tentativa_id, order_id, valor)
    values (c.org_id, e.proposta_id, c.id, t.id, pg.gateway_ref, pg.valor) returning * into d;
  return jsonb_build_object('ok', true, 'retomar', false, 'desistencia_id', d.id, 'tentativa_id', d.tentativa_id,
                            'order_id', d.order_id, 'valor', d.valor::text, 'codigo', v_codigo);
end $$;
revoke all on function app.desistencia_preparar(jsonb) from public, anon, authenticated;
grant execute on function app.desistencia_preparar(jsonb) to service_role;

-- a leitura do cliente (A CAMADA ATUAL de app.vendas_estado é esta: embrulha a de 26/11, sem copiar o corpo dela; uma futura embrulha esta)
alter function app.vendas_estado(jsonb) rename to vendas_estado_antes_restante;
revoke all on function app.vendas_estado_antes_restante(jsonb) from public, anon, authenticated, service_role;

create function app.vendas_estado(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; e app.entregas;
begin
  r := app.vendas_estado_antes_restante(p);   -- (o dono da conversa é conferido lá: de outro visitante, P0002)
  if jsonb_typeof(r -> 'entrega') = 'object' and r #>> '{conversa,etapa}' = 'encerrada' then
    select * into e from app.entregas where conversa_id = (r #>> '{conversa,id}')::uuid;
    if found and privado.encerrada_por_restante(e)
       and not exists (select 1 from app.desistencias d where d.proposta_id = e.proposta_id)
       and privado.desistencia_motivo(e, false) is null then
      r := jsonb_set(r, '{entrega,pode_desistir}', 'true'::jsonb);
    end if;
  end if;
  return r;
end $$;
revoke all on function app.vendas_estado(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_estado(jsonb) to service_role;

-- ---------- o Pix do restante que cai depois do encerramento: o dinheiro entrou e é para devolver ----------
alter function app.pagamentos_aplicar(jsonb) rename to pagamentos_aplicar_1120;
revoke all on function app.pagamentos_aplicar_1120(jsonb) from public, anon, authenticated, service_role;

create function app.pagamentos_aplicar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_codigo text;
begin
  r := app.pagamentos_aplicar_1120(p);
  -- a desistência de quem já estava encerrado por restante: o aviso é outro (o dono guarda uma cópia de trabalho que agora deve sair)
  if r #>> '{alerta,evento}' = 'desistencia' then
    begin   -- (o aviso nunca derruba o registro do pagamento: com a entrega quebrada o dinheiro tem de ficar anotado)
      if exists (select 1 from app.pagamentos pg join app.entregas e on e.proposta_id = pg.proposta_id
                  where pg.parcela = 'sinal' and pg.gateway_ref = p -> 'retrato' ->> 'order_id' and privado.encerrada_por_restante(e)) then
        r := jsonb_set(r, '{alerta,evento}', '"desistencia_apos_restante"');
      end if;
    exception when others then
      raise warning 'pagamentos_aplicar: o aviso da desistência depois do restante falhou (%)', sqlstate;
    end;
  end if;
  if r ->> 'duplicada' = 'true' then
    begin   -- (o aviso nunca derruba o registro do pagamento)
      select pd.codigo into v_codigo
        from app.tentativas_pagamento t
        join app.pagamentos pg on pg.id = t.pagamento_id and pg.parcela = 'saldo'
        join app.entregas e on e.proposta_id = pg.proposta_id and e.passo = 'encerrada'
        join app.pedidos pd on pd.conversa_id = e.conversa_id
       where t.provedor_order_id = p -> 'retrato' ->> 'order_id';
      if v_codigo is not null then
        r := r || jsonb_build_object('alerta', jsonb_build_object('codigo', v_codigo, 'evento', 'restante_apos_encerrar', 'parcela', 'restante'));
      end if;
    exception when others then
      raise warning 'pagamentos_aplicar: o alerta do restante depois do encerramento falhou (%)', sqlstate;
    end;
  end if;
  return r;
end $$;
revoke all on function app.pagamentos_aplicar(jsonb) from public, anon, authenticated;
grant execute on function app.pagamentos_aplicar(jsonb) to service_role;

-- ---------- a fila do painel: aprovou a prévia e o restante ainda não entrou ----------
create function app.vendas_restante_lista(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_itens jsonb;
begin
  select id into v_org from app.organizacoes where slug = p ->> 'org_slug';
  if not found then raise exception 'organização não encontrada' using errcode = 'P0002'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('conversa_id', c.id, 'codigo', pd.codigo, 'cobrado_em', e.cobrado_em,
           'encerrar_a_partir', e.cobrado_em + interval '24 hours',
           'pode_encerrar', coalesce(now() >= e.cobrado_em + interval '24 hours', false),
           'pix_aberto', exists (select 1 from app.tentativas_pagamento t join app.pagamentos pg on pg.id = t.pagamento_id
                                  where pg.proposta_id = e.proposta_id and pg.parcela = 'saldo' and t.status in ('criada', 'processando', 'aguardando', 'requer_acao')),
           'em_verificacao', exists (select 1 from app.tentativas_pagamento t join app.pagamentos pg on pg.id = t.pagamento_id
                                      where pg.proposta_id = e.proposta_id and pg.parcela = 'saldo' and t.status = 'divergente'),
           'contato', jsonb_build_object('nome', l.nome, 'telefone', l.telefone)) order by e.cobrado_em nulls first, e.created_at), '[]'::jsonb) into v_itens
    from (select * from app.entregas x where x.org_id = v_org and x.passo = 'aprovada' order by x.created_at limit 500) e
    join app.conversas c on c.id = e.conversa_id
    join app.pedidos pd on pd.conversa_id = c.id
    left join app.leads l on l.org_id = c.org_id and l.id = c.lead_id
   where not exists (select 1 from app.pagamentos pg where pg.proposta_id = e.proposta_id and pg.parcela = 'saldo' and pg.status = 'pago')
     and not privado.entrega_bloqueada(e)
     and not exists (select 1 from app.desistencias d where d.proposta_id = e.proposta_id and d.status in ('pedida', 'estornada'));
  return jsonb_build_object('itens', v_itens, 'total', jsonb_array_length(v_itens));
end $$;
revoke all on function app.vendas_restante_lista(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_restante_lista(jsonb) to service_role;
