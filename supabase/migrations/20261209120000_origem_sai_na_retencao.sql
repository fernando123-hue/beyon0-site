-- ==========================================================================
-- A ORIGEM DA VISITA sai na retenção (revisão de segurança do #402).
-- Com a contagem de visitas ligada, a campanha do link que a Beyon manda passa a
-- identificar o negócio.
-- • app.vendas_reter: igual à 20261115130000, mais campanha = null junto do código
--   da visita e do termo, e a mesma limpeza na conversa que nunca teve contato.
-- • a auditoria de app.leads e app.conversas deixa de copiar a campanha.
-- ==========================================================================

create or replace function app.vendas_reter(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_dias integer := coalesce((p ->> 'dias')::integer, 60);
  v_dias_contato integer := coalesce((p ->> 'dias_contato')::integer, 365);
  v_dias_pagos integer := coalesce((p ->> 'dias_pagos')::integer, 30);
  v_velhas uuid[];
  v_velhas_contato uuid[];
  v_pagas uuid[];
  v_conversas integer;
  v_mensagens integer;
  v_mensagens_pagas integer;
  v_ajustes integer;
  v_freio integer;
  v_leads integer;
  v_pagadores integer;
  v_anonimos uuid[];
  v_limite_contato timestamptz;
begin
  if least(v_dias, v_dias_contato, v_dias_pagos) < 30 then raise exception 'retenção mínima de 30 dias' using errcode = '22023'; end if;
  v_velhas := privado.conversas_paradas(now() - make_interval(days => v_dias));
  v_limite_contato := now() - make_interval(days => v_dias_contato);
  v_velhas_contato := privado.conversas_paradas(v_limite_contato);

  -- quem não fechou: o texto
  delete from app.mensagens m where m.conversa_id = any(v_velhas);
  get diagnostics v_mensagens = row_count;
  -- o ajuste também é texto do visitante: o pedido, as operações traduzidas dele e a direção com elas aplicadas
  update app.alteracoes a set pedido = '[apagado]', mudancas = '[]', resultado = null
  where a.conversa_id = any(v_velhas)
    and (a.pedido <> '[apagado]' or a.mudancas <> '[]'::jsonb or a.resultado is not null);
  get diagnostics v_ajustes = row_count;
  update app.conversas c set briefing = '{}' where c.id = any(v_velhas) and c.briefing <> '{}';
  get diagnostics v_conversas = row_count;

  -- quem pagou: só as mensagens, 30 dias depois da última atividade; contestado segura
  select coalesce(array_agg(c.id), '{}') into v_pagas
  from app.conversas c
  where c.ultima_atividade < now() - make_interval(days => v_dias_pagos)
    and (c.etapa = 'em_producao' or exists (
      select 1 from app.propostas pr join app.pagamentos pg on pg.org_id = pr.org_id and pg.proposta_id = pr.id
      where pr.org_id = c.org_id and pr.conversa_id = c.id and pg.status in ('pago', 'estornado')))
    and not exists (   -- (o estorno é final no banco: a contestação que chega depois dele aparece só na tentativa)
      select 1 from app.propostas pr join app.pagamentos pg on pg.org_id = pr.org_id and pg.proposta_id = pr.id
      where pr.org_id = c.org_id and pr.conversa_id = c.id
        and (pg.status = 'contestado' or exists (
          select 1 from app.tentativas_pagamento t where t.org_id = pg.org_id and t.pagamento_id = pg.id and t.status = 'contestada')));
  delete from app.mensagens m where m.conversa_id = any(v_pagas);
  get diagnostics v_mensagens_pagas = row_count;

  -- o contato de quem não fechou, em 12 meses: anonimizado (os ids voltam para limpar a conversa)
  with anonimizados as (
  update app.leads l
  set nome = '[apagado]', email = null, telefone = null, empresa = null, observacoes = null, motivo_perda = null,
      codigo_visita = null, termo = null, campanha = null   -- (ligam à visita; a campanha do link que a Beyon manda identifica o negócio)
  where l.nome is distinct from '[apagado]'
    and l.updated_at < v_limite_contato
    and l.status not in ('ganho', 'proposta') and l.cliente_id is null
    and exists (select 1 from app.conversas c where c.org_id = l.org_id and c.lead_id = l.id)
    and not exists (select 1 from app.conversas c where c.org_id = l.org_id and c.lead_id = l.id and not (c.id = any(v_velhas_contato)))
    and not exists (select 1 from app.projetos pr where pr.org_id = l.org_id and pr.lead_id = l.id)
  returning l.id)
  select coalesce(array_agg(id), '{}') into v_anonimos from anonimizados;
  v_leads := cardinality(v_anonimos);
  -- na conversa do lead anonimizado: o código da visita e o termo (ligam às métricas) e o aceite, que valia para o
  -- contato que saiu (se a pessoa voltar e informar de novo, um aceite novo é registrado)
  update app.conversas c set codigo_visita = null, termo = null, campanha = null, contato_aceite_em = null
  where c.lead_id = any(v_anonimos);
  -- quem começou o orçamento e nunca deixou contato: a origem da visita sai no mesmo prazo de 12 meses
  update app.conversas c set codigo_visita = null, termo = null, campanha = null
  where c.lead_id is null and c.id = any(v_velhas_contato)
    and (c.codigo_visita is not null or c.termo is not null or c.campanha is not null);

  -- o e-mail de quem pagou (ou tentou) serve só para a confirmação da entrada: o que sobrou sai em 30 dias (20261115130000)
  update app.tentativas_pagamento t set pagador_email = null
  where t.pagador_email is not null and t.created_at < now() - make_interval(days => v_dias_pagos);
  get diagnostics v_pagadores = row_count;

  delete from privado.freio_ip where dia < (now() at time zone 'America/Sao_Paulo')::date - 1;
  get diagnostics v_freio = row_count;
  return jsonb_build_object('mensagens_apagadas', v_mensagens, 'mensagens_pagas_apagadas', v_mensagens_pagas, 'briefings_esvaziados', v_conversas,
                            'ajustes_esvaziados', v_ajustes, 'leads_anonimizados', v_leads, 'dias', v_dias, 'dias_contato', v_dias_contato,
                            'dias_pagos', v_dias_pagos, 'freio_apagado', v_freio, 'pagadores_apagados', v_pagadores);
end $$;

revoke all on function app.vendas_reter(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_reter(jsonb) to service_role;

create or replace trigger auditar after insert or update or delete on app.leads
  for each row execute function privado.auditar('status', 'interesse', 'origem_meio', 'origem_fonte', 'cliente_id');
create or replace trigger auditar after insert or update or delete on app.conversas
  for each row execute function privado.auditar('etapa', 'lead_id', 'origem_meio', 'origem_fonte');

-- ---------- a pedido da pessoa (o Excluir do painel): a origem da visita sai do orçamento também ----------
-- (o contato é limpo antes da conversa: é por ela que se acha o contato que ficou sem o código por já haver outro com ele)
create function app.vendas_esquecer_visita(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as '
declare
  v_codigo text := p ->> ''codigo'';
  v_org uuid;
  v_leads integer;
  v_conversas integer;
begin
  if v_codigo is null or v_codigo !~ ''^[ACDEFGHJKMNPQRTUVWXY34679]{5}$'' then raise exception ''código inválido'' using errcode = ''22023''; end if;
  select o.id into v_org from app.organizacoes o where o.slug = p ->> ''org_slug'';
  update app.leads l set codigo_visita = null, termo = null, campanha = null,
    -- (quem só tinha o código ficaria sem nada que o identifique, e a tabela não aceita)
    nome = case when num_nonnulls(l.nome, l.email, l.telefone) = 0 then ''[apagado]'' else l.nome end
  where l.org_id = v_org and (l.codigo_visita is not null or l.termo is not null or l.campanha is not null)
    and (l.codigo_visita = v_codigo
    or exists (select 1 from app.conversas c where c.org_id = v_org and c.lead_id = l.id and c.codigo_visita = v_codigo));
  get diagnostics v_leads = row_count;
  update app.conversas c set codigo_visita = null, termo = null, campanha = null
  where c.org_id = v_org and c.codigo_visita = v_codigo;
  get diagnostics v_conversas = row_count;
  return jsonb_build_object(''registros'', v_leads + v_conversas);
end';

revoke all on function app.vendas_esquecer_visita(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_esquecer_visita(jsonb) to service_role;

-- ---------- tirar só a origem não é atividade do contato ----------
-- (sem isto o carimbo de updated_at reiniciaria o prazo de 12 meses de quem pediu para ser excluído;
--  o nome do gatilho vem depois de "carimbar" de propósito: os gatilhos rodam em ordem alfabética)
create function privado.manter_carimbo() returns trigger
language plpgsql set search_path = '' as '
begin
  new.updated_at := old.updated_at;
  new.updated_by := old.updated_by;
  return new;
end';
revoke all on function privado.manter_carimbo() from public, anon, authenticated;

create trigger manter_carimbo before update on app.leads
  for each row when (
    new.codigo_visita is null and new.termo is null and new.campanha is null
    and (old.codigo_visita is not null or old.termo is not null or old.campanha is not null)
    and to_jsonb(new) - array['codigo_visita', 'termo', 'campanha', 'updated_at', 'updated_by']
      = to_jsonb(old) - array['codigo_visita', 'termo', 'campanha', 'updated_at', 'updated_by'])
  execute function privado.manter_carimbo();
