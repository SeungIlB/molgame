import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const db = new DatabaseSync(fileURLToPath(new URL('./words.sqlite', import.meta.url)), { readOnly: true });
const lookup = db.prepare('SELECT 1 FROM words WHERE word = ?');
const choices = db.prepare('SELECT word FROM words WHERE initial = ?');
const starters = db.prepare(`SELECT w.word FROM words w WHERE EXISTS
  (SELECT 1 FROM words n WHERE n.initial = substr(w.word,-1) AND n.word <> w.word)
  ORDER BY w.frequency DESC, w.word LIMIT 500`).all();

// Apply the initial-sound substitutions to the open syllable, keeping its coda.
const initialSound = new Map([
  ['녀', '여'], ['뇨', '요'], ['뉴', '유'], ['니', '이'],
  ['랴', '야'], ['려', '여'], ['례', '예'], ['료', '요'], ['류', '유'], ['리', '이'],
  ['라', '나'], ['래', '내'], ['로', '노'], ['뢰', '뇌'], ['루', '누'], ['르', '느'],
]);

function allowedInitials(word) {
  const last = word.at(-1);
  const code = last.charCodeAt(0);
  const coda = (code - 0xac00) % 28;
  const replacement = initialSound.get(String.fromCharCode(code - coda));
  return replacement ? [last, String.fromCharCode(replacement.charCodeAt(0) + coda)] : [last];
}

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
  allowedInitials,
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
    const initials = allowedInitials(game.words.at(-1));
    if (!initials.includes(word[0])) throw Error(initials.join(' 또는 ') + '로 시작하는 단어를 입력하세요.');
    game.words.push(word);
    const hasContinuation = allowedInitials(word).some(initial =>
      choices.all(initial).some(row => !game.words.includes(row.word)));
    if (game.words.length >= 500 || !hasContinuation) {
      return finish(game, game.mode === 'timed' ? id : null);
    }
    advance(game, now, false);
  },
};

