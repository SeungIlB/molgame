import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RAIN_GRACE_MS, RAIN_LIVES } from '../shared/constants.ts';
import type { RainRound } from '../models/room.ts';
import { rain } from './rain.ts';

/** Let every scheduled word land until `done`, clearing each one for the given players. */
function play(game: RainRound, clearedBy: string[], done: () => boolean) {
  let now = 0;
  for (let step = 0; step < 5_000 && game.active && !done(); step++) {
    assert.ok(game.deadline !== null && game.deadline > now, 'the next deadline always moves forward');
    now = game.deadline;
    for (const id of clearedBy) {
      if (!game.order.includes(id)) continue;
      for (const drop of [...game.drops]) {
        if (drop.at <= now && !game.cleared[id].includes(drop.id)) rain.submit(game, id, 'word', drop.word, now);
      }
    }
    rain.tick(game, now);
  }
  assert.ok(done());
}

test('every player clears their own copy of a falling word', () => {
  const game = rain.start('race', ['a', 'b'], 0);
  const [drop] = game.drops;
  assert.throws(() => rain.submit(game, 'a', 'word', drop.word, 0), /없습니다/);
  assert.throws(() => rain.submit(game, 'a', 'word', '없는단어', drop.at), /없습니다/);
  rain.submit(game, 'a', 'word', drop.word, drop.at);
  assert.throws(() => rain.submit(game, 'a', 'word', drop.word, drop.at), /없습니다/);
  rain.submit(game, 'b', 'word', drop.word, drop.at);
  assert.deepEqual(game.scores, { a: 1, b: 1 });
  rain.tick(game, drop.lands + RAIN_GRACE_MS);
  assert.deepEqual([game.lives.a, game.lives.b], [RAIN_LIVES, RAIN_LIVES]);
});

test('a missed word costs one life and the last player standing wins', () => {
  const game = rain.start('race', ['a', 'b', 'c'], 0);
  const [drop] = game.drops;
  rain.submit(game, 'a', 'word', drop.word, drop.at);
  rain.tick(game, drop.lands + RAIN_GRACE_MS - 1);
  assert.deepEqual(game.lives, { a: 5, b: 5, c: 5 });
  rain.tick(game, drop.lands + RAIN_GRACE_MS);
  assert.deepEqual(game.lives, { a: 5, b: 4, c: 4 });
  play(game, ['a'], () => !game.active);
  assert.equal(game.winner, 'a');
  assert.deepEqual(game.drops, []);
});

test('players who fall together are separated by cleared words, otherwise nobody wins', () => {
  const tied = rain.start('race', ['a', 'b'], 0);
  play(tied, [], () => !tied.active);
  assert.equal(tied.winner, null);
  const game = rain.start('race', ['a', 'b'], 0);
  game.scores.b = 1;
  play(game, [], () => !game.active);
  assert.equal(game.winner, 'b');
});

test('typing speeds the rain up and idling does not', () => {
  const pace = (game: RainRound) => game.drops.at(-1)!.lands - game.drops.at(-1)!.at;
  const typed = rain.start('race', ['a', 'b'], 0);
  const slow = pace(typed);
  play(typed, ['a', 'b'], () => typed.level >= 10);
  assert.ok(pace(typed) < slow * .6);
  const idle = rain.start('race', ['a', 'b'], 0);
  play(idle, [], () => !idle.active);
  assert.equal(idle.level, 0);
});

test('words on screen are distinct, and a stalled server never drops words in the past', () => {
  const game = rain.start('race', ['a'], 0);
  play(game, ['a'], () => {
    assert.equal(new Set(game.drops.map(drop => drop.word)).size, game.drops.length);
    assert.ok(game.drops.every(drop => drop.x >= 0 && drop.x <= 100));
    return game.level >= 12;
  });
  const stalled = rain.start('race', ['a', 'b'], 0);
  const resumed = 9_000;
  const known = new Set(stalled.drops.map(drop => drop.id));
  rain.tick(stalled, resumed);
  assert.ok(stalled.drops.filter(drop => !known.has(drop.id)).every(drop => drop.at >= resumed));
});

test('leaving hands the win over and a solo round ends when its lives run out', () => {
  const game = rain.start('race', ['a', 'b', 'c'], 0);
  rain.leave(game, 'b');
  assert.equal(game.active, true);
  assert.ok(!('b' in game.lives));
  rain.leave(game, 'a');
  assert.equal(game.winner, 'c');
  const solo = rain.start('race', ['a'], 0);
  play(solo, [], () => !solo.active);
  assert.equal(solo.lives.a, 0);
});
