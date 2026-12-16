# "SEO básico e medição": o que todo site da Beyon Zero leva

2026-12-16. O item está em todos os formatos da tabela ativa ("SEO básico e medição") e o Zero fala dele, mas até
hoje nada dizia o que ele é nem conferia que foi feito. Este arquivo é a definição; `scripts/conferir-seo.mjs` é a
conferência automática da parte que mora no código. Vale para a construção do site escolhido (na captação) e para
a ida ao ar. Não muda preço nem tabela: é o que já vendemos, escrito.

Decisão do dono no mesmo dia: o **Perfil no Google** continua fora da oferta (saiu em 03/12, até ser validado; o
kit está pronto em `docs/perfil-google/KIT-DO-PERFIL.md`). Nada aqui o oferece.

## 1. O que a pessoa ouve (sem jargão)

O site sai pronto para o Google e para as respostas com IA encontrarem e entenderem o negócio: cada página com
título e descrição próprios, os dados do negócio marcados do jeito que o Google lê, o mapa do site e as perguntas
frequentes escritas na página. Na ida ao ar, a pessoa liga, com o nosso passo a passo, o painel do Google que
mostra por quais buscas o site aparece e a contagem de visitas, as duas na conta dela.

**Não prometemos** posição no Google, aparecer em resposta de IA (ChatGPT, Gemini, Perplexity), número de visitas
nem resultado. Ninguém controla isso; o que entregamos é o site certo para ser lido.

## 2. Na construção (todo site, todo formato)

Conferido por `scripts/conferir-seo-lib.mjs`, que roda **sozinho** no `scripts/entregas.mjs previa` (mostra, sem
barrar) e no `scripts/entregas.mjs no-ar` (com falha, o site não é marcado no ar). À mão:
`node scripts/conferir-seo.mjs <endereço>`.

| | O quê | Por quê |
|---|---|---|
| 1 | `<html lang="pt-BR">` e `<meta name="viewport">` | o Google mede o site pelo celular |
| 2 | Um `<title>` e uma `<meta name="description">` **por página**, diferentes entre si (título de 10 a 65 caracteres, descrição de 50 a 165) | é o que aparece no resultado da busca |
| 3 | Um `<h1>` por página que diz o que o negócio faz, com as palavras do cliente dele (o teste dos 5 segundos, `docs/padrao-site-premium.md` §1) | é o assunto da página para o Google e para a IA |
| 4 | `<link rel="canonical">` com o endereço completo, no domínio do cliente | um endereço por página, sem duplicata |
| 5 | `og:title`, `og:description`, `og:image` (endereço completo, 1200×630) | a prévia do link no WhatsApp e nas redes (aviso, não falha) |
| 6 | Toda imagem com `alt` (a decorativa com `alt=""`) | acessibilidade e busca de imagens |
| 7 | **Dados estruturados do negócio** na página inicial (JSON-LD, `LocalBusiness` ou o tipo mais próximo: `Dentist`, `BeautySalon`, `LegalService`, `Restaurant`…) com `name`, `url`, telefone, endereço ou área atendida, horário e `sameAs` para as redes reais | é por aqui que o Google e as IAs reconhecem o negócio como uma entidade |
| 8 | **Só dado real** nos dados estruturados: o que o cliente mandou no material. Nada de `aggregateRating` nem `review` | o Google trata nota marcada pelo próprio site como spam, e para nós é dado inventado (regra 2) |
| 9 | O **mesmo** nome, telefone e endereço no site, nos dados estruturados, no rodapé e nas redes | é o que junta as fontes; telefone dos dados que não está escrito na página vira aviso |
| 10 | `/sitemap.xml` com todas as páginas (só do domínio, com a página inicial) e `/robots.txt` que não fecha o site e aponta o sitemap | o mapa que o Google segue |
| 11 | Nenhum rastreio no HTML antes do "sim" (GA4, Ads, pixel da Meta) | LGPD; modelo em `js/medicao.js` |

**A prévia** é o contrário: ela **não pode** aparecer no Google (noindex e robots fechado). Conferir com
`--previa`, que aceita isso e confere o resto.

## 3. O básico de AEO/GEO (respostas com IA), dentro do mesmo item

As respostas com IA (ChatGPT, Gemini, Perplexity, o resumo com IA do Google) leem o mesmo que o Google lê e
citam quem responde com clareza. Não há botão nem truque separado: AEO/GEO **no site** é texto que responde e dado
que bate. A outra metade mora **fora do site** (perfil no Google, avaliações, menções em outros lugares) e não
está neste item (§5).

**Como executamos, passo a passo, sem trabalho novo para o cliente:**

