# WhatsApp da Beyon pela Kapso: PR 2a, o Zero responde (desligado), 2026-11-29

## De onde vem

PR 1 (#324, no ar desligado): `/api/whatsapp` confere a assinatura, descarta repetido na memória da instância e entrega a
mensagem a um `processar` que só anota. Especificação: `docs/specs/2026-11-29-whatsapp-webhook.md`. Pedido do dono (28/11):
"Sim, pode reabrir o WhatsApp. Isso pode ser um baita ganho para a gente." Plano no cofre:
`01 Empresa/Plano - WhatsApp oficial e ser achado pelo Google e IAs 2026-11-28.md`.

Requisitos que vieram das revisões do PR 1: repetido DURÁVEL por `message.id` (chave única no banco); a mensagem guardada
ANTES de responder; `numeroId` só com `encodeURIComponent` na URL da Kapso; `text.body` é entrada não confiável (regra 6).

## O que este PR faz

O `processar` de verdade: a pessoa escreve no número da Beyon → o Zero responde pelo MESMO caminho do site.

1. **Guarda a mensagem antes de tudo** (`app.whatsapp_receber`): insere `message_id` numa tabela com chave única. Repetido =
   para aqui (vale entre instâncias). Texto da mensagem NÃO é guardado nesta tabela (só id, estado, horário).
2. **Pega a vez do número** (lease): a função marca o contato como ocupado por até 90 s. Se outra mensagem do mesmo número está
   sendo respondida, espera em passos curtos dentro do `waitUntil` (até ~60 s) e tenta de novo; sem a vez, a mensagem fica
   `falhou` com motivo `ocupado` no log (o PR 3 avisa o dono). Isso também serializa o refresh do visitante (o Supabase gira o
   refresh a cada uso: duas trocas ao mesmo tempo perderiam a sessão) e respeita a trava de "uma IA por vez" da conversa.
3. **O número é um visitante do Zero:** na 1ª mensagem, `visitantes.criar()` + `vendas_iniciar` (origem `mensagem`, fonte
   `whatsapp`), e o contato guarda `{visitante_id, conversa_id, refresh}`. Nas outras, `visitantes.renovar(refresh)` e o
   refresh NOVO é gravado na mesma chamada que devolve a vez. Refresh recusado (sessão perdida) = conversa nova, com log.
4. **Mesmo caminho do site:** um `Request` interno para `atender` de `api/vendas.mjs` (`acao=mensagem`, `{conversa_id,
   texto}`, `Authorization: Bearer <token>`). Valem todas as travas do Zero: reserva de IA, tetos por conversa, injeção, preço só
   da tabela, disjuntor, sombra. Nada de caminho paralelo.
5. **IP próprio por número:** os freios do Zero são por IP (`freioGeral`, freio de sessão, freio diário do banco pelo HMAC do
   IP, limite de login anônimo do Supabase). Todo Zap com um IP só dividiria o balde. Cada número ganha um endereço privado e
   estável, `fd00:<48 bits do HMAC do número com o segredo>::1` (ULA: nunca existe na internet; `normalizarIp` corta em /64 →
   um "IP" por número). O teto do canal inteiro fica à parte: `WHATSAPP_TETO_DIA` respostas por dia (padrão 200).
6. **Responde pela Kapso:** `POST https://api.kapso.ai/meta/whatsapp/v24.0/{encodeURIComponent(numeroId)}/messages`,
   `X-API-Key: KAPSO_API_KEY`, `{messaging_product:'whatsapp', to, type:'text', text:{body}}`, tempo limite 10 s. Texto até
   4.096 caracteres (o do WhatsApp); o Zero já fala curto.
7. **Mensagem que não é texto** (áudio, imagem): resposta fixa curta pedindo para escrever (sem IA).
8. **Erros do Zero** (429 do teto da conversa, 503 da tabela, 409 da etapa): a frase que o Zero do site mostraria (a `erro` da
   resposta, que já é texto para o cliente) vai pelo Zap. 5xx sem frase: resposta fixa "tive um problema aqui, me manda de novo
   daqui a pouco", e `falhou` no log.
9. Estado final da mensagem: `respondida` ou `falhou` (com motivo curto, sem conteúdo).

## Tabelas (migration nova, `privado`, só `service_role` pelas funções)

- `privado.whatsapp_contatos`: `numero` (texto 6-20 dígitos, único), `visitante_id`, `conversa_id`, `refresh` (segredo),
  `ocupado_ate`, `criado_em`, `ultima_em`. Retenção: 60 dias depois da última mensagem (o prazo das conversas de quem não fechou),
  na rotina diária; apagar o contato não apaga a conversa do Zero (que segue a retenção dela).
- `privado.whatsapp_recebidas`: `message_id` (único), `contato` (número), `recebida_em`, `estado`, `motivo`. Retenção 7 dias.
- Funções `app.whatsapp_receber`, `app.whatsapp_pegar_vez`, `app.whatsapp_devolver_vez`, `app.whatsapp_marcar`,
  `app.whatsapp_contar_dia`, `app.rotinas_whatsapp` (faxina): `security definer`, `search_path = ''`, execução só para
  `service_role`.

## O que fica para o PR 2b e o PR 3

- **2b:** o Zero sabe que está no WhatsApp (sem tela: nada de cartões, planta, toques, "veja abaixo"; valor por extenso; link do
  `/orcamento` para os passos do pedido; aviso de IA na 1ª resposta), com roteiros de Zap na avaliação com IA real. Até lá o
  canal fica desligado e só roda em teste.
- **PR 3:** passagem para humano (o dono responde pelo painel da Kapso e o Zero para naquela conversa), aviso ao dono de falha.
- O link de retomada do site TIRA o acesso do visitante antigo (`vendas_usar_retomada`): o Zap nunca manda esse link. A ponte
  Zap → site fica para o 2b.

## Configuração nova

`KAPSO_API_KEY` (segredo), `WHATSAPP_TETO_DIA` (opcional). Continua tudo atrás de `WHATSAPP_LIGADO=ligado` e do segredo do webhook.

## Pronto quando

Testes (vistos vermelhos) contra o banco real (PGlite + migrations) e a Kapso falsa: 1ª mensagem cria visitante, conversa e
contato e responde; 2ª reaproveita e grava o refresh novo; repetido no banco não responde de novo (outra instância); duas
mensagens do mesmo número ao mesmo tempo são respondidas em ordem, sem perder a sessão; refresh recusado = conversa nova;
cada número com IP próprio (dois números não dividem o freio); teto do dia; áudio = resposta fixa sem IA; erro com frase do
Zero vai ao Zap; Kapso fora do ar = `falhou` sem lançar; URL da Kapso com `encodeURIComponent`; nada de número, texto ou refresh
no log; faxina apaga o que venceu.
