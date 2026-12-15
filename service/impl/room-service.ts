import { ERROR_MESSAGE } from '../../constants/errors.ts';
import { DEFAULT_QUESTION_LIMIT, GAME_ID, INVITE_CODE, LEASE_MS, MAX_CHAT_LENGTH, MAX_PLAYERS, MAX_SPECTATORS, MESSAGE, DIFFICULTY, PRACTICE_GAMES, QUESTION_LIMITS, RAIN_LIVES, RENEW_INTERVAL_MS, ROOM_MODE } from '../../shared/constants.ts';
import { randomBytes } from 'node:crypto';
import { wordchain } from '../../wordchain.ts';
import { hunmin } from '../../games/hunmin.ts';
import { typing } from '../../games/typing.ts';
import { quiz } from '../../games/quiz.ts';
import { topics } from '../../games/topics.ts';
import { rain } from '../../games/rain.ts';
import { install } from '../../games/install.ts';
import type { GameRules, IncomingMessage, Room, RoomSession } from '../../models/room.ts';
import type { UpdateRoom } from '../../repository/room-repository.ts';
import type { GameId, Snapshot } from '../../shared/protocol.d.ts';
import type { RoomService } from '../room-service.ts';

const games: Record<GameId, GameRules> = {
  [GAME_ID.WORDCHAIN]: wordchain,
  [GAME_ID.HUNMIN]: hunmin,
  [GAME_ID.TYPING]: typing,
  [GAME_ID.QUIZ]: quiz,
  [GAME_ID.TOPICS]: topics,
  [GAME_ID.RAIN]: rain,
  [GAME_ID.INSTALL]: install,
};
const CHAT_HISTORY_LIMIT = 30;
/** Control and invisible characters, except the joiner inside emoji such as 👨‍👩‍👧. */
const UNPRINTABLE = /[^\P{C}\u200d]|[\p{Zl}\p{Zp}]/u;
const HEX_ENCODING = 'hex';
const PLAYER_ID_BYTES = 8;
const INVITE_CODE_BYTES = 6;
const SESSION_TOKEN_BYTES = 32;
function snapshot(state: Room): Snapshot {
  const { players, spectators, game, previousQuizDeck: _previousQuizDeck, previousTopicPrompt: _previousTopicPrompt,
    practiceStartedAt: _practiceStartedAt, practiceCharacters: _practiceCharacters, ...rest } = state;
  const questionLimit = effectiveQuestionLimit(state.questionLimit ?? state.quizQuestions);
  const rules = games[state.gameId];
  const lastWord = game?.active ? game.words.at(-1) : undefined;
  const initials = lastWord && rules.allowedInitials?.(lastWord);
  const view = rules.view ? rules.view(game) : game?.simultaneous ? null : game;
  return { type: MESSAGE.STATE, ...rest, game: view && !view.simultaneous && initials ? { ...view, initials } : view,
    players: players.map(({ id, name, ready, wins }) => ({ id, name, ready: ready === true, wins: wins ?? 0 })),
    questionLimit, quizQuestions: typeof questionLimit === 'number' ? questionLimit : undefined,
    spectatorCount: spectators?.length ?? 0, serverTime: Date.now() };
}

function recordWin(room: Room, wasActive: boolean) {
  if (room.practice || !wasActive || !room.game || room.game.active || !room.game.winner) return;
  const winner = room.players.find(player => player.id === room.game?.winner);
  if (winner) winner.wins = (winner.wins ?? 0) + 1;
}

function recordPracticeResult(room: Room, now: number) {
  const { game, practiceStartedAt } = room;
  if (practiceStartedAt === undefined || room.practiceResult || !game?.simultaneous || game.active) return;
  const id = room.host ?? '';
  const completed = game.installing || (game.falling ? game.lives[id] === 0 : game.total === null || game.reveal?.number === game.total);
  if (!completed) return;
  const correct = (game.installing ? game.progress[id]?.line : game.scores[id]) ?? 0;
  const total = game.installing ? game.lines.length : game.falling ? correct + RAIN_LIVES : game.total ?? game.reveal?.number ?? 0;
  const elapsedMs = Math.max(1_000, now - practiceStartedAt);
  room.practiceResult = { correct, total,
    charactersPerMinute: room.gameId === GAME_ID.QUIZ ? undefined
      : Math.round((room.practiceCharacters ?? 0) * 60_000 / elapsedMs) };
}

function requirePracticeGame(gameId: GameId) {
  if (!PRACTICE_GAMES.some(game => game === gameId)) throw Error(ERROR_MESSAGE.PRACTICE_GAME_REQUIRED);
}

