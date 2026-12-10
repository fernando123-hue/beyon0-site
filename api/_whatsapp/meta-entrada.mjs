/* ==========================================================================
   A ENTRADA DO WHATSAPP PELA API OFICIAL DA META (docs/specs/2026-12-02-whatsapp-canal-fechado.md, "o que a porta nova precisa trazer").
   Este arquivo só sabe conferir e ler; quem o usa é a porta (api/whatsapp.mjs, oculta enquanto o canal está desligado ou incompleto).
   Formatos da Cloud API (conferir na doc da Meta antes de ligar; o ensaio com o número de teste prova):
   - assinatura: cabeçalho X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 em hex do corpo CRU com o SEGREDO DO APP;
   - verificação do webhook (GET): hub.mode=subscribe, hub.verify_token (a senha que nós definimos), hub.challenge (devolver igual);
   - corpo: { object, entry: [{ id, changes: [{ field: "messages", value: { metadata: { phone_number_id }, contacts, messages: [...], statuses: [...] } }] }] }.
   Só entra mensagem RECEBIDA (value.messages). Status (entrega, leitura), eco da própria mensagem e qualquer outro campo são ignorados.
   O log nunca leva número, texto, id da mensagem nem corpo.
   ========================================================================== */
import { createHmac, timingSafeEqual } from 'node:crypto';

const HEX_64 = /^[0-9a-f]{64}$/i;
const PREFIXO = 'sha256=';
/* ids da Meta: wamid.<base64>, números; nada de espaço nem caractere de controle */
const ID = /^[A-Za-z0-9._:=+\/-]{1,200}$/;
/* um só lugar para os formatos: a entrada e o envio (meta-envio.mjs importa daqui) não se separam */
export const NUMERO_DESTINO = /^[0-9]{6,20}$/;
/* o phone_number_id da Meta é só dígitos (com "." um id ".." mudaria o caminho do envio) */
export const ID_NUMERO = /^[0-9]{5,25}$/;
export const ID_MENSAGEM = ID;
export const SEGREDO_MIN = 32;       /* segredo do app e senha de verificação: 32+ caracteres (spec 2026-12-02, "Quem mandou") */
const TIPO = /^[a-z_]{1,30}$/;
const SEGUNDOS = /^[0-9]{9,11}$/;
export const TEXTO_MAX = 4096;
export const ENTRADAS_MAX = 50;       /* entradas por pedido */
export const MENSAGENS_MAX = 50;      /* mensagens no total de um pedido */
/* a Meta reenvia por horas e em lote; o texto livre só vale na janela de 24 h depois da mensagem da pessoa. Mais velho que
   isto não adianta responder (o envio seria recusado). O repetido DURÁVEL (message_id único no banco) segura o reenvio dentro da janela. */
