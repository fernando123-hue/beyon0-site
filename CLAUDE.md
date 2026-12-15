# Beyon Zero — instruções para o agente

## Revisar é parte de terminar, não um extra

**Rode o revisor de código antes de considerar qualquer trabalho pronto** — de
forma casual e frequente, não só em entrega grande. O que ele deve olhar:
estrutura, organização, otimização e se o código faz sentido.

```
/code-review
```

Vale para: código novo, refatoração, e qualquer lote que tenha crescido durante
a conversa. Se a revisão apontar algo, corrija antes de dizer que acabou.

## Ver o site rodando antes de dizer que está pronto

Na máquina do dono (Windows), fora do sandbox do agente:

```bash
node docs/servidor.mjs . 8899
BASE=http://127.0.0.1:8899 CHROMIUM="$LOCALAPPDATA/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe" npm run verificar
```

| Script | O que faz |
|---|---|
| `npm run verificar` | 10 alvos (3 páginas × desktop/celular/320px + resumo + interruptor de movimento no boot): boot, conteúdo preso invisível, rolagem lateral, nenhum link de WhatsApp da Beyon (e o recado montado), erros de console, fps, LCP |
| `npm run acessibilidade` | sem JS, movimento reduzido, teclado (foco visível, menu do celular) |
| `npm run olhar -- <pasta>` | screenshots em 5 pontos de rolagem, desktop e celular — abra os PNG e OLHE |
| `npm run medir -- <rótulo>` | bytes, nós, LCP, CLS, fps parado/rolando, ms de script/estilo/layout por 6s |
| `node docs/fps.mjs 1440,900,390` | fps e rolagem lateral por largura, rápido; para A/B por camada |

O primeiro carregamento de cada execução no headless é lento (processo de GPU
subindo); ignore a primeira medição de DCL/LCP.

## Onde está o contexto

| Arquivo | O que é |
|---|---|
| `docs/fundacao/README.md` | **Banco e segurança** (2026-10-06): Supabase com esquemas app/metricas/privado, multi-organização com RLS, migrations em supabase/migrations, testes de banco reais (PGlite) em npm run testar, segredos só em variável de ambiente (.env.example). Antes de mexer no banco ou em api/, leia 01-ARQUITETURA e a lista de conferência de 02-OPERACAO §1. |
| `docs/restructure/DIRECAO-V4.md` | **Comece aqui.** A direção da V4 "Tech refinado" (2026-10-01): a identidade da V1 (escuro, ciano, Sora + Mono, régua de 1px) com luz; celular primeiro. |
| `docs/restructure/PLANO-AI-CORE.md` | **O AI Core** (2026-10-02): o reator em three.js no hero do Hub (v2, seção 11: simetria de 12 tempos, energia correndo para o núcleo; a v1, esfera de vidro da imagem do dono, foi vista como "emaranhado de fios"); medidas, rodadas da crítica e a proposta de motion. |
| `docs/restructure/DIRECAO-V3.md` | A V3 clara ("Luz e vida"), rejeitada pelo dono no mesmo dia. Vale pela regra de celular primeiro. |
| `docs/restructure/DIRECAO-V2.md` | A V2 escura ("o instrumento acorda"), chamada de "mórbida" pelo dono. Vale pelo diagnóstico medido e pelo vocabulário de movimento. |
| `docs/restructure/PLANO-REESTRUTURACAO.md` | **Seção 16 = o loop de auto-aprimoramento com painel de agentes (rodadas feitas, próximo passo).** Seção 15 = V4. Seção 14 = V3. Seção 13 = V2. Seções 11–12 = história anterior. |
| `docs/workflows/critica-premio.js` | O painel de críticos (júri, tipografia, motion, celular + síntese). Roda pela ferramenta Workflow com `args: { rodada, pasta }`. |
| `docs/HANDOFF.md` | História longa do projeto e as leis de performance (seções 3 e 4). Identidade/arquitetura das seções 5–6 e 14–16 estão SUPERADAS pela V2. |
| `docs/auditoria-performance.md` | As medições que justificam a arquitetura. |

## Arquitetura (V4)

