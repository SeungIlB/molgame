import type { GAME_ID, MESSAGE, DIFFICULTY, QUESTION_LIMITS, ROOM_MODE } from './constants.ts';
export type GameId = typeof GAME_ID[keyof typeof GAME_ID];
export type TurnMode = Exclude<RoomMode, typeof ROOM_MODE.RACE>;
export type RoomMode = typeof ROOM_MODE[keyof typeof ROOM_MODE];
export type AnswerAction = typeof MESSAGE.WORD | typeof MESSAGE.PASS;

export type GameDifficulty = typeof DIFFICULTY[keyof typeof DIFFICULTY];
export type QuestionLimit = typeof QUESTION_LIMITS[number];

export interface GameOptions {
  questionLimit?: QuestionLimit;
  quizDifficulty?: GameDifficulty;
  quizQuestions?: number;
  topicsDifficulty?: GameDifficulty;
  technicalWords?: boolean;
}

export interface BaseRound {
  active: boolean;
  order: string[];
  words: string[];
  deadline: number | null;
  winner: string | null;
}

export interface TurnRound extends BaseRound {
  simultaneous?: false;
  falling?: false;
  installing?: false;
  mode: TurnMode;
  turn: number;
  prompt?: string;
  survivalSeconds?: number;
  technicalWords?: boolean;
  endingWord?: string;
  initials?: string[];
}

export interface Reveal {
  number: number;
  answer: string;
  player: string | null;
}

export interface ScoreRound extends BaseRound {
  simultaneous: true;
  falling?: false;
  installing?: false;
  round: number;
  total: number | null;
  scores: Record<string, number>;
  reveal: Reveal | null;
}

export type ScoreView = ScoreRound & { prompt: string };

export interface RainDrop {
  id: number;
  word: string;
  /** Horizontal position, from 0 (left edge) to 100 (right edge). */
  x: number;
  /** Server times at which the word appears and reaches the floor. */
  at: number;
  lands: number;
}

/** `order` holds the players still alive; the records also keep eliminated players. */
export interface RainView extends BaseRound {
  simultaneous: true;
  falling: true;
  installing?: false;
  level: number;
  drops: RainDrop[];
  cleared: Record<string, number[]>;
  lives: Record<string, number>;
  scores: Record<string, number>;
}

export interface InstallProgress {
  /** Lines finished so far, and characters typed correctly on the current one. */
  line: number;
  typed: number;
  typo: boolean;
  place?: number;
  finishedAt?: number;
}

/** A typing race drawn as a package install: every player is one progress bar. */
export interface InstallView extends BaseRound {
  simultaneous: true;
  falling?: false;
  installing: true;
  lines: string[];
  startsAt: number;
  progress: Record<string, InstallProgress>;
}

export type VisibleRound = TurnRound | ScoreView | RainView | InstallView;

export interface Player {
  id: string;
  name: string;
  ready: boolean;
  wins?: number;
}

export interface ChatMessage {
  id: number;
  name: string;
  value: string;
  /** The sender's own number for the message, which tells a resent one apart from a new one. */
  seq?: number;
}

export interface Snapshot {
  questionLimit?: QuestionLimit;
  type: typeof MESSAGE.STATE;
  gameId: GameId;
  game: VisibleRound | null;
  host: string | null;
  mode: RoomMode;
  players: Player[];
  spectatorCount?: number;
  chat: ChatMessage[];
  chatId: number;
  version: number;
  serverTime: number;
  quizDifficulty?: GameDifficulty;
  quizQuestions?: number;
  topicsDifficulty?: GameDifficulty;
  technicalWords?: boolean;
  practice?: true;
  practiceResult?: { correct: number; total: number; charactersPerMinute?: number };
}

export interface Joined {
  type: typeof MESSAGE.JOINED;
  code: string;
  token: string;
  id: string;
  spectator?: boolean;
}

export interface ResumeSession {
  name: string;
  code: string;
  token: string;
}

export type ServerMessage = Snapshot | Joined | { type: typeof MESSAGE.ERROR; message: string } |
  { type: typeof MESSAGE.WORD_REPORT_RESULT; ok: boolean; message: string; draftUrl?: string } |
  { type: typeof MESSAGE.CHAT_RESULT; seq: number; ok: true } |
  { type: typeof MESSAGE.CHAT_RESULT; seq: number; ok: false; message: string };

export interface GameSelection extends GameOptions {
  gameId: GameId;
  mode: TurnMode;
}

export type JoinRequest =
  | ({ type: typeof MESSAGE.CREATE; name: string; practice?: true } & Partial<GameSelection>)
  | { type: typeof MESSAGE.JOIN; name: string; code: string; token?: string; spectator?: boolean };

export type RoomCommand =
  | { type: typeof MESSAGE.TICK | typeof MESSAGE.QUIT | typeof MESSAGE.START | typeof MESSAGE.END | typeof MESSAGE.PASS }
  | { type: typeof MESSAGE.READY; ready: boolean }
  | { type: typeof MESSAGE.SET_SPECTATOR; spectator: boolean }
  | { type: typeof MESSAGE.CHAT; value: string; seq?: number }
  | { type: typeof MESSAGE.REPORT_WORD; value: string; gameId: GameId; topic?: string }
  | { type: typeof MESSAGE.WORD; value: string; round?: number }
  | { type: typeof MESSAGE.PROGRESS; line: number; typed: number; typo: boolean }
  | ({ type: typeof MESSAGE.CONFIGURE; gameId: GameId } & Partial<GameSelection>);

export type ClientMessage = JoinRequest | RoomCommand;
