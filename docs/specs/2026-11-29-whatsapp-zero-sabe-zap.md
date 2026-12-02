# WhatsApp da Beyon pela Kapso: PR 2b, o Zero sabe que está no Zap (desligado), 2026-11-29

> **HISTÓRICO desde 02/12:** o canal foi fechado e o fornecedor intermediário saiu do repositório (porta, assinatura, envio e
> variáveis). O estado que vale está em `2026-12-02-whatsapp-canal-fechado.md`. A conversa e o banco descritos aqui ficaram guardados.

## De onde vem

PR 2a (#326, no ar desligado): o número é um visitante do Zero e a mensagem passa pelo mesmo `atender` do site. Mas o Zero
fala "de tela": o prompt cita botão, cartão, mapa do caso, passos do pedido abertos logo abaixo, e diz que "o site da Beyon
não tem WhatsApp". No Zap nada disso existe. Este PR faz o Zero saber onde está, sem mudar uma vírgula do Zero do site.

## O que muda

1. **O canal é do servidor, não do visitante.** `atender(request, env, metodo, deps, ctx, { canal })`: só a chamada interna do
   WhatsApp (`api/whatsapp.mjs`) passa `canal: 'zap'`. Nenhum cabeçalho, campo do corpo ou parâmetro da URL liga o modo Zap:
   o visitante do site não consegue trocar o prompt nem desligar a planta.
2. **Com `canal: 'zap'`:** sem planta nem leitura (as ferramentas que desenham na tela), sem `pedir_contato` (abre os passos do
   pedido na tela) e sem `encaminhar_diagnostico` (mostra o botão do recado). Ficam `atualizar_briefing`, `estimar` e
   `sugerir_solucao_ia`. As travas do Zero (preço só da tabela, injeção, regulados, tetos, disjuntor) são as mesmas.
3. **Prompt:** o do site fica IDÊNTICO (prefixo de cache e teto de tamanho). No Zap, um bloco "VOCÊ ESTÁ NO WHATSAPP" entra no
   fim do prompt e vale por cima do que fala de tela: sem botão, cartão, mapa nem "abaixo"; o valor vai escrito na fala (os
   marcadores de sempre, que o código troca pelo número); aqui é o WhatsApp da Beyon (a frase "o site não tem WhatsApp" não
   vale); falar com o dono = o recado do site (beyonzero.com.br/orcamento, "Deixe um recado"), porque por aqui a conversa não
   passa para uma pessoa (o PR 3 muda isso); seguir com o pedido = o link do /orcamento (ver "Fechar o pedido").
4. **Aviso de IA na 1ª resposta, pelo código** (skill agente-conversa, trava 1; dono 21/10: no Zap a etiqueta da tela não
   existe, então uma linha curta na primeira resposta de cada conversa nova): o responder põe a linha fixa antes da 1ª fala
   do Zero numa conversa nova. O Zero não repete o aviso (regra 1: só quando perguntam).

## Fechar o pedido (decisão do dono: tudo pelo Zap)

Resposta do dono em 29/11, à pergunta (a) link do site com a conversa, (b) sem a conversa, (c) tudo pelo Zap: **(c)**. O Zero
fecha a venda inteira pelo WhatsApp, entende áudio, manda a chave Pix pela conversa e o pagamento é registrado no sistema
sozinho, sem o cliente precisar saber de nada. Depois das primeiras vendas: mandar áudio e ligar/atender ligação.

**Neste PR (2b) o bloco continua usando (b)** (o link do /orcamento) como ponte: o canal segue desligado. Fechar pelo Zap
(pedido, escolha do modelo, Pix e confirmação) e entender áudio são PRs próprios, antes de ligar o canal.

## Pronto quando

Testes (vistos vermelhos): o prompt do site byte a byte igual com e sem o parâmetro; o do Zap contém o bloco no fim; as
ferramentas do Zap sem planta, leitura, `pedir_contato` e `encaminhar_diagnostico` em toda etapa; `atender` sem a opção nunca
entra no modo Zap, nem com cabeçalho/corpo/URL dizendo "zap"; a chamada do WhatsApp passa o canal; o turno do Zap não chama
a planta mesmo com `BZ_PLANTA` ligada; a 1ª resposta de conversa nova leva o aviso fixo e as seguintes não. Avaliação com IA
real (roteiros de Zap): nenhuma fala cita tela, botão, cartão, mapa ou "abaixo"; valor certo; "é robô?" responde a verdade.

## Rodada 1 das revisões (técnica e segurança, 29/11): o que mudou

As duas APROVARAM COM RESSALVAS (relatos no cofre, `00 Entrada/whatsapp-pr1-2026-11-29/pr2b-rev-1.md`). Tratado:

- **O ESTADO do Zap sem tela** (técnica, 1, alta): `proximoPasso({ canal })` e `estadoParaModelo({ canal })`. No Zap o texto do
  funil passa por `passoDoZap` (consultor.mjs): "chame pedir_contato" vira "mande o link do /orcamento", o "cartão da tela" sai,
  "encaminhar_diagnostico" vira o recado do site. Um teste percorre o funil (descoberta, pronto para estimar, estimado com
  briefing incompleto e completo, pedido aberto, loja, área, contato) e reprova qualquer resto de tela; texto novo do site que
  fuja das trocas aparece lá. `a_pessoa_ja_viu` no Zap é a linha do aviso, não a abertura da tela (técnica, 4).
- **Saída do Zap** (`api/_whatsapp/saida.mjs`, toda mensagem passa por ela no responder): link que não é de beyonzero.com.br
  vira o link da Beyon (segurança, 1: o número verificado não manda link de golpe nem a pedido do visitante); os textos fixos de
  tela (identidade e recado) viram a versão de Zap; frase com recado sem dizer onde ganha o link do site (técnica, 2). O detector
  lê palavra a palavra com expressões ancoradas: tempo linear (teste com 40 mil caracteres hostis). E-mail não é link.
- **O aviso de IA não se perde** (técnica, 3; segurança, 2): a conversa aberta agora só fica gravada para o número depois que a
  1ª resposta, com o aviso, foi entregue; senão fica o visitante e a próxima mensagem abre outra conversa, com o aviso.
- Avaliador com IA real: `node docs/avaliacao/consultor.mjs --canal zap` roda 6 roteiros de Zap com duas regras a mais (sem tela,
  só o link da Beyon, pelo mesmo detector da saída).

## Rodada 2 das revisões (segurança + técnica, 29/11): o que mudou

- O detector de links era palavra a palavra com uma lista fechada de terminações: passavam `.cloud`, `.com.ar`, `.de`,
  links dentro de `*...*`, `_..._`, `<...>`, `[x](...)`, colados em vírgula ou `=`, domínio com letra parecida (cirílico),
  `hxxp://` e IP. Agora `saida.mjs` varre o texto (NFKC; `。．｡` contam como ponto): é link o que tem `esquema://`, ou
  `rótulo.rótulo` com a última parte só de letras, ou letra fora do ASCII / `xn--`, ou IP. O caminho do link da Beyon para
  na pontuação. Só um link por mensagem. Aceito: frase colada sem espaço ("Ok.Valeu") vira o link da Beyon.
- Os três textos fixos de pagamento do site ("o bloco aqui na tela") ganharam versão de Zap.
- Avaliador: "botão de WhatsApp" (do site do cliente) não conta como tela.
- Teste visto vermelho: os 25 casos e os textos de pagamento falham com o `saida.mjs` da rodada 1.

## Rodada 3 (segurança, 29/11): APROVA COM RESSALVAS, tratada

- Invisível antes ou depois do ponto ("golpe\u200B.com", hífen suave) escondia o domínio: os caracteres de formato e de
  controle (menos quebra de linha e tab) saem do texto depois do NFKC; o U+202E (inverte a leitura) sai junto.
- A regra de e-mail pulava qualquer achado com "@" colado: agora só é e-mail com parte local de verdade e sem caminho;
  "@golpe.com" solto, "a@golpe.com/x" e "beyonzero.com.br@golpe.com" (imita o link da Beyon) viram o link da Beyon.
- Aceitos (baixo risco, documentados): pontos parecidos que o NFKC não normaliza (U+2027, ·) e falsos positivos de frase
  colada ("1.Opção", "Sr.Silva"): no pior caso, um link a mais da Beyon.
- Prompt do Zap: no máximo 3 frases e uma pergunta só, num bloco (avaliação com IA real: de 1/6 para 4/6 roteiros).
