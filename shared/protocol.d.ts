import type { GAME_ID, MESSAGE, DIFFICULTY, ROOM_MODE } from './constants.ts';
export type GameId = typeof GAME_ID[keyof typeof GAME_ID];
export type TurnMode = Exclude<RoomMode, typeof ROOM_MODE.RACE>;
export type RoomMode = typeof ROOM_MODE[keyof typeof ROOM_MODE];
export type AnswerAction = typeof MESSAGE.WORD | typeof MESSAGE.PASS;

export type GameDifficulty = typeof DIFFICULTY[keyof typeof DIFFICULTY];

export interface GameOptions {
  quizDifficulty?: GameDifficulty;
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
  round: number;
  total: number;
  scores: Record<string, number>;
  reveal: Reveal | null;
}

export type ScoreView = ScoreRound & { prompt: string };
export type VisibleRound = TurnRound | ScoreView;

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
}

export interface Snapshot {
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
  quizDifficulty?: GameDifficulty;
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
  { type: typeof MESSAGE.WORD_REPORT_RESULT; ok: boolean; message: string; draftUrl?: string };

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
  | { type: typeof MESSAGE.CHAT; value: string }
  | { type: typeof MESSAGE.REPORT_WORD; value: string; gameId: GameId; topic?: string }
  | { type: typeof MESSAGE.WORD; value: string; round?: number }
  | ({ type: typeof MESSAGE.CONFIGURE; gameId: GameId } & Partial<GameSelection>);

export type ClientMessage = JoinRequest | RoomCommand;
