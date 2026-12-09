/* O que uma migration não pode fazer sozinha no banco de produção (docs/PROCESSO.md, passo 5): apagar ou perder dado AO
   SER APLICADA, ou rodar fora de uma transação. Isso volta ao dono.
   Olha só os comandos que rodam na hora: comentário, texto entre aspas e corpo de função ficam de fora (o `delete` de
   uma função só roda quando ela é chamada). O bloco `do` roda na hora, então o corpo dele é lido: passa apenas o laço
   de permissões que as migrations já usam. É trava contra descuido: quem barra SQL ruim continua sendo a revisão. */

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

/* posição seguinte à aspa que fecha; aspa dobrada continua dentro; `barra` = texto E'...' */
function fimDasAspas(sql, i, aspa, barra) {
  for (i += 1; i < sql.length; i += 1) {
    if (barra && sql[i] === '\\') { i += 1; continue; }
    if (sql[i] !== aspa) continue;
    if (sql[i + 1] === aspa) { i += 1; continue; }
    return i + 1;
  }
  return sql.length;
}

/* os comandos do topo, em minúsculas e sem o que não é comando; o conteúdo das aspas e dos corpos vai à parte */
export function comandosDoTopo(sql) {
  const comandos = [];
  let atual = '', textos = [], corpos = [];
  let i = 0;
  const fechar = () => {
    const c = atual.replace(/\s+/g, ' ').trim().toLowerCase();
    if (c) comandos.push({ c, textos, corpos });
    atual = ''; textos = []; corpos = [];
  };
  while (i < sql.length) {
    const c = sql[i], antes = sql[i - 1] ?? '';
    if (sql.startsWith('--', i)) { const f = sql.indexOf('\n', i); i = f < 0 ? sql.length : f; atual += ' '; continue; }
    if (sql.startsWith('/*', i)) { i = fimDoComentario(sql, i); atual += ' '; continue; }
    if (c === "'") {
      const barra = /[eE]/.test(antes) && !IDENTIFICADOR.test(sql[i - 2] ?? '');
      const f = fimDasAspas(sql, i, "'", barra);
      textos.push(sql.slice(i + 1, f - 1)); i = f; atual += "''"; continue;
    }
    if (c === '"') { i = fimDasAspas(sql, i, '"', false); atual += 'nome'; continue; }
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

const NAO_NO_BLOCO = /\b(delete|update|truncate|insert|drop|alter|create|grant|revoke|select|perform|call|copy|merge|commit|rollback|open|fetch)\b/;
const MOLDE_LIBERADO = /^(revoke |grant |create policy |create trigger |alter table [a-z_]+\.%i enable row level security$)/i;

/* o corpo do `do` só faz laço de `execute format('<permissão, política ou gatilho>', nome)` */
function blocoSoDePermissoes(corpo) {
  return comandosDoTopo(corpo).every(({ c, textos }) => {
    if (NAO_NO_BLOCO.test(c)) return false;
    const execucoes = c.match(/\bexecute\b/g)?.length ?? 0;
    if (execucoes === 0) return true;
    const onde = c.indexOf("execute format(''");
    if (execucoes > 1 || onde < 0) return false;
    const molde = textos[c.slice(0, onde).split("''").length - 1] ?? '';
    return MOLDE_LIBERADO.test(molde) && !molde.includes(';') && !/%[sl]/i.test(molde);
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

function motivos({ c, corpos }) {
  const achados = RISCOS.filter(([padrao]) => padrao.test(c)).map(([, motivo]) => motivo);
  if (/^do\b/.test(c) && !(corpos.length === 1 && blocoSoDePermissoes(corpos[0]))) achados.push('bloco "do" que faz mais que permissões');
  return achados.map(motivo => motivo + ': "' + c.slice(0, 60) + '"');
}

/* lista de motivos para NÃO aplicar sozinho; vazia = pode */
export function riscosDoSql(sql) {
  return [...new Set(comandosDoTopo(sql).flatMap(motivos))];
}
