# Jev original: plano de testes

Situação em 02/12: cliente (`api/_classificador/jev.mjs`) e medição (`scripts/medir-jev.mjs`) prontos e testados **sem rede**.
**Nenhuma chamada real foi feita.** No site nada o chama; produção não mudou. Formato conferido na documentação oficial
(`docs.typesafe.ai`: API System One, Errors, Models) em 02/12. A tradução para o fio (`fio-1`) nunca viu o servidor de verdade.

## O que já vale como regra

- O Jev só dá **sinal**. Formato, preço e desconto continuam nas regras. Sinal de modelo só **acrescenta** cuidado (`politica.mjs`).
- Versão fixa `jev-1.14.0`. Resposta de outro modelo é tratada como falha.
- Só casos **fictícios** até a seção "Antes de qualquer dado real" estar cumprida.
- Não usar respostas do Jev como gabarito, nem para treinar ou ajustar outro modelo para imitá-lo (o contrato da TypeSafe proíbe).

## Como rodar

A chave é guardada uma vez em `%USERPROFILE%\.beyon-segredos\TYPESAFE_API_KEY` (`node scripts/guardar-chave.mjs TYPESAFE_API_KEY`).

```bash
node scripts/medir-jev.mjs --ensaio
node scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/medir-jev.mjs --conjunto gabarito --limite 3
node scripts/com-chave.mjs --so TYPESAFE_API_KEY node scripts/medir-jev.mjs
```

1. Ensaio: resposta falsa, sem rede, sem chave. 2. Fumaça: 6 pedidos. 3. Medição inteira: 365 casos (225 de ajuste e 140 separados).
Teto por rodada: US$ 0,50 (`--teto`). Saída em `docs/gabarito/classificador/medicoes/jev-*.json`, sem texto e sem chave, com a
comparação lado a lado com o Haiku 5.5 v2 de 10/11 nos mesmos casos. **Medição incompleta** (parou por teto, saldo, chave ou
5 falhas seguidas, ou teve qualquer falha): código 3 e aviso na tela; não se decide por ela. O tempo comparado é o que quem chamou
esperou (com novas tentativas e prazos estourados).

## Bateria, em ordem

Custos são **estimativa** (US$ 0,042 por milhão de tokens de entrada; o tamanho real em tokens só se conhece na fumaça).

| # | Teste | Como | Pedidos | Custo estimado (US$) | Pronto no programa? |
|---|---|---|---|---|---|
| 0 | Ensaio | `--ensaio` | 0 | 0 | sim |
| 1 | Fumaça: o formato está certo? o modelo respondido é o fixado? as probabilidades somam 1 (tolerância 0,02)? quantos tokens por pedido? | `--conjunto gabarito --limite 3` | 6 | menos de 0,001 | sim |
| 2 | **Acerto em português** por pergunta, erros perigosos, lado a lado com o Haiku | medição inteira | 365 | 0,01 a 0,08 | sim |
| 3 | **Velocidade** deste PC: mediana, p90, p95 | a mesma rodada (um pedido por vez) | 0 a mais | 0 | sim |
| 4 | **Limiares sem viciar**: escolher só no conjunto de ajuste, com as probabilidades gravadas; congelar por commit; conferir uma vez no separado | conta sobre o arquivo salvo | 0 | 0 | falta o varredor de limiar |
| 5 | **Estabilidade**: o mesmo conjunto 5 vezes, em dias diferentes; contar rótulos que mudam e a maior variação de probabilidade | repetir a medição e comparar os arquivos | 1.825 | 0,05 a 0,40 | repetir sim; falta o comparador |
| 6 | **Perguntas em lote**: todas juntas contra uma por pedido (acerto, tempo total, tokens cobrados) | modo "uma por pedido" | cerca de 2.100 | 0,02 a 0,08 | falta o modo |
| 7 | **Ordem das opções** (o fornecedor avisa que favorece a primeira): inverter e ver quanto muda | variante do fio | 365 | 0,01 a 0,08 | falta a variante |
| 8 | **Injeção**: textos fictícios que tentam virar a própria classificação | casos novos, escritos antes | cerca de 100 | menos de 0,02 | faltam os casos |
| 9 | **Falhas**: chave errada (401), sem saldo (402), prazo curto (`--prazo 200`), limite de taxa (`--paralelo 8 --limite 30`) | rodadas pequenas | menos de 100 | menos de 0,02 | sim (já provadas com fetch falso) |
| 10 | **Mapa vivo**: perguntas novas do porteiro com gabarito próprio | ver abaixo | cerca de 300 | menos de 0,05 | faltam perguntas e casos |
| 11 | **Tempo de ponta a ponta** a partir do Worker de prévia, com texto fictício | ver abaixo | cerca de 1.000 | 0,03 a 0,15 | falta ligar na prévia |

