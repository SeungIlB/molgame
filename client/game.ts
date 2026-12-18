import { TEXT } from './text.ts';
import { createRainField } from './rain.ts';
import { createInstallScreen, installPercent, installResult, installSpeed } from './install.ts';
import { createServerClock } from './server-clock.ts';
import { createChatOutbox } from './chat-outbox.ts';
import { DEFAULT_QUESTION_LIMIT, GAME_ID, GAME_PATH, HANDSHAKE_MS, INVITE_CODE, LOCAL_SOCKET_PROTOCOL, MAX_CHAT_LENGTH, MAX_NAME_LENGTH, MAX_PLAYERS, MESSAGE, DIFFICULTY, PRACTICE_GAMES, QUESTION_LIMITS, RECONNECT_WINDOW_MS, REFRESH_ACTIVE_MS, REFRESH_IDLE_MS, RESUME_TOKEN, ROOM_MODE, SECURE_SOCKET_PROTOCOL, SESSION_REPLACED, UNLIMITED_QUESTIONS } from '../shared/constants.ts';
import type {
  GameId, Joined, JoinRequest, GameDifficulty, ResumeSession, RoomCommand, ServerMessage, Snapshot, TurnMode,
} from '../shared/protocol.d.ts';

type TabName = 'room' | 'system';
type MessageTone = 'chat' | 'system' | 'error';
type LogId = 'gameLog' | 'systemLog' | 'chatLog';
type Elements = Record<'name' | 'word' | 'chat' | 'reportValue' | 'roomTechnicalWords', HTMLInputElement>
  & Record<'roomMode' | 'roomGameType' | 'roomGameDifficulty' | 'roomQuestionLimit' | 'screenTheme', HTMLSelectElement>
  & Record<'lobbyForm' | 'roomSettings' | 'chatForm' | 'wordForm' | 'reportForm', HTMLFormElement>
  & Record<'join' | 'watch' | 'create' | 'practiceQuiz' | 'practiceTyping' | 'practiceRain' | 'practiceInstall' | 'applySettings' | 'start' | 'pass' | 'end' | 'submitWord' | 'ready' |
    'miniWindow' | 'restoreWindow' | 'leave' | 'copy' | 'roomTab' | 'systemTab' | 'reportWord' | 'sendReport' | 'switchRole', HTMLButtonElement>
  & Record<LogId | 'app' | 'lobby' | 'shell' | 'status' | 'notice' | 'roomCode' | 'playerCount' | 'spectatorCount' |
    'modeLabel' | 'players' | 'readyStatus' | 'turn' | 'hint' | 'scores' | 'clock' | 'miniNotice' |
    'miniHelp' | 'difficultyOption' | 'questionLimitOption' | 'roomPanel' | 'chatTabs' | 'practiceChoices' |
    'practiceResult' | 'inviteHeading' | 'roomRoster' | 'roomChat' | 'rainField' | 'installField' | 'appTitle' | 'roundProgress', HTMLElement>
  & Record<'reportDraft', HTMLAnchorElement>;

type DocumentPictureInPicture = {
  readonly window: Window | null;
  requestWindow(options: { width: number; height: number; disallowReturnToOpener: boolean }): Promise<Window>;
};

let uiDocument = document;
function $<K extends keyof Elements>(id: K): Elements[K] {
  const element = uiDocument.getElementById(id);
  if (!element) throw Error('Missing page element: ' + id);
  return element as Elements[K];
}
const lobby = $('lobby');
const shell = $('shell');
const inviteParam = new URL(location.href).searchParams.get('room')?.toUpperCase();
let invite = inviteParam && INVITE_CODE.test(inviteParam) ? inviteParam : undefined;
const resumeKey = 'molgame:room-session';
const roomGameType = $('roomGameType');
const roomMode = $('roomMode');
const roomGameDifficulty = $('roomGameDifficulty');
const roomQuestionLimit = $('roomQuestionLimit');
const questionLimitLabel = (limit: (typeof QUESTION_LIMITS)[number]) =>
  limit === UNLIMITED_QUESTIONS ? TEXT.UNLIMITED : limit + TEXT.QUESTION_COUNT_SUFFIX;
for (const limit of QUESTION_LIMITS) roomQuestionLimit.add(new Option(questionLimitLabel(limit), String(limit)));
const previousQuizLimit = (value: number | undefined) => QUESTION_LIMITS.find(limit => limit === value) ?? DEFAULT_QUESTION_LIMIT;
const hasQuestionLimit = (gameId: string) => gameId === GAME_ID.QUIZ || gameId === GAME_ID.TYPING;
const clock = createServerClock();
const rain = createRainField($('rainField'), clock, () => send({ type: MESSAGE.TICK }));
const install = createInstallScreen($('installField'), $('word'), clock, send);
const chatOutbox = createChatOutbox(send);
/** Own messages are shown at once, below everything that is already confirmed. */
const waitingChat = new Map<number, HTMLElement>();
function updateLobby() {
  $('create').hidden = !!invite;
  $('join').hidden = !invite;
  $('watch').hidden = !invite;
  $('practiceChoices').hidden = !!invite;
}
updateLobby();
function setLobbyBusy(busy: boolean) {
  for (const id of ['join', 'watch', 'create', 'practiceQuiz', 'practiceTyping', 'practiceRain', 'practiceInstall'] as const) $(id).disabled = busy;
}
let socket: WebSocket | null = null;
let session: Joined | null = null;
let request: JoinRequest | null = null;
let state: Snapshot | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let reconnectSince: number | undefined;
let connectedAt = 0;
let lastChat = 0;
let lastGame = '';
let lastRoster = '';
let activeTab: TabName = 'room';
let unread = 0;
let tickCount = 0;

