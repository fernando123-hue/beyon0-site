/* ==========================================================================
   SEU PEDIDO (PR 3b-2; spec §1 e §3), no bloco #o-pronto de /orcamento.
   • Os 4 passos (entrada, material, prévia, o restante e o ar) com a data que o SERVIDOR calculou (a regra da captação,
     fuso de Campo Grande); a tela nunca calcula prazo.
   • "Guarde o link do seu pedido": o servidor sorteia o código e o devolve UMA vez; aqui ele só vive na memória da página e
     num campo de leitura. Copiar usa a área de transferência; "Mandar para mim" usa o compartilhamento do próprio aparelho
     (navigator.share). NUNCA um href, um wa.me/?text= ou qualquer endereço de terceiro com o código dentro.
   • "Pôr na minha agenda": o arquivo .ics é feito AQUI, no aparelho, com a data prevista (sem nome nem contato).
   • "Gerar um link novo", "Continuar no computador" (retomada de 7 dias, uso único) e "Sair deste aparelho".
   Tudo que vem do servidor entra por textContent. Estado próprio: o código em memória, se já mostrou o cartão, se já pediu.
   ========================================================================== */
(function () {
  'use strict';
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var FUSO = 'America/Campo_Grande';
  var INDICE = { material: 2, producao: 3, previa: 3, ajustes: 3, aprovada: 4, no_ar: 4, suspensa: 4, concluida: 5, encerrada: 0 };
  var NOMES = ['Entrada paga', 'Seu material', 'Prévia do site', 'O restante e o ar'];
  var LIMITE_PADRAO = 3;   /* os dias do restante; o servidor manda o seu em site.limite_dias (como em js/orcamento-restante.js) */
  var LEAD_DEPOIS_DO_MATERIAL = 'Entrada recebida.';
  var $ = function (id) { return document.getElementById(id); };

  /* "5 de novembro": o dia vem pronto do servidor (AAAA-MM-DD); o fuso do aparelho não entra */
  function dataPorExtenso(dia) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dia || ''));
    return m ? Number(m[3]) + ' de ' + MESES[Number(m[2]) - 1] : '';
  }
  /* o dia de um instante, no fuso da captação (o aparelho pode estar em outro fuso) */
  function diaDoInstante(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
  var linkDoPedido = function (origem, codigo) { return origem + '/orcamento#pedido=' + codigo; };
  var CHAVE_GUARDADO = 'bz-link-guardado';
  var FRASE_DESLIGADA = 'Recebemos a sua entrada. A Beyon Zero entra em contato com você para o próximo passo.';   /* = api/_material/interruptor.mjs */
  var TEXTO_COPIAR = 'Se o celular apagar os dados do site, é por este link que você volta ao pedido. Mande para você mesmo no WhatsApp ou salve nos favoritos.';
  var TEXTO_GERAR = 'Por segurança, o link só aparece uma vez, e este aparelho não o guardou. Gere um novo e guarde: o anterior deixa de valer.';
  /* (19/11) o link foi no e-mail da confirmação da entrada (api/_pagamentos/confirmacao.mjs): a página não pede para gerar outro, que revogaria o do e-mail */
  var TITULO_EMAIL = 'O link do seu pedido está no seu e-mail';
  /* (revisão de segurança S1) o e-mail digitado no pagamento nunca foi verificado: o servidor manda para onde o link foi, já MASCARADO
     ("f***@gmail.com"), e ele entra por textContent; quem vê o endereço errado gera outro link aqui, enquanto tem o pedido aberto */
  function textoEmail(para) {
    var onde = typeof para === 'string' && para.length <= 260 && para.indexOf('***@') > 0 ? para : 'o e-mail que você usou no pagamento';
    return 'Mandamos para ' + onde + '. Por ele você volta ao pedido de qualquer aparelho. Se o endereço estiver errado ou o e-mail não chegar, gere o link aqui: o do e-mail deixa de valer.';
  }
  /* o que o cartão do link mostra (M4): copiar o código que está na página; avisar que ele está no e-mail; gerar outro se o link existe mas o código se perdeu; nada se já guardou */
  function modoDoCartao(o) {
    if (o.guardado) return 'nenhum';
    if (o.codigo) return 'copiar';
    if (!o.linkPedido) return 'nenhum';
    return o.noEmail ? 'email' : 'gerar';
  }

  /* I1 (revisão final): o lead do recibo de cima (a frase do HTML, a protegida) fala do próximo passo; "mandar o material, logo abaixo" só vale enquanto o material é o próximo passo.
     Da prévia em diante o recibo diz só "Entrada recebida."; sem entrega (passo ausente), a frase de sempre */
  function leadDoRecibo(passo, padrao) {
    return !passo || passo === 'material' || passo === 'producao' ? padrao : LEAD_DEPOIS_DO_MATERIAL;
  }

  /* A1 (revisão): o material "aqui mesmo" só é prometido antes do pagamento quando o servidor diz que a entrega está ligada */
  function promessasVisiveis(E) { return !!E && E.entrega_ligada === true; }
  var PROMESSAS = ['o-antes-passos', 'o-faq-fotos', 'o-atalho-fotos', 'o-faq-restante', 'o-atalho-restante'];

  function passos(e, valores) {
    var atual = Object.prototype.hasOwnProperty.call(INDICE, e.passo) ? INDICE[e.passo] : 2, v = valores || {};   /* (encerrada = 0: nenhum passo "agora") */
    var enviado = e.material && e.material.enviado_em ? dataPorExtenso(diaDoInstante(e.material.enviado_em)) : '';
    var previsao = e.entrega_ate ? dataPorExtenso(e.entrega_ate) : '';
    /* M2: sempre "Previsão", nunca "Pronto até": a data é a do servidor, e a da captação ainda sai depois da que a produção segue (ver o plano da 3b-3, Task 13) */
    var notaDaPrevia = {
      producao: previsao ? 'Previsão do seu site: ' + previsao + '. Você vê a prévia aqui mesmo.' : 'Estamos preparando o seu site. Você vê a prévia aqui mesmo.',
      previa: 'Esperando a sua resposta.',   /* (a seção da prévia, logo abaixo, já diz o resto) */
      ajustes: 'Lista recebida.' + (previsao ? ' Previsão: ' + previsao + '.' : '')
    };
    var limite = Number(e.site && e.site.limite_dias) || LIMITE_PADRAO;
    /* (19/11) a ordem nova: o restante na aprovação, o ar só com ele pago */
    var notaDoNoAr = { aprovada: 'Site pronto. Com o restante pago, ele vai ao ar.', no_ar: 'Seu site está no ar. Falta o restante.',
      suspensa: 'O restante não foi pago em ' + limite + ' dias: o site saiu do ar até o pagamento.', concluida: 'Pago. Pedido concluído.' };
    var notas = ['',
      atual === 2 ? 'O prazo começa quando você enviar.' : 'Enviado' + (enviado ? ' em ' + enviado : '') + '.',
      atual === 3 ? (notaDaPrevia[e.passo] || '') : atual > 3 ? 'Prévia aprovada.' : '',
      notaDoNoAr[e.passo] || ''];
    return NOMES.map(function (nome, i) {
      var n = i + 1;
      return { n: n, nome: nome, estado: n < atual ? 'feito' : n === atual ? 'agora' : 'depois', nota: notas[i],
        valor: n === 1 ? (v.entrada != null ? v.entrada : null) : n === 4 ? (v.restante != null ? v.restante : null) : null };
    });
  }

  /* a agenda: um evento de dia inteiro na data prevista (iCalendar). Sem nome, telefone ou e-mail */
  function arquivoCalendario(e, codigo, agora) {
    var dia = e && e.entrega_ate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia))) return null;
    var seguinte = new Date(Date.parse(dia + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    var carimbo = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Beyon Zero//Pedido//PT', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:' + e.id + '@beyonzero', 'DTSTAMP:' + carimbo, 'DTSTART;VALUE=DATE:' + dia.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + seguinte.replace(/-/g, ''),
      'SUMMARY:Previsão do site (Beyon Zero)', 'DESCRIPTION:Pedido ' + codigo + '. A prévia aparece na página do pedido.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }

  function criar(o) {
    var API = o.API, dinheiro = o.dinheiro;
    var falhasLink = 0, codigo = null, pedindo = false, tentou = false, guardado = false, confirmando = null, jaTem = false, noEmail = false, para = null, modoAtual = 'nenhum', conversaId = null, marcaLida = false, prev = null;
    var rest = window.BZRestante ? window.BZRestante.criar({ dinheiro: dinheiro, telaPagamento: o.telaPagamento }) : null;   /* (3b-3c) o passo 4: o site no ar, o Pix do restante, o fim */
    /* (20/11) "Preciso desistir da compra": o link discreto e o painel de confirmação (js/orcamento-desistencia.js); o servidor diz se a opção existe (entrega.pode_desistir). Depois do cancelamento, relê o pedido e leva o foco ao fim dele */
    var desiste = window.BZDesistencia ? window.BZDesistencia.criar({ API: API, aoCancelar: async function () {
      if (window.BZMaterialRecarregar) await window.BZMaterialRecarregar();
      var t = $('o-fim-encerrado-titulo'), fim = $('o-fim-encerrado');
      if (t && fim && !fim.hidden) t.focus();
    } }) : null;
    var anunciar = function (t) { $('o-link-aviso').textContent = t; };
    /* "este aparelho já guardou o link" (M4): só a id da conversa no localStorage; sem armazenamento, o cartão aparece (no pior caso, a pessoa gera outro) */
    function lerMarca() { try { return localStorage.getItem(CHAVE_GUARDADO) === conversaId; } catch (e) { return false; } }
    function marcarGuardado() { guardado = true; try { localStorage.setItem(CHAVE_GUARDADO, conversaId); } catch (e) { /* sem armazenamento */ } }
    function desmarcarGuardado() { guardado = false; try { localStorage.removeItem(CHAVE_GUARDADO); } catch (e) { /* sem armazenamento */ } }

    function valoresDe(E) {
      var Pix = window.BZPix, pr = E.proposta;
      var entrada = Pix && pr ? Pix.valorDaEntrada(pr) : null;
      return entrada == null ? null : { entrada: entrada, restante: Math.round((Number(pr.valor_total) - entrada) * 100) / 100 };
    }
    function desenharPassos(lista) {
      var lis = $('o-ped-passos').children;
      lista.forEach(function (p, i) {
        var li = lis[i];
        li.className = 'orc-passo is-' + p.estado;
        if (p.estado === 'agora') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        li.children[0].textContent = p.estado === 'feito' ? '✓' : String(p.n);
        li.children[1].textContent = p.nome + (p.valor != null ? ' · ' + dinheiro(p.valor) : '');
        li.children[2].textContent = p.estado === 'feito' ? 'feito' : p.estado === 'agora' ? 'agora' : 'depois';
        li.children[3].textContent = p.nota;
      });
    }
    /* a área de transferência moderna; se o navegador a recusa (sem permissão, página sem foco), cai para o copiar antigo com o campo selecionado */
    function copiar(texto, campo) {
      var legado = function () { return new Promise(function (ok, no) { campo.focus(); campo.select(); try { document.execCommand('copy') ? ok() : no(new Error('copy')); } catch (e) { no(e); } }); };
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(texto).catch(legado);
      return legado();
    }
    function mostrarCartao() {
      var modo = modoAtual = modoDoCartao({ codigo: codigo, guardado: guardado, linkPedido: jaTem, noEmail: noEmail });
      $('o-link').hidden = modo === 'nenhum';
      if (modo === 'nenhum') return;
      var copiar = modo === 'copiar', email = modo === 'email';
      $('o-link-titulo').textContent = copiar ? 'Guarde o link do seu pedido' : email ? TITULO_EMAIL : 'Você ainda não guardou o link do seu pedido';
      $('o-link-texto').textContent = copiar ? TEXTO_COPIAR : email ? textoEmail(para) : TEXTO_GERAR;
      $('o-link-campo').hidden = !copiar; $('o-link-acoes').hidden = !copiar; $('o-link-gerar').hidden = copiar;   /* (no modo e-mail o botão fica: o e-mail pode não ter chegado ou ter ido para outro endereço) */
      if (copiar) {
        $('o-link-campo').value = linkDoPedido(location.origin, codigo);
        $('o-link-enviar').hidden = typeof navigator.share !== 'function';
      }
    }
    /* B5 (revisão): uma falha passageira não esconde o cartão até recarregar: a próxima leitura do estado tenta de novo (até 3 vezes) */
    async function garantirLink(E) {
      if (E.entrega.link_pedido || pedindo || tentou || falhasLink >= 3) return;   /* já existe: o código em claro não volta */
      pedindo = true;
      /* (T2) criado: false = o link já existe (na corrida com o do e-mail, o estado lido ainda não o tinha): o cartão não some */
      try { var r = await API.linkPedido(false); tentou = true; if (r.criado) codigo = r.codigo; else jaTem = true; } catch (e) { falhasLink++; /* sem link agora: o cartão não aparece; as outras ações seguem */ } finally { pedindo = false; }
      mostrarCartao();
    }
    function agenda(e, E) {
      var temData = /^\d{4}-\d{2}-\d{2}$/.test(String(e.entrega_ate));
      $('o-ped-agenda').hidden = !temData;
      $('o-agenda').onclick = function () {
        var texto = arquivoCalendario(e, E.pedido ? E.pedido.codigo : '', new Date());
        if (!texto) return;
        var url = URL.createObjectURL(new Blob([texto], { type: 'text/calendar;charset=utf-8' }));
        var a = document.createElement('a');
        a.href = url; a.download = 'previsao-do-site.ics';   /* (blob: do próprio aparelho; nenhum código nele) */
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      };
    }
    /* duas etapas para o que apaga acesso: o 1º toque pede a confirmação (lida pelo leitor de tela), o 2º executa */
    /* `precisa` (opcional): só pede a confirmação quando devolve verdadeiro; senão, um toque executa */
    function comConfirmacao(botao, texto, fazer, precisa) {
      var original = botao.textContent;
      botao.onclick = async function () {
        if (precisa && !precisa()) {
          try { await fazer(); } catch (e) { anunciar(e && e.message ? e.message : 'Não foi possível agora.'); }
          return;
        }
        if (confirmando !== botao) {
          if (confirmando) confirmando.textContent = confirmando.dataset.rotulo;
          confirmando = botao; botao.dataset.rotulo = original; botao.textContent = 'Confirmar: ' + original.toLowerCase();
          anunciar(texto); return;
        }
        confirmando = null; botao.textContent = original; anunciar('');
        try { await fazer(); } catch (e) { anunciar(e && e.message ? e.message : 'Não foi possível agora.'); }
      };
    }
    function ligarBotoes(E) {
      $('o-link-copiar').onclick = async function () {
        try { await copiar($('o-link-campo').value, $('o-link-campo')); marcarGuardado(); mostrarCartao(); anunciar('Link copiado. Cole numa conversa com você mesmo ou nos favoritos.'); }
        catch (e) { $('o-link-campo').focus(); $('o-link-campo').select(); anunciar('Não consegui copiar sozinho: o link está selecionado, copie com o dedo.'); }
      };
      $('o-link-enviar').onclick = async function () {
        try { await navigator.share({ title: 'Meu pedido na Beyon Zero', url: $('o-link-campo').value }); marcarGuardado(); mostrarCartao(); anunciar('Link enviado para você.'); }
        catch (e) { if (!e || e.name !== 'AbortError') anunciar('Não consegui abrir o compartilhamento: use "Copiar o link".'); }
      };
      comConfirmacao($('o-link-novo'), 'O link que você guardou deixa de funcionar. Toque de novo para gerar o novo.', async function () {
        var r = await API.linkPedido(true);
        codigo = r.codigo; desmarcarGuardado(); jaTem = true; mostrarCartao();
        anunciar('Link novo gerado. Guarde-o: o anterior não vale mais.');
        $('o-link').scrollIntoView({ block: 'start' });
      });
      /* o link existe mas o código se perdeu: gera outro (o anterior deixa de valer). No modo e-mail (T3) pede confirmação: um toque à toa revogaria o link do e-mail */
      comConfirmacao($('o-link-gerar'), 'O link que mandamos para o seu e-mail deixa de funcionar. Toque de novo para gerar o novo.', async function () {
        var r = await API.linkPedido(true);
        codigo = r.codigo; desmarcarGuardado(); jaTem = true; mostrarCartao();
        anunciar('Link novo gerado. Guarde-o: o anterior não vale mais.');
      }, function () { return modoAtual === 'email'; });
      $('o-link-outro').onclick = async function () {
        try {
          var r = await API.outroAparelho(), campo = $('o-link-outro-campo');
          campo.hidden = false; campo.value = location.origin + '/orcamento#retomar=' + r.codigo;
          await copiar(campo.value, campo);
          anunciar('Link para o computador copiado. Vale 7 dias e abre uma vez só. Cole no navegador do computador.');
        } catch (e) { anunciar(e && e.message ? e.message : 'Não foi possível agora.'); }
      };
      comConfirmacao($('o-link-sair'), 'O link guardado deixa de funcionar e este aparelho esquece o pedido. Só faça isto num aparelho que não é seu. Para voltar depois, peça um link novo à Beyon Zero. Toque de novo para sair.', async function () {
        await API.sairDoAparelho();
        API.esquecer();
        location.reload();
      });
    }
    var ligado = false;
    function atualizar(E) {
      var e = E.entrega, pronto = !!e && E.conversa.etapa === 'em_producao';
      if (desiste) desiste.atualizar(E);   /* (antes dos retornos abaixo: o fim do pedido desistido também passa por aqui) */
      preencherAntes(E);
      PROMESSAS.forEach(function (id) { var el = $(id); if (el) el.hidden = !promessasVisiveis(E); });
      /* a pergunta do restante só aparece com a porcentagem da proposta (nunca "os outros % do total") */
      var pct = $('o-ap-resto-pct');
      if (pct && !pct.textContent) ['o-faq-restante', 'o-atalho-restante'].forEach(function (id) { var el = $(id); if (el) el.hidden = true; });
      /* M5: o interruptor do servidor está desligado: nada de "Seu pedido" nem de material; o recibo diz o que acontece */
      var lead = document.querySelector('#o-recibo .recibo__lead');
      if (lead && !lead.dataset.padrao) lead.dataset.padrao = lead.textContent;
      if (E.entrega_ligada === false && E.conversa.etapa === 'em_producao') {
        $('o-pedido').hidden = true; $('o-material').hidden = true; $('o-previa').hidden = true; $('o-noar').hidden = true; $('o-fim').hidden = true;
        if (lead) lead.textContent = FRASE_DESLIGADA;
        return;
      }
      if (lead && lead.dataset.padrao) lead.textContent = leadDoRecibo(e ? e.passo : null, lead.dataset.padrao);
      var terminou = rest ? rest.atualizar(E) : false;   /* (o site no ar e o Pix do restante, ou o pedido concluído/encerrado: ela mesma esconde o que não é da etapa) */
      if (terminou && window.BZMaterial) window.BZMaterial.avisosNoFim(e);   /* (o "Tirar o e-mail" continua ao alcance no fim do pedido) */
      if (terminou || !pronto) { $('o-pedido').hidden = true; $('o-material').hidden = true; $('o-previa').hidden = true; return; }
      jaTem = !!e.link_pedido; noEmail = !!e.link_no_email; para = e.link_no_email_para || null; conversaId = E.conversa.id;
      if (!marcaLida) { marcaLida = true; guardado = lerMarca(); }
      $('o-pedido').hidden = false;
      $('o-ped-codigo').textContent = E.pedido ? E.pedido.codigo : '';
      desenharPassos(passos(e, valoresDe(E)));
      agenda(e, E);
      if (!ligado) { ligado = true; ligarBotoes(E); }
      garantirLink(E);
      mostrarCartao();
      if (window.BZMaterial) window.BZMaterial.atualizar(E);
      if (window.BZPreviaEntrega && !prev) prev = window.BZPreviaEntrega.criar({ API: API });   /* (3b-3c) o passo 3: ver, aprovar, mandar a lista de ajustes */
      if (prev) prev.atualizar(E);
    }
    /* os passos ANTES de pagar (Task 17): a entrada e o restante saem da proposta, nunca de um número escrito à mão */
    function preencherAntes(E) {
      var Pix = window.BZPix, p = Pix && E.proposta ? Pix.percentuais(E.proposta) : null, ent = $('o-ap-entrada'), resto = $('o-ap-resto');
      if (!ent || !resto) return;
      var v = Pix && E.proposta ? Pix.valorDaEntrada(E.proposta) : null;
      ent.textContent = p && v != null ? '(' + p.entrada + '%: ' + dinheiro(v) + ')' : '';
      var restoPct = $('o-ap-resto-pct');
      if (restoPct) restoPct.textContent = p ? String(p.restante) : '';
      resto.textContent = p && v != null ? '(' + p.restante + '%: ' + dinheiro(Math.round((Number(E.proposta.valor_total) - v) * 100) / 100) + ')' : '';
    }
    return { atualizar: atualizar };
  }

  window.BZEntrega = { criar: criar, passos: passos, leadDoRecibo: leadDoRecibo, dataPorExtenso: dataPorExtenso, diaDoInstante: diaDoInstante, arquivoCalendario: arquivoCalendario, linkDoPedido: linkDoPedido,
    modoDoCartao: modoDoCartao, promessasVisiveis: promessasVisiveis, FRASE_DESLIGADA: FRASE_DESLIGADA, TITULO_EMAIL: TITULO_EMAIL, textoEmail: textoEmail };
})();