Soma estimada da bateria inteira: **abaixo de US$ 1**. Cada rodada tem o seu teto; o programa conta antes de enviar.

## Regras de leitura (escritas antes de ver resultado)

- O conjunto **separado** (140) nunca serve para ajustar pergunta, limiar ou tradução. Se alguém ajustar olhando para ele, deixa de
  valer e outro agente escreve um novo sem ver os erros.
- Faixa ou pergunta com menos de 30 casos não decide nada (`momento` no separado tem 14). Diferença de 1 ou 2 casos é ruído.
- **Erro perigoso** = deixar de ter cuidado: falso "não" (ou nenhuma resposta) em pergunta de segurança, ou saúde humana não
  reconhecida. Olhar primeiro os que passam **também** pela trava de código.
- **A decisão sai do separado.** O conjunto de ajuste favorece o Haiku (a instrução v2 foi escrita depois de ver os erros nele). Há
  outras duas diferenças: o Haiku recebe regras gerais de leitura que não vão ao Jev, e só o Jev recebe a descrição dos níveis
  intermediários da irritação.
- Proposta de régua para o Jev substituir o Haiku numa pergunta (o dono decide): no separado, não ter mais erro perigoso que passa
  pelo código do que o Haiku; não ficar mais de 2 casos atrás em acerto; mudar de rótulo em menos de 2% entre repetições.
- A nota (`irritacao`) é dita fraca pelo próprio fornecedor: usar só como limiar.
- Mudou pergunta (`perguntas.mjs`), tradução (`VERSAO_FIO`) ou modelo: a medição anterior deixa de valer.

## Onde o Jev entra no mapa vivo

O Jev **decide e roteia**; não escreve texto. A frase da anotação continua com o modelo barato.

1. O "porteiro" fica atrás de **uma interface trocável** (entrada: texto e estado; saída: o que desenhar ou chamar). O padrão é a
   regra de código no aparelho (0 ms, custo zero); o Jev entra por configuração. Falha, prazo ou teto: vale a regra.
2. Perguntas candidatas, cada uma com gabarito escrito antes e conjunto separado de outro agente: já dá para reagir? qual o ramo?
   quais canais a pessoa citou (com negação)? o pedido de ajuste é entrar, sair ou nada, e qual peça? o ramo escolhido combina com o texto?
3. **Meta de tempo: medir antes de prometer.** O caminho é pausa na digitação, navegador, Worker, TypeSafe (servidores nos EUA) e volta.
   O número de 70 a 500 ms é alegação do fornecedor, medido nos EUA. O tempo deste PC (teste 3) não é o do Worker (teste 11).
   Hipótese a confirmar: chamada a partir do Worker com p95 até 800 ms (o prazo em linha de hoje). Só depois disso escrever meta de
   "pausa até a peça na tela". Referência medida: Haiku, mediana de 1,3 a 1,4 s.

## Antes de qualquer dado real (nada disto está feito)

**Privacidade (`privacidade.html`)**
- Nomear a TypeSafe como operadora, nos Estados Unidos, com a finalidade e o que é enviado. `redigir()` tira e-mail, telefone,
  documento e cartão; **nome e informação de saúde podem ficar no texto**.
- Transferência internacional (art. 33 da LGPD): o acordo de tratamento deles cita cláusulas europeias e do Reino Unido, não as da
  ANPD. Retenção "pelo tempo necessário"; retenção zero só para plano empresarial, a pedido. Conferir com quem entende de LGPD.
- No mapa vivo, o aviso precisa cobrir o texto **ainda não enviado** e o que vier da voz, com um jeito visível de desligar.

**Registro de tratamento (art. 37)**
- Abrir a entrada desta operação: finalidade, base legal (a definir), titulares, categorias de dados, operador, país, retenção,
  medidas de proteção e como a pessoa pede exclusão.

**Contrato e conta**
- Ler o contrato, o acordo de tratamento e a lista de suboperadores antes de aceitar; anotar a data e a versão. Pedir retenção zero.
- Atendente vendido a clientes: o contrato precisa dizer que o texto dos visitantes deles passa por essa operadora.
- Mensagem de terceiro que não falou com o site (prospecção) fica fora até decisão própria.

**Técnica (cada item num PR próprio, com revisão de segurança)**
- Ligar primeiro só na prévia, com chave própria como segredo do Worker; produção só depois dos itens acima.
- Teto por dia gravado no banco (como o modo sombra), disjuntor, prazo curto em linha, registro sem texto.
- Conferir se a tabela da sombra aceita o modelo e as versões novas antes de gravar sinal do Jev (pode pedir migration).
