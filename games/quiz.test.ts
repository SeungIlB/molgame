import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIFFICULTY, QUIZ_QUESTION_COUNTS } from '../shared/constants.ts';
import { quiz } from './quiz.ts';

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

test('the host chooses how many distinct questions a round has', () => {
  for (const quizQuestions of QUIZ_QUESTION_COUNTS) {
    const game = quiz.start('race', ['a', 'b'], 0, { quizQuestions });
    assert.equal(game.total, quizQuestions);
    assert.equal(new Set(game.deck).size, quizQuestions);
    const next = quiz.start('race', ['a', 'b'], 0, { quizQuestions, previousDeck: game.deck });
    assert.equal(new Set(next.deck).size, quizQuestions);
    for (let round = 1; round <= quizQuestions; round++) quiz.tick(game, game.deadline ?? 0);
    assert.equal(game.active, false);
  }
  assert.equal(quiz.start('race', ['a'], 0).total, 5);
});

test('quiz difficulty pools are distinct and consecutive games avoid repeats', () => {
  const seen = new Set<number>();
  for (const quizDifficulty of Object.values(DIFFICULTY)) {
    const first = quiz.start('race', ['a', 'b'], 0, { quizDifficulty });
    const next = quiz.start('race', ['a', 'b'], 0, { quizDifficulty, previousDeck: first.deck });
    assert.equal(first.deck.length, 5);
    assert.equal(next.deck.length, 5);
    for (const index of [...first.deck, ...next.deck]) {
      assert.ok(!seen.has(index), 'question repeated: ' + index);
      seen.add(index);
    }
  }
});