function readResume(): ResumeSession | null {
  const matchesRoom = (saved: unknown): saved is ResumeSession => !!invite && !!saved &&
    typeof saved === 'object' && 'code' in saved && saved.code === invite &&
    'name' in saved && typeof saved.name === 'string' && 'token' in saved &&
    typeof saved.token === 'string' && RESUME_TOKEN.test(saved.token);
  const entry: unknown = history.state?.molgameSession;
  if (matchesRoom(entry)) return entry;
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(resumeKey) ?? 'null');
    if (matchesRoom(saved)) return saved;
  } catch {
    // Tab storage can be unavailable in some browser configurations.
  }
  return null;
}

function writeResume(record: ResumeSession | null) {
  const url = new URL(location.href);
  if (record) url.searchParams.set('room', record.code);
  try {
    history.replaceState(record ? { molgameSession: record } : null, '', url);
  } catch {
    // A tab-storage copy can still be available when history writes are blocked.
  }
  try {
    if (record) sessionStorage.setItem(resumeKey, JSON.stringify(record));
    else sessionStorage.removeItem(resumeKey);
  } catch {
    // An open connection can still work without tab storage.
  }
}

// Only the reader's own scrolling stops a log from following its newest line. Measuring when a line
// arrives is not enough, because a log that was hidden or resized is also away from its end.
const following: Record<LogId, boolean> = { gameLog: true, systemLog: true, chatLog: true };
const logIds = ['gameLog', 'systemLog', 'chatLog'] as const;
function followLogs() {
  for (const id of logIds) if (following[id]) $(id).scrollTop = $(id).scrollHeight;
}
function updateRoomTab() {
  $('roomTab').textContent = unread ? TEXT.UNREAD_CHAT_PREFIX + unread + ')' : TEXT.ROOM_CHAT;
}
for (const id of logIds) {
  const log = $(id);
  log.addEventListener('scroll', () => {
    if (!log.clientHeight) return;
    following[id] = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    if (id !== 'chatLog' || !following[id] || !unread) return;
    unread = 0;
    updateRoomTab();
  });
}
window.addEventListener('resize', followLogs);

const themeSelect = $('screenTheme');
const themeKey = 'molgame:screen-theme';
try {
  themeSelect.value = localStorage.getItem(themeKey) === 'claude' ? 'claude' : 'codex';
} catch {
  // The theme can still be changed when persistent storage is unavailable.
}
document.documentElement.dataset.screenTheme = themeSelect.value;
themeSelect.onchange = () => {
  document.documentElement.dataset.screenTheme = themeSelect.value;
  uiDocument.documentElement.dataset.screenTheme = themeSelect.value;
  try {
    localStorage.setItem(themeKey, themeSelect.value);
  } catch {
    // The applied theme stays active in this tab.
  }
  followLogs();
};

function append(id: LogId, value: string, tone: MessageTone, submitted = '', typingPrompt = false, before: Node | null = null) {
  const log = $(id);
  const line = document.createElement('p');
  line.className = 'message-' + tone;
  line.textContent = value;
  if (typingPrompt) line.dataset.typingPrompt = '';
  if (submitted) {
    const answer = document.createElement('span');
    answer.className = 'message-chat';
    answer.textContent = submitted;
    line.append(answer);
  }
  log.insertBefore(line, before);
  if (log.children.length > 100) log.firstElementChild?.remove();
  if (following[id]) log.scrollTop = log.scrollHeight;
  return line;
}
function clearWaitingChat() {
  chatOutbox.clear();
  for (const line of waitingChat.values()) line.remove();
  waitingChat.clear();
}
function settleChat(seq: number | undefined) {
  const value = chatOutbox.settle(seq);
  if (seq === undefined || value === null) return null;
  const line = waitingChat.get(seq);
  waitingChat.delete(seq);
  line?.classList.remove('waiting');
  return { value, line };
}
function system(text: string, tone: MessageTone = 'system', submitted = '', typingPrompt = false) {
  append('gameLog', '› ' + text, tone, submitted, typingPrompt);
  append('systemLog', text, tone, submitted);
}
function send(message: RoomCommand) {
  if (socket?.readyState !== WebSocket.OPEN || (session && reconnectSince)) return false;
  socket.send(JSON.stringify(message));
  return true;
}
function action(message: RoomCommand) {
  if (!send(message)) system(TEXT.RESTORING_CONNECTION, 'error');
}
function setReportForm(open: boolean) {
  $('reportForm').hidden = !open;
  $('reportWord').setAttribute('aria-expanded', String(open));
  if (!open) $('reportDraft').hidden = true;
}

