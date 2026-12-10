/* Teste de mutação: sabota as migrations de propósito e confere que os testes FALHAM. Um teste que nunca fica
   vermelho não prova nada.   node docs/testes/mutacao.mjs
   Cada sabotagem diz quais testes têm de pegá-la (padrão: os de banco da fundação). Desde 2026-10-07 (revisão técnica
   do PR #1, M4) também o DINHEIRO (conferência do pagamento), a máquina de estados da conversa e a retenção.
   Sabotagem com "fonte" não é de migration: sabota um arquivo de código do repositório NO LUGAR, com cópia de segurança
   restaurada no fim (e também se o processo morrer): é a única forma de provar o freio que vive no JS (api/_vendas/fluxo.mjs).
   Na partida, recusa rodar se um arquivo "fonte" já está sabotado ou tem mudança fora do git (revisão final do PR 2a, B7):
   a cópia de segurança guardaria a sabotagem de uma rodada que morreu como se fosse o original. A conferência da partida
   e a lista de sinais são testadas em docs/testes/mutacao.test.mjs (importar este arquivo não roda nada). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ORIGEM = path.join(RAIZ, 'supabase', 'migrations');
export const SABOTAGENS = [
  { nome: 'RLS de leitura aberta para todos', arquivo: '20261006120500_app_rls.sql',
    de: "for select to authenticated using (org_id in (select privado.minhas_orgs()))', t || '_ler'", para: "for select to authenticated using (true)', t || '_ler'" },
  /* (as três camadas abertas: só a concessão da tabela não basta, o anon nem tem USAGE no esquema app) */
  { nome: 'anon com leitura nos clientes', arquivo: '20261006120500_app_rls.sql', acrescentar: '\ngrant usage on schema app to anon;\ngrant select on app.clientes to anon;\ncreate policy anon_ve on app.clientes for select to anon using (true);\n' },
  { nome: 'chave estrangeira simples (sem org_id) no projeto', arquivo: '20261006120300_app_comercial.sql',
    de: 'foreign key (org_id, cliente_id) references app.clientes (org_id, id),\n  foreign key (org_id, lead_id) references app.leads', para: 'foreign key (cliente_id) references app.clientes (id),\n  foreign key (org_id, lead_id) references app.leads' },
  { nome: 'membro pode apagar', arquivo: '20261006120500_app_rls.sql',
    de: "using (org_id in (select privado.minhas_orgs(array[''dono'', ''admin''])))', t || '_apagar'", para: "using (org_id in (select privado.minhas_orgs()))', t || '_apagar'" },
  { nome: 'função nova sem revogar o EXECUTE de PUBLIC', arquivo: '20261006120500_app_rls.sql',
    acrescentar: '\ncreate function privado.esquecida() returns int language sql as $$ select 1 $$;\n' },
  { nome: 'auditoria copiando todos os valores', arquivo: '20261006120400_app_auditoria.sql', de: 'where k = any (seguros);', para: 'where true;' },
  /* ---- o dinheiro: a conferência do pagamento (fail closed) ---- */
  { nome: 'pagamento aceita dinheiro de outra conta do Mercado Pago', arquivo: '20261007130000_pagamentos.sql', testes: ['docs/testes/pagamentos-banco.test.mjs'],
    de: "    when coalesce(r ->> 'user_id', '') <> p ->> 'conta_esperada' then 'conta do provedor diferente'\n", para: '' },
  { nome: 'pagamento aceita valor diferente do cobrado', arquivo: '20261007130000_pagamentos.sql', testes: ['docs/testes/pagamentos-banco.test.mjs'],
    de: "    when v_total <> t.valor then 'valor total diferente'\n    when v_amount <> t.valor then 'valor da transação diferente'\n", para: '' },
  { nome: 'pagamento dado como pago com valor menor', arquivo: '20261007130000_pagamentos.sql', testes: ['docs/testes/pagamentos-banco.test.mjs'],
    de: "when v_estado = 'aprovada' and (v_pago is null or v_pago < t.valor) then", para: 'when false then' },
  /* ---- a máquina de estados da conversa ---- */
  { nome: 'conversa pula etapa (qualquer transição vale)', arquivo: '20261008120100_transicoes_conversa.sql', testes: ['docs/testes/auditoria-p1.test.mjs'],
    de: 'if not exists (select 1 from privado.transicoes_conversa t where t.de = old.etapa and t.para = new.etapa) then', para: 'if false then' },
  /* ---- a retenção: quem pagou não perde a conversa ---- */
  /* (a função vendas_reter vive na migration MAIS NOVA que a redefine: sabotar a antiga não tinha efeito) */
  { nome: 'retenção apaga o briefing e o contato de quem pagou', arquivo: '20261011120000_retencao_pagos_e_contato.sql', testes: ['docs/testes/fluxo-api.test.mjs'],
    de: "pg.status in ('pago', 'estornado', 'contestado')", para: "pg.status in ('estornado', 'contestado')" },
  /* (desde 20261209120000 a vendas_reter mora na migration da origem; a conversas_paradas, acima, segue na 20261011120000) */
  { nome: 'excluir a pedido reinicia o prazo de 12 meses', arquivo: '20261209120000_origem_sai_na_retencao.sql', testes: ['docs/testes/retencao-origem-banco.test.mjs'],
    de: 'new.updated_at := old.updated_at;', para: 'null;' },
  { nome: 'retenção apaga a prova de um pagamento contestado', arquivo: '20261209120000_origem_sai_na_retencao.sql', testes: ['docs/testes/fluxo-api.test.mjs'],
    de: "and (pg.status = 'contestado' or exists (", para: "and (false and exists (" },
  /* ---- o pedido de modelos (PR 2a): os freios ---- */
  { nome: 'telefone sem limite de pedido aberto', arquivo: '20261013120000_pedidos.sql', testes: ['docs/testes/pedidos-banco.test.mjs'],
    de: 'if exists (select 1 from app.pedidos pd where pd.org_id = c.org_id and pd.telefone_hash = v_tel and privado.pedido_aberto(pd)) then', para: 'if false then' },
  { nome: 'direções geradas sem a confirmação pelo WhatsApp', arquivo: '20261013120100_pedidos_dono.sql', testes: ['docs/testes/pedidos-banco.test.mjs'],
    de: "if not exists (select 1 from app.pedidos pd where pd.conversa_id = c.id and pd.status = 'confirmado') then", para: 'if false then' },
  { nome: 'fila do dono mostra pedido fora da fila (descartado, arquivado, concluído)', arquivo: '20261013120200_fila_confirmados.sql', testes: ['docs/testes/pedidos-banco.test.mjs'],
    de: 'where pd.org_id = v_org and privado.pedido_na_fila(pd)', para: 'where pd.org_id = v_org' },
  /* ---- o freio que vive no JS: gerar só com o pedido confirmado, com a frase de cada situação (o banco também recusa,
     com a frase genérica da etapa: o teste da frase "ainda não foi confirmado pelo WhatsApp" é o que pega) ---- */
  { nome: 'gerar sem o pedido confirmado pelo WhatsApp (freio do JS)', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/fluxo-api.test.mjs'],
    de: 'if (semConfirmacao) throw semConfirmacao;', para: 'if (false) throw semConfirmacao;' },
  /* ---- saúde e advocacia com cuidado: a conferência dos modelos e a geração regulada (spec 2026-11-15) ---- */
  { nome: 'regulado: a promessa passa', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "      if (PROMESSA.test(b) || CEM_POR_CENTO.test(b)) falha('promessa', caminho);", para: '      void PROMESSA;' },
  { nome: 'regulado: o CFM perde o valor da consulta', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "  if (chave === 'medicina') return false;", para: "  if (chave === 'medicina_') return false;" },
  { nome: 'regulado: o CFN libera o preço antes da data', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "  if (chave === 'nutricao' && String(hoje || '') >= CFN_PRECO_DESDE) return false;", para: "  if (chave === 'nutricao') return false;" },
  { nome: 'regulado: a identificação não é conferida', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "  if (!temIdentificacao(direcao, nicho)) falha('identificacao', 'rodape.texto');", para: '  void temIdentificacao;' },
  { nome: 'regulado: a advocacia aceita honorários', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "      if (PRECO.test(b) || DINHEIRO_CRU.test(texto) || OAB_GRATIS.test(b)) falha('honorarios', caminho);", para: '      void OAB_GRATIS;' },
  { nome: 'regulado: a geração não confere', fonte: 'api/_vendas/gerador.mjs', testes: ['docs/testes/nicho-regulado.test.mjs'],
    de: '    const c = nicho ? conferirDirecao(h.direcao, nicho, { hoje }) : { ok: true, falhas: [] };', para: '    const c = { ok: true, falhas: [] };' },
  { nome: 'regulado: a geração não refaz', fonte: 'api/_vendas/gerador.mjs', testes: ['docs/testes/nicho-regulado.test.mjs'],
    de: '    if (tentativa >= 2 || agora()', para: '    if (tentativa >= 1 || agora()' },
  { nome: 'regulado: a UF RS vira preço', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: 'const DINHEIRO_CRU = /R\\$|\\d+\\s?reais\\b/i;', para: 'const DINHEIRO_CRU = /R\\$|\\bRS\\s?\\d|\\d+\\s?reais\\b/i;' },
  { nome: 'regulado: o registro de outro conselho entra', fonte: 'api/_vendas/regras-conselhos.mjs', testes: ['docs/testes/nicho-regulado.test.mjs'],
    de: '  return sigla === c.registro.toUpperCase() ? r : null;', para: '  return r;' },
  { nome: 'regulado: o registro não é validado', fonte: 'api/_vendas/briefing.mjs', testes: ['docs/testes/nicho-regulado.test.mjs'],
    de: 'registro: registroValido(a.negocio.registro) || undefined', para: 'registro: a.negocio.registro || undefined' },
  { nome: 'regulado: o ramo "Saúde" tocado não é nicho', fonte: 'api/_vendas/agente.mjs', testes: ['docs/testes/nicho-regulado.test.mjs'],
    de: "  if (typeof b.negocio?.segmento === 'string' && RAMO_SAUDE.test(b.negocio.segmento)) return { chave: 'saude_generica' };", para: '  void RAMO_SAUDE;' },
  { nome: 'regulado: "o melhor horário" vira superlativo', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "re('[oa]s? melhor(?:es)?' + ESCOLHA_DA_PESSOA,", para: "re('[oa]s? melhor(?:es)?',"},
  { nome: 'regulado: o resumo do modelo volta à conferência', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: 'textosDe({ navegacao: direcao?.navegacao, secoes:', para: 'textosDe({ resumo: direcao?.resumo, navegacao: direcao?.navegacao, secoes:' },
  /* ---- saúde e advocacia vendem pelo site, com a ciência do dono (spec 2026-11-15 §9) ---- */
  { nome: 'regulado: o pedido de saúde leva o aviso comum', fonte: 'api/_vendas/fluxo-pedido.mjs', testes: ['docs/testes/saude-pedido.test.mjs'],
    de: "avisarAoFundo(r.fila_cheia ? 'fila_cheia' : tipoDoPedido(vid, corpo.conversa_id));", para: "avisarAoFundo(r.fila_cheia ? 'fila_cheia' : 'pedido');" },
  { nome: 'regulado: o melhor da cidade passa pela agenda', fonte: 'api/_vendas/conferencia-regulada.mjs', testes: ['docs/testes/conferencia-regulada.test.mjs'],
    de: "'melhor(?:es)? (?:[a-z]+ ){0,3}(?:da|na|de|do) (?:cidade|regiao|bairro)', ", para: "'melhor(?:es)? da cidade', " },
  { nome: 'regulado: o pedido espera a leitura do ramo', fonte: 'api/_vendas/fluxo-pedido.mjs', testes: ['docs/testes/saude-pedido.test.mjs'],
    de: "avisarAoFundo(r.fila_cheia ? 'fila_cheia' : tipoDoPedido(vid, corpo.conversa_id));", para: "avisarAoFundo(r.fila_cheia ? 'fila_cheia' : await tipoDoPedido(vid, corpo.conversa_id));" },
  { nome: 'regulado: o dublê gera depoimentos em saúde', fonte: 'api/_ia/simulado-geracao.mjs', testes: ['docs/testes/saude-pedido.test.mjs'],
    de: ".filter(tipo => !regulado || (tipo !== 'depoimentos' && tipo !== 'numeros'))", para: '.filter(tipo => tipo)' },
  /* ---- os três modelos mais claros (dono, 15/11): a recomendação. A medição (SQL) está no ramo modelos-medicao ---- */
  { nome: "modelos: a recomendação ignora o objetivo", fonte: "api/_vendas/recomendacao.mjs", testes: ['docs/testes/modelos-recomendacao.test.mjs'],
    de: "  if (objetivo) return { estrategia: OBJETIVO[objetivo][0], objetivo };", para: "  if (false) return { estrategia: OBJETIVO[objetivo][0], objetivo };" },
  { nome: "modelos: recomenda um modelo que não está pronto", fonte: "api/_vendas/recomendacao.mjs", testes: ['docs/testes/modelos-recomendacao.test.mjs'],
    de: "d && d.status === 'pronta' && Object.hasOwn(O_QUE_FAZ, d.estrategia)", para: "d && Object.hasOwn(O_QUE_FAZ, d.estrategia)" },
  /* ---- clínica ou consultório sem a profissão (M3, 16/11) ---- */
  { nome: "nicho sem profissão: a sessão ignora clínica e consultório", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "  if (fontes.some((f) => f && ramoSemProfissao(f))) return NICHO_GENERICO;", para: "  if (false) return NICHO_GENERICO;" },
  { nome: "nicho sem profissão: o nome do negócio não é fonte da sessão", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "...(Array.isArray(b.servicos) ? b.servicos : []), b.negocio?.nome, ...doVisitante(mensagens), mensagem];", para: "...(Array.isArray(b.servicos) ? b.servicos : []), ...doVisitante(mensagens), mensagem];" },
  { nome: "nicho sem profissão: veterinária e carro viram saúde", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: ".replace(ESTAB_DE_OUTRO_RAMO, ' ').replace(OUTRO_RAMO_ESTAB, ' ')", para: ".replace(/\\bnuncacasa1\\b/g, ' ')" },
  { nome: "nicho sem profissão: quem vende para clínicas vira clínica", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "t.replace(PARA_ESTABELECIMENTOS, ' ')", para: "t.replace(/\\bnuncacasa2\\b/g, ' ')" },
  { nome: "nicho sem profissão: a exclusão de outro ramo vale para o texto todo", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "  const sobra = t.replace(PARA_ESTABELECIMENTOS, ' ')", para: "  if (new RegExp('\\\\b(?:' + OUTRO_RAMO + ')\\\\b').test(t)) return false;\n  const sobra = t.replace(PARA_ESTABELECIMENTOS, ' ')" },
  { nome: "nicho sem profissão: o sombra recebe o genérico", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "nicho: nichoFinal?.chave === 'saude_generica' ? null : nichoFinal }", para: "nicho: nichoFinal }" },
  { nome: "nicho sem profissão: o Zero pergunta o registro antes da profissão", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "      ...(nicho.chave === 'saude_generica' ? {} : { registro:", para: "      ...(false ? {} : { registro:" },
  { nome: "nicho sem profissão: o Zero não pergunta a profissão", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/nicho-sem-profissao.test.mjs'],
    de: "...(nicho.chave === 'saude_generica' ? { profissao_a_confirmar:", para: "...(false ? { profissao_a_confirmar:" },
  /* ---- o mapa e a trava de pagamento: o canal ("Chama no direct") passa só no mapa (teste C, 14/11) ---- */
  { nome: 'mapa: o canal volta a recusar o mapa', fonte: 'api/_vendas/planta-textos.mjs', testes: ['docs/testes/planta-textos5.test.mjs'],
    de: 'semPromessaDePagamento(t, { canal: false })', para: 'semPromessaDePagamento(t)' },
  { nome: 'conversa: o canal deixa de ser desvio para pagar', fonte: 'api/_vendas/promessa.mjs', testes: ['docs/testes/planta-textos5.test.mjs'],
    de: '{ canal = true } = {}', para: '{ canal = false } = {}' },
  { nome: 'mapa: o canal com pagar passa no mapa', fonte: 'api/_vendas/promessa.mjs', testes: ['docs/testes/planta-textos5.test.mjs'],
    de: 'if (PAGAR.test(palavras) && NOME_DE_CANAL.test(palavras))', para: 'if (false)' },
  { nome: 'mapa: o canal com objeto ("manda a chave no direct") passa no mapa', fonte: 'api/_vendas/promessa.mjs', testes: ['docs/testes/planta-textos5.test.mjs'],
    de: 'return achados.some((a) => !CHEGADA.test(', para: 'return achados.some((a) => !/./.test(' },
  /* ---- a IA real no servidor local: o teto do gasto, o que já foi pago e o gancho só no local ---- */
  { nome: 'ia-local: teto ignora o que está em voo', fonte: 'docs/ia-local.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: 'if (gasto + emVoo + reserva > teto) {', para: 'if (gasto + reserva > teto) {' },
  { nome: 'ia-local: custo de chamada que falhou não entra no livro', fonte: 'docs/ia-local.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: 'custo_usd: custoValido(e?.custo_usd) ?? 0, ms', para: 'custo_usd: 0, ms' },
  { nome: 'ia-local: resposta sem custo entra como grátis', fonte: 'docs/ia-local.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: 'if (custo === null) { custo = reserva;', para: 'if (custo === null) { custo = 0;' },
  { nome: 'ia-local: livro que falha derruba a resposta paga', fonte: 'docs/ia-local.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: '    try { livro.anotar(reg); } catch (e) {', para: '    livro.anotar(reg); if (0) { var e;' },
  { nome: 'ia-local: gancho de criarIA vale fora do local', fonte: 'api/_ia/provedor.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: "if (local && typeof local.ia === 'function' && ambienteDe(env) === 'local') return local.ia(env);", para: "if (local && typeof local.ia === 'function') return local.ia(env);" },
  { nome: 'ia-local: geração vai ao Opus sem pedir', fonte: 'docs/ia-local.mjs', testes: ['docs/testes/ia-local.test.mjs'],
    de: "      if (pedido.papel === 'geracao' && !geracaoReal) return simulada.mensagem(pedido);\n      const reserva", para: '      const reserva' },
  /* ---- os ajustes sem IA (PR 3a): o teto, a versão final sem o desfeito e o dono fora da etapa ---- */
  /* (a função vendas_registrar_alteracao vive na migration MAIS NOVA que a redefine, a da auditoria; as duas sabotagens
     seguintes e a "origem ia" miram nela: sabotar a do PR 3a não teria efeito) */
  { nome: 'opção pronta sem o teto de 30 ajustes', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: "if (select count(*) from app.alteracoes a where a.conversa_id = c.id and a.origem = 'opcao') >= 30 then", para: 'if false then' },
  { nome: 'a versão final conta o ajuste desfeito', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: "where a.conversa_id = v_conversa and a.status = 'aplicada'", para: "where a.conversa_id = v_conversa and a.status in ('aplicada', 'desfeita')" },
  { nome: 'o dono resolve ajuste de conversa que passou da etapa de ajustes', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: "perform privado.exigir_etapa(c, array['escolhida', 'alteracoes']);   -- (o dono: só na etapa de ajustes)", para: '-- (sabotado)' },
  { nome: 'opção pronta aceita estimativa (muda o preço)', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: "if p ? 'estimativa' or jsonb_typeof(p -> 'resultado') is distinct from 'object' then", para: "if jsonb_typeof(p -> 'resultado') is distinct from 'object' then" },
  { nome: "ajuste aceita origem 'ia' ou sem origem (a porta antiga)", arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: "if v_origem is distinct from 'opcao' then raise exception 'origem inválida'", para: "if false then raise exception 'origem inválida'" },
  { nome: 'pedido livre sem o teto de 3', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: 'if v_feitos >= 3 then', para: 'if false then' },
  { nome: 'pedido livre sem o teto de 300 caracteres', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: 'char_length(v_texto) not between 1 and 300', para: 'char_length(v_texto) not between 1 and 3000' },
  { nome: 'a trava de direções sem o filtro do visitante', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: 'where d.conversa_id = p_conversa and cv.visitante_id = p_visitante', para: 'where d.conversa_id = p_conversa' },
  /* ---- a lista fechada das opções prontas vive no JS ---- */
  { nome: 'opção pronta aceita campo a mais (valor livre)', fonte: 'api/_vendas/opcoes.mjs', testes: ['docs/testes/opcoes.test.mjs'],
    de: 'if (chaves.length !== permitidas.length || !chaves.every(k => permitidas.includes(k))) return null;', para: '' },
  /* ---- a correção final do PR 3a ---- */
  { nome: 'a fila de pedidos livres sem o corte de 50', arquivo: '20261017120000_pr3a_ajustes.sql', testes: ['docs/testes/ajustes-banco.test.mjs'],
    de: 'order by f.created_at, f.id limit 50', para: 'order by f.created_at, f.id limit 5000' },
  { nome: 'acrescentar seção com o modelo já no máximo (a seção some calada)', fonte: 'api/_vendas/fluxo-ajustes.mjs', testes: ['docs/testes/ajustes-api.test.mjs'],
    de: "m.operacao === 'adicionar_secao' && secoes.length >= MAX_SECOES &&", para: "m.operacao === 'adicionar_secao' && false &&" },
  /* ---- as correções da auditoria de segurança (run-1, 20/10): a migration 20261020120000 ---- */
  { nome: 'consultor sem o freio do /48 do IPv6', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/auditoria-correcoes.test.mjs'],
    de: 'if v_chave48 is not null then\n      if not privado.contar_ip', para: 'if false then\n      if not privado.contar_ip' },
  { nome: 'teto do dia soma a vida inteira das conversas tocadas hoje', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/teto-dia.test.mjs'],
    de: "select coalesce(sum(c.custo_usd), 0)\n  from app.ia_chamadas c\n  where c.org_id = p_org\n    and c.created_at >=", para: "select coalesce(sum(c.custo_ia_usd), 0)\n  from app.conversas c\n  where c.org_id = p_org\n    and c.ultima_atividade >=" },
  { nome: 'estimativa aceita depois da escolha (o banco)', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/auditoria-correcoes.test.mjs'],
    de: "perform privado.exigir_etapa(c, array['descoberta', 'estimativa', 'contato']);", para: "perform privado.exigir_etapa(c, array['descoberta', 'estimativa', 'contato', 'direcoes', 'escolhida', 'alteracoes']);" },
  /* a lista positiva do JS abre de uma vez a lista de ferramentas, a recusa do agente e o que o turno grava; sobra o banco (55000) */
  { nome: 'estimar aceito depois da escolha (a lista do JS: ferramentas, agente e turno)', fonte: 'api/_vendas/consultor.mjs', testes: ['docs/testes/auditoria-correcoes.test.mjs', 'docs/testes/consultor.test.mjs'],
    de: "export const ETAPAS_COM_PRECO = ['descoberta', 'estimativa', 'contato'];", para: "export const ETAPAS_COM_PRECO = ['descoberta', 'estimativa', 'contato', 'direcoes', 'escolhida', 'alteracoes'];" },
  /* ---- a correção final: o pedido confirmado fecha o preço também na etapa "contato"; o registro da geração é um só ---- */
  { nome: 'estimativa aceita com o pedido já confirmado (o banco)', arquivo: '20261020120000_auditoria_correcoes.sql', testes: ['docs/testes/auditoria-correcoes.test.mjs'],
    de: "if exists (select 1 from app.pedidos pd where pd.conversa_id = c.id and pd.status = 'confirmado') then\n    raise exception 'pacote fechado", para: "if false then\n    raise exception 'pacote fechado" },
  { nome: 'pedido confirmado não fecha o preço no JS (ferramentas, agente e turno)', fonte: 'api/_vendas/consultor.mjs', testes: ['docs/testes/auditoria-correcoes.test.mjs', 'docs/testes/consultor.test.mjs'],
    de: "ETAPAS_COM_PRECO.includes(etapa) && statusDoPedido !== 'confirmado';", para: 'ETAPAS_COM_PRECO.includes(etapa);' },
  { nome: 'a geração grava o registro por conta própria (a falha libera a reserva na hora)', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/teto-dia.test.mjs'],
    de: "          throw e;\n        }\n      });   /* (o registro da chamada é gravado UMA vez, no finally de comReserva, antes de a reserva sair) */",
    para: "          throw e;\n        } finally {\n          await gravarChamadas(corpo.conversa_id, vid);\n        }\n      });" },
  /* ---- o ambiente (migração para a Cloudflare, A1/A2): a Cloudflare nunca pode parecer "local" ---- */
  { nome: 'Cloudflare vista como local (runtime ignorado)', fonte: 'api/_ambiente.mjs', testes: ['docs/testes/ambiente.test.mjs'],
    de: "globalThis.navigator?.userAgent === USER_AGENT_CLOUDFLARE || ", para: "false || " },   /* ('para' vazio faria o teste da partida ver "já sabotado" em qualquer texto) */
  { nome: 'detalhes sem ambiente abrem a trava do IP', fonte: 'api/_vendas/fluxo-pedido.mjs', testes: ['docs/testes/detalhes-api.test.mjs'],
    de: "const local = !!env && ambienteDe(env) === 'local';", para: "const local = !env || ambienteDe(env) === 'local';" },
  { nome: 'prévia declarada com erro de digitação vira prévia', fonte: 'api/_ambiente.mjs', testes: ['docs/testes/ambiente.test.mjs'],
    de: "String(e.BZ_AMBIENTE || '').trim() === 'previa'", para: "/previa/i.test(String(e.BZ_AMBIENTE || ''))" },
  /* ---- só Pix no lançamento (A7): o servidor recusa o cartão antes do banco ---- */
  { nome: 'cartão aceito com só Pix (o servidor)', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/pagamentos.test.mjs'],
    de: "if (!(cfg.metodos || ['pix']).includes(metodo)) throw", para: "if (false) throw" },
  /* ---- a entrada (PR 3b-1): sem o percentual da proposta, nada é cobrado (a falha fechada no lugar do 50) ---- */
  /* (desde 20261119120000 a pagamentos_iniciar_tentativa mora na migration da segurança dos pagamentos) */
  { nome: 'entrada sem percentual cobra assim mesmo', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/vendas-banco.test.mjs'],
    de: "if pr.sinal_percentual is null or pr.sinal_percentual < 1 then\n    raise exception 'proposta sem percentual de entrada'", para: "if false then\n    raise exception 'proposta sem percentual de entrada'" },
  /* ---- a entrega e o material (PR 3b-2) ---- */
  { nome: 'conferir aceita linha fora de "reservado"', arquivo: '20261023120100_pr3b2_material.sql', testes: ['docs/testes/material-banco.test.mjs'],
    de: "if a.status <> 'reservado' then return jsonb_build_object('ok', false, 'motivo', 'estado', 'status', a.status); end if;", para: "if false then return jsonb_build_object('ok', false, 'motivo', 'estado', 'status', a.status); end if;" },
  { nome: 'tamanho menor que o declarado é aceito na conferência', arquivo: '20261023120100_pr3b2_material.sql', testes: ['docs/testes/material-banco.test.mjs'],
    de: "(p ->> 'tamanho_real')::bigint <> a.tamanho_declarado", para: "(p ->> 'tamanho_real')::bigint > a.tamanho_declarado" },
  { nome: 'enviar aceita sem a caixa de autorização', arquivo: '20261023120100_pr3b2_material.sql', testes: ['docs/testes/material-banco.test.mjs'],
    de: "or coalesce(m.autorizacao ->> 'marcada', '') <> 'true' then", para: "then" },
  { nome: 'o teto do balde ignora as reservas abertas', arquivo: '20261023120100_pr3b2_material.sql', testes: ['docs/testes/material-banco.test.mjs'],
    de: "from app.material_arquivos where status = 'reservado';", para: "from app.material_arquivos where status = 'conferido';" },
  /* (desde 20261119120000 a privado.entrega_trava mora na migration da segurança dos pagamentos) */
  { nome: 'esquecer o dono da sessão na trava da entrega', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-banco.test.mjs', 'docs/testes/link-pedido-banco.test.mjs'],
    de: "c := privado.conversa_do(p_conversa, p_visitante);   -- trava 1 (de outro visitante: P0002)", para: "select * into c from app.conversas where id = p_conversa for update;" },
  { nome: 'a reconciliação apaga a reserva recente (menos de 24 h)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/limpeza.test.mjs'],
    de: "where a.status = 'reservado' and a.created_at < now() - interval '24 hours'", para: "where a.status = 'reservado' and a.created_at < now()" },
  { nome: 'o link do pedido é revogado no primeiro uso', arquivo: '20261023120200_pr3b2_link_pedido.sql', testes: ['docs/testes/link-pedido-banco.test.mjs'],
    de: "update app.links_pedido set ultimo_uso_em = now(), valido_ate = case when l.fim_em is null and c.etapa = 'em_producao' then greatest(valido_ate, now() + interval '120 days') else valido_ate end where id = l.id;", para: "update app.links_pedido set ultimo_uso_em = now(), revogado_em = now(), motivo_revogacao = 'fim_do_pedido' where id = l.id;" },
  { nome: 'a conferência de bytes pulada (o servidor confia no tipo declarado)', fonte: 'api/_vendas/fluxo-material.mjs', testes: ['docs/testes/material-api.test.mjs'],
    de: "tipo_real: tipoPorBytes(ini.bytes)", para: "tipo_real: a.tipo_declarado === 'image/png' ? 'png' : a.tipo_declarado === 'image/jpeg' ? 'jpg' : 'webp'" },
  { nome: 'o prazo conta os dias em UTC (não no fuso da captação)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo.test.mjs'],
    de: "new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric'", para: "new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric'" },
  /* as referências de imagem (scripts/referencias.mjs, 2026-11-11): texto livre não vira busca, a chave não vai para o host
     das fotos, e a entrega não aceita qualquer coisa plantada em ./referencias */
  { nome: 'referências: o segmento livre do briefing vira a busca', fonte: 'scripts/referencias.mjs', testes: ['docs/testes/direcoes-dono.test.mjs'],
    de: "consulta: [TOM[estrategia], ASSUNTO[ramo],", para: "consulta: [TOM[estrategia], ASSUNTO[ramo], String(briefing?.negocio?.segmento || ''), String(briefing?.negocio?.cidade || '')," },
  { nome: 'referências: a chave do Pexels vai junto no download das fotos', fonte: 'scripts/referencias.mjs', testes: ['docs/testes/direcoes-dono.test.mjs'],
    de: "const baixadas = await Promise.allSettled(fotos.map(f => baixarFoto(f.imagem, { buscar })));", para: "const baixadas = await Promise.allSettled(fotos.map(f => baixarFoto(f.imagem, { buscar: (u, i) => buscar(u, { ...i, headers: { Authorization: chave } }) })));" },
  { nome: 'referências: a entrega aceita qualquer coisa plantada em ./referencias', fonte: 'scripts/direcoes.mjs', testes: ['docs/testes/direcoes-dono.test.mjs'],
    de: "n !== PASTA_REFERENCIAS), ...estranhosNasReferencias(pasta)].sort();", para: "n !== PASTA_REFERENCIAS)].sort();" },
  { nome: '"baixar" marca importado (antes de a captação importar)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono.test.mjs'],
    de: "  return { pasta, arquivos: lidos.map(l => l.nome), suspeitos: Array.isArray(pac.suspeitos) ? pac.suspeitos : [], comandos: [", para: "  await marcarImportado({ base, chave, buscar, codigo, cliente: 'c-aaaaab' });\n  return { pasta, arquivos: lidos.map(l => l.nome), suspeitos: Array.isArray(pac.suspeitos) ? pac.suspeitos : [], comandos: [" },
  { nome: '"Mandar para mim" por wa.me com o código', fonte: 'js/orcamento-entrega.js', testes: ['docs/testes/orcamento-entrega.test.mjs'],
    de: "await navigator.share({ title: 'Meu pedido na Beyon Zero', url: $('o-link-campo').value });", para: "window.open('https://wa.me/?text=' + encodeURIComponent($('o-link-campo').value));" },
  /* ---- as correções da revisão do plano ---- */
  /* (desde 20261119120000 a privado.sinal_pago é a "entrada quitada" da migration da segurança dos pagamentos: a sabotagem devolve o estornado como pago ali) */
  { nome: 'o sinal estornado ainda conta como pago (M3: o cliente que desistiu segue enviando e abrindo links)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-banco.test.mjs', 'docs/testes/link-pedido-banco.test.mjs'],
    de: "  select privado.parcela_quitada(p_proposta, 'sinal');", para: "  select privado.parcela_quitada(p_proposta, 'sinal') or exists (select 1 from app.pagamentos where proposta_id = p_proposta and parcela = 'sinal' and status = 'estornado');" },
  { nome: '"Sair deste aparelho" só esquece no navegador (logout local, M1)', fonte: 'api/_vendas/visitante.mjs', testes: ['docs/testes/link-pedido-api.test.mjs'],
    de: "/auth/v1/logout?scope=global', { method: 'POST', headers: { apikey: cfg.publica", para: "/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: cfg.publica" },
  { nome: 'o interruptor da entrega sempre ligado (M5)', fonte: 'api/_material/interruptor.mjs', testes: ['docs/testes/interruptor.test.mjs'],
    de: ".trim() === 'ligada'", para: ".trim() !== 'desligada'" },
  { nome: 'sábado conta como dia útil (a regra da captação)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo.test.mjs', 'docs/testes/captacao-igual.test.mjs'],
    de: "return semana !== 0 && semana !== 6 && !feriados.has(d);", para: "return semana !== 0 && !feriados.has(d);" },
  /* ---- as respostas da captação e a decisão dos feriados (21/10) ---- */
  { nome: 'o uso do link renova a validade mesmo depois do fim do pedido (M5 da revisão)', arquivo: '20261023120200_pr3b2_link_pedido.sql', testes: ['docs/testes/link-pedido-banco.test.mjs'],
    de: "case when l.fim_em is null and c.etapa = 'em_producao' then", para: "case when true then" },
  { nome: 'a UF deixa de ser obrigatória no envio (A2 da revisão: o pacote não monta)', fonte: 'js/orcamento-material-esquema.js', testes: ['docs/testes/material-esquema.test.mjs'],
    de: "if (UFS.indexOf(m && m.negocio && m.negocio.uf) < 0) f.push(", para: "if (false) f.push(" },
  { nome: 'PUT 409 volta a travar o arquivo (M1 da revisão)', fonte: 'js/orcamento-envio.js', testes: ['docs/testes/orcamento-envio.test.mjs'],
    de: "return status === 409 || (status === 400 &&", para: "return (status === 400 &&" },
  { nome: 'Finados conta como dia útil (feriado nacional fora da lista)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo.test.mjs', 'docs/testes/captacao-igual.test.mjs'],
    de: "'10-12', '11-02', '11-15'", para: "'10-12', '11-15'" },
  { nome: 'cliente de saúde sai no pacote (a captação recusa)', fonte: 'api/_material/pacote.mjs', testes: ['docs/testes/pacote.test.mjs'],
    de: "  if (saude) throw new Error(", para: "  if (false) throw new Error(" },
  /* ---- 3b-3a: os textos da D4 que o cliente confirma (api/_vendas/escopo.mjs) ---- */
  { nome: 'contrato volta a dizer "o restante na entrega" (D4)', fonte: 'api/_vendas/escopo.mjs', testes: ['docs/testes/textos-d4.test.mjs'],
    de: "') e o restante quando o site estiver pronto, antes de ir ao ar.');", para: "') e o restante na entrega.');" },
  { nome: 'contrato volta a pôr o site no ar antes do restante (os 3 dias depois do aviso; ordem nova de 19/11)', fonte: 'api/_vendas/escopo.mjs', testes: ['docs/testes/textos-d4.test.mjs'],
    de: "O site só vai ao ar com o restante pago.');", para: "Se o restante não for pago em 3 dias depois do nosso aviso de que o site está no ar, ele sai do ar até o pagamento.');" },
  { nome: 'contrato volta a prometer as imagens do modelo com 30 dias sem material (D4 revista, 22/10)', fonte: 'api/_vendas/escopo.mjs', testes: ['docs/testes/textos-d4.test.mjs'],
    de: "'MATERIAL: Nada vai ao ar sem o seu material e a sua autorização:", para: "'MATERIAL: Se o material não chegar em 30 dias, o site sai com as imagens do modelo. Nada vai ao ar sem o seu material e a sua autorização:" },
  { nome: '/condicoes perde a frase do prazo parado enquanto espera a lista de ajustes (D4, captação 8fb5208)', fonte: 'condicoes.html', testes: ['docs/testes/textos-d4.test.mjs'],
    de: ' Enquanto esperamos a sua lista de ajustes, o prazo também fica parado.', para: ' (o prazo segue correndo na espera).' },
  { nome: 'consultor volta a dizer que o restante é pago na entrega (D4)', fonte: 'api/_vendas/consultor.mjs', testes: ['docs/testes/textos-d4.test.mjs'],
    de: 'o restante é pago por Pix quando o site estiver pronto, antes de ir ao ar. Se a tela', para: 'o restante é pago por Pix na entrega. Se a tela' },
  /* ---- D5 (21/10): a prévia nunca é aprovada nem passa sozinha ---- */
  { nome: 'a prévia ganha uma saída de rotina (aprova sozinha)', arquivo: '20261024120000_pr3b3_esquema.sql', testes: ['docs/testes/previa-esquema.test.mjs'],
    acrescentar: "\ninsert into privado.transicoes_entrega (de, para, quem) values ('previa', 'no_ar', 'rotinas_diaria');\n" },
  /* ---- 22/10: nada de encerrar por falta de material; o contato do site só com a autorização de uso ---- */
  { nome: 'o encerrar por "sem_material" volta à lista fechada', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-esquema.test.mjs'],
    de: "check (encerrada_motivo in ('desistencia', 'atraso', 'producao_manual', 'outro', 'restante'));", para: "check (encerrada_motivo in ('desistencia', 'atraso', 'sem_material', 'producao_manual', 'outro', 'restante'));" },
  { nome: 'o contato do site é aceito sem a autorização de uso', arquivo: '20261024120000_pr3b3_esquema.sql', testes: ['docs/testes/previa-esquema.test.mjs'],
    de: '(contato_autorizado_em is not null and contato_autorizacao_versao is not null)', para: 'true' },

  /* ---- M3 (22/10): o telefone e o e-mail do site só existem com a autorização de uso ---- */
  { nome: 'a função aceita o contato do site sem a versão da autorização', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-banco.test.mjs'],
    de: "or ((v_whats is not null or v_email is not null) and (v_versao is null or char_length(v_versao) > 20)) then", para: 'or false then' },
  /* ---- a aprovação e o prazo do cliente (fix wave final): a corrida e a chave estranha ---- */
  /* (desde 20261119120000 a vendas_previa_aprovar mora na migration da segurança dos pagamentos; desde 20/11 ela filtra as chaves do prazo por
     jsonb_each, sem o jsonb_strip_nulls: a regra das duas chaves continua, com outro texto) */
  { nome: 'aprovar sem conferir a versão que a tela viu', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-banco.test.mjs'],
    de: "if e.updated_at is distinct from v_versao_vista then raise exception 'a prévia mudou' using errcode = '40001'; end if;", para: '' },
  { nome: 'a lista de ajustes aceita qualquer chave do prazo do servidor', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-banco.test.mjs'],
    de: "rodadas_usadas = rodadas_usadas + 1, prazo = prazo || jsonb_strip_nulls(jsonb_build_object('conta_desde', p -> 'prazo' -> 'conta_desde', 'pausas', p -> 'prazo' -> 'pausas')),", para: "rodadas_usadas = rodadas_usadas + 1, prazo = prazo || (p -> 'prazo')," },
  { nome: 'aprovar aceita qualquer chave do prazo do servidor', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-banco.test.mjs'],
    de: "aprovada_em = v_agora, prazo = prazo || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p -> 'prazo') as t(k, v) where k in ('conta_desde', 'pausas')),", para: "aprovada_em = v_agora, prazo = prazo || (p -> 'prazo')," },
  /* ---- A1 (revisão de 22/10): o aviso de material parado só vale a partir do dia 30 ---- */
  { nome: 'o aviso de material parado sai antes do dia 30', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if v_dias < 30 then return jsonb_build_object('ok', false, 'dias', v_dias, 'motivo', 'cedo'); end if;", para: 'null;' },
  /* ---- 22/10: o restante em 3 dias, nada de encerrar por falta de material, o aviso "no ar" é a data de partida ---- */
  /* (desde 20261119120000 a vendas_suspender e a vendas_encerrar moram na migration da segurança dos pagamentos; suspender continua valendo para as
     entregas antigas, no ar antes da ordem nova de 19/11) */
  { nome: 'o site sai do ar antes do fim do 3º dia do aviso', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if v_dias < 4 then return jsonb_build_object('ok', false, 'motivo', 'cedo', 'dias', v_dias); end if;", para: 'null;' },
  { nome: 'o encerrar volta a aceitar "sem_material" (encerrar por sumiço do cliente)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "v_motivo not in ('desistencia', 'atraso', 'producao_manual', 'outro', 'restante')", para: "v_motivo not in ('desistencia', 'atraso', 'sem_material', 'producao_manual', 'outro', 'restante')" },
  { nome: 'o aviso "no ar" registrado de novo adia o prazo do cliente', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: 'coalesce(aviso_no_ar_feito_em, now())', para: 'now()' },
  /* ---- a autorização expressa: o dono não dispensa o material sem a caixa marcada (previa → no_ar sem aprovação é barrada DUAS vezes, na função e na tabela de transições; a tabela tem a sua sabotagem em previa-esquema) ---- */
  { nome: 'dispensar o material sem a caixa de autorização marcada', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "or coalesce(m.autorizacao ->> 'marcada', '') <> 'true' or", para: 'or' },
  { nome: 'o aviso de material parado sai mesmo com o número autorizado (o caminho é dispensar)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "\n      return jsonb_build_object('ok', false, 'motivo', 'dispensar');\n", para: '\n      null;\n' },
  /* (o grant vai no fim da migration MAIS NOVA que recria a função: a 20261119120000 refaz os privilégios da vendas_encerrar e apagava o grant da antiga) */
  { nome: 'as ações do dono ficam abertas ao usuário logado', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    acrescentar: '\ngrant execute on function app.vendas_encerrar(jsonb) to authenticated;\n' },
  /* ---- revisão da Task 5: o Pix do restante em andamento, o que o encerrar faz, a DATA de Campo Grande e os 30 dias ---- */
  { nome: 'encerrar com o Pix do restante em andamento', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "    return jsonb_build_object('ok', false, 'motivo', 'pagamento_em_andamento');\n  end if;\n  if v_motivo = 'restante' then",
    para: "    null;\n  end if;\n  if v_motivo = 'restante' then" },
  { nome: 'suspender com o Pix do restante em andamento', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "    return jsonb_build_object('ok', false, 'motivo', 'pagamento_em_andamento');\n  end if;\n  update app.entregas set passo = 'suspensa'",
    para: "    null;\n  end if;\n  update app.entregas set passo = 'suspensa'" },
  { nome: 'encerrar deixa o saldo pendente de pé', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "update app.pagamentos set status = 'cancelado' where proposta_id = e.proposta_id and parcela = 'saldo' and status = 'pendente';", para: 'null;' },
  { nome: 'encerrar não cancela o projeto', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "update app.projetos set status = 'cancelado' where", para: 'update app.projetos set status = status where' },
  /* (na 20261119120000 a mesma linha aparece no "no ar" e na conclusão: o "de" leva o evento do encerrar) */
  { nome: 'encerrar não limita o link do pedido', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "perform privado.encerrar_links_do_pedido(e.conversa_id, 30);\n  perform privado.evento(e.org_id, e.conversa_id, 'entrega_encerrada'", para: "null;\n  perform privado.evento(e.org_id, e.conversa_id, 'entrega_encerrada'" },
  /* ---- 07/12: encerrar por restante não pago (24 h depois da cobrança, material 30 dias, desistência, Pix tardio) ---- */
  { nome: '(R1) encerra por restante sem esperar as 24 horas da cobrança', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if now() < e.cobrado_em + interval '24 hours' then", para: "if false then" },
  { nome: '(R1) encerra por restante fora da prévia aprovada', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if v_motivo = 'restante' and e.passo <> 'aprovada' then", para: "if false then" },
  { nome: '(R2) o material do encerrado por restante sai no dia seguinte', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "when privado.encerrada_por_restante(e)\n         and not exists", para: "when false\n         and not exists" },
  { nome: '(R2) o material do encerrado por restante passa dos 30 dias publicados', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "else e.encerrada_em < now() - interval '30 days'", para: "else e.encerrada_em < now() - interval '6 months'" },
  { nome: '(R2) o encerrado por restante com a entrada contestada perde a guarda de 60 dias', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "then privado.material_bloqueado_vencido(e)", para: "then e.encerrada_em < now() - interval '30 days'" },
  { nome: '(R4) a desistência do encerrado por restante não lembra a cópia de trabalho', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia.test.mjs'],
    de: "'\"desistencia_apos_restante\"'", para: "'\"desistencia\"'" },
  { nome: '(R3) o encerrado por restante perde a desistência de 7 dias', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "if not v_restante and not e.passo = any", para: "if not e.passo = any" },
  { nome: '(R4) o Pix do restante depois do encerramento não avisa o dono', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if v_codigo is not null then\n        r := r ||", para: "if false then\n        r := r ||" },
  { nome: 'suspender conta 96 horas de relógio em vez da data de Campo Grande', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "\n  v_dias := (now() at time zone 'America/Campo_Grande')::date - (e.aviso_no_ar_feito_em at time zone 'America/Campo_Grande')::date;",
    para: "\n  v_dias := floor(extract(epoch from (now() - e.aviso_no_ar_feito_em)) / 86400)::integer;" },
  { nome: 'os lembretes contam horas de relógio em vez da data de Campo Grande', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "\n    v_dias := (now() at time zone 'America/Campo_Grande')::date - (e.aviso_no_ar_feito_em at time zone 'America/Campo_Grande')::date;",
    para: "\n    v_dias := floor(extract(epoch from (now() - e.aviso_no_ar_feito_em)) / 86400)::integer;" },
  { nome: 'dispensar conta 30 dias de relógio em vez da data de Campo Grande', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "\n  v_dias := coalesce((now() at time zone 'America/Campo_Grande')::date - ((e.prazo ->> 'entrada_em')::timestamptz at time zone 'America/Campo_Grande')::date, 0);",
    para: "\n  v_dias := coalesce(floor(extract(epoch from (now() - (e.prazo ->> 'entrada_em')::timestamptz)) / 86400)::integer, 0);" },
  { nome: 'o aviso de material parado conta 30 dias de relógio em vez da data de Campo Grande', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "\n    v_dias := coalesce((now() at time zone 'America/Campo_Grande')::date - ((e.prazo ->> 'entrada_em')::timestamptz at time zone 'America/Campo_Grande')::date, 0);",
    para: "\n    v_dias := coalesce(floor(extract(epoch from (now() - (e.prazo ->> 'entrada_em')::timestamptz)) / 86400)::integer, 0);" },
  { nome: 'dispensar sem entrada_em pula a trava dos 30 dias', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: ", 0);   -- (entrada_em ausente conta como dia 0: a trava dos 30 dias falha FECHADA)", para: ');' },
  { nome: 'o aviso de material parado sem entrada_em pula a trava dos 30 dias', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: ", 0);   -- (idem: sem entrada_em não passa do dia 30)", para: ');' },
  { nome: 'dispensar sem a trava dos 30 dias', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if v_dias < 30 then return jsonb_build_object('ok', false, 'motivo', 'cedo', 'dias', v_dias); end if;", para: 'null;' },
  { nome: 'dispensar sem exigir o WhatsApp salvo', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if coalesce(m.dados ->> 'whatsapp', '') = '' or", para: 'if' },
  { nome: 'dispensar sem exigir a UF', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "or coalesce(m.negocio ->> 'uf', '') = '' then", para: 'then' },
  { nome: 'o aviso de material parado fora do passo material volta a dizer "ja"', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "if e.passo <> 'material' then return jsonb_build_object('ok', false, 'motivo', 'estado'); end if;", para: "if e.passo <> 'material' then return jsonb_build_object('ok', false, 'motivo', 'ja'); end if;" },
  /* ---- o restante (PR 3b-3) ---- */
  /* (desde 20261119120000 a cobrança, o estado do pagamento, a conclusão, o gatilho do saldo e a leitura do estado moram na migration da segurança
     dos pagamentos: sabotar a 20261024120200 não tinha efeito. A regra do passo mudou em 19/11: o restante abre com a prévia APROVADA, e com a
     entrega antiga no ar ou suspensa; fora disso, 55000) */
  { nome: 'o restante abre em qualquer passo da entrega (antes da prévia aprovada)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "if not found or e.passo not in ('aprovada', 'no_ar', 'suspensa') then", para: 'if not found then' },
  { nome: 'o restante cobra um valor que não é o saldo (usa o total)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: 'v_valor := pr.valor_total - v_sinal;', para: 'v_valor := pr.valor_total;' },
  /* (o "de" é o da conclusão: o "no ar" da ordem nova tem um update parecido) */
  { nome: 'o restante pago não conclui a entrega', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "update app.entregas set passo = 'concluida', concluida_em = now(), religar_pendente", para: "update app.entregas set passo = passo, concluida_em = now(), religar_pendente" },
  { nome: 'o restante aceita cartão no banco (B3)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "if v_parcela = 'saldo' and p ->> 'metodo' <> 'pix' then", para: 'if false then' },
  { nome: 'o estado do pagamento nunca olha o saldo', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "then 'saldo' else 'sinal' end;", para: "then 'sinal' else 'sinal' end;" },
  { nome: 'o gatilho do saldo deixa o erro derrubar o pagamento', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "exception when others then\n    raise warning 'entrega não concluída", para: "exception when no_data_found then\n    raise warning 'entrega não concluída" },
  { nome: 'a leitura do estado deixa o erro da conclusão derrubar a tela', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "exception when others then\n      raise warning 'conclusão pendente", para: "exception when no_data_found then\n      raise warning 'conclusão pendente" },
  { nome: 'a conclusão refeita a cada contestação revertida (evento duplicado)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "if e.passo not in ('no_ar', 'suspensa') then return false; end if;", para: 'null;' },
  { nome: 'o restante pago com a entrega encerrada passa sem avisar a equipe', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    /* (a encerrada passa a contar como "já concluída": um "and false" no lugar deixava o Postgres pular a própria conclusão, e a sabotagem pegava mais do que dizia) */
    de: "and not exists (select 1 from app.entregas where proposta_id = new.proposta_id and passo = 'concluida')\n", para: "and not exists (select 1 from app.entregas where proposta_id = new.proposta_id and passo in ('concluida', 'encerrada'))\n" },
  { nome: 'a tela conta os dias do aviso do ar em horas de relógio em vez da data de Campo Grande', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "\n                 else (now() at time zone 'America/Campo_Grande')::date - (e.aviso_no_ar_feito_em at time zone 'America/Campo_Grande')::date end;",
    para: "\n                 else floor(extract(epoch from (now() - e.aviso_no_ar_feito_em)) / 86400)::integer end;" },
  /* (19/11: a cobrança não confere mais o sinal_pago sozinho, e sim a entrega bloqueada inteira; a entrada estornada ou contestada é a 1ª cláusula
     de privado.entrega_bloqueada, e é ela que a sabotagem tira) */
  { nome: 'o restante abre com a entrada estornada ou contestada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: '  select not privado.sinal_pago(e.proposta_id)\n      or exists', para: '  select false\n      or exists' },
  /* (o "de" leva o evento da conclusão: a mesma linha aparece no "no ar" e no encerrar) */
  { nome: 'o restante pago não limita o link do pedido', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "perform privado.encerrar_links_do_pedido(e.conversa_id, 30);   -- o link continua abrindo o recibo final por mais 30 dias\n  perform privado.evento(e.org_id, e.conversa_id, 'restante_pago');",
    para: "null;\n  perform privado.evento(e.org_id, e.conversa_id, 'restante_pago');" },
  { nome: 'o restante cobra com a entrega de outra proposta', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: 'if e.proposta_id <> pr.id then raise exception', para: 'if false then raise exception' },
  /* (19/11: o projeto PAUSADO bloqueia a entrega e a conclusão sai antes, com o rastro da entrega bloqueada; essa regra é presa por "(R2) o
     restante pago conclui a entrega bloqueada". Este rastro ficou para o projeto fora de produção que NÃO bloqueia: o pedido sem projeto) */
  { nome: 'o restante pago com o projeto fora de produção (sem projeto) passa sem avisar a equipe', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/restante-banco.test.mjs'],
    de: "if not found and not exists (select 1 from app.projetos where id = v_projeto and status = 'entregue') then", para: 'if false then' },
  /* ---- 3b-3 Task 7: a API do cliente (prévia e restante) ---- */
  { nome: 'a API aceita o telefone ou o e-mail do site sem a autorização de uso', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "if (temContato && corpo.autorizo !== true) throw new Recusa(422, FRASES.autorizacao);", para: '/* sem a trava */' },
  { nome: 'a API mede o limite de 1.500 DEPOIS de redigir (quem digita 1.500 com e-mail leva 422)', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: 'if (limpo.length > MAX_LISTA) throw', para: 'if (redigir(limpo).length > MAX_LISTA) throw' },
  { nome: 'a API grava o texto da lista sem redigir (telefone e e-mail passam)', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: 'const texto = cortar(redigir(unirQuebras(limpo)).trim(), MAX_LISTA).trim();', para: 'const texto = cortar(unirQuebras(limpo), MAX_LISTA).trim();' },
  { nome: 'aprovar ignora a recusa { ok: false } do banco e responde 200', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "      if (!r || r.ok !== true) throw new Recusa(409, FRASES.passo, { recado: true });\n      avisarPasso('previa_aprovada', codigo);", para: "      avisarPasso('previa_aprovada', codigo);" },
  { nome: 'aprovar aceita a prévia que a pessoa não viu (o servidor ignora a rodada_base) (3b-3c, B1)', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: 'if (corpo.rodada_base !== e.rodadas.usadas) throw new Recusa(409, FRASES.mudou);', para: '/* sem a conferência da rodada */' },
  { nome: 'a tela aprova sem dizer qual prévia viu (não manda a rodada_base) (3b-3c, B1)', fonte: 'js/orcamento-api.js', testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "comConversa({ rodada_base: rodadaBase })", para: "comConversa()" },
  { nome: 'o pagar abre o restante antes da prévia aprovada (ordem nova, 19/11)', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "if (passo !== 'aprovada' && passo !== 'no_ar' && passo !== 'suspensa') throw new Recusa(409, 'O restante abre quando você aprovar a prévia final do site.');", para: "if (false) throw new Recusa(409, 'O restante abre quando você aprovar a prévia final do site.');" },
  { nome: 'o pagar do restante aceita cartão', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "if (corpo?.metodo !== 'pix') throw new Recusa(400, 'O restante é pago por Pix.');", para: '/* sem a trava do Pix */' },
  { nome: 'o pagar do restante ignora o interruptor desligado', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "  if (!entregaLigada(env)) throw new Recusa(503, FRASE_DESLIGADA, { recado: true });\n  if (passo === 'concluida')", para: "  if (passo === 'concluida')" },
  { nome: 'a entrega encerrada passa por "site no ar" no pagar do restante', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "  if (passo === 'encerrada') throw new Recusa(409, PEDIDO_ENCERRADO, { recado: true });\n", para: "  /* sem a frase do pedido encerrado */\n" },
  /* ---- correção da revisão da Task 7: texto escondido, linhas em branco, saídas pelo WhatsApp ---- */
  { nome: 'o texto livre deixa passar caracteres de formato (tag characters escondem instrução)', fonte: 'api/_vendas/seguranca.mjs', testes: ['docs/testes/previa-api.test.mjs', 'docs/testes/ajustes-api.test.mjs'],
    de: "String(s).replace(/[\\p{Cf}\\p{Co}\\p{Cs}]/gu, '')", para: "String(s).replace(/[\\p{Co}\\p{Cs}]/gu, '')" },
  { nome: 'a lista de ajustes deixa as linhas em branco esconderem CPF e telefone da redação', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "redigir(unirQuebras(limpo))", para: "redigir(limpo)" },
  { nome: 'o passo errado da prévia perde a saída pelo WhatsApp', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "if (!e || e.passo !== 'previa') throw new Recusa(409, FRASES.passo, { recado: true });", para: "if (!e || e.passo !== 'previa') throw new Recusa(409, FRASES.passo);" },
  { nome: 'o pagar do restante decide a recusa do banco pela mensagem (em produção ela não traz o texto) e não pelo código', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "e.codigo === '55000') throw new Recusa(409, RESTANTE_TRAVADO, { recado: true });", para: "e.codigo === '55000' && /entrada não está paga/.test(e.message)) throw new Recusa(409, RESTANTE_TRAVADO, { recado: true });" },
  { nome: 'a lista de ajustes deixa o fim de linha do Windows esconder CPF e telefone da redação', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-api.test.mjs'],
    de: "s.replace(/\\s*\\n\\s*/g, '\\n')", para: "s.replace(/[ \\t]*\\n\\s*/g, '\\n')" },
  /* ---- a API do dono (PR 3b-3b, Task 8): o que SÓ o JS protege, ou onde o JS dá a frase certa ao dono ---- */
  { nome: 'o prazo vencido deixa publicar a prévia (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "const atrasoPrevia = barrarPeloPrazo(info, t.agora, 'mostrar a prévia'); if (atrasoPrevia) return atrasoPrevia;", para: '/* (sabotado: a prévia sai com o prazo vencido) */' },
  /* ("o prazo vencido deixa pôr o site no ar" saiu em 20/11: o prazo PARA na aprovação da prévia e o "no ar" não confere prazo, decisão do
     dono; a regra nova é presa pela sabotagem "(A) o \"no ar\" volta a recusar por prazo vencido depois da aprovação", mais abaixo) */
  { nome: 'o dispensar devolve a data de agora no lugar da marcação real da caixa (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "marcada_em: (info.material && info.material.autorizacao && info.material.autorizacao.marcada_em) || null", para: 'marcada_em: t.iso' },
  { nome: 'o prazo com data ilegível passa por legível (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: 'function prazoLegivel(prazo) {\n', para: 'function prazoLegivel(prazo) {\n  return true;\n' },
  { nome: 'a lista de ajustes perde o selo de texto suspeito (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "suspeito: pareceInjecao(String(a.texto || ''))", para: 'suspeito: false' },
  { nome: 'pôr no ar sem a aprovação do cliente, no JS (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "if (info.passo !== 'aprovada') {", para: 'if (false) {' },
  { nome: 'dispensar o material sem conferir o número autorizado, no JS (painel do dono)', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: 'const falta = ESQ.faltas(info.material);', para: 'const falta = [];' },
  /* ---- a rotina diária (Task 9): a lista de ajustes, o prazo sem dias, o passo (D5) ---- */
  /* (desde 20261119120000 a rotinas_entregas e a rotinas_conferir moram na migration da segurança dos pagamentos: sabotar a 20261024120300 não tinha efeito) */
  { nome: 'a rotina diária apaga a lista de ajustes que ainda está na fila', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/rotina-entregas.test.mjs'],
    de: "where e.id = a.entrega_id and e.updated_at < now() - interval '30 days' and (a.status = 'feito' or e.passo in ('concluida', 'encerrada'))", para: "where e.id = a.entrega_id and e.updated_at < now() - interval '30 days' and true" },
  { nome: 'a rotina apaga a lista de ajustes sem copiar a prova da autorização do contato (M1)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/rotina-entregas.test.mjs'],
    de: "from apagadas where contato_whatsapp is not null or contato_email is not null", para: "from apagadas where false" },
  { nome: 'a prova da autorização do contato é copiada de toda lista, mesmo sem contato (M1)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/rotina-entregas.test.mjs'],
    de: "from apagadas where contato_whatsapp is not null or contato_email is not null", para: "from apagadas" },
  { nome: 'a tabela da prova do contato é aberta ao service_role (M1)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/rotina-entregas.test.mjs'],
    acrescentar: '\ngrant select, delete on app.entrega_contato_autorizacoes to service_role;\n' },
  { nome: 'um item torto derruba os alarmes do dia inteiro (B1)', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/prazo-limites.test.mjs'],
    de: 'try { contarUm(it, agora, r); } catch (e) { if (!(e instanceof RangeError)) throw e; r.ilegiveis++; }', para: 'contarUm(it, agora, r);' },
  { nome: 'o alarme engole também erro de programação (TypeError) como se fosse dado torto (B1)', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/prazo-limites.test.mjs'],
    de: 'if (!(e instanceof RangeError)) throw e; r.ilegiveis++;', para: 'r.ilegiveis++;' },
  { nome: 'a rotina deixa o item torto sumir calado, sem alerta (B1)', fonte: 'api/rotinas.mjs', testes: ['docs/testes/rotina-entregas.test.mjs'],
    de: 'if (entregas.ilegiveis > 0) falhas.push(', para: 'if (false) falhas.push(' },
  { nome: 'o listar do terminal imprime dias_na_previa sem limpar (B3)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: 'paraTerminal(it.dias_na_previa, 10)', para: 'it.dias_na_previa' },
  { nome: 'o prazo aceita prazo_dias fora de 1 a 60 (B1)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo-limites.test.mjs'],
    de: "prazoDias < 1 || prazoDias > PRAZO_DIAS_MAX) throw", para: "prazoDias < 1 || prazoDias > 100000) throw" },   /* (a sabotagem NÃO desliga a guarda inteira: sem ela o 1e12 do teste vira um laço sem fim) */
  { nome: 'atingir o teto dos dias parados devolve data limite errada em vez de erro (B1)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo-limites.test.mjs'],
    de: 'if (parados >= PARADOS_DIAS_UTEIS_MAX) throw new RangeError(', para: 'if (false) throw new RangeError(' },
  { nome: 'o teto dos dias parados volta a ser de 260 (a prévia parada mais de um ano vence por engano) (B1)', fonte: 'api/_material/prazo.mjs', testes: ['docs/testes/prazo-limites.test.mjs'],
    de: 'export const PARADOS_DIAS_UTEIS_MAX = 3650;', para: 'export const PARADOS_DIAS_UTEIS_MAX = 260;' },
  { nome: 'a rotina diária encerra o pedido parado (muda o passo, D5), dentro da função que lista as entregas', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-esquema.test.mjs'],
    de: "  return jsonb_build_object('itens', v_itens, 'ajustes_apagados', v_apagados);", para: "  update app.entregas set passo = 'encerrada' where passo = 'material' and updated_at < now() - interval '400 days';\n  return jsonb_build_object('itens', v_itens, 'ajustes_apagados', v_apagados);" },
  /* ---- o material do projeto parado (decisão do dono de 22/10): 6 meses parado + aviso prévio + 30 dias; nunca com autorização completa; o cliente que volta recomeça ---- */
  { nome: 'o material parado é apagado antes dos 30 dias do aviso prévio', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "(e.aviso_apagar_material_em at time zone 'America/Campo_Grande')::date + 30 <= ", para: "(e.aviso_apagar_material_em at time zone 'America/Campo_Grande')::date + 0 <= " },
  { nome: 'o material parado é apagado aos 5 meses em vez dos 6', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "::date + interval '6 months')::date <=", para: "::date + interval '5 months')::date <=" },
  { nome: 'o aviso prévio do apagamento só é devido aos 4 meses', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "::date + interval '5 months')::date <=", para: "::date + interval '4 months')::date <=" },
  { nome: 'o material de quem tem a autorização completa também é apagado', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "    and not exists (select 1 from app.materiais m where m.entrega_id = e.id and privado.material_autorizado(m))\n    and exists (select 1 from app.materiais m where m.entrega_id = e.id and m.status = 'rascunho')", para: "    and exists (select 1 from app.materiais m where m.entrega_id = e.id and m.status = 'rascunho')" },
  { nome: 'a mexida do cliente no material não recomeça a contagem do parado', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "else greatest(e.aviso_material_em, (select m.updated_at from app.materiais m where m.entrega_id = e.id),\n                  (select max(a.created_at) from app.material_arquivos a where a.entrega_id = e.id)) end;", para: "else e.aviso_material_em end;" },
  { nome: 'o aviso prévio do apagamento é devido mesmo sem nada para apagar', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "    and privado.material_tem_o_que_apagar(e)\n", para: "" },
  { nome: 'a limpeza esquece o material do projeto parado (os arquivos ficam no armazém)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "where a.status in ('conferido', 'reservado') and privado.material_apagavel(e)", para: "where false" },
  { nome: 'o apagamento do projeto parado deixa os campos do material no banco', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "update app.materiais set dados = '{}', negocio = '{}', updated_at = now() where entrega_id = e.id and status = 'rascunho';", para: "update app.materiais set updated_at = now() where entrega_id = e.id and status = 'rascunho';" },
  { nome: 'o apagamento do projeto parado não registra o dia na entrega', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "  update app.entregas set material_apagado_em = now() where id = e.id;\n", para: "" },
  { nome: 'o aviso prévio do apagamento pode ser registrado mais de uma vez', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "then return jsonb_build_object('ok', false, 'motivo', 'ja'); end if;\n    if e.aviso_material_em is null then", para: "then null; end if;\n    if e.aviso_material_em is null then" },
  { nome: 'o aviso prévio do apagamento sai sem o aviso de material parado', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "if e.aviso_material_em is null then return jsonb_build_object('ok', false, 'motivo', 'sem_aviso'); end if;", para: "null;" },
  /* ---- B3 (fix wave 2): encerrar e dispensar do terminal pedem o código digitado ---- */
  { nome: 'encerrar do terminal dispara sem pedir o código digitado (B3)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "if (!(await pedirConfirmacao(perguntar, gerar, 'encerrar o pedido'))) throw", para: 'if (false) throw' },
  { nome: 'dispensar do terminal dispara sem pedir o código digitado (B3)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "if (!(await pedirConfirmacao(perguntar, gerar, 'dispensar o material e seguir para a produção'))) throw", para: 'if (false) throw' },
  { nome: 'o listar do terminal imprime o que vem do servidor sem limpar (B3)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "const t = (v, max = 40) => paraTerminal(v, max);", para: 'const t = (v, max = 40) => String(v);' },
  /* ---- B5 (fix wave 2): o prazo que chega do servidor só mescla chaves fechadas ---- */
  { nome: 'publicar a prévia mescla o prazo inteiro que chega (B5)', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "previa_em = v_agora, prazo = prazo || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p -> 'prazo') as t(k, v) where k in ('conta_desde', 'pausas')),", para: "previa_em = v_agora, prazo = prazo || (p -> 'prazo')," },
  { nome: 'dispensar o material mescla o prazo inteiro que chega (B5)', arquivo: '20261024120100_pr3b3_previa.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "set passo = 'producao', prazo = prazo || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p -> 'prazo') as t(k, v) where k in ('numero_em', 'conta_desde')),", para: "set passo = 'producao', prazo = prazo || (p -> 'prazo')," },
  { nome: 'o alarme de apagar o material conta pedido que o banco não deve', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/alarmes.test.mjs'],
    de: "if (it.apagar_material_devido === true) r.material_apagar++;", para: "r.material_apagar++;" },
  /* ---- revisão da Task 9: a corrida do apagamento e a guarda do aviso prévio ---- */
  { nome: 'o apagamento do material parado não reconfere sob trava (apaga o que o cliente acabou de salvar)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "  if not privado.material_apagavel(e)\n     or exists (", para: "  if false\n     or exists (" },
  { nome: 'o aviso prévio anterior à mexida do cliente passa a valer (a guarda do aviso some)', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "    and e.aviso_apagar_material_em >= privado.material_parado_desde(e)\n    and ((", para: "    and true\n    and ((" },
  { nome: 'o material que não é rascunho também é apagado pelo caminho do projeto parado', arquivo: '20261024120300_pr3b3_rotina.sql', testes: ['docs/testes/material-parado.test.mjs'],
    de: "    and exists (select 1 from app.materiais m where m.entrega_id = e.id and m.status = 'rascunho')\n", para: "" },
  /* (a rotinas_conferir de 20261119120000 grava também material_bloqueado e site_parado no histórico) */
  { nome: 'o histórico do dia grava zeros quando as entregas não foram lidas', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/rotina-entregas.test.mjs'],
    de: "case when jsonb_typeof(p -> 'entregas') = 'object' then jsonb_build_object('prazo_vencido', v_prazo, 'material_30', v_mat, 'restante_vencido', v_resto, 'material_apagar', v_apagar, 'material_bloqueado', v_bloq, 'site_parado', v_site) end))",
    para: "jsonb_build_object('prazo_vencido', v_prazo, 'material_30', v_mat, 'restante_vencido', v_resto, 'material_apagar', v_apagar, 'material_bloqueado', v_bloq, 'site_parado', v_site)))" },
  /* ---- o comando do dono (Task 10): o que só vive no JS do terminal ---- */
  { nome: "o \"no ar\" sem pedir o código sorteado (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "  if (!(await pedirConfirmacao(perguntar, gerar, 'pôr o site no ar e concluir o pedido'))) throw new Error('Não confirmado: nada foi feito.');\n", para: "  /* (confirmação removida) */\n" },
  { nome: "o \"no ar\" não mostra o pedido e o endereço antes do código (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "  saida(codigo + ' -> ' + paraTerminal(url, 300));", para: "  /* (impressão removida) */" },
  { nome: "um valor torto no prazo (TypeError) derruba o listar", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "e instanceof RangeError || e instanceof TypeError", para: "e instanceof RangeError" },
  { nome: "o encerrar aceita \"sem resposta\" e \"sem material\" (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "const MOTIVOS = ['desistencia', 'atraso', 'producao_manual', 'outro', 'restante'];", para: "const MOTIVOS = ['desistencia', 'atraso', 'producao_manual', 'outro', 'restante', 'sem_resposta', 'sem_material'];" },
  { nome: "o contato do site vai para a pasta sem a autorização registrada (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: " || !a.contato.autorizado_em || !a.contato.autorizacao_versao) {", para: " || false) {" },
  { nome: "a lista de ajustes do cliente vai sem a moldura do briefing (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "REGRA_BRIEFING + '\\n\\n' + moldura + '\\n'", para: "lista.map(a => String(a.texto || '')).join('\\n') + '\\n'" },
  { nome: "o selo de texto suspeito só vale o que o servidor trouxe (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "a.suspeito === true || pareceInjecao(String(a.texto || ''))", para: "a.suspeito === true" },
  { nome: "a chave do painel aparece na frase de erro do terminal (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "corpo.erro.split(chave).join('[chave]')", para: "corpo.erro" },
  { nome: "o aviso material-apagar registra o momento errado (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "'material-apagar': 'material_apagar'", para: "'material-apagar': 'material_parado'" },
  { nome: "o listar não sugere o aviso prévio do apagamento (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "it.passo === 'material' && it.apagar_material_devido &&", para: "it.passo === 'material' && false &&" },
  { nome: "o prazo sem dias inteiros do prazo vira vencimento inventado (terminal do dono)", fonte: "scripts/entregas-lib.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: " && it.prazo && Number.isInteger(it.prazo_dias)) {", para: " && it.prazo) {" },
  { nome: "o terminal sai com sucesso quando o painel recusa (terminal do dono)", fonte: "scripts/entregas.mjs", testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "(chave ? frase.split(chave).join('[chave]') : frase));\n    return 1;", para: "(chave ? frase.split(chave).join('[chave]') : frase));\n    return 0;" },
  /* (desde 20261119120000 a vendas_entregas_lista mora na migration da segurança dos pagamentos; o "de" leva a linha de baixo porque a rotinas_entregas
     de lá tem o mesmo campo) */
  { nome: "a lista do painel esconde que o aviso prévio do apagamento é devido", arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/lista-material-banco.test.mjs'],
    de: "'apagar_material_devido', privado.material_apagar_devido(e),\n      'dias_do_aviso'", para: "'apagar_material_devido', false,\n      'dias_do_aviso'" },
  /* ---- 3b-3c: o painel do dono, a tela da prévia, o restante só por Pix, o verificador do "antes de ligar" e o servidor local ---- */
  { nome: "o botão da mensagem pronta volta a montar ?text= (o link de retomada iria para o endereço de terceiro) (3b-3c)", fonte: "js/painel-pedido-comum.js", testes: ['docs/testes/painel-aviso.test.mjs'],
    de: "a.href = 'https://wa.me/' + digitos;", para: "a.href = 'https://wa.me/' + digitos + '?text=' + encodeURIComponent(msg.value);" },
  { nome: "o botão do e-mail volta a levar o corpo (o link de retomada iria no mailto:) (3b-3c)", fonte: "js/painel-pedido-comum.js", testes: ['docs/testes/painel-aviso.test.mjs'],
    de: "a.href = 'mailto:' + email;", para: "a.href = 'mailto:' + email + '?body=' + encodeURIComponent(msg.value);" },
  { nome: "o aviso de apagar o material fica sem mensagem pronta no painel (3b-3c)", fonte: "js/painel-entregas.js", testes: ['docs/testes/painel-entregas.test.mjs'],
    de: "    material_apagar: {\n      titulo:", para: "    material_apagar_removido: {\n      titulo:" },
  { nome: "o \"Já avisei\" do painel não manda o momento do aviso (tira o aviso errado da fila) (3b-3c)", fonte: "js/painel-entregas.js", testes: ['docs/testes/painel-entregas.test.mjs'],
    de: "JSON.stringify({ aviso_feito: a.codigo, momento: a.momento })", para: "JSON.stringify({ aviso_feito: a.codigo })" },
  { nome: "o endereço da prévia aceita qualquer host (regra frouxa em vez da da captação) (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: String.raw`new RegExp('^https://v\\d{1,2}\\.bz-c-[' + ESQ.ALFABETO_ID + ']{6}\\.pages\\.dev/?$').test(url)`, para: String.raw`/^https?:\/\/[^ ]+$/.test(url)` },
  { nome: "o cliente pode aprovar uma prévia que não consegue ver (sem endereço válido) (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "podeResponder: pode, podeAjustes: pode &&", para: "podeResponder: true, podeAjustes: pode &&" },
  { nome: "o botão \"Está bom: aprovar\" aparece com a prévia que não abriu (aprovar sem ver, na tela) (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "$('o-prv-botoes').hidden = !responde || formAberto;", para: "$('o-prv-botoes').hidden = !pronta || formAberto;" },
  { nome: "aprovar a prévia sem passar pelo <dialog> de confirmação (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "abridor = $('o-prv-aprovar'); $('o-prv-dialogo').showModal(); $('o-prv-voltar').focus(); });", para: "abridor = $('o-prv-aprovar'); API.previaAprovar(); });" },
  { nome: "a lista de ajustes aceita CPF e CNPJ na tela (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "if (ESQ && ESQ.CPF_CNPJ.test(t)) return 'Não escreva CPF nem CNPJ aqui.';", para: "/* sabotagem: sem a conferência de CPF e CNPJ */" },
  { nome: "trocar o telefone ou o e-mail do site sem marcar a autorização de uso, na tela (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "if (!autorizo) return 'Para trocar o telefone ou o e-mail do site, marque a autorização de uso.';", para: "/* sabotagem: sem a conferência da autorização */" },
  { nome: "o texto da prévia entra por innerHTML (3b-3c)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "$('o-prv-texto').textContent = f.texto;", para: "$('o-prv-texto').innerHTML = f.texto;" },
  { nome: "a frase \"o prazo fica parado\" some da tela da prévia (D4/D5) (3b-3c)", fonte: "orcamento.html", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: 'id="o-prv-prazo">Enquanto esperamos a sua lista de ajustes, o prazo fica parado.</p>', para: 'id="o-prv-prazo"></p>' },
  { nome: "o endereço do site no ar abre sem rel=\"noopener noreferrer\" (3b-3c)", fonte: "orcamento.html", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: 'id="o-noar-abrir" target="_blank" rel="noopener noreferrer"', para: 'id="o-noar-abrir" target="_blank"' },
  { nome: "o endereço do site aceita caminho, consulta e # (só a origem é o endereço do site) (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "if (u.pathname !== '/' || u.search || u.hash) return null;", para: "/* sabotagem: o caminho do endereço é aceito */" },
  { nome: "o restante cobra o total e não total menos a entrada (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "var resto = centavos(total) - (paga ? centavos(paga.valor) : centavos(Pix.valorDaEntrada(pr)));", para: "var resto = centavos(total);" },
  { nome: "o Pix do restante pede o componente sem a restrição { metodos: ['pix'] } (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "tela.mostrar(valor, pct.restante, { metodos: ['pix'] })", para: "tela.mostrar(valor, pct.restante)" },
  { nome: "o pedido conta como concluído com o restante ainda pendente (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "r = daParcela(pagamentos, 'saldo', 'pago');", para: "r = (pagamentos || []).filter(function (p) { return p.parcela === 'saldo'; })[0] || null;" },
  { nome: "o restante abre mesmo com a entrega desligada no servidor (interruptor ignorado) (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "E.entrega_ligada !== false && ", para: "true && " },
  { nome: "quem volta pelo link cai no Pix e não no bloco \"site no ar\" (3b-3c)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "restanteAberto(E) ? 'o-noar' : 'o-pronto'", para: "restanteAberto(E) ? 'o-pagamento' : 'o-pronto'" },
  { nome: "o componente do Pix esquece a restrição de métodos do restante (3b-3c)", fonte: "js/orcamento-pagamento.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "if (arguments.length > 2) permitidos = opcoes && Array.isArray(opcoes.metodos) ? opcoes.metodos.slice() : null;", para: "/* sabotagem: a restrição de métodos é esquecida */" },
  { nome: "o seletor de cartão aparece no restante (a restrição é ignorada ao decidir) (3b-3c)", fonte: "js/orcamento-pagamento.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "&& (!permitidos || permitidos.indexOf('cartao') >= 0);", para: "/* sabotagem: o cartão aparece sempre */;" },
  { nome: "a página para a espera do Pix do restante a cada leitura (3b-3c)", fonte: "js/orcamento.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "if (telaPagamento && !restanteAberto()) telaPagamento.parar();", para: "if (telaPagamento) telaPagamento.parar();" },
  { nome: "o verificador aceita o curinga do Supabase como se fosse o endereço exato (3b-3c)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: String.raw`([a-z0-9]{20})\.supabase\.co`, para: String.raw`([a-z0-9*]{1,20})\.supabase\.co` },
  { nome: "o verificador deixa de contar como FALTA a CSP que existe e não consegue ler (3b-3c)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "if (csp === null) return { itens: [item('FALTA',", para: "if (csp === null) return { itens: [item('OK'," },
  { nome: "o verificador deixa passar o BZ_ENTREGA ligado num arquivo de deploy (3b-3c)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: String.raw`ligada(?![\w-])/.test(semComentarios(ler(f)))`, para: String.raw`ligada(?![\w-])/.test('')` },
  { nome: "o verificador deixa passar qualquer fonte no connect-src (só confere o Supabase) (3b-3c, B2)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "if (fora.length) problemas.push(", para: "if (false) problemas.push(" },
  { nome: "o verificador não olha script-src, style-src e default-src (unsafe-inline, * e esquemas soltos passam) (3b-3c, B2)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "if (abertas.length) itens.push(", para: "if (false) itens.push(" },
  { nome: "o verificador não varre os workflows nem o Worker atrás do BZ_ENTREGA (3b-3c, B3)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "const mexem = mencionamOInterruptor(mundo);", para: "const mexem = [];" },
  { nome: "o recibo de cima continua prometendo o material depois de enviado (3b-3c, I1)", fonte: "js/orcamento-entrega.js", testes: ['docs/testes/orcamento-entrega.test.mjs'],
    de: "return !passo || passo === 'material' ? padrao : LEAD_DEPOIS_DO_MATERIAL;", para: "return padrao;" },
  { nome: "quem volta pelo aviso \"A prévia está pronta\" cai no recibo e não na seção da prévia (3b-3c, I4)", fonte: "js/orcamento-restante.js", testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "previaAberta(E) ? 'o-previa' : restanteAberto", para: "previaAberta(E) ? 'o-pronto' : restanteAberto" },
  { nome: "aprovar aceita rodada_base que não é um inteiro (a forma do corpo não é conferida) (3b-3c, B1)", fonte: "api/_vendas/fluxo-previa.mjs", testes: ['docs/testes/previa-api.test.mjs'],
    de: "!ehUuid(corpo.conversa_id) || !Number.isInteger(corpo.rodada_base) || corpo.rodada_base < 0) throw", para: "!ehUuid(corpo.conversa_id)) throw" },
  { nome: "o dialog de aprovar fica aberto quando chega outra prévia (a pessoa confirma sem ver a nova) (3b-3c, B1)", fonte: "js/orcamento-previa.js", testes: ['docs/testes/orcamento-previa.test.mjs'],
    de: "if (mudou) { formAberto = false; fecharDialogo(); limparErro(); }", para: "if (mudou) { formAberto = false; limparErro(); }" },
  { nome: "o verificador deixa passar fonte de script fora da lista (3b-3c, B2)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "(DIRETIVAS_POR_LISTA.includes(nome) ? !SCRIPT_PERMITIDAS.includes(t.toLowerCase()) : FONTE_ABERTA.test(t))", para: "FONTE_ABERTA.test(t)" },
  { nome: "o verificador apaga como comentário o que está entre dois globs (comentário de bloco em qualquer arquivo) (3b-3c, B3)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "  if (/\\.ya?ml$/i.test(nome)) return semHashDeLinha(texto);", para: "  if (/\\.ya?ml$/i.test(nome)) return semComentarios(texto.replace(/\\/\\*[\\s\\S]*?\\*\\//g, ''));" },
  { nome: "o verificador aceita a captação com regras diferentes das do site (3b-3c)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: "const igual = JSON.stringify(valor) === JSON.stringify(esperado);", para: "const igual = true;" },
  { nome: "o verificador esquece a migration da lista do painel, a 10ª (3b-3c)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: ", '20261024120400_pr3b3_lista.sql',\n  '20261028120000_aviso_no_ar_so_no_ar.sql'", para: ", /* sem a lista */\n  '20261028120000_aviso_no_ar_so_no_ar.sql'" },
  { nome: "o verificador esquece a migration do aviso \"no ar\" (a de 28/10)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: ",\n  '20261028120000_aviso_no_ar_so_no_ar.sql'", para: " /* sem o aviso */" },
  { nome: "o verificador esquece a migration dos recados (a de 29/10)", fonte: "scripts/antes-de-ligar.mjs", testes: ['docs/testes/antes-de-ligar.test.mjs'],
    de: ", '20261029120000_recados.sql'", para: " /* sem os recados */" },
  { nome: "o servidor local liga a entrega mesmo com BZ_ENTREGA_LOCAL=desligada (3b-3c)", fonte: "docs/servidor.mjs", testes: ['docs/testes/interruptor.test.mjs'],
    de: "if (process.env.BZ_ENTREGA_LOCAL !== 'desligada') process.env.BZ_ENTREGA = 'ligada';", para: "process.env.BZ_ENTREGA = 'ligada';" },
  /* ---- 28/10: o aviso \"no ar\" só vale com o site no ar, e a fila de avisos traz o passo da entrega ---- */
  /* (desde 20261119120000 a vendas_avisos_lista mora na migration da segurança dos pagamentos, e o aviso "no ar" vale também na CONCLUÍDA da ordem
     nova, que conclui ao pôr no ar; a concluída pelo caminho antigo, que espera religar, não. Suspensa e encerrada continuam fora) */
  { nome: "o aviso \"no ar\" da suspensa volta à fila (oferece \"O seu site está no ar!\" com o site fora do ar)", arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "and (e.passo = 'no_ar' or (e.passo = 'concluida'", para: "and (e.passo in ('no_ar', 'suspensa') or (e.passo = 'concluida'" },
  { nome: "o aviso \"no ar\" da encerrada e da concluída que espera religar volta à fila", arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    de: "and (e.passo = 'no_ar' or (e.passo = 'concluida' and not e.religar_pendente)) and e.site_url is not null", para: "and e.site_url is not null" },
  { nome: "a fila de avisos deixa de trazer o passo da entrega", arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs', 'docs/testes/previa-painel.test.mjs'],
    de: "'momento', x.momento, 'passo', x.passo, 'desde'", para: "'momento', x.momento, 'desde'" },
  { nome: "a fila de avisos abre a função para o anon (privilégio da nova versão)", arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-dono-banco.test.mjs'],
    acrescentar: '\ngrant execute on function app.vendas_avisos_lista(jsonb) to anon;\n' },
  { nome: "o painel oferece o aviso \"no ar\" mesmo com a entrega fora do ar (segunda trava)", fonte: "js/painel-entregas.js", testes: ['docs/testes/painel-entregas.test.mjs'],
    de: "if (a.momento === 'no_ar' && a.passo !== 'concluida') return null;", para: "/* sem a segunda trava */" },
  /* ---- 10/11: o modo sombra do JEV (F3): registro só de rótulos e números, tabela fechada ---- */
  { nome: "a sombra grava na conversa de OUTRO visitante", arquivo: '20261110120000_jev_sombra.sql', testes: ['docs/testes/jev-sombra-banco.test.mjs'],
    de: "and visitante_id = (p ->> 'visitante_id')::uuid;", para: ";" },
  { nome: "a sombra aceita texto livre no que o código disse", arquivo: '20261110120000_jev_sombra.sql', testes: ['docs/testes/jev-sombra-banco.test.mjs'],
    de: "or (e.value #>> '{}') not in ('sim', 'nao', 'regulado', 'livre'))", para: ")" },
  { nome: "a tabela da sombra abre a leitura para o anon", arquivo: '20261110120000_jev_sombra.sql', testes: ['docs/testes/jev-sombra-banco.test.mjs'],
    acrescentar: '\ngrant usage on schema app to anon;\ngrant select on app.jev_sombra to anon;\n' },
  /* ---- 29/10: o recado, o único lugar de feedback do site ---- */
  { nome: "o recado liga a conversa de OUTRO visitante (vaza que ela existe e mistura recados)", arquivo: '20261111120000_recado_whatsapp.sql', testes: ['docs/testes/recado-banco.test.mjs'],
    de: "and visitante_id = (p ->> 'visitante_id')::uuid and org_id = v_org", para: "and org_id = v_org" },
  { nome: "o recado sem freio por IP (o sexto passa)", arquivo: '20261111120000_recado_whatsapp.sql', testes: ['docs/testes/recado-banco.test.mjs', 'docs/testes/recado-api.test.mjs'],
    de: "'recado|ip|' || (p ->> 'chave_ip'), 5)", para: "'recado|ip|' || (p ->> 'chave_ip'), 500000)" },
  { nome: "o recado sem teto do dia", arquivo: '20261111120000_recado_whatsapp.sql', testes: ['docs/testes/recado-banco.test.mjs'],
    de: "'recado|dia|' || v_org, 200)", para: "'recado|dia|' || v_org, 2000000)" },
  /* (#128) as funções do recado foram recriadas na migration do WhatsApp: as três sabotagens acima miram nela (na antiga, a nova
     as sobrescreve e o mutante escaparia). E o WhatsApp fora do formato precisa ser recusado pela função, com a frase de recado inválido */
  { nome: "o recado aceita WhatsApp fora do formato do site", arquivo: '20261111120000_recado_whatsapp.sql', testes: ['docs/testes/recado-banco.test.mjs'],
    de: "or (v_whatsapp is not null and v_whatsapp !~", para: "or (false and v_whatsapp !~" },
  { nome: "a retenção do recado passa de 60 para 600 dias", arquivo: '20261029120000_recados.sql', testes: ['docs/testes/recado-banco.test.mjs'],
    de: "coalesce((p ->> 'dias')::integer, 60); v_n integer;", para: "coalesce((p ->> 'dias')::integer, 600); v_n integer;" },
  { nome: "a tabela de recados abre a leitura para o anon", arquivo: '20261029120000_recados.sql', testes: ['docs/testes/recado-banco.test.mjs'],
    acrescentar: '\ngrant usage on schema app to anon;\ngrant select on app.recados to anon;\n' },
  { nome: "o recado aceita CPF no texto", fonte: "api/_vendas/fluxo-recado.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "if (ESQ.CPF_CNPJ.test(limpo)) throw", para: "if (false) throw" },
  { nome: "o recado deixa o telefone escrito no texto passar sem redigir", fonte: "api/_vendas/fluxo-recado.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "cortar(redigir(unirQuebras(limpo)).trim(), MAX_RECADO)", para: "cortar(unirQuebras(limpo).trim(), MAX_RECADO)" },
  { nome: "o recado não passa pelo anti-robô", fonte: "api/vendas.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "if (criaSessao || acao === 'recado') {", para: "if (criaSessao) {" },
  { nome: "a falha do Auth derruba o recado em vez de gravar sem ligação", fonte: "api/_vendas/fluxo-recado.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "catch (e) { console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso'", para: "catch (e) { throw e; console.error(JSON.stringify({ origem: 'vendas', nivel: 'aviso'" },
  { nome: "o painel não marca o texto do recado que dá ordem a uma IA", fonte: "api/painel.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "suspeito: pareceInjecao(String(i.texto))", para: "suspeito: false" },
  { nome: "a rotina diária deixa de apagar os recados vencidos", fonte: "api/rotinas.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "try { recados = await banco('rotinas_recados', {}); }", para: "try { recados = null; }" },
  { nome: "o formulário do recado envia duas vezes com o botão travado", fonte: "js/recado.js", testes: ['docs/testes/recado-front.test.mjs'],
    de: "if (enviando) return;", para: "/* sem a trava */" },
  { nome: "o recado fora do local pula o freio do banco quando falta a chave do IP", fonte: "api/_vendas/fluxo-recado.mjs", testes: ['docs/testes/recado-api.test.mjs'],
    de: "if (!chaveIp && !local) {", para: "if (false) {" },
  { nome: "o recado fecha pelo fundo mesmo quando o clique começou no campo (arrastar apaga o texto)", fonte: "js/recado.js", testes: ['docs/testes/recado-front.test.mjs'],
    de: "if (ev.target === d && apertouNoFundo) fechar();", para: "if (ev.target === d) fechar();" },
  { nome: "o recado perde o rascunho ao fechar sem enviar", fonte: "js/recado.js", testes: ['docs/testes/recado-front.test.mjs'],
    de: "rascunhoGuardado = mioloDaJanela ? mioloDaJanela.rascunho() : null;", para: "rascunhoGuardado = null;" },
  { nome: "o formulário do recado perde o texto quando o envio falha", fonte: "js/recado.js", testes: ['docs/testes/recado-front.test.mjs'],
    de: "function (e) { travar(false); mostrarErro(fraseDaFalha(e), null); }", para: "function (e) { travar(false); texto.value = ''; mostrarErro(fraseDaFalha(e), null); }" },
  { nome: "o link [data-recado-abrir] do orçamento deixa de abrir o recado (a página navega)", fonte: "js/orcamento.js", testes: ['docs/testes/recado-textos.test.mjs'],
    de: "ev.preventDefault(); ev.stopPropagation();", para: "return;" },
  /* ---- a planta viva (PR 2a): as travas de servidor ---- */
  { nome: "planta: o validador de texto aceita dígito", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-textos.test.mjs', 'docs/testes/planta-esquema.test.mjs'],
    de: "if (DIGITO.test(t)) return { ok: false, motivo: 'digito' };", para: "if (false) return { ok: false, motivo: 'digito' };" },
  { nome: "planta: o plano do modelo é gravado sem validar", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-ferramenta.test.mjs'],
    de: "let v = validarPlano(entrada, { nomeDoNegocio: ctx.nomeDoNegocio, regulado: ctx.regulado, cidade: cidadeValida(ctx.cidade), versoes: ['v3'] });", para: "let v = { ok: true, plano: entrada, motivos: [] };" },
  { nome: "planta: o estado deixa de apagar planta, leitura e planta_pedidos de conversa.briefing", fonte: "api/_vendas/fluxo.mjs", testes: ['docs/testes/planta-estado.test.mjs'],
    de: "const briefingLimpo = semChavesDaPlanta(briefingBruto);", para: "const briefingLimpo = briefingBruto;" },
  { nome: "planta: uma das dez travas do Zero (o recado) deixa de rodar na camada de texto", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-textos.test.mjs'],
    de: "{ nome: 'recado', rodar: t => semPromessaDeRecado(t).texto },", para: "{ nome: 'recado', rodar: t => t }," },
  { nome: "planta: o corpo grande segue para a forma (o corte de antes da forma some)", fonte: "api/_vendas/planta-esquema.mjs", testes: ['docs/testes/planta-esquema.test.mjs'],
    de: "if (corte) return falha(corte);", para: "if (false) return falha(corte);" },
  { nome: "planta: o gerador das direções lê a planta do briefing", fonte: "api/_vendas/gerador.mjs", testes: ['docs/testes/planta-geracao.test.mjs'],
    de: "export const briefingParaGeracao = b => (b && typeof b === 'object' && !Array.isArray(b) ? semChavesDoCodigo(semChavesDaPlanta(b)) : {});", para: "export const briefingParaGeracao = b => (b && typeof b === 'object' && !Array.isArray(b) ? semChavesDoCodigo(b) : {});" },
  /* (orçamento como conversa, spec 2026-11-13 §2) o portão do preço: sem a recusa do código, o estimar sai antes de o caso ser entendido */
  { nome: "conversa: o estimar sai antes de o caso ser entendido (a recusa do código some)", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/orcamento-conversa.test.mjs', 'docs/testes/orcamento-conversa-api.test.mjs'],
    de: "} else if (ch.nome === 'estimar' && !liberado) {", para: "} else if (false) {" },
  /* as respostas tocadas reescrevendo o caso depois do pedido (a trava das etapas de preço aberto some) */
  { nome: "conversa: as respostas tocadas entram com o preço fechado", fonte: "api/_vendas/fluxo.mjs", testes: ['docs/testes/orcamento-conversa-api.test.mjs'],
    de: "exigir(ETAPAS_PACOTE.includes(est.conversa.etapa) && precoAberto(est.conversa.etapa, est.pedido?.status), 409,", para: "exigir(true, 409," },
  { nome: "planta: o modelo desenha de novo no mesmo turno (o teto de um plano por turno some)", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-ferramenta.test.mjs'],
    de: "if (turno.gravou) return recusa('a planta já foi desenhada neste turno; uma por vez');", para: "if (false) return recusa('a planta já foi desenhada neste turno; uma por vez');" },
  { nome: "planta: a 7ª versão é aceita (o teto de versões some)", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-ferramenta.test.mjs'],
    de: "if (versao >= MAX_VERSOES) return recusa(", para: "if (false) return recusa(" },
  /* ---- o mapa do caso v3 (PR 4; plano docs/superpowers/plans/2026-11-13-pr4-composicao-servidor.md §9) ---- */
  { nome: "mapa: a forma aceita 99 camadas (o limite de 5 some)", fonte: "js/orcamento-mapa-forma.js", testes: ['docs/testes/planta-mapa-forma.test.mjs'],
    de: "camadas_max: 5,", para: "camadas_max: 99," },
  { nome: "mapa: a seta para um id que não existe passa (seta_ref não conferida)", fonte: "js/orcamento-mapa-forma.js", testes: ['docs/testes/planta-mapa-forma.test.mjs'],
    de: "if (!deOk || !paraOk) { c.add(cam, 'seta_ref'); continue; }", para: "/* seta_ref sabotada */" },
  { nome: "mapa: a seta de volta vale fora do ciclo", fonte: "js/orcamento-mapa-forma.js", testes: ['docs/testes/planta-mapa-forma.test.mjs'],
    de: "if (est === 'ciclo' ? lay.volta.length !== 1 : lay.volta.length > 0) c.add('setas', 'volta');", para: "if (est === 'ciclo' && lay.volta.length !== 1) c.add('setas', 'volta');" },
  { nome: "mapa vivo, fase 3: o ajuste no aparelho devolve o plano sem revalidar (o rascunho estoura os limites)", fonte: "js/mapa-ajuste.js", testes: ['docs/testes/planta-mapa-ajuste.test.mjs'],
    de: "var v = valido(novo);", para: "var v = novo;" },
  { nome: "mapa vivo, fase 3: tirar uma peça devolve o plano sem revalidar (os ramos perdem um caminho)", fonte: "js/mapa-ajuste.js", testes: ['docs/testes/planta-mapa-ajuste.test.mjs'],
    de: "var ok = valido(novo);", para: "var ok = novo;" },
  { nome: "mapa vivo, fase 3: \"tira a peça\" pode tirar o nó do SITE", fonte: "js/mapa-ajuste.js", testes: ['docs/testes/planta-mapa-ajuste.test.mjs'],
    de: "var PODEM_SAIR = ['acao', 'conversa', 'volta', 'ajustado'];", para: "var PODEM_SAIR = ['acao', 'conversa', 'volta', 'ajustado', 'site'];" },
  { nome: "mapa vivo, fase 3 (PR 2): o mesmo plano sem rascunho nunca firma o esboço", fonte: "js/mapa-desenho.js", testes: ['docs/testes/planta-mapa-desenho.test.mjs'],
    de: "if (rascunho || !inst.esboco || !inst.esboco.length) return { ok: true, refeita: false };", para: "return { ok: true, refeita: false };" },
  { nome: "mapa vivo, fase 3 (PR 2): o Enter com a conversa ocupada firma um esboço que não foi enviado", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "if (aj.falhou || !aj.form || aj.form.getAttribute('aria-busy') === 'true' || !st.campo", para: "if (aj.falhou || !aj.form || !st.campo" },
  { nome: "mapa vivo, fase 3 (PR 2): o Enter antes da pausa firma o esboço da frase velha", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "      esbocar();\n      if (aj.falhou || !aj.esboco) return;", para: "      if (aj.falhou || !aj.esboco) return;" },
  { nome: "mapa vivo, fase 3: o roteador ignora o verbo de sair negado (\"não tira\" vira tirar)", fonte: "js/mapa-ajuste.js", testes: ['docs/testes/planta-mapa-ajuste.test.mjs'],
    de: "if (texto.indexOf('?') >= 0 || RE_SAI_NEGADO.test(texto)) return null;", para: "if (texto.indexOf('?') >= 0) return null;" },
  { nome: "mapa vivo, fase 3 (PR 3a): o servidor aceita peça fora da tabela no ajuste da reação", fonte: "api/_vendas/reacao.mjs", testes: ['docs/testes/planta-mapa-ajuste-servidor.test.mjs'],
    de: "if (!ACOES_DO_AJUSTE.includes(a.acao) || !PECAS_DO_AJUSTE.includes(a.peca)) return null;", para: "if (!ACOES_DO_AJUSTE.includes(a.acao)) return null;" },
  { nome: "mapa vivo, fase 3 (PR 3a): o ajuste do servidor vale para a frase que ela já trocou", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "if (!agora || agora !== texto.trim() || win.BZMapaAjuste.rotear(agora, foraDe(st.E)) !== null) return false;", para: "if (!agora || win.BZMapaAjuste.rotear(agora, foraDe(st.E)) !== null) return false;" },
  { nome: "mapa vivo, fase 3 (PR 3a): pergunta no texto vira ajuste no servidor", fonte: "api/_vendas/reacao.mjs", testes: ['docs/testes/planta-mapa-ajuste-servidor.test.mjs'],
    de: "if (String(texto).includes('?')) return null;", para: "if (false) return null;" },
  { nome: "mapa vivo, fase 3 (PR 3a): a continuação que desdiz mantém o esboço do servidor", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: " && !desdiz(texto.trim().slice(aj.doServidor.length))) return;", para: ") return;" },
  { nome: "mapa vivo, fase 3 (PR 3a): a resposta \"nada\" deixa o esboço velho do servidor", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "if (!ehObjeto(ajuste)) { if (aj.doServidor && aj.esboco) voltarAoOficial(); return false; }", para: "if (!ehObjeto(ajuste)) return false;" },
  { nome: "valor: o [[completo]] em contraste com o valor dela não aparece", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "(!outroValor || PACOTE_E_CONTRASTE.test(f))", para: "!outroValor" },
  { nome: "valor: o [[completo]] com o valor dela sai só o número (o buraco de 28/11)", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "saida.push(umPacoteSo(f) ? semTrechoDoPacote(f) :", para: "saida.push(umPacoteSo(f) ? semCompleto :" },
  { nome: "valor: o [[completo]] repetido na frase aparece como o preço dela", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "if (vale && !usado && !valorAntes && umPacoteSo(f) && (", para: "if (vale && !usado && !valorAntes && (" },
  { nome: "valor: o contraste aceita o pacote depois de um valor dela", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "new RegExp('^[^\\\\[\\\\]]*?' + PACOTE + '[^\\\\[\\\\]]*?(?:;", para: "new RegExp(PACOTE + '[^\\\\[\\\\]]*?(?:;" },
  { nome: "valor: o parêntese com o pacote deixa \"(o completo seria )\"", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "const f = frase.replace(PARENTESE, '');", para: "const f = frase;" },
  { nome: "valor: o trecho do pacote depois do valor dela fica", fonte: "api/_vendas/zero.mjs", testes: ['docs/testes/zero.test.mjs'],
    de: "return resto.replace(TRECHO_DEPOIS, '');", para: "return resto.replace(MARCADORES_COMPLETO, '');" },
  { nome: "mapa vivo, fase 5a: e-mail vira endereço (o @ antes não recusa)", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "var DOMINIO = new RegExp('(^|[^a-z0-9@._-])", para: "var DOMINIO = new RegExp('(^|[^a-z0-9._-])" },
  { nome: "mapa vivo, fase 5a: a Beyon, buscadores e marketplaces viram cartão", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (dentro(DE_FORA, host)) return null;", para: "if (false) return null;" },
  { nome: "mapa vivo, fase 5a: o que o Zero escreveu vira cartão", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (ehObjeto(m) && m.papel === 'visitante') {", para: "if (ehObjeto(m)) {" },
  { nome: "mapa vivo, fase 5a: o \"Não\" repergunta", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (feito || !zeroRespondeu(E.mensagens)) return false;", para: "if (!zeroRespondeu(E.mensagens)) return false;" },
  { nome: "mapa vivo, fase 5a: o valor guardado vai à barra sem conferir", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (guardado && guardado.mostra === feito.slice(4)) pintarNaBarra(guardado);", para: "pintarNaBarra({ mostra: feito.slice(4), inicial: 'X' });" },
  { nome: "mapa vivo, fase 5a: \"@loja.\" no fim da frase não vale", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "(?![a-z0-9_-]|\\.[a-z0-9_])/;", para: "(?![a-z0-9._-])/;" },
  { nome: "mapa vivo, fase 5a: \"Sr.Me\" vira site", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (host.split('.')[0].length < MIN_NOME_SITE) return null;", para: "if (host.split('.')[0].length < 1) return null;" },
  { nome: "mapa vivo, fase 5a: papel estranho conta como fala dela", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (ehObjeto(m) && m.papel === 'visitante') {", para: "if (ehObjeto(m) && m.papel !== 'agente') {" },
  { nome: "mapa vivo, fase 5a: o render redesenha o monograma da barra", fonte: "js/orcamento-identidade.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "if (!marca || (!marca.hidden && marca.getAttribute('data-inicial') === dado.inicial)) return;", para: "if (!marca) return;" },
  { nome: "mapa vivo, fase 5a: o repintar da miniatura apaga o endereço", fonte: "js/orcamento-nasce.js", testes: ['docs/testes/identidade-tela.test.mjs'],
    de: "var fim = endereco || (plano.nome", para: "var fim = (plano.nome" },
  { nome: "mapa vivo, fase 3 (PR 3b): o rascunho do corpo aceita peça fora da tabela", fonte: "api/_vendas/rascunho.mjs", testes: ['docs/testes/planta-mapa-dica.test.mjs'],
    de: "if (!ACOES.includes(x.acao) || !PECAS_DO_AJUSTE.includes(x.peca)) return null;", para: "if (!ACOES.includes(x.acao)) return null;" },
  { nome: "mapa vivo, fase 3 (PR 3b): a dica vai ao Zero sem a planta ligada", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/planta-mapa-dica.test.mjs'],
    de: "planta && rascunho && !ETAPAS_SO_DUVIDAS.includes(etapa) && precoAberto(etapa, pedidoStatus) ? { rascunho_na_tela", para: "rascunho && !ETAPAS_SO_DUVIDAS.includes(etapa) && precoAberto(etapa, pedidoStatus) ? { rascunho_na_tela" },
  { nome: "mapa vivo, fase 3 (PR 3b): o Enter não guarda a frase (a dica nunca vai)", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "aj.firmeTexto = st.campo.value.trim();", para: "aj.firmeTexto = '';" },
  { nome: "mapa vivo, fase 3 (PR 3b): a coincidência do \"sai\" conta um lembrete como a peça", fonte: "api/_vendas/rascunho.mjs", testes: ['docs/testes/planta-mapa-dica.test.mjs'],
    de: "(PODEM_SAIR.includes(n.papel) && peca.sai.includes(n.icone))", para: "peca.icones.includes(n.icone)" },
  { nome: "mapa vivo, fase 3 (PR 3b): a dica de outra frase vai com o atalho", fonte: "js/orcamento-reacao.js", testes: ['docs/testes/mapa-vivo-reacao.test.mjs'],
    de: "typeof texto === 'string' && texto.trim() === aj.firmeTexto ?", para: "true ?" },
  { nome: "mapa vivo, fase 3 (PR 3b): a dica vai ao Zero no escopo, sem o desenhar_planta", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/planta-mapa-dica.test.mjs'],
    de: "planta && rascunho && !ETAPAS_SO_DUVIDAS.includes(etapa) && precoAberto(etapa, pedidoStatus) ?", para: "planta && rascunho ?" },
  { nome: "mapa vivo, fase 3 (PR 3a): a anotação manda mapa sem perguntar ao esboço", fonte: "js/orcamento-anotacao.js", testes: ['docs/testes/orcamento-anotacao.test.mjs'],
    de: "Esb.precisaDoServidor(t) === true);", para: "true);" },
  { nome: "mapa: a seta pula camada sem exigir a faixa vazia", fonte: "js/orcamento-mapa-forma.js", testes: ['docs/testes/planta-mapa-forma.test.mjs'],
    de: "      if (b - a < 2) return;\n      if ((fa >= 0 && fb >= 0 && fa !== fb) || faixa < 0) { c.add('setas', 'pulo'); return; }", para: "      return;\n      if ((fa >= 0 && fb >= 0 && fa !== fb) || faixa < 0) { c.add('setas', 'pulo'); return; }" },
  { nome: "mapa: a máscara do \"hoje\" cobre qualquer preço", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "const t = s.replace(PRECO_COMO_DUVIDA, '$1assunto')", para: "const t = s.replace(/\\bprecos?\\b/g, 'assunto')" },
  { nome: "mapa: o \"hoje\" pula a raiz de promessa", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "negar_ia: NEGAR_IA_DO_HOJE };", para: "negar_ia: NEGAR_IA_DO_HOJE, promessa: /(?!)/ };" },
  /* (as correções da revisão de segurança do PR 4: M1, M2b e B1) */
  { nome: "mapa: as folgas do \"hoje\" valem também na fala do site (\"O site responde de madrugada\")", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "  if (FALA_DO_SITE.test(s)) return s;\n", para: "  /* sem a fala do site */\n" },
  { nome: "mapa: o prazo do cotidiano mascarado fora da 1ª pessoa de quem atende", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "return ROTINA_EM_PRIMEIRA_PESSOA.test(t) ? t.replace(PRAZO_DO_COTIDIANO_RE, 'quando') : t;", para: "return t.replace(PRAZO_DO_COTIDIANO_RE, 'quando');" },
  { nome: "mapa: negar ser IA no \"hoje\" volta à regra forte (\"gente de verdade\" passa)", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "negar_ia: NEGAR_IA_DO_HOJE };", para: "negar_ia: NEGAR_IA_FORTE };" },
  { nome: "mapa: a versão compacta aceita id fora das listas (o plano do briefing vem cru)", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "const idValido = id => typeof id === 'string' && (id === 'objetivo' || (M.ID_NO.test(id) && !M.IDS_RESERVADOS.includes(id)));", para: "const idValido = id => typeof id === 'string';" },
  /* (a re-revisão das correções do PR 4) */
  { nome: "mapa: o \"nem\" depois da vírgula deixa de negar (\"Não uso Instagram, nem WhatsApp\" vira WhatsApp)", fonte: "js/mapa-saber.js", testes: ['docs/testes/planta-mapa-padrao.test.mjs', 'docs/testes/planta-mapa-saber.test.mjs'],
    de: "var NEGACAO = /\\b(?:nao|nunca|nem|sem|nada de)(?: \\w+){0,3}$/;", para: "var NEGACAO = /\\b(?:nao|nunca)(?: \\w+){0,3}$/;" },
  { nome: "mapa: \"em horas\" mascarado como rotina (\"chega em horas\" passa no hoje)", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "new RegExp('(?<!\\\\bem (?:\\\\w+ ){0,2})\\\\b(?:'", para: "new RegExp('\\\\b(?:'" },
  { nome: "mapa: a versão compacta deixa seta para um nó que saiu", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "  return montar(c.setas.filter(s => ficaram.has(s[0]) && ficaram.has(s[1])));", para: "  return montar(c.setas);" },
  { nome: "mapa: a negação das origens atravessa \"só\" e \"mas\"", fonte: "js/mapa-saber.js", testes: ['docs/testes/planta-mapa-padrao.test.mjs', 'docs/testes/planta-mapa-saber.test.mjs'],
    de: "var FIM_DA_ORACAO = /[,;.!?\\n]|\\b(?:mas|so|porem)\\b/;", para: "var FIM_DA_ORACAO = /[,;.!?\\n]/;" },
  { nome: "mapa: a negação depois da origem (\"Pelo Instagram não\") deixa de valer", fonte: "js/mapa-saber.js", testes: ['docs/testes/planta-mapa-saber.test.mjs'],
    de: "  var NEGACAO_DEPOIS = /^ *(?:(?!(?:e|ou) )\\w+ +){0,2}(?:nao|nunca)\\b/;", para: "  var NEGACAO_DEPOIS = /^$^/;" },
  { nome: "mapa: o \"e\" deixa a negação da oração seguinte apagar a origem (\"indicação e não pelo Google\")", fonte: "js/mapa-saber.js", testes: ['docs/testes/planta-mapa-saber.test.mjs'],
    de: "(?:(?!(?:e|ou) )\\w+ +){0,2}", para: "(?:\\w+ +){0,2}" },
  { nome: "mapa: o servidor deixa de ler as origens do módulo comum (o esboço e o padrão divergem)", fonte: "api/_vendas/mapa-padrao.mjs", testes: ['docs/testes/planta-mapa-saber.test.mjs'],
    de: "    saber.origens = S.origensDoCaso(s.como_chegam, R.SUGESTOES);", para: "    saber.origens = S.origensDoCaso(s.como_chegam, R.SUGESTOES).slice(0, 1);" },
  { nome: "mapa: o \"hoje\" deixa de rodar as travas do Zero", fonte: "api/_vendas/planta-textos.mjs", testes: ['docs/testes/planta-mapa-hoje.test.mjs'],
    de: "if (travas) for (const trava of TRAVAS) if (!((primeiraPessoa || hoje)", para: "if (travas && !hoje) for (const trava of TRAVAS) if (!((primeiraPessoa || hoje)" },
  { nome: "mapa: os textos do v3 pulam a camada de texto", fonte: "api/_vendas/planta-esquema.mjs", testes: ['docs/testes/planta-mapa-esquema.test.mjs'],
    de: "      const r = textoDoPlanoPermitido(c.obj[c.chave], {", para: "      if (qual.v === 'v3') continue;\n      const r = textoDoPlanoPermitido(c.obj[c.chave], {" },
  { nome: "mapa: o v3 sem a conferência do redigir", fonte: "api/_vendas/planta-esquema.mjs", testes: ['docs/testes/planta-mapa-esquema.test.mjs'],
    de: "if (D.redigir && redigir(c.obj[c.chave]) !== c.obj[c.chave])", para: "if (false)" },
  { nome: "mapa: o v2 do modelo é aceito (versoes ignorado)", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "cidade: cidadeValida(ctx.cidade), versoes: ['v3'] });", para: "cidade: cidadeValida(ctx.cidade) });" },
  { nome: "mapa: \"ajustado\" sem um v3 anterior é aceito", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "if (v.ok && v.plano.nos.some(n => n.papel === 'ajustado') && !ehV3(briefing.planta && briefing.planta.plano)) {", para: "if (false) {" },
  { nome: "mapa: sem o teto de bytes do registro", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "  return Number.isFinite(n) && n <= max;", para: "  return true;" },
  { nome: "mapa: a versão compacta corta nós (o ajuste perde os ids)", fonte: "api/_vendas/planta.mjs", testes: ['docs/testes/planta-mapa-ferramenta.test.mjs'],
    de: "while (JSON.stringify(c).length > COMPACTO_MAX && c.setas.length) c = montar(c.setas.slice(0, -1));", para: "if (JSON.stringify(c).length > COMPACTO_MAX) nos.length = 1;" },
  { nome: "mapa: o padrão só pelo nicho (oQueSeSabe ignorado)", fonte: "api/_vendas/mapa-padrao.mjs", testes: ['docs/testes/planta-mapa-padrao.test.mjs'],
    de: "  const saber = { origens: [], trava: null, travaRotulo: '' };\n  try {", para: "  const saber = { origens: [], trava: null, travaRotulo: '' };\n  return saber;\n  try {" },
  { nome: "mapa: a tela aceita a versão que não conhece (baixa os módulos e segura o valor)", fonte: "js/orcamento-planta.js", testes: ['docs/testes/planta-ligacao.test.mjs'],
    de: "        if (desconhecida(p)) {", para: "        if (false) {" },
  /* ---- o radar (PR 2d-ligação): a leitura do caso ---- */
  { nome: "leitura: a evidência é aceita sem ancorar (qualquer trecho vale, inclusive o inventado)", fonte: "api/_vendas/leitura.mjs", testes: ['docs/testes/planta-leitura.test.mjs'],
    de: "if (!(anteriores[item.eixo] === k || falas.some(f => contem(f, k)))) return baixar('sem_ancora');", para: "if (false) return baixar('sem_ancora');" },
  { nome: "leitura: a âncora vale também nas falas do Zero (o modelo cita a própria fala)", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/planta-leitura-agente.test.mjs'],
    de: "mensagensDoVisitante: [...doVisitante(conversa.mensagens).map(redigir), redigir(mensagem)],", para: "mensagensDoVisitante: [...(conversa.mensagens || []).map(m => redigir(String(m.conteudo ?? ''))), redigir(mensagem)]," },
  { nome: "leitura: o eixo que perde a evidência só desce um degrau (o comentou sem citação volta a existir)", fonte: "api/_vendas/leitura.mjs", testes: ['docs/testes/planta-leitura.test.mjs'],
    de: "const baixar = motivo => ({ nivel: 'nao_falou',", para: "const baixar = motivo => ({ nivel: item.nivel === 'deixou_claro' ? 'comentou' : 'nao_falou'," },
  { nome: "leitura: o texto hostil do visitante (injeção, ofensa) vira evidência", fonte: "api/_vendas/leitura.mjs", testes: ['docs/testes/planta-leitura.test.mjs'],
    de: "const hostil = t => { try { return pareceInjecao(t) || HOSTIL.test(paraBusca(t)); } catch { return true; } };", para: "const hostil = t => false;" },
  { nome: "leitura: a âncora aceita pedaço de palavra", fonte: "api/_vendas/leitura.mjs", testes: ['docs/testes/planta-leitura.test.mjs'],
    de: "if (!(antes && PARTE_DE_PALAVRA.test(antes)) && !(depois && PARTE_DE_PALAVRA.test(depois))) return true;", para: "return true;" },
  { nome: "leitura: no turno da planta a leitura de uma 2ª volta em diante é aceita (gasta uma das 4 rodadas)", fonte: "api/_vendas/agente.mjs", testes: ['docs/testes/planta-leitura-agente.test.mjs'],
    de: "if (prefixoUsado && !desenho.gravou && i > 0) saida =", para: "if (false) saida =" },
  { nome: "leitura: o estado devolve a evidência de um eixo que a pessoa não falou", fonte: "api/_vendas/leitura.mjs", testes: ['docs/testes/planta-leitura.test.mjs'],
    de: "const r = e.nivel === 'nao_falou' || e.evidencia === undefined ? null :", para: "const r = e.evidencia === undefined ? null :" },
  /* ---- o modelo reserva na queda (auto-reparo, 15/11) ---- */
  { nome: 'reserva: o tempo esgotado também chama o reserva (dobra a espera)', fonte: 'api/_ia/anthropic.mjs', testes: ['docs/testes/ia-reserva.test.mjs'],
    de: '&& !(e instanceof Anthropic.APIConnectionTimeoutError));', para: ');' + ' /* sabotado */' },
  { nome: 'reserva: o erro do reserva troca o da queda (um 4xx esconde o provedor fora do ar)', fonte: 'api/_ia/anthropic.mjs', testes: ['docs/testes/ia-reserva.test.mjs'],
    de: 'const erro = erroIA(e, cfg, tentativas);', para: 'const erro = erroIA(e2, cfg, tentativas);' },
  { nome: 'reserva: sem o orçamento de tempo (a resposta passa de 2 min)', fonte: 'api/_ia/anthropic.mjs', testes: ['docs/testes/ia-reserva.test.mjs'],
    de: '|| agora() - inicio > RESERVA_SO_ATE_MS)', para: '|| agora() - inicio > Infinity)' },
  { nome: 'reserva: o custo pela tabela do principal (sufixo de data vira o mais caro)', fonte: 'api/_ia/anthropic.mjs', testes: ['docs/testes/ia-reserva.test.mjs'],
    de: "modelo.startsWith(feito.model + '-') ? feito.model : modelo", para: "modelo.startsWith(cfg.modelo + '-') ? cfg.modelo : modelo" },
  /* ---- a confirmação da entrada por e-mail (decisões do dono, 14 e 15/11/2026): uma vez só, só a entrada, nunca derruba o pagamento ---- */
  { nome: 'confirmação: a reserva não apaga o e-mail de quem pagou', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: 'set confirmacao_email_em = now(), pagador_email = null', para: 'set confirmacao_email_em = now()' },
  { nome: 'confirmação: a reserva vale também para o restante (saldo)', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "where t.status = 'aprovada' and pg.parcela = 'sinal' and", para: "where t.status = 'aprovada' and" },
  { nome: 'confirmação: a reserva vale para a entrada estornada antes do envio', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "where t.status = 'aprovada' and pg.parcela = 'sinal' and pg.status = 'pago' and", para: "where t.status in ('aprovada', 'estornada') and pg.parcela = 'sinal' and" },
  { nome: 'confirmação: a varredura manda confirmação atrasada (sem a janela de 48 h)', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "      and t.aprovada_em > now() - interval '48 hours'\n", para: '' },
  { nome: 'confirmação: a retenção deixa o e-mail do pagador para sempre', arquivo: '20261209120000_origem_sai_na_retencao.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: 'where t.pagador_email is not null and t.created_at < now() - make_interval(days => v_dias_pagos);', para: 'where false;' },
  { nome: 'confirmação: o anon executa a reserva', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    acrescentar: '\ngrant usage on schema app to anon;\ngrant execute on function app.pagamentos_reservar_confirmacao(jsonb) to anon;\n' },
  { nome: 'confirmação: o e-mail de quem paga não é guardado', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "await banco('pagamentos_guardar_pagador', { tentativa_id: t.tentativa_id, email: vp.dados.email })", para: 'await Promise.resolve({ tentativa_id: t.tentativa_id, email: vp.dados.email })' },
  { nome: 'confirmação: o HTML do e-mail sem escape', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: 'export const escaparHtml = s => String(s).replace(/[&<>"\']/g, c => ESCAPES[c]);', para: 'export const escaparHtml = s => String(s);' },
  { nome: 'confirmação: a falha da reserva derruba o aviso do Mercado Pago', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "    if (e instanceof SemOrcamento) throw e;\n    console.error('[pagamentos] confirmação da entrada: a reserva falhou:'", para: "    throw e;\n    console.error('[pagamentos] confirmação da entrada: a reserva falhou:'" },
  { nome: 'confirmação: envia sem a chave do Resend', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "      if (!ligada) return { enviado: false, motivo: 'sem chave' };\n", para: '      /* sem a trava da chave */\n' },
  { nome: 'confirmação: a reconciliação reserva sem folga no orçamento de subpedidos', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: 'const folga = Math.min(CONFIRMACOES_POR_VEZ, Math.floor((gasto.restantes() - 1 - RESERVA_DESISTENCIAS) / ((confirmacao && confirmacao.custoPorItem) || 1)));', para: 'const folga = CONFIRMACOES_POR_VEZ;' },
  /* ---- o link do pedido no e-mail da confirmação (decisão do dono, 19/11): só o hash, nunca revoga o do cliente, desfaz o que não saiu ---- */
  { nome: 'link no e-mail: troca o link que o cliente já gerou', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "  if found then return jsonb_build_object('ok', true, 'criado', false, 'motivo', 'ja_tem_link'); end if;",
    para: "  if found then delete from app.links_pedido where conversa_id = c.id and revogado_em is null; end if;" },
  { nome: 'link no e-mail: cria com a reserva antiga (sem a janela de 1 hora)', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "  if not v_desfazer and v_reservada_em <= now() - interval '1 hour' then", para: '  if false then' },
  { nome: 'link no e-mail: cria sem a reserva da confirmação (gerador de links)', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: '     and t.confirmacao_email_em is not null and pr.conversa_id is not null;', para: '     and pr.conversa_id is not null;' },
  { nome: 'link no e-mail: o banco aceita o e-mail inteiro no lugar do mascarado', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: "  if v_mascara is not null and (char_length(v_mascara) > 260 or v_mascara !~ ", para: "  if false and (char_length(v_mascara) > 260 or v_mascara !~ " },
  { nome: 'link no e-mail: desfazer apaga o link usado ou o do cliente', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: 'and pelo_email and revogado_em is null and ultimo_uso_em is null;', para: 'and revogado_em is null;' },
  { nome: 'link no e-mail: o estado não diz que o link está no e-mail', arquivo: '20261126120000_link_no_email.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: 'and revogado_em is null and valido_ate > now() and pelo_email;', para: 'and revogado_em is null and valido_ate > now() and false;' },
  { nome: 'link no e-mail: o código em claro vai ao banco', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "await banco('pagamentos_link_da_confirmacao', { tentativa_id, codigo_hash: hash, email_mascarado });", para: "await banco('pagamentos_link_da_confirmacao', { tentativa_id, codigo_hash: codigo, email_mascarado });" },
  { nome: 'link no e-mail: o Resend recusou e o link fica vivo', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "if (!r.enviado && pedido && /^http /.test(r.motivo))", para: 'if (false)' },
  { nome: 'link no e-mail: a reconciliação não conta o link no orçamento', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: 'custoPorItem: link ? CUSTO_COM_LINK : 1,', para: 'custoPorItem: 1,' },
  { nome: 'link no e-mail: o link vai também fora da produção (a prévia mandaria link da produção)', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "comLink: ambienteDe(env) === 'producao' });", para: 'comLink: true });' },
  { nome: 'link no e-mail: a página pede para gerar outro (revogaria o do e-mail)', fonte: 'js/orcamento-entrega.js', testes: ['docs/testes/orcamento-entrega.test.mjs'],
    de: "return o.noEmail ? 'email' : 'gerar';", para: "return 'gerar';" },
  { nome: 'link no e-mail: "gerar" no modo e-mail revoga com um toque (sem a confirmação)', fonte: 'js/orcamento-entrega.js', testes: ['docs/testes/orcamento-entrega.test.mjs'],
    de: "function () { return modoAtual === 'email'; }", para: 'function () { return false; }' },
  { nome: 'link no e-mail: a corrida com o link do e-mail esconde o cartão', fonte: 'js/orcamento-entrega.js', testes: ['docs/testes/orcamento-entrega.test.mjs'],
    de: 'if (r.criado) codigo = r.codigo; else jaTem = true;', para: 'if (r.criado) codigo = r.codigo;' },
  { nome: 'link no e-mail: o e-mail inteiro vai ao banco no lugar do mascarado', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "return local[0] + '***@' + dominio;", para: "return local + '@' + dominio;" },
  { nome: 'confirmação: as confirmações comem o orçamento das desistências', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: '(gasto.restantes() - 1 - RESERVA_DESISTENCIAS)', para: '(gasto.restantes() - 1)' },
  /* (revisão de segurança do #172) o e-mail por lista permitida, no banco e no JS, e a linha estruturada da falha */
  { nome: 'confirmação: a coluna do banco aceita e-mail com < e vírgula', arquivo: '20261115130000_confirmacao_entrada.sql', testes: ['docs/testes/confirmacao-banco.test.mjs'],
    de: '    and pagador_email ~ ', para: "    and pagador_email ~ '@' or pagador_email ~ " },
  { nome: 'confirmação: o JS aceita e-mail com < e vírgula', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "export const emailPermitido = e => typeof e === 'string' && e.length <= 254 && e.split('@')[0].length <= 64 && EMAIL_PERMITIDO.test(e);", para: "export const emailPermitido = e => typeof e === 'string' && e.includes('@');" },
  { nome: 'confirmação: a falha do Resend sem a linha estruturada no log', fonte: 'api/_pagamentos/confirmacao.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: 'falha: true, motivo: r.motivo,', para: 'motivo: r.motivo,' },
  /* ---- o vigia (auto-reparo, 15/11): não repetir, não marcar avisado sem e-mail, só service_role ---- */
  { nome: 'vigia: anon pode gravar o estado do vigia', arquivo: '20261115120000_vigia.sql', testes: ['docs/testes/vigia-banco.test.mjs'],
    de: 'revoke all on function app.rotinas_vigia_gravar(jsonb) from public, anon, authenticated;', para: 'grant execute on function app.rotinas_vigia_gravar(jsonb) to anon, authenticated;' },
  { nome: 'vigia: a falha que continua avisa toda hora', fonte: 'api/_vigia/decidir.mjs', testes: ['docs/testes/vigia.test.mjs'],
    de: 'agora - ms(antes.avisado_em) >= LEMBRAR_MS', para: 'agora - ms(antes.avisado_em) >= 0' },
  { nome: 'vigia: um visitante sozinho dispara o alerta da IA', fonte: 'api/_vigia/decidir.mjs', testes: ['docs/testes/vigia.test.mjs'],
    de: '&& leitura.conversas_falha_hora >= MIN_CONVERSAS_IA;', para: '&& leitura.conversas_falha_hora >= 0;' },
  { nome: 'vigia: o e-mail que não saiu fica marcado como avisado', fonte: 'api/_vigia/rondar.mjs', testes: ['docs/testes/vigia.test.mjs'],
    de: 'const gravar = itens.filter(i => enviado || !i.noEmail)', para: 'const gravar = itens.filter(i => i)' },
  { nome: 'vigia: banco fora avisa a qualquer hora', fonte: 'api/_vigia/decidir.mjs', testes: ['docs/testes/vigia.test.mjs'],
    de: 'if (!HORAS_SEM_BANCO.has(new Date(agora).getUTCHours())) return [];', para: 'if (false) return [];' },
  /* ---- a segurança dos pagamentos na entrega (decisões do dono, 19/11): reembolso bloqueia, o restante na aprovação, o ar só com ele pago, o aviso na hora ---- */
  { nome: '(a) o dono anda com a entrega bloqueada (estorno, contestação, projeto pausado)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  e := privado.entrega_do_dono_travar(p, p_passos);\n  if privado.entrega_bloqueada(e) then", para: "  e := privado.entrega_do_dono_travar(p, p_passos);\n  if false then" },
  { nome: '(a) o projeto pausado não bloqueia a entrega', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "pj.status in ('pausado', 'cancelado')", para: 'false' },
  { nome: '(a) o painel não explica o bloqueio (deixa o banco responder "o passo mudou")', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: 'const barrarBloqueada = info => (info && info.bloqueada ? json({ erro: BLOQUEADA }, 409) : null);', para: 'const barrarBloqueada = () => null;' },
  { nome: '(b) o site vai ao ar sem o restante pago', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  if not privado.parcela_quitada(e.proposta_id, 'saldo') then return jsonb_build_object('ok', false, 'motivo', 'sem_restante'); end if;\n", para: '' },
  { nome: '(b) o restante abre antes da prévia aprovada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "e.passo not in ('aprovada', 'no_ar', 'suspensa')", para: "e.passo not in ('producao', 'previa', 'ajustes', 'aprovada', 'no_ar', 'suspensa')" },
  { nome: '(c) o estorno parcial deixa a entrada como paga', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "t.status in ('estornada', 'estornada_parcial', 'contestada', 'divergente')", para: "t.status in ('estornada', 'contestada', 'divergente')" },
  { nome: '(d) o estado não reconhecido depois da aprovação não pausa nada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "      p := jsonb_set(p, '{retrato,estado}', '\"contestada\"');\n      v_virou := true;", para: '      v_virou := false;' },
  { nome: '(e) o banco não devolve o alerta do estorno', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: '  if v_evento is null then return r; end if;', para: '  return r;' },
  { nome: '(e) o serviço de pagamentos não chama o aviso ao dono', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: '    if (r && r.alerta) await avisarDono(r.alerta);\n', para: '    /* sem o aviso ao dono */\n' },
  { nome: '(e) o aviso que falha derruba o pagamento', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "    try { if (!(await avisar(alerta))) console.error('[pagamentos] o aviso ao dono não saiu:', alerta.evento); }\n    catch (e) { console.error('[pagamentos] o aviso ao dono falhou:', alerta.evento, (e && e.codigo) || 'erro'); }", para: '    await avisar(alerta);' },
  { nome: '(e) o webhook cria o serviço sem o aviso ao dono', fonte: 'api/pagamentos.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: ', avisar: alerta => avisarDonoPagamento(env, alerta) });', para: ' });' },
  /* ---- a entrada paga avisa o dono (08/12): o banco, o texto e o segundo plano ---- */
  { nome: '(entrada) o banco não devolve o alerta da entrada paga', arquivo: '20261208120000_aviso_entrada_paga.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  if r ->> 'aplicado' = 'aprovada' then", para: '  if false then' },
  { nome: '(entrada) o restante pago também é chamado de entrada', arquivo: '20261208120000_aviso_entrada_paga.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "where pg.parcela = 'sinal' and pg.gateway_ref", para: 'where pg.gateway_ref' },
  { nome: '(entrada) o texto diz "entrada" sem o banco dizer que a parcela é a entrada', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "return alerta.parcela !== 'entrada' ? null : codigo", para: 'return codigo' },
  { nome: '(entrada) a confirmação do pagamento espera o e-mail do dono mesmo com o segundo plano', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "    if (typeof segundoPlano !== 'function') return envio;", para: '    return envio;' },
  { nome: '(entrada) a rota de pagamentos do Worker não passa o ctx', fonte: 'cloudflare/rotas.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "POST: (r, e, c) => pagamentos.receber(r, e, {}, c) },", para: 'POST: pagamentos.receber },' },
  { nome: '(entrada) a consulta da página (GET) fica sem o ctx e o cliente espera o e-mail', fonte: 'cloudflare/rotas.mjs', testes: ['docs/testes/confirmacao-email.test.mjs'],
    de: "GET: (r, e, c) => vendas.atender(r, e, 'GET', undefined, c),", para: "GET: (r, e) => vendas.atender(r, e, 'GET')," },
  /* ---- as revisões do PR 196 (19/11): as travas novas do banco, a lista do dono, o aviso do restante, o assunto do e-mail e a frase da tela ---- */
  { nome: '(H) o cliente anda com a entrega bloqueada (a trava do cliente esquece o bloqueio)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  if not found then raise exception 'entrega não encontrada' using errcode = 'P0002'; end if;\n  if privado.entrega_bloqueada(e) then raise exception 'entrega bloqueada (entrada estornada, contestada ou projeto pausado)' using errcode = '55000'; end if;\n  if not e.passo = any (p_passos)",
    para: "  if not found then raise exception 'entrega não encontrada' using errcode = 'P0002'; end if;\n  if not e.passo = any (p_passos)" },
  { nome: '(H) a cobrança do restante esquece o bloqueio da entrega', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "    if privado.entrega_bloqueada(e) then raise exception 'a entrega está bloqueada", para: "    if false then raise exception 'a entrega está bloqueada" },
  { nome: '(H) o restante estornado, estornado em parte ou contestado não bloqueia a entrega', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "(pg.status in ('estornado', 'contestado') or (pg.status = 'pago' and not privado.parcela_quitada(e.proposta_id, 'saldo')))", para: 'false' },
  { nome: '(H) a fila de avisos oferece o aviso de uma entrega bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "e.org_id = v_org and e.aviso_previa_desde is not null and e.passo = 'previa' and not privado.entrega_bloqueada(e)", para: "e.org_id = v_org and e.aviso_previa_desde is not null and e.passo = 'previa'" },
  { nome: '(H) o aviso "no ar" é oferecido com a entrega concluída bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "and e.site_url is not null\n       and not privado.entrega_bloqueada(e)", para: "and e.site_url is not null" },
  { nome: '(H) a base do pagamento fica executável pelo anon (o wrapper vira enfeite)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    acrescentar: '\ngrant execute on function app.pagamentos_aplicar_base(jsonb) to anon;\n' },
  { nome: '(H) a regra do bloqueio fica executável pelo authenticated', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    acrescentar: '\ngrant execute on function privado.entrega_bloqueada(app.entregas) to authenticated;\n' },
  { nome: '(B) o pedido concluído some da lista do dono na hora (antes da passagem do site)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "\n             or (e.passo = 'concluida' and e.site_url is not null and e.concluida_em > now() - interval '30 days'))", para: ')' },
  { nome: '(B) a lista do dono guarda o pedido concluído para sempre', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "e.concluida_em > now() - interval '30 days'))", para: "e.concluida_em > now() - interval '30 years'))" },
  { nome: '(E) o restante pago com a entrega bloqueada não alerta ninguém', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "then 'restante_pago_bloqueada'", para: 'then null' },
  /* (a 2ª revisão do PR 196 tirou o rastro de dentro do "if v_evento = 'restante_pago_bloqueada'" e o pôs antes do alerta: o "não grava" é
     preso por "(R2) o rastro do restante pago bloqueado não é gravado antes do alerta"; esta prende o "UMA vez" do mesmo rastro) */
  { nome: '(E) o restante pago com a entrega bloqueada deixa um rastro a cada aviso repetido (não uma vez só)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "      perform privado.auditar_uma_vez(pg.org_id, pg.id, null, 'project.error', 'sistema', v_order, 'operacao', null, null,", para: "      perform privado.auditar_pagamento(pg.org_id, pg.id, null, 'project.error', 'sistema', v_order, 'operacao', null, null," },
  { nome: '(H) o alerta do restante estornado diz que foi a entrada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "'parcela', case when pg.parcela = 'sinal' then 'entrada' else 'restante' end", para: "'parcela', 'entrada'" },
  { nome: '(F) a leitura do cliente não diz se a parcela está quitada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "jsonb_build_object('quitada', coalesce((select privado.parcela_quitada(pg.proposta_id, pg.parcela) from app.pagamentos pg", para: "jsonb_build_object('quitada', coalesce((select true from app.pagamentos pg" },
  { nome: '(F) a leitura do cliente não diz que a entrega está bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "to_jsonb(privado.entrega_bloqueada(e))", para: "to_jsonb(false)" },
  { nome: '(F) a tela diz "Restante pago" com o restante estornado em parte ou a entrega bloqueada', fonte: 'js/orcamento-restante.js', testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "return p.quitada === false || !!(E.entrega && E.entrega.bloqueada) ? 'conferencia' : 'pago';", para: "return 'pago';" },
  { nome: '(F) a frase da prévia aprovada diz "o restante foi pago" na conferência', fonte: 'js/orcamento-previa.js', testes: ['docs/testes/orcamento-previa.test.mjs', 'docs/testes/orcamento-restante.test.mjs'],
    de: "return s === 'aberto' ? false : s === 'pago' ? true : s;", para: "return s === 'aberto' ? false : true;" },
  { nome: '(D) o assunto do alerta volta a ser cortado em 36 caracteres', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: 'const ASSUNTO_MAX = 100;', para: 'const ASSUNTO_MAX = 36;' },
  { nome: '(D) o assunto do e-mail aceita quebra de linha do texto (cabeçalho injetado)', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "texto.split(/[.\\r\\n]/)[0].trim()", para: "texto.split(/[.]/)[0]" },
  { nome: '(D) a palavra codificada do assunto passa de 75 caracteres (um bloco só)', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: 'const BYTES_POR_PALAVRA = 42;', para: 'const BYTES_POR_PALAVRA = 400;' },
  { nome: '(B) o terminal esquece de lembrar a passagem do site para a conta do cliente', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "if (it.passo === 'concluida') a.push(", para: "if (false) a.push(" },
  /* ---- a 2ª revisão do PR 196 (19/11) ---- */
  { nome: '(R2) o terminal não distingue a entrega concluída bloqueada (o site já está no ar)', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "if (it.bloqueada && it.passo === 'concluida') return [", para: 'if (false) return [' },
  { nome: '(R2) o e-mail do restante pago com a entrega bloqueada perde o texto próprio', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "if (evento === 'restante_pago_bloqueada') return", para: "if (false) return" },
  { nome: '(R2) o assunto do e-mail parte o emoji na fronteira entre palavras codificadas (fatia por unidade, não por caractere)', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: 'for (const c of assunto) {', para: "for (const c of assunto.split('')) {" },
  { nome: '(R2) o assunto corta por unidade UTF-16 (parte o emoji)', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "const letras = Array.from(texto.split(/[.\\r\\n]/)[0].trim());", para: "const letras = texto.split(/[.\\r\\n]/)[0].trim().split('');" },
  { nome: '(R2) o assunto vazio sai sem o padrão fixo', fonte: 'api/_aviso.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: 'if (!letras.length) return ASSUNTO_PADRAO;', para: '' },
  { nome: '(R2) o estorno parcial do restante sozinho (quitada=false) não vira conferência na tela', fonte: 'js/orcamento-restante.js', testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "return p.quitada === false || !!(E.entrega && E.entrega.bloqueada) ? 'conferencia' : 'pago';", para: "return !!(E.entrega && E.entrega.bloqueada) ? 'conferencia' : 'pago';" },
  { nome: '(R2) o restante aberto com a entrega bloqueada chama o Pix na tela', fonte: 'js/orcamento-restante.js', testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "E.entrega.bloqueada && E.entrega.passo === 'aprovada' ? 'conferencia' : 'aberto'", para: "false ? 'conferencia' : 'aberto'" },
  { nome: '(R2) o 55000 da entrega bloqueada volta ao cliente como erro genérico', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "if (e && e.codigo === '55000' && /bloqueada/.test(m)) throw", para: "if (false) throw" },
  { nome: '(R2) o restante pago conclui a entrega bloqueada (concluir_entrega esquece o bloqueio)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  if privado.entrega_bloqueada(e) then\n    select * into pg from app.pagamentos where proposta_id = p_proposta", para: "  if false then\n    select * into pg from app.pagamentos where proposta_id = p_proposta" },
  { nome: '(R2) a leitura do cliente conclui a entrega bloqueada (concluir_pendente esquece o bloqueio)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "e.passo in ('no_ar', 'suspensa') and not privado.entrega_bloqueada(e)", para: "e.passo in ('no_ar', 'suspensa')" },
  { nome: '(R2) o gatilho do saldo grava um segundo rastro com a entrega bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "       and not (v_tem and privado.entrega_bloqueada(e)) then", para: "       then" },
  { nome: '(R2) a lista do dono ordena só por criação (o corte de 100 tira pedido em andamento)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "order by (e.passo in ('concluida', 'encerrada') and not e.religar_pendente), e.created_at, e.id limit 100", para: "order by e.created_at limit 100" },
  { nome: '(R2) o rastro do restante pago bloqueado não é gravado antes do alerta', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "    if pg.gateway_ref is not distinct from v_order and r ->> 'aplicado' = 'aprovada' and pg.parcela = 'saldo'\n       and exists (select 1 from app.entregas e where e.proposta_id = pg.proposta_id and privado.entrega_bloqueada(e)) then", para: '    if false then' },
  /* ---- as decisões do dono de 20/11: o prazo para na aprovação (A), o material da entrega bloqueada fica 60 dias (G), a contestação revertida (C) ---- */
  { nome: '(A) a aprovação da prévia fecha a pausa e o prazo volta a correr', fonte: 'api/_vendas/fluxo-previa.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: 'const prazo = abrirPausa(e.prazo, isoNoFuso(agora));', para: 'const prazo = fecharPausa(e.prazo, isoNoFuso(agora));' },
  { nome: '(A) o banco apaga o "ate": null da pausa aberta ao aprovar (jsonb_strip_nulls)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "prazo = prazo || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p -> 'prazo') as t(k, v) where k in ('conta_desde', 'pausas')), updated_at = now() where id = e.id;\n  perform privado.evento(e.org_id, e.conversa_id, 'previa_aprovada');",
    para: "prazo = prazo || jsonb_strip_nulls(jsonb_build_object('conta_desde', p -> 'prazo' -> 'conta_desde', 'pausas', p -> 'prazo' -> 'pausas')), updated_at = now() where id = e.id;\n  perform privado.evento(e.org_id, e.conversa_id, 'previa_aprovada');" },
  { nome: '(A) a rotina diária volta a alarmar o prazo vencido de quem já aprovou', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/alarmes.test.mjs'],
    de: "else if (it.passo === 'producao' || it.passo === 'ajustes') {", para: "else if (it.passo === 'producao' || it.passo === 'ajustes' || it.passo === 'aprovada') {" },
  { nome: '(A) o "no ar" volta a recusar por prazo vencido depois da aprovação', fonte: 'api/_entrega/painel-entrega.mjs', testes: ['docs/testes/previa-painel.test.mjs'],
    de: "      /* (20/11, dono) sem conta de prazo aqui:", para: "      { const atrasoSite = barrarPeloPrazo(info, t.agora, 'publicar o site'); if (atrasoSite) return atrasoSite; }\n      /* (20/11, dono) sem conta de prazo aqui:" },
  { nome: '(A) o terminal volta a mandar devolver a entrada de quem já aprovou', fonte: 'scripts/entregas-lib.mjs', testes: ['docs/testes/entregas-dono-previa.test.mjs'],
    de: "if ((it.passo === 'producao' || it.passo === 'ajustes') && it.prazo && Number.isInteger(it.prazo_dias)) {", para: "if ((it.passo === 'producao' || it.passo === 'ajustes' || it.passo === 'aprovada') && it.prazo && Number.isInteger(it.prazo_dias)) {" },
  { nome: '(A) /condicoes perde a frase de que o prazo para na aprovação da prévia', fonte: 'condicoes.html', testes: ['docs/testes/textos-d4.test.mjs'],
    de: ' Ele para de vez quando você aprova a prévia: depois disso, o site vai ao ar assim que o restante for pago.', para: ' (o prazo segue correndo).' },
  { nome: '(A) o contrato perde a frase de que o prazo para na aprovação da prévia', fonte: 'api/_vendas/escopo.mjs', testes: ['docs/testes/textos-d4.test.mjs'],
    de: ' Ele para de vez quando você aprova a prévia: depois disso, o site vai ao ar assim que o restante for pago.', para: ' (o prazo segue correndo).' },
  { nome: '(G) o material de entrega bloqueada nunca é apagado (a guarda de 60 dias esquecida)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "or privado.material_bloqueado_vencido(e)\n  end, false);", para: "or false\n  end, false);" },
  { nome: '(G) o material de entrega bloqueada é apagado antes dos 60 dias (30)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "(privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 60 <= (now() at time zone 'America/Campo_Grande')::date, false);", para: "(privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 30 <= (now() at time zone 'America/Campo_Grande')::date, false);" },
  { nome: '(G) o bloqueio só conta o projeto pausado (esquece o estorno e a contestação)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "       where pg.proposta_id = e.proposta_id and t.status in ('estornada', 'estornada_parcial', 'contestada', 'divergente')\n      union all", para: "       where pg.proposta_id = e.proposta_id and false\n      union all" },
  { nome: '(G) a rotina não avisa o dono na última semana da guarda', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "    and (privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 53 <= (now() at time zone 'America/Campo_Grande')::date", para: "    and false" },
  { nome: '(G) a conferência do dia não grava o alerta do material da entrega bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "  if v_bloq > 0 then", para: "  if false then" },
  { nome: '(G) a contagem da rotina esquece o material da entrega bloqueada', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "if (it.material_bloqueado_apagar === true) r.material_bloqueado++;", para: "/* (sem a contagem) */" },
  { nome: '(G) /privacidade perde a regra dos 60 dias', fonte: 'privacidade.html', testes: ['docs/testes/privacidade-material.test.mjs'],
    de: 'o material fica guardado por 60 dias e depois é apagado', para: 'o material é apagado no dia seguinte' },
  /* ---- a assinatura de e-mail (03/12) ---- */
  { nome: '(assinatura) /privacidade volta a dizer, com outra redação, que o e-mail conta de onde veio o contato', fonte: 'privacidade.html', testes: ['docs/testes/privacidade-prazos.test.mjs'],
    de: 'Os dados não são vendidos nem alugados.', para: 'O e-mail também informa de onde veio o contato. Os dados não são vendidos nem alugados.' },
  { nome: '(assinatura) /privacidade deixa de dizer que a logo não serve para saber se o e-mail foi aberto', fonte: 'privacidade.html', testes: ['docs/testes/privacidade-prazos.test.mjs'],
    de: 'e a Beyon Zero não as usa para saber se o', para: 'e a Beyon Zero as usa para saber se o' },
  { nome: '(assinatura) o atalho do alto de /privacidade leva à seção errada', fonte: 'privacidade.html', testes: ['docs/testes/privacidade-prazos.test.mjs'],
    de: 'href="#quando-procuramos"', para: 'href="#orcamento"' },
  { nome: '(assinatura) a logo escura sai sem a liberação para ser carregada de fora', fonte: '_headers', testes: ['docs/testes/cabecalhos.test.mjs'],
    de: '/assinatura/beyon-zero-escura.png', para: '/assinatura/beyon-zero-escur.png' },
  { nome: '(assinatura) a montagem publica qualquer arquivo posto na pasta assinatura/', fonte: 'cloudflare/montar-publico.mjs', testes: ['docs/testes/publico.test.mjs'],
    de: '/^assinatura\\/beyon-zero-(escura|clara)\\.png$/, ', para: '/^assinatura\\//, ' },
  { nome: '(C) a contestação revertida com projeto destrava sozinha (o pausado volta sem a mão)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "  r := app.pagamentos_aplicar_base(p);\n", para: "  r := app.pagamentos_aplicar_base(p);\n  if r ->> 'aplicado' = 'contestada_revertida' then update app.projetos set status = 'em_producao' where status = 'pausado' and id = (select pr.projeto_id from app.tentativas_pagamento t2 join app.pagamentos p2 on p2.id = t2.pagamento_id join app.propostas pr on pr.id = p2.proposta_id where t2.provedor = v_prov and t2.provedor_order_id = v_order); end if;\n" },
  /* ---- as revisões de 20/11: fronteira de 1 dia, a marca do estado (S1), o QR (S2), os passos (T1), o site parado (T2) ---- */
  { nome: '(G) a guarda passa a ser de 61 dias (fronteira do apagamento)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "(privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 60 <= (now() at time zone 'America/Campo_Grande')::date, false);", para: "(privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 61 <= (now() at time zone 'America/Campo_Grande')::date, false);" },
  { nome: '(G) o aviso ao dono começa no dia 54 e não no 53 (fronteira do aviso)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "    and (privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 53 <= (now() at time zone 'America/Campo_Grande')::date", para: "    and (privado.entrega_bloqueada_desde(e) at time zone 'America/Campo_Grande')::date + 54 <= (now() at time zone 'America/Campo_Grande')::date" },
  { nome: '(S1) a marca do estado volta a andar a cada UPDATE (a consulta da reconciliação reinicia os 60 dias)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "  else\n    new.status_em := coalesce(old.status_em, old.updated_at);", para: "  else\n    new.status_em := now();" },
  { nome: '(S1) o "desde" volta a ler o updated_at da tentativa', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: 'select coalesce(t.status_em, t.updated_at) as quando', para: 'select t.updated_at as quando' },
  { nome: '(S2) a tela volta a mostrar o QR do Pix com a entrega bloqueada', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "'pix_qr', case when t.status = 'aguardando' and not v_bloq then t.pix_qr end,", para: "'pix_qr', case when t.status = 'aguardando' then t.pix_qr end," },
  { nome: '(S2) o banco esquece de mandar cancelar o Pix do restante quando a entrada cai', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "if v_evento in ('estorno', 'estorno_parcial', 'contestacao') and pg.parcela = 'sinal' then", para: "if false then" },
  { nome: '(S2) o servidor não cancela no provedor a order do restante que o banco listou', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: 'if (r && Array.isArray(r.cancelar_restante)) await cancelarPixDoRestante(r.cancelar_restante);', para: '/* (sem cancelar) */' },
  { nome: '(T1) o aviso dos 60 dias esquece os passos prévia, suspensa e concluída', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: "or (x.passo in ('previa', 'suspensa', 'concluida') and privado.material_bloqueado_aviso(x))", para: "or (false and privado.material_bloqueado_aviso(x))" },
  { nome: '(T2) a rotina esquece de contar o site parado com o restante pago', fonte: 'api/_entrega/alarmes.mjs', testes: ['docs/testes/site-parado.test.mjs'],
    de: 'diasCorridosDesde(it.restante_pago_em, agora) > LIMITES.site_parado_dias) r.site_parado++;', para: 'diasCorridosDesde(it.restante_pago_em, agora) > 9999) r.site_parado++;' },
  { nome: '(T2) o banco não grava o alerta do site parado', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/site-parado.test.mjs'],
    de: '  if v_site > 0 then', para: '  if false then' },
  /* ---- a re-revisão de 20/11: o preenchimento da marca, o orçamento do cancelamento, a tentativa criada, o conflito e a tela sem QR ---- */
  { nome: '(S1) a linha sem marca volta a tomar o updated_at DE AGORA (sem a autocura da marca)', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: 'new.status_em := coalesce(old.status_em, old.updated_at);', para: 'new.status_em := old.status_em;' },
  { nome: '(S1) a migration esquece de preencher a marca das linhas que já existem (pagamentos)', fonte: 'supabase/migrations/20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/material-bloqueada.test.mjs'],
    de: 'update app.pagamentos set status_em = updated_at where status_em is null;', para: '-- (sem preencher)' },
  { nome: '(S2) o cancelarOrdem da reconciliação deixa de ser contado no orçamento de subpedidos', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "cancelarOrdem: typeof mp.cancelarOrdem === 'function' ? gasto.contar(mp.cancelarOrdem) : undefined", para: 'cancelarOrdem: mp.cancelarOrdem' },
  { nome: '(S2) a tentativa criada (já com order) fica de fora da lista de cancelamento do restante', arquivo: '20261119120000_seguranca_pagamentos.sql', testes: ['docs/testes/seguranca-pagamentos-banco.test.mjs'],
    de: "t3.status in ('criada', 'aguardando', 'requer_acao', 'processando')", para: "t3.status in ('aguardando', 'requer_acao', 'processando')" },
  { nome: '(S2) o conflito ao cancelar o Pix do restante não reconsulta a order (o pagamento do mesmo instante passa sem o banco ver)', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/seguranca-pagamentos.test.mjs'],
    de: "if (e instanceof ErroProvedor && e.tipo === 'conflito') {", para: 'if (false) {' },
  { nome: '(S2) a tela volta a desenhar o painel do Pix (com relógio e código vazios) quando o servidor não manda o QR', fonte: 'js/orcamento-pagamento.js', testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: "var pixAberto = !!(t && t.status === 'aguardando' && t.metodo === 'pix' && !pixSemCodigo);", para: "var pixAberto = !!(t && t.status === 'aguardando' && t.metodo === 'pix');" },
  { nome: '(S2) a tela sem QR não diz que a Beyon está conferindo o pagamento', fonte: 'js/orcamento-pagamento.js', testes: ['docs/testes/orcamento-restante.test.mjs'],
    de: 'else if (pixSemCodigo) st.textContent = CONFERINDO;', para: '/* (sem a frase) */' },
  /* ---- a desistência pelo cliente em 7 dias (20/11): a janela, o restante, o site no ar, o estorno único, o valor e o encerramento ---- */
  { nome: '(D1) a janela da desistência passa de 7 dias (30 dias valem)', arquivo: '20261120120000_desistencia_cliente.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: "select interval '7 days 3 hours'", para: "select interval '30 days'" },
  { nome: '(D1) a janela da desistência conta da marca MAIS NOVA e não da mais antiga', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: 'select least(pr.respondida_em, pg.pago_em) into v_base', para: 'select greatest(pr.respondida_em, pg.pago_em) into v_base' },
  { nome: '(D1) a janela da desistência não olha o relógio (o prazo nunca vence)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: 'if v_base is null or now() > v_base + privado.desistencia_prazo() then return', para: 'if v_base is null then return' },
  { nome: '(D2) o restante PAGO não impede a desistência (a entrada seria devolvida com o site pronto e pago)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: "status in ('pago', 'contestado', 'estornado')) then return 'restante'", para: "status in ('contestado')) then return 'restante'" },
  { nome: '(D2) o site no ar ou suspenso não impede a desistência', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: "array['material', 'producao', 'previa', 'ajustes', 'aprovada']) then return 'passo'", para: "array['material', 'producao', 'previa', 'ajustes', 'aprovada', 'no_ar', 'suspensa', 'concluida']) then return 'passo'" },
  { nome: '(D2) a entrega bloqueada não impede a desistência', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "elsif privado.entrega_bloqueada(e) then return 'bloqueada';", para: "elsif false then return 'bloqueada';" },
  { nome: '(D3) a trava do duplo clique some (a segunda chamada também libera o estorno)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: "if d.iniciada_em is not null and now() - d.iniciada_em < privado.desistencia_trava() then return jsonb_build_object('ok', false, 'motivo', 'em_andamento'); end if;", para: '' },
  { nome: '(D3) o banco aceita duas desistências do mesmo pedido', arquivo: '20261120120000_desistencia_cliente.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: '  unique (proposta_id),\n', para: '' },
  { nome: '(D3) a chave de idempotência do estorno deixa de ser fixa por tentativa', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "await mp.reembolsarOrdem(prep.order_id, 'dsc-' + prep.tentativa_id);", para: "await mp.reembolsarOrdem(prep.order_id, 'dsc-' + prep.tentativa_id + '-' + Date.now() + Math.random());" },
  { nome: '(D4) o servidor estorna sem conferir a order (conta, valor, referência, estado aprovada)', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (antes !== 'ok' && antes !== 'estornada') return falhar(prep, 'order_' + antes);", para: "if (antes !== 'ok' && antes !== 'estornada') { /* (sem a conferência) */ }" },
  { nome: '(D4) a conta do Mercado Pago da order não é conferida antes de estornar', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (r.user_id !== String(cfg.contaEsperada)) return 'conta';", para: '/* sabotagem D4 conta */' },
  { nome: '(D4) o valor da order não é conferido contra a entrada guardada no banco', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (centavos(r.total_amount) !== valor || centavos(r.pagamento.amount) !== valor) return 'valor';", para: '/* sabotagem D4 valor */' },
  { nome: '(D5) falhou no provedor e o pedido é encerrado mesmo assim', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: 'async function falhar(prep, motivo) {', para: "async function falhar(prep, motivo) {\n    await banco('vendas_encerrar', { org_slug: ORG, codigo: prep.codigo, motivo: 'desistencia' });" },
  { nome: '(D5) o estorno da desistência avisa o dono como "estorno" (confundível com contestação)', arquivo: '20261120120000_desistencia_cliente.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "r := jsonb_set(r, '{alerta,evento}', '\"desistencia\"');", para: 'null;' },
  { nome: '(D6) a rota estorna sem o "confirmo" do segundo clique', fonte: 'api/_vendas/fluxo.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "exigir(corpo?.confirmo === true, 400, 'Confirme o cancelamento para continuar.');", para: '/* sabotagem D6 confirmo */' },
  { nome: '(D6) a tela mostra a opção de desistir sempre que o servidor manda qualquer valor (não só true)', fonte: 'js/orcamento-desistencia.js', testes: ['docs/testes/orcamento-desistencia.test.mjs'],
    de: 'e.pode_desistir !== true) return false;', para: 'e.pode_desistir === false) return false;' },
  { nome: '(D6) o painel chama o servidor mais de uma vez com toques repetidos', fonte: 'js/orcamento-desistencia.js', testes: ['docs/testes/orcamento-desistencia.test.mjs'],
    de: '      if (ocupado) return;\n      ocupado = true;', para: '      ocupado = true;' },
  { nome: '(D6) o botão que devolve já está na tela principal (o painel nasce aberto)', fonte: 'js/orcamento-desistencia.js', testes: ['docs/testes/orcamento-desistencia.test.mjs'],
    de: '        raiz.insertBefore(link, raiz.children[0] || null);', para: '        raiz.insertBefore(link, raiz.children[0] || null); abrir();' },
  /* ---- as correções das revisões da desistência (20/11): o prazo na retomada, o restante antes de estornar, o estorno incerto, o que fica pela metade ---- */
  { nome: '(D7) a retomada de uma desistência que falhou ignora o prazo (40 dias depois ainda estorna)', arquivo: '20261207120000_encerrar_por_restante.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: 'if d.falhas >= 3 or now() > d.pedida_em + privado.desistencia_retomada() then', para: 'if false then' },
  /* ---- a devolução que não saiu não trava o pedido (09/12) ---- */
  { nome: '(parada) o dono desfaz sem olhar o que o Mercado Pago mostra', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (visto !== 'ok') return { ok: false,", para: "if (visto === 'nunca') return { ok: false," },
  { nome: '(parada) o dono desfaz por cima de uma tentativa nova do cliente (a versão não é conferida)', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: " or d.tentativas is distinct from (p ->> 'tentativas')::integer then", para: ' then' },
  { nome: '(parada) o dono desfaz com um pedido de devolução enviado e sem confirmação', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "if d.envios > 0 and now()", para: "if false and now()" },
  { nome: '(parada) a retomada esgotada volta a dizer que o prazo passou', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "if r ->> 'motivo' = 'prazo' then", para: 'if false then' },
  { nome: '(parada) o dono desfaz um pedido já encerrado', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "if e.passo = 'encerrada' then return", para: 'if false then return' },
  { nome: '(parada) o banco desfaz com a entrada já estornada', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "if not privado.sinal_pago(e.proposta_id) then", para: 'if false then' },
  { nome: '(parada) o link volta com a devolução enviada e sem resposta', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "and (d.falhas > 0 or d.envios = 0)", para: '' },
  { nome: '(parada) a devolução feita à mão depois de 3 dias fica presa para sempre', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "and pg.parcela = 'sinal' and pg.status = 'estornado')", para: "and false)" },
  { nome: '(parada) o link some depois da falha', arquivo: '20261210120000_desistencia_parada.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "r := jsonb_set(r, '{entrega,pode_desistir}', 'true'::jsonb);", para: 'null;' },
  { nome: '(parada) o reembolso manual volta a usar chave própria numa order com desistência', fonte: 'api/_pagamentos/servico.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "d.achou ? 'dsc-' + d.tentativa_id : 'rf-' + orderId", para: "'rf-' + orderId" },
  { nome: '(D7) o restante pago no mesmo instante não impede o estorno da entrada (a conferência de antes some)', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: 'if (preso) return falhar(prep, preso);', para: '/* sabotagem D7 restante */' },
  { nome: '(D7) o erro de tempo no POST do estorno vira falha sem reconsultar a order (a devolução que saiu é dada como não feita)', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: 'if (!INCERTOS.has(e.tipo)) {', para: 'if (true) {' },
  { nome: '(D7) a reconciliação estorna ou encerra desistência cuja order ainda está aprovada (deixa de conferir)', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (order.falhou || conferir(order, prep) !== 'estornada') { await marcar(prep, 'liberada'); continue; }", para: '/* sabotagem D7 reconciliacao */' },
  { nome: '(D7) com a desistência pedida o banco ainda abre cobrança nova do restante', arquivo: '20261120120000_desistencia_cliente.sql', testes: ['docs/testes/desistencia-banco.test.mjs', 'docs/testes/desistencia.test.mjs'],
    de: "raise exception 'a entrega está bloqueada: a desistência do cliente está em andamento' using errcode = '55000';", para: 'null;' },
  { nome: '(D7) order "estornada" com estorno de OUTRO valor na lista conta como devolvida', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (r.estado === 'estornada') return !r.reembolsado || centavos(r.reembolsado) === valor ? 'estornada' : 'estado';", para: "if (r.estado === 'estornada') return 'estornada';" },
  { nome: '(D8) o encerramento que perde a corrida dispara o alerta de "não encerrou"', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (e && e.codigo === '55000') {", para: 'if (false) {' },
  { nome: '(D8) a tentativa do restante recém-criada (sem order) não impede o estorno da entrada', fonte: 'api/_pagamentos/desistencia.mjs', testes: ['docs/testes/desistencia.test.mjs'],
    de: "if (antes.criando) return 'restante_criando';", para: '/* sabotagem D8 criando */' },
  { nome: '(D8) a cobrança do restante envolta não confere o dono da conversa antes de olhar a desistência', arquivo: '20261120120000_desistencia_cliente.sql', testes: ['docs/testes/desistencia-banco.test.mjs'],
    de: "perform privado.conversa_do((p ->> 'conversa_id')::uuid, (p ->> 'visitante_id')::uuid);\n  if exists (select 1 from app.desistencias d", para: 'if exists (select 1 from app.desistencias d' },
  { nome: '(mapa vivo 1b) a anotação sem a conferência de fidelidade (nome e número que ela não digitou passam)', fonte: 'api/_vendas/reacao.mjs', testes: ['docs/testes/reacao.test.mjs'],
    de: "if (!fielAoTexto(a, texto)) return { anotacao: null, motivo: 'fidelidade' };", para: '/* sabotagem: sem fidelidade */' },
  { nome: '(mapa vivo 1b) a anotação sem a trava de preço e promessa', fonte: 'api/_vendas/reacao.mjs', testes: ['docs/testes/reacao.test.mjs'],
    de: "if (semPrecoNoTexto(a) !== a.normalize('NFKC') || PROMESSA.test(a) || OFERTA.test(a)) return { anotacao: null, motivo: 'trava' };", para: '/* sabotagem: sem trava */' },
  { nome: '(mapa vivo 1b, tela) desligada, a página ainda chama reagir (LGPD)', fonte: 'js/orcamento-anotacao.js', testes: ['docs/testes/orcamento-anotacao.test.mjs'],
    de: "if (!st.caixa || desligada() || st.pensando || st.modo === 'desligada' ||", para: 'if (!st.caixa || st.pensando ||' },
  { nome: '(mapa vivo 1b, tela) resposta velha (seq menor) troca a linha', fonte: 'js/orcamento-anotacao.js', testes: ['docs/testes/orcamento-anotacao.test.mjs'],
    de: 'mensagem !== st.mensagem || seq < st.respondido) return;', para: 'mensagem !== st.mensagem) return;' },
];

/* MUTACAO_FATIA=i/N (CI em paralelo): a rodada de N máquinas, cada uma com a sua fatia. A fatia i fica com as sabotagens de
   índice i-1, i-1+N, i-1+2N… da lista (revezamento: as do mesmo assunto, que custam parecido, se espalham entre as fatias).
   Cada sabotagem cai em exatamente UMA fatia (provado em mutacao.test.mjs). Texto que não é "i/N" com 1 <= i <= N é ERRO:
   uma variável mal escrita não pode virar "rodou nada" nem "rodou tudo" em silêncio */
const MAX_FATIAS = 100;
export function lerFatia(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return { fatia: null, erro: null };
  const m = /^(\d+)\/(\d+)$/.exec(t);
  const i = m ? Number(m[1]) : 0;
  const n = m ? Number(m[2]) : 0;
  if (!m || i < 1 || n < 1 || i > n || n > MAX_FATIAS) return { fatia: null, erro: 'MUTACAO_FATIA "' + texto + '" inválida (esperado i/N, com 1 <= i <= N <= ' + MAX_FATIAS + ')' };
  return { fatia: { i, n }, erro: null };
}
export function daFatia(sabotagens, fatia) {
  if (!fatia) return sabotagens;
  return sabotagens.filter((_, indice) => indice % fatia.n === fatia.i - 1);
}

/* as sabotagens que a rodada vai fazer: as da fatia (todas, sem fatia), e dentro delas só as do filtro (parte do nome, sem
   diferenciar maiúsculas). Filtro que não casa nenhuma devolve o erro: "0 de 0 sabotagens pegas" não prova nada. Fatia vazia
   (N maior que a lista) NÃO é erro: é só uma máquina sem o que fazer */
export function escolherSabotagens(sabotagens, filtro = '', fatia = null) {
  const f = String(filtro).toLowerCase();
  const escolhidas = daFatia(sabotagens, fatia).filter(s => s.nome.toLowerCase().includes(f));
  return { sabotagens: escolhidas, erro: f && !escolhidas.length ? 'o filtro "' + filtro + '" não casa com nenhuma sabotagem (nada foi testado)' : null };
}

/* os sinais em que o arquivo sabotado volta ao original antes de sair: Ctrl+C, o kill comum, o terminal que fecha
   (SIGHUP) e o Ctrl+Break do Windows (SIGBREAK) */
export const SINAIS_DE_SAIDA = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']);

/* o arquivo tem mudança fora do git? (null: sem git ou fora de um repositório; não dá para conferir) */
function gitLimpo(arquivo) {
  const r = spawnSync('git', ['diff', '--quiet', '--', arquivo], { cwd: RAIZ });
  if (r.error || (r.status !== 0 && r.status !== 1)) return null;
  return r.status === 0;
}

/* o que impede a partida: um arquivo "fonte" que já tem a sabotagem (sobra de uma rodada que morreu sem restaurar) ou que
   tem mudança fora do git. A cópia de segurança guardaria esse estado como o original */
export function problemasNaPartida(sabotagens, raiz = RAIZ, limpo = gitLimpo) {
  const problemas = [];
  for (const s of sabotagens.filter(x => x.fonte)) {
    const texto = fs.readFileSync(path.join(raiz, s.fonte), 'utf8').replace(/\r\n/g, '\n');
    if (texto.includes(s.para) && !texto.includes(s.de)) problemas.push(s.fonte + ' já está sabotado ("' + s.para + '"): restaure com git checkout -- ' + s.fonte);
    else if (limpo(s.fonte) === false) problemas.push(s.fonte + ' tem mudança fora do git: faça o commit (ou desfaça) antes de rodar a mutação');
  }
  return problemas;
}

/* a sabotagem acerta o código que VALE hoje? (PR 196: a migration nova recriou com create or replace várias funções de migrations
   anteriores, e 37 sabotagens continuaram mexendo na versão antiga, que já não roda; como o PR não roda a mutação, elas só ESCAPARAM
   na main). Sem rodar teste nenhum, e por isso cabe na suíte do PR: (1) o "de" existe no arquivo alvo (senão: NÃO APLICADA);
   (2) numa migration, o "de" cai no corpo de uma função que nenhuma migration mais nova recria (o rename leva o corpo junto:
   "alter function x rename to y" deixa a versão antiga viva como y); (3) o "acrescentar" que mexe no privilégio de uma função fica
   na ÚLTIMA migration que recria a função ou refaz os privilégios dela (senão a mais nova apaga o grant). Por nome de função, sem
   olhar a assinatura: hoje não há sobrecarga com o mesmo nome; se aparecer uma, a conferência acusa a mais (nunca a menos) */
/* o comentário de linha (-- até o fim) vira espaço do MESMO tamanho: as posições não mudam, mas um comentário que cita
   "create or replace function x" ou "revoke … on function x" deixa de contar como se recriasse x (revisão técnica do #213) */
const semComentarios = sql => sql.replace(/--[^\n]*/g, c => ' '.repeat(c.length));
const RE_FUNCAO = /\bcreate\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(|\balter\s+function\s+([\w.]+)\s*\([^)]*\)\s+rename\s+to\s+(\w+)/gi;
function funcoesDasMigrations(dir) {
  const arquivos = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const textos = new Map(arquivos.map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n')]));
  const codigos = new Map(arquivos.map(f => [f, semComentarios(textos.get(f))]));
  const corpos = new Map();   /* arquivo -> [{ id, ini, fim }]: onde fica o corpo ($$ … $$) de cada função criada ali */
  const vale = new Map();     /* nome -> id do corpo que vale para esse nome depois de todas as migrations */
  for (const f of arquivos) {
    const t = codigos.get(f);
    const lista = [];
    for (const m of t.matchAll(RE_FUNCAO)) {
      if (m[1]) {
        const ini = t.indexOf('$$', m.index);
        const id = f + '#' + m.index;
        lista.push({ id, ini, fim: ini < 0 ? -1 : t.indexOf('$$', ini + 2) });
        vale.set(m[1].toLowerCase(), id);
      } else {
        const velho = m[2].toLowerCase();
        const novo = velho.split('.').slice(0, -1).concat(m[3].toLowerCase()).join('.');
        if (vale.has(velho)) { vale.set(novo, vale.get(velho)); vale.delete(velho); }
      }
    }
    corpos.set(f, lista);
  }
  return { arquivos, textos, codigos, corpos, vivos: new Set(vale.values()) };
}
export function alvosVencidos(sabotagens = SABOTAGENS, dir = ORIGEM, raiz = RAIZ) {
  const { arquivos, textos, codigos, corpos, vivos } = funcoesDasMigrations(dir);
  const problemas = [];
  for (const s of sabotagens) {
    if (s.fonte) {
      if (!fs.readFileSync(path.join(raiz, s.fonte), 'utf8').replace(/\r\n/g, '\n').includes(s.de)) problemas.push('NÃO APLICADA: ' + s.nome + ' (o "de" não está em ' + s.fonte + ')');
      continue;
    }
    const t = textos.get(s.arquivo);
    if (t === undefined) { problemas.push('SEM ARQUIVO: ' + s.nome + ' (' + s.arquivo + ')'); continue; }
    if (s.acrescentar) {
      const depois = arquivos.filter(f => f > s.arquivo);
      for (const m of s.acrescentar.matchAll(/\bon\s+function\s+([\w.]+)\s*\(/gi)) {
        const nome = m[1].replace(/\./g, '\\.');
        const mexe = new RegExp('(create\\s+(or\\s+replace\\s+)?function|revoke[^;]*\\bon\\s+function)\\s+' + nome + '\\s*\\(|\'' + nome.split('\\.').pop() + '\'', 'i');
        const outra = depois.find(f => mexe.test(codigos.get(f)));
        if (outra) problemas.push('VERSÃO VELHA: ' + s.nome + ' (' + m[1] + ' é recriada ou tem os privilégios refeitos em ' + outra + ': acrescente lá)');
      }
      continue;
    }
    const i = t.indexOf(s.de);
    if (i < 0) { problemas.push('NÃO APLICADA: ' + s.nome + ' (o "de" não está em ' + s.arquivo + ')'); continue; }
    const corpo = corpos.get(s.arquivo).find(c => c.ini >= 0 && c.ini < i && i < c.fim);
    if (corpo && !vivos.has(corpo.id)) problemas.push('VERSÃO VELHA: ' + s.nome + ' (a função onde cai o "de", em ' + s.arquivo + ', foi recriada por uma migration mais nova)');
  }
  return problemas;
}

/* roda os testes de uma sabotagem (padrão); o teste do harness troca por um falso para provar o veredito sem rodar suíte */
function executarSuite(testes, dir) {
  return spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...testes], { env: { ...process.env, BZ_MIGRATIONS: dir }, encoding: 'utf8' });
}

/* devolve { codigo }: 0 só se TODAS as sabotagens da fatia foram pegas (o job do CI falha com qualquer outro código) */
export function rodar({ env = process.env, sabotagens = SABOTAGENS, executarTestes = executarSuite, log = console.log } = {}) {
  const problemas = problemasNaPartida(sabotagens);
  if (problemas.length) {
    for (const p of problemas) log('RECUSADO: ' + p);
    return { codigo: 2 };
  }
  /* o arquivo de código sabotado no lugar volta ao que era, aconteça o que acontecer */
  const restauracoes = new Map();
  const restaurar = () => { for (const [caminho, original] of restauracoes) fs.writeFileSync(caminho, original); restauracoes.clear(); };
  const aoSinal = () => { restaurar(); process.exit(130); };
  const sinais = SINAIS_DE_SAIDA.filter(s => os.constants.signals[s] !== undefined);
  process.on('exit', restaurar);
  for (const sinal of sinais) process.on(sinal, aoSinal);
  try { return rodarSabotagens({ env, sabotagens, executarTestes, log, restauracoes, restaurar }); }
  finally {
    restaurar();
    process.off('exit', restaurar);
    for (const sinal of sinais) process.off(sinal, aoSinal);
  }
}

function rodarSabotagens({ env, sabotagens, executarTestes, log, restauracoes, restaurar }) {
  let codigo = 0;
  /* MUTACAO_FATIA=i/N: só as sabotagens da fatia i de N (uma máquina do CI por fatia) */
  /* (variável definida mas VAZIA = matriz do CI que não preencheu a fatia: erro, em vez de rodar tudo numa máquina só) */
  const { fatia, erro: erroFatia } = ('MUTACAO_FATIA' in env && String(env.MUTACAO_FATIA).trim() === '')
    ? { fatia: null, erro: 'MUTACAO_FATIA está definida mas vazia (esperado i/N, ou não definir a variável)' }
    : lerFatia(env.MUTACAO_FATIA);
  if (erroFatia) { log('ERRO: ' + erroFatia); return { codigo: 1 }; }
  if (fatia) log('FATIA ' + fatia.i + '/' + fatia.n + ': ' + daFatia(sabotagens, fatia).length + ' de ' + sabotagens.length + ' sabotagens');
  /* BZ_MUTACAO_FILTRO: roda só as sabotagens cujo nome contém o texto (para conferir uma sabotagem nova sem rodar todas).
     Filtro que não casa nenhuma é ERRO, não "0 de 0" com sucesso (uma variável esquecida no ambiente parece rodada completa) */
  const filtro = env.BZ_MUTACAO_FILTRO || '';
  const { sabotagens: rodadas, erro } = escolherSabotagens(sabotagens, filtro, fatia);
  if (filtro) log('FILTRO ATIVO: "' + filtro + '" escolheu ' + rodadas.length + ' de ' + sabotagens.length + ' sabotagens');
  if (erro) { log('ERRO: ' + erro); return { codigo: 1 }; }
  let pegas = 0;
  for (const s of rodadas) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bz-mutacao-'));
    for (const f of fs.readdirSync(ORIGEM)) fs.copyFileSync(path.join(ORIGEM, f), path.join(dir, f));
    const alvo = path.join(s.fonte ? RAIZ : dir, s.fonte || s.arquivo);
    const bruto = fs.readFileSync(alvo, 'utf8');
    let sql = bruto.replace(/\r\n/g, '\n');   /* (checkout no Windows com autocrlf: o texto da sabotagem é LF) */
    if (s.acrescentar) sql += s.acrescentar;
    else { if (!sql.includes(s.de)) { log('SABOTAGEM NÃO APLICADA (texto mudou): ' + s.nome); codigo = 1; fs.rmSync(dir, { recursive: true, force: true }); continue; } sql = sql.replace(s.de, () => s.para); }
    if (s.fonte) { restauracoes.set(alvo, bruto); if (bruto.includes('\r\n')) sql = sql.replace(/\n/g, '\r\n'); }
    fs.writeFileSync(alvo, sql);
    const testes = (s.testes || ['docs/testes/banco.test.mjs']).map(t => path.join(RAIZ, t));
    /* o relatório "spec" pedido sempre: no Node 22 a saída em pipe vem em TAP, sem a linha "ℹ tests N" lida abaixo, e toda
       sabotagem saía INVÁLIDA (0 testes); no Node 23+ o spec já é o padrão (2026-11-11) */
    const r = executarTestes(testes, dir);
    const falhas = (r.stdout.match(/^✖ .+$/gm) || []).filter(l => !/failing tests/.test(l));
    /* "pegou" = um teste caiu numa ASSERÇÃO. Migration que nem carrega ou suíte que nem roda também saem com erro, mas
       não provam nada: contam como sabotagem mal feita (revisão técnica do PR 14) */
    const quebrou = /migration .* falhou|SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND/.test(r.stdout + r.stderr);
    const testesRodados = Number((r.stdout.match(/^ℹ tests (\d+)/m) || [])[1] || 0);
    restaurar();   /* (já rodou: o arquivo de código volta ao que era antes de qualquer saída abaixo) */
    if (quebrou || testesRodados === 0) { log('INVÁLIDA ' + s.nome + ' (a sabotagem quebrou a carga ou nenhum teste rodou)'); codigo = 1; fs.rmSync(dir, { recursive: true, force: true }); continue; }
    const pegou = r.status !== 0 && falhas.length > 0;
    if (pegou) pegas++;
    log((pegou ? 'PEGOU ' : 'ESCAPOU') + '  ' + s.nome + (pegou ? '  ← ' + [...new Set(falhas)].slice(0, 2).join(' | ').replace(/\s*\(\d+(\.\d+)?ms\)/g, '') : ''));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  log(pegas + ' de ' + rodadas.length + ' sabotagens pegas pelos testes');
  if (pegas < rodadas.length) codigo = 1;
  return { codigo };
}

/* só roda chamado direto (node docs/testes/mutacao.mjs); importado pelo teste, nada é sabotado */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = rodar().codigo;

