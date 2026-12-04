/* ==========================================================================
   MOTOR DE REGRAS COMERCIAIS (Fase 2, etapa 3; docs/fase2/01-ARQUITETURA.md)
   O preço sai DAQUI, nunca do modelo de IA. O agente escolhe FATORES (formato,
   páginas, adicionais, urgência, complexidade); estas funções validam os
   fatores contra a tabela ATIVA e calculam valor, sinal e prazo.
     base do formato + adicionais (valor × quantidade) → × multiplicadores
     → nunca abaixo do piso → arredondado → sinal pela regra.
   O PRAZO soma o do formato e o de cada adicional. Ele tem um teto
   (prazo_max_dias; até 2026-10-28 era 10, "até 10 dias, todos os formatos";
   desde então o rascunho usa 60, o máximo, e o projeto sai numa entrega só;
   só a loja no extremo ainda passa disso: prazoMaximoPossivel, no fim deste arquivo).
   O que não cabe no teto vira FASE SEGUINTE (lista separada, com o próprio
   valor), na ordem de prioridade da tabela: nada é cortado em silêncio, nada
   é prometido além.
   Itens marcados "fora do automático" (loja, área restrita…) e valores acima
   do limite encaminham para o diagnóstico (conversa com o dono).
   Funções puras: sem banco, sem rede. Testes: docs/testes/precos.test.mjs.
   ========================================================================== */
export const FORMATOS = ['landing_page', 'institucional', 'sob_medida', 'loja_plataforma'];
/* decisão do dono (2026-10-12): a landing page vai até 3 páginas (validarFatores; o catálogo da landing nem oferece mais) */
export const LANDING_MAX_PAGINAS = 3;
export const LANDING_GRANDE = 'A landing page vai até 3 páginas. Para 4 ou mais, escolha o site com várias páginas.';
/* a loja (tabela v2, 2026-10-09) é OPCIONAL: uma tabela ativa anterior, sem ela, continua válida; se o código subir antes
   da v2 ser ativada, o orçamento segue funcionando com os três formatos (revisão de segurança).
   O sob_medida (Atelier) também é OPCIONAL desde a tabela v4 (dono, 2026-11-08: "pode excluir o Atelier"): a v4 não o traz,
   e as tabelas v1 a v3, que o trazem, continuam válidas (o código sobe antes da v4 ser ativada, e pedidos antigos seguem abrindo) */
const OBRIGATORIOS = ['landing_page', 'institucional'];
export const PAGINAS_MAX = 60;   /* (validarFatores: o total de páginas que o pedido pode ter) */
export const CHAVE = /^[a-z][a-z0-9_]{1,40}$/;   /* (o fluxo filtra o corpo com esta mesma: um padrão só) */
const numero = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
/* quanto do adicional já vem no preço-base do formato (incluso_em); 0 sem a regra */
const incluso = (def, formato) => (def && typeof def.incluso_em === 'object' && def.incluso_em !== null && Object.hasOwn(def.incluso_em, formato) ? def.incluso_em[formato] : 0);

/* ---------- a tabela (validada antes de ativar e antes de cada uso) ---------- */
const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v);

