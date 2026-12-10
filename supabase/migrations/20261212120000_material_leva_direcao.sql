-- O PACOTE DO MATERIAL LEVA O MODELO APROVADO: o site de entrega sai da direção que o cliente escolheu, com os ajustes
-- aplicados até o aceite (a mesma versão que o resumo mostrou: api/_vendas/fluxo.mjs, "escopo"). Ajuste aplicado e já
-- apagado pelo prazo de privacidade devolve direção nula: voltar à escolhida entregaria o texto sem o que foi combinado.
-- O resto da função é igual ao de 20261023120300_pr3b2_dono.sql (create or replace mantém as concessões).
create or replace function app.vendas_material_para_baixar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; e app.entregas; m app.materiais; c app.conversas; pr app.propostas; l app.leads; v_codigo text := p ->> 'codigo';
  ult app.alteracoes; v_direcao jsonb;
begin
  select id into v_org from app.organizacoes where slug = p ->> 'org_slug';
  if not found then raise exception 'organização não encontrada' using errcode = 'P0002'; end if;
  select e2.* into e from app.entregas e2 join app.pedidos pd on pd.conversa_id = e2.conversa_id where pd.codigo = v_codigo and e2.org_id = v_org;
  if not found then raise exception 'pedido não encontrado' using errcode = 'P0002'; end if;
  select * into m from app.materiais where entrega_id = e.id;
  if m.status not in ('enviado', 'importado') then raise exception 'o cliente ainda não enviou o material' using errcode = '55000'; end if;
  select * into c from app.conversas where id = e.conversa_id;
  select * into pr from app.propostas where id = e.proposta_id;
  select * into l from app.leads where id = c.lead_id;
  select a.* into ult from app.alteracoes a
   where a.org_id = e.org_id and a.conversa_id = e.conversa_id and a.direcao_id = pr.direcao_id and a.status = 'aplicada'
     and coalesce(a.aplicada_em, a.created_at) <= pr.respondida_em
   order by a.aplicada_em desc nulls last, a.created_at desc limit 1;
  if found then v_direcao := ult.resultado;
  else select d.conteudo into v_direcao from app.direcoes d where d.org_id = e.org_id and d.conversa_id = e.conversa_id and d.id = pr.direcao_id;
  end if;
  return jsonb_build_object(
    'codigo', v_codigo,
    'material', jsonb_build_object('status', m.status, 'dados', m.dados, 'negocio', m.negocio, 'autorizacao', m.autorizacao, 'enviado_em', m.enviado_em),
    'negocio', jsonb_build_object('nome', c.briefing #>> '{negocio,nome}', 'segmento', c.briefing #>> '{negocio,segmento}', 'cidade', c.briefing #>> '{negocio,cidade}'),
    'proposta', jsonb_build_object('formato', c.briefing #>> '{projeto,formato}', 'valor_total', pr.valor_total, 'sinal_percentual', pr.sinal_percentual,
                                   'prazo_dias', e.prazo_dias, 'aceita_em', pr.respondida_em, 'escopo', pr.escopo),
    'direcao', v_direcao,
    'entrada_paga_em', e.prazo ->> 'entrada_em',
    'whatsapp_contato', l.telefone,
    'arquivos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'papel', a.papel, 'ordem', a.ordem, 'caminho', a.caminho, 'tipo_real', a.tipo_real, 'tamanho_real', a.tamanho_real)
                                           order by a.papel, a.ordem) from app.material_arquivos a where a.entrega_id = e.id and a.status = 'conferido'), '[]'::jsonb));
end $$;
