/* "É ESTE O SEU?" NA CONVERSA (Mapa vivo v2, FASE 5a, identidade sem rede; cofre: 01 Empresa/Mapa vivo v2 - especificação 2026-11-21.md, "FASE 5").
   Quando ela escreve, numa mensagem já enviada, o endereço de um site ("marcenariadojoao.com.br") ou de um perfil ("@minhaloja",
   "instagram.com/minhaloja"), o Zero pergunta UMA vez por conversa, depois da resposta dele, com a inicial desenhada em traço (monograma):
     (M)  "É este o seu? marcenariadojoao.com.br"   [Sim, é este] [Não]
   "Sim" põe o endereço e o monograma na barra da miniatura do site (js/orcamento-nasce.js, BZOrcNasce.endereco) e isso fica na mesma aba
   (sessionStorage). "Não" fecha e não pergunta de novo. Só lê o texto que ela mesma digitou e enviou: nenhuma busca na internet, nenhuma
   imagem de terceiro, nenhuma requisição (aceite 5a). As falas e os botões são os dos toques (js/orcamento-toques.js, BZToques.kit).
   Segurança: o texto dela só sai daqui depois de passar pelo acharEndereco (lista fechada de caracteres) e só entra por textContent; o que
   está guardado no aparelho é conferido de novo antes de pintar. ES5 sintático, como os outros módulos do orçamento. */