export function validarRegras(r) {
  const erros = [];
  if (!objeto(r)) return { erros: ['regras: esperado um objeto'] };
  if (r.moeda !== 'BRL') erros.push('moeda: só BRL');
  /* inteiro: a proposta guarda inteiro (app.propostas.sinal_percentual); com fração, o cartão mostrava um valor e o Pix
     outro. Mínimo 1: a cobrança exige valor > 0 (app.pagamentos), e 0% falharia depois de o cliente confirmar o escopo */
  if (!numero(r.sinal_percentual, 1, 100) || !Number.isInteger(r.sinal_percentual)) erros.push('sinal_percentual: inteiro de 1 a 100');
  if (!numero(r.prazo_max_dias, 1, 60)) erros.push('prazo_max_dias: 1 a 60');
  /* inteiro: com passo fracionário (3,3) o motor mostrava 1 centavo a menos do que o banco cobrava */
  if (!numero(r.arredondamento, 1, 1000) || !Number.isInteger(r.arredondamento)) erros.push('arredondamento: inteiro de 1 a 1000');
  const f = r.formatos || {};
  for (const k of FORMATOS) {
    const x = f[k];
    if (x === undefined && !OBRIGATORIOS.includes(k)) continue;
    if (!objeto(x)) { erros.push('formatos.' + k + ': falta'); continue; }
    if (!numero(x.base, 1, 1e6)) erros.push('formatos.' + k + '.base');
    if (!numero(x.piso, 0, 1e6) || x.piso > x.base) erros.push('formatos.' + k + '.piso: 0 até a base');
    if (!numero(x.prazo_dias, 1, r.prazo_max_dias || 60)) erros.push('formatos.' + k + '.prazo_dias: até o prazo máximo');
    if (!numero(x.paginas_incluidas, 1, 50)) erros.push('formatos.' + k + '.paginas_incluidas');
    if (typeof x.nome !== 'string' || !x.nome) erros.push('formatos.' + k + '.nome');
  }
  const a = r.adicionais || {};
  if (!objeto(a)) erros.push('adicionais: objeto');
  for (const [k, x] of Object.entries(a)) {
    if (!CHAVE.test(k)) erros.push('adicionais: chave inválida ' + k);
    /* (nulo ou não objeto: erro na lista, não TypeError — a tabela ativa inválida vira "em atualização", não 500) */
    if (!objeto(x)) { erros.push('adicionais.' + k + ': objeto'); continue; }
    if (typeof x.nome !== 'string' || !x.nome) erros.push('adicionais.' + k + '.nome');
    /* em_preparo: o item existe na tabela (o consultor sabe dele e registra o interesse) mas ainda não se vende. mensal: cobrança
       recorrente, que o motor, o escopo e o pagamento ainda NÃO sabem cobrar; por isso só vale junto de em_preparo (falha fechada:
       uma tabela que ligasse o item sem o suporte seria recusada aqui, não cobraria só a implantação em silêncio) */
    if (x.em_preparo !== undefined && typeof x.em_preparo !== 'boolean') erros.push('adicionais.' + k + '.em_preparo: sim ou não');
    if (x.mensal !== undefined && !(numero(x.mensal, 1, 1e5) && x.em_preparo === true)) erros.push('adicionais.' + k + '.mensal: cobrança recorrente só com em_preparo (o motor ainda não cobra mensalidade)');
    /* incluso_em: quanto do item já vem no preço-base de um formato ({ sob_medida: 2 }); a pessoa informa a quantidade TOTAL que quer e o motor cobra
       só o que passa do incluso (nunca duas vezes o mesmo item). Só em formato que a tabela traz, quantidade inteira, e nunca em item fora do automático */
    if (x.incluso_em !== undefined) {
      if (x.fora_do_automatico === true) erros.push('adicionais.' + k + '.incluso_em: item fora do automático não tem preço para abater');
      else if (k === 'pagina_extra') erros.push('adicionais.pagina_extra.incluso_em: as páginas incluídas são paginas_incluidas do formato');
      else if (!objeto(x.incluso_em) || !Object.keys(x.incluso_em).length) erros.push('adicionais.' + k + '.incluso_em: objeto { formato: quantidade }');
      else for (const [fk, n] of Object.entries(x.incluso_em)) {
        if (!FORMATOS.includes(fk) || !objeto(f[fk])) erros.push('adicionais.' + k + '.incluso_em.' + fk + ': formato que a tabela traz');
        else if (!(Number.isInteger(n) && n >= 1 && n <= 100)) erros.push('adicionais.' + k + '.incluso_em.' + fk + ': inteiro de 1 a 100');
      }
    }
    if (x.fora_do_automatico === true) continue;
    if (!numero(x.valor, 0, 1e6)) erros.push('adicionais.' + k + '.valor');
    if (!numero(x.prazo_dias, 0, 30)) erros.push('adicionais.' + k + '.prazo_dias');
    if (!numero(x.max, 1, 100)) erros.push('adicionais.' + k + '.max');
    if (!numero(x.prioridade, 1, 100)) erros.push('adicionais.' + k + '.prioridade');
    /* requer: o adicional só existe junto de um destes (formato ou outro adicional), ex.: a cobrança de anuidade só com a área restrita */
    if (Array.isArray(x.requer) && x.requer.some(r => objeto(a[r]) && numero(a[r].prioridade, 1, 100) && !(x.prioridade > a[r].prioridade))) erros.push('adicionais.' + k + '.prioridade: maior que a da base (' + x.requer.filter(r => objeto(a[r])).join(', ') + '), para entrar depois dela');
    if (x.requer !== undefined && (!Array.isArray(x.requer) || !x.requer.length || x.requer.some(r => !((FORMATOS.includes(r) && objeto(f[r])) || (r !== k && Object.hasOwn(a, r) && objeto(a[r]) && !a[r].fora_do_automatico))))) erros.push('adicionais.' + k + '.requer: formatos ou adicionais automáticos da tabela');
  }
  if (!a.pagina_extra || a.pagina_extra.fora_do_automatico) erros.push('adicionais.pagina_extra: obrigatório');
  /* o que depende de um item que um formato já inclui iria inteiro para a fase seguinte (o item incluso não é cobrado, então não "entra na fase"): a tabela é recusada */
  for (const [k, x] of Object.entries(a)) {
    if (!objeto(x) || !Array.isArray(x.requer)) continue;
    for (const r of x.requer) if (objeto(a[r]) && objeto(a[r].incluso_em)) erros.push('adicionais.' + k + '.requer: ' + r + ' tem incluso_em; quem depende dele iria para a fase seguinte');
  }
  /* toda dependência precisa terminar num formato: A exige B e B exige A nunca entraria em fase nenhuma */
  if (objeto(a)) {
    const ok = new Set();
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const [k, x] of Object.entries(a)) if (objeto(x) && !ok.has(k) && (!Array.isArray(x.requer) || x.requer.some(r => FORMATOS.includes(r) || ok.has(r)))) { ok.add(k); mudou = true; }
    }
    for (const [k, x] of Object.entries(a)) if (objeto(x) && !x.fora_do_automatico && !ok.has(k)) erros.push('adicionais.' + k + '.requer: dependência circular, nunca chega a um formato');
  }
  const m = r.multiplicadores || {};
  /* a urgência (entrega antes do prazo) é OPCIONAL desde a tabela v7 (dono, 2026-12-03: fora da oferta até medir o prazo normal);
     se a tabela a traz, vale a mesma regra de sempre */
  const comUrgencia = m.urgencia !== undefined;
  for (const k of comUrgencia ? ['urgencia', 'complexidade_alta'] : ['complexidade_alta']) if (!numero(m[k]?.fator, 1, 3)) erros.push('multiplicadores.' + k + '.fator: 1 a 3');
  if (comUrgencia && !numero(m.urgencia?.prazo_fator, 0.3, 1)) erros.push('multiplicadores.urgencia.prazo_fator: 0,3 a 1');
  const l = r.limites || {};
  if (!numero(l.valor_max_automatico, 100, 1e7)) erros.push('limites.valor_max_automatico');
  /* o teto do PROJETO (fase 1 + fase seguinte); o de cima vale por fase */
  if (l.valor_max_projeto !== undefined && !numero(l.valor_max_projeto, l.valor_max_automatico || 100, 1e7)) erros.push('limites.valor_max_projeto: de valor_max_automatico a 10 milhões');
  return erros.length ? { erros } : { ok: true };
}

