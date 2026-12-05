# Avisos ao cliente enviados sozinhos (desenho, 2026-12-02, rascunho 1)

Status: **rascunho para o dono ler. Nenhum código foi escrito, e a primeira versão partia de uma premissa errada sobre o e-mail (corrigida abaixo).** Nada daqui liga sozinho: tudo fica atrás de um interruptor
novo, desligado por padrão, como o `BZ_ENTREGA`.

## Por quê

O dono pediu "automatizar tudo" e "o mínimo de responsabilidade em cima de mim". Hoje, depois que o cliente paga a entrada,
os avisos da entrega são um trabalho manual repetido por pedido: o painel (aba Avisos) mostra a mensagem pronta, o dono copia,
manda pelo canal dele e toca "Já avisei". São seis momentos, e dois deles têm prazo que corre contra o cliente.

## O que existe hoje (lido no código, 2026-12-02)

- A fila: `app.vendas_avisos_lista` devolve, por pedido, o momento, o passo e o contato (`nome`, `telefone`, `email`). Os momentos:
  `previa`, `no_ar`, `material_parado`, `material_apagar`, `restante_lembrete_1` (2º dia) e `restante_lembrete_2` (3º dia).
  A fila já exclui entrega bloqueada (estorno, contestação) e o "no ar" com o site suspenso.
- O texto de cada aviso mora no navegador, em `js/painel-entregas.js` (`TEXTOS`), com um link de retomada novo, de uso único e
  7 dias, criado quando o dono toca "Preparar" (`api/painel.mjs`, `linkDeRetomada` → `vendas_criar_retomada`).
- O registro de que o aviso saiu é `vendas_aviso_feito` (`api/_entrega/painel-entrega.mjs`, `avisoFeito`). O prazo do restante
  conta do registro do aviso "no ar" (`aviso_no_ar_feito_em`), por isso o registro tem de ser fiel ao envio.
- Já existe e-mail transacional automático: a confirmação da entrada (`api/_pagamentos/confirmacao.mjs`, Resend pela API HTTP,
  reserva no banco antes de enviar, idempotência, link do pedido gerado no servidor, nada de código em log).
- Já existe a rotina diária (`cloudflare/agenda.mjs`, `41 6 * * *` → `api/rotinas.mjs`) e a ronda horária do vigia. A conta do plano
  grátis tem 5 crons: **este desenho não cria cron novo.**

## O que muda

Um aviso cujo cliente tem e-mail válido sai por e-mail, sozinho, e é registrado pelo servidor, no mesmo instante em que o
dono o registraria. O cliente sem e-mail continua na fila do painel, exatamente como hoje.

**De onde vem o e-mail: este é o ponto que decide se o desenho vale (correção de 02/12, depois de ler o banco).**
Na primeira versão deste rascunho eu supus que o e-mail de quem pagou servia de fonte. **Não serve:** `app.tentativas_pagamento.pagador_email`
é apagado ao reservar a confirmação da entrada (`pagamentos_reservar_confirmacao`) e a retenção apaga o que sobrar em 30 dias
(`docs/testes/confirmacao-banco.test.mjs`). O outro lugar, `app.leads.email`, só existe nos contatos antigos: a página de
privacidade promete guardar o contato como "nome e WhatsApp", e o formulário deixou de pedir e-mail. Resultado: **hoje a Beyon não
tem, na época da prévia, nenhum e-mail do cliente em lugar nenhum**, e por isso o dono manda os avisos pelo canal dele.

Três saídas, e a escolha é do dono porque envolve a promessa de privacidade:

- **A. Pedir o e-mail no passo do material, com a autorização que já existe.** O cliente diz onde quer receber os avisos do pedido,
  a tela explica o uso, e o dado vive só enquanto o pedido está aberto (apagado 30 dias depois de concluído ou encerrado). É o
  caminho mais limpo: o consentimento é do próprio cliente e a finalidade é uma só. **Recomendada.**
- **B. Guardar o e-mail do pagamento por mais tempo.** Menos atrito, mas muda o que a página de privacidade promete (hoje 30 dias,
  ou menos) para uma finalidade nova, sem o cliente ter dito nada. Pede revisão de texto da política.
- **C. Não mandar e-mail.** Os avisos aparecem só na página do pedido, que o cliente abre pelo link da confirmação. Não muda nada
  de privacidade, mas o cliente precisa voltar lá: o lembrete do restante (3 dias) perde o sentido sem um canal ativo.

O resto do desenho (quando envia, reserva em dois tempos, link, texto, segurança) vale para A e B. Sem e-mail do cliente, o aviso
continua na fila do painel, exatamente como hoje.

### Quando envia

1. **Na hora, para os dois eventos do dono:** quando o dono registra a prévia (`previa`) e quando põe o site no ar (`no-ar`),
   o servidor tenta enviar logo depois de gravar. Esperar a rotina diária atrasaria até 24 h o "seu site está no ar", que abre
   a contagem de 3 dias do restante.
