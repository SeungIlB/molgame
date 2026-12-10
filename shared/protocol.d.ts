export type GameId = 'wordchain' | 'hunmin' | 'typing' | 'quiz' | 'topics';
export type TurnMode = 'friendly' | 'timed' | 'survival';
export type RoomMode = TurnMode | 'race';
export type AnswerAction = 'word' | 'pass';

export interface GameOptions {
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
}

export interface ChatMessage {
  id: number;
  name: string;
  value: string;
}

export interface Snapshot {
  type: 'state';
  gameId: GameId;
  game: VisibleRound | null;
  host: string | null;
  mode: RoomMode;
  players: Player[];
  chat: ChatMessage[];
  chatId: number;
  version: number;
  technicalWords?: boolean;
}

export interface Joined {
  type: 'joined';
  code: string;
  token: string;
  id: string;
}

export interface ResumeSession {
  name: string;
  code: string;
  token: string;
}

export type ServerMessage = Snapshot | Joined | { type: 'error'; message: string };

export interface GameSelection extends GameOptions {
  gameId: GameId;
  mode: TurnMode;
}

export type JoinRequest =
  | ({ type: 'create'; name: string } & Partial<GameSelection>)
  | { type: 'join'; name: string; code: string; token?: string };

export type RoomCommand =
  | { type: 'tick' | 'quit' | 'start' | 'end' | 'pass' }
  | { type: 'ready'; ready: boolean }
  | { type: 'chat'; value: string }
  | { type: 'word'; value: string; round?: number }
  | ({ type: 'configure'; gameId: GameId } & Partial<GameSelection>);

export type ClientMessage = JoinRequest | RoomCommand;
