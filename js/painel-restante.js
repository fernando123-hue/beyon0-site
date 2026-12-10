/* ==========================================================================
   PAINEL › RESTANTE NÃO PAGO: quem aprovou a prévia e ainda não pagou. Lê GET /api/painel?fila=restante. O dono cobra o cliente do jeito dele, toca "Registrar cobrança"
   (começam as 24 horas) e, passado o prazo, pode tocar "Encerrar por restante". NADA fecha sozinho, e as duas ações pedem confirmação. O servidor e o banco decidem se
   pode; aqui só aparece o botão do que dá para fazer agora. Tudo que veio do banco entra por textContent.
   Antes deles, os CANCELAMENTOS PARADOS (a devolução da entrada não saiu): "Desfazer cancelamento", com confirmação; o servidor consulta o Mercado Pago antes.
   ========================================================================== */
(function () {
  var P = window.BZPainel, C = window.BZPainelPedido;
  var $ = function (id) { return document.getElementById(id); };
  if (!P || !C || !$('restante')) return;
  var el = P.el;

  var podeCobrar = function (a) { return !a.cobrado_em && !a.em_verificacao; };
  var podeEncerrar = function (a) { return a.pode_encerrar === true && !a.pix_aberto && !a.em_verificacao; };

  function situacao(a) {
    if (a.em_verificacao) return 'Há um pagamento em verificação: confira no Mercado Pago.';
    if (!a.cobrado_em) return 'Aprovou a prévia. Cobrança ainda não registrada.';
    var cobrado = 'Cobrado em ' + P.data(a.cobrado_em) + '. ';
    if (a.pix_aberto) return cobrado + 'Há um Pix aberto agora: espere o pagamento ou o vencimento.';
    return cobrado + (a.pode_encerrar ? 'As 24 horas passaram sem o pagamento.' : 'Dá para encerrar a partir de ' + P.data(a.encerrar_a_partir) + '.');
  }
  function enviar(corpo, botao, aviso) {
    botao.disabled = true;
    P.pedir('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(function (r) { return r.json(); })
      .then(function (r) { carregar(aviso + (r && r.lembrete ? ' ' + r.lembrete : '')); $('t-restante').focus(); })
      .catch(function (e) { if (P.recusada(e)) return; $('restante-estado').textContent = e.message; botao.disabled = false; });
  }
  function botaoDe(texto, rotulo, aoTocar) {
    var b = el('button', 'pn__btn pn__btn--fino', texto);
    b.type = 'button';
    b.setAttribute('aria-label', rotulo);
    b.addEventListener('click', function () { aoTocar(b); });
    return b;
  }
  function cartao(a) {
    var c = el('div', 'pn__alerta pn__fila');
    var texto = el('div', 'pn__fila-texto');
    texto.appendChild(el('p', 'pn__codigo', a.codigo));
    texto.appendChild(el('p', 'pn__fila-nome', (a.contato && a.contato.nome) || 'Sem nome'));
    texto.appendChild(el('p', 'pn__fila-meta', situacao(a)));
    var fone = C.telefone(a.contato && a.contato.telefone);
    texto.appendChild(el('p', 'pn__dado', fone.charAt(0) === '+' ? 'WhatsApp ' + fone : fone));
    c.appendChild(texto);
    var acoes = el('div', 'pn__fila-acoes');
    if (podeCobrar(a)) {
      acoes.appendChild(botaoDe('Registrar cobrança', 'Registrar a cobrança do restante de ' + a.codigo, function (b) {
        if (!window.confirm('Você já cobrou o restante de ' + a.codigo + '? As 24 horas para o pagamento começam agora.')) return;
        enviar({ restante_cobrado: a.codigo }, b, 'Cobrança de ' + a.codigo + ' registrada.');
      }));
    }
    if (podeEncerrar(a)) {
      acoes.appendChild(botaoDe('Encerrar por restante', 'Encerrar ' + a.codigo + ' porque o restante não foi pago', function (b) {
        if (!window.confirm('Encerrar ' + a.codigo + ' porque o restante não foi pago? O painel não reabre o pedido. Guarde a sua cópia de trabalho (site e material) por 6 meses.')) return;
        enviar({ encerrar: a.codigo, motivo: 'restante' }, b, a.codigo + ' encerrado.');
      }));
    }
    c.appendChild(acoes);
    return c;
  }

  function cartaoParado(a) {
    var c = el('div', 'pn__alerta pn__fila');
    var texto = el('div', 'pn__fila-texto');
    texto.appendChild(el('p', 'pn__codigo', a.codigo));
    texto.appendChild(el('p', 'pn__fila-nome', (a.contato && a.contato.nome) || 'Sem nome'));
    texto.appendChild(el('p', 'pn__fila-meta', 'Cancelamento parado: o cliente pediu em ' + P.data(a.pedida_em) + (a.enviada
      ? '. A devolução foi enviada e ainda não foi confirmada: confira no Mercado Pago antes de devolver de novo.'
      : ' e a devolução não foi concluída.')));
    if (a.encerrado) texto.appendChild(el('p', 'pn__fila-meta', 'Pedido já encerrado: só devolva no Mercado Pago.'));
    var fone = C.telefone(a.contato && a.contato.telefone);
    texto.appendChild(el('p', 'pn__dado', fone.charAt(0) === '+' ? 'WhatsApp ' + fone : fone));
    c.appendChild(texto);
    if (a.encerrado) return c;
    var acoes = el('div', 'pn__fila-acoes');
    acoes.appendChild(botaoDe('Desfazer cancelamento', 'Desfazer o cancelamento de ' + a.codigo, function (b) {
      if (!window.confirm('Desfazer o cancelamento de ' + a.codigo + '? Faça isso só se o cliente disse que vai seguir com o pedido. O painel consulta o Mercado Pago antes: se algo foi devolvido, nada muda.')) return;
      enviar({ desistencia_desfazer: a.codigo }, b, 'Cancelamento de ' + a.codigo + ' desfeito.');
    }));
    c.appendChild(acoes);
    return c;
  }

  /* cada leitura tem a sua vez: resposta que chega depois de sair (ou de uma leitura mais nova) é descartada */
  var vez = 0;
  function carregar(aviso) {
    var minha = ++vez;
    $('restante-estado').textContent = 'Carregando…';
    P.pedir('?fila=restante').then(function (r) { return r.json(); }).then(function (r) {
      if (minha !== vez) return;
      var alvo = $('restante');
      alvo.textContent = '';
      $('bloco-restante').hidden = false;
      var itens = Array.isArray(r.itens) ? r.itens : [];
      var parados = Array.isArray(r.parados) ? r.parados : [];
      parados.forEach(function (a) { alvo.appendChild(cartaoParado(a)); });
      itens.forEach(function (a) { alvo.appendChild(cartao(a)); });
      var pedem = itens.filter(function (a) { return podeCobrar(a) || podeEncerrar(a); });
      if (P.avisar) P.avisar('restante', { n: parados.length + pedem.length, itens: itens });   /* (o início conta só o que pede um toque agora) */
      var contagem = !itens.length ? 'Nenhum restante em aberto.' : itens.length + (itens.length === 1 ? ' restante em aberto.' : ' restantes em aberto.');
      if (parados.length) contagem = parados.length + (parados.length === 1 ? ' cancelamento parado. ' : ' cancelamentos parados. ') + contagem;
      $('restante-estado').textContent = (typeof aviso === 'string' ? aviso + ' ' : '') + contagem;
    }).catch(function (e) { if (minha !== vez) return; if (P.recusada(e)) return; $('bloco-restante').hidden = false; $('restante-estado').textContent = e.message; if (P.avisar) P.avisar('restante', { erro: true }); });
  }
  /* saiu do painel: nome e telefone dos clientes não ficam na página (e nenhuma leitura em voo os traz de volta) */
  function esvaziar() { vez++; $('restante').textContent = ''; $('restante-estado').textContent = ''; $('bloco-restante').hidden = true; }

  document.addEventListener('bz-painel:entrou', function () { carregar(); });
  document.addEventListener('bz-painel:saiu', esvaziar);
  $('restante-atualizar').addEventListener('click', function () { carregar(); });
})();
