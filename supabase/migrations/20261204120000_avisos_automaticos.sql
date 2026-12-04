-- Avisos ao cliente enviados sozinhos (docs/superpowers/specs/2026-12-02-avisos-automaticos-design.md, saída A: o cliente diz, no passo
-- do material, onde quer receber os avisos do pedido). Nada aqui liga o envio: ele só roda com BZ_AVISOS=ligado no Worker de produção.
--
-- • app.entregas.aviso_email: o e-mail que o CLIENTE informou para receber os avisos do pedido. Um dado à parte do `dados` do material:
--   o material vai para a captação, este não. Vive só enquanto o pedido está aberto e é apagado 30 dias depois de concluído ou encerrado
--   (app.rotinas_avisos_reter, chamada pela rotina diária).
-- • app.avisos_envios: a reserva do envio de cada aviso (um por conversa e momento). Só quem reserva envia: o evento (prévia registrada, site
--   no ar) e a rotina diária podem chegar juntos e nunca mandam dois e-mails.
-- • app.vendas_aviso_reservar: confere que o aviso é DEVIDO pela MESMA fila do painel (app.vendas_avisos_lista: bloqueada, suspensa e prazo já
--   estão lá), que há e-mail e reserva por 1 h. Três falhas seguidas param a insistência (o aviso fica na fila do painel, como hoje).
-- • app.vendas_aviso_resultado: enviado → marca e registra o aviso pelo MESMO caminho do dono (app.vendas_aviso_feito: é o registro do "no ar"
--   que abre a contagem de 3 dias do restante); não enviado → libera a reserva e conta a falha.
-- Só o service_role executa. Nada aqui lê ou grava texto do cliente além do e-mail.

alter table app.entregas
  add column aviso_email text check (aviso_email is null or (
    char_length(aviso_email) <= 254 and char_length(split_part(aviso_email, '@', 1)) <= 64
    and aviso_email ~ '^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$')),
  add column aviso_email_em timestamptz;

create table app.avisos_envios (
  conversa_id   uuid not null references app.conversas (id) on delete cascade,
  momento       text not null check (momento in ('previa', 'no_ar', 'material_parado', 'material_apagar', 'restante_lembrete_1', 'restante_lembrete_2')),
  reservado_ate timestamptz,
  falhas        integer not null default 0 check (falhas between 0 and 10),
  enviado_em    timestamptz,
  created_at    timestamptz not null default now(),
  primary key (conversa_id, momento)
);
alter table app.avisos_envios enable row level security;   -- (sem política: só as funções do backend leem e escrevem)
revoke all on app.avisos_envios from public, anon, authenticated, service_role;

-- ---------- o cliente informa (ou tira) o e-mail dos avisos ----------
create function app.vendas_aviso_email_salvar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e app.entregas; v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
begin
  if v_email is not null and (char_length(v_email) > 254 or char_length(split_part(v_email, '@', 1)) > 64
     or v_email !~ '^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$') then
    raise exception 'e-mail dos avisos inválido' using errcode = '22023';
  end if;
  e := privado.entrega_trava((p ->> 'conversa_id')::uuid, (p ->> 'visitante_id')::uuid, array['material', 'producao', 'previa', 'ajustes', 'aprovada', 'no_ar']);
  if not privado.freio_hora('aviso|email|' || e.conversa_id, 20) then return jsonb_build_object('ok', false, 'motivo', 'freio'); end if;
  update app.entregas set aviso_email = v_email, aviso_email_em = case when v_email is null then null else now() end where id = e.id;
  return jsonb_build_object('ok', true, 'tem', v_email is not null);
end $$;
revoke all on function app.vendas_aviso_email_salvar(jsonb) from public, anon, authenticated, service_role;
grant execute on function app.vendas_aviso_email_salvar(jsonb) to service_role;