```
css/tokens.css (paleta 2026-10-02: preto, grafite, metal #565656 + prata, ciano-esverdeado #49E5DD / #1CB5B9; sem âmbar e sem azul; fontes, atmosfera) · base.css (tipo, nav, botões, hero, trilha, feixe, barra do celular, rodapé)
css/componentes.css (passos, prova, conversa, console, janela, instrumento, modal) · css/cartoes.css (os cartões e opções como MÓDULOS separados com vão: painel, serviços, laudo, malha, cenários, perguntas, padrão de entrega, a faixa do hero; refeitos do zero em 2026-10-03)
css/motion.css (estados iniciais html.js, varredura do painel, régua do kicker, reduced-motion)
js/ancoras.js (head: html.js + âncoras antigas) · tel.js · core.js (loop, estado S, fps, reduzir, B.num pt-BR, B.texto/B.largura: TEXTO NO CANVAS por sprite numa oficina fora da página — ctx.font/measureText/fillText num canvas da página forçam o estilo da página inteira no Chrome; nunca use fillText direto, PLANO-AI-CORE §33)
js/pagina.js (nav, menu, seção atual, barra do celular, medidas: carga, peso, fps, FCP, cascata, log do console, interruptor; o site não tem WhatsApp da Beyon, Decisões 28/10: o contato é o orçamento e o recado, js/recado.js)
js/anima.js (GSAP: boot do hero, cota, rota, palco da prova, fecho, entradas por seção, pilha do celular, pouso em âncora) · escrita.js (os rótulos mono assentam caractere a caractere ao entrar na tela; data-nome guarda o texto final) · energia-texto.js (A DESCARGA: a frente de energia atravessa a palavra, letras viram faísca e se reimprimem; palavra viva em <em data-palavras="a|b|c"> nos h2 de contato, surto no destaque do h1 e no "Zero" da marca, B.energizar para o encaixe do mini) · passagem.js (A TRAVESSIA entre páginas, 2026-10-09: sem painel nem rótulo, a página se move; cada destino com a sua viagem: Início volta ao núcleo, Sites abre a janela do navegador, Atendente (/automacao) flui de lado, Orçamento mede com a régua; css/passagem.css + passagem-destinos.css; quadros em docs/passagem-quadros.mjs) · carga-tardia.js (os 10 canvases decorativos — rede, campo, trilho, estação, plasma, mini*, fundo do hero — são `<script type="text/tardio">` no HTML e só começam DEPOIS da chegada pela travessia; visita direta carrega na hora; medido: pior quadro do voo −20%, tarefas longas −30%; contrato em docs/testes/carga-tardia.test.mjs; script de canvas novo entra na lista de lá) · mini-docas.js (o ENCAIXE do mini na borda dos botões, sem tomada à mostra, e a IGNIÇÃO: frentes pela borda, encontro, varredura, luz que circula) · ouro.js (O OURO: o estado dourado conquistado — ignição em linha, reinado de 12 s, resfriamento; tokens em html.is-ouro, canvases por B.tom, reator por cena.tingir; docs/restructure/OURO-2026-10-06.md)
js/nucleo/ (AI Core, só no Hub): boot.js (clássico: mede o centro do reator, publica B.nucleo, porteiro, import() depois do load, laço via B.add) · cena.js · gesto.js (ponteiro/dedo/toque/rolagem → estado) · pecas.js (emissor) · shaders.js (shaders das peças) · coroa.js (o NÚCLEO: globo de plasma num shader de frente para a câmera — fios que batem no vidro e o furam, cursor que os atrai, ecos, estouro na chegada) · spec.js (o reator em dados, respiração e campo) · lab.js (laboratório, fora do deploy)
js/campo.js (o CAMPO DO REATOR, o fundo: geometria polar do AI Core — raios que se ramificam com teto, anéis com régua, rotor que gira com o reator e estator fixo, aro com rumos; onda a cada expiração, pacotes que voltam ao núcleo, mira polar, rota de uma opção, marca de rumo) · rede.js (a ponte do campo com a página: origem, fôlego, elementos acesos pela onda, opções sob o cursor → B.emit('opcao'), clique, entrega ao reator → B.emit('campo:chegou'), o BARRAMENTO entre módulos, registro automático por MutationObserver) · trilho.js (DESKTOP, do hero para baixo: o INSTRUMENTO DESENROLADO — réguas nas margens, horizontes por seção, progresso da seção, pulso por fôlego; no desktop o campo fica só no hero, com a varredura; o celular segue só com o campo) · estacao.js (DESKTOP com mouse: as ESTAÇÕES, AI Core médio NO CENTRO dos grupos .tem-estacao — espaço .estacao-vao no HTML, grupo em 2 colunas com corredor —, ramos até cada card, alimentador até o horizonte da seção com "↑ AI CORE"; a energia vem do reator pelo trilho e o mini turbina) · plasma.js (o núcleo dos AI Cores pequenos em 2D: mini em modo pontas, estação com fios e ecos) · rede-texto.js (zonas sem rede: todo texto, miolo de cartões, dados) · mini.js (o mini AI Core: doca, passeio, reação à opção sob o cursor, sugestão de opção, agitação; corpo num canvas próprio acima das seções). Relógio comum: B.relogio/B.FOLEGO em core.js. Histórico e decisões: PLANO-AI-CORE.md §16–20. Sem desfoque em lugar nenhum, nem no AI Core (o dono proíbe): só traço nítido. Um subsistema que lança cai do laço com aviso "[beyon]" no console; o verificador falha nisso e no campo vazio
vendor/three/three-nucleo.min.js (three r160 reduzido às classes da esfera; receita em vendor/three/README.md)
```

