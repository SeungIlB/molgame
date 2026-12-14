export const GAME_ID = {
  WORDCHAIN: 'wordchain',
  HUNMIN: 'hunmin',
  TYPING: 'typing',
  QUIZ: 'quiz',
  TOPICS: 'topics',
  RAIN: 'rain',
  INSTALL: 'install',
} as const;

export const ROOM_MODE = {
  FRIENDLY: 'friendly',
  TIMED: 'timed',
  SURVIVAL: 'survival',
  RACE: 'race',
} as const;

export const MESSAGE = {
  CREATE: 'create',
  JOIN: 'join',
  TICK: 'tick',
  QUIT: 'quit',
  START: 'start',
  END: 'end',
  PASS: 'pass',
  READY: 'ready',
  CHAT: 'chat',
  WORD: 'word',
  PROGRESS: 'progress',
  CONFIGURE: 'configure',
  STATE: 'state',
  JOINED: 'joined',
  ERROR: 'error',
  REPORT_WORD: 'reportWord',
  WORD_REPORT_RESULT: 'wordReportResult',
  CHAT_RESULT: 'chatResult',
  SET_SPECTATOR: 'setSpectator',
} as const;

export const MAX_REPORT_WORD_LENGTH = 40;

export const GAME_PATH = '/api/game';
export const PRODUCTION_ORIGIN = 'https://molgame.vercel.app';
export const SECURE_SOCKET_PROTOCOL = 'wss:';
export const LOCAL_SOCKET_PROTOCOL = 'ws:';
export const INVITE_CODE = /^[A-F0-9]{12}$/;
export const RESUME_TOKEN = /^[a-f0-9]{64}$/;
export const SESSION_REPLACED = 4001;
export const MAX_PLAYERS = 8;
export const MAX_SPECTATORS = 16;
export const PRACTICE_GAMES = [GAME_ID.QUIZ, GAME_ID.TYPING, GAME_ID.RAIN, GAME_ID.INSTALL] as const;
// Each quiz difficulty has 20 questions, so a longer round would have to repeat itself.
export const QUIZ_QUESTION_COUNTS = [5, 10, 15, 20] as const;
export const DEFAULT_QUESTION_COUNT = 5;
export const RAIN_LIVES = 5;
// A word still counts for this long after it reaches the floor, to absorb network delay.
export const RAIN_GRACE_MS = 500;
export const MAX_CHAT_LENGTH = 240;
export const MAX_NAME_LENGTH = 20;
export const LEASE_MS = 60_000;
export const RENEW_INTERVAL_MS = 20_000;
export const HANDSHAKE_MS = 8_000;
export const RECONNECT_WINDOW_MS = 55_000;
// The host cuts every connection after about 300 seconds and already ignores it for the last few,
// so the browser moves to a new one earlier: between rounds if it can, otherwise during one.
export const REFRESH_IDLE_MS = 200_000;
export const REFRESH_ACTIVE_MS = 280_000;
export const NORMALIZATION = 'NFC';

export const DIFFICULTY = { EASY: 'easy', NORMAL: 'normal', HARD: 'hard' } as const;
