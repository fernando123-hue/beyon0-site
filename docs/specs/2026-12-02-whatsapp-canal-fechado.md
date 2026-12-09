# WhatsApp: canal fechado e fornecedor intermediário fora do repositório, 2026-12-02

Substitui, no que for porta de entrada, envio e configuração, as especificações de 29/11 e 30/11
(`2026-11-29-whatsapp-*.md`, `2026-11-30-zap-pedido-aceite.md`), que ficam como histórico.

## Decisão

Dono, 02/12 à tarde (`01 Empresa/Decisões.md`): a Kapso sai; o WhatsApp volta mais tarde pela **API oficial direta da
Meta**. Faz-se já o que tem volta (canal desligado e código fora; tudo fica no git). Apagar conta, projeto e senhas fora
do repositório não tem volta e pede confirmação à parte.

## O desenho: tirar a porta, guardar a conversa

| Parte | Antes | Agora |
|---|---|---|
| `/api/whatsapp` | rota ligada na produção | **não existe**: 404 como qualquer nome desconhecido |
| `api/whatsapp.mjs` (porta) | recebia o aviso | removido (e a linha em `cloudflare/rotas.mjs`) |
| `api/_whatsapp/entrada.mjs` (assinatura e formato) | do fornecedor | removido |
| `api/_whatsapp/kapso.mjs` (envio) | do fornecedor | removido |
| `api/_whatsapp/responder.mjs`, `saida.mjs` (conversa) | usados pela porta | ficam, sem ninguém que os importe no Worker |
| Banco (2 migrations, tabelas, funções) e faxina diária | em uso | iguais: **nenhuma migration nova, nada apagado** |
| `WHATSAPP_LIGADO` | `"ligado"` na produção | `""` nos três blocos do `wrangler.jsonc` |
| Variáveis do fornecedor e `WHATSAPP_TETO_DIA` | no `.env.example` | removidas |
| `privacidade.html` | item do atendimento automático | item e citação removidos; data e `lastmod` de 02/12 |

Por que tirar a rota em vez de só desligar a chave: sem porta, a conferência de assinatura não tem o que conferir. E assim
**nenhuma variável religa o canal**, mesmo com os segredos antigos ainda no Worker (provado em
`docs/testes/whatsapp.test.mjs`). `WHATSAPP_LIGADO` continua escrita, vazia, só como registro: hoje nenhum código a lê.

Falha fechado: `criarResponder` **não nasce sem remetente** (`envio.enviarTexto`). Sem isso, uma ligação incompleta
guardaria a mensagem e pagaria o Zero sem ter como responder.

## O que a porta nova (API direta da Meta) precisa trazer

O código removido está no git (`git show 2a177f74:api/whatsapp.mjs`, e o mesmo para `api/_whatsapp/entrada.mjs` e
`api/_whatsapp/kapso.mjs`). As garantias abaixo moravam nele e **não estão mais no repositório**:

- **Porta:** desligada ou sem segredo = 404 em todo método (rota oculta, sem `allow`; o mecanismo `oculta` do roteador
  saiu junto, por ficar sem uso e sem teste: volta com `git show 2a177f74:cloudflare/rotas.mjs`, e com teste); só a
  palavra exata liga; freio por IP antes da assinatura, com no máximo uma linha de log por minuto; `Content-Length`
  grande recusado antes de ler e corpo de no máximo 64 KB; 200 rápido e o trabalho no `waitUntil`; staging e prévias
  desligados; nenhum segredo em `vars` do `wrangler.jsonc`.
- **Quem mandou:** o pedido GET de verificação com senha e a assinatura `X-Hub-Signature-256` sobre o corpo cru, em tempo
  constante; segredo do webhook com 32+ caracteres. Formato e eventos são os da Meta, não os antigos.
- **O que entra:** só mensagem recebida (status, entrega, leitura e eco da própria mensagem são ignorados); lote com no
  máximo 50 itens; texto com no máximo 4096 caracteres; formato conferido de id, tipo, remetente e id do número; leitura
  só de propriedades próprias do corpo. O canal só responde: nenhuma rotina, cron ou outra rota envia, e vale a janela de
  24 h.
