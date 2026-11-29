-- ==========================================================================
-- O WHATSAPP DA BEYON (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o Zero responde pelo número oficial
-- (Kapso). Duas tabelas fechadas no esquema privado; só as funções abaixo (service_role) leem e escrevem.
--
-- • whatsapp_recebidas: o descarte DURÁVEL de repetido (revisões do PR 1): message_id único. A mensagem é guardada ANTES de
--   responder; o TEXTO não fica aqui (só id, número, estado, motivo curto). Retenção: 7 dias.
-- • whatsapp_contatos: o número como "visitante" do Zero (visitante anônimo + conversa do site). refresh = o refresh token do
--   visitante (segredo; gira a cada uso, por isso a VEZ: uma mensagem por número de cada vez, ocupado_ate com prazo).
--   Retenção: 60 dias depois da última mensagem (o prazo das conversas de quem não fechou, privacidade.html); apagar o contato
--   não apaga a conversa do Zero, que segue a retenção dela.
-- ==========================================================================

create table privado.whatsapp_contatos (
  numero        text primary key check (numero ~ '^[0-9]{6,20}$'),
  visitante_id  uuid,
  conversa_id   uuid,
  refresh       text check (refresh is null or char_length(refresh) between 1 and 2000),
  ocupado_ate   timestamptz,
  criado_em     timestamptz not null default now(),
  ultima_em     timestamptz not null default now()
);
create index whatsapp_contatos_ultima on privado.whatsapp_contatos (ultima_em);
alter table privado.whatsapp_contatos enable row level security;
revoke all on privado.whatsapp_contatos from public, anon, authenticated, service_role;

create table privado.whatsapp_recebidas (
  message_id   text primary key check (message_id ~ '^[A-Za-z0-9._:=+/-]{1,200}$'),
  numero       text check (numero is null or numero ~ '^[0-9]{6,20}$'),
  recebida_em  timestamptz not null default now(),
  estado       text not null default 'recebida' check (estado in ('recebida', 'respondida', 'falhou')),
  motivo       text check (motivo is null or motivo ~ '^[a-z0-9 _-]{1,40}$')
);
create index whatsapp_recebidas_quando on privado.whatsapp_recebidas (recebida_em);
alter table privado.whatsapp_recebidas enable row level security;
revoke all on privado.whatsapp_recebidas from public, anon, authenticated, service_role;

-- receber: guarda a mensagem; repetida (mesmo message_id) = nova false. Devolve quantas chegaram nas últimas 24 h (o teto do canal)
create function app.whatsapp_receber(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := p ->> 'message_id';
  v_numero text := nullif(p ->> 'numero', '');
  v_n integer;
begin
  if v_id is null or v_id !~ '^[A-Za-z0-9._:=+/-]{1,200}$' or (v_numero is not null and v_numero !~ '^[0-9]{6,20}$') then
    raise exception 'mensagem inválida' using errcode = '22023';
  end if;
  insert into privado.whatsapp_recebidas (message_id, numero) values (v_id, v_numero) on conflict (message_id) do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('nova', v_n = 1,
    'ultimas_24h', (select count(*) from privado.whatsapp_recebidas where recebida_em > now() - interval '24 hours'));
end $$;

-- pegar a vez do número (cria o contato na 1ª vez). vez = false quando outra mensagem dele está sendo respondida
create function app.whatsapp_pegar_vez(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := p ->> 'numero';
  v_seg integer := coalesce((p ->> 'segundos')::integer, 90);
  c privado.whatsapp_contatos;
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_seg not between 10 and 300 then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  insert into privado.whatsapp_contatos (numero) values (v_numero) on conflict (numero) do nothing;
  update privado.whatsapp_contatos set ocupado_ate = now() + make_interval(secs => v_seg)
   where numero = v_numero and (ocupado_ate is null or ocupado_ate < now())
   returning * into c;
  if not found then return jsonb_build_object('vez', false); end if;
  return jsonb_build_object('vez', true, 'visitante_id', c.visitante_id, 'conversa_id', c.conversa_id, 'refresh', c.refresh);
end $$;

-- devolver a vez: grava a sessão nova (se veio) e solta o número. limpar = true apaga a sessão (refresh recusado)
create function app.whatsapp_devolver_vez(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := p ->> 'numero';
  v_limpar boolean := coalesce((p ->> 'limpar')::boolean, false);
  v_ref text := nullif(p ->> 'refresh', '');
  v_vis uuid := nullif(p ->> 'visitante_id', '')::uuid;
  v_conv uuid := nullif(p ->> 'conversa_id', '')::uuid;
  v_n integer;
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or (v_ref is not null and char_length(v_ref) > 2000) then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  update privado.whatsapp_contatos set
    visitante_id = case when v_limpar then null else coalesce(v_vis, visitante_id) end,
    conversa_id  = case when v_limpar then null else coalesce(v_conv, conversa_id) end,
    refresh      = case when v_limpar then null else coalesce(v_ref, refresh) end,
    ocupado_ate  = null,
    ultima_em    = now()
   where numero = v_numero;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- o estado final da mensagem (motivo curto, sem conteúdo)
create function app.whatsapp_marcar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_estado text := p ->> 'estado'; v_motivo text := nullif(p ->> 'motivo', ''); v_n integer;
begin
  if v_estado not in ('respondida', 'falhou') or (v_motivo is not null and v_motivo !~ '^[a-z0-9 _-]{1,40}$') then
    raise exception 'estado inválido' using errcode = '22023';
  end if;
  update privado.whatsapp_recebidas set estado = v_estado, motivo = v_motivo where message_id = p ->> 'message_id';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- a retenção (rotina diária): recebidas 7 dias; contatos 60 dias depois da última mensagem (nunca um ocupado agora)
create function app.rotinas_whatsapp(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r integer; v_c integer;
begin
  delete from privado.whatsapp_recebidas where recebida_em < now() - interval '7 days';
  get diagnostics v_r = row_count;
  delete from privado.whatsapp_contatos where ultima_em < now() - interval '60 days' and (ocupado_ate is null or ocupado_ate < now());
  get diagnostics v_c = row_count;
  return jsonb_build_object('recebidas_apagadas', v_r, 'contatos_apagados', v_c);
end $$;

do $$
declare f text;
begin
  foreach f in array array['whatsapp_receber', 'whatsapp_pegar_vez', 'whatsapp_devolver_vez', 'whatsapp_marcar', 'rotinas_whatsapp'] loop
    execute format('revoke all on function app.%I(jsonb) from public, anon, authenticated', f);
    execute format('grant execute on function app.%I(jsonb) to service_role', f);
  end loop;
end $$;