/* ---------- os fatores que o agente escolheu (lista fechada; nada de preço aqui) ---------- */
export function validarFatores(f, regras) {
  const erros = [];
  if (!f || typeof f !== 'object' || Array.isArray(f)) return { erros: ['fatores: esperado um objeto'] };
  for (const k of Object.keys(f)) if (!['formato', 'paginas', 'adicionais', 'urgencia', 'complexidade'].includes(k)) erros.push('campo não permitido: ' + k);
  const disponiveis = FORMATOS.filter(k => objeto(regras.formatos?.[k]));   /* (só os que a tabela ATIVA traz) */
  if (!disponiveis.includes(f.formato)) erros.push('formato: um de ' + disponiveis.join(', '));
  const paginas = f.paginas === undefined ? null : f.paginas;
  if (paginas !== null && !(Number.isInteger(paginas) && paginas >= 1 && paginas <= PAGINAS_MAX)) erros.push('paginas: inteiro de 1 a ' + PAGINAS_MAX);
  const adicionais = {};
  for (const [k, q] of Object.entries(f.adicionais || {})) {
    const def = Object.hasOwn(regras.adicionais, k) ? regras.adicionais[k] : null;   /* (constructor, toString…: não são adicionais) */
    if (!def) { erros.push('adicional desconhecido: ' + k); continue; }
    if (!(Number.isInteger(q) && q >= 0)) { erros.push('adicionais.' + k + ': quantidade inteira'); continue; }
    if (q > 0 && def.em_preparo === true) { erros.push(k + ': ainda está em preparo e não dá para contratar agora; não orce nem prometa prazo, só registre o interesse'); continue; }
    /* a quantidade é o TOTAL que a pessoa quer; o teto é o que se compra (max) mais o que o formato já inclui */
    if (q > 0) adicionais[k] = def.fora_do_automatico ? q : Math.min(q, def.max + incluso(def, f.formato));
  }
  /* o que depende de outro item só entra com ele: o modelo recebe o motivo e ajusta (nunca preço sem a base) */
  for (const k of Object.keys(adicionais)) {
    const req = regras.adicionais[k].requer;
    if (req && !req.some(r => r === f.formato || adicionais[r] > 0)) erros.push(k + ' exige um destes: ' + req.map(r => regras.formatos[r]?.nome || regras.adicionais[r]?.nome || r).join(', '));
  }
  /* decisão do dono (2026-10-12): a landing vai até 3 páginas; de 4 em diante, só o site com várias páginas. Aqui vale
     para todo caminho que calcula preço. As páginas a mais sobrepõem a página extra, como em estimar() */
  const landing = f.formato === 'landing_page' && objeto(regras.formatos?.landing_page) ? regras.formatos.landing_page : null;
  if (landing && !erros.length) {
    const aMais = Math.max(0, (paginas ?? landing.paginas_incluidas) - landing.paginas_incluidas) || (adicionais.pagina_extra || 0);
    if (landing.paginas_incluidas + aMais > LANDING_MAX_PAGINAS) erros.push(LANDING_GRANDE);
  }
  if (f.urgencia !== undefined && typeof f.urgencia !== 'boolean') erros.push('urgencia: sim ou não');
  else if (f.urgencia === true && !objeto(regras.multiplicadores?.urgencia)) erros.push('urgencia: a entrega antes do prazo padrão não é oferecida; estime sem ela');
  if (f.complexidade !== undefined && !['normal', 'alta'].includes(f.complexidade)) erros.push('complexidade: normal ou alta');
  if (erros.length) return { erros };
  return { dados: { formato: f.formato, paginas, adicionais, urgencia: f.urgencia === true, complexidade: f.complexidade || 'normal' } };
}

