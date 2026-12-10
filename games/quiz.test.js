import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quiz } from './quiz.js';

test('quiz publishes a clue without exposing its answer until solved', () => {
  const game = quiz.start('race', ['a', 'b'], 0);
  game.deck[0] = 0;
  const before = quiz.view(game);
  assert.match(before.prompt, /^ㅂㄴㄴ/);
  assert.equal('deck' in before, false);
  assert.ok(!JSON.stringify(before).includes('바나나'));
  assert.throws(() => quiz.submit(game, 'a', 'word', '사과', 1, 1), /정답/);
  quiz.submit(game, 'b', 'word', '바나나', 2, 1);
  assert.deepEqual(quiz.view(game).reveal, { number: 1, answer: '바나나', player: 'b' });
});

