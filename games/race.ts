import { ERROR_MESSAGE } from '../constants/errors.ts';
import { DEFAULT_QUESTION_LIMIT, MESSAGE, NORMALIZATION, ROOM_MODE, UNLIMITED_QUESTIONS } from '../shared/constants.ts';
import type { GameRules, RaceRound } from '../models/room.ts';
import type { GameOptions, ScoreView } from '../shared/protocol.d.ts';

type Question = { prompt: string; answer: string };
function draw(pool: readonly number[], count = pool.length) {
  const remaining = [...pool];
  return Array.from({ length: count }, () => remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]);
}

function commonDivisor(left: number, right: number): number {
  return right ? commonDivisor(right, left % right) : left;
}

function createCycle(size: number, avoid = -1) {
  const first = Math.floor(Math.random() * size);
  let step = 1 + Math.floor(Math.random() * Math.max(1, size - 1));
  while (commonDivisor(step, size) !== 1) step++;
  return { size, first: first === avoid ? (first + 1) % size : first, step };
}

function leaders(game: RaceRound) {
  const highest = Math.max(...Object.values(game.scores));
  return game.order.filter(id => highest > 0 && game.scores[id] === highest);
}

function finish(game: RaceRound, winner: string | null = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

function finishWithScores(game: RaceRound) {
  const winners = leaders(game);
  finish(game, winners.length === 1 ? winners[0] : null);
}

export function createRace(questions: Question[], duration: number, wrongAnswer: string,
    questionPool?: (options?: GameOptions) => readonly number[]) {
  const all = questionPool ? [] : questions.map((_, index) => index);
  const poolFor = (options?: GameOptions) => questionPool?.(options) ?? all;
  const question = (game: RaceRound) => {
    const { cycle } = game;
    if (!cycle) return questions[game.deck[game.round - 1]];
    const position = (cycle.first + ((game.round - 1) % cycle.size) * cycle.step) % cycle.size;
    return questions[poolFor(cycle)[position]];
  };
  function next(game: RaceRound, now: number, player: string | null = null) {
    game.reveal = { number: game.round, answer: question(game).answer, player };
    if (player) game.scores[player]++;
    if (game.round === game.total) {
      return finishWithScores(game);
    }
    const { cycle } = game;
    if (cycle && game.round % cycle.size === 0) {
      const last = (cycle.first + (cycle.size - 1) * cycle.step) % cycle.size;
      Object.assign(cycle, createCycle(cycle.size, last));
    }
    game.round++;
    game.deadline = now + duration;
  }

  function view(game: RaceRound): ScoreView;
  function view(game: null): null;
  function view(game: RaceRound | null): ScoreView | null;
  function view(game: RaceRound | null): ScoreView | null {
    if (!game) return game;
    const { deck: _deck, cycle: _cycle, ...publicGame } = game;
    return { ...publicGame, prompt: question(game).prompt };
  }

  return {
    race: true,
    start(_mode, ids, now, options: (GameOptions & { previousDeck?: readonly number[] }) | undefined = undefined): RaceRound {
      const available = poolFor(options);
      const total = options?.questionLimit === UNLIMITED_QUESTIONS
        ? null : Math.min(options?.questionLimit ?? options?.quizQuestions ?? DEFAULT_QUESTION_LIMIT, available.length);
      const deck: number[] = [];
      if (total !== null) {
        const previous = new Set(options?.previousDeck);
        const fresh = available.filter(index => !previous.has(index));
        deck.push(...draw(fresh, Math.min(total, fresh.length)));
        if (deck.length < total) {
          deck.push(...draw(available.filter(index => previous.has(index)), total - deck.length));
        }
      }
      return { active: true, simultaneous: true, order: ids, words: [], deck,
        cycle: total === null ? { ...createCycle(available.length), quizDifficulty: options?.quizDifficulty } : undefined,
        scores: Object.fromEntries(ids.map(id => [id, 0])), round: 1, total,
        deadline: now + duration, reveal: null, winner: null };
    },
    tick(game, now) {
      if (game?.active && game.deadline !== null && now >= game.deadline) next(game, now);
    },
    leave(game, id) {
      if (!game?.active || !game.order.includes(id)) return;
      game.order = game.order.filter(player => player !== id);
      delete game.scores[id];
      if (game.order.length < 2) finish(game, game.order[0]);
    },
    end(game) {
      if (game.total === null) finishWithScores(game);
      else finish(game);
    },
    submit(game, id, action, value, now, round) {
      if (!game?.active || !game.order.includes(id)) throw Error(ERROR_MESSAGE.ROUND_PARTICIPATION_REQUIRED);
      if (round !== game.round || game.deadline === null || now >= game.deadline) throw Error(ERROR_MESSAGE.QUESTION_CHANGED);
      if (action !== MESSAGE.WORD) throw Error(ERROR_MESSAGE.PASS_NOT_ALLOWED);
      if (value.normalize(NORMALIZATION) !== question(game).answer) throw Error(wrongAnswer);
      next(game, now, id);
    },
    view,
  } satisfies GameRules<RaceRound, typeof ROOM_MODE.RACE>;
}