function reportTopic(snapshot: Snapshot | null | undefined) {
  return snapshot?.game && !snapshot.game.simultaneous ? snapshot.game.prompt : undefined;
}

function disconnect(text: string) {
  clearTimeout(retry);
  if (session || request?.type === MESSAGE.JOIN && request.token) writeResume(null);
  request = session = state = null;
  reconnectSince = undefined;
  const old = socket;
  socket = null;
  old?.close();
  rain.clear();
  install.clear();
  clearWaitingChat();
  setTitle(false);
  setReportForm(false);
  $('reportValue').value = '';
  $('sendReport').disabled = false;
  $('status').textContent = TEXT.WAITING_FOR_CONNECTION;
  shell.hidden = true;
  lobby.hidden = false;
  $('notice').textContent = text;
  setLobbyBusy(false);
}
function reconnect() {
  // The host closes long-lived connections every few minutes, so the first attempt should not wait.
  const delay = reconnectSince ? 2000 : 0;
  reconnectSince ??= Date.now();
  if (Date.now() - reconnectSince >= RECONNECT_WINDOW_MS) return disconnect(TEXT.RECONNECT_EXPIRED);
  $('status').textContent = TEXT.RECONNECTING;
  retry = setTimeout(connect, delay);
}
function connect() {
  const entry = request;
  if (!entry) return;
  const url = new URL(GAME_PATH, location.href);
  url.protocol = location.protocol === 'https:' ? SECURE_SOCKET_PROTOCOL : LOCAL_SOCKET_PROTOCOL;
  const ws = socket = new WebSocket(url);
  const handshake = setTimeout(() => ws.close(), HANDSHAKE_MS);
  ws.onopen = () => {
    connectedAt = Date.now();
    const body: JoinRequest = session ? { type: MESSAGE.JOIN, name: entry.name, code: session.code, token: session.token } : entry;
    ws.send(JSON.stringify(body));
  };
  ws.onclose = ({ code }) => {
    clearTimeout(handshake);
    if (socket !== ws) return;
    $('sendReport').disabled = false;
    if (code === SESSION_REPLACED) return disconnect(TEXT.SESSION_REPLACED);
    if (!session && !(entry.type === MESSAGE.JOIN && entry.token)) return disconnect(TEXT.CONNECTION_FAILED);
    reconnect();
  };
  ws.onmessage = event => {
    if (socket !== ws) return;
    const message: ServerMessage = JSON.parse(event.data);
    if (message.type === MESSAGE.WORD_REPORT_RESULT) {
      $('sendReport').disabled = false;
      if (message.ok && message.draftUrl && !$('reportForm').hidden) {
        const link = $('reportDraft');
        link.href = message.draftUrl;
        link.hidden = false;
      } else if (message.ok) {
        setReportForm(false);
        $('reportValue').value = '';
      }
      system(message.message, message.ok ? 'system' : 'error');
      return;
    }
    if (message.type === MESSAGE.CHAT_RESULT) {
      const settled = settleChat(message.seq);
      if (!settled || message.ok) return;
      settled.line?.remove();
      if (!$('chat').value) $('chat').value = settled.value;
      system(message.message, 'error');
      return;
    }
    if (message.type === MESSAGE.ERROR) {
      rain.forgetPending();
      install.refused();
      if (!session || reconnectSince) disconnect(message.message);
      else system(message.message, 'error');
      return;
    }
    if (message.type === MESSAGE.JOINED) {
      clearTimeout(handshake);
      const first = !session;
      rain.forgetPending();
      install.reconnected();
      clock.reset();
      session = message;
      writeResume({ code: session.code, token: session.token, name: entry.name });
      reconnectSince = undefined;
      chatOutbox.reconnected();
      $('status').textContent = session.spectator ? TEXT.WATCHING : TEXT.CONNECTED;
      if (!first) return;
      lobby.hidden = true;
      shell.hidden = false;
      $('roomCode').textContent = session.code;
      for (const id of ['gameLog', 'chatLog', 'systemLog'] as const) $(id).replaceChildren();
      lastChat = 0;
      lastGame = lastRoster = '';
      unread = 0;
      selectTab('room');
      system(entry.name + (entry.type === MESSAGE.JOIN && entry.token ? TEXT.REJOINED_SUFFIX : TEXT.JOINED_SUFFIX));
      if (!session.spectator) $('word').focus();
      return;
    }
    if (message.type === MESSAGE.STATE && session) {
      session.spectator = !message.players.some(player => player.id === session?.id);
      render(message, session.id, session.spectator);
    }
  };
}
function setTitle(disguised: boolean) {
  const title = disguised ? TEXT.INSTALL_TITLE : TEXT.APP_TITLE;
  if (document.title === title) return;
  document.title = uiDocument.title = $('appTitle').textContent = title;
}
function render(message: Snapshot, participantId: string, watching: boolean) {
  const previous = state;
  state = message;
  const typing = message.gameId === GAME_ID.TYPING;
  const { players, game, chat, host, mode, gameId } = message;
  const practice = message.practice === true;
  const falling = game?.falling && game.active ? game : null;
  const installing = game?.installing && game.active ? game : null;
  const questions = game?.simultaneous && !game.falling && !game.installing ? game : null;
  const ownInstall = installing?.progress[participantId];
  const playing = falling?.order.includes(participantId) === true || !!ownInstall && !ownInstall.place;
  shell.classList.toggle('practice', practice);
  shell.classList.toggle('live', !!(falling ?? installing));
  shell.classList.toggle('playing', playing);
  shell.classList.toggle('installing', !!installing);
  setTitle(!!installing);
  $('rainField').hidden = !falling;
  $('installField').hidden = !installing;
  $('gameLog').hidden = !!(falling ?? installing);
  clock.sync(message.serverTime);
  for (const id of ['inviteHeading', 'roomCode', 'copy', 'switchRole', 'roomRoster', 'roomChat'] as const) {
    $(id).hidden = practice;
  }
  for (const option of roomGameType.options) {
    option.hidden = practice && !PRACTICE_GAMES.some(game => game === option.value);
    option.disabled = option.hidden === true;
  }
  $('status').textContent = watching ? TEXT.WATCHING : TEXT.CONNECTED;
  $('switchRole').textContent = watching ? TEXT.PLAY : TEXT.WATCH;
  $('switchRole').disabled = game?.active === true;
  $('switchRole').title = game?.active ? TEXT.SWITCH_ROLE_BETWEEN_ROUNDS : '';
  const topic = reportTopic(message);
  const canReport = !watching && (gameId === GAME_ID.WORDCHAIN || !!topic && (gameId === GAME_ID.TOPICS || gameId === GAME_ID.HUNMIN));
  $('reportWord').hidden = !canReport;
  if (!canReport || previous?.gameId !== gameId || reportTopic(previous) !== topic) {
    setReportForm(false);
    $('reportValue').value = '';
  }
  const technicalWords = message.technicalWords === true;
  const quiz = gameId === GAME_ID.QUIZ;
  const difficulty = (quiz ? message.quizDifficulty : message.topicsDifficulty) ?? DIFFICULTY.NORMAL;
  const hasDifficulty = quiz || gameId === GAME_ID.TOPICS;
  const name = (id: string | null) => players.find(p => p.id === id)?.name ?? TEXT.FORMER_PLAYER;
  const count = players.length;
  $('playerCount').textContent = count + '/' + MAX_PLAYERS;
  const spectators = message.spectatorCount ?? 0;
  $('spectatorCount').hidden = !spectators;
  $('spectatorCount').textContent = TEXT.SPECTATORS_PREFIX + spectators + TEXT.PEOPLE_SUFFIX;
  const label = Array.from(roomGameType.options).find(option => option.value === gameId)?.textContent ?? gameId;
  const questionLimit = message.questionLimit ?? previousQuizLimit(message.quizQuestions);
  const modeLabel = practice ? TEXT.PRACTICE_MODE : gameId === GAME_ID.RAIN ? TEXT.RAIN_MODE : gameId === GAME_ID.INSTALL ? TEXT.INSTALL_MODE : mode === ROOM_MODE.RACE ? '' :
    Array.from(roomMode.options).find(option => option.value === mode)?.textContent ?? mode;
  $('systemTab').textContent = label;
  const difficultyLabel = hasDifficulty ? Array.from(roomGameDifficulty.options).find(option => option.value === difficulty)?.textContent : null;
  const settingsLabel = label + (modeLabel ? ' · ' + modeLabel : '') +
    (hasQuestionLimit(gameId) ? ' · ' + questionLimitLabel(questionLimit) : '') +
    (difficultyLabel ? ' · ' + difficultyLabel : '') +
    (technicalWords ? TEXT.SPECIALIST_WORDS_SUFFIX : '');
  $('modeLabel').textContent = settingsLabel;
  const settingsChanged = previous && (previous.gameId !== gameId || previous.mode !== mode ||
    (previous.technicalWords === true) !== technicalWords ||
    (previous.questionLimit ?? previousQuizLimit(previous.quizQuestions)) !== questionLimit ||
    hasDifficulty && ((quiz ? previous.quizDifficulty : previous.topicsDifficulty) ?? DIFFICULTY.NORMAL) !== difficulty);
  if (settingsChanged) system(TEXT.SETTINGS_CHANGED_PREFIX + settingsLabel);
  if (!previous || settingsChanged || previous.host !== host || !!previous.game?.active !== !!game?.active) {
    roomGameType.value = gameId;
    roomMode.value = mode === ROOM_MODE.RACE ? ROOM_MODE.TIMED : mode;
    $('roomTechnicalWords').checked = technicalWords;
    roomGameDifficulty.value = difficulty;
    roomQuestionLimit.value = String(questionLimit);
  }
  $('roomSettings').hidden = host !== participantId;
  updateRoomSettings();
  const current = game?.active && !game.simultaneous ? game.order[game.turn] : null;
  const roster = JSON.stringify([players, host, current, !!game?.active]);
  if (roster !== lastRoster) {
    if (lastRoster && previous) {
      for (const player of players.filter(p => !previous.players.some(old => old.id === p.id))) system(player.name + TEXT.PLAYER_JOINED_SUFFIX);
      for (const player of previous.players.filter(p => !players.some(current => current.id === p.id))) system(player.name + TEXT.PLAYER_LEFT_SUFFIX);
    }
    lastRoster = roster;
    $('players').replaceChildren(...players.map(player => {
      const item = document.createElement('li');
      item.textContent = player.name + (player.id === host ? TEXT.HOST_SUFFIX : game?.active ? '' : player.ready ? TEXT.READY_SUFFIX : TEXT.WAITING_SUFFIX);
      const wins = document.createElement('small');
      wins.className = 'muted';
      wins.textContent = ' · ' + (player.wins ?? 0) + TEXT.WINS_SUFFIX;
      item.append(wins);
      if (player.id === current) item.className = 'current';
      return item;
    }));
  }
  for (const item of chat) {
    if (item.id <= lastChat) continue;
    if (item.name === request?.name && settleChat(item.seq)) continue;
    append('chatLog', item.name + '  ' + item.value, 'chat', '', false, waitingChat.values().next().value);
    if (activeTab !== 'room' || !following.chatLog) unread++;
  }
  lastChat = chat.at(-1)?.id ?? lastChat;
  updateRoomTab();
  const changed = JSON.stringify(game);
  const lastGameState = previous?.game;
  const previousRace = lastGameState?.simultaneous && !lastGameState.falling && !lastGameState.installing ? lastGameState : null;
  if (changed !== lastGame) {
    lastGame = changed;
    if (game) {
      if (game.falling) {
        if (game.active && !lastGameState?.active) {
          system(TEXT.RAIN_STARTED);
          if (playing) $('word').focus();
        }
        const before = lastGameState?.falling && lastGameState.active ? lastGameState.order : [];
        for (const id of before) if (game.lives[id] === 0) system(name(id) + TEXT.RAIN_OUT_SUFFIX);
      } else if (game.installing) {
        if (game.active && !lastGameState?.active) {
          system(TEXT.INSTALL_STARTED);
          if (playing) $('word').focus();
        }
        const before = lastGameState?.installing ? lastGameState : null;
        for (const id of game.order.filter(id => game.progress[id].place && !before?.progress[id]?.place)
          .sort((a, b) => (game.progress[a].place ?? 0) - (game.progress[b].place ?? 0))) {
          system(installResult(game, id) + ' · ' + name(id) + ' · ' + installSpeed(game, id, 0) + TEXT.INSTALL_SPEED_SUFFIX);
        }
      } else if (game.active && !lastGameState?.active) system(TEXT.ROUND_STARTED_PREFIX + (game.prompt ?? game.words[0]), 'system', '', typing);
      else if (game.words.length > (lastGameState?.words.length ?? 0)) {
        for (const word of game.words.slice(lastGameState?.words.length ?? 0)) append('gameLog', '✓ ', 'system', word);
      }
      if (questions?.reveal && questions.reveal.number !== previousRace?.reveal?.number) {
        $('word').value = '';
        if (questions.reveal.player) system(name(questions.reveal.player) + TEXT.CORRECT_ANSWER_SUFFIX, 'system', questions.reveal.answer);
        else system(TEXT.ANSWER_PREFIX + questions.reveal.answer + TEXT.TIMEOUT_SUFFIX, 'error');
      }
      if (game.active && current) system(name(current) + TEXT.TURN_SUFFIX);
      else if (questions?.active && questions.round !== previousRace?.round && lastGameState?.active) system(TEXT.NEXT_QUESTION_PREFIX + questions.prompt, 'system', '', typing);
      if (!game.active) {
        const result = practice && message.practiceResult ? TEXT.PRACTICE_COMPLETE :
          game.winner && !practice ? name(game.winner) + TEXT.WINNER_SUFFIX : TEXT.ROUND_ENDED;
        if (!game.simultaneous && game.endingWord) system(result + TEXT.ENDING_WORD_PREFIX, 'system', game.endingWord);
        else system(result);
      }
    }
  }
  const myTurn = current === participantId;
  const canAnswer = myTurn || (game?.active && game.simultaneous && game.order.includes(participantId));
  const isHost = host === participantId;
  const guestsReady = players.filter(player => player.id !== host && player.ready).length;
  const ready = players.find(player => player.id === participantId)?.ready === true;
  $('start').hidden = $('end').hidden = !isHost;
  $('start').disabled = count < (practice ? 1 : 2) || !!game?.active || guestsReady !== count - 1;
  $('start').textContent = practice ? (game ? TEXT.PRACTICE_AGAIN : TEXT.PRACTICE_START) : TEXT.GAME_START;
  $('ready').hidden = watching || isHost || !!game?.active;
  $('ready').textContent = ready ? TEXT.CANCEL_READY : TEXT.READY;
  $('ready').setAttribute('aria-pressed', String(ready));
  $('readyStatus').textContent = practice || watching || game?.active ? '' : TEXT.READY_COUNT_PREFIX + guestsReady + '/' + Math.max(0, count - 1);
  $('end').disabled = !game?.active;
  $('pass').disabled = !myTurn;
  $('pass').hidden = watching || mode === ROOM_MODE.RACE;
  $('wordForm').hidden = watching;
  $('submitWord').disabled = !canAnswer;
  $('word').maxLength = mode === ROOM_MODE.RACE ? MAX_CHAT_LENGTH : MAX_NAME_LENGTH;
  $('word').placeholder = mode === ROOM_MODE.RACE ? TEXT.ANSWER_PLACEHOLDER : TEXT.WORD_PLACEHOLDER;
  const rainStatus = falling && [
    ...(watching ? [] : playing
      ? [TEXT.RAIN_LIVES_PREFIX + falling.lives[participantId], TEXT.RAIN_CLEARED_PREFIX + falling.scores[participantId]]
      : [TEXT.RAIN_OUT]),
    TEXT.RAIN_LEVEL_PREFIX + (falling.level + 1) + TEXT.RAIN_LEVEL_SUFFIX,
  ].join(' · ');
  $('turn').textContent = rainStatus ? rainStatus : game?.active && !installing ? (questions ? TEXT.QUESTION_PREFIX + questions.round + (questions.total === null ? '' : '/' + questions.total) : myTurn ? TEXT.YOUR_TURN : name(current) + TEXT.TURN_SUFFIX) : TEXT.WAITING_FOR_ROUND;
  const lastWord = game?.words.at(-1) ?? '';
  const initials = game && !game.simultaneous ? game.initials : undefined;
  $('hint').textContent = falling ? TEXT.RAIN_HINT : gameId === GAME_ID.INSTALL ? TEXT.INSTALL_HINT :
    game?.active && !game.falling && !game.installing ? game.prompt ?? (TEXT.LAST_WORD_PREFIX + lastWord + TEXT.INITIAL_PREFIX + (initials ?? [lastWord.at(-1)]).join(' / ')) : TEXT.WAITING_FOR_HOST;
  const scores = game?.simultaneous && !game.installing ? game.scores : undefined;
  $('scores').hidden = !scores && !game?.installing;
  const scoreLines = game?.installing
    ? [...game.order].sort((a, b) => (game.progress[a].place ?? Infinity) - (game.progress[b].place ?? Infinity) || installPercent(game, b) - installPercent(game, a))
      .map(id => name(id) + ' ' + (installResult(game, id) || installPercent(game, id) + '%'))
    : !scores ? [] : game?.falling
    ? Object.entries(scores).map(([id, score]) => name(id) + ' ' +
      (game.lives[id] ? TEXT.RAIN_LIVES_PREFIX + game.lives[id] : TEXT.RAIN_OUT) + ', ' + score + TEXT.RAIN_COUNT_SUFFIX)
    : Object.entries(scores).map(([id, score]) => name(id) + ' ' + score + '점');
  $('scores').textContent = scoreLines.join(' · ');
  $('roundProgress').textContent = scoreLines.join('\n') || TEXT.WAITING_FOR_ROUND;
  if (falling) rain.show(falling, participantId);
  else rain.clear();
  if (installing) install.show(installing, participantId, name);
  else install.clear();
  const result = message.practiceResult;
  $('practiceResult').hidden = !result;
  $('practiceResult').textContent = result
    ? TEXT.PRACTICE_SCORE_PREFIX + result.correct + '/' + result.total +
      (result.charactersPerMinute === undefined ? '' : TEXT.PRACTICE_SPEED_PREFIX + result.charactersPerMinute + TEXT.PRACTICE_SPEED_SUFFIX)
    : '';
  countdown();
  followLogs();
}
function updateRoomSettings() {
  const active = !!state?.game?.active;
  roomGameType.disabled = $('applySettings').disabled = active;
  roomMode.disabled = active || roomGameType.selectedOptions[0]?.dataset.race === 'true';
  const hasDifficulty = roomGameType.value === GAME_ID.QUIZ || roomGameType.value === GAME_ID.TOPICS;
  $('difficultyOption').hidden = !hasDifficulty;

  roomGameDifficulty.disabled = active || !hasDifficulty;
  const hasLimit = hasQuestionLimit(roomGameType.value);
  $('questionLimitOption').hidden = !hasLimit;
  roomQuestionLimit.disabled = active || !hasLimit;
  $('roomTechnicalWords').disabled = active || roomGameType.value !== GAME_ID.WORDCHAIN;
}
function countdown() {
  const deadline = state?.game?.active && !state.game.falling && !state.game.installing && state.game.deadline;
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null;
  $('clock').textContent = seconds === null ? '' : seconds + '초';
  $('clock').classList.toggle('message-error', seconds !== null && seconds <= 5);
}
setInterval(() => {
  countdown();
  if (session && socket?.readyState === WebSocket.OPEN && !reconnectSince &&
    (chatOutbox.stalled() || Date.now() - connectedAt > (state?.game?.active ? REFRESH_ACTIVE_MS : REFRESH_IDLE_MS))) {
    const old = socket;
    socket = null;
    reconnect();
    // Closing at once could drop an answer the server has not handled yet.
    setTimeout(() => old.close(), 1000);
    return;
  }
  if (install.reportedRecently()) return;
  if (session && (state?.game?.deadline && state.game.active || ++tickCount % 5 === 0)) send({ type: MESSAGE.TICK });
}, 1000);

