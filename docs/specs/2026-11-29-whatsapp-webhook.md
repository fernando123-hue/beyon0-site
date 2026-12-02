# WhatsApp da Beyon pela Kapso: PR 1, a porta de entrada (webhook), 2026-11-29

> **HISTÓRICO desde 02/12:** o canal foi fechado e o fornecedor intermediário saiu do repositório (porta, assinatura, envio e
> variáveis). O estado que vale está em `2026-12-02-whatsapp-canal-fechado.md`. A conversa e o banco descritos aqui ficaram guardados.

## O pedido do dono

> "Sim, pode reabrir o WhatsApp. Isso pode ser um baita ganho para a gente." (28/11, depois do resumo do plano)

> "Vamos do modelo que já está pronto." (28/11: número dos EUA pela Kapso, intermediário oficial da API da Meta)

Plano completo: `01 Empresa/Plano - WhatsApp oficial e ser achado pelo Google e IAs 2026-11-28.md` (parte A2, com o que foi
conferido nas docs da Kapso em 29/11). O Zero responde sozinho quem chama no número da Beyon. A prospecção NÃO manda a 1ª
mensagem por esse número.

## Os 3 PRs (cada um nível 3, desligado por padrão)

1. **Este: a porta de entrada.** `/api/whatsapp` recebe o aviso da Kapso, confere quem mandou, descarta repetido e responde 200
   rápido. Ainda não responde ninguém: só entende a mensagem e entrega a um `processar` que hoje só anota (sem conteúdo).
2. O Zero responde pelo canal (valor por extenso, link do `/orcamento` com o caso começado, aviso de IA na 1ª resposta), JUNTO
   com a tabela da conversa (migration: o Zero guarda a conversa na sessão do visitante, então o número precisa de uma sessão
   ligada a ele), o descarte de repetido DURÁVEL por `message.id` (chave única no banco) e a mensagem guardada ANTES de
   responder (o processar roda depois do 200: se falhar, a Kapso não tenta de novo). O PR 2 não liga sem isso (revisões do PR 1).
3. Passagem para humano + prazo de guarda.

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

1. **Desligado:** sem `WHATSAPP_LIGADO=ligado` a rota responde 404 em GET, POST e OPTIONS (igual a rota que não existe:
   sem 405 nem `allow`; revisão de segurança). Ligado sem `KAPSO_WEBHOOK_SEGREDO` (32+ caracteres): 404 também e um aviso
   "desligado: sem segredo" no log, uma vez por instância (sem encher o log a cada chamada).
2. Ligada, só `POST` (GET e OPTIONS = 405). Corpo até 64 KB (o roteador do Worker já corta; a rota confere de novo).
3. **Assinatura antes de tudo:** `X-Webhook-Signature` com 64 caracteres hex e igual, em tempo constante, ao HMAC do corpo cru.
   Errada ou ausente: 401, só log (nada é lido do corpo antes disso).
4. O freio por IP (600 por minuto, com linha no log quando dispara) roda ANTES da assinatura, para quem não tem o segredo não
   gastar HMAC sem fim. A Kapso manda de poucos IPs: o teto é alto porque 429 conta para a pausa automática dela.
5. Evento: só `whatsapp.message.received` é tratado. Outro evento assinado: 200 `{ok:true, ignorado:'evento'}` (para a Kapso não
   reenviar). Lote (`X-Webhook-Batch: true` ou `batch: true`): 200 ignorado e log alto "lote recusado: desligue o buffer"
   (o buffer fica desligado no painel; tratar lote fica para quando for preciso).
6. Corpo: JSON válido e a mensagem no formato (ids com tamanho e caracteres conferidos; texto até 4.096 caracteres; tipo
   `text` ou outro tipo, que é aceito mas marcado `sem_texto`). Fora do formato: 200 ignorado (assinado = é a Kapso; erro de
   formato não melhora com nova tentativa) e log com o motivo. Tolerâncias (revisão técnica, para um formato inesperado da
   Kapso não descartar mensagem verdadeira calado): `from` com "+" (sai), `phone_number_id` com a régua dos ids (UUID vale),
   `is_new_conversation` no topo ou dentro de `conversation`. Conferir com um aviso real do sandbox antes de ligar.
   **Idade:** `message.timestamp` (dentro do corpo assinado; segundos, ms de 13 dígitos ou ISO 8601) mais velho que 15 min ou
   mais de 5 min no futuro = 200 ignorado ("mensagem velha"). A Kapso não assina horário; sem isso, uma entrega capturada
   valeria para sempre. Sem o campo, a idade não é conferida (a doc não garante o campo); com o campo num formato que não dá
   para ler, a mensagem segue e o log avisa "horário não conferível" (rodada 2: formato novo não desliga a defesa calado).
   Custo aceito: uma entrega atrasada mais de 15 min (Kapso voltando de pausa) se perde, com "mensagem velha" no log.
7. **Repetido:** pelo `message.id`, que está no corpo ASSINADO (as duas revisões: a `X-Idempotency-Key` não é assinada, e
   quem capturasse uma entrega a reenviaria com outra chave). Memória da instância (até 5.000 chaves, 20 min = a idade máxima
   mais a tolerância do futuro). Repetido: 200 `{ok:true, repetido:true}`. O descarte que vale entre instâncias vem no PR 2, com a tabela. Os
   cabeçalhos `X-Webhook-Event` e `X-Webhook-Batch` também não são assinados: o pior que trocá-los faz é a mensagem ser
   ignorada; o evento vai ao log só se casar com `[a-z._]{1,60}` (senão, "outro").
