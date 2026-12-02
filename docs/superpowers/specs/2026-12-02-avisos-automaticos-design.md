# Avisos ao cliente enviados sozinhos (desenho, 2026-12-02, rascunho 1)

Status: **rascunho para o dono ler. Nenhum código foi escrito.** Nada daqui liga sozinho: tudo fica atrás de um interruptor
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

**De onde vem o e-mail.** Quem pagou a entrada informou um e-mail válido, porque o pagamento o exige (`validarPagador`,
`api/_pagamentos/servico.mjs`), e a confirmação da entrada já sai para ele. A fila de avisos, porém, lê `app.leads.email`,
que pode ser outro ou estar vazio. **A implementação precisa usar o e-mail do pagamento como fonte, com o do lead como
reserva**; qual coluna guarda o do pagamento é a primeira coisa a confirmar no banco antes de escrever a migration.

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

1. O e-mail é canal suficiente? Quem pagou sempre tem um, então a fila manual deve ficar quase vazia; ela segue como rede.
2. O lembrete do restante pode sair sozinho no 2º e no 3º dia, mesmo sem a suspensão automática?
3. Os textos atuais valem como base, ou prefere reescrever antes?
