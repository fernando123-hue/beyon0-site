/* O cartão do atendente na Início (dono, 08/12: opção A, "com os textos dos cartões como na prévia r10"; sem botão de compra,
   03/12). Os testes da oferta escondida continuam valendo para o resto da página: esta função tira SÓ o cartão aprovado, e só
   quando o texto e o destino são exatamente os aprovados. Mudou uma palavra ou um link, nada é tirado e eles reprovam. */
const TEXTO = '02 Atendente de IA no seu site Seu site respondendo a qualquer hora. Em teste no nosso próprio site '
  + 'Seu cliente tira dúvidas sem esperar por você. O atendente usa as informações do seu negócio e chama você quando precisa de uma pessoa. '
  + 'Como funciona →';
const CARTAO = /<article class="vivo-cartao" data-cena="conversa"[\s\S]*?<\/article>/;

export function semCartaoDoAtendente(html) {
  const achado = html.match(CARTAO);
  if (!achado) return html;
  const texto = achado[0].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const destinos = [...achado[0].matchAll(/href="([^"]*)"/g)].map(m => m[1]);
  const aprovado = texto === TEXTO && destinos.length === 1 && destinos[0] === '/automacao';
  return aprovado ? html.replace(CARTAO, '') : html;
}
