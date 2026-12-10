import { advance, advanceAfterAnswer, finish, turnDeadline, wordchain } from '../wordchain.js';

export function createPromptTurns(prompts, invalidMessage) {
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
      if (!game?.active || game.order[game.turn] !== id) throw Error('현재 차례가 아닙니다.');
      if (action === 'pass') return advance(game, now, game.mode !== 'friendly');
      const word = value.normalize('NFC');
      const answers = prompts.get(game.prompt);
      if (!answers.has(word)) throw Error(invalidMessage);
      if (game.words.includes(word)) throw Error('이미 사용한 단어입니다.');
      game.words.push(word);
      if (game.words.length === answers.size || game.words.length >= 500) {
        return finish(game, game.mode !== 'friendly' ? id : null);
      }
      advanceAfterAnswer(game, now);
    },
  };
}

