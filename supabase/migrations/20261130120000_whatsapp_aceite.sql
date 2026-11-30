-- ==========================================================================
-- O ACEITE PELO ZAP (etapa Z1a, docs/specs/2026-11-30-zap-pedido-aceite.md). No site o aceite é a caixa da tela; no Zap é
-- um texto versionado que o CÓDIGO manda numa mensagem própria e um "aceito" que o código lê. Prova do consentimento
-- (LGPD art. 8º §2º): a versão e o hash do texto (já gravados no pedido, como no site) + quando e por qual mensagem o
-- texto foi ENTREGUE + por qual mensagem veio o "aceito".
--
-- • whatsapp_aceites: a marca de entrega, uma por conversa (a última entrega vale). Gravada só DEPOIS que a Kapso aceitou
--   o envio (revisão da spec, 2: sem a marca, um "aceito" não faz pedido). Sem texto de ninguém. Retenção: 7 dias (a prova
--   que fica é o evento abaixo, que segue a conversa).
-- • app.eventos_funil ganha o tipo 'aceite_zap': os ids das duas mensagens, os horários, a versão e o hash; sem texto.
-- Roda uma vez, numa transação, pelo SQL Editor (só cria objetos novos e troca a lista de tipos de evento).
-- ==========================================================================

create table privado.whatsapp_aceites (
  conversa_id  uuid primary key,
  numero       text not null check (numero ~ '^[0-9]{6,20}$'),
  versao       text not null check (versao ~ '^a[0-9]{1,3}$'),
  hash         text not null check (hash ~ '^[0-9a-f]{64}$'),
  mensagem_id  text not null check (mensagem_id ~ '^[A-Za-z0-9._:=+/-]{1,200}$'),
  enviado_em   timestamptz not null default now(),
  usado_em     timestamptz
);
create index whatsapp_aceites_quando on privado.whatsapp_aceites (enviado_em);
alter table privado.whatsapp_aceites enable row level security;
revoke all on privado.whatsapp_aceites from public, anon, authenticated, service_role;

alter table app.eventos_funil drop constraint eventos_funil_tipo_check;
alter table app.eventos_funil add constraint eventos_funil_tipo_check check (tipo in (
  'conversa_iniciada', 'briefing_completo', 'estimativa_mostrada', 'contato_informado',
  'direcoes_solicitadas', 'direcoes_prontas', 'direcoes_falharam', 'direcao_escolhida',
  'alteracao_pedida', 'escopo_apresentado', 'escopo_confirmado', 'pagamento_iniciado',
  'pagamento_confirmado', 'ia_falhou', 'tentativa_bloqueada', 'freio_ip',
  'respostas_formulario', 'confirmacao_whatsapp', 'pedido_expirado', 'pedido_descartado',
  'retomada_criada', 'retomada_usada', 'lembrete_enviado',
  'ajuste_desfeito', 'pedido_livre', 'pedido_livre_resolvido',
  'entrega_criada', 'material_salvo', 'material_arquivo', 'material_recusado', 'material_enviado',
  'material_importado', 'material_limpo', 'link_pedido_criado', 'link_pedido_usado', 'link_pedido_revogado',
  'material_dispensado', 'previa_pronta', 'previa_ajustes', 'previa_aprovada', 'site_no_ar',
  'restante_iniciado', 'restante_pago', 'entrega_suspensa', 'entrega_encerrada', 'aviso_registrado', 'material_apagado',
  -- (Z1a) a prova do aceite pelo Zap: só ids, horários, versão e hash
  'aceite_zap'));

-- a entrega do aceite: só para a conversa que é DESTE número (whatsapp_contatos) e nasceu no WhatsApp
create function app.whatsapp_aceite_entregue(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := p ->> 'numero';
  v_conversa uuid := privado.whatsapp_uuid(p ->> 'conversa_id');
begin
  if v_numero is null or v_numero !~ '^[0-9]{6,20}$' or v_conversa is null
     or coalesce(p ->> 'versao', '') !~ '^a[0-9]{1,3}$' or coalesce(p ->> 'hash', '') !~ '^[0-9a-f]{64}$'
     or coalesce(p ->> 'mensagem_id', '') !~ '^[A-Za-z0-9._:=+/-]{1,200}$' then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.whatsapp_contatos k join app.conversas c on c.id = k.conversa_id
                  where k.numero = v_numero and k.conversa_id = v_conversa and c.origem_fonte = 'whatsapp') then
    return jsonb_build_object('ok', false, 'motivo', 'conversa');
  end if;
  delete from privado.whatsapp_aceites where enviado_em < now() - interval '7 days';
  insert into privado.whatsapp_aceites (conversa_id, numero, versao, hash, mensagem_id)
  values (v_conversa, v_numero, p ->> 'versao', p ->> 'hash', p ->> 'mensagem_id')
  on conflict (conversa_id) do update set numero = excluded.numero, versao = excluded.versao, hash = excluded.hash,
    mensagem_id = excluded.mensagem_id, enviado_em = now(), usado_em = null;
  return jsonb_build_object('ok', true);