const arredondar = (v, passo) => Math.round(v / passo) * passo;

/* "Já vem no pacote" (dono, 07/11, opção A): a lista que a tela mostra depois de recarregar o pedido salvo, gravada com cada estimativa em
   app.estimativas.detalhes (formato.no_pacote). Sai SÓ do inclui da tabela ativa (nunca do corpo do navegador) e é limitada antes de gravar:
   só texto, sem espaço nas pontas, sem item vazio ou longo demais (descartado inteiro, nunca cortado no meio), no máximo PACOTE_MAX_ITENS.
   É outro campo, e não formato.inclui, porque formato.inclui também escreve "Já incluído em…" no contrato (api/_vendas/escopo.mjs), e lá ele
   continua só no formato em que a tabela abate algo: o contrato dos outros formatos fica igual */
export const PACOTE_MAX_ITENS = 12;
export const PACOTE_MAX_CARACTERES = 160;
export function listaDoPacote(inclui) {
  if (!Array.isArray(inclui)) return [];
  return inclui.filter(t => typeof t === 'string').map(t => t.trim())
    .filter(t => t !== '' && t.length <= PACOTE_MAX_CARACTERES).slice(0, PACOTE_MAX_ITENS);
}

/* ---------- o cálculo ---------- */
export function estimar(fatoresBrutos, regras) {
  const vr = validarRegras(regras);
  if (vr.erros) throw new Error('regras inválidas: ' + vr.erros.join('; '));
  const vf = validarFatores(fatoresBrutos, regras);
  if (vf.erros) return { erros: vf.erros };
  const f = vf.dados, fmt = regras.formatos[f.formato];

  /* itens fora do automático: não há preço; a conversa vai para o diagnóstico */
  const fora = Object.keys(f.adicionais).filter(k => regras.adicionais[k].fora_do_automatico);
  if (fora.length) {
    return { encaminhar_diagnostico: true, motivo: 'itens que pedem diagnóstico', itens_diagnostico: fora.map(k => ({ chave: k, nome: regras.adicionais[k].nome })) };
  }

  /* as páginas além das incluídas viram o adicional pagina_extra */
  const extras = Math.max(0, (f.paginas || fmt.paginas_incluidas) - fmt.paginas_incluidas);
  /* o que o formato já inclui não se cobra de novo: sobra só o que passa do incluso (a quantidade pedida é o total) */
  const pedidos = Object.entries({ ...f.adicionais, ...(extras ? { pagina_extra: extras } : {}) })
    .map(([k, q]) => [k, Math.max(0, q - incluso(regras.adicionais[k], f.formato))]).filter(([, q]) => q > 0)
    .map(([k, q]) => ({ chave: k, nome: regras.adicionais[k].nome, qtd: q, incluso: incluso(regras.adicionais[k], f.formato), unitario: regras.adicionais[k].valor, prazo_unitario: regras.adicionais[k].prazo_dias, prioridade: regras.adicionais[k].prioridade, requer: regras.adicionais[k].requer }))
    .sort((a, b) => a.prioridade - b.prioridade || a.chave.localeCompare(b.chave));

  const urg = f.urgencia ? regras.multiplicadores.urgencia : null;
  const fatorPrazo = urg ? urg.prazo_fator : 1;
  const teto = regras.prazo_max_dias;
  /* cabe no prazo, item a item, na ordem de prioridade; o que não cabe vai para a fase seguinte (por unidade) */
  let prazo = fmt.prazo_dias * fatorPrazo;
  const nestaFase = [], proximaFase = [];
  const naFase = new Set();   /* o que já entrou na fase 1 */
  for (const p of pedidos) {
    /* o que depende de outro item só entra na fase 1 se a base entrou (a importação de usuários sem a área restrita
       não existe); senão vai inteiro para a fase seguinte, junto com a base */
    if (p.requer && !p.requer.some(r => r === f.formato || naFase.has(r))) { proximaFase.push({ ...p }); continue; }
    let cabem = 0;
    for (let i = 0; i < p.qtd; i++) {
      if (prazo + p.prazo_unitario * fatorPrazo <= teto + 1e-9) { prazo += p.prazo_unitario * fatorPrazo; cabem++; } else break;
    }
    if (cabem) { nestaFase.push({ ...p, qtd: cabem }); naFase.add(p.chave); }
    if (p.qtd - cabem > 0) proximaFase.push({ ...p, qtd: p.qtd - cabem });
  }

  const mult = (urg ? urg.fator : 1) * (f.complexidade === 'alta' ? regras.multiplicadores.complexidade_alta.fator : 1);
  const somar = lista => lista.reduce((s, p) => s + p.unitario * p.qtd, 0);
  const bruto = (fmt.base + somar(nestaFase)) * mult;
  const valor = arredondar(Math.max(bruto, fmt.piso), regras.arredondamento);
  const sinal = Math.round(valor * regras.sinal_percentual) / 100;
  const prazoDias = Math.min(teto, Math.max(1, Math.ceil(prazo - 1e-9)));
  const valorFase2 = proximaFase.length ? arredondar(somar(proximaFase) * mult, regras.arredondamento) : 0;
  /* o prazo da fase seguinte também é estimado (pode passar do teto: vira mais de uma fase, cada uma de até o teto) */
  const prazoFase2 = proximaFase.length ? Math.max(1, Math.ceil(proximaFase.reduce((s, p) => s + p.prazo_unitario * p.qtd * fatorPrazo, 0) - 1e-9)) : 0;

  if (valor > regras.limites.valor_max_automatico) {
    return { encaminhar_diagnostico: true, motivo: 'valor acima do limite automático', itens_diagnostico: [] };
  }
  if (regras.limites.valor_max_projeto !== undefined && valor + valorFase2 > regras.limites.valor_max_projeto) {
    return { encaminhar_diagnostico: true, motivo: 'projeto acima do limite automático', itens_diagnostico: [] };
  }
  /* o escopo e o contrato dizem o que o formato já inclui (inclui, só quando a tabela abate algo nele) e, no item cobrado, quanto já veio incluso;
     a tela, depois de recarregar, mostra no_pacote (em todo formato que tem a lista na tabela) */
  const tabelaAbate = Object.values(regras.adicionais).some(a => incluso(a, f.formato) > 0);
  const doContrato = tabelaAbate && Array.isArray(fmt.inclui) ? { inclui: fmt.inclui } : {};
  const noPacote = listaDoPacote(fmt.inclui);
  return {
    formato: { chave: f.formato, nome: fmt.nome, base: fmt.base, paginas_incluidas: fmt.paginas_incluidas, ...doContrato, ...(noPacote.length ? { no_pacote: noPacote } : {}) },
    itens: nestaFase.map(p => ({ chave: p.chave, nome: p.nome, qtd: p.qtd, valor: p.unitario * p.qtd, ...(p.incluso > 0 ? { incluso: p.incluso } : {}) })),
    multiplicadores: { urgencia: !!urg, complexidade_alta: f.complexidade === 'alta', fator: mult },
    valor_total: valor,
    sinal,
    sinal_percentual: regras.sinal_percentual,
    prazo_dias: prazoDias,
    fase: proximaFase.length ? 'fase1' : 'unica',
    fase_seguinte: proximaFase.length ? { itens: proximaFase.map(p => ({ chave: p.chave, nome: p.nome, qtd: p.qtd })), valor_estimado: valorFase2, prazo_dias: prazoFase2, fases: Math.ceil(prazoFase2 / teto), prazo_max_fase: teto } : null,
    fatores: f
  };
}

