/* ==========================================================================
   O SITE ATUAL DO CLIENTE, parte 1: O ENDEREÇO (P2 da identidade; dono, 18/12/2026: "Pode ler o site, mas com cuidado pra gente não cair
   em nenhum link malicioso"; desenho no cofre: 00 Entrada/desenho-pesquisa-identidade-antes-da-geracao-2026-12-18.md, "Reforço do P2").
   Aqui só se decide se um texto digitado PODE virar um endereço para o servidor buscar. É LISTA DE RECUSA ANTES DE QUALQUER REDE: puro,
   sem fetch e sem DNS (o DNS é conferido a cada salto, em site-atual-busca.mjs). Regras:
   • só https (um http digitado sobe para https; ftp, file, javascript, data e o resto são recusados);
   • nada de usuário ou senha, porta só a 443, sem consulta nem âncora (o que sai é origem + caminho);
   • nome de site de verdade: nunca IP (nem os disfarçados, que o analisador de URL já devolve em ponto decimal: 2130706433, 0x7f.1, 0177.0.0.1),
     nunca IPv6, nunca nome sem ponto, nunca final reservado (local, internal, localhost, test, lan, home.arpa...), nunca encurtador;
   • a recusa devolve um CÓDIGO curto, nunca o texto recebido (o texto pode ser credencial colada por engano).
   Texto digitado por visitante é dado hostil: nada daqui executa, segue ou abre nada.
   ========================================================================== */

const MAX_ENTRADA = 2048, MAX_CAMINHO = 200, MAX_HOST = 253, MAX_ROTULO = 63;
const FINAIS_RESERVADOS = new Set(['localhost', 'local', 'internal', 'test', 'invalid', 'example', 'lan', 'home', 'corp', 'intranet', 'arpa', 'onion', 'localdomain', 'private', 'domain']);
/* encurtadores e redirecionadores: a página de verdade fica escondida atrás deles */
const ENCURTADORES = [
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'v.gd', 'ow.ly', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'bl.ink', 's.id', 'rb.gy',
  'encurtador.com.br', 'lnkd.in', 'wa.me', 'youtu.be', 'amzn.to', 'fb.me', 'instagr.am', 'migre.me', 'goo.su', 'u.to', 'bit.do', 'clck.ru', 'adf.ly', 'shorte.st', 'qr.net',
  'qrco.de', 'l.instagram.com', 'l.facebook.com', 'lm.facebook.com', 'urlz.fr', 'x.co', 'ift.tt', 'dlvr.it', 'trib.al', 'snip.ly', 'short.io', 'tr.ee', 'link.tree', 'lin.ky'
];
/* sufixos públicos de vários rótulos que mais aparecem (sem a lista pública completa): "com.br" sozinho não é site de ninguém */
const SUFIXOS_PUBLICOS = new Set([
  'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'eco.br', 'blog.br', 'art.br', 'tur.br', 'ind.br', 'inf.br', 'mil.br', 'adv.br', 'med.br', 'eng.br', 'jus.br', 'leg.br', 'mp.br',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'com.ar', 'com.pt', 'co.za', 'com.mx', 'com.co', 'com.uy', 'com.py', 'com.pe', 'com.ve', 'co.jp', 'co.nz', 'com.cn'
]);

export const ehSufixoPublico = host => SUFIXOS_PUBLICOS.has(String(host || '').toLowerCase());
const semWww = h => h.replace(/^www\./, '');

/* o mesmo site: o mesmo nome (com ou sem www) ou subdomínio dele; "empresa.com.br.evil.com" e "notempresa.com.br" não */
export function mesmoSite(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const A = semWww(a.toLowerCase().replace(/\.$/, '')), B = semWww(b.toLowerCase().replace(/\.$/, ''));
  if (!A || !B) return false;
  if (A === B) return true;
  const [curto, longo] = A.length < B.length ? [A, B] : [B, A];
  return curto.includes('.') && !ehSufixoPublico(curto) && longo.endsWith('.' + curto);
}

