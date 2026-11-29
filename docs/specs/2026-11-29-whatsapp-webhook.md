# WhatsApp da Beyon pela Kapso: PR 1, a porta de entrada (webhook), 2026-11-29

## O pedido do dono

> "Sim, pode reabrir o WhatsApp. Isso pode ser um baita ganho para a gente." (28/11, depois do resumo do plano)

> "Vamos do modelo que já está pronto." (28/11: número dos EUA pela Kapso, intermediário oficial da API da Meta)

Plano completo: `01 Empresa/Plano - WhatsApp oficial e ser achado pelo Google e IAs 2026-11-28.md` (parte A2, com o que foi
conferido nas docs da Kapso em 29/11). O Zero responde sozinho quem chama no número da Beyon. A prospecção NÃO manda a 1ª
mensagem por esse número.

## Os 3 PRs (cada um nível 3, desligado por padrão)

1. **Este: a porta de entrada.** `/api/whatsapp` recebe o aviso da Kapso, confere quem mandou, descarta repetido e responde 200
   rápido. Ainda não responde ninguém: só entende a mensagem e entrega a um `processar` que hoje só anota (sem conteúdo).
2. O Zero responde pelo canal (valor por extenso, link do `/orcamento` com o caso começado, aviso de IA na 1ª resposta).
3. Passagem para humano + tabela da conversa (migration) + prazo de guarda + descarte de repetido que sobrevive entre instâncias.

O dono vê uma conversa de teste no número sandbox da Kapso e dá o "sim" antes de ligar em produção.

## Como a Kapso chama (docs.kapso.ai, lidas em 29/11)

- `POST` com corpo JSON. Cabeçalhos: `X-Webhook-Event` (o evento), `X-Webhook-Signature` (HMAC-SHA256 do corpo CRU com o
  segredo do webhook, em hex, sem prefixo), `X-Idempotency-Key` (igual nas novas tentativas da mesma entrega),
  `X-Webhook-Batch` (lote, quando o buffer está ligado).
- Mensagem recebida = `whatsapp.message.received`. Corpo: `message.id`, `message.from` (sem "+"; pode faltar), `message.type`,
  `message.text.body`, `phone_number_id`, `conversation.id`.
- Qualquer resposta diferente de 200 faz a Kapso tentar de novo (3 tentativas em ~50 s). Precisa responder em até 10 s. Com 85%
  de falha em 15 min ela PAUSA o webhook.

## O que este PR faz (ordem das defesas)

1. **Desligado:** sem `WHATSAPP_LIGADO=ligado` a rota responde 404 (igual a rota que não existe: não anuncia nada). Ligado sem
   `KAPSO_WEBHOOK_SEGREDO` (32+ caracteres): 503 e log "desligado: sem segredo".
2. Só `POST`. Corpo até 64 KB (o roteador do Worker já corta; a rota confere de novo).
3. **Assinatura antes de tudo:** `X-Webhook-Signature` com 64 caracteres hex e igual, em tempo constante, ao HMAC do corpo cru.
   Errada ou ausente: 401, só log (nada é lido do corpo antes disso).
4. Freio por IP (rajada), depois da assinatura não: antes dela, para quem não tem o segredo não gastar HMAC sem fim.
5. Evento: só `whatsapp.message.received` é tratado. Outro evento assinado: 200 `{ok:true, ignorado:'evento'}` (para a Kapso não
   reenviar). Lote (`X-Webhook-Batch: true` ou `batch: true`): 200 ignorado e log alto "lote recusado: desligue o buffer"
   (o buffer fica desligado no painel; tratar lote fica para quando for preciso).
6. Corpo: JSON válido e a mensagem no formato (ids com tamanho e caracteres conferidos; texto até 4.096 caracteres; tipo
   `text` ou outro tipo, que é aceito mas marcado `sem_texto`). Fora do formato: 200 ignorado (assinado = é a Kapso; erro de
   formato não melhora com nova tentativa) e log com o motivo.
7. **Repetido:** pela `X-Idempotency-Key` (até 200 caracteres); sem ela, pelo `message.id`. Memória da instância (até 5.000
   chaves, 15 min). Repetido: 200 `{ok:true, repetido:true}`. O descarte que vale entre instâncias vem no PR 3, com a tabela.
8. **200 rápido:** o `processar(mensagem)` roda em `ctx.waitUntil` (no servidor local e nos testes, aguardado). Erro dentro dele
   não muda a resposta: só log, sem conteúdo.

## O que o log pode ter

Evento, motivo, tamanho do texto, tipo da mensagem e os 8 primeiros caracteres do SHA-256 do número (para cruzar sem guardar o
número). NUNCA o número, o texto, o nome nem o corpo.

## Fora deste PR

Responder (PR 2), banco e prazo de guarda (PR 3), mídia, lote, templates fora das 24 h.

## Pronto quando

Testes (vistos vermelhos antes) provam: desligado = 404; sem segredo = 503; assinatura errada, ausente, em maiúsculas trocada ou
de outro corpo = 401 sem chamar `processar`; assinatura certa + mensagem de texto = 200 e `processar` recebe
`{id, de, texto, tipo, numeroId, conversaId}`; evento de status = 200 ignorado; lote = 200 ignorado; repetido = 200 sem segundo
`processar`; erro no `processar` = 200 mesmo assim; log sem número e sem texto; e a rota pelo roteador do Worker (o `ctx` chega).
