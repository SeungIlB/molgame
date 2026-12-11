import { ERROR_MESSAGE } from '../constants/errors.ts';
import { MESSAGE, NORMALIZATION, ROOM_MODE } from '../shared/constants.ts';
import { advance, advanceAfterAnswer, finish, turnDeadline, wordchain } from '../wordchain.ts';
import type { GameRules } from '../models/room.ts';
import type { GameOptions, TurnMode, TurnRound } from '../shared/protocol.d.ts';

export function createPromptTurns(prompts: Map<string, Set<string>>, invalidMessage: string,
    promptPool = (_options?: GameOptions) => [...prompts.keys()],
    normalizeAnswer = (word: string, _prompt: string) => word): GameRules<TurnRound, TurnMode> {
  return {
    tick: wordchain.tick,
    leave: wordchain.leave,
    end: finish,
    start(mode, ids, now, options) {
      const available = promptPool(options);
      const fresh = available.filter(prompt => prompt !== options?.previousPrompt);
      const pool = fresh.length ? fresh : available;
      const prompt = pool[Math.floor(Math.random() * pool.length)];
      return { active: true, mode, order: ids, turn: 0, words: [], prompt,
        deadline: turnDeadline(mode, now), winner: null };
    },
    submit(game, id, action, value, now) {
      if (!game?.active || game.order[game.turn] !== id) throw Error(ERROR_MESSAGE.NOT_YOUR_TURN);
      if (action === MESSAGE.PASS) return advance(game, now, game.mode !== ROOM_MODE.FRIENDLY);
      const { prompt } = game;
      if (!prompt) throw Error(invalidMessage);
      const word = normalizeAnswer(value.normalize(NORMALIZATION), prompt);
      const answers = prompts.get(prompt);
      if (!answers?.has(word)) throw Error(invalidMessage);
      if (game.words.some(used => normalizeAnswer(used, prompt) === word)) throw Error(ERROR_MESSAGE.WORD_USED);
      game.words.push(word);
      if (game.words.length === answers.size || game.words.length >= 500) {
        return finish(game, game.mode !== ROOM_MODE.FRIENDLY ? id : null);
      }
      advanceAfterAnswer(game, now);
    },
  };
}
