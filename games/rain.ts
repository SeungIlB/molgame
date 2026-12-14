import { ERROR_MESSAGE } from '../constants/errors.ts';
import { MESSAGE, NORMALIZATION, RAIN_GRACE_MS, RAIN_LIVES, ROOM_MODE } from '../shared/constants.ts';
import { dictionary } from '../repository/dictionary-repository.ts';
import type { GameRules, RainRound } from '../models/room.ts';
import type { RainDrop, RainView } from '../shared/protocol.d.ts';

const FIRST_DROP_MS = 2_500;
// Words are sent ahead of time so each browser can animate them without waiting for the server.
const LOOKAHEAD_MS = 3_000;
const WORDS_PER_LEVEL = 5;
const MIN_LENGTH = 2;
const MAX_LENGTH = 5;

const fallTime = (level: number) => Math.max(3_500, 10_000 * 0.93 ** level);
const dropInterval = (level: number) => Math.max(550, 2_000 * 0.91 ** level);
const longestWord = (level: number) => Math.min(MAX_LENGTH, MIN_LENGTH + Math.floor(level / 3));

// These appear on screen unprompted, so leave out words nobody wants to see pop up.
const unpleasant = /자살|살인|살해|시체|강간|간음|간통|겁탈|추행|성교|성욕|성기|성병|음부|음경|음란|매춘|매음|창녀|정액|자위|사창|윤락|애자/;
const wordsByLength = new Map<number, string[]>();
for (const word of dictionary.wordsByFrequency()) {
  if (word.length < MIN_LENGTH || word.length > MAX_LENGTH || unpleasant.test(word)) continue;
  const group = wordsByLength.get(word.length) ?? [];
  group.push(word);
  wordsByLength.set(word.length, group);
}

function finish(game: RainRound, winner: string | null = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
  game.drops = [];
}

function pickWord(game: RainRound) {
  const length = MIN_LENGTH + Math.floor(Math.random() * (longestWord(game.level) - MIN_LENGTH + 1));
  const words = wordsByLength.get(length) ?? [];
  let index = Math.floor(Math.random() * words.length);
  while (game.drops.some(drop => drop.word === words[index])) index = (index + 1) % words.length;
  return words[index];
}

function pickColumn(previous: RainDrop | undefined) {
  if (!previous) return Math.floor(Math.random() * 101);
  // Stay at least a quarter of the width away from the word before.
  return (previous.x + 25 + Math.floor(Math.random() * 51)) % 101;
}

// The server has no timer of its own: the deadline is when the next client tick has work to do.
function setDeadline(game: RainRound) {
  game.deadline = Math.min(game.nextAt - LOOKAHEAD_MS / 2, ...game.drops.map(drop => drop.lands + RAIN_GRACE_MS));
}

function schedule(game: RainRound, now: number) {
  game.nextAt = Math.max(game.nextAt, now);
  while (game.nextAt <= now + LOOKAHEAD_MS) {
    game.drops.push({ id: game.nextId++, word: pickWord(game), x: pickColumn(game.drops.at(-1)),
      at: Math.round(game.nextAt), lands: Math.round(game.nextAt + fallTime(game.level)) });
    game.nextAt += dropInterval(game.level);
  }
  setDeadline(game);
}

/** Players who fall on the same word are separated by how many words they cleared. */
function lastStanding(game: RainRound, fallen: string[]) {
  if (game.order.length) return game.order[0];
  const highest = Math.max(...fallen.map(id => game.scores[id]));
  const leaders = fallen.filter(id => game.scores[id] === highest);
  return leaders.length === 1 ? leaders[0] : null;
}

function tick(game: RainRound | null, now: number) {
  if (!game?.active) return;
  const survivors = Object.keys(game.lives).length > 1 ? 1 : 0;
  const landed = game.drops.filter(drop => drop.lands + RAIN_GRACE_MS <= now).sort((a, b) => a.lands - b.lands);
  for (const drop of landed) {
    for (const id of game.order) if (!game.cleared[id].includes(drop.id)) game.lives[id]--;
    const fallen = game.order.filter(id => game.lives[id] <= 0);
    if (!fallen.length) continue;
    game.order = game.order.filter(id => game.lives[id] > 0);
    if (game.order.length <= survivors) return finish(game, lastStanding(game, fallen));
  }
  game.drops = game.drops.filter(drop => !landed.includes(drop));
  for (const id of Object.keys(game.cleared)) {
    game.cleared[id] = game.cleared[id].filter(cleared => game.drops.some(drop => drop.id === cleared));
  }
  schedule(game, now);
}

function view(game: RainRound): RainView;
function view(game: RainRound | null): RainView | null;
function view(game: RainRound | null): RainView | null {
  if (!game) return game;
  const { progress: _progress, nextAt: _nextAt, nextId: _nextId, ...publicGame } = game;
  return publicGame;
}

export const rain = {
  race: true,
  start(_mode, ids, now): RainRound {
    const each = <T>(value: () => T) => Object.fromEntries(ids.map(id => [id, value()]));
    const game: RainRound = { active: true, simultaneous: true, falling: true, order: ids, words: [], deadline: null,
      winner: null, level: 0, drops: [], cleared: each(() => []), lives: each(() => RAIN_LIVES), scores: each(() => 0),
      progress: 0, nextAt: now + FIRST_DROP_MS, nextId: 1 };
    schedule(game, now);
    return game;
  },
  tick,
  leave(game, id) {
    if (!game?.active) return;
    delete game.lives[id];
    delete game.scores[id];
    delete game.cleared[id];
    if (!game.order.includes(id)) return;
    game.order = game.order.filter(player => player !== id);
    if (game.order.length < 2) finish(game, game.order[0]);
  },
  end: finish,
  submit(game, id, action, value, now) {
    if (!game?.active || !game.order.includes(id)) throw Error(ERROR_MESSAGE.ROUND_PARTICIPATION_REQUIRED);
    if (action !== MESSAGE.WORD) throw Error(ERROR_MESSAGE.PASS_NOT_ALLOWED);
    const word = value.normalize(NORMALIZATION);
    const cleared = game.cleared[id];
    const drop = game.drops.find(item => item.word === word && item.at <= now + RAIN_GRACE_MS && !cleared.includes(item.id));
    if (!drop) throw Error(ERROR_MESSAGE.RAIN_WORD_MISSING);
    cleared.push(drop.id);
    game.scores[id]++;
    // Everyone's typing drives the shared speed; dividing by the survivors keeps the pace similar for any room size.
    game.progress += 1 / (WORDS_PER_LEVEL * game.order.length);
    game.level = Math.floor(game.progress);
    if (game.order.every(player => game.cleared[player].includes(drop.id))) {
      game.drops = game.drops.filter(item => item !== drop);
      setDeadline(game);
    }
  },
  view,
} satisfies GameRules<RainRound, typeof ROOM_MODE.RACE>;