/* ---------- o pacote completo (revisão de preços, dono 2026-11-21: "Aprovo a proposta inteira") ----------
   A referência que o Zero cita antes do valor do caso: o institucional com tudo o que é obra de arte (visual desenhado do zero,
   animações, uma interação de assinatura e os textos das 5 páginas). Sai do motor e da tabela ATIVA, nunca de um número escrito:
   se a tabela for inválida, faltar um dos itens, ele estiver em preparo ou fora do automático, ou o motor não fechar numa fase só,
   não há referência (null) e o Zero não cita */
export const PACOTE_COMPLETO = Object.freeze({ formato: 'institucional', adicionais: Object.freeze({ visual_exclusivo: 1, interacao_leve: 1, interacao_assinatura: 1, textos: 5 }) });
export function valorDoPacoteCompleto(regras) {
  if (!validarRegras(regras).ok) return null;
  const chaves = Object.keys(PACOTE_COMPLETO.adicionais);
  const vendavel = k => Object.hasOwn(regras.adicionais, k) && objeto(regras.adicionais[k]) && !regras.adicionais[k].fora_do_automatico && regras.adicionais[k].em_preparo !== true;
  if (!chaves.every(vendavel)) return null;
  const e = estimar({ formato: PACOTE_COMPLETO.formato, adicionais: { ...PACOTE_COMPLETO.adicionais } }, regras);
  if (e.erros || e.encaminhar_diagnostico || e.fase !== 'unica' || e.itens.length !== chaves.length) return null;
  return e.valor_total;
}