2. **Na rotina diária, para o resto:** `material_parado`, `material_apagar`, `restante_lembrete_1` e `restante_lembrete_2`,
   e também qualquer aviso dos dois primeiros que ficou para trás (Resend fora do ar, por exemplo). A fila é a mesma
   `vendas_avisos_lista`: a rotina não tem regra própria de "quando é devido".

### Como evita enviar duas vezes ou perder um

Mesmo padrão da confirmação da entrada, em dois tempos:

1. **Reservar** no banco (função nova, com validade de 1 h): só quem reserva envia. Dois disparos ao mesmo tempo (o evento e a
   rotina) não mandam dois e-mails.
2. **Enviar** pelo Resend com chave de idempotência por `(código do pedido, momento)`.
3. **Registrar** com o `vendas_aviso_feito` que já existe, só depois de o Resend aceitar. Recusa do Resend: a reserva é
   desfeita e o aviso volta à fila. Tempo esgotado ou rede caída: o e-mail pode ter saído, então a reserva vale até expirar e a
   idempotência do Resend cobre a repetição.

Um aviso que falha 3 vezes seguidas vira alerta do painel (já existe `resolver_alerta`) em vez de insistir para sempre.

### O link

O link de retomada continua sendo de uso único e 7 dias. O servidor sorteia o código e grava só o hash
(`vendas_criar_retomada`), como o painel faz hoje. O código existe só na memória e no e-mail: nunca em log, banco ou resposta.

### O texto

Um único módulo de textos, compartilhado pelo painel e pelo servidor (como `js/orcamento-rotulos.js` já é), para o e-mail e a
mensagem copiável nunca divergirem. O texto atual do painel é o ponto de partida e **passa de novo pela revisão de voz humana**
antes de ligar. Assina "Beyon Zero" (anonimato, como a confirmação da entrada).

### Segurança

- E-mail do cliente só pela lista permitida que já existe (`emailPermitido`, a mesma do banco). O destinatário vem do banco,
  nunca do corpo de uma requisição.
- HTML escapado, sem imagem, sem link de rastreio (como `confirmacao.mjs`).
- Tudo que o cliente digitou entra como dado, nunca como instrução; o texto enviado é fixo.
- Teto por execução (20 envios) e orçamento de subpedidos respeitado, como a reconciliação.
- Interruptor `BZ_AVISOS=ligado`, desligado por padrão, e só em produção (o staging não tem a chave do Resend). Sem a chave,
  nada é reservado.
- Log sem e-mail, sem código e sem texto do cliente.

## Fora de escopo (decisões que continuam do dono)

- **Suspender o site sozinho** depois dos 3 dias sem o restante. Hoje o dono marca `suspender`. Esta especificação **não** muda
  isso: o aviso diz o que a regra já diz; a suspensão é outra decisão, com mais risco para o cliente.
- WhatsApp: o site não tem WhatsApp da Beyon (decisão de 28/10). O canal aqui é só e-mail.
- Cobrança recorrente do atendente de IA e a escolha do provedor: outra especificação.
- Passar o site para a conta do cliente: outra especificação.

## Arquivos e testes previstos

| Arquivo | Mudança |
|---|---|
| `supabase/migrations/…_avisos_automaticos.sql` | reserva do aviso (coluna e função), falhas seguidas, testes de banco no PGlite |
| `api/_entrega/avisos-automaticos.mjs` (novo) | reservar → enviar → registrar; reaproveita o envio e o escape da confirmação |
| `api/rotinas.mjs` | chama o módulo na rotina diária |
| `api/painel.mjs` | chama o módulo depois de `previa` e `no-ar` |
| `js/avisos-textos.js` (novo, compartilhado) | os seis textos; `js/painel-entregas.js` passa a usá-lo |
| `wrangler.jsonc` | `BZ_AVISOS: ""` (fechado) |
| `docs/testes/avisos-automaticos.test.mjs` | duas chamadas ao mesmo tempo mandam um e-mail; Resend recusa → volta à fila; sem e-mail → fica no painel; bloqueada e suspensa → não envia; interruptor desligado → nada; texto sem o código no log |

Nível de risco: 3 (banco, `api/`, dinheiro indireto por causa do prazo do restante). Pede revisão de segurança por agente
diferente e, por tocar `wrangler.jsonc`, o "sim" do dono no push.

## Perguntas para o dono

1. **De onde vem o e-mail do cliente: A (pedir no material, recomendada), B (guardar o do pagamento) ou C (sem e-mail)?** Sem esta
   resposta não há o que implementar.
2. O lembrete do restante pode sair sozinho no 2º e no 3º dia, mesmo sem a suspensão automática?
3. Os textos atuais do painel servem de base, ou prefere reescrever antes?


## Como ficou (04/12, primeira entrega: o servidor, desligado)

Decisões do dono: saída A (o e-mail é pedido no passo do material, com o consentimento do cliente), lembretes sozinhos, textos do painel como base
(o dono lê antes de ligar). Entregue: migration `20261204120000`, `api/_entrega/avisos-automaticos.mjs` (+ `avisos-textos.mjs`), a ação `aviso-email`
e o passo na rotina diária. `BZ_AVISOS` fica vazio.

