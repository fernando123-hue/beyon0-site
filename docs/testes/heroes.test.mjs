/* OS HEROS ENXUTOS (PR #65, dono 28-29/10): título sem número de prazo ("Seu site no ar com prazo fechado."), a Planta
   no hero de /sites no lugar da seção de formatos.  node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semCartaoDoAtendente } from './cartao-atendente.mjs';
import fs from 'node:fs';

const ler = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const semComentarios = html => html.replace(/<!--[\s\S]*?-->/g, '');
const PAGINAS = ['index.html', 'sites.html', 'automacao.html'];

test('nenhuma página de venda promete "até 10 dias úteis" (o prazo vem da estimativa do pedido)', () => {
  for (const p of PAGINAS) assert.doesNotMatch(semComentarios(ler(p)), /10 dias úteis/, p);
});

test('toda âncora interna das páginas de venda aponta para um id que existe (a seção de formatos virou a Planta)', () => {
  for (const p of PAGINAS) {
    const html = semComentarios(ler(p));
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
    for (const [, alvo] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(alvo), p + ': #' + alvo + ' sem destino');
  }
});


test('o atendente é vendido como chat no site (Decisões 28/10): sem teste grátis nem atendente no WhatsApp', () => {
  for (const p of ['index.html', 'automacao.html']) {
    const html = semComentarios(ler(p));
    assert.doesNotMatch(html, /teste grátis|dias grátis/i, p);
    assert.doesNotMatch(html, /atendente (de IA )?no WhatsApp/i, p);
    assert.doesNotMatch(html, /a Meta cobra/i, p);
  }
});

test('a copy diz o que o cliente ganha antes de falar da ferramenta, sem esconder que é IA (dono, 02/12)', () => {
  const home = semComentarios(ler('index.html'));
  assert.match(home, /<p class="vivo-cartao__para">Fácil de ler no celular do&nbsp;seu&nbsp;cliente\.<\/p>/);
  assert.doesNotMatch(semCartaoDoAtendente(home), /servico-2-t/, 'o atendente só aparece como o cartão em teste, sem compra (dono, 03/12 e 08/12)');
});

/* o ouro entre páginas: o testar do package.json é lista fechada, então ele roda daqui (docs/testes/ouro-entre-paginas.test.mjs) */
import './ouro-entre-paginas.test.mjs';
/* a planta do hero de /sites sem salto e sem custo fora de vista (docs/testes/sites-leve.test.mjs), pelo mesmo motivo */
import './sites-leve.test.mjs';
