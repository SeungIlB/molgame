import assert from 'node:assert/strict';
import { test } from 'node:test';
import { topics } from './topics.js';

test('topic answers are category-specific, unique and independent of word endings', () => {
  const game = topics.start('timed', ['a', 'b'], 100);
  game.prompt = '주제 과일';
  assert.throws(() => topics.submit(game, 'a', 'word', '고양이', 200), /주제/);
  topics.submit(game, 'a', 'word', '사과', 300);
  assert.equal(game.deadline, 30_300);
  assert.throws(() => topics.submit(game, 'b', 'word', '사과', 400), /이미/);
  topics.submit(game, 'b', 'word', '배', 500);
  assert.deepEqual(game.words, ['사과', '배']);
});