Pontos que a revisão (04/12) fez entrar:
- **A rotina só lê o que pode sair** (`app.rotinas_avisos_devidos`: tem e-mail, não saiu nesta ocorrência, não está reservado, menos de 3 falhas), então o teto
  de 6 por rodada não é gasto por quem não deu e-mail.
- **Ocorrência** = o "desde" da fila do painel. Uma nova prévia é outro aviso e sai de novo; a mesma ocorrência nunca sai duas vezes.
- **Resultado incerto** (tempo esgotado, rede caída) PARA a insistência: o e-mail pode ter saído e repetir duplicaria. O aviso segue na fila do painel.
  Cada tentativa leva um link e uma chave de idempotência novos (o Resend recusa a mesma chave com outro corpo).
- **Orçamento**: 4 subpedidos por aviso, só começa um com folga para os 4 e para a retenção; a retenção roda antes dos avisos.
- **Registro que o dono recusaria** (pedido bloqueado entre a reserva e o resultado): o e-mail já saiu; fica no log (sem dado pessoal) e a marca de enviado
  impede o segundo.
- **Retenção**: 30 dias depois de concluído ou encerrado; 90 dias se suspenso e parado.
- Nomes das funções com prefixo que o transporte de produção aceita (`vendas_`, `rotinas_`): o PGlite dos testes não tem essa lista.

Segunda entrega (05/12), feita: o campo "E-mail para os avisos do pedido (se quiser)" no bloco 6 da tela do material (só com `BZ_AVISOS` ligado; salva ao sair
do campo, tem "Tirar o e-mail") e o item "Avisos do seu pedido por e-mail" na página de privacidade
(**rascunho: o dono revisa a voz antes de promover**). O estado só consulta o e-mail (`vendas_aviso_email_ver`) no rascunho do material.
Falta, se valer a pena: o gancho imediato depois de prévia/no ar (hoje a rotina diária cobre em até 24 h).
**Não ligar `BZ_ENTREGA` + `BZ_AVISOS` antes da página de privacidade e da leitura dos textos pelo dono.**


## Correções da revisão independente do PR #377 (05/12)

- **Só sai sozinho o que não depende de olho humano**: prévia, material parado e "no ar" de pedido novo (`privado.aviso_automatico`). Apagar material
  (`material_apagar`), lembretes do restante e "no ar" de pedido antigo ficam manuais, no painel: o dono confere antes de mandar.
- **E-mail digitado duas vezes** na tela (campo e "Repita o e-mail"), para não mandar aviso a um endereço errado. Depois de salvo, a tela mostra o endereço
  inteiro ao dono do pedido (`vendas_aviso_email_ver`) com "Confira se está certo".
- **Tirar o e-mail vale em qualquer passo** (inclusive concluído e suspenso); informar ou trocar só em passo aberto. Trocar ou tirar apaga os links de
  retomada ainda não usados daquele pedido.
- **Reserva sem resultado = incerto**: se a reserva venceu e o resultado nunca chegou, o e-mail pode ter saído; conta como 3 falhas e não repete.
  O resultado de uma ocorrência antiga (outro `desde`) não marca a nova como enviada.
- **429 do provedor** não conta falha e interrompe a rodada; recusa de e-mail (4xx) e resultado incerto viram linha no alerta da rotina.
- **Retenção**: 30 dias depois de concluído/encerrado, 90 dias se suspenso e, em qualquer caso, 12 meses sem atividade.
- Aceito e documentado: recusar um e-mail corrigido depois não desfaz aviso já enviado; um link de retomada novo invalida o anterior antes do envio.
- Pendente do dono: declarar `BZ_AVISOS` em `wrangler.jsonc` (arquivo que exige o "sim" do dono), aplicar a migration `20261204120000` e ler a voz de
  `privacidade.html` e dos textos dos e-mails.

## Revisão de segurança do PR #377 (05/12, agente separado): sem achado crítico ou alto

- **Corrida entre a reserva e o envio** (médio): o cliente trocava ou tirava o e-mail e o link novo ainda saía para o endereço antigo. Agora `vendas_aviso_conferir`
  (com a entrega travada) confere o e-mail logo antes de enviar; se mudou, a reserva volta sem contar falha. Cada aviso passou a gastar 5 subpedidos.
- **Destinatário que não é quem pediu** (médio): o e-mail de aviso agora diz por que chegou e como parar ("responda não"), repete "o link é só seu" e leva o
  cabeçalho `List-Unsubscribe`. **Decisão do dono, ainda aberta**: confirmar o endereço (um código ou link que NÃO abre o pedido) antes do primeiro aviso com
  link de retomada. A barreira de hoje é o sinal pago, a dupla digitação, o freio de 20 trocas por hora e o envio único por ocorrência.
- Pedido encerrado: a tela também mostra o e-mail e deixa tirá-lo (a retenção é de 30 dias).