- **A mensagem entregue ao responder:** `{ id, de, texto, tipo, numeroId, conversaId, nova, horario, semTexto }`. `de` só
  com dígitos, sem `+`, ou nulo quando o número não vem (o responder ignora e registra). `semTexto: true` para áudio, imagem e o que não for texto. **`horario` é obrigatório**, vem do
  corpo assinado e vai em milissegundos (a Meta manda segundos). Sem ele o responder usa a hora do processamento, e um
  "aceito" mandado antes de a pessoa receber o texto do aceite passa a valer. O PR que reabrir faz o responder recusar o
  "aceito" sem `horario` numérico, com teste.
- **Idade e repetidos:** a regra antiga descartava mensagem com mais de 15 min ou mais de 5 min no futuro. A Meta reenvia
  por dias e em lote: decidir a idade de novo. Repetido pelo id da mensagem do corpo assinado (nunca por cabeçalho),
  marcado só depois da assinatura válida; o descarte durável já está no banco.
- **Log:** sem número, texto, id da mensagem nem corpo; número só como resumo com HMAC; cabeçalho não assinado só depois
  de filtrado; erro do processamento só com o nome.
- **Remetente:** destino só com 6 a 20 dígitos; recusa texto vazio; corta em `TEXTO_MAX_ENVIO`; id do número sempre com
  `encodeURIComponent`; tempo limite próprio que caiba em `ENVIO_MS` (5 s), porque o responder não corta o envio por fora;
  falha como `ErroEnvio` com motivo `^[a-z0-9 _-]{1,40}$` (regra do banco); devolve `{ ok: true, id }` (id da mensagem
  enviada, só no formato `^[A-Za-z0-9._:=+/-]{1,200}$`, ou `null`).
- **Ligação com o Zero:** `atender(req, env, 'POST', undefined, ctx, OPCOES_ZAP)`, o transporte e os visitantes de
  sempre, um segredo de 32+ caracteres para o `segredo` do responder e, se quiser, o teto do canal por variável.
- **Antes de cliente real:** passagem para uma pessoa dentro do WhatsApp (ainda não existe) e o item de volta no aviso de
  privacidade, com o caminho verdadeiro.
- **Testes:** `docs/testes/whatsapp.test.mjs` prova hoje que o canal está fechado; o PR que reabrir o troca pelas provas da
  porta nova.

## Dados que já estavam no banco

Nada é apagado por esta mudança. A faxina diária (`api/rotinas.mjs` → `rotinas_whatsapp`) continua: mensagens recebidas
e marcas de aceite em 7 dias, contatos 60 dias depois da última mensagem. As conversas do Zero seguem o prazo do
orçamento, e o mesmo vale para um pedido feito pelo WhatsApp (o telefone fica como contato). O registro `aceite_zap`
(evento do funil, com os ids das duas mensagens) **não tem apagamento automático** que se confirme nas migrations: entra
na contagem somente leitura antes de promover, e se houver alguém que não seja número de teste o apagamento é decidido à
parte. O canal só foi ligado para teste, num número de teste restrito a telefone cadastrado.

## Verificação

`docs/testes/whatsapp.test.mjs` (visto vermelho antes da mudança: 6 de 8 falhavam): 404 igual a rota inexistente em todo
método e ambiente, pelo roteador e pela entrada do Worker, sem rede; o Worker não carrega nada de `api/_whatsapp/`;
nenhum remetente nem endereço de envio no código; o responder não nasce sem remetente; o transporte de produção segue
aceitando as funções do banco. A conversa e o banco continuam cobertos pelos outros `whatsapp-*.test.mjs` e por
`zap-identificacao.test.mjs`, agora com remetente de mentira.

Vale na produção só depois da promoção (`docs/PROCESSO.md`). Voltar atrás: reverter o PR (a chave volta a `"ligado"`).

## A porta nova da API oficial da Meta (09/12/2026)

