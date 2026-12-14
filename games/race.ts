import { ERROR_MESSAGE } from '../constants/errors.ts';
import { DEFAULT_QUESTION_COUNT, MESSAGE, NORMALIZATION, ROOM_MODE } from '../shared/constants.ts';
import type { GameRules, RaceRound } from '../models/room.ts';
import type { GameOptions, ScoreView } from '../shared/protocol.d.ts';

type Question = { prompt: string; answer: string };

function leaders(game: RaceRound) {
  const highest = Math.max(...Object.values(game.scores));
  return game.order.filter(id => highest > 0 && game.scores[id] === highest);
}

function finish(game: RaceRound, winner: string | null = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

export function createRace(questions: Question[], duration: number, wrongAnswer: string,
    questionPool = (_options?: GameOptions) => questions.map((_, index) => index),
    questionCount = (_options?: GameOptions): number => DEFAULT_QUESTION_COUNT) {
  const question = (game: RaceRound) => questions[game.deck[game.round - 1]];
  function next(game: RaceRound, now: number, player: string | null = null) {
    game.reveal = { number: game.round, answer: question(game).answer, player };
    if (player) game.scores[player]++;
    if (game.round === game.total) {
      const winners = leaders(game);
      return finish(game, winners.length === 1 ? winners[0] : null);
    }
    game.round++;
    game.deadline = now + duration;
  }

  function view(game: RaceRound): ScoreView;
  function view(game: null): null;
  function view(game: RaceRound | null): ScoreView | null;
  function view(game: RaceRound | null): ScoreView | null {
    if (!game) return game;
    const { deck: _deck, ...publicGame } = game;
    return { ...publicGame, prompt: question(game).prompt };
  }

  return {
    race: true,
    start(_mode, ids, now, options: (GameOptions & { previousDeck?: readonly number[] }) | undefined = undefined): RaceRound {
      const available = questionPool(options);
      const total = questionCount(options);
      const fresh = available.filter(index => !options?.previousDeck?.includes(index));
      const pool = fresh.length >= total ? fresh : available;
      const deck = Array.from({ length: total }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      return { active: true, simultaneous: true, order: ids, words: [], deck,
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
    end: finish,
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
