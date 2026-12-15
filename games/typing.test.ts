import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typing } from './typing.ts';
import { createRace } from './race.ts';

test('typing draws from exactly 3000 distinct, playable sentences', t => {
  t.mock.method(Math, 'random', () => 0.999999);
  const game = typing.start('race', ['a', 'b'], 0);
  const lastIndex = game.deck[0];
  assert.equal(lastIndex, 2999);
  const prompts = new Set<string>();
  for (let index = 0; index <= lastIndex; index++) {
    game.deck[game.round - 1] = index;
    const { prompt } = typing.view(game);
    assert.ok(prompt.length > 0 && prompt.length <= 240 && prompt === prompt.trim());
    prompts.add(prompt);
  }
  assert.equal(prompts.size, 3000);
});

test('unlimited races cycle through their pool before repeating and finish by score', () => {
  const prompts = ['첫 문제', '두 번째 문제', '세 번째 문제'];
  const rules = createRace(prompts.map(prompt => ({ prompt, answer: prompt })), 100, '오답');
  const game = rules.start('race', ['a', 'b'], 0, { questionLimit: 'unlimited' });
  assert.equal(game.total, null);
  const seen = new Set<string>();
  let last = '';
  for (let round = 1; round <= prompts.length; round++) {
    const view = rules.view(game);
    assert.equal('cycle' in view, false);
    assert.ok(!seen.has(view.prompt));
    seen.add(view.prompt);
    last = view.prompt;
    rules.submit(game, 'b', 'word', view.prompt, round, round);
  }
  assert.equal(game.active, true);
  assert.notEqual(rules.view(game).prompt, last);
  rules.end(game);
  assert.equal(game.winner, 'b');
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
