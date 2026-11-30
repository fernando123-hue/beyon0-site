-- ==========================================================================
-- O WHATSAPP DA BEYON (PR 2a, docs/specs/2026-11-29-whatsapp-zero-responde.md): o Zero responde pelo número oficial
-- (Kapso). Duas tabelas fechadas no esquema privado; só as funções abaixo (service_role) leem e escrevem.
--
-- • whatsapp_recebidas: o descarte DURÁVEL de repetido (message_id único) e a FILA do número. O texto fica só até ser
--   respondido (as mensagens pendentes de um número viram UM turno do Zero; revisões da rodada 1: o waitUntil da Cloudflare
--   corta em 30 s e quem não pegou a vez não pode esperar). Depois de respondida, o texto vira null. Retenção: 7 dias.
-- • whatsapp_contatos: o número como "visitante" do Zero (visitante anônimo + conversa do site). refresh = o refresh token
--   do visitante (segredo; gira a cada uso). A VEZ: uma resposta por número de cada vez, com prazo e TOKEN DE POSSE (só quem
--   pegou devolve). Estados válidos da sessão: nada, visitante+refresh (a conversa não abriu), ou os três.
--   Retenção: 60 dias depois da última mensagem (o prazo das conversas de quem não fechou); a conversa do Zero segue a dela.
-- • Tetos: por número (30 em 24 h) ANTES do teto do canal (o global conta só as que passaram pelo do número: um chip só
--   não cala os outros clientes; revisão de segurança, M1). A conferência dos tetos é serializada por uma trava de
--   transação (rodada 2: count + insert sem trava deixava a concorrência furar o teto).
-- • Estados (rodada 2): recebida → tratando (TOMADA por quem tem a vez, com a posse, antes de perguntar ao Zero: ninguém
--   mais a lê nem desiste dela) → respondida/falhou. Quem não pegou a vez desiste só das que ainda estão `recebida`.
--   O estado final só sai de recebida/tratando (uma respondida nunca volta a falhou). Rodada 3: devolver a vez fecha as
--   próprias tomadas sem marca (falhou "sem marca"); a próxima vez devolve à fila a tomada de quem foi cortado no meio.
-- Roda uma vez, numa transação, pelo SQL Editor (só cria objetos novos; rodar de novo falha no 1º create, sem efeito).
-- ==========================================================================

create table privado.whatsapp_contatos (
  numero        text primary key check (numero ~ '^[0-9]{6,20}$'),
  visitante_id  uuid,
  conversa_id   uuid,
  refresh       text check (refresh is null or char_length(refresh) between 1 and 2000),
  ocupado_ate   timestamptz,
  posse         uuid,
  criado_em     timestamptz not null default now(),
  ultima_em     timestamptz not null default now(),
  check ((visitante_id is null and conversa_id is null and refresh is null)
      or (visitante_id is not null and refresh is not null))
);
create index whatsapp_contatos_ultima on privado.whatsapp_contatos (ultima_em);
alter table privado.whatsapp_contatos enable row level security;
revoke all on privado.whatsapp_contatos from public, anon, authenticated, service_role;

create table privado.whatsapp_recebidas (
  message_id   text primary key check (message_id ~ '^[A-Za-z0-9._:=+/-]{1,200}$'),
  numero       text check (numero is null or numero ~ '^[0-9]{6,20}$'),
  texto        text check (texto is null or char_length(texto) between 1 and 4096),
  recebida_em  timestamptz not null default now(),
  estado       text not null default 'recebida' check (estado in ('recebida', 'tratando', 'respondida', 'falhou', 'ignorada')),
  motivo       text check (motivo is null or motivo ~ '^[a-z0-9 _-]{1,40}$'),
  conta_canal  boolean not null default true,
  posse        uuid   -- de quem a tomou (estado tratando)
);
create index whatsapp_recebidas_quando on privado.whatsapp_recebidas (recebida_em);
create index whatsapp_recebidas_fila on privado.whatsapp_recebidas (numero, recebida_em) where estado = 'recebida';
alter table privado.whatsapp_recebidas enable row level security;
revoke all on privado.whatsapp_recebidas from public, anon, authenticated, service_role;

