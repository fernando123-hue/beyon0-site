-- Ativa a tabela-rascunho (docs/fase2/regras-rascunho-v1.json). Gerado por docs/fase2/gerar-ativar-sql.mjs; não edite à mão.
-- ORDEM: rodar SÓ DEPOIS do deploy, no MESMO ambiente, do código que aceita tabela sem a urgência. Rodado antes, o código antigo
-- recusa esta tabela e o orçamento e o Zero ficam "em atualização". Logo depois do deploy, rodar: até lá a venda segue pela anterior.
-- VOLTA, nesta ordem: 1) rodar docs/fase2/regras-v6-ativar.sql (o código novo aceita a v6); 2) só depois voltar o código.
-- Rodar no SQL Editor do Supabase, primeiro no banco de teste. Uma ativa por organização (índice regras_uma_ativa).
-- Aborta sem mudar nada se a organização não existir ou se esta mesma tabela já estiver ativa (rodar de novo é seguro).
do $ativar$
declare v_org uuid; v_regras jsonb := $tabela${"_status":"Tabela ativada a partir de docs/fase2/regras-rascunho-v1.json; o histórico das decisões está no _status desse arquivo.","moeda":"BRL","sinal_percentual":40,"prazo_max_dias":60,"arredondamento":10,"formatos":{"landing_page":{"nome":"Landing page","base":2900,"piso":1500,"prazo_dias":8,"paginas_incluidas":1,"inclui":["Uma página com até 7 seções","Celular primeiro","Botão de WhatsApp e formulário","SEO básico e medição","Publicação no domínio do cliente"]},"institucional":{"nome":"Site institucional","base":7900,"piso":4500,"prazo_dias":13,"paginas_incluidas":5,"inclui":["Até 5 páginas","Celular primeiro","WhatsApp e formulário","SEO básico e medição","Publicação no domínio do cliente"]}},"adicionais":{"pagina_extra":{"nome":"Página extra","valor":350,"prazo_dias":0.5,"max":10,"prioridade":5},"visual_exclusivo":{"nome":"Visual exclusivo (desenhado do zero, sem modelo)","valor":3900,"prazo_dias":3,"max":1,"prioridade":8,"requer":["institucional"]},"textos":{"nome":"Textos escritos pela Beyon Zero (por página)","valor":350,"prazo_dias":0.25,"max":15,"prioridade":10},"imagens":{"nome":"Curadoria de imagens","valor":250,"prazo_dias":0.5,"max":1,"prioridade":20},"formulario_avancado":{"nome":"Formulário com etapas ou anexos","valor":300,"prazo_dias":0.5,"max":3,"prioridade":30},"integracao":{"nome":"Integração (CRM, planilha, sistema)","valor":900,"prazo_dias":1,"max":3,"prioridade":35},"interacao_leve":{"nome":"Animações de entrada e rolagem no site todo","valor":900,"prazo_dias":1,"max":1,"prioridade":36},"interacao_assinatura":{"nome":"Interação de assinatura (animação interativa única, como as do site da Beyon Zero)","valor":3500,"prazo_dias":2,"max":3,"prioridade":37}},"multiplicadores":{"complexidade_alta":{"fator":1.25,"descricao":"Integrações ou regras de negócio fora do padrão"}},"descontos_autorizados":[],"limites":{"valor_max_automatico":10000000,"valor_max_projeto":10000000}}$tabela$::jsonb; n integer;
begin
  select id into v_org from app.organizacoes where slug = 'beyon-zero';
  if v_org is null then raise exception 'organização beyon-zero não existe neste banco'; end if;
  if exists (select 1 from app.regras_comerciais where org_id = v_org and status = 'ativa' and regras = v_regras) then
    raise exception 'esta tabela já está ativa: nada a fazer';
  end if;
  update app.regras_comerciais set status = 'arquivada' where org_id = v_org and status = 'ativa';
  insert into app.regras_comerciais (org_id, versao, status, regras, fontes, aprovada_em)
  select v_org, coalesce(max(versao), 0) + 1, 'ativa', v_regras, 'aprovada pelo dono em 2026-12-03 (chat): 1, a pergunta Escondo os 9 ate validar (itens fora da oferta ate passar no teste na propria Beyon).', now() from app.regras_comerciais where org_id = v_org;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'esperava gravar 1 tabela, gravou %', n; end if;
end
$ativar$;
-- conferir: select versao, status, regras -> 'formatos' ? 'sob_medida' as tem_atelier from app.regras_comerciais order by versao;
