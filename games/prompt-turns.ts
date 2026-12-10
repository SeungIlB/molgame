import { ERROR_MESSAGE } from '../constants/errors.ts';
import { MESSAGE, NORMALIZATION, ROOM_MODE } from '../shared/constants.ts';
import { advance, advanceAfterAnswer, finish, turnDeadline, wordchain } from '../wordchain.ts';
import type { GameRules } from '../models/room.ts';
import type { TurnMode, TurnRound } from '../shared/protocol.d.ts';

export function createPromptTurns(prompts: Map<string, Set<string>>, invalidMessage: string): GameRules<TurnRound, TurnMode> {
  return {
    tick: wordchain.tick,
    leave: wordchain.leave,
    end: finish,
    start(mode, ids, now) {
      const prompt = [...prompts.keys()][Math.floor(Math.random() * prompts.size)];
      return { active: true, mode, order: ids, turn: 0, words: [], prompt,
        deadline: turnDeadline(mode, now), winner: null };
    },
    submit(game, id, action, value, now) {
      if (!game?.active || game.order[game.turn] !== id) throw Error(ERROR_MESSAGE.NOT_YOUR_TURN);
      if (action === MESSAGE.PASS) return advance(game, now, game.mode !== ROOM_MODE.FRIENDLY);
      const word = value.normalize(NORMALIZATION);
      const answers = game.prompt ? prompts.get(game.prompt) : undefined;
      if (!answers?.has(word)) throw Error(invalidMessage);
      if (game.words.includes(word)) throw Error(ERROR_MESSAGE.WORD_USED);
      game.words.push(word);
      if (game.words.length === answers.size || game.words.length >= 500) {
        return finish(game, game.mode !== ROOM_MODE.FRIENDLY ? id : null);
      }
      advanceAfterAnswer(game, now);
    },
  };
}
