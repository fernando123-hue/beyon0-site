/* ==========================================================================
   A IDENTIDADE DO CLIENTE ANTES DOS TRÊS MODELOS (P0; dono, 18/12/2026; desenho no cofre:
   00 Entrada/desenho-pesquisa-identidade-antes-da-geracao-2026-12-18.md).
   • identidadeLigada(env): BZ_IDENTIDADE === 'ligada'. Desligada por padrão; desligada, o Zero e a geração são os de sempre.
   • coresDoCliente(briefing): as cores que a pessoa disse (identidade_visual.cores), limpas e limitadas. Texto do visitante:
     chega ao modelo entre aspas e como dado, nunca como instrução (o pedidoDoTrilho as cita com JSON.stringify).
   • BLOCO_IDENTIDADE: o que o Zero acrescenta ao prompt com o interruptor ligado: perguntar com calma o que a empresa já
     tem (cores, logo, site, Instagram) e guardar no briefing. Não promete ler nada: logo, site e Instagram são as etapas
     seguintes (P1 a P3) e só mudam o que o Zero diz quando existirem.
   ========================================================================== */

export const identidadeLigada = env => !!env && env.BZ_IDENTIDADE === 'ligada';

/* LISTA FECHADA (revisão de segurança, 18/12): a cor entra no pedido como instrução do código, então só passa o que é cor de verdade:
   código hexadecimal (#RGB ou #RRGGBB) ou até 4 palavras de uma lista de nomes de cor e ligações ("azul marinho", "dourado e preto").
   Qualquer outra palavra, caractere escondido (tag U+E00xx, soft hyphen, ALM), marca ou pontuação descarta a cor inteira. A heurística
   pareceInjecao não serve de defesa aqui: o próprio código diz que ela acerta menos da metade. */
const MAX_CORES = 6, MAX_PALAVRAS = 4;
const HEXADECIMAL = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const PALAVRAS_DE_COR = new Set((
  'preto branco cinza prata dourado ouro amarelo laranja vermelho vinho bordo rosa roxo lilas violeta azul verde marrom bege creme nude ' +
  'turquesa ciano magenta caramelo terracota salmao coral grafite chumbo petroleo marinho royal celeste musgo oliva esmeralda lavanda areia ' +
  'cobre bronze champanhe mostarda goiaba pessego limao menta rubi safira ametista indigo anil carmim fucsia offwhite off white black gold ' +
  'silver navy claro escuro forte suave vivo neon pastel fosco bebe agua pink gelo perolado metalico cafe chocolate telha tijolo ferrugem ' +
  'e com de do da').split(' '));
const semAcento = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function corValida(c) {
  const texto = c.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (HEXADECIMAL.test(texto)) return texto;
  if (!/^[A-Za-z\u00C0-\u00FF -]+$/.test(texto)) return null;
  const palavras = semAcento(texto).replace(/-/g, ' ').split(' ').filter(Boolean);
  if (!palavras.length || palavras.length > MAX_PALAVRAS || !palavras.every(p => PALAVRAS_DE_COR.has(p))) return null;
  if (palavras.every(p => p === 'e' || p === 'com' || p === 'de' || p === 'do' || p === 'da')) return null;
  return palavras.join(' ');
}

export function coresDoCliente(briefing) {
  const cores = briefing && typeof briefing === 'object' ? briefing.identidade_visual?.cores : null;
  if (!Array.isArray(cores)) return [];
  const vistas = [];
  for (const c of cores) {
    const v = typeof c === 'string' ? corValida(c) : null;
    if (v && !vistas.some(x => x.toLowerCase() === v.toLowerCase())) vistas.push(v);
    if (vistas.length === MAX_CORES) break;
  }
  return vistas;
}

export const BLOCO_IDENTIDADE = `IDENTIDADE DO NEGÓCIO (para os três modelos terem a cara da empresa)
Depois de entender o negócio e antes dos passos do pedido, veja o que a empresa já tem: cores que usa, logo, site, Instagram. Uma coisa de cada vez, em fala curta, no ritmo da pessoa e sem pressa; se não tiver ou não souber, siga sem insistir; se já contou, não repita.
- Registre com atualizar_briefing em identidade_visual: as cores que ela disser (do jeito dela ou o código, como #1A2B3C), tem_logo e, em observacoes, o estilo, o site atual e o @ do Instagram.
- Não invente cor, logo nem estilo que ela não disse; "algo moderno" não é cor.
- Diga que isso ajuda a desenhar modelos com a cara da empresa. Não prometa ler o site, o Instagram nem o logo.`;