/* ---------- o maior prazo que o motor pode somar (o consultor só fala de fase se ela ainda pode existir) ----------
   Todos os adicionais automáticos que o formato alcança (requer), cada um no máximo, sem urgência. As páginas extras
   vão até PAGINAS_MAX pelo total de páginas (que passa do max do adicional), e na landing até LANDING_MAX_PAGINAS. */
export function prazoMaximoPossivel(regras, formato) {
  const fmt = regras?.formatos?.[formato];
  if (!objeto(fmt)) return 0;
  const automaticos = Object.entries(regras.adicionais || {}).filter(([, a]) => objeto(a) && !a.fora_do_automatico && a.em_preparo !== true);
  const alcancados = new Set();
  for (let mudou = true; mudou;) {
    mudou = false;
    for (const [k, a] of automaticos) if (!alcancados.has(k) && (!Array.isArray(a.requer) || a.requer.some(r => r === formato || alcancados.has(r)))) { alcancados.add(k); mudou = true; }
  }
  const landing = formato === 'landing_page';
  const qtdMax = (k, a) => k !== 'pagina_extra' ? a.max
    : landing ? Math.max(0, LANDING_MAX_PAGINAS - fmt.paginas_incluidas) : Math.max(a.max, PAGINAS_MAX - fmt.paginas_incluidas);
  return automaticos.filter(([k]) => alcancados.has(k)).reduce((soma, [k, a]) => soma + a.prazo_dias * qtdMax(k, a), fmt.prazo_dias);
}

export const podeTerFaseSeguinte = regras => FORMATOS.some(k => prazoMaximoPossivel(regras, k) > regras.prazo_max_dias + 1e-9);
