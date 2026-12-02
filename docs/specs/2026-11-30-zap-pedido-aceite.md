# Venda pelo Zap, etapa Z1: o pedido e o aceite pela conversa (spec v2, 30/11)

> **HISTÓRICO desde 02/12:** o canal foi fechado e o fornecedor intermediário saiu do repositório (porta, assinatura, envio e
> variáveis). O estado que vale está em `2026-12-02-whatsapp-canal-fechado.md`. A conversa e o banco descritos aqui ficaram guardados.

## De onde vem

Decisão do dono (29/11): o Zero fecha a venda inteira pelo WhatsApp, do pedido até a confirmação automática do pagamento, incluindo os três modelos, a escolha e o Pix. Mais tarde entra o áudio. As etapas estão em `docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md`, seção "Fechar o pedido"; esta é a Z1.

No site, o pedido nasce na ação `detalhes` (api/_vendas/fluxo-pedido.mjs). Ela recebe o negócio, o que vende, o nome, o telefone e o aceite com versão e hash, e grava em `vendas_registrar_detalhes_com_aceite`. Essa função chama `vendas_iniciar_geracao`, e a etapa vira `gerando`. No Zap não há formulário nem tela do aceite.

A v1 desta spec foi revisada antes do código (arquiteto, APROVA COM AJUSTES). Os ajustes estão incorporados aqui, com o número do achado entre colchetes.

## Princípio

O Zero conversa e junta o que falta. O código cuida de tudo o que é compromisso:
- o texto do aceite, que vai como foi gravado, com hash;
- a marca de que o aceite foi entregue;
- a leitura do "aceito";
- o telefone;
- a gravação do pedido.

O modelo nunca grava o pedido, nunca vê o número e nunca escreve as chaves do código.

## Partes (dois PRs; o canal segue DESLIGADO)

### Z1a — servidor

1. **O texto do aceite do Zap, versão `a2`.** Fica em `ACEITE_ZAP`, em `js/orcamento-rotulos.js`; `R.ACEITE` continua sendo o `a1` da tela [7]. O texto diz quais são os dados [4a]: o nome do negócio, o que vende, como a pessoa quer ser chamada e este número de WhatsApp. Também diz:
   - para que servem: preparar os três modelos e avisar por aqui;
   - que não vendemos;
   - que usamos empresas que fazem o serviço funcionar, com a lista em beyonzero.com.br/privacidade;
   - os prazos de apagar: a conversa em 2 meses, o contato em 12, ou antes, se pedir.

   A frase das redes sai, porque a Z1 não junta redes [4b]. O texto termina com "Para seguir, responda ACEITO." Ele não tem nada que `paraOZap` mude: um teste confere `paraOZap(a2) === a2`, e o responder o manda sem passar pela troca de textos [4d].
2. **`privacidade.html`** ganha o atendimento pelo WhatsApp: o provedor do número oficial e a Meta, o que fica guardado (número, mensagens até serem respondidas e a conversa), os prazos e como pedir para apagar [4c].
3. **`aceite.mjs` com versão por canal** [7]:
   - `aceiteVigente(versao, canal)`: no site vale só a `a1`, no Zap só a `a2`;
   - `hashDoAceite(versao)` faz o SHA-256 do texto daquela versão;
   - `criarAcoesDoPedido` recebe o `canal` e grava a versão conferida e o hash dela;
   - as frases de recusa do pedido que falam de tela ou de WhatsApp (`ACEITE_MUDOU`, telefone, fila cheia, regulado) ganham versão de Zap.
