# Parte 1: primeira tela limpa (plano)

Especificação: `docs/superpowers/specs/2026-12-10-orcamento-no-chat-design.md`. TDD: cada passo começa por um teste
visto falhando. Linhas citadas são aproximadas (base 521448d9): confira antes de mudar.

## Decisões

- **Chave** `BZ_CHAT_LIMPO=ligado` (molde de `plantaLigada`, `api/_vendas/planta.mjs:21`). Desligada: tudo igual a hoje,
  byte a byte, e os testes/E2E atuais não mudam. Local: `docs/servidor.mjs` liga só com `BZ_CHAT_LIMPO_LOCAL=ligada`.
  Prévia e produção: `vars` em `wrangler.jsonc` (os dois ambientes), no mesmo PR.
- **Desenho:** o servidor manda `respostas_desenho` no `estado` (`fluxo.mjs` ~597) só com a chave e o fluxo novo.
  `Toques.atualizar` (`orcamento-toques.js:420-431`) usa isso antes de `fluxo_toques` e dispara o mesmo `bz:respostas`.
  `orcamento-nasce.js` e `orcamento-palco.js` não mudam.
- **Trava de preço:** em `mensagem` (`fluxo.mjs` ~673) a 1ª mensagem marca `fluxo_conversa: true` no briefing, sem
  `fluxo_toques`, quando: chave ligada, `canal !== 'zap'`, sem resposta tocada junto, sem mensagens anteriores, etapa em
  `ETAPAS_PACOTE`, preço aberto e nenhuma estimativa. Daí vale a regra que já existe (`agente.mjs:120-125`).
- **Tela:** `sessaoConfig` (`api/vendas.mjs:112`) devolve `chat_limpo: true` só com consultor e chave. A página recebe
  `html.is-chat-limpo` enquanto `chatLimpo && Toques.comConsultor()`; não chama `Toques.iniciar`.
- **IA falha ou limite:** "Seguir tocando nas opções" (`orcamento.js` ~502) tem de funcionar no chat limpo (hoje exige
  `Toques.ativo()`). `semConsultor` (`orcamento-toques.js:470-479`): sem ramo, recomeça do ramo; com ramo, `contar()`
  antes do resumo. Tirar a classe devolve botões, barra e radar.
- **Coluna do radar:** esconder por CSS (`css/orcamento-chat-limpo.css`, sem blur e sem inline): `#o-rde`,
  `#o-est-acoes`, `#o-est-vazio`, `#o-sugestao`, `#o-peca`, `#o-atalhos`, `.orc-etapas[data-n="1"]`. Contadores do topo
  continuam (`bz:radar`). Total, extras e "Quero" já vivem no bloco `.orc-xz` (`orcamento-extras-zero.js`).
- **Detalhes do preço:** `#o-est-mais` vai para um `<details class="orc-xz__detalhes">` ("Ver como o valor é formado")
  dentro do bloco, e volta ao lugar se o chat limpo cair. `#o-diagnostico`, quando aparecer, vai para o fim de `#o-log`.

## Passos

1. `respostasDoBriefing` em `api/_vendas/catalogo.mjs` (~178), inverso de `NOME_RAMO`, `OBJETIVO_BRIEFING`, `POSSE`.
   Segmento livre = `ramo:'outro'` + `outro` com `textoLimpo` (máx. 60); fora da lista sai; vazio = `null`;
   `fluxo_toques` vence campo a campo. Teste: `docs/testes/catalogo.test.mjs`.
2. `chatLimpoLigado(env)` em `api/_vendas/consultor.mjs` (~428).
3. `chat_limpo` em `sessaoConfig`.
4. Trava de preço (decisão acima), com o interruptor desligado e no zap sem nenhum campo novo.
5. `respostas_desenho` no estado.
6. Toques usam `respostas_desenho`; `semConsultor` nos dois caminhos.
7. Página: classe, sem toques iniciais, caixa de texto à vista; 503 mostra "Seguir tocando" e o clique traz os botões.
8. Extras e detalhes na conversa. **Se `extrasSugeridos` falhar no chat limpo, o bloco nasce mesmo assim com total,
   entrada e "Quero"** (senão não há como pedir).
9. CSS + `<link>` em `orcamento.html`.
10. E2E novo `docs/e2e-chat-limpo.mjs` (chave ligada + consultor simulado): sem botões/barra/radar; escrever faz o
    desenho nascer; o valor espera o caso; "Quero" abre o pedido; 503 traz os botões e eles chegam ao valor. Rodar o
    `e2e:orcamento` atual com a chave desligada e com ela ligada sem `CONSULTOR`.

## Riscos

"Quero" sumido; `abrirPedido` só com estimativa gravada (valor retido); `confirmar-pacote` dos toques pode regravar o
briefing do Zero (comportamento de hoje, agora mais frequente); `#o-est-mais` movido.