(function (raiz, fabrica) {
  'use strict';
  var api = fabrica(raiz);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (raiz) raiz.BZOrcIdentidade = api;
})(typeof window !== 'undefined' ? window : null, function (raiz) {
  'use strict';

  var CHAVE = 'bz-identidade-';
  var SIM = 'Sim, é este', NAO = 'Não';
  var MAX_LIDO = 2000;   /* (lê só o começo de cada fala: um texto enorme não custa CPU) */
  var SVG = 'http://www.w3.org/2000/svg';
  /* os finais aceitos: os do Brasil (x.br, com 2 ou 3 letras antes) e os mais usados por negócio. Lista fechada: "fiz.isso" ou "versão 2.0" não
     viram site */
  var FINAIS = '[a-z]{2,3}\\.br|br|com|net|org|app|site|store|shop|online|io|me|art|blog|dev|tech|info|biz|co|link|page|digital|studio|design|xyz';
  /* (sem lookbehind, que falta em Safari antigo: o caractere antes vai no 1º grupo; @ e ponto antes recusam e-mail e pedaço de domínio) */
  var DOMINIO = new RegExp('(^|[^a-z0-9@._-])(?:https?:\\/\\/)?(?:www\\.)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:' + FINAIS + '))(\\/[a-z0-9._~%@\\/-]*)?(?![a-z0-9-])', 'g');
  /* (o ponto final da frase não estraga o perfil: "@loja." vale; só não vale o ponto seguido de mais nome) */
  var ARROBA = /(^|[^a-z0-9@._-])@([a-z0-9_][a-z0-9._]{0,28}[a-z0-9_])(?![a-z0-9_-]|\.[a-z0-9_])/;
  var MIN_NOME_SITE = 3;   /* (o nome do site com 1 ou 2 letras é quase sempre frase sem espaço depois do ponto: "Sr.Me", "ok.info") */
  /* endereços que não são o site dela: a própria Beyon, buscadores, e-mail grátis, WhatsApp e marketplaces */
  var DE_FORA = ['beyonzero.com.br', 'google.com', 'google.com.br', 'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.br',
    'wa.me', 'whatsapp.com', 'youtube.com', 'ifood.com.br', 'mercadolivre.com.br', 'shopee.com.br', 'olx.com.br', 'amazon.com.br'];
  /* redes sociais: o endereço só vale com o nome do perfil logo depois da barra */
  var REDES = ['instagram.com', 'facebook.com', 'tiktok.com'];
  var RESERVADOS = ['p', 'reel', 'reels', 'stories', 'explore', 'share', 'watch', 'groups', 'pages', 'profile.php', 'tv', 'video', 'tag'];
  var perguntadas = {};
  var ehObjeto = function (v) { return !!v && typeof v === 'object' && !(v instanceof Array); };
  var dentro = function (lista, host) {
    for (var i = 0; i < lista.length; i++) if (host === lista[i] || host.slice(-(lista[i].length + 1)) === '.' + lista[i]) return lista[i];
    return null;
  };
  var inicialDe = function (nome) { var m = /[a-z0-9]/.exec(nome); return m ? m[0].toUpperCase() : null; };

  function perfil(nome) {
    var inicial = inicialDe(nome);
    return inicial ? { tipo: 'perfil', mostra: '@' + nome, inicial: inicial } : null;
  }
  /* o perfil dentro do endereço da rede ("instagram.com/oficina.zeca/", "tiktok.com/@salao"); sem nome ou com página da rede, nada */
  function perfilDaRede(caminho) {
    var seg = (caminho || '').split('/')[1] || '';
    if (seg.charAt(0) === '@') seg = seg.slice(1);
    if (!/^[a-z0-9_][a-z0-9._]{0,28}[a-z0-9_]$/.test(seg) || RESERVADOS.indexOf(seg) >= 0) return null;
    return perfil(seg);
  }
  function siteDe(m) {
    var host = m[2].replace(/^www\./, '');
    if (dentro(DE_FORA, host)) return null;
    if (dentro(REDES, host)) return perfilDaRede(m[3]);
    if (host.split('.')[0].length < MIN_NOME_SITE) return null;
    var inicial = inicialDe(host);
    return inicial ? { tipo: 'site', mostra: host, inicial: inicial } : null;
  }
  /* o endereço que ela escreveu, ou null. O site vem antes do perfil */
  function acharEndereco(texto) {
    if (typeof texto !== 'string') return null;
    var t = texto.slice(0, MAX_LIDO).toLowerCase(), m, achado;
    DOMINIO.lastIndex = 0;
    while ((m = DOMINIO.exec(t))) {
      achado = siteDe(m);
      if (achado) return achado;
    }
    m = ARROBA.exec(t);
    return m ? perfil(m[2]) : null;
  }

  /* a inicial em traço: um quadrado de cantos redondos, como ícone de site (no círculo, o C lia como o símbolo de direitos autorais), e a letra sem preenchimento, desenhados por atributos (CSP sem style); decorativo */
  function monograma(doc, inicial) {
    if (typeof inicial !== 'string' || !/^[A-Z0-9]$/.test(inicial) || !doc || typeof doc.createElementNS !== 'function') return null;
    var no = function (tag, attrs) {
      var e = doc.createElementNS(SVG, tag), k;
      for (k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
      return e;
    };
    var svg = no('svg', { viewBox: '0 0 40 40', 'aria-hidden': 'true', focusable: 'false' });
    svg.appendChild(no('rect', { x: '1.5', y: '1.5', width: '37', height: '37', rx: '10', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }));
    var letra = no('text', { x: '20', y: '21', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': '22', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.1' });
    letra.textContent = inicial;
    svg.appendChild(letra);
    return svg;
  }

  function armazem() { try { return raiz && raiz.sessionStorage ? raiz.sessionStorage : null; } catch (e) { return null; } }
  function lido(id) {
    var a = armazem();
    try { return a ? a.getItem(CHAVE + id) : null; } catch (e) { return null; }
  }
  function guardar(id, valor) {
    perguntadas[id] = valor;
    var a = armazem();
    try { if (a) a.setItem(CHAVE + id, valor); } catch (e) { /* (sem armazenamento: vale a memória da página) */ }
  }

  /* "Sim": o endereço e o monograma na barra da miniatura (o nome pelo BZOrcNasce, que o mantém ao repintar) */
  function pintarNaBarra(dado) {
    var w = raiz || {}, doc = w.document;
    if (!doc || typeof doc.getElementById !== 'function') return;
    if (w.BZOrcNasce && typeof w.BZOrcNasce.endereco === 'function') w.BZOrcNasce.endereco(doc, dado.mostra);
    var marca = doc.getElementById('o-nasce-marca');
    if (!marca || (!marca.hidden && marca.getAttribute('data-inicial') === dado.inicial)) return;   /* (já pintada: o render repete, o desenho não) */
    var svg = monograma(doc, dado.inicial);
    if (!svg) return;
    while (marca.firstChild) marca.removeChild(marca.firstChild);
    marca.appendChild(svg);
    marca.setAttribute('data-inicial', dado.inicial);
    marca.hidden = false;
    if (marca.parentNode && marca.parentNode.classList) marca.parentNode.classList.add('tem-marca');
  }

  /* a fala dela mais recente com endereço (só as falas DELA: o que o Zero escreveu nunca vira cartão) */
  function enderecoDela(mensagens) {
    for (var i = mensagens.length - 1; i >= 0; i--) {
      var m = mensagens[i];
      if (ehObjeto(m) && m.papel === 'visitante') { var d = acharEndereco(m.conteudo); if (d) return d; }
    }
    return null;
  }
  function zeroRespondeu(mensagens) {
    for (var i = 0; i < mensagens.length; i++) if (ehObjeto(mensagens[i]) && mensagens[i].papel === 'agente') return true;
    return false;
  }
  /* (as palavras da pergunta presas por espaço que não quebra: a linha só quebra antes do endereço) */
  var pergunta = function (mostra) { return 'É este o seu? '.replace(/ (?=\S)/g, ' ') + mostra; };

  /* marca ANTES da resposta: recarregar com o cartão aberto não pergunta de novo nesta aba (o mesmo desenho da pergunta de coerência) */
  function perguntar(id, dado, kit) {
    guardar(id, 'perguntou');
    var texto = pergunta(dado.mostra), li = kit.fala(texto), svg = li && li.insertBefore ? monograma((raiz || {}).document, dado.inicial) : null;
    if (svg) { svg.setAttribute('class', 'msg__marca'); li.insertBefore(svg, li.firstChild || null); }
    var p = li && li.firstChild ? (svg ? li.children[1] : li.firstChild) : null, falaId = p && p.id ? p.id : null;
    kit.opcoes(texto, [{ valor: 'sim', rotulo: SIM }, { valor: 'nao', rotulo: NAO }], function (v) {
      if (v === 'sim') { guardar(id, 'sim:' + dado.mostra); pintarNaBarra(dado); } else guardar(id, 'nao');
      if (typeof kit.focarSaida === 'function') kit.focarSaida();
    }, falaId ? { falaId: falaId } : {});
  }

  /* o estado chegou (js/orcamento.js, a cada render). Devolve true só quando perguntou agora. Com o "Sim" já dado nesta aba, só repõe a barra */
  function atualizar(E) {
    var w = raiz || {}, T = w.BZToques;
    if (!ehObjeto(E) || E.reacao !== true || !T || !T.kit || !(E.mensagens instanceof Array)) return false;
    if (typeof T.comConsultor === 'function' && !T.comConsultor()) return false;
    var id = ehObjeto(E.conversa) && typeof E.conversa.id === 'string' ? E.conversa.id : null;
    if (!id) return false;
    var feito = perguntadas[id] || lido(id);
    if (typeof feito === 'string' && feito.slice(0, 4) === 'sim:') {
      var guardado = acharEndereco(feito.slice(4));
      if (guardado && guardado.mostra === feito.slice(4)) pintarNaBarra(guardado);
    }
    if (feito || !zeroRespondeu(E.mensagens)) return false;
    var dado = enderecoDela(E.mensagens);
    if (!dado) return false;
    perguntar(id, dado, T.kit);
    return true;
  }

  return Object.freeze({ acharEndereco: acharEndereco, monograma: monograma, atualizar: atualizar, pergunta: pergunta, SIM: SIM, NAO: NAO });
});
