import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typing } from './typing.ts';

test('typing draws from exactly 1000 distinct, playable sentences', t => {
  t.mock.method(Math, 'random', () => 0.999999);
  const game = typing.start('race', ['a', 'b'], 0);
  const lastIndex = game.deck[0];
  assert.equal(lastIndex, 999);
  const prompts = new Set<string>();
  for (let index = 0; index <= lastIndex; index++) {
    game.deck[game.round - 1] = index;
    const { prompt } = typing.view(game);
    assert.ok(prompt.length > 0 && prompt.length <= 240 && prompt === prompt.trim());
    prompts.add(prompt);
  }
  assert.equal(prompts.size, 1000);
});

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
