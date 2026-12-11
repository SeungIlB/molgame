import type {
  AnswerAction, GameOptions, Player, RoomMode, ScoreRound, Snapshot, TurnRound, VisibleRound,
} from '../shared/protocol.d.ts';

export interface RaceRound extends ScoreRound {
  deck: number[];
}

export type GameRound = TurnRound | RaceRound;

interface Participant extends Omit<Player, 'ready'> {
  token: string;
  until: number;
  ready?: boolean;
}

export interface Room extends Omit<Snapshot, 'type' | 'game' | 'players'> {
  players: Participant[];
  previousQuizDeck?: number[];
  previousTopicPrompt?: string;
  game: GameRound | null;
}

export interface GameRules<G extends GameRound = GameRound, M extends RoomMode = RoomMode> {
  race?: boolean;
  allowedInitials?(word: string): string[];
  start(mode: M, players: string[], now: number, options?: GameOptions & { previousDeck?: readonly number[]; previousPrompt?: string }): G;
  tick(game: G | null, now: number): void;
  leave(game: G | null, id: string, now: number): void;
  end(game: G): void;
  submit(game: G | null, id: string, action: AnswerAction, value: string, now: number, round?: number): void;
  view?(game: G | null): VisibleRound | null;
}

export interface RoomSession {
  code: string;
  token: string;
  id: string;
}

export interface IncomingMessage {
  type: string;
  [field: string]: unknown;
}
