/* O título do fecho da home quebra por sentido (dono, 15/12): "Diga o que / precisa acontecer. / Nós dizemos / como."
   Antes, o max-width em ch deixava "precisa" e "acontecer." soltos, cada um numa linha. node --test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../../css/componentes.css', import.meta.url), 'utf8');

test('o título do fecho tem as duas partes da 1ª frase presas por sentido', () => {
  const h2 = html.match(/<h2 id="conversa-titulo">([\s\S]*?)<\/h2>/)?.[1] ?? '';
  assert.match(h2, /<span class="h2-parte">Diga o que<\/span>/);
  assert.match(h2, /<span class="h2-parte">precisa acontecer\.<\/span>/);
  assert.match(h2, /<span class="h2-frase">Nós&nbsp;dizemos /);
});

test('cada parte fica numa linha só e só o título da home perde a largura máxima em ch (o de /sites segue como estava)', () => {
  assert.match(css, /\.conversa h2 \.h2-parte \{ display: block; white-space: nowrap; \}/);
  assert.match(css, /#conversa-titulo \{ max-width: none; \}/);
});

test('no celular a fonte encolhe o bastante para "precisa acontecer." caber sem cortar', () => {
  assert.match(css, /@media \(max-width: 860px\) \{ #conversa-titulo \{ font-size: min\(var\(--fs-d2\), calc\(\(100vw - 2\.5rem\) \/ 8\.7\)\); \} \}/);
});

test("as regras novas não atingem o título do fecho de /sites", () => {
  assert.doesNotMatch(css, /\.conversa h2 \{ max-width: none/);
  assert.doesNotMatch(css, /\.conversa h2 \{ font-size: min\(var/);
});