$('lobbyForm').onsubmit = event => {
  event.preventDefault();
  const button = event.submitter?.id;
  const practiceGame = button === 'practiceQuiz' ? GAME_ID.QUIZ : button === 'practiceTyping' ? GAME_ID.TYPING :
    button === 'practiceRain' ? GAME_ID.RAIN : button === 'practiceInstall' ? GAME_ID.INSTALL : undefined;
  if (!invite && practiceGame) {
    $('notice').textContent = '';
    setLobbyBusy(true);
    request = { type: MESSAGE.CREATE, name: TEXT.PRACTICE_NAME, gameId: practiceGame, practice: true };
    connect();
    return;
  }
  const name = $('name').value.trim();
  if (!name) {
    $('notice').textContent = TEXT.NICKNAME_REQUIRED;
    return;
  }
  $('notice').textContent = '';
  setLobbyBusy(true);
  request = invite
    ? { type: MESSAGE.JOIN, name, code: invite, spectator: event.submitter?.id === 'watch' }
    : { type: MESSAGE.CREATE, name, mode: ROOM_MODE.TIMED };
  connect();
};
const miniWindow = $('miniWindow');
const pictureInPicture = (window as Window & { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture;
if (pictureInPicture) {
  const app = $('app');
  const notice = $('miniNotice');
  $('restoreWindow').onclick = () => pictureInPicture.window?.close();
  miniWindow.hidden = false;
  $('miniHelp').hidden = false;
  miniWindow.onclick = async () => {
    miniWindow.disabled = true;
    try {
      const mini = await pictureInPicture.requestWindow({ width: 680, height: 680, disallowReturnToOpener: true });
      const target = mini.document;
      target.title = document.title;
      target.documentElement.lang = document.documentElement.lang;
      target.documentElement.style.colorScheme = 'dark';
      target.documentElement.dataset.screenTheme = themeSelect.value;
      const css = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
      if (!css) throw Error('Missing game stylesheet');
      const stylesheet = target.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = css.href;
      stylesheet.onload = followLogs;
      target.head.append(stylesheet);
      mini.addEventListener('pagehide', () => {
        uiDocument = document;
        document.body.prepend(app);
        rain.restart();
        install.restart();
        followLogs();
        notice.hidden = true;
        miniWindow.hidden = false;
      }, { once: true });
      target.addEventListener('copy', preventTypingPromptCopy);
      mini.addEventListener('resize', followLogs);
      uiDocument = target;
      target.body.append(app);
      rain.restart();
      install.restart();
      miniWindow.hidden = true;
      notice.hidden = false;
    } catch {
      const message = TEXT.MINI_WINDOW_FAILED;
      if (session) system(message, 'error');
      else $('notice').textContent = message;
    } finally {
      miniWindow.disabled = false;
    }
  };
}
function typingRoundActive() {
  return (state?.gameId === GAME_ID.TYPING || state?.gameId === GAME_ID.INSTALL) && state.game?.active;
}

function preventTypingPromptCopy(event: ClipboardEvent) {
  if (!typingRoundActive()) return;
  const selection = uiDocument.getSelection();
  if (!selection || selection.isCollapsed) return;
  const prompts = uiDocument.querySelectorAll('#hint, [data-typing-prompt]');
  for (let index = 0; index < selection.rangeCount; index++) {
    const range = selection.getRangeAt(index);
    if (Array.from(prompts).some(prompt => range.intersectsNode(prompt))) {
      event.preventDefault();
      return;
    }
  }
}
document.addEventListener('copy', preventTypingPromptCopy);

const answerField = $('word');
for (const event of ['paste', 'drop'] as const) {
  answerField.addEventListener(event, input => {
    if (typingRoundActive()) input.preventDefault();
  });
}

answerField.addEventListener('input', event => install.type((event as InputEvent).isComposing));
answerField.addEventListener('compositionend', () => install.type(false));

$('wordForm').onsubmit = event => {
  event.preventDefault();
  const field = $('word');
  const game = state?.game;
  if (game?.installing && game.active) return install.type(false);
  if (game?.falling) {
    const drop = rain.find(field.value);
    if (drop !== undefined) {
      if (!send({ type: MESSAGE.WORD, value: field.value })) return;
      rain.take(drop);
    }
    field.value = '';
    return;
  }
  if (field.value.trim() && send({ type: MESSAGE.WORD, value: field.value, round: game?.simultaneous && !game.installing ? game.round : undefined })) field.value = '';
};
$('reportWord').onclick = () => {
  const open = $('reportForm').hidden === true;
  setReportForm(open);
  if (open) $('reportValue').focus();
};
$('reportForm').onsubmit = event => {
  event.preventDefault();
  const value = $('reportValue').value.trim();
  if (!state || !value || $('sendReport').disabled) return;
  $('reportDraft').hidden = true;
  if (!send({ type: MESSAGE.REPORT_WORD, value, gameId: state.gameId, topic: reportTopic(state) })) {
    system(TEXT.RESTORING_CONNECTION, 'error');
    return;
  }
  $('sendReport').disabled = true;
};
$('chatForm').onsubmit = event => {
  event.preventDefault();
  const field = $('chat');
  const value = field.value.trim();
  if (!value || !request) return;
  const seq = chatOutbox.add(value);
  if (seq === null) return system(TEXT.RESTORING_CONNECTION, 'error');
  field.value = '';
  following.chatLog = true;
  const line = append('chatLog', request.name + '  ' + value, 'chat');
  line.classList.add('waiting');
  waitingChat.set(seq, line);
};
for (const type of [MESSAGE.START, MESSAGE.PASS, MESSAGE.END] as const) $(type).onclick = () => action({ type });
$('ready').onclick = () => {
  const player = state?.players.find(player => player.id === session?.id);
  if (player) action({ type: MESSAGE.READY, ready: !player.ready });
};
roomGameType.onchange = () => {
  roomGameDifficulty.value = (roomGameType.value === GAME_ID.QUIZ ? state?.quizDifficulty : state?.topicsDifficulty) ?? DIFFICULTY.NORMAL;
  updateRoomSettings();
};
$('roomSettings').onsubmit = event => {
  event.preventDefault();
  if (!$('applySettings').disabled) action({ type: MESSAGE.CONFIGURE, gameId: roomGameType.value as GameId, mode: roomMode.value as TurnMode,
    technicalWords: roomGameType.value === GAME_ID.WORDCHAIN && $('roomTechnicalWords').checked,
    quizDifficulty: roomGameType.value === GAME_ID.QUIZ ? roomGameDifficulty.value as GameDifficulty : undefined,
    topicsDifficulty: roomGameType.value === GAME_ID.TOPICS ? roomGameDifficulty.value as GameDifficulty : undefined,
    questionLimit: hasQuestionLimit(roomGameType.value)
      ? QUESTION_LIMITS.find(limit => String(limit) === roomQuestionLimit.value) : undefined });
};
$('leave').onclick = () => {
  send({ type: MESSAGE.QUIT });
  invite = undefined;
  updateLobby();
  pictureInPicture?.window?.close();
  history.replaceState(null, '', location.pathname);
  disconnect('');
};
$('switchRole').onclick = () => {
  if (session && !$('switchRole').disabled) {
    action({ type: MESSAGE.SET_SPECTATOR, spectator: !session.spectator });
  }
};
$('copy').onclick = async () => {
  try {
    const clipboard = uiDocument.defaultView?.navigator.clipboard;
    if (!clipboard) throw Error('Clipboard unavailable');
    await clipboard.writeText(location.href);
    system(TEXT.INVITE_COPIED);
  } catch {
    system(TEXT.COPY_ADDRESS, 'error');
  }
};
function selectTab(tab: TabName) {
  activeTab = tab;
  if (tab === 'room') unread = 0;
  updateRoomTab();
  $('roomTab').setAttribute('aria-selected', String(tab === 'room'));
  $('systemTab').setAttribute('aria-selected', String(tab === 'system'));
  $('roomPanel').hidden = tab !== 'room';
  $('systemLog').hidden = tab !== 'system';
  following[tab === 'room' ? 'chatLog' : 'systemLog'] = true;
  followLogs();
}
$('roomTab').onclick = () => selectTab('room');
$('systemTab').onclick = () => selectTab('system');
$('chatTabs').onkeydown = event => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  selectTab(activeTab === 'room' ? 'system' : 'room');
  $(activeTab === 'room' ? 'roomTab' : 'systemTab').focus();
};

const saved = readResume();
if (saved) {
  $('name').value = saved.name;
  $('status').textContent = TEXT.RECONNECTING;
  lobby.hidden = true;
  request = { type: MESSAGE.JOIN, ...saved };
  connect();
}