end $$;

-- a última entrega ainda não usada, do número e da conversa (ou nada)
create function app.whatsapp_aceite_ler(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a privado.whatsapp_aceites;
begin
  if coalesce(p ->> 'numero', '') !~ '^[0-9]{6,20}$' or privado.whatsapp_uuid(p ->> 'conversa_id') is null then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  select * into a from privado.whatsapp_aceites
   where conversa_id = privado.whatsapp_uuid(p ->> 'conversa_id') and numero = p ->> 'numero' and usado_em is null;
  if not found then return jsonb_build_object('aceite', null); end if;
  return jsonb_build_object('aceite', jsonb_build_object('versao', a.versao, 'hash', a.hash, 'mensagem_id', a.mensagem_id,
    'enviado_em', a.enviado_em, 'idade_s', extract(epoch from now() - a.enviado_em)::integer));
end $$;

-- o aceite virou pedido: marca usado e grava a prova (evento sem texto)
create function app.whatsapp_aceite_usado(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a privado.whatsapp_aceites; c app.conversas;
begin
  if coalesce(p ->> 'numero', '') !~ '^[0-9]{6,20}$' or privado.whatsapp_uuid(p ->> 'conversa_id') is null
     or coalesce(p ->> 'aceito_id', '') !~ '^[A-Za-z0-9._:=+/-]{1,200}$'
     or coalesce(p ->> 'aceito_em', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$' then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  update privado.whatsapp_aceites set usado_em = now()
   where conversa_id = privado.whatsapp_uuid(p ->> 'conversa_id') and numero = p ->> 'numero' and usado_em is null
     -- (revisão de segurança, M2) o "aceito" é DEPOIS da entrega (hora da mensagem, com 5 s de folga de relógio) e não do futuro
     and (p ->> 'aceito_em')::timestamptz >= enviado_em - interval '5 seconds' and (p ->> 'aceito_em')::timestamptz <= now() + interval '1 minute'
   returning * into a;
  if not found then return jsonb_build_object('ok', false); end if;
  select * into c from app.conversas where id = a.conversa_id;
  perform privado.evento(c.org_id, c.id, 'aceite_zap', jsonb_build_object('versao', a.versao, 'hash', a.hash,
    'aceite_mensagem', a.mensagem_id, 'aceite_enviado_em', a.enviado_em, 'aceito_mensagem', p ->> 'aceito_id', 'aceito_em', (p ->> 'aceito_em')::timestamptz, 'pedido_em', now()));
  return jsonb_build_object('ok', true);
end $$;

-- (revisão de segurança, retenção) a rotina diária também apaga as marcas de entrega com mais de 7 dias (sem depender de
-- uma entrega nova). CREATE OR REPLACE mantém as permissões da função (só service_role)
create or replace function app.rotinas_whatsapp(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p integer; v_r integer; v_c integer; v_a integer;
begin
  update privado.whatsapp_recebidas set estado = 'falhou', motivo = 'sem resposta', texto = null
   where estado in ('recebida', 'tratando') and recebida_em < now() - interval '1 hour';
  get diagnostics v_p = row_count;
  delete from privado.whatsapp_recebidas where recebida_em < now() - interval '7 days';
  get diagnostics v_r = row_count;
  delete from privado.whatsapp_contatos where ultima_em < now() - interval '60 days' and (ocupado_ate is null or ocupado_ate < now());
  get diagnostics v_c = row_count;
  delete from privado.whatsapp_aceites where enviado_em < now() - interval '7 days';
  get diagnostics v_a = row_count;
  return jsonb_build_object('pendentes_recolhidas', v_p, 'recebidas_apagadas', v_r, 'contatos_apagados', v_c, 'aceites_apagados', v_a);
end $$;

do $$
declare f text;
begin
  foreach f in array array['whatsapp_aceite_entregue', 'whatsapp_aceite_ler', 'whatsapp_aceite_usado'] loop
    execute format('revoke all on function app.%I(jsonb) from public, anon, authenticated', f);
    execute format('grant execute on function app.%I(jsonb) to service_role', f);
  end loop;
end $$;
