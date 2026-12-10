import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chemicalNames, chemicalsByInitial } from './games/chemical-names.ts';
import type { GameRules } from './server-types.ts';
import type { TurnMode, TurnRound } from './shared/protocol.d.ts';

const db = new DatabaseSync(fileURLToPath(new URL('./words.sqlite', import.meta.url)), { readOnly: true });
const lookup = db.prepare('SELECT 1 FROM words WHERE word = ?');
const choices = db.prepare('SELECT word FROM words WHERE initial = ?');
const technicalDb = new DatabaseSync(fileURLToPath(new URL('./technical-words.sqlite', import.meta.url)), { readOnly: true });
const technicalLookup = technicalDb.prepare('SELECT 1 FROM words WHERE word = ?');
const technicalChoices = technicalDb.prepare('SELECT word FROM words WHERE initial = ?');

// Apply the initial-sound substitutions to the open syllable, keeping its coda.
const initialSound = new Map([
  ['녀', '여'], ['뇨', '요'], ['뉴', '유'], ['니', '이'],
  ['랴', '야'], ['려', '여'], ['례', '예'], ['료', '요'], ['류', '유'], ['리', '이'],
  ['라', '나'], ['래', '내'], ['로', '노'], ['뢰', '뇌'], ['루', '누'], ['르', '느'],
]);

function allowedInitials(word: string): string[] {
  const last = word.at(-1) ?? '';
  const code = last.charCodeAt(0);
  const coda = (code - 0xac00) % 28;
  const replacement = initialSound.get(String.fromCharCode(code - coda));
  return replacement ? [last, String.fromCharCode(replacement.charCodeAt(0) + coda)] : [last];
}

const initialCounts = new Map(db.prepare('SELECT initial, count(*) AS total FROM words GROUP BY initial')
  .all().map(({ initial, total }) => [String(initial), Number(total)]));
const starters = (db.prepare('SELECT word FROM words ORDER BY frequency DESC, word').all() as { word: string }[])
  .filter(({ word }) => {
    const initials = allowedInitials(word);
    const total = initials.reduce((sum, initial) => sum + (initialCounts.get(initial) ?? 0), 0);
    // The starter is already used, so it cannot count as its own reply.
    return total - Number(initials.includes(word[0])) >= 3;
  }).slice(0, 500);

export function finish(game: TurnRound, winner: string | null = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

export function turnDeadline(mode: TurnMode, now: number, survivalSeconds = 15) {
  if (mode === 'survival') return now + survivalSeconds * 1000;
  return mode === 'timed' ? now + 30_000 : null;
}

export function advance(game: TurnRound, now: number, eliminate: boolean) {
  if (eliminate) game.order.splice(game.turn, 1);
  else game.turn++;
  game.turn %= game.order.length || 1;
  if (game.order.length < 2) return finish(game, game.order[0]);
  game.deadline = turnDeadline(game.mode, now, game.survivalSeconds);
}

export function advanceAfterAnswer(game: TurnRound, now: number) {
  if (game.mode === 'survival') game.survivalSeconds = Math.max(5, (game.survivalSeconds ?? 15) - 1);
  advance(game, now, false);
}

export const wordchain = {
  allowedInitials,
  start(mode, ids, now, { technicalWords = false } = {}): TurnRound {
    if (!starters.length) throw Error('이어갈 수 있는 첫 제시어가 사전에 없습니다.');
    return { active: true, mode, order: ids, turn: 0, words: [starters[Math.floor(Math.random() * starters.length)].word],
      deadline: turnDeadline(mode, now), winner: null, technicalWords };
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
    if (action === 'pass') return advance(game, now, game.mode !== 'friendly');
    const normalized = value.normalize('NFC');
    const compact = normalized.replaceAll(' ', '');
    const aliases = game.technicalWords ? chemicalNames : null;
    const specialist = aliases && (aliases.has(compact) || technicalLookup.get(compact));
    const word = specialist ? compact : normalized;
    if (!/^[가-힣]{2,20}$/u.test(word) || (!specialist && !lookup.get(word))) {
      throw Error(game.technicalWords ? '사전 명사 또는 등록된 전문용어를 입력하세요.' : '사전에 등록된 명사를 입력하세요.');
    }
    const identity = (name: string) => aliases?.get(name) ?? name;
    const used = new Set(game.words.map(identity));
    const key = identity(word);
    if (used.has(key)) throw Error('이미 사용한 단어입니다.');
    const initials = allowedInitials(game.words.at(-1) ?? '');
    if (!initials.includes(word[0])) throw Error(initials.join(' 또는 ') + '로 시작하는 단어를 입력하세요.');
    game.words.push(word);
    used.add(key);
    const hasContinuation = allowedInitials(word).some(initial =>
      (choices.all(initial) as { word: string }[]).some(row => !used.has(identity(row.word))) ||
      (game.technicalWords && (
        chemicalsByInitial.get(initial)?.some(name => !used.has(identity(name))) ||
        (technicalChoices.all(initial) as { word: string }[]).some(row => !used.has(identity(row.word)))
      )));
    if (game.words.length >= 500 || !hasContinuation) {
      if (!hasContinuation) game.endingWord = word;
      return finish(game, game.mode !== 'friendly' ? id : null);
    }
    advanceAfterAnswer(game, now);
  },
} satisfies GameRules<TurnRound, TurnMode>;
