import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typing } from './typing.ts';

test('typing scores only the first exact reply per prompt and expires at the deadline', () => {
  const game = typing.start('race', ['a', 'b'], 0);
  const sentence = typing.view(game).prompt;
  assert.throws(() => typing.submit(game, 'a', 'word', sentence.slice(0, -1), 1, 1), /그대로/);
  typing.submit(game, 'b', 'word', sentence, 2, 1);
  assert.equal(game.scores.b, 1);
  assert.equal(game.round, 2);
  assert.throws(() => typing.submit(game, 'a', 'word', sentence, 2, 1), /바뀌었습니다/);
  typing.tick(game, 30_002);
  assert.equal(game.reveal?.player, null);
  for (let i = 0; i < 3; i++) {
    const deadline = game.deadline;
    assert.ok(deadline !== null);
    typing.tick(game, deadline);
  }
  assert.equal(game.winner, 'b');
});
