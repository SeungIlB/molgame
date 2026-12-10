import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hunmin } from './hunmin.js';

test('hunmin accepts matching dictionary words once and rotates turns', () => {
  const game = hunmin.start('friendly', ['a', 'b'], 0);
  game.prompt = '초성 ㄱㅅ';
  assert.throws(() => hunmin.submit(game, 'a', 'word', '사과', 1), /초성/);
  hunmin.submit(game, 'a', 'word', '가수', 1);
  assert.equal(game.turn, 1);
  assert.throws(() => hunmin.submit(game, 'b', 'word', '가수', 2), /이미/);
  hunmin.submit(game, 'b', 'word', '가슴', 2);
  assert.deepEqual(game.words, ['가수', '가슴']);
});

