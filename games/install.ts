import { ERROR_MESSAGE } from '../constants/errors.ts';
import { MESSAGE, NORMALIZATION, ROOM_MODE } from '../shared/constants.ts';
import { typingSentences } from './typing.ts';
import type { GameRules } from '../models/room.ts';
import type { InstallView } from '../shared/protocol.d.ts';

const LINE_COUNT = 5;
const COUNTDOWN_MS = 4_000;
const TIME_LIMIT_MS = 240_000;
// Once somebody finishes, the others get this long to cross the line too.
const OVERTIME_MS = 30_000;
const CLOCK_TOLERANCE_MS = 500;

/** Many sentences share an opening or an ending, which gets dull within a single race. */
function pickLines() {
  const overlaps = (a: string, b: string) => a.slice(0, 8) === b.slice(0, 8) || a.slice(-8) === b.slice(-8);
  let pool = [...typingSentences];
  return Array.from({ length: LINE_COUNT }, () => {
    const line = pool[Math.floor(Math.random() * pool.length)];
    pool = pool.filter(other => !overlaps(other, line));
    return line;
  });
}

function charactersTyped(game: InstallView, id: string) {
  const { line, typed } = game.progress[id];
  return game.lines.slice(0, line).reduce((sum, text) => sum + text.length, typed);
}

function leader(game: InstallView) {
  const first = game.order.find(id => game.progress[id].place === 1);
  if (first) return first;
  const finished = game.order.filter(id => game.progress[id].place)
    .sort((a, b) => (game.progress[a].place ?? 0) - (game.progress[b].place ?? 0));
  if (finished.length) return finished[0];
  const furthest = Math.max(0, ...game.order.map(id => charactersTyped(game, id)));
  const leaders = game.order.filter(id => furthest > 0 && charactersTyped(game, id) === furthest);
  return leaders.length === 1 ? leaders[0] : null;
}

function finish(game: InstallView, winner: string | null = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

function view(game: InstallView): InstallView;
function view(game: InstallView | null): InstallView | null;
function view(game: InstallView | null) { return game; }

/** Everyone types the same lines at once, and each player's progress is public. */
export const install = {
  race: true,
  start(_mode, ids, now): InstallView {
    const startsAt = now + COUNTDOWN_MS;
    return { active: true, simultaneous: true, installing: true, order: ids, words: [], lines: pickLines(), startsAt,
      deadline: startsAt + TIME_LIMIT_MS, winner: null,
      progress: Object.fromEntries(ids.map(id => [id, { line: 0, typed: 0, typo: false }])) };
  },
  tick(game, now) {
    if (game?.active && game.deadline !== null && now >= game.deadline) finish(game, leader(game));
  },
  leave(game, id) {
    if (!game?.active || !game.order.includes(id)) return;
    game.order = game.order.filter(player => player !== id);
    delete game.progress[id];
    if (game.order.length < 2 || game.order.every(player => game.progress[player].place)) finish(game, leader(game) ?? game.order[0]);
  },
  /** The host may stop waiting for stragglers, which must not cost the first finisher the win. */
  end(game) { finish(game, Object.values(game.progress).some(own => own.place) ? leader(game) : null); },
  submit(game, id, action, value, now, round) {
    const own = game?.active ? game.progress[id] : undefined;
    if (!game || !own) throw Error(ERROR_MESSAGE.ROUND_PARTICIPATION_REQUIRED);
    if (action !== MESSAGE.WORD) throw Error(ERROR_MESSAGE.PASS_NOT_ALLOWED);
    if (own.place || round !== own.line || now < game.startsAt - CLOCK_TOLERANCE_MS) throw Error(ERROR_MESSAGE.QUESTION_CHANGED);
    if (value.normalize(NORMALIZATION) !== game.lines[own.line]) throw Error(ERROR_MESSAGE.SENTENCE_MISMATCH);
    own.line++;
    own.typed = 0;
    own.typo = false;
    if (own.line < game.lines.length) return;
    own.place = 1 + Math.max(0, ...Object.values(game.progress).map(player => player.place ?? 0));
    own.finishedAt = now;
    if (game.order.every(player => game.progress[player].place)) return finish(game, leader(game));
    game.deadline = Math.min(game.deadline ?? Infinity, now + OVERTIME_MS);
  },
  /** Moves a player's bar within the current line; whole lines only count once their text is submitted. */
  progress(game, id, line, typed, typo) {
    const own = game?.active ? game.progress[id] : undefined;
    if (!game || !own || own.place || line !== own.line || typeof typed !== 'number' || !Number.isInteger(typed)) return false;
    const reached = Math.max(0, Math.min(typed, game.lines[own.line].length - 1));
    if (reached === own.typed && own.typo === (typo === true)) return false;
    own.typed = reached;
    own.typo = typo === true;
    return true;
  },
  view,
} satisfies GameRules<InstallView, typeof ROOM_MODE.RACE>;
