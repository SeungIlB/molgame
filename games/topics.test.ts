import assert from 'node:assert/strict';
import { test } from 'node:test';
import { topics } from './topics.ts';
import { newTopicVocabulary } from './topic-vocabulary.ts';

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

test('survival shortens successful turns to a five-second floor and eliminates on timeout or pass', () => {
  const game = topics.start('survival', ['a', 'b', 'c'], 0);
  game.prompt = '주제 과일';
  assert.equal(game.deadline, 15_000);
  assert.throws(() => topics.submit(game, 'a', 'word', '고양이', 1), /주제/);
  assert.equal(game.deadline, 15_000);
  const words = '사과 배 딸기 포도 수박 참외 자두 복숭아 살구 매실 감 귤'.split(' ');
  for (let turn = 0; turn < words.length; turn++) {
    const now = turn + 1;
    topics.submit(game, game.order[game.turn], 'word', words[turn], now);
    assert.equal(game.deadline - now, Math.max(5, 14 - turn) * 1000);
  }
  const deadline = game.deadline;
  topics.tick(game, deadline);
  assert.deepEqual(game.order, ['b', 'c']);
  assert.equal(game.deadline, deadline + 5000);
  topics.submit(game, 'b', 'pass', '', deadline + 1);
  assert.equal(game.winner, 'c');
});

test('hard topics avoid reusing the previous topic', () => {
  const first = topics.start('timed', ['a', 'b'], 0, { topicsDifficulty: 'hard' });
  for (let index = 0; index < 40; index++) {
    const next = topics.start('timed', ['a', 'b'], 0, { topicsDifficulty: 'hard', previousPrompt: first.prompt });
    assert.notEqual(next.prompt, first.prompt);
  }
});

test('mineral topic accepts familiar native metal names', () => {
  const game = topics.start('timed', ['a', 'b'], 0, { topicsDifficulty: 'hard' });
  game.prompt = '주제 광물';
  topics.submit(game, 'a', 'word', '철', 1);
  topics.submit(game, 'b', 'word', '구리', 2);
  assert.deepEqual(game.words, ['철', '구리']);
});

test('instruments accept common names and spacing without counting aliases twice', () => {
  const game = topics.start('timed', ['a', 'b'], 0);
  game.prompt = '주제 악기';
  topics.submit(game, 'a', 'word', '베이스 기타', 1);
  assert.throws(() => topics.submit(game, 'b', 'word', '베이스', 2), /이미/);
  topics.submit(game, 'b', 'word', '일렉트릭 기타', 3);
  topics.submit(game, 'a', 'word', '드럼 세트', 4);
  assert.deepEqual(game.words, ['베이스', '일렉기타', '드럼']);
});

test('expanded topic lists have playable answers and dinosaur aliases count once', () => {
  for (const [difficulty, vocabulary] of Object.entries(newTopicVocabulary)) {
    assert.equal(Object.keys(vocabulary).length, 5);
    for (const [topic, words] of Object.entries(vocabulary)) {
      const game = topics.start('timed', ['a', 'b'], 0, { topicsDifficulty: difficulty as keyof typeof newTopicVocabulary });
      game.prompt = '주제 ' + topic;
      const answer = words.split(' ')[0];
      topics.submit(game, 'a', 'word', topic === '공룡 이름' ? '티 렉스' : answer, 1);
      assert.equal(game.words[0], answer);
      if (topic === '공룡 이름') {
        assert.throws(() => topics.submit(game, 'b', 'word', '티라노', 2), /이미/);
      }
    }
  }
});
