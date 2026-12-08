-- ==========================================================================
-- A ENTRADA PAGA AVISA O DONO (08/12/2026). Aplicar DEPOIS de 20261207120000_encerrar_por_restante.sql.
-- app.pagamentos_aplicar já devolve o `alerta` do estorno, da contestação e do restante; a entrada aprovada não devolvia nada, e o dono não sabia da venda.
-- Agora ela devolve { codigo, evento: 'entrada_paga', parcela: 'entrada' } (o código só se o pedido existe; nenhum dado do cliente).
-- Uma vez só: `aplicado = 'aprovada'` sai apenas da chamada que muda o pagamento de pendente para pago, sob as travas; a confirmação repetida
-- (aviso do Mercado Pago, consulta da página, reconciliação) volta `sem_mudanca`, e a segunda order paga volta `duplicada`.
-- Só envolve a função anterior (renomeada e fechada), com a MESMA assinatura e o mesmo privilégio (só service_role). Não muda dado nem tabela.
-- ==========================================================================

alter function app.pagamentos_aplicar(jsonb) rename to pagamentos_aplicar_1207;
revoke all on function app.pagamentos_aplicar_1207(jsonb) from public, anon, authenticated, service_role;

create function app.pagamentos_aplicar(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_codigo text;
begin
  r := app.pagamentos_aplicar_1207(p);
  if r ->> 'aplicado' = 'aprovada' then
    begin   -- (o aviso nunca derruba o registro do pagamento)
      select pd.codigo into v_codigo
        from app.pagamentos pg
        join app.propostas pr on pr.id = pg.proposta_id
        left join app.pedidos pd on pd.conversa_id = pr.conversa_id
       where pg.parcela = 'sinal' and pg.gateway_ref = p -> 'retrato' ->> 'order_id';
      if found then   -- (a order do restante não é de parcela 'sinal': nunca é chamada de entrada)
        r := r || jsonb_build_object('alerta', jsonb_strip_nulls(jsonb_build_object('codigo', v_codigo, 'evento', 'entrada_paga', 'parcela', 'entrada')));
      end if;
    exception when others then
      raise warning 'pagamentos_aplicar: o alerta da entrada paga não saiu (%)', sqlstate;
    end;
  end if;
  return r;
end $$;
revoke all on function app.pagamentos_aplicar(jsonb) from public, anon, authenticated;
grant execute on function app.pagamentos_aplicar(jsonb) to service_role;