| Quando | Quem | O quê |
|---|---|---|
| Construção | a produção (Claude, na captação), a partir do briefing e do material | **Perguntas frequentes**: de 3 a 6 perguntas que os clientes do negócio fazem (preço, como funciona, prazo, onde atende, o que levar), escritas na página com a resposta direta na 1ª frase e marcadas como `FAQPage` no JSON-LD. Sem dado inventado: resposta que o briefing não sustenta fica de fora ou vai como `[…]` para o cliente preencher |
| Construção | a produção | **A frase que responde**: no começo de cada página de serviço, o que é, para quem e onde ("Implante dental em Niterói, para quem…") |
| Construção | a produção | **A entidade**: os dados estruturados do negócio (§2, linhas 7 a 9), com `sameAs` para as redes reais que o cliente mandou |
| Construção | a produção | **Os robôs das IAs liberados** no `robots.txt` (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended e afins) |
| Prévia | o cliente | **Confere as perguntas e respostas** junto com o resto do site, nas listas de ajuste que já existem. É aqui que a resposta vira dele |
| Prévia e no ar | automático (`entregas.mjs previa` e `no-ar`) | O conferidor avisa se não há perguntas marcadas, **falha** se uma pergunta marcada não está escrita na página e avisa se o `robots.txt` bloqueia um robô de IA |

Regras:

- `FAQPage` só com a pergunta escrita na página, palavra por palavra (regra do Google; o conferidor falha se não
  estiver). O Google mostra o FAQ como destaque só para sites de governo e saúde desde 2023: a marcação vale pela
  leitura, e não prometemos destaque.
- Saúde e advocacia: a resposta não promete resultado nem cita caso, como no resto do site.
- **`llms.txt`: não adotamos por ora.** É uma proposta sem buscador grande que confirme que lê; entra quando houver
  medida de que serve (regra 5: medir, não deduzir).
- **Medir se funciona:** o Search Console (§4) mostra as buscas em que o site aparece; para as respostas com IA
  não há painel confiável hoje. Por isso não prometemos aparecer nelas.

## 4. Na ida ao ar (com o cliente, na conta dele)

A Beyon Zero não entra na conta Google do cliente (a mesma regra do kit do perfil). O cliente faz, com o passo a
passo abaixo, no mesmo momento em que recebe a conta da Cloudflare:

1. **Google Search Console** (o painel de "por quais buscas o site aparece"; sem script no site, sem aviso de
   cookies): propriedade do tipo **Domínio**, verificada por um registro TXT no DNS, que fica na Cloudflare dele.
   Depois, enviar o `https://<domínio>/sitemap.xml` em "Sitemaps".
2. **Google Analytics 4** (contagem de visitas): o cliente cria a propriedade e nos manda o ID `G-…` (não é
   segredo). O site usa o modelo de `js/medicao.js`: o Google só carrega depois do "sim" e o aviso de cookies
   aparece. Se o cliente não quiser, o site vai sem GA4 e sem aviso de cookies, e a medição fica só no Search
   Console (dizer isso a ele, sem empurrar).

Conferência depois de no ar (à mão, uma vez):

- `node scripts/conferir-seo.mjs https://<domínio>` sem falha.
- Search Console mostra o domínio verificado e o sitemap "Processado".
- Com a aba Rede aberta: recusar → nenhuma chamada ao Google; aceitar → as chamadas aparecem (o roteiro de
  `docs/padrao-site-premium.md` §3); no GA4, "Tempo real" mostra a visita.

### O passo a passo que vai ao cliente (texto pronto, revisar a voz antes de mandar)

> **Para o Google mostrar o seu site e você ver como as pessoas chegam nele**
>
> 1. Entre em search.google.com/search-console com a sua conta Google e escolha **Domínio**. Digite o seu
>    endereço, sem "https" e sem "www".
> 2. O Google mostra um código que começa com `google-site-verification=`. Copie.
> 3. Na sua conta da Cloudflare, abra o seu domínio, vá em **DNS**, clique em **Adicionar registro**, escolha
>    o tipo **TXT**, deixe o nome como `@` e cole o código no conteúdo. Salve.
> 4. Volte ao Search Console e clique em **Verificar**. Pode levar alguns minutos.
> 5. No menu **Sitemaps**, digite `sitemap.xml` e envie.
>
> Pronto: em alguns dias aparecem por quais buscas o seu site é mostrado e quantas pessoas clicam.
>
> **Para contar as visitas (opcional):** em analytics.google.com, crie uma propriedade com o nome do seu
> negócio e um fluxo de dados **Web** com o seu endereço. Mande para a gente o código que começa com `G-`
> (ele não é senha). Nós colocamos no site, com o aviso de cookies que a lei pede.

## 5. Fora deste item

Perfil no Google (fora da oferta desde 03/12), avaliações e menções fora do site, Google Ads e campanhas, conteúdo
mensal (blog, postagens), acompanhamento de posição, relatório mensal. Nada disso é prometido pelo "SEO básico e
medição". O perfil no Google e as avaliações são o maior sinal fora do site para negócio local, também para as
respostas com IA: é o próximo item a validar quando a oferta voltar a crescer.
