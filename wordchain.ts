import { ERROR_MESSAGE } from './constants/errors.ts';
import { MESSAGE, NORMALIZATION, ROOM_MODE } from './shared/constants.ts';
import { dictionary } from './repository/dictionary-repository.ts';
import { approvedWordchain, approvedWordchainByInitial } from './repository/approved-word-repository.ts';
import { chemicalNames, chemicalsByInitial } from './games/chemical-names.ts';
import type { GameRules } from './models/room.ts';
import type { TurnMode, TurnRound } from './shared/protocol.d.ts';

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

const initialCounts = dictionary.initialCounts();
const starters = dictionary.wordsByFrequency().filter(word => {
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
  if (mode === ROOM_MODE.SURVIVAL) return now + survivalSeconds * 1000;
  return mode === ROOM_MODE.TIMED ? now + 30_000 : null;
}

export function advance(game: TurnRound, now: number, eliminate: boolean) {
  if (eliminate) game.order.splice(game.turn, 1);
  else game.turn++;
  game.turn %= game.order.length || 1;
  if (game.order.length < 2) return finish(game, game.order[0]);
  game.deadline = turnDeadline(game.mode, now, game.survivalSeconds);
}

export function advanceAfterAnswer(game: TurnRound, now: number) {
  if (game.mode === ROOM_MODE.SURVIVAL) game.survivalSeconds = Math.max(5, (game.survivalSeconds ?? 15) - 1);
  advance(game, now, false);
}

export const wordchain = {
  allowedInitials,
  start(mode, ids, now, { technicalWords = false } = {}): TurnRound {
    if (!starters.length) throw Error(ERROR_MESSAGE.NO_STARTER);
    return { active: true, mode, order: ids, turn: 0, words: [starters[Math.floor(Math.random() * starters.length)]],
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
    if (!game?.active || game.order[game.turn] !== id) throw Error(ERROR_MESSAGE.NOT_YOUR_TURN);
    if (action === MESSAGE.PASS) return advance(game, now, game.mode !== ROOM_MODE.FRIENDLY);
    const normalized = value.normalize(NORMALIZATION);
    const compact = normalized.replaceAll(' ', '');
    const aliases = game.technicalWords ? chemicalNames : null;
    const specialist = aliases && (aliases.has(compact) || dictionary.hasTechnicalWord(compact));
    const word = specialist ? compact : normalized;
    if (!/^[가-힣]{2,20}$/u.test(word) || (!specialist && !approvedWordchain.has(word) && !dictionary.has(word))) {
      throw Error(game.technicalWords ? ERROR_MESSAGE.DICTIONARY_OR_SPECIALIST_WORD_REQUIRED : ERROR_MESSAGE.DICTIONARY_WORD_REQUIRED);
    }
    const identity = (name: string) => aliases?.get(name) ?? name;
    const used = new Set(game.words.map(identity));
    const key = identity(word);
    if (used.has(key)) throw Error(ERROR_MESSAGE.WORD_USED);
    const initials = allowedInitials(game.words.at(-1) ?? '');
    if (!initials.includes(word[0])) throw Error(initials.join(' 또는 ') + '로 시작하는 단어를 입력하세요.');
    game.words.push(word);
    used.add(key);
    const available = (candidate: string) => !used.has(identity(candidate));
    const hasContinuation = allowedInitials(word).some(initial =>
      dictionary.hasContinuation(initial, available) ||
      approvedWordchainByInitial.get(initial)?.some(available) ||
      (game.technicalWords && (
        chemicalsByInitial.get(initial)?.some(available) ||
        dictionary.hasContinuation(initial, available, true)
      )));
    if (game.words.length >= 500 || !hasContinuation) {
      if (!hasContinuation) game.endingWord = word;
      return finish(game, game.mode !== ROOM_MODE.FRIENDLY ? id : null);
    }
    advanceAfterAnswer(game, now);
  },
} satisfies GameRules<TurnRound, TurnMode>;
