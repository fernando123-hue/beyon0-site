/* O cartão do atendente na Início (dono, 08/12: opção A, "com os textos dos cartões como na prévia r10"; sem botão de compra,
   03/12). Os testes da oferta escondida continuam valendo para o resto da página: esta função tira SÓ o cartão aprovado, e só
   quando o texto, o destino e os atributos são exatamente os aprovados. Mudou uma palavra, um link ou um atributo que fale por
   fora (rótulo, título, alt, botão, imagem), nada é tirado e eles reprovam. */
const TEXTO = '02 Atendente de IA no seu site Seu site respondendo a qualquer hora. Estamos preparando o teste no nosso próprio site '
  + 'Seu cliente tira dúvidas sem esperar por você. O atendente usa as informações do seu negócio e chama você quando precisa de uma pessoa. '
  + 'Como funciona →';
const CARTAO = /<article class="vivo-cartao" data-cena="conversa"[\s\S]*?<\/article>/;
/* atributos que o cartão aprovado usa; qualquer outro (aria-label, title, alt, data-rotulo, data-recado...) o desqualifica */
const ATRIBUTOS_DO_APROVADO = new Set(['class', 'data-cena', 'aria-labelledby', 'aria-hidden', 'id', 'href', 'data-mini-vaga', 'data-mini-acoes', 'data-mini-botao', 'data-seta']);
const TAGS_DO_APROVADO = new Set(['article', 'span', 'i', 'h3', 'p', 'div', 'a']);

export function semCartaoDoAtendente(html) {
  const achado = html.match(CARTAO);
  if (!achado) return html;
  const bloco = achado[0];
  const texto = bloco.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const destinos = [...bloco.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(m => m[1] ?? m[2] ?? m[3]);
  const tags = [...bloco.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map(m => m[1].toLowerCase());
  /* a barra também separa atributos no HTML (<h3/aria-label="x">), e o valor de data-seta só pode ser o aprovado */
  const atributos = [...bloco.matchAll(/<[a-zA-Z][^>]*>/g)].flatMap(m => [...m[0].matchAll(/[\s/]([a-zA-Z][\w-]*)(?==|\s|>|\/)/g)].map(a => a[1].toLowerCase()));
  const setaLimpa = [...bloco.matchAll(/data-seta\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].every(m => (m[1] ?? m[2] ?? m[3]) === 'direita');
  const aprovado = texto === TEXTO && destinos.length === 1 && destinos[0] === '/automacao' && setaLimpa
    && tags.every(t => TAGS_DO_APROVADO.has(t)) && atributos.every(a => ATRIBUTOS_DO_APROVADO.has(a));
  return aprovado ? html.replace(CARTAO, '') : html;
}
