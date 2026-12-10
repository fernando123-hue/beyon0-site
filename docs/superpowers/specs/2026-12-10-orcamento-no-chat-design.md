# Orçamento dentro da conversa (dono, 10/12/2026)

## Pedido e aprovação

"damos várias opções para a pessoa escolher, acho interessante deixar mais limpo, mantendo apenas o chat de conversa".
Vendo as telas lado a lado: "A e II" (desenho do site em cima + conversa; tudo dentro do chat). Depois: "Prossiga com o
recomendado" (3 partes publicadas uma de cada vez; os botões voltam só quando a IA falha). Depois de pago fica como está.

## Como a pessoa vê (alvo)

Desenho do site em cima. Embaixo, uma conversa só: o Zero pergunta, a pessoa escreve; o valor, os três modelos, os
ajustes, o resumo e o Pix/cartão aparecem como cartões dentro da conversa, na hora de cada um.

## As três partes

1. **Primeira tela limpa.** Com o consultor disponível: sem botões de opção, sem barra de etapas, sem o radar.
   - O desenho de cima passa a ser alimentado pelo que o Zero registra no briefing (hoje só reage aos botões:
     `bz:respostas`). Mesmo evento, nova origem, para `orcamento-nasce.js` e `orcamento-palco.js` não mudarem de contrato.
   - A trava que impede preço antes de entender o caso não pode depender dos toques (`fluxo_conversa`): o servidor
     passa a exigir o mínimo do briefing, também na conversa escrita.
   - O que mora na coluna do radar e continua necessário (total, "Quero os três modelos", extras, detalhes do preço,
     recado) passa para a conversa.
2. **Modelos e ajustes** como cartões na conversa.
3. **Resumo e pagamento** como cartões na conversa.

## Regras que não mudam

- Preço só da tabela, aceite com versão e hash, valor do pagamento vindo do banco, CPF/CNPJ validado no servidor.
- Nome, e-mail, CPF/CNPJ e cartão nunca viram mensagem nem vão ao modelo.
- **Sem IA** (sem chave, falha, limite): o caminho por botões continua inteiro. Nada de beco sem saída.
- A trava do mínimo vale para a **conversa**. As rotas dos botões (`simular`, `confirmar-pacote`) seguem como hoje: são o caminho de reserva e o preço delas vem da mesma tabela.
- Celular primeiro (390 e 320 px), sem blur, CSP sem script/estilo inline, "movimento é acréscimo".
- Aviso de que é IA continua visível.

## Critério de pronto de cada parte

Testes e E2E verdes (com e sem consultor), revisão por agente diferente, telas conferidas em 390 e 320 px, publicado e
conferido no ar.

## Fora do escopo

Pós-pagamento (recibo, material, prévia, entrega), mudança de preço, de texto de condições ou de privacidade.
