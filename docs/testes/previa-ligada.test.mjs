/* A planta viva (BZ_PLANTA) fica LIGADA nas prévias (dono, chat 20/11, para ver no celular) e, desde 30/11, também na produção
   (dono, chat: "pode ativar", depois de ver o vídeo do mapa vivo inteiro; antes, desde 07/11, só com tudo bem montado). O interruptor mora no wrangler.jsonc, com versão e revisão,
   e não só no painel da Cloudflare (valor do painel é sobrescrito a cada publicação). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '../../cloudflare/jsonc.mjs';

const ARQUIVO = process.env.WRANGLER_ARQUIVO || new URL('../../wrangler.jsonc', import.meta.url);
const cfg = parse(readFileSync(ARQUIVO, 'utf8'));

test('a planta viva está ligada no staging (previa) e nas prévias de branch', () => {
  assert.equal(cfg.env.previa.vars.BZ_PLANTA, 'ligada');
  assert.equal(cfg.env.previa.previews.vars.BZ_PLANTA, 'ligada');
});

test('a produção liga a planta viva (dono, chat 30/11: "pode ativar", depois de ver o vídeo do mapa vivo inteiro)', () => {
  assert.equal(cfg.vars.BZ_PLANTA, 'ligada');
});

test('o staging e as prévias continuam sendo prévia (ambiente e pagamento de teste)', () => {
  for (const vars of [cfg.env.previa.vars, cfg.env.previa.previews.vars]) {
    assert.equal(vars.BZ_AMBIENTE, 'previa');
    assert.equal(vars.MP_AMBIENTE, 'teste');
  }
});

test('as duas listas de vars da prévia (staging e prévias de branch) são iguais: não herdam uma da outra', () => {
  assert.deepEqual(cfg.env.previa.previews.vars, cfg.env.previa.vars);
});