const recusa = motivo => ({ ok: false, motivo });
const ROTULO = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const FINAL_VALIDO = /^(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$/;

/* a decisão sobre o NOME (vale para o endereço digitado e para cada salto de redirecionamento): { ok } ou { ok:false, motivo } */
export function nomeDeSiteValido(host) {
  if (typeof host !== 'string') return recusa('nome');
  const h = host.toLowerCase().replace(/\.$/, '');
  if (!h || h.length > MAX_HOST || h.startsWith('[') || h.includes(':')) return recusa('ip');
  const rotulos = h.split('.');
  if (rotulos.length < 2) return recusa('interno');
  if (!rotulos.every(r => r.length <= MAX_ROTULO && ROTULO.test(r))) return recusa('nome');
  const final = rotulos[rotulos.length - 1];
  if (/^\d/.test(final) || rotulos.every(r => /^\d+$/.test(r))) return recusa('ip');
  if (FINAIS_RESERVADOS.has(final) || h.endsWith('.home.arpa')) return recusa('interno');
  if (!FINAL_VALIDO.test(final)) return recusa('nome');
  if (ehSufixoPublico(h)) return recusa('nome');
  if (ENCURTADORES.some(e => h === e || h.endsWith('.' + e))) return recusa('encurtador');
  return { ok: true, host: h };
}

/* texto digitado -> { ok:true, url, host } | { ok:false, motivo } */
export function enderecoDoSite(entrada) {
  if (typeof entrada !== 'string') return recusa('formato');
  if (entrada.length > MAX_ENTRADA) return recusa('tamanho');
  const t = entrada.replace(/^ +| +$/g, '');   /* (só espaços das pontas; quebra de linha, tabulação e nulo no meio ou na ponta são recusados abaixo) */
  if (!t) return recusa('vazio');
  /* controle e invisíveis (U+200B a U+200F, U+202A a U+202E, U+2060 a U+206F, BOM), a barra invertida e o '@' (usuário@, truque host#@outro; custa o caminho raro /@perfil) */
  if (/[\s\u0000-\u001f\u007f-\u009f\\@\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(t)) return recusa('controle');
  let bruto = t;
  const comEsquema = /^([a-z][a-z0-9+.-]*):\/\//i.exec(t);
  if (comEsquema) {
    if (!/^https?$/i.test(comEsquema[1])) return recusa('esquema');
  } else if (/^(javascript|data|file|mailto|tel|vbscript|blob|about|view-source|chrome|ftp|ws|wss):/i.test(t)) {
    return recusa('esquema');
  } else {
    bruto = 'https://' + t.replace(/^\/+/, '');
  }
  let u;
  try { u = new URL(bruto); } catch { return recusa('formato'); }
  if (u.username || u.password) return recusa('credenciais');
  /* (o http digitado sobe para https: a porta 80 implícita some e o que sobra tem de ser nenhuma ou 443) */
  if (u.port && u.port !== '443') return recusa('porta');
  const nome = nomeDeSiteValido(u.hostname);
  if (!nome.ok) return nome;
  const caminho = u.pathname || '/';
  if (/%(?:[01][0-9a-f]|7f)/i.test(caminho)) return recusa('controle');
  if (caminho.length > MAX_CAMINHO) return recusa('tamanho');
  return { ok: true, url: 'https://' + nome.host + caminho, host: nome.host };
}

const ehV4 = ip => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip);
function octetos(ip) {
  if (!ehV4(ip)) return null;
  const p = ip.split('.');
  if (p.some(o => (o.length > 1 && o[0] === '0') || Number(o) > 255)) return null;   /* (zero à esquerda é octal em alguns lugares: recusa) */
  return p.map(Number);
}
function v4Publico(ip) {
  const o = octetos(ip);
  if (!o) return false;
  const [a, b, c] = o;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;   /* (CGNAT) */
  if (a === 169 && b === 254) return false;   /* (link local e os metadados das nuvens) */
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false;   /* (relé 6to4 anycast, desativado) */
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

/* IPv6 em oito grupos de 16 bits, ou null se não for um IPv6 bem formado */
function gruposV6(ip) {
  if (!/^[0-9a-f:.]+$/i.test(ip) || !ip.includes(':')) return null;
  let s = ip.toLowerCase();
  const ultimo = s.slice(s.lastIndexOf(':') + 1);
  if (ultimo.includes('.')) {   /* (cauda em v4: ::ffff:127.0.0.1) */
    const o = octetos(ultimo);
    if (!o) return null;
    s = s.slice(0, s.lastIndexOf(':') + 1) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const partes = s.split('::');
  if (partes.length > 2) return null;
  const lado = t => (t === '' ? [] : t.split(':'));
  const a = lado(partes[0]), b = partes.length === 2 ? lado(partes[1]) : [];
  const falta = 8 - a.length - b.length;
  if (partes.length === 1 ? falta !== 0 : falta < 1) return null;
  const todos = [...a, ...Array(partes.length === 2 ? falta : 0).fill('0'), ...b];
  if (todos.length !== 8 || !todos.every(g => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return todos.map(g => parseInt(g, 16));
}
const v4DeGrupos = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');

/* o endereço de IP é de internet pública? (v4 e v6, com os disfarçados: mapeado em v4, NAT64, 6to4) */
export function ipPublico(ip) {
  if (typeof ip !== 'string' || !ip) return false;
  if (!ip.includes(':')) return v4Publico(ip);
  const g = gruposV6(ip);
  if (!g) return false;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return v4Publico(v4DeGrupos(g[6], g[7]));   /* ::ffff:a.b.c.d */
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every(x => x === 0)) return v4Publico(v4DeGrupos(g[6], g[7]));   /* NAT64 */
  if ((g[0] & 0xe000) !== 0x2000) return false;   /* só unicast global (2000::/3): fora ficam ::, ::1, fc00::/7, fe80::/10, ff00::/8, 100::/64... */
  if (g[0] === 0x2001 && (g[1] <= 0x01ff || g[1] === 0x0db8)) return false;   /* protocolos IETF/Teredo e documentação */
  if (g[0] === 0x2002) return v4Publico(v4DeGrupos(g[1], g[2]));   /* 6to4: o v4 vai embutido */
  if (g[0] === 0x3fff && g[1] <= 0x0fff) return false;   /* documentação */
  return true;
}