-- formatos (os erros são 22023, nunca o 22P02 de um cast)
create function privado.whatsapp_uuid(t text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  if t is null or t = '' then return null; end if;
  if t !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'uuid inválido' using errcode = '22023';
  end if;
  return t::uuid;
end $$;
revoke all on function privado.whatsapp_uuid(text) from public, anon, authenticated, service_role;

-- receber: guarda a mensagem (com o texto, se veio) e confere os tetos. nova = false para repetida (mesmo message_id).
-- barrada = 'numero' ou 'canal' quando passou de um teto (a linha fica, como falhou, sem texto)
create function app.whatsapp_receber(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := p ->> 'message_id';
  v_numero text := nullif(p ->> 'numero', '');
  v_texto text := nullif(p ->> 'texto', '');
  v_teto_num text := coalesce(p ->> 'teto_numero', '30');
  v_teto_can text := coalesce(p ->> 'teto_canal', '100');
  v_n integer; v_do_numero integer; v_do_canal integer;
begin
  if v_id is null or v_id !~ '^[A-Za-z0-9._:=+/-]{1,200}$' or (v_numero is not null and v_numero !~ '^[0-9]{6,20}$')
     or (v_texto is not null and char_length(v_texto) > 4096) or v_teto_num !~ '^[0-9]{1,5}$' or v_teto_can !~ '^[0-9]{1,6}$' then
    raise exception 'mensagem inválida' using errcode = '22023';
  end if;
  -- uma conferência de teto por vez (o volume é baixo: a fila serializada custa nada e o teto fica rígido)
  perform pg_advisory_xact_lock(hashtext('app.whatsapp_receber'));
  select count(*) into v_do_numero from privado.whatsapp_recebidas
   where numero = v_numero and recebida_em > now() - interval '24 hours';
  select count(*) into v_do_canal from privado.whatsapp_recebidas
   where conta_canal and recebida_em > now() - interval '24 hours';
  if v_numero is not null and v_do_numero >= v_teto_num::integer then
    insert into privado.whatsapp_recebidas (message_id, numero, estado, motivo, conta_canal)
      values (v_id, v_numero, 'falhou', 'teto do numero', false) on conflict (message_id) do nothing;
    get diagnostics v_n = row_count;
    return jsonb_build_object('nova', v_n = 1, 'barrada', 'numero');
  end if;
  if v_do_canal >= v_teto_can::integer then
    insert into privado.whatsapp_recebidas (message_id, numero, estado, motivo, conta_canal)
      values (v_id, v_numero, 'falhou', 'teto do canal', false) on conflict (message_id) do nothing;
    get diagnostics v_n = row_count;
    return jsonb_build_object('nova', v_n = 1, 'barrada', 'canal');
  end if;
  insert into privado.whatsapp_recebidas (message_id, numero, texto) values (v_id, v_numero, v_texto) on conflict (message_id) do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('nova', v_n = 1, 'barrada', null, 'ultimas_24h_canal', v_do_canal + v_n);
end $$;

-- pegar a vez do número (cria o contato na 1ª vez). vez = false quando outra resposta dele está em curso.
-- posse: o token que só quem pegou tem (devolver e as pendentes exigem)
create function app.whatsapp_pegar_vez(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := p ->> 'numero';
  v_seg text := coalesce(p ->> 'segundos', '45');
  v_posse uuid := gen_random_uuid();
  c privado.whatsapp_contatos;
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_seg !~ '^[0-9]{1,3}$' then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  if v_seg::integer not between 10 and 300 then raise exception 'pedido inválido' using errcode = '22023'; end if;
  insert into privado.whatsapp_contatos (numero) values (v_numero) on conflict (numero) do nothing;
  update privado.whatsapp_contatos set ocupado_ate = now() + make_interval(secs => v_seg::integer), posse = v_posse
   where numero = v_numero and (ocupado_ate is null or ocupado_ate < now())
   returning * into c;
  if not found then return jsonb_build_object('vez', false); end if;
  -- a vez anterior acabou (devolvida ou vencida: a vez dura mais que o corte de 30 s). Tomada que ainda está `tratando` é
  -- de quem foi cortado no meio: volta para a fila (rodada 3); quem devolve fecha as próprias antes (devolver_vez)
  update privado.whatsapp_recebidas set estado = 'recebida', posse = null where numero = v_numero and estado = 'tratando';
  return jsonb_build_object('vez', true, 'posse', v_posse, 'visitante_id', c.visitante_id, 'conversa_id', c.conversa_id, 'refresh', c.refresh);
end $$;

-- as pendentes do número (com texto, em ordem), só para quem tem a vez. As sem texto não entram (um áudio cuja marca
-- falhou não esconde as novas; a rotina as recolhe)
create function app.whatsapp_pendentes(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_numero text := p ->> 'numero'; v_posse uuid := privado.whatsapp_uuid(p ->> 'posse');
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_posse is null then raise exception 'pedido inválido' using errcode = '22023'; end if;
  if not exists (select 1 from privado.whatsapp_contatos where numero = v_numero and posse = v_posse and ocupado_ate > now()) then
    return jsonb_build_object('ok', false, 'itens', '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'itens', coalesce((
    select jsonb_agg(jsonb_build_object('message_id', r.message_id, 'texto', r.texto) order by r.recebida_em, r.message_id)
      from (select message_id, texto, recebida_em from privado.whatsapp_recebidas
             where numero = v_numero and estado = 'recebida' and texto is not null order by recebida_em, message_id limit 20) r), '[]'::jsonb));
end $$;

-- os ids de uma lista jsonb (1 a 20, formato do message_id; nulo ou fora do formato = 22023)
create function privado.whatsapp_ids(j jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare v_ids text[];
begin
  if jsonb_typeof(j) is distinct from 'array' or jsonb_array_length(j) not between 1 and 20 then
    raise exception 'lista inválida' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(j) x where jsonb_typeof(x) is distinct from 'string') then
    raise exception 'lista inválida' using errcode = '22023';
  end if;
  select array_agg(x) into v_ids from jsonb_array_elements_text(j) x;
  if exists (select 1 from unnest(v_ids) x where x !~ '^[A-Za-z0-9._:=+/-]{1,200}$') then
    raise exception 'lista inválida' using errcode = '22023';
  end if;
  return v_ids;
end $$;
revoke all on function privado.whatsapp_ids(jsonb) from public, anon, authenticated, service_role;

-- tomar: quem tem a vez marca como `tratando` as pendentes que vai mandar ao Zero (só as `recebida` do número).
-- Devolve as que tomou de fato: só elas vão no turno
create function app.whatsapp_tomar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_numero text := p ->> 'numero'; v_posse uuid := privado.whatsapp_uuid(p ->> 'posse'); v_ids text[]; v_tomadas jsonb;
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_posse is null then raise exception 'pedido inválido' using errcode = '22023'; end if;
  v_ids := privado.whatsapp_ids(p -> 'ids');
  if not exists (select 1 from privado.whatsapp_contatos where numero = v_numero and posse = v_posse and ocupado_ate > now()) then
    return jsonb_build_object('ok', false, 'ids', '[]'::jsonb);
  end if;
  with t as (
    update privado.whatsapp_recebidas set estado = 'tratando', posse = v_posse
     where numero = v_numero and estado = 'recebida' and message_id = any (v_ids)
     returning message_id
  ) select coalesce(jsonb_agg(message_id order by message_id), '[]'::jsonb) into v_tomadas from t;
  return jsonb_build_object('ok', true, 'ids', v_tomadas);
end $$;

-- devolver a vez: só com a posse. Grava a sessão (nada, visitante+refresh, ou os três) ou limpa; solta o número
create function app.whatsapp_devolver_vez(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := p ->> 'numero';
  v_posse uuid := privado.whatsapp_uuid(p ->> 'posse');
  v_limpar boolean := coalesce(p ->> 'limpar', 'false') = 'true';
  v_ref text := nullif(p ->> 'refresh', '');
  v_vis uuid := privado.whatsapp_uuid(p ->> 'visitante_id');
  v_conv uuid := privado.whatsapp_uuid(p ->> 'conversa_id');
  v_n integer;
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_posse is null or (v_ref is not null and char_length(v_ref) > 2000)
     or (v_conv is not null and (v_vis is null or v_ref is null)) or ((v_vis is null) <> (v_ref is null)) then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  update privado.whatsapp_contatos set
    visitante_id = case when v_limpar then null when v_vis is not null then v_vis else visitante_id end,
    conversa_id  = case when v_limpar then null when v_vis is not null then v_conv else conversa_id end,
    refresh      = case when v_limpar then null when v_vis is not null then v_ref else refresh end,
    ocupado_ate  = null, posse = null, ultima_em = now()
   where numero = v_numero and posse = v_posse;
  get diagnostics v_n = row_count;
  -- as tomadas desta vez que ficaram sem marca final (a marca falhou no banco): não sabemos se a resposta saiu, então não
  -- voltam à fila (resposta dobrada); fecham como falhou "sem marca" e o texto sai
  if v_n = 1 then
    update privado.whatsapp_recebidas set estado = 'falhou', motivo = 'sem marca', texto = null, posse = null
     where numero = v_numero and estado = 'tratando' and posse = v_posse;
  end if;
  return jsonb_build_object('ok', v_n = 1);
end $$;

-- o estado final das mensagens (lista de ids; motivo curto, sem conteúdo); o texto sai. Só sai de recebida/tratando
-- (uma respondida não volta a falhou). so_pendente = só as `recebida` (quem desiste sem a vez não mexe na tomada)
create function app.whatsapp_marcar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_estado text := p ->> 'estado'; v_motivo text := nullif(p ->> 'motivo', '');
  v_so_pendente boolean := coalesce(p ->> 'so_pendente', 'false') = 'true';
  v_ids text[]; v_n integer;
begin
  if v_estado is null or v_estado not in ('respondida', 'falhou', 'ignorada') or (v_motivo is not null and v_motivo !~ '^[a-z0-9 _-]{1,40}$') then
    raise exception 'estado inválido' using errcode = '22023';
  end if;
  v_ids := privado.whatsapp_ids(p -> 'ids');
  update privado.whatsapp_recebidas set estado = v_estado, motivo = v_motivo, texto = null
   where message_id = any (v_ids) and (estado = 'recebida' or (estado = 'tratando' and not v_so_pendente));
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n > 0, 'marcadas', v_n);
end $$;

-- a retenção e o recolhimento (rotina diária): pendente ou tomada (de quem foi cortado) com mais de 1 h vira falhou
-- "sem resposta" (o texto sai; o caminho normal já não deixa texto parado: quem não pega a vez desiste na hora);
-- recebidas 7 dias; contatos 60 dias depois da última mensagem (nunca um ocupado agora)
create function app.rotinas_whatsapp(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p integer; v_r integer; v_c integer;
begin
  update privado.whatsapp_recebidas set estado = 'falhou', motivo = 'sem resposta', texto = null
   where estado in ('recebida', 'tratando') and recebida_em < now() - interval '1 hour';
  get diagnostics v_p = row_count;
  delete from privado.whatsapp_recebidas where recebida_em < now() - interval '7 days';
  get diagnostics v_r = row_count;
  delete from privado.whatsapp_contatos where ultima_em < now() - interval '60 days' and (ocupado_ate is null or ocupado_ate < now());
  get diagnostics v_c = row_count;
  return jsonb_build_object('pendentes_recolhidas', v_p, 'recebidas_apagadas', v_r, 'contatos_apagados', v_c);
end $$;

do $$
declare f text;
begin
  foreach f in array array['whatsapp_receber', 'whatsapp_pegar_vez', 'whatsapp_pendentes', 'whatsapp_tomar', 'whatsapp_devolver_vez', 'whatsapp_marcar', 'rotinas_whatsapp'] loop
    execute format('revoke all on function app.%I(jsonb) from public, anon, authenticated', f);
    execute format('grant execute on function app.%I(jsonb) to service_role', f);
  end loop;
end $$;
