# Venda pelo Zap, etapa Z1: o pedido e o aceite pela conversa (spec, 30/11)

## De onde vem

O dono decidiu, em 29/11, que o Zero fecha a venda inteira pelo WhatsApp. Isso cobre o pedido, os três modelos, a escolha, o Pix e a confirmação automática, e mais tarde o áudio.

As etapas estão em `docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md`, na seção "Fechar o pedido". Esta é a Z1.

No site, o pedido nasce na ação `detalhes` (api/_vendas/fluxo-pedido.mjs). Ela recebe negócio, o que vende, nome, telefone e o aceite com versão e hash, e grava com `vendas_registrar_detalhes_com_aceite`.

No Zap não existe formulário nem a tela do aceite.

## Princípio

O Zero conversa e junta o que falta. O compromisso fica com o CÓDIGO:
- o texto do aceite;
- a leitura do "aceito";
- o telefone;
- a gravação do pedido.

O modelo nunca grava o pedido e nunca vê o número.

## O que muda

1. **Ferramenta `preparar_pedido`**, só no Zap. Entra no lugar do `pedir_contato`, que é só da tela, e só existe com o preço aberto.
   - Recebe `negocio` (nome do negócio, 2 a 60 caracteres), `vende` (3 a 200) e `nome` (como a pessoa quer ser chamada, até 60). São os mesmos limites do formulário (`TEXTOS` em api/_vendas/pedido.mjs).
   - O código valida e grava no briefing a chave `pedido_zap`: `{ negocio, vende, nome, em }`.
   - Essa chave entra em `CHAVES_DO_CODIGO`: o modelo não a escreve pelo `atualizar_briefing` e não a vê no ESTADO.
   - O resultado para o modelo diz que o texto do aceite vai numa mensagem própria, logo depois da fala dele. O modelo deve dizer, em meia frase, que é só responder ACEITO.
   - A resposta de `mensagem` ganha `anexo: 'aceite'`.
2. **O texto do aceite do Zap**, versão `a2`, em `js/orcamento-rotulos.js`, ao lado do `a1`.
   - O conteúdo é o mesmo do `a1`, com "te avisar aqui no WhatsApp".
   - Em vez de "em Como tratamos os dados", o texto leva o link `beyonzero.com.br/privacidade`.
   - O texto termina com "Para seguir, responda ACEITO."
   - `aceiteVigente(versao, canal)`: no site vale só `a1`, no Zap só `a2`. O hash é o do texto da versão, calculado no servidor.
   - O banco já aceita `^a[0-9]{1,3}$`, então não há migration.
3. **Ação `pedido-zap`**, interna. Só existe na chamada interna do Zap (`OPCOES_ZAP` em api/vendas.mjs). Pela rota pública ela não existe e responde 404, igual a uma ação inexistente.
   - Corpo: `{ conversa_id, telefone }`. O telefone é o número do Zap, que vem do `responder`, nunca do modelo.
   - Exige que a conversa seja do visitante e tenha `pedido_zap` com menos de 24 h. Sem isso, responde 409 `sem_pedido`.
   - Monta o corpo do `detalhes` com `aceite: true` e `aceite_versao: 'a2'` e passa pelo MESMO caminho: `validarDetalhes`, freios por telefone e IP, triagem e `vendas_registrar_detalhes_com_aceite`.
   - Devolve `{ codigo, status }`. A chave `pedido_zap` sai do briefing: um "aceito" repetido não refaz nada, porque a etapa já mudou e a resposta é 409.
4. **Responder** (api/_whatsapp/responder.mjs):
   - Depois da fala do Zero com `anexo: 'aceite'`, manda o texto `a2` numa mensagem própria, pela mesma saída do Zap.
   - No turno seguinte, se o texto juntado for só um "aceito", chama `pedido-zap` ANTES do Zero. Valem as formas de uma lista fechada: aceito, concordo, de acordo, sim aceito, ok aceito, com pontuação e maiúsculas; nada mais na mensagem.
   - Com `{ codigo }`, manda a frase fixa de pedido feito. Exemplo: "Pronto, pedido feito. Agora eu preparo os três modelos e te mando aqui quando ficarem prontos."
   - Com 409 `sem_pedido`, ou se não for "aceito", o turno segue normal com o Zero. Assim, um "aceito" fora de hora vira conversa.
   - As frases de erro do `detalhes`, como limite por telefone e pedido regulado, saem pela frase do Zero ou pela frase fixa, como hoje.

## Fora desta etapa

- Gerar e mostrar os três modelos (Z2).
- Escopo e confirmação (Z3).
- Pix (Z4).
- Aviso de pagamento pelo número (Z5).
- Áudio (Z6).

Até a Z2, a frase de pedido feito promete algo que só a Z2 entrega. Por isso o canal segue DESLIGADO: nada vai ao público antes da conversa de teste do fim.

## Pronto quando

- Testes do agente:
  - `preparar_pedido` só aparece no Zap e com o preço aberto;
  - grava `pedido_zap` validado;
  - recusa campo fora do limite;
  - o modelo não escreve nem vê `pedido_zap`.
- Testes do fluxo (banco PGlite):
  - `pedido-zap` cria o pedido com `a2` e o hash certo e com o telefone do número;
  - sem `pedido_zap`, ou passadas 24 h, dá 409;
  - pela rota pública dá 404;
  - um "aceito" repetido dá 409, sem segundo pedido;
  - os freios por telefone valem.
- Testes do responder: aceite anexado depois da fala; lista fechada do "aceito" ("aceito, mas antes uma dúvida" vai ao Zero); frase de pedido feito; "aceito" sem pendente vai ao Zero.
- Sabotagens de cada trava, vistas vermelhas.
- Revisão técnica e de segurança. A segurança olha o consentimento (LGPD art. 8º), a ação interna e o telefone.
- Avaliação com IA real `--canal zap`: um roteiro novo do "quero seguir" até o "aceito".
