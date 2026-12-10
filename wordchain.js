import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const db = new DatabaseSync(fileURLToPath(new URL('./words.sqlite', import.meta.url)), { readOnly: true });
const lookup = db.prepare('SELECT 1 FROM words WHERE word = ?');
const choices = db.prepare('SELECT word FROM words WHERE initial = ?');
const starters = db.prepare(`SELECT w.word FROM words w WHERE EXISTS
  (SELECT 1 FROM words n WHERE n.initial = substr(w.word,-1) AND n.word <> w.word)
  ORDER BY w.frequency DESC, w.word LIMIT 500`).all();

function finish(game, winner = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

function advance(game, now, eliminate) {
  if (eliminate) game.order.splice(game.turn, 1);
  else game.turn++;
  game.turn %= game.order.length || 1;
  if (game.order.length < 2) return finish(game, game.order[0]);
  game.deadline = game.mode === 'timed' ? now + 30_000 : null;
}

export const wordchain = {
  start(mode, ids, now) {
    return { active: true, mode, order: ids, turn: 0, words: [starters[Math.floor(Math.random() * starters.length)].word],
      deadline: mode === 'timed' ? now + 30_000 : null, winner: null };
  },
  tick(game, now) {
    if (game?.active && game.deadline && now >= game.deadline) advance(game, now, true);
  },
  leave(game, id, now) {
    if (!game?.active) return;
    const index = game.order.indexOf(id);
    if (index < 0) return;
    if (index === game.turn) return advance(game, now, true);
    game.order.splice(index, 1);
    if (index < game.turn) game.turn--;
    if (game.order.length < 2) finish(game, game.order[0]);
  },
  end: finish,
  submit(game, id, action, value, now) {
    if (!game?.active || game.order[game.turn] !== id) throw Error('현재 차례가 아닙니다.');
    if (action === 'pass') return advance(game, now, game.mode === 'timed');
    const word = value.normalize('NFC');
    if (!/^[가-힣]{2,20}$/u.test(word) || !lookup.get(word)) throw Error('사전에 등록된 명사를 입력하세요.');
    if (game.words.includes(word)) throw Error('이미 사용한 단어입니다.');
    if (!word.startsWith(game.words.at(-1).at(-1))) throw Error('앞 단어의 마지막 글자로 시작해야 합니다.');
    game.words.push(word);
    if (game.words.length >= 500 || !choices.all(word.at(-1)).some(row => !game.words.includes(row.word))) {
      return finish(game, game.mode === 'timed' ? id : null);
    }
    advance(game, now, false);
  },
};

