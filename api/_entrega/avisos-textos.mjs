/* ==========================================================================
   OS TEXTOS DOS AVISOS AO CLIENTE, no servidor (avisos automáticos; spec docs/superpowers/specs/2026-12-02-avisos-automaticos-design.md).
   É a MESMA fala do painel das entregas (o script do navegador, TEXTOS), sem a abertura "Aqui é a Beyon Zero. " (o e-mail abre com
   "Olá," e assina "Beyon Zero"). O painel é um script do navegador e este é do servidor: as duas cópias não podem divergir, e quem
   garante é o teste do painel das entregas (teste de igualdade, texto a texto, com a abertura do painel somada).
   Sem preço, sem prazo inventado, sem prometer o que o código não faz. O link vale 7 dias e abre uma vez.
   ========================================================================== */
const LINK_UNICO = ' vale por 7 dias e abre uma vez:\n';

export const TEXTOS = Object.freeze({
  previa: {
    assunto: 'A prévia do seu site está pronta',
    texto: link => 'A prévia do seu site está pronta.\nPara ver, abra o seu pedido por este link. Ele' + LINK_UNICO + link + '\nLá você aprova ou manda a sua lista de ajustes.'
  },
  no_ar: {
    assunto: 'Seu site está no ar',
    texto: link => 'O seu site está no ar!\nPor este link você vê o endereço. Ele' + LINK_UNICO + link + '\nAgora nós passamos o site para uma conta no seu nome e te mandamos o passo a passo.'
  },
  material_parado: {
    assunto: 'Estamos aguardando o material do seu site',
    texto: link => 'Estamos aguardando o material do seu site. Sem ele, o projeto fica parado. Nada vai ao ar sem a sua autorização.\nÉ só mandar por este link. Ele' + LINK_UNICO + link
  },
  material_apagar: {
    assunto: 'O material parado do seu site vai ser apagado',
    texto: link => 'Faz meses que o material do seu site está parado.\nSe você mandar ou mexer no material por este link, nós não apagamos nada. Se não, nós apagamos o que você mandou (a logomarca, as fotos e os textos) 30 dias depois desta mensagem.\nO link' + LINK_UNICO + link + '\nO pedido e o pagamento não são apagados.'
  }
});

/* o texto de cada item da fila (a mesma escolha do painel); null = momento desconhecido ou "no ar" sem o pedido concluído (passo no_ar: o site só vai ao ar com o
   restante pago, e aí o pedido já conclui), nada sai */
export const textoDo = a => (a && !(a.momento === 'no_ar' && a.passo === 'no_ar') && Object.hasOwn(TEXTOS, a.momento) && TEXTOS[a.momento]) || null;