8. **200 rápido:** o `processar(mensagem)` (`{id, de, texto, tipo, numeroId, conversaId, nova}`, mais `semTexto: true` quando
   não é texto) roda em `ctx.waitUntil` (no servidor local e nos testes, aguardado). Erro dentro dele
   não muda a resposta: só log, sem conteúdo.

## O que o log pode ter

Evento, motivo, tamanho do texto, tipo da mensagem e os 12 primeiros caracteres do HMAC do número com o segredo do servidor
(para cruzar linhas sem guardar o número; o SHA-256 sem chave de um telefone se desfaz por força bruta, revisão de segurança). NUNCA o número, o texto, o nome nem o corpo.

## Fora deste PR

Responder e banco (PR 2), passagem para humano e prazo de guarda (PR 3), mídia, lote, templates fora das 24 h. Antes de ligar:
conferir que a regra de limite da zona na Cloudflare cobre `/api/whatsapp` (o freio da rota é por instância), e depois de
ligar, procurar no log do Worker "desligado: sem segredo" (ligada sem o segredo a rota fica 404 calada para fora; a Kapso
tenta de novo e pausa o webhook). Para o PR 2 (revisão de segurança, rodada 2): `numeroId` e `conversaId` aceitam `.`, `/`,
`+`, `=` e `:` (régua dos ids): montar a URL da API da Kapso SEMPRE com `encodeURIComponent` (ou régua própria
`[A-Za-z0-9_-]`), e tratar `text.body` como entrada não confiável (injeção de prompt, regra 6 do Zero).

## Pronto quando

Testes (vistos vermelhos antes) provam: desligado = 404 em todo método; sem segredo = 404 com aviso no log; assinatura errada, ausente, em maiúsculas trocada ou
de outro corpo = 401 sem chamar `processar`; assinatura certa + mensagem de texto = 200 e `processar` recebe
`{id, de, texto, tipo, numeroId, conversaId, nova}`; evento de status = 200 ignorado; lote = 200 ignorado; repetido = 200 sem segundo
`processar` (mesmo com outra `X-Idempotency-Key`); mensagem velha = 200 ignorado; erro no `processar` = 200 mesmo assim; log
sem número e sem texto; e a rota pelo roteador do Worker (o `ctx` chega).

## Ligar em produção (30/11, para o teste no sandbox da Kapso)

Decisão do dono (30/11 ~10h20, `01 Empresa/Decisões.md`): testar PRIMEIRO no número sandbox da Kapso (grátis; ele só conversa
com telefone cadastrado como teste); se o sandbox não entregar a mensagem ao webhook, o número real vira pergunta de gasto.

- `wrangler.jsonc`: `"WHATSAPP_LIGADO": "ligado"` no bloco da PRODUÇÃO. No staging e nas prévias de branch, `"WHATSAPP_LIGADO": ""`
  escrito (desligado): o webhook da Kapso aponta só para `https://beyonzero.com.br/api/whatsapp`; a prévia fica atrás do Access
  (a Kapso não passaria); ela roda o código de qualquer ramo empurrado; e ela não tem os segredos da Kapso. Ligar lá não serve ao
  teste e só abriria uma porta.
- **Achado ao ligar:** o transporte de produção (`api/_vendas/transporte.mjs`, PostgREST) tinha uma lista fechada de prefixos sem
  `whatsapp_`: toda função do Zap dava 22023 e a pessoa recebia só a frase fixa "Tive um problema". Os testes do Zap rodam no
  PGlite, que não passa por essa lista. Corrigido aqui, com teste que chama, pelo transporte de produção e um fetch falso, cada
  função que o código de `api/` pede ao banco. `desistencia_*` tem o mesmo defeito (outro fluxo, de dinheiro): PR próprio.
- Continua valendo: sem `KAPSO_WEBHOOK_SEGREDO` (32+) a rota é 404 em todo método; assinatura errada = 401 sem ler o corpo; sem
  `KAPSO_API_KEY` ou sem o banco, só anota no log; tetos de 30 respostas por número e 100 do canal em 24 h (o
  `WHATSAPP_TETO_DIA` não está no arquivo: vale o padrão do código); só responde a mensagem que a pessoa mandou (o único envio é o
  do responder do webhook; mensagem com mais de 15 min é ignorada): sempre dentro da janela de 24 h.
- **Desligar:** trocar `"ligado"` por `""` no bloco da produção (PR de uma linha, promovido). Mais rápido, pelo dono: pausar o
  webhook no painel da Kapso (a rota fica, mas nada chega). Rollback de versão na Cloudflare também desliga (a versão anterior
  não tem a var), sem desfazer migration.
- **O teste com o dono:** do celular cadastrado como teste no sandbox, ele manda "Oi, quero um site" ao número sandbox. Volta UMA
  mensagem: a linha de identificação ("Oi! Eu sou o Zero, o assistente virtual da Beyon Zero. Pode falar comigo do jeito que
  falaria com uma pessoa, eu entendo."), uma linha em branco e a resposta do Zero. A 2ª mensagem dele volta sem a linha. Se nada
  voltar: no log do Worker `beyon-zero-site`, procurar `[whatsapp]` (`desligado: sem segredo`, `recusado: assinatura`,
  `ignorado: formato` com o motivo, `receber falhou`, `sessão falhou`, `envio falhou`).