`api/whatsapp.mjs` + a linha em `cloudflare/rotas.mjs` (com o interruptor `oculta` de volta) + `docs/testes/whatsapp-porta.test.mjs`.
O canal **continua fechado**: a rota só existe com `WHATSAPP_LIGADO` igual a `ligado` E com as cinco peças abaixo; faltando qualquer uma,
404 em todo método, igual a rota inexistente. Ligar é decisão do dono, em PR próprio de uma linha.

| Peça (segredo do Worker, nunca em `vars`) | Para quê |
|---|---|
| `META_APP_SEGREDO` (32+) | assinatura `X-Hub-Signature-256` do corpo cru |
| `META_VERIFICACAO` (32+) | a senha da verificação do webhook (GET) |
| `META_TOKEN` | o token do envio (Graph API) |
| `META_NUMERO_ID` | o `phone_number_id` do nosso número: mensagem de outro número é ignorada |
| `WHATSAPP_RESUMO_SEGREDO` (32+, DIFERENTE dos dois primeiros) | o `segredo` do responder (resumo do número) |
| `META_VERSAO_GRAPH`, `WHATSAPP_TETO_DIA` (opcionais) | versão da Graph (padrão v26.0, conferida na doc em 09/12/2026: a v21.0 sai do ar em 21/01/2027) e teto de respostas em 24 h |

Decisões deste PR:
- **Teto do corpo: 1,5 MiB** (era 64 KB). No pior caso (JSON com escape unicode, 6 bytes por caractere fora do ASCII) um lote de 50 mensagens de 4096 caracteres tem cerca de 1,26 MB; abaixo disso seria 413 e a Meta reenviaria em vão. Provado no teste com o corpo escapado, na fronteira (exato passa, +1 não) e com o 413 antes da assinatura. O custo do teto alto é a leitura do corpo antes do freio por IP (o roteador lê em fluxo e recusa acima do teto; o freio vem depois): **a regra de limite da zona na Cloudflare precisa cobrir `/api/whatsapp` antes de ligar** (`docs/fundacao/02-OPERACAO.md` §4.3). Atenção: a regra atual (todo `/api/*`, 10 pedidos em 10 s por IP) vale para a Meta também, que manda de poucos IPs e em rajada; antes de ligar, conferir se ela barra o webhook (a Meta reenvia o que falha, mas rajada barrada atrasa as respostas) e, se barrar, dar a `/api/whatsapp` uma regra própria mais folgada. É passo do dono na Cloudflare (2 etapas).
- **"aceito" sem `horario` numérico não vale**: segue como texto comum para o Zero (`responder.mjs`, com teste visto vermelho).
- **Repetido**: primeira barreira na memória da instância (marcada só depois da assinatura); se o trabalho lançar, o id é esquecido (higiene). A que garante é o `message_id` único no banco.
- **200 rápido**: o Zero trabalha no `waitUntil`; o responder trata a própria falha dentro do orçamento. A Meta só reenvia quando NÃO recebe 200, então não há "reenvio da Meta" depois do 200: se o banco não guardar a mensagem, o responder pede à pessoa que mande de novo (id novo).
- **Limite conhecido do aceite**: o "aceito" usa a hora da última mensagem do lote (`m.horario`), não a da mensagem "aceito" escolhida; só errado se a "aceito" pendente vier de um lote anterior e a última já não estiver pendente (raro, afeta só a prova do aceite). Fechar de vez pede o banco devolver a hora de cada pendente.
- **Lote acima de 50 mensagens** é descartado com 200 e linha de log (sem conteúdo): a Meta não reenvia. Improvável; revisar se aparecer no log.
- **JEV em sombra**: já vale no canal, porque a conversa passa pelo mesmo `atender` do site (liga com `JEV_SOMBRA=1`); o código decide, o JEV só dá a segunda opinião.
- **Risco aberto, não tratado aqui**: a Meta documentou em novembro de 2026 o identificador de usuário por empresa (BSUID) no webhook de mensagens. Se o `from` (telefone) deixar de vir para quem usa nome de usuário, `de` fica nulo e o responder ignora e registra (nunca responde errado). Conferir com o número de teste antes de ligar.
- **Falta antes de cliente real**: passagem para uma pessoa dentro do WhatsApp e o item de volta na `/privacidade` (ambos pedem o sim do dono).