function startRound(room: Room, now: number) {
  const rules = games[room.gameId];
  const order = room.players.map(item => item.id);
  const winnerIndex = rules.race ? -1 : order.findIndex(id => id === room.game?.winner);
  const first = (winnerIndex + 1) % order.length;
  const turnOrder = [...order.slice(first), ...order.slice(0, first)];
  room.game = rules.start(room.mode, turnOrder, now, { technicalWords: room.technicalWords,
    questionLimit: effectiveQuestionLimit(room.questionLimit ?? room.quizQuestions),
    quizDifficulty: room.quizDifficulty, topicsDifficulty: room.topicsDifficulty,
    previousDeck: room.gameId === GAME_ID.QUIZ ? room.previousQuizDeck : undefined,
    previousPrompt: room.gameId === GAME_ID.TOPICS ? room.previousTopicPrompt : undefined });
  if (room.gameId === GAME_ID.QUIZ && room.game.simultaneous && !room.game.falling && !room.game.installing && room.game.deck.length) {
    room.previousQuizDeck = room.game.deck;
  }
  if (room.gameId === GAME_ID.TOPICS && !room.game.simultaneous) room.previousTopicPrompt = room.game.prompt;
  for (const player of room.players) player.ready = false;
  if (room.practice) {
    room.practiceStartedAt = room.game.installing ? room.game.startsAt : now;
    room.practiceCharacters = 0;
    room.practiceResult = undefined;
  }
}

function sweep(room: Room, now: number) {
  const rules = games[room.gameId];
  const wasActive = room.game?.active === true;
  const expired = room.players.filter(player => player.until <= now);
  room.players = room.players.filter(player => player.until > now);
  const spectatorCount = room.spectators?.length ?? 0;
  room.spectators = room.spectators?.filter(spectator => spectator.until > now);
  for (const player of expired) rules.leave(room.game, player.id, now);
  if (!room.players.some(player => player.id === room.host)) room.host = room.players[0]?.id ?? null;
  const elapsed = room.game?.active && room.game.deadline && room.game.deadline <= now;
  rules.tick(room.game, now);
  if (elapsed && room.practice) recordPracticeResult(room, now);
  recordWin(room, wasActive);
  return expired.length > 0 || spectatorCount !== (room.spectators?.length ?? 0) || elapsed;
}

const difficulty = (value: unknown) => value === DIFFICULTY.EASY || value === DIFFICULTY.HARD ? value : DIFFICULTY.NORMAL;

const effectiveQuestionLimit = (value: unknown) => QUESTION_LIMITS.find(limit => limit === value) ?? DEFAULT_QUESTION_LIMIT;

function gameSettings(gameId: unknown, mode: unknown, technicalWords: unknown, quizDifficulty: unknown,
    topicsDifficulty: unknown, questionLimit: unknown): Pick<Room, 'gameId' | 'mode' | 'technicalWords' | 'quizDifficulty' | 'topicsDifficulty' | 'questionLimit'> {
  if (typeof gameId !== 'string' || !Object.hasOwn(games, gameId)) throw Error(ERROR_MESSAGE.INVALID_GAME);
  const selected = gameId as GameId;
  return { gameId: selected, mode: games[selected].race ? ROOM_MODE.RACE :
    mode === ROOM_MODE.TIMED || mode === ROOM_MODE.SURVIVAL ? mode : ROOM_MODE.FRIENDLY,
    technicalWords: selected === GAME_ID.WORDCHAIN && technicalWords === true,
    quizDifficulty: difficulty(quizDifficulty), topicsDifficulty: difficulty(topicsDifficulty),
    questionLimit: effectiveQuestionLimit(questionLimit) };
}

