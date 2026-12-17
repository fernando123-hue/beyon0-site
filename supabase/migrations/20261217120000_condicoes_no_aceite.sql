-- (17/12, dono) As CONDIÇÕES no "Li e confirmo": a caixa do resumo passa a dizer "Li e confirmo este escopo, o valor, o prazo e as condições",
-- com o link para /condicoes. A proposta aceita guarda QUAL texto das condições valia: a versão (a data de "Última atualização" da página,
-- a mesma condicoes_versao da captação) e o hash (SHA-256 do texto visível da página, calculado no código a partir do texto da versão; o
-- cliente só diz qual versão viu e o servidor só aceita a vigente). Desistência, 24 horas do restante, domínio no nome do cliente e o rodapé
-- estão só em /condicoes, não no texto do escopo: sem isto, o "sim" a elas não ficava registrado. Não são dado pessoal (provam o texto,
-- não a pessoa): a retenção não precisa apagá-las. Propostas aceitas antes desta migration ficam com as duas colunas nulas.
alter table app.propostas
  add column condicoes_versao date,
  add column condicoes_hash text check (condicoes_hash ~ '^[0-9a-f]{64}$');

-- a confirmação COM as condições, numa transação só: a função de hoje (etapa, confirmação explícita, proposta enviada, início imediato,
-- evento) e, no mesmo passo, a versão e o hash na proposta que ela aceitou. Sem versão ou hash bem formados, nada é gravado
create function app.vendas_confirmar_escopo_com_condicoes(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if coalesce(p ->> 'condicoes_versao', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(p ->> 'condicoes_hash', '') !~ '^[0-9a-f]{64}$' then
    raise exception 'versão das condições inválida' using errcode = '22023';
  end if;
  r := app.vendas_confirmar_escopo(p - 'condicoes_versao' - 'condicoes_hash');
  update app.propostas set condicoes_versao = (p ->> 'condicoes_versao')::date, condicoes_hash = p ->> 'condicoes_hash'
    where id = (r ->> 'proposta_id')::uuid;
  return r;
end $$;

-- só o backend executa (o padrão das funções de vendas)
revoke all on function app.vendas_confirmar_escopo_com_condicoes(jsonb) from public, anon, authenticated;
grant execute on function app.vendas_confirmar_escopo_com_condicoes(jsonb) to service_role;

-- (revisão técnica) a prova não muda depois de gravada: a trava da proposta enviada (20261007120000_vendas_tabelas.sql) passa a proteger a
-- versão e o hash das condições como protege respondida_em e inicio_imediato_em (gravados uma vez, nunca trocados nem apagados). Mesma função,
-- com a linha nova; o resto, igual
create or replace function privado.proposta_imutavel() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'rascunho' and (
       (new.titulo, new.escopo, new.valor_total, new.moeda, new.validade, new.versao, new.sinal_percentual, new.prazo_dias)
         is distinct from (old.titulo, old.escopo, old.valor_total, old.moeda, old.validade, old.versao, old.sinal_percentual, old.prazo_dias)
       or (new.lead_id is distinct from old.lead_id and new.lead_id is not null)
       or (old.projeto_id is not null and new.projeto_id is distinct from old.projeto_id)
       or (old.enviada_em is not null and new.enviada_em is distinct from old.enviada_em)
       or (old.respondida_em is not null and new.respondida_em is distinct from old.respondida_em)
       or (old.inicio_imediato_em is not null and new.inicio_imediato_em is distinct from old.inicio_imediato_em)
       or ((old.condicoes_versao is not null or old.condicoes_hash is not null)
           and (new.condicoes_versao, new.condicoes_hash) is distinct from (old.condicoes_versao, old.condicoes_hash))) then
    raise exception 'proposta enviada não muda: crie uma nova versão' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'rascunho' and new.status = 'enviada') or
       (old.status = 'enviada' and new.status in ('aceita', 'recusada', 'expirada', 'substituida'))) then
    raise exception 'mudança de situação inválida: % para %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;

-- (revisão técnica) a auditoria das propostas leva também o VALOR da versão e do hash (não são dado pessoal; os campos que mudam ela já
-- registrava pelo nome). Mesmo gatilho de 20261006120400_app_auditoria.sql, com os dois campos a mais
drop trigger auditar on app.propostas;
create trigger auditar after insert or update or delete on app.propostas
  for each row execute function privado.auditar('status', 'versao', 'valor_total', 'moeda', 'validade', 'enviada_em', 'respondida_em', 'lead_id', 'projeto_id',
    'condicoes_versao', 'condicoes_hash');
