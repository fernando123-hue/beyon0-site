# Mapa vivo v2, Fase 5a: "É este o seu?" (identidade sem rede)

Spec: cofre `01 Empresa/Mapa vivo v2 - especificação 2026-11-21.md`, "FASE 5", degrau 5a. Aceite 5a: endereço digitado vira cartão; nada vai à rede; texto sem endereço não gera cartão; "Não" some e não repergunta.

## O que a pessoa vê

1. Ela escreve, numa mensagem enviada, um endereço de site (`marcenariadojoao.com.br`, `https://www.loja.com`) ou um perfil (`@minhaloja`, `instagram.com/minhaloja`).
2. Depois da resposta do Zero, aparece na conversa, uma vez por conversa: a inicial desenhada em traço (monograma) e "É este o seu? marcenariadojoao.com.br", com [Sim, é este] [Não].
3. Sim: a barra da miniatura `.nasce` troca "Seu site · Serviços" pelo endereço dela, em minúsculas, e o quadradinho da barra vira o monograma. Fica assim ao recarregar a página na mesma aba.
4. Não: nada muda e não pergunta de novo nesta conversa.

## Por baixo

- `js/orcamento-identidade.js` (novo, ES5, UMD como os outros): `acharEndereco(texto)` puro (regex de domínio com lista fechada de finais, arroba, perfil de rede social; recusa e-mail, a Beyon, buscadores, e-mail grátis, WhatsApp e marketplaces); `monograma(doc, inicial)` SVG em traço (círculo de 1px + letra com `fill="none"`); `atualizar(E)` com o mesmo portão da pergunta de coerência (`reacao: true`, com consultor, id da conversa, depois da 1ª resposta do Zero, uma vez por conversa no `sessionStorage`).
- `js/orcamento-nasce.js`: `endereco(doc, texto)` guarda o endereço confirmado e repinta só a barra; `pintar` passa a usar o endereço quando houver.
- `orcamento.html`: `<span class="nasce__marca" id="o-nasce-marca" hidden>` na barra; script novo depois do de coerência e antes do `orcamento.js`.
- `js/orcamento.js`: chama `BZOrcIdentidade.atualizar(E)` só quando a pergunta de coerência não acabou de aparecer no mesmo render (nunca duas perguntas de uma vez).
- CSS: `css/orcamento-casca.css` e `css/orcamento-palco.css` (monograma, endereço sem caixa alta).
- Nenhuma requisição nova, nenhum texto dela no servidor além do que ela já enviou. CSP intocada (SVG por `createElementNS`, atributos de apresentação, nada de `style`).

## Testes (vistos vermelhos antes)

`docs/testes/identidade-tela.test.mjs` (importado em `zero.test.mjs`): casos do `acharEndereco` (achados e recusados), monograma só com atributos, portão, uma vez, Sim pinta a barra e lembra, Não não repergunta, nada de rede (`fetch` de mentira nunca chamado), nada de innerHTML, ordem dos scripts. `orcamento-nasce.test.mjs`: o endereço vence o nome do ramo e sobrevive ao repintar.

## Ver rodando

`docs/olhar-identidade.mjs` (novo, no molde do `olhar-coerencia.mjs`): página real com `BZ_REACAO=ligada`, IA simulada, 390 e 320: cartão aparece, Sim troca a barra, fotos olhadas, sem rolagem lateral, sem erro no console, nenhuma requisição além das de sempre.
