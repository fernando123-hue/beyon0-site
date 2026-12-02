# WhatsApp da Beyon pela Kapso: PR 2a, o Zero responde (desligado), 2026-11-29

> **HISTÓRICO desde 02/12:** o canal foi fechado e o fornecedor intermediário saiu do repositório (porta, assinatura, envio e
> variáveis). O estado que vale está em `2026-12-02-whatsapp-canal-fechado.md`. A conversa e o banco descritos aqui ficaram guardados.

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

## Rodada 1 das revisões (técnica, segurança e banco, 29/11): o que mudou no desenho

As três APROVARAM COM RESSALVAS. O achado ALTO (técnica) e médio (segurança): o `waitUntil` da Cloudflare corta o trabalho 30 s
depois do 200 (doc conferida: "up to 30 seconds after the response is sent", tempo dividido entre todos os waitUntil do pedido).
Esperar a vez por até 60 s não cabia. O desenho novo:

- **Orçamento de 25 s** por entrega; o Zero tem tempo limite (o que sobra do orçamento menos 5 s para a Kapso, que tem 5 s).
- **A fila do número:** toda mensagem é guardada COM o texto (apagado ao responder; pendente com mais de 1 h vira `falhou: sem
  resposta` na rotina). Quem pega a vez lê TODAS as pendentes do número e manda UM turno ao Zero com elas juntas (até 1.900
  caracteres por turno; até 3 rodadas, enquanto couber no orçamento). Quem não pega a vez tenta em passos de 1,5 s enquanto ainda
  sobrar tempo para um turno; sem a vez, a mensagem fica pendente e é respondida junto (por quem tem a vez ou pela próxima).
- **O lote do buffer da Kapso é aceito** (o PR 1 o ignorava): a rajada "oi" + "quero um site" chega junta e vira um turno só.
  Ligar o buffer no painel da Kapso (janela curta) faz parte do "antes de ligar".
- **A vez:** 45 s (maior que o corte de 30 s: quem foi cortado solta sozinho) com TOKEN DE POSSE; só quem pegou devolve e lê as
  pendentes (revisão de banco).
- **Tetos:** por número (30 em 24 h) ANTES do teto do canal; o barrado pelo do número não conta no do canal (um chip só não cala
  os outros). Teto do canal padrão 100 em 24 h (custo do canal limitado a poucos dólares por dia: não derruba os US$ 25/dia do
  Zero do site; revisão de segurança).
- **A pessoa nunca fica sem resposta:** falha antes do Zero (renovar/criar/vendas_iniciar), Zero que quebra ou demora = frase
  fixa. A frase do próprio Zero só vai ao Zap para 409/429/503 (limite, etapa); 401, 404, 413, 415 e 400 são frases de tela →
  frase fixa. 401, 404 e 409 limpam a sessão (a próxima mensagem abre conversa nova).
- **Sem visitante órfão:** o visitante criado é guardado já (visitante + refresh, sem conversa) e reaproveitado se a conversa não
  abriu. Estados válidos da sessão no banco: nada, visitante+refresh, ou os três.
- Reação, figurinha não suportada e mensagens de sistema: silêncio (nem guarda).
- Casts do banco com 22023; `marcar` recusa estado nulo e valida os ids.
- Riscos aceitos e registrados: o refresh fica em texto na tabela fechada (60 dias); confirmar com o projeto real que o Supabase
  aceita `Sb-Forwarded-For` com ULA (senão todos os números dividem 30 logins anônimos por hora); BSUID sem número não tem como
  ser respondido.

## Rodada 2 das revisões (técnica, segurança e banco, 29/11): o que mudou

As três APROVARAM COM RESSALVAS; a técnica pediu corrigir antes de ligar três médias. O desenho novo:

- **Tomar antes de perguntar:** estado novo `tratando`. Quem tem a vez lê as pendentes, TOMA as que vai mandar
  (`app.whatsapp_tomar`, com a posse; só as `recebida` do número) e só as tomadas vão ao Zero. Uma tomada não é lida de novo:
  se a marca final falhar no banco, o Zero não responde a mesma mensagem duas vezes (técnica, 2).
- **Sem a vez a tempo, desiste com a frase fixa:** quem não pegou a vez marca como `falhou: sem vez` só as SUAS que ainda estão
  `recebida` (`so_pendente`) e manda a frase fixa. As que quem tem a vez já tomou seguem com ele, sem "problema" em cima da
  resposta (técnica, 1; segurança, 4; banco, 7).
- **A sessão também cabe no orçamento:** `abrirSessao` corre com o mesmo tempo limite do Zero; se não abre (Auth preso,
  `criar` nada, `vendas_iniciar` quebra), as pendentes viram `falhou: sem sessao` e a pessoa recebe a frase fixa. A velha não
  vai junto da nova quando ela mandar de novo (técnica, 4 e 7).