**O AI Core** (PLANO-AI-CORE.md) é o único WebGL do site (a rede de fundo e o mini AI Core são canvas 2D, §16–17) e é soberano: nada do fundo fica grudado nele, o cenário se molda a ele (§17). Monta por cima
de um desenho em CSS que reserva o lugar (sem CLS) e fica sozinho sem JS,
sem GPU (o WebGL é testado ANTES de baixar o three) ou com economia de
dados. Movimento reduzido: um quadro, parado e aceso. Degrada medindo
(pixel ratio 1, depois sai) pela cadência do próprio aparelho. Para VER a
esfera nos screenshots: `GPU=1 npm run olhar` (sem GPU o headless é
SwiftShader e o porteiro barra). O verificador tem `hub-3d`/`hub-3d-cel`
(`?3d=forcar`); `?3d=nao` desliga para A/B. Laboratório lado a lado com a
referência: `docs/lab-nucleo.html`. Os módulos de canvas antigos
(`campo.js`, `profundidade.js`, `organismo.js`, `palavras.js`) estão no
histórico, commit `051b2a8`; o AI Core original (orbe) em `abd83fe` (V1).

## A assinatura (o que sobreviveu a 8 rodadas do painel)

Um gesto só, "a luz passa e imprime", em quatro atos. Mexer neles exige
reler `docs/restructure/PLANO-REESTRUTURACAO.md` §16 (os achados medidos).

1. **Boot do hero** (`heroEntra` em `js/anima.js`): o fio de 1px atravessa
   e cada peça acende no instante em que a luz passa por ela (`tFeixe` no
   desktop, `tEm` no celular, onde a luz desce e LÊ o título em três
   trechos). Palavras do H1 com "tinta molhada" (ciano por um instante,
   secam para o branco). A **cota** do H1 é desenhada pela luz com a 1ª
   pintura real (FCP). O h1 fica dividido em palavras: **nunca `revert`
   no h1** (o Chrome re-registra o LCP: 0,9 → 2,5 s). O parágrafo do hero é
   o LCP: entra no máximo em 0,3 s.
2. **A rota** dos passos (`rota()`): traço que nasce embaraçado e se
   desenha pela rolagem até um LED "no ar". Frações por trecho, nunca
   amostrando `getPointAtLength` (tarefa longa de 400 ms).
3. **O palco da prova** (`palco()`, desktop): pin + scrub + snap; UMA
   função (`pintar(t)`) pinta as três máscaras a partir do tempo da
   timeline; largura medida por `offsetWidth` (o `scrollWidth` soma o
   deslocamento por transform e crescia a cada refresh); no refresh mede
   de novo e repinta. No celular cada medida acende e conta ao aparecer.
4. **O fecho** (`fechamento()`): a luz atravessa a Conversa, a palavra
   enfatizada fica ciano e a luz pousa no botão como mira (quatro cantos).

Regras que vieram daí: medir largura de LAYOUT de quem se move por
transform; nada de `to` com partida implícita em timeline com
`invalidateOnRefresh`; o desktop com movimento nasce sem `scroll-behavior:
smooth` (o snap rastejava; o ScrollTrigger religa o smooth inline a cada
refresh); âncoras usam só `scroll-padding-top`.

## Regras que não se negociam

1. **Nenhuma variável de CSS muda por frame.** Movimento contínuo (feixe,
   planos, LED) é `@keyframes` só de transform/opacity, no compositor. Um
   rAF só, via `B.add` (hoje só o medidor de fps).
2. **Zero invenção de dado.** Nada de "+300 projetos" ou "98% de satisfação".
   Se o número não foi medido ou confirmado pelo dono, ele não existe.
