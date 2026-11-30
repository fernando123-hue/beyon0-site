/* ==========================================================================
   A SAÍDA DO ZAP (PR 2b, revisões rodada 1; docs/specs/2026-11-29-whatsapp-zero-sabe-zap.md): tudo o que vai pelo número
   oficial passa aqui, por último, no responder.
   • Link: só beyonzero.com.br. Qualquer outro domínio (encurtador, "pagamento-beyon.com") vira o link da Beyon: um texto de
     visitante não faz o número verificado mandar link de golpe (revisão de segurança, 1). E-mail não é link.
   • Os textos fixos do Zero do site que falam de botão e tela (identidade e recado) viram a versão de Zap.
   • Frase com recado sem dizer onde: ganha o link do site (no Zap não há o botão).
   TEMPO: o texto é lido palavra a palavra (separada por espaço) e cada palavra é testada com expressões ancoradas, sem
   repetição aninhada: tempo linear no tamanho do texto (teste com 40 mil caracteres hostis).
   ========================================================================== */
import { IDENTIDADE_FIXO } from '../_vendas/travas-identidade.mjs';
import { RECADO_FIXO } from '../_vendas/zero.mjs';

export const LINK_DA_BEYON = 'beyonzero.com.br/orcamento';
const RECADO_ZAP = `Se quiser falar com o dono, deixe um recado no site, em ${LINK_DA_BEYON}. Ele lê e responde no contato que você deixar.`;
const IDENTIDADE_ZAP = `Sou uma IA, o Zero da Beyon Zero. Quem toca a empresa é o dono; para falar com ele, é só deixar um recado no site, em ${LINK_DA_BEYON}.`;
const FIXOS = [[IDENTIDADE_FIXO, IDENTIDADE_ZAP], [RECADO_FIXO, RECADO_ZAP]];

const PALAVRA_MAX = 400;   /* (uma "palavra" maior que isso é tratada inteira como link de fora: nada de varrer texto hostil gigante) */
const TLDS = new Set(['com', 'net', 'org', 'br', 'io', 'ly', 'me', 'app', 'link', 'info', 'biz', 'xyz', 'site', 'online', 'shop', 'store', 'co', 'tk', 'gl', 'gg', 'page', 'dev', 'ai', 'cc', 'to', 'sh', 'us', 'tv', 'club', 'top', 'live', 'pro', 'vip', 'click', 'pix', 'ws', 'su', 'ru']);
const DA_BEYON = /^(?:https?:\/\/)?(?:www\.)?beyonzero\.com\.br(?:[/?#]\S*)?$/i;
const COM_ESQUEMA = /^https?:\/\//i;

/* o host de um candidato (sem esquema, até a 1ª / ? #), ou null */
function hostDe(c) {
  const semEsquema = c.replace(COM_ESQUEMA, '');
  const fim = semEsquema.search(/[/?#]/);
  return (fim < 0 ? semEsquema : semEsquema.slice(0, fim)).toLowerCase();
}
/* é endereço? com http(s), ou host com 2+ partes, só letras/números/hífen em cada parte, e a terminação conhecida */
function eLink(c) {
  if (COM_ESQUEMA.test(c)) return true;
  const partes = hostDe(c).split('.');
  if (partes.length < 2 || partes.some(p => !/^[a-z0-9-]+$/.test(p))) return false;
  return TLDS.has(partes.at(-1)) && /[a-z]/.test(partes.at(-2));
}
/* dentro de uma palavra: o pedaço que pode ser link (tira pontuação das pontas; e-mail não é link) → { antes, link, depois } */
function candidato(palavra) {
  if (palavra.length > PALAVRA_MAX) return { antes: '', link: palavra, depois: '' };
  const esquema = palavra.search(/https?:\/\//i);
  /* (sem esquema, o que vem depois do último ":", como em "veja:bit.ly/x") */
  const de = esquema >= 0 ? esquema : palavra.lastIndexOf(':') + 1;
  const k = palavra.slice(de).search(/[a-z0-9]/i);
  const i = esquema >= 0 ? esquema : k < 0 ? -1 : de + k;
  if (i < 0) return null;
  const resto = palavra.slice(i);
  const nucleo = resto.replace(/[.,;:!?)\]"'»”]+$/, '');
  if (!nucleo || !eLink(nucleo)) return null;
  return { antes: palavra.slice(0, i), link: nucleo, depois: resto.slice(nucleo.length) };
}

export function linksDeFora(texto) {
  return String(texto).split(/\s+/).map(candidato).filter(c => c && !DA_BEYON.test(c.link)).map(c => c.link);
}

export function paraOZap(texto) {
  let t = String(texto);
  for (const [site, zap] of FIXOS) t = t.split(site).join(zap);
  t = t.replace(/\S+/g, palavra => {
    const c = candidato(palavra);
    return c && !DA_BEYON.test(c.link) ? c.antes + LINK_DA_BEYON + c.depois : palavra;
  });
  if (/\brecado\b/i.test(t) && !t.includes('beyonzero.com.br')) t = t.trimEnd() + ` O recado fica no site, em ${LINK_DA_BEYON}.`;
  return t;
}
