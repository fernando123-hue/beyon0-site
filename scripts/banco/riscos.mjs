/* O que uma migration não pode fazer sozinha no banco de produção (docs/PROCESSO.md, passo 5): apagar ou perder dado AO
   SER APLICADA, ou rodar fora de uma transação. Isso volta ao dono.
   Olha só os comandos que rodam na hora: comentário, texto entre aspas e corpo de função ficam de fora (o `delete` de
   uma função só roda quando ela é chamada). O bloco `do` roda na hora, então o corpo dele é lido: passa apenas o laço
   de permissões que as migrations já usam.
   É a primeira trava, contra descuido. A segunda não depende de ler texto: o aplicar.mjs confere no próprio banco,
   antes de confirmar, se alguma linha foi apagada ou trocada e se tabela ou coluna sumiu. */

const IDENTIFICADOR = /[A-Za-z0-9_$\u0080-￿]/;

/* posição seguinte ao fim do comentário de bloco (o Postgres aninha) */
function fimDoComentario(sql, i) {
  let nivel = 0;
  while (i < sql.length) {
    if (sql.startsWith('/*', i)) { nivel += 1; i += 2; }
    else if (sql.startsWith('*/', i)) { nivel -= 1; i += 2; if (nivel === 0) return i; }
    else i += 1;
  }
  return sql.length;
}

/* posição seguinte à aspa que fecha; aspa dobrada continua dentro */
function fimDasAspas(sql, i, aspa) {
  for (i += 1; i < sql.length; i += 1) {
    if (sql[i] !== aspa) continue;
    if (sql[i + 1] === aspa) { i += 1; continue; }
    return i + 1;
  }
  return sql.length;
}

/* os comandos do topo, em minúsculas e sem o que não é comando; o conteúdo das aspas e dos corpos vai à parte */
export function comandosDoTopo(sql) {
  const comandos = [];
  let atual = '', textos = [], corpos = [], escape = false;
  let i = 0;
  const fechar = () => {
    const c = atual.replace(/\s+/g, ' ').trim().toLowerCase();
    if (c) comandos.push({ c, textos, corpos, escape });
    atual = ''; textos = []; corpos = []; escape = false;
  };
  while (i < sql.length) {
    const c = sql[i], antes = sql[i - 1] ?? '';
    if (sql.startsWith('--', i)) { const f = sql.indexOf('\n', i); i = f < 0 ? sql.length : f; atual += ' '; continue; }
    if (sql.startsWith('/*', i)) { i = fimDoComentario(sql, i); atual += ' '; continue; }
    if (c === "'") {
      /* E'...' muda onde o texto termina (barra, continuação em outra linha): nenhuma migration usa, então é recusado */
      if (/[eE]/.test(antes) && !IDENTIFICADOR.test(sql[i - 2] ?? '')) escape = true;
      const f = fimDasAspas(sql, i, "'");
      textos.push(sql.slice(i + 1, f - 1)); i = f; atual += "''"; continue;
    }
    if (c === '"') { i = fimDasAspas(sql, i, '"'); atual += 'nome'; continue; }
    if (c === '$' && !IDENTIFICADOR.test(antes)) {
      const marca = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(sql.slice(i))?.[0];
      if (marca) {
        const f = sql.indexOf(marca, i + marca.length);
        corpos.push(sql.slice(i + marca.length, f < 0 ? sql.length : f));
        i = f < 0 ? sql.length : f + marca.length; atual += '$$'; continue;
      }
    }
    if (c === ';') { fechar(); i += 1; continue; }
    atual += c; i += 1;
  }
  fechar();
  return comandos;
}

/* as únicas formas aceitas dentro do `do`: o laço sobre uma lista escrita no arquivo, rodando um molde de um texto só,
   com nomes (ou nome || texto) como argumentos, e nada depois do parêntese */
const ARGUMENTO = "[a-z_][a-z0-9_]*(?: ?\\|\\| ?'')?";
const LACO = "(?:foreach [a-z_][a-z0-9_]* in array array\\[ ?''(?: ?, ?'')* ?\\] loop )?";
const EXECUCAO = new RegExp(`^(?:begin )?${LACO}execute format\\( ?''(?: ?, ?${ARGUMENTO})+ ?\\)$`);
const MOLDURA = /^(declare [a-z_][a-z0-9_]* text|begin|end loop|end)$/;
const MOLDE_LIBERADO = /^(revoke |grant |create policy |create trigger |alter table [a-z_]+\.%i enable row level security$)/i;

/* o molde só pode encaixar nome (%I), que o Postgres põe entre aspas */
const moldeSeguro = molde => MOLDE_LIBERADO.test(molde) && !molde.includes(';') && !molde.replace(/%%|%I/g, '').includes('%');

function blocoSoDePermissoes(corpo) {
  return comandosDoTopo(corpo).every(({ c, textos, escape }) => {
    if (escape) return false;
    if (MOLDURA.test(c)) return true;
    if (!EXECUCAO.test(c)) return false;
    const antes = c.slice(0, c.indexOf('execute format('));
    return moldeSeguro(textos[antes.split("''").length - 1] ?? '');
  });
}

const RISCOS = [
  [/^(delete|truncate|update|merge)\b/, 'apaga ou troca dado'],
  [/^(call|execute|prepare|copy|explain)\b/, 'roda código que a conferência não consegue ler'],
  [/^(begin|commit|rollback|end|abort|start|savepoint|release)\b/, 'abre ou fecha transação por conta própria'],
  [/^(vacuum|cluster|reindex)\b|\bconcurrently\b/, 'não roda dentro de transação'],
  [/^drop (table|schema|database|type|domain|sequence|materialized|extension|owned|foreign|publication|subscription|role|user)\b/, 'remove algo que guarda dado'],
  [/^drop\b.*\bcascade\b/, 'remove em cascata'],
  [/^alter (table|type|foreign table|materialized view)\b.*\bdrop\b(?! (constraint|default|not null|identity|expression)\b)/, 'remove coluna ou atributo'],
  [/^alter (table|foreign table)\b.*\balter (column )?\S+ (set data )?type\b/, 'troca o tipo de uma coluna'],
  [/^with\b.*\b(delete|update|merge)\b/, 'apaga ou troca dado'],
  [/^insert\b.*\bon conflict\b.*\bdo update\b/, 'sobrescreve linha que já existe']
];

function motivos({ c, corpos, escape }) {
  const achados = RISCOS.filter(([padrao]) => padrao.test(c)).map(([, motivo]) => motivo);
  if (/^do\b/.test(c) && !(corpos.length === 1 && blocoSoDePermissoes(corpos[0]))) achados.push('bloco "do" que faz mais que permissões');
  if (escape) achados.push("texto E'...', que a conferência não lê com segurança");
  return achados.map(motivo => motivo + ': "' + c.slice(0, 60) + '"');
}

/* lista de motivos para NÃO aplicar sozinho; vazia = pode */
export function riscosDoSql(sql) {
  /* o Postgres encerra o comentário num CR sozinho e este leitor não: arquivo assim nem é lido */
  if (/\r(?!\n)/.test(sql)) return ['quebra de linha solta (CR sem LF) no arquivo'];
  return [...new Set(comandosDoTopo(sql).flatMap(motivos))];
}