4. **A ação interna `pedido-zap`.** Fica numa tabela própria, consultada só quando `opcoes === OPCOES_ZAP` (o objeto em si). Pela rota pública ela não existe e devolve 404 [1 da revisão].
   - Corpo: `{ conversa_id, telefone, aceite: { versao, enviado_em, mensagem_id }, aceito: { mensagem_id, em } }`. O telefone e as marcas vêm do responder, nunca do modelo.
   - Exige:
     - conversa do visitante, nascida no WhatsApp (`origem_fonte`);
     - sem pedido ainda (`est.pedido`) [6];
     - `pedido_zap` presente, com a marca de entrega do aceite gravada pelo responder [2];
     - `pedido_zap` com a mesma marca da estimativa e do negócio de quando foi preparado [5];
     - aceite enviado há menos de 24 h, com versão igual à vigente no Zap (outra versão: devolve `reenviar`) [2].

     Se faltar qualquer uma dessas: 409 `sem_pedido`, sem frase de tela.
   - Monta o corpo do `detalhes` e passa pelo MESMO caminho: `validarDetalhes`, os freios por telefone e IP, a triagem e o banco. Vão `aceite_versao: 'a2'` e o hash dela.
   - Grava o evento `aceite_zap` com os ids das duas mensagens (a do aceite e a do "aceito"), os horários, a versão e o hash, sem texto [3].
   - Devolve `{ codigo, status }`.
5. **Telefone** [10]: número do Brasil (+55) com 12 dígitos e celular (começa de 6 a 9) ganha o 9. Assim o freio por telefone reconhece o mesmo número vindo do site.
6. **A conversa segue depois do pedido** [1]:
   - no canal Zap, a lista das etapas abertas inclui `gerando` (o site não muda);
   - o `passoDoZap` troca o texto de `gerando` por: os modelos estão sendo feitos e ela recebe aqui quando ficarem prontos, sem prometer hora; dúvidas, responda curto.

   O "aceito" e a frase de pedido feito entram no histórico da conversa, com `vendas_registrar_turno` ou o equivalente, para o Zero saber que o pedido existe (pergunta 5 da revisão).

### Z1b — conversa

7. **A ferramenta `preparar_pedido`**, só no Zap, no lugar do `pedir_contato`. Só existe com o preço aberto e exige estimativa, como o `pedir_contato` [8].
   - Recebe `negocio` (2 a 60 caracteres), `vende` (3 a 200) e `nome` (até 60), com os limites de `TEXTOS`.
   - O código valida e grava em `pedido_zap` (em `CHAVES_DO_CODIGO`): `{ negocio, vende, nome, em, marca }`. A `marca` é o hash da estimativa e do negócio.
   - A resposta de `mensagem` ganha `anexo: 'aceite'`.
8. **O prompt e o ESTADO** [9]. O `BLOCO_ZAP` e as `trocasZap` deixam de mandar o link do /orcamento e passam a dizer: "pergunte o que falta (o nome do negócio, o que vende, como a pessoa quer ser chamada) e chame preparar_pedido". Com o aceite enviado e esperando, o ESTADO diz: "o texto do aceite já foi; espere o ACEITO, tire dúvidas, não chame de novo, a não ser que algo mude". O teste que varre o funil do Zap cobre esses estados.
9. **O responder** [2, 11, 12]:
   - depois da fala com `anexo: 'aceite'`, manda o aceite numa mensagem própria. A mensagem começa pelo resumo ("Negócio: … / O que vende: …"), que está fora do texto com hash, e segue com o texto `a2` exato;
   - só grava a marca de entrega depois que o envio der certo, guardando versão, horário e id da mensagem na Kapso;
   - o orçamento de tempo reserva 2 envios; se não houver tempo, não manda o aceite e não grava a marca (o Zero manda de novo na próxima);
   - no turno seguinte, se a mensagem juntada for só um "aceito", chama `pedido-zap` antes do Zero. O "aceito" vem de uma lista fechada: aceito, concordo, de acordo, sim aceito, ok aceito, com pontuação e maiúsculas, e nada mais;
   - com `{ codigo }`: manda a frase fixa de pedido feito;
   - com `reenviar`: manda o aceite vigente de novo;
   - com `sem_pedido`, ou se não for um "aceito": turno normal do Zero.
10. **Avaliação com IA real** `--canal zap`: um roteiro novo, do "quero seguir" ao "aceito". Testa se o Zero pede o que falta, chama `preparar_pedido` uma vez e não pede de novo enquanto espera.

## Fora desta etapa

- Z2: gerar no servidor e mostrar os três modelos. Hoje, no modo 'api', quem gera é o navegador. O pedido da Z1 fica em `gerando` e ocupa a fila: aceito com o canal desligado.
- Z3: escopo e confirmação. Z4: Pix. Z5: aviso de pagamento pelo número. Z6: áudio.