-- ---------- reservar o envio de UM aviso ----------
create function app.vendas_aviso_reservar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; e app.entregas; v_momento text := p ->> 'momento'; v_devido boolean; v_cod text; r app.avisos_envios;
begin
  if v_momento is null or v_momento not in ('previa', 'no_ar', 'material_parado', 'material_apagar', 'restante_lembrete_1', 'restante_lembrete_2') then
    raise exception 'aviso: momento fora da lista' using errcode = '22023';
  end if;
  select id into v_org from app.organizacoes where slug = p ->> 'org_slug';
  if not found then raise exception 'organização não encontrada' using errcode = 'P0002'; end if;
  select * into e from app.entregas where org_id = v_org and conversa_id = (p ->> 'conversa_id')::uuid for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'sem_entrega'); end if;
  if e.aviso_email is null then return jsonb_build_object('ok', false, 'motivo', 'sem_email'); end if;
  -- devido pela fila do painel (a regra de quando cada aviso vale mora num lugar só)
  select exists (select 1 from jsonb_array_elements(app.vendas_avisos_lista(jsonb_build_object('org_slug', p ->> 'org_slug')) -> 'itens') i
                  where i ->> 'conversa_id' = e.conversa_id::text and i ->> 'momento' = v_momento) into v_devido;
  if not v_devido then return jsonb_build_object('ok', false, 'motivo', 'nao_devido'); end if;
  insert into app.avisos_envios as a (conversa_id, momento, reservado_ate) values (e.conversa_id, v_momento, now() + interval '1 hour')
  on conflict (conversa_id, momento) do update set reservado_ate = now() + interval '1 hour'
    where a.enviado_em is null and (a.reservado_ate is null or a.reservado_ate < now()) and a.falhas < 3
  returning * into r;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'reservado'); end if;
  select codigo into v_cod from app.pedidos where conversa_id = e.conversa_id;
  return jsonb_build_object('ok', true, 'email', e.aviso_email, 'codigo', v_cod, 'conversa_id', e.conversa_id, 'passo', e.passo);
end $$;
revoke all on function app.vendas_aviso_reservar(jsonb) from public, anon, authenticated, service_role;
grant execute on function app.vendas_aviso_reservar(jsonb) to service_role;

-- ---------- o resultado do envio ----------
create function app.vendas_aviso_resultado(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_cod text; v_conversa uuid := (p ->> 'conversa_id')::uuid; v_momento text := p ->> 'momento'; v_reg jsonb;
begin
  select id into v_org from app.organizacoes where slug = p ->> 'org_slug';
  if not found then raise exception 'organização não encontrada' using errcode = 'P0002'; end if;
  select pd.codigo into v_cod from app.pedidos pd join app.conversas cv on cv.id = pd.conversa_id where pd.conversa_id = v_conversa and cv.org_id = v_org;
  if v_cod is null then raise exception 'pedido não encontrado' using errcode = 'P0002'; end if;
  if jsonb_typeof(p -> 'enviado') <> 'boolean' then raise exception 'aviso: enviado é sim ou não' using errcode = '22023'; end if;
  if (p ->> 'enviado')::boolean then
    update app.avisos_envios set enviado_em = now(), reservado_ate = null where conversa_id = v_conversa and momento = v_momento and enviado_em is null;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'sem_reserva'); end if;
    -- o registro do dono; se ele recusar (entrega bloqueada entre a reserva e agora), o e-mail JÁ saiu: a marca de enviado fica
    begin
      v_reg := app.vendas_aviso_feito(jsonb_build_object('org_slug', p ->> 'org_slug', 'codigo', v_cod, 'momento', v_momento));
    exception when others then
      v_reg := jsonb_build_object('ok', false, 'motivo', 'erro');
    end;
    return jsonb_build_object('ok', true, 'registro', v_reg);
  end if;
  update app.avisos_envios set reservado_ate = null, falhas = least(falhas + 1, 10)
   where conversa_id = v_conversa and momento = v_momento and enviado_em is null;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.vendas_aviso_resultado(jsonb) from public, anon, authenticated, service_role;
grant execute on function app.vendas_aviso_resultado(jsonb) to service_role;

-- ---------- a retenção: 30 dias depois de concluído ou encerrado, o e-mail dos avisos sai do banco ----------
create function app.rotinas_avisos_reter(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update app.entregas set aviso_email = null, aviso_email_em = null
   where aviso_email is not null and passo in ('concluida', 'encerrada') and updated_at < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'apagados', v_n);
end $$;
revoke all on function app.rotinas_avisos_reter(jsonb) from public, anon, authenticated, service_role;
grant execute on function app.rotinas_avisos_reter(jsonb) to service_role;