- **Pendentes só com texto:** as sem texto (áudio cuja marca falhou) não entram na fila e não escondem as novas (técnica, 3).
- **O estado final só sai de recebida/tratando:** uma respondida não volta a falhou (banco, 2).
- **Tetos rígidos:** `whatsapp_receber` confere os tetos com uma trava de transação (`pg_advisory_xact_lock`): a concorrência
  não fura mais o teto (segurança, 2; banco, 1). O volume do canal é baixo: serializar custa nada.
- **O banco não guardou a mensagem:** frase fixa (a Kapso não manda de novo; técnica, 5).
- **Alerta a 80% do teto do canal** no log (segurança, 1). A recolha de pendentes velhas passa a pegar também as tomadas de
  quem foi cortado.
- Robustez do banco: o prazo da vez sem depender de curto-circuito do `or`; a lista de ids validada numa função só
  (`privado.whatsapp_ids`, elemento que não é texto = 22023).

Riscos aceitos e registrados nesta rodada:
- **Canal calado por poucos números** (segurança, 1): o teto do canal conta mensagens; 4 chips com 25 mensagens enchem os 100 do
  dia. Exige chips de verdade, o teto por número limita cada um, o alerta de 80% avisa; reservar parte do canal para conversas
  já abertas fica para depois de ver o uso real (o PR 3 leva o alerta ao dono).
- Barradas gravam uma linha por mensagem até a retenção de 7 dias (banco, 3): o índice de `recebida_em` mantém o custo.
- A migration não é reexecutável (banco, 6): roda uma vez numa transação pelo SQL Editor; rodar de novo falha no 1º `create`,
  sem efeito.
- Vários números no mesmo lote dividem o orçamento (técnica, 6): o buffer da Kapso agrupa por conversa; quem fica sem a vez
  ganha a frase fixa.
- 409 limpa a sessão e reinicia os limites da conversa (segurança, 5): o teto de 30/24 h por número limita o efeito.

## Rodada 3 das revisões (técnica; banco e segurança, 29/11): o que mudou

As duas APROVARAM COM RESSALVAS (nada alto; banco sem médio). Tratado:

- **Sessão que estoura o prazo segue rodando:** o `renovar` que termina depois do tempo limite trazia o refresh novo que
  ninguém gravava (o antigo já foi consumido: conversa nova na próxima mensagem). Agora, no estouro, espera uma folga de 3 s
  (cabe antes do corte de 30 s) e grava o que ela trouxer (técnica, 1).
- **Tomada de quem foi cortado:** a tomada guarda a posse. Devolver a vez fecha as PRÓPRIAS tomadas que ficaram sem marca final
  como `falhou: sem marca` (não sabemos se a resposta saiu: voltar à fila arriscaria resposta dobrada). Se a vez VENCEU (quem
  tomou foi cortado no meio, a vez de 45 s é maior que o corte de 30 s), a próxima vez do número devolve essas tomadas à fila e
  elas são respondidas com a próxima mensagem (técnica, 2; banco, 1).
- **Sobra da própria entrega:** o que não coube no tempo ou nas 3 rodadas ganha a frase fixa (`falhou: sem tempo`), em vez de
  ficar mudo até a recolha (técnica, 3).

Riscos aceitos: a pessoa cuja mensagem foi tomada por uma instância cortada só recebe a resposta quando escrever de novo
(raro: o orçamento de 25 s fica abaixo do corte); `desistir` que falha no banco deixa a velha na fila (vai junto da próxima;
técnica, 4); a trava do `receber` não tem teste de concorrência (PGlite é um processo só; a conferência é do revisor de banco:
`xact_lock` solta no commit, certa para o pooler em modo transação); a contagem por número soma as barradas (quem inunda
continua barrado enquanto insiste: intencional).

## Rodada 4 da revisão técnica (29/11): o orçamento cai para 23 s

APROVA COM RESSALVAS. A média: com 25 s, o último turno no fim do orçamento + a frase da sobra com a Kapso lenta (5 s) passava
dos 30 s do corte, e a frase se perdia. O orçamento é agora **23 s** (as menções a "25 s" acima valem como 23 s). Um teste soma o
pior caso com 2 s para o banco: sobra (23 + 2 + 5 = 30) e sessão estourada (23 − 5 + 3 + 2 + 5 = 28) cabem no corte. Desistir
vai em blocos de 20 (um lote com mais de 20 do mesmo número desiste de todas). Registrado: o envio é "pelo menos uma vez": a
instância cortada depois do envio e antes da marca faz a próxima vez responder de novo (janela de milissegundos).
