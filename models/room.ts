import type {
  AnswerAction, GameOptions, InstallView, Player, RainView, RoomMode, ScoreRound, Snapshot, TurnRound, VisibleRound,
} from '../shared/protocol.d.ts';

export interface RaceRound extends ScoreRound {
  deck: number[];
  cycle?: { first: number; step: number; size: number; quizDifficulty?: GameOptions['quizDifficulty'] };
}

export interface RainRound extends RainView {
  progress: number;
  nextAt: number;
  nextId: number;
}

export type GameRound = TurnRound | RaceRound | RainRound | InstallView;

interface RoomMember extends Pick<Player, 'wins'> {
  id: string;
  name: string;
  token: string;
  until: number;
  chatSeq?: number;
}

interface Participant extends RoomMember {
  ready?: boolean;
}

export interface Room extends Omit<Snapshot, 'type' | 'game' | 'players' | 'spectatorCount' | 'serverTime'> {
  players: Participant[];
  spectators?: RoomMember[];
  previousQuizDeck?: number[];
  previousTopicPrompt?: string;
  practiceStartedAt?: number;
  practiceCharacters?: number;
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
  /** Returns whether anything changed, so idle updates are not stored. */
  progress?(game: G | null, id: string, line: unknown, typed: unknown, typo: unknown): boolean;
  view?(game: G | null): VisibleRound | null;
}

export interface RoomSession {
  code: string;
  token: string;
  id: string;
  spectator?: boolean;
}

export interface IncomingMessage {
  type: string;
  [field: string]: unknown;
}