## Pronto quando (cada parte com os seus testes)

- **Z1a:**
  - `pedido-zap` cria o pedido com `a2`, o hash e o telefone do número, e grava o evento `aceite_zap`;
  - dá 404 pela rota pública;
  - dá 409 `sem_pedido` sem a marca de entrega, com marca de mais de 24 h, com estimativa ou negócio mudados, quando o pedido já existe e quando a conversa não nasceu no WhatsApp;
  - dá `reenviar` quando a versão mudou;
  - o freio por telefone vale e o número de 12 dígitos ganha o 9;
  - depois do pedido, uma mensagem no Zap é respondida pelo Zero e a sessão continua;
  - a `a1` do site continua igual (hash fixo) e `paraOZap(a2) === a2`.
- **Z1b:**
  - a ferramenta só existe no Zap, com o preço aberto e com estimativa;
  - o modelo não escreve nem vê `pedido_zap`;
  - o anexo vem depois da fala, e a marca só é gravada se a entrega der certo;
  - o "aceito" segue a lista fechada ("aceito, mas antes uma dúvida" vai ao Zero);
  - cabem os 2 envios no orçamento;
  - o ESTADO de espera não tem nada de tela.
- Cada parte com sabotagens das travas, vistas vermelhas, e revisão técnica e de segurança. A segurança olha a LGPD art. 8º (prova do consentimento), a ação interna e o telefone. Na Z1b, a avaliação com IA real.

## Z1b: desenho do código (30/11, antes de começar)

1. `api/_vendas/consultor.mjs`:
   - ferramenta `preparar_pedido` só no Zap, entrando em `FERRAMENTAS_DE_PRECO`, ou seja, só com o preço aberto;
   - o `BLOCO_ZAP` e as `trocasZap` trocam o "mande o link do /orcamento" por "pergunte o que falta e chame preparar_pedido";
   - no Zap, com `pedido_zap` no briefing e ainda sem pedido, o `proximoPasso` diz: "o texto do aceite já foi; espere o ACEITO; tire dúvidas; não chame de novo, a não ser que o caso mude".
2. `api/_vendas/agente.mjs`, a chamada `preparar_pedido`:
   - exige a estimativa JÁ gravada (`conversa.estimativa`) e nenhuma estimativa nova no mesmo turno, porque a marca usa o id da estimativa gravada; nesse caso a resposta é "diga o valor antes";
   - valida `negocio`, `vende` e `nome` (limites de `TEXTOS`, `textoLimpo` e `redigir`);
   - devolve `preparar_pedido` no resultado do turno.
3. `api/_vendas/fluxo.mjs`, no turno:
   - com `r.preparar_pedido`, o canal Zap e o preço aberto, grava `briefing.pedido_zap = { negocio, vende, nome, em, marca }`, com a marca calculada a partir de `est.estimativa` e do briefing final do turno;
   - a saída ganha `anexo: 'aceite'` e `resumo_pedido: { negocio, vende }`.
4. `api/_whatsapp/kapso.mjs`: `enviarTexto` devolve o id da mensagem (`messages[0].id`). Sem o id, gera um id próprio (`kapso.sem-id.<uuid>`) e registra no log.
5. `api/_whatsapp/responder.mjs`:
   - depois da fala do Zero com `anexo`, se ainda couber o tempo de um envio, manda o resumo (passado por `paraOZap`) seguido do texto `a2` exato, e grava `whatsapp_aceite_entregue` com o id e o hash;
   - antes do Zero, se o texto juntado for só um "aceito" (lista fechada), chama `pedido-zap` com o id da última mensagem e `aceito_em` = a hora em que o Worker processa, que é depois da entrega, porque a pessoa só responde depois de receber;
   - com `codigo`: a frase fixa de pedido feito;
   - com `reenviar`: o aceite de novo;
   - com `sem_pedido`: o Zero.
6. Testes:
   - unidade da ferramenta e do ESTADO;
   - o responder com um Zero falso que devolve `anexo`, e o "aceito";
   - o caminho inteiro com o `atender` de verdade, com uma IA que chama `preparar_pedido` (simulador com roteiro, se houver);
   - sabotagens;
   - a avaliação com IA real `--canal zap` num roteiro novo.
