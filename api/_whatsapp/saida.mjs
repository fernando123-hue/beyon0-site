/* ==========================================================================
   A SAÍDA DO ZAP (PR 2b, revisões rodadas 1 e 2; docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md): tudo o que vai pelo
   número oficial passa aqui, por último, no responder.
   • Link: só beyonzero.com.br. Qualquer outro endereço vira o link da Beyon: um texto de visitante não faz o número
     verificado mandar link de golpe (revisão de segurança, rodada 1).
     Rodada 2: a lista fechada de terminações deixava passar (.cloud, .com.ar, .de...), e a marcação do WhatsApp ou a
     pontuação colada escondiam o link (*golpe.com*, oi,golpe.com, [x](golpe.com)). Agora o texto é VARRIDO atrás de
     "rótulo.rótulo": é link quando a última parte é só letras (2 ou mais), quando há letra fora do ASCII ou "xn--" (domínio
     com letra parecida) ou quando é um IP; e qualquer coisa com "esquema://" (http, hxxp...) é link. O texto é
     normalizado (NFKC) antes, e os pontos "。．｡" contam como ponto. E-mail não é link (a parte antes e depois do @).
     Aceito: frase colada sem espaço ("Ok.Valeu") vira o link da Beyon; é raro e não faz mal.
   • Só um link por mensagem: o 1º de fora vira o link da Beyon (se ela ainda não tem um); os outros, "o site da Beyon".
   • Os textos fixos do Zero do site que falam de botão e tela (identidade, recado, pagamento) viram a versão de Zap.
   • Frase com recado sem dizer onde: ganha o link do site (no Zap não há o botão).
   TEMPO: só se tenta casar no começo de um rótulo (lookbehind) e o rótulo não contém ponto: tempo linear no tamanho do
   texto (teste com 80 mil caracteres hostis). Rodada 3: invisíveis saem antes; e-mail só com parte local e sem caminho. Um achado com mais de ACHADO_MAX caracteres é sempre tratado como de fora.
   ========================================================================== */
import { IDENTIDADE_FIXO } from '../_vendas/travas-identidade.mjs';
import { RECADO_FIXO } from '../_vendas/zero.mjs';
import { RESPOSTAS_PAGAMENTO } from '../_vendas/promessa.mjs';

/* o contrato do envio (o remetente é injetado no responder; hoje não existe nenhum, o canal está fechado:
   docs/specs/2026-12-02-whatsapp-canal-fechado.md): o limite do texto da Cloud API da Meta e o erro com motivo curto, sem
   conteúdo (vai ao banco e ao log) */
export const TEXTO_MAX_ENVIO = 4096;
export class ErroEnvio extends Error {
  constructor(motivo) { super(motivo); this.name = 'ErroEnvio'; this.motivo = motivo; }
}

export const LINK_DA_BEYON = 'beyonzero.com.br/orcamento';
const OUTRO_LINK = 'o site da Beyon';
const RECADO_ZAP = `Se quiser falar com o dono, deixe um recado no site, em ${LINK_DA_BEYON}. Ele lê e responde no contato que você deixar.`;
const IDENTIDADE_ZAP = `Sou uma IA, o Zero da Beyon Zero. Quem toca a empresa é o dono; para falar com ele, é só deixar um recado no site, em ${LINK_DA_BEYON}.`;
const PAGAMENTO_ZAP = {
  pagamento: `Quem confirma que o pagamento entrou é o sistema, pelo aviso do Mercado Pago, não eu. Se algo parecer errado, deixe um recado no site, em ${LINK_DA_BEYON}.`,
  condicao: `O valor e o sinal são os do escopo confirmado, iguais para todos, e eu não mudo condições por aqui. Para qualquer ajuste, deixe um recado no site, em ${LINK_DA_BEYON}.`,
  meio: `O pagamento é só pelo site, em ${LINK_DA_BEYON}, depois de você escolher um dos três modelos. Por aqui eu não mando link de pagamento.`
};
const FIXOS = [
  [IDENTIDADE_FIXO, IDENTIDADE_ZAP], [RECADO_FIXO, RECADO_ZAP],
  ...Object.keys(PAGAMENTO_ZAP).map(k => [RESPOSTAS_PAGAMENTO[k], PAGAMENTO_ZAP[k]])
];