export const IDADE_MAX_MS = 23 * 3600e3;
export const FUTURO_MAX_MS = 5 * 60e3;

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const proprio = (o, k) => (objeto(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const texto = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);

/* confere X-Hub-Signature-256 sobre o corpo cru, em tempo constante */
export function assinaturaValida(corpoCru, cabecalho, segredoDoApp) {
  if (typeof cabecalho !== 'string' || !cabecalho.startsWith(PREFIXO) || typeof segredoDoApp !== 'string' || segredoDoApp.length < SEGREDO_MIN) return false;
  const hex = cabecalho.slice(PREFIXO.length);
  if (!HEX_64.test(hex)) return false;
  try {
    const bytes = corpoCru instanceof ArrayBuffer ? new Uint8Array(corpoCru) : corpoCru;   /* req.arrayBuffer() devolve ArrayBuffer */
    const esperada = createHmac('sha256', segredoDoApp).update(bytes).digest();
    return timingSafeEqual(esperada, Buffer.from(hex, 'hex'));
  } catch { return false; }   /* corpo de tipo estranho: recusa, nunca lança */
}

/* a verificação do webhook (GET): devolve o desafio só se o modo e a senha baterem (comparação em tempo constante).
   O desafio tem de ser só dígitos (a Meta manda um número): nada de refletir texto livre na resposta */
export function verificacaoDoWebhook(params, senhaEsperada) {
  if (typeof senhaEsperada !== 'string' || senhaEsperada.length < SEGREDO_MIN) return { ok: false };
  const modo = params.get('hub.mode');
  const senha = params.get('hub.verify_token');
  const desafio = params.get('hub.challenge');
  if (modo !== 'subscribe' || typeof senha !== 'string' || typeof desafio !== 'string' || !/^[0-9]{1,20}$/.test(desafio)) return { ok: false };
  /* HMAC dos dois lados (tamanho fixo): a comparação não revela nem o tamanho da senha */
  const resumo = s => createHmac('sha256', 'verificacao-do-webhook').update(s).digest();
  if (!timingSafeEqual(resumo(senha), resumo(senhaEsperada))) return { ok: false };
  return { ok: true, desafio };
}

/* o horário da mensagem em ms (a Meta manda segundos, em texto); null quando não dá para ler */
function horarioEmMs(ts) {
  const s = typeof ts === 'number' && Number.isFinite(ts) ? String(Math.trunc(ts)) : ts;
  return typeof s === 'string' && SEGUNDOS.test(s) ? Number(s) * 1000 : null;
}

/* uma mensagem: { ok: true, mensagem } ou { ok: false, motivo } (o motivo vai ao log: nunca leva conteúdo).
   `horario` é OBRIGATÓRIO e vem do corpo assinado: sem ele o "aceito" mandado antes de a pessoa receber o texto do aceite
   passaria a valer (spec, "A mensagem entregue ao responder") */
export function lerMensagem(m, numeroId, agora = Date.now()) {
  if (!objeto(m)) return { ok: false, motivo: 'mensagem fora do formato' };
  const id = texto(proprio(m, 'id'), ID);
  if (!id) return { ok: false, motivo: 'message.id fora do formato' };
  const tipo = texto(proprio(m, 'type'), TIPO);
  if (!tipo) return { ok: false, motivo: 'message.type fora do formato' };
  const de = texto(proprio(m, 'from'), NUMERO_DESTINO);
  const horario = horarioEmMs(proprio(m, 'timestamp'));
  if (horario === null) return { ok: false, motivo: 'message.timestamp ausente ou fora do formato' };
  if (agora - horario > IDADE_MAX_MS) return { ok: false, motivo: 'mensagem velha' };
  if (horario - agora > FUTURO_MAX_MS) return { ok: false, motivo: 'mensagem do futuro' };
  let corpoTexto = null;
  if (tipo === 'text') {
    const t = proprio(proprio(m, 'text'), 'body');
    if (typeof t !== 'string' || !t.trim()) return { ok: false, motivo: 'text.body fora do formato' };
    if (t.length > TEXTO_MAX) return { ok: false, motivo: 'text.body grande demais' };
    corpoTexto = t;
  }
  const mensagem = { id, de, texto: corpoTexto, tipo, numeroId, conversaId: null, nova: false, horario };
  return { ok: true, mensagem: corpoTexto === null ? { ...mensagem, semTexto: true } : mensagem };
}

/* o corpo inteiro do pedido: devolve { mensagens, ignoradas: [motivo...] }. Só value.messages entra; statuses e outros campos
   são ignorados sem erro (a Meta reenvia o que não recebe 200). Limites de entradas e de mensagens contra pedido gigante.
   numeroIdEsperado (texto ou lista): o phone_number_id configurado. A assinatura só prova que o corpo veio do APP; mensagem de outro
   número do mesmo app (teste, outra conta) é ignorada, para o Zero não responder por ele nem misturar o teto por número.
   Lista vazia ou texto vazio = nada passa (falha fechado). */
export function lerCorpo(corpo, agora = Date.now(), { numeroIdEsperado } = {}) {
  const permitidos = numeroIdEsperado === undefined ? null : [].concat(numeroIdEsperado).map(String);
  const mensagens = [], ignoradas = [];
  if (!objeto(corpo) || proprio(corpo, 'object') !== 'whatsapp_business_account') return { mensagens, ignoradas: ['objeto fora do formato'] };
  const entradas = proprio(corpo, 'entry');
  if (!Array.isArray(entradas) || !entradas.length || entradas.length > ENTRADAS_MAX) return { mensagens, ignoradas: ['entry fora do formato'] };
  for (const entrada of entradas) {
    const mudancas = proprio(entrada, 'changes');
    if (!Array.isArray(mudancas)) { ignoradas.push('changes fora do formato'); continue; }
    for (const mudanca of mudancas) {
      if (proprio(mudanca, 'field') !== 'messages') { ignoradas.push('campo ignorado'); continue; }
      const valor = proprio(mudanca, 'value');
      const lista = proprio(valor, 'messages');
      if (lista === undefined) { ignoradas.push('sem mensagem recebida'); continue; }   /* status, entrega, leitura */
      const numeroId = texto(proprio(proprio(valor, 'metadata'), 'phone_number_id'), ID_NUMERO);
      if (!numeroId) { ignoradas.push('phone_number_id fora do formato'); continue; }
      if (permitidos && !permitidos.includes(numeroId)) { ignoradas.push('numero nao configurado'); continue; }
      if (!Array.isArray(lista)) { ignoradas.push('messages fora do formato'); continue; }
      for (const m of lista) {
        if (mensagens.length >= MENSAGENS_MAX) { ignoradas.push('lote acima do limite'); break; }
        const lida = lerMensagem(m, numeroId, agora);
        if (!lida.ok) { ignoradas.push(lida.motivo); continue; }
        mensagens.push(lida.mensagem);
      }
    }
  }
  return { mensagens, ignoradas };
}

/* repetidos na memória da INSTÂNCIA do Worker (primeira barreira; a que garante é o message_id único no banco). true = já visto no prazo.
   visto.esquecer(chave): a porta (api/whatsapp.mjs) chama quando o trabalho LANÇA, para o mesmo corpo assinado não virar "repetido" sem nunca ter sido tratado */
export function criarRepetidos({ max = 5000, ttlMs = IDADE_MAX_MS + FUTURO_MAX_MS } = {}) {
  const vistos = new Map();
  const visto = (chave, agora = Date.now()) => {
    const antes = vistos.get(chave);
    if (antes !== undefined && agora - antes <= ttlMs) return true;
    vistos.delete(chave);
    if (vistos.size >= max) vistos.delete(vistos.keys().next().value);
    vistos.set(chave, agora);
    return false;
  };
  visto.tamanho = () => vistos.size;
  visto.esquecer = chave => vistos.delete(chave);
  return visto;
}

/* para cruzar linhas do log sem guardar o número: HMAC com um segredo PRÓPRIO do servidor (não o da assinatura do app: separação de papéis) (SHA-256 sem chave de telefone se desfaz por força bruta) */
export const resumoDoNumero = (de, segredo) => (de && segredo ? createHmac('sha256', segredo).update('log-numero:' + de).digest('hex').slice(0, 12) : null);