3. **A marca é Beyon Zero.** Não `beyon.0`, não `MYKER`. `Atelier` foi o nome do formato de site completo (o antigo "experiência digital", id interno `sob_medida`), nunca a marca da empresa; o formato saiu da tabela em 2026-11-08 (v4, decisão do dono: o visual desenhado do zero virou o adicional `visual_exclusivo` do institucional), e o código só o lê em tabelas e pedidos antigos. Ele tinha substituído o nome anterior em 2026-11-03 por decisão do dono; o motivo e a pesquisa de marca ficam no cofre (`01 Empresa/Decisões.md`), nunca neste repositório, que é público. Não escreva neste repositório nome de empresa de terceiros, resultado de busca de marca nem estratégia de marca.
4. **O movimento é acréscimo, nunca substituição.** Tudo aparece inteiro
   sem JS, sem GSAP e em `prefers-reduced-motion` (loops de CSS desligados). O contrato `html.js`/`has-gsap` tem rede de
   segurança em `js/pagina.js`; `npm run acessibilidade` confere.
5. **Medir, não deduzir.** A/B na mesma sessão. O projeto já piorou o site três
   vezes otimizando por palpite.
6. **Produção e `main` só mudam pelo agente, depois do processo.** A `main` não publica produção: ela só atualiza o staging (Worker de
   prévias, `beyon-zero-site-previa`). Produção é o Worker `beyon-zero-site` (`beyonzero.com.br`), que só constrói a
   branch `producao`, na mesma conta Cloudflare (uma conta, dois Workers; risco aceito até a 1ª venda, ver
   `docs/PROCESSO.md`). O agente trabalha em branch, abre PR com a evidência de `docs/PROCESSO.md`, lê os checks um a um
   e, com tudo verde e revisado, **mescla ele mesmo na `main`** (dono, 2026-10-07: "desde que você sempre siga o
   processo de verificação e revisão, você pode mexer na main"). Promover também é do agente (dono, 2026-11-09, 2026-11-12 e 2026-11-18;
   confirmado em 2026-11-25): com a `main` verde e o processo cumprido, o agente abre o PR "Promover para produção: `<sha>`"
   (`main` → `producao`, merge commit), lê os checks desse PR um a um, e só com tudo verde mescla com
   `gh pr merge <n> -R fernando123-hue/beyon0-site --merge --match-head-commit <sha completo>`, sempre o MESMO sha da `main` que
   ficou verde (se a `main` andar, recomeça a verificação), sem `--admin` e sem push direto na `producao`; depois confere
   a produção no ar. Ao dono vai só o que é só dele (gastar dinheiro, conta, apagar dados e o "sim" nos arquivos de
   Cloudflare, workflows e `package*.json`, descrito abaixo). O guarda (`~/.claude/guarda/`)
   hoje nega push na `main`, o merge sem processo (`--admin`) e `vercel`. **As travas novas da Cloudflare (negar push na
   `producao`, `wrangler deploy` sem `--dry-run`, `wrangler versions/secret/login`, e o "sim" do dono no push que mude
   `.github/workflows/**`, `cloudflare/**`, `wrangler.jsonc` ou `package*.json`) só existem depois que o dono aplicar o
   P2 do plano (§ 5.5): até lá o agente as cumpre por regra, sem mecanismo que o impeça.** (A Vercel é legado até o
   PR D; nada novo vai para lá.)
7. **CSP sem inline.** `style-src 'self'`: nenhum `style=""` no HTML, nenhum
   `<style>`; só classes. `el.style.x` via JS continua permitido.
8. **Mono só onde há rótulo, índice, dado ou controle.** Copy em Sora; títulos em Sora 300.
   **Ciano em texto só no H1, no h2 da Conversa e em dado** (rodada 3: a
   ênfase em todo h2 tinha virado tique). Os outros h2 são Sora 300 inteiros.
9. **Celular primeiro.** Cada página nasce em 390px e cresce. Conferir os
   screenshots `*-cel` e `*-320` ANTES do desktop; regressão no celular bloqueia.
10. **Nenhuma caixa mais larga que a viewport no celular.** O Chrome alarga a
   viewport inteira (medido: 390 → 469px) e a barra fixa some. Nada de
   `left/right` negativos ou `vw` > 100 em caixas em fluxo.

## Como o dono trabalha

Português, direto. Valoriza bug apontado sem ser perguntado e decisão de
não-fazer justificada. Commits em português, explicando o PORQUÊ.