const ACHADO_MAX = 400;
const HOSTS_DA_BEYON = new Set(['beyonzero.com.br', 'www.beyonzero.com.br']);
const PONTOS = /[。．｡]/g;
/* (1) "esquema://" + o resto até espaço ou marcação; (2) rótulo(.rótulo)+ e um caminho opcional de caracteres de URL */
const ACHADO = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{0,15}:\/\/[^\s<>"'`*_~()[\]{}|\\^]+)|(?<![\p{L}\p{N}-])([\p{L}\p{N}-]+(?:[.。．｡][\p{L}\p{N}-]+)+)([/?#][\w\-.~%/?=&#+]*)?/giu;
const CAMINHO_SEGURO = /^[\w\-.~%/?=&#+]*$/;
const PONTUACAO_FINAL = /[.,;:!?]+$/;

/* (rodada 3) invisíveis (formato e controle, menos quebra de linha e tab): "golpe​.com" escondia o domínio e o U+202E
   inverte a leitura. Saem do texto inteiro (aceito: emoji de família perde a junção) */
const INVISIVEIS = /[\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;
const limpo = texto => String(texto).normalize('NFKC').replace(INVISIVEIS, '');
const LOCAL = /[\p{L}\p{N}._%+-]/u;
const LOCAL_MAX = 64;
/* a parte local de um e-mail que termina logo antes de "@" em `fim` ('' se não houver) */
function parteLocal(texto, fim) {
  let i = fim;
  while (i > 0 && fim - i < LOCAL_MAX && LOCAL.test(texto[i - 1])) i--;
  return texto.slice(i, fim);
}

function eIp(partes) {
  return partes.length === 4 && partes.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}
/* com esquema: da Beyon só se http(s), sem "@" antes do host e com caminho de caracteres de URL */
function comEsquemaDaBeyon(link) {
  const m = /^(https?):\/\/([^/?#]*)(.*)$/i.exec(link);
  if (!m || m[2].includes('@')) return false;
  return HOSTS_DA_BEYON.has(m[2].replace(/:\d+$/, '').toLowerCase()) && CAMINHO_SEGURO.test(m[3]);
}
/* sem esquema: é link? (o host já com os pontos normalizados) */
function hostELink(host) {
  const partes = host.split('.');
  if (eIp(partes)) return true;
  if (/[^\x00-\x7F]/.test(host) || /(?:^|\.)xn--/i.test(host)) return true;
  return /^\p{L}{2,}$/u.test(partes.at(-1));
}

/* cada achado do texto → { inicio, fim, link, deFora } (fim sem a pontuação final) */
function achados(texto) {
  const lista = [];
  for (const m of texto.matchAll(ACHADO)) {
    const bruto = m[0];
    const inicio = m.index;
    const nucleo = bruto.replace(PONTUACAO_FINAL, '');
    const fim = inicio + nucleo.length;
    if (!nucleo) continue;
    if (nucleo.length > ACHADO_MAX) { lista.push({ inicio, fim, link: nucleo, deFora: true }); continue; }
    if (m[1]) { lista.push({ inicio, fim, link: nucleo, deFora: !comEsquemaDaBeyon(nucleo) }); continue; }
    const host = m[2].replace(PONTOS, '.');
    const daBeyon = HOSTS_DA_BEYON.has(host.toLowerCase()) && !/[^\x00-\x7F]/.test(host);
    /* e-mail (rodada 3: só com parte local de verdade e sem caminho; "@golpe.com" solto, "a@golpe.com/x" e
       "beyonzero.com.br@golpe.com", que imita o link da Beyon, são link): a parte antes do @ e o domínio ficam */
    const semCaminho = !m[3];
    if (texto[inicio + m[2].length] === '@' && semCaminho && LOCAL.test(texto[inicio + m[2].length + 1] || '')) continue;
    if (texto[inicio - 1] === '@' && semCaminho) {
      const local = parteLocal(texto, inicio - 1);
      if (local && !HOSTS_DA_BEYON.has(local.toLowerCase())) continue;
    }
    if (!hostELink(host)) continue;
    lista.push({ inicio, fim, link: nucleo, deFora: !daBeyon });
  }
  return lista;
}

export function linksDeFora(texto) {
  return achados(limpo(texto)).filter(a => a.deFora).map(a => a.link);
}

export function paraOZap(texto) {
  let t = String(texto);
  for (const [site, zap] of FIXOS) t = t.split(site).join(zap);
  t = limpo(t);
  const lista = achados(t);
  let temDaBeyon = lista.some(a => !a.deFora);
  let saida = '';
  let pos = 0;
  for (const a of lista) {
    if (!a.deFora) continue;
    saida += t.slice(pos, a.inicio) + (temDaBeyon ? OUTRO_LINK : LINK_DA_BEYON);
    temDaBeyon = true;
    pos = a.fim;
  }
  t = saida + t.slice(pos);
  if (/\brecado\b/i.test(t) && !t.includes('beyonzero.com.br')) t = t.trimEnd() + ` O recado fica no site, em ${LINK_DA_BEYON}.`;
  return t;
}
