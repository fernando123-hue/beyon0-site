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
import { pareceInjecao } from './seguranca.mjs';

export const identidadeLigada = env => !!env && env.BZ_IDENTIDADE === 'ligada';

const MAX_CORES = 6, MAX_CARACTERES = 40;
const INVISIVEIS = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
const CONTROLE = /[\u0000-\u001f\u007f\u2028\u2029]+/g;

export function coresDoCliente(briefing) {
  const cores = briefing && typeof briefing === 'object' ? briefing.identidade_visual?.cores : null;
  if (!Array.isArray(cores)) return [];
  return cores
    .filter(c => typeof c === 'string')
    .map(c => c.replace(INVISIVEIS, '').replace(CONTROLE, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CARACTERES))
    .filter(c => c && !pareceInjecao(c))
    .slice(0, MAX_CORES);
}

export const BLOCO_IDENTIDADE = `IDENTIDADE DO NEGÓCIO (para os três modelos terem a cara da empresa)
Depois de entender o negócio e antes dos passos do pedido, veja o que a empresa já tem: cores que usa, logo, site, Instagram. Uma coisa de cada vez, em fala curta, no ritmo da pessoa e sem pressa; se não tiver ou não souber, siga sem insistir; se já contou, não repita.
- Registre com atualizar_briefing em identidade_visual: as cores que ela disser (do jeito dela ou o código, como #1A2B3C), tem_logo e, em observacoes, o estilo, o site atual e o @ do Instagram.
- Não invente cor, logo nem estilo que ela não disse; "algo moderno" não é cor.
- Diga que isso ajuda a desenhar modelos com a cara da empresa. Não prometa ler o site, o Instagram nem o logo.`;
