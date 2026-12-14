import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstallView } from '../shared/protocol.d.ts';
import { install } from './install.ts';

const finishLines = (game: InstallView, id: string, count: number, now: number) => {
  for (let step = 0; step < count; step++) {
    const { line } = game.progress[id];
    install.submit(game, id, 'word', game.lines[line], now, line);
  }
};

test('everyone gets the same five distinct lines and nobody can start early', () => {
  const game = install.start('race', ['a', 'b'], 0);
  for (const part of [(line: string) => line.slice(0, 8), (line: string) => line.slice(-8)]) {
    assert.equal(new Set(game.lines.map(part)).size, 5);
  }
  assert.throws(() => install.submit(game, 'a', 'word', game.lines[0], 0, 0), /바뀌었습니다/);
  install.submit(game, 'a', 'word', game.lines[0], game.startsAt, 0);
  assert.deepEqual(game.progress, { a: { line: 1, typed: 0, typo: false }, b: { line: 0, typed: 0, typo: false } });
  assert.throws(() => install.submit(game, 'a', 'word', game.lines[0], game.startsAt, 0), /바뀌었습니다/);
  assert.throws(() => install.submit(game, 'a', 'word', game.lines[1] + '.', game.startsAt, 1), /그대로/);
});

test('progress moves the bar but never completes a line or repeats itself', () => {
  const game = install.start('race', ['a', 'b'], 0);
  assert.equal(install.progress(game, 'a', 0, 5, false), true);
  assert.equal(install.progress(game, 'a', 0, 5, false), false);
  assert.equal(install.progress(game, 'a', 0, 5, true), true);
  assert.equal(install.progress(game, 'a', 1, 3, false), false);
  for (const typed of [NaN, 1.5, '4', undefined]) assert.equal(install.progress(game, 'a', 0, typed, false), false);
  install.progress(game, 'a', 0, 9_999, false);
  assert.deepEqual(game.progress.a, { line: 0, typed: game.lines[0].length - 1, typo: false });
});

test('the first finisher wins while the others race the overtime clock', () => {
  const game = install.start('race', ['a', 'b', 'c'], 0);
  const done = game.startsAt + 20_000;
  finishLines(game, 'b', 5, done);
  assert.equal(game.active, true);
  assert.equal(game.deadline, done + 30_000);
  finishLines(game, 'a', 5, done + 5_000);
  assert.equal(game.deadline, done + 30_000);
  assert.deepEqual([game.progress.b.place, game.progress.a.place], [1, 2]);
  install.tick(game, done + 30_000);
  assert.equal(game.active, false);
  assert.equal(game.winner, 'b');
  assert.equal(game.progress.c.place, undefined);
});

test('the host can end the wait without taking the win away', () => {
  const game = install.start('race', ['a', 'b', 'c'], 0);
  const cancelled = structuredClone(game);
  finishLines(game, 'c', 5, game.startsAt);
  install.end(game);
  assert.equal(game.winner, 'c');
  install.progress(cancelled, 'a', 0, 3, false);
  install.end(cancelled);
  assert.equal(cancelled.winner, null);
});

test('without a finisher the player furthest ahead wins, and a tie has no winner', () => {
  const game = install.start('race', ['a', 'b'], 0);
  const tied = structuredClone(game);
  finishLines(game, 'a', 1, game.startsAt);
  install.progress(game, 'b', 0, 3, false);
  install.tick(game, game.deadline ?? 0);
  assert.equal(game.winner, 'a');
  install.tick(tied, tied.deadline ?? 0);
  assert.equal(tied.active, false);
  assert.equal(tied.winner, null);
});

test('leaving ends the race once nobody is left to wait for', () => {
  const pair = install.start('race', ['a', 'b'], 0);
  install.leave(pair, 'a');
  assert.equal(pair.winner, 'b');
  const game = install.start('race', ['a', 'b', 'c'], 0);
  finishLines(game, 'a', 5, game.startsAt);
  finishLines(game, 'b', 5, game.startsAt + 1);
  install.leave(game, 'c');
  assert.equal(game.active, false);
  assert.equal(game.winner, 'a');
});