export function createRoomService(update: UpdateRoom): RoomService {
  async function join(message: IncomingMessage): Promise<RoomSession> {
    const { type } = message;
    const now = Date.now();
    if (type !== MESSAGE.CREATE && type !== MESSAGE.JOIN) throw Error(ERROR_MESSAGE.ROOM_REQUIRED);
    const name = typeof message.name === 'string' ? message.name.trim() : '';
    if (!/^[\p{L}\p{N}_ -]{1,20}$/u.test(name)) throw Error(ERROR_MESSAGE.INVALID_NAME);
    const code = type === MESSAGE.CREATE ? randomBytes(INVITE_CODE_BYTES).toString(HEX_ENCODING).toUpperCase() : message.code;
    if (typeof code !== 'string' || !INVITE_CODE.test(code)) throw Error(ERROR_MESSAGE.INVALID_INVITE_CODE);
    const token = randomBytes(SESSION_TOKEN_BYTES).toString(HEX_ENCODING);
    const id = randomBytes(PLAYER_ID_BYTES).toString(HEX_ENCODING);
    const resumeToken = message.token;
    const watch = type === MESSAGE.JOIN && message.spectator === true;
    const state = await update(code, room => {
      if (type === MESSAGE.CREATE) {
        if (room) throw Error(ERROR_MESSAGE.RECREATE_ROOM);
        const settings = gameSettings(message.gameId ?? GAME_ID.WORDCHAIN, message.mode, message.technicalWords,
          message.quizDifficulty, message.topicsDifficulty, message.questionLimit ?? message.quizQuestions);
        const practice = message.practice === true ? true : undefined;
        if (practice) requirePracticeGame(settings.gameId);
        room = { host: null, players: [], ...settings, practice, game: null, chat: [], chatId: 0, version: 0 };
      }
      if (!room) throw Error(ERROR_MESSAGE.ROOM_NOT_FOUND);
      sweep(room, now);
      const members = [...room.players, ...room.spectators ?? []];
      if (resumeToken) {
        const member = members.find(item => item.token === resumeToken);
        if (!member) throw Error(ERROR_MESSAGE.RESUME_EXPIRED);
        member.until = now + LEASE_MS;
        return room;
      }
      if (room.practice && type === MESSAGE.JOIN) throw Error(ERROR_MESSAGE.PRACTICE_PRIVATE);
      if (members.some(member => member.name === name)) throw Error(ERROR_MESSAGE.DUPLICATE_NAME);
      const member = { name, id, token, until: now + LEASE_MS };
      if (watch) {
        room.spectators ??= [];
        if (room.spectators.length >= MAX_SPECTATORS) throw Error(ERROR_MESSAGE.SPECTATORS_FULL);
        room.spectators.push(member);
        return room;
      }
      if (room.players.length >= MAX_PLAYERS) throw Error(ERROR_MESSAGE.ROOM_FULL);
      room.players.push(member);
      room.host ??= id;
      if (room.practice) startRound(room, now);
      return room;
    });
    const player = state?.players.find(player => player.token === (resumeToken || token));
    const member = player ?? state?.spectators?.find(spectator => spectator.token === (resumeToken || token));
    if (!member) throw Error(ERROR_MESSAGE.PARTICIPATION_EXPIRED);
    return { code, token: member.token, id: member.id, spectator: !player };
  }

  async function dispatch(session: RoomSession, message: IncomingMessage, renewed: number, now: number) {
    const { type } = message;
    const value = typeof message.value === 'string' ? message.value.trim() : '';
    return update(session.code, room => {
      if (!room) throw Error(ERROR_MESSAGE.ROOM_EXPIRED);
      const changed = sweep(room, now);
      const wasActive = room.game?.active === true;
      const matchesSession = (member: Pick<RoomSession, 'id' | 'token'>) =>
        member.id === session.id && member.token === session.token;
      const spectator = room.spectators?.find(matchesSession);
      const player = room.players.find(matchesSession);
      if (room.practice && (type === MESSAGE.SET_SPECTATOR || type === MESSAGE.CHAT)) {
        throw Error(ERROR_MESSAGE.PRACTICE_PRIVATE);
      }
      if (type === MESSAGE.SET_SPECTATOR) {
        if (typeof message.spectator !== 'boolean') throw Error(ERROR_MESSAGE.INVALID_SPECTATOR_ROLE);
        if (!player && !spectator) throw Error(ERROR_MESSAGE.PARTICIPATION_EXPIRED);
        if (wasActive) throw Error(ERROR_MESSAGE.SWITCH_ROLE_BETWEEN_ROUNDS);
        if (message.spectator && player) {
          room.spectators ??= [];
          if (room.spectators.length >= MAX_SPECTATORS) throw Error(ERROR_MESSAGE.SPECTATORS_FULL);
          const { ready: _ready, ...member } = player;
          room.spectators.push({ ...member, until: now + LEASE_MS });
          room.players = room.players.filter(member => member !== player);
          if (player.id === room.host) room.host = room.players[0]?.id ?? null;
        } else if (!message.spectator && spectator) {
          if (room.players.length >= MAX_PLAYERS) throw Error(ERROR_MESSAGE.ROOM_FULL);
          room.spectators = room.spectators?.filter(member => member !== spectator);
          room.players.push({ ...spectator, until: now + LEASE_MS, ready: false });
          room.host ??= spectator.id;
        }
        return room;
      }
      if (type === MESSAGE.CHAT) {
        const sender = player ?? spectator;
        if (!sender) throw Error(ERROR_MESSAGE.PARTICIPATION_EXPIRED);
        if (!value || value.length > MAX_CHAT_LENGTH || UNPRINTABLE.test(value)) throw Error(ERROR_MESSAGE.INVALID_CHAT);
        const seq = Number.isSafeInteger(message.seq) ? message.seq as number : undefined;
        if (seq === undefined || seq > (sender.chatSeq ?? 0)) {
          room.chat.push({ id: ++room.chatId, name: sender.name, value, seq });
          room.chat = room.chat.slice(-CHAT_HISTORY_LIMIT);
          sender.chatSeq = seq ?? sender.chatSeq;
        }
        sender.until = now + LEASE_MS;
        return room;
      }
      if (spectator) {
        if (type === MESSAGE.QUIT) {
          room.spectators = room.spectators?.filter(member => member !== spectator);
        } else if (type === MESSAGE.TICK) {
          if (!changed && now - renewed < RENEW_INTERVAL_MS) return null;
          spectator.until = now + LEASE_MS;
        } else {
          throw Error(ERROR_MESSAGE.SPECTATOR_READ_ONLY);
        }
        return room;
      }
      if (!player) throw Error(ERROR_MESSAGE.PARTICIPATION_EXPIRED);
      if (type === MESSAGE.TICK && !changed && now - renewed < RENEW_INTERVAL_MS) return null;
      const rules = games[room.gameId];
      if ((type === MESSAGE.START || type === MESSAGE.END || type === MESSAGE.CONFIGURE) && player.id !== room.host) throw Error(ERROR_MESSAGE.HOST_REQUIRED);
      switch (type) {
        case MESSAGE.TICK: break;
        case MESSAGE.QUIT:
          room.players = room.players.filter(item => item !== player);
          if (room.host === player.id) room.host = room.players[0]?.id ?? null;
          rules.leave(room.game, player.id, now);
          break;
        case MESSAGE.READY:
          if (player.id === room.host || room.game?.active) throw Error(ERROR_MESSAGE.READY_NOT_ALLOWED);
          if (typeof message.ready !== 'boolean') throw Error(ERROR_MESSAGE.INVALID_READY);
          player.ready = message.ready;
          break;
        case MESSAGE.START: {
          if (room.game?.active || room.players.length < (room.practice ? 1 : 2)) throw Error(ERROR_MESSAGE.NOT_ENOUGH_PLAYERS);
          if (room.players.some(item => item.id !== room.host && item.ready !== true)) {
            throw Error(ERROR_MESSAGE.PLAYERS_NOT_READY);
          }
          startRound(room, now);
          break;
        }
        case MESSAGE.CONFIGURE: {
          if (room.game?.active) throw Error(ERROR_MESSAGE.ROUND_MUST_END);
          const settings = gameSettings(message.gameId, message.mode, message.technicalWords ?? room.technicalWords,
          message.quizDifficulty ?? room.quizDifficulty, message.topicsDifficulty ?? room.topicsDifficulty,
          message.questionLimit ?? message.quizQuestions ?? room.questionLimit ?? room.quizQuestions);
          if (room.practice) requirePracticeGame(settings.gameId);
          if (settings.gameId !== room.gameId || settings.mode !== room.mode ||
              settings.technicalWords !== (room.technicalWords === true) ||
              settings.quizDifficulty !== (room.quizDifficulty ?? DIFFICULTY.NORMAL) ||
              settings.topicsDifficulty !== (room.topicsDifficulty ?? DIFFICULTY.NORMAL) ||
              settings.questionLimit !== effectiveQuestionLimit(room.questionLimit ?? room.quizQuestions)) {
            Object.assign(room, settings, { game: null, practiceResult: undefined });
            for (const item of room.players) item.ready = false;
          }
          break;
        }
        case MESSAGE.END:
          if (!room.game?.active) throw Error(ERROR_MESSAGE.NO_ACTIVE_ROUND);
          rules.end(room.game);
          if (room.practice && room.game.simultaneous && !room.game.falling && !room.game.installing && room.game.total === null) recordPracticeResult(room, now);
          break;
        case MESSAGE.WORD:
        case MESSAGE.PASS:
          // These rounds keep moving on their own, so that alone must not void what a player just typed.
          if (changed && !room.game?.falling && !room.game?.installing) throw Error(ERROR_MESSAGE.TURN_CHANGED);
          rules.submit(room.game, player.id, type, value, now, typeof message.round === 'number' ? message.round : undefined);
          if (room.practice && room.game?.simultaneous) {
            const { game } = room;
            const answer = game.falling || game.installing ? value : game.reveal?.player === player.id ? game.reveal.answer : '';
            room.practiceCharacters = (room.practiceCharacters ?? 0) + [...answer].length;
            if (answer) recordPracticeResult(room, now);
          }
          break;
        case MESSAGE.PROGRESS:
          if (!rules.progress?.(room.game, player.id, message.line, message.typed, message.typo) && !changed) return null;
          break;
        default: throw Error(ERROR_MESSAGE.UNKNOWN_COMMAND);
      }
      recordWin(room, wasActive);
      if (type !== MESSAGE.QUIT) player.until = now + LEASE_MS;
      return room;
    });
  }

  return { snapshot, join, dispatch, read: code => update(code, () => null) };
}
