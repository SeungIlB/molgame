import type {
  GameId, Joined, JoinRequest, ResumeSession, RoomCommand, ServerMessage, Snapshot, TurnMode,
} from '../shared/protocol.d.ts';

type TabName = 'room' | 'system';
type MessageTone = 'chat' | 'system' | 'error';
type LogId = 'gameLog' | 'systemLog' | 'chatLog';
type Elements = Record<'name' | 'code' | 'word' | 'chat' | 'technicalWords' | 'roomTechnicalWords', HTMLInputElement>
  & Record<'mode' | 'gameType' | 'roomMode' | 'roomGameType', HTMLSelectElement>
  & Record<'lobbyForm' | 'roomSettings' | 'chatForm' | 'wordForm', HTMLFormElement>
  & Record<'join' | 'create' | 'applySettings' | 'start' | 'pass' | 'end' | 'submitWord' | 'ready' |
    'miniWindow' | 'restoreWindow' | 'leave' | 'copy' | 'roomTab' | 'systemTab', HTMLButtonElement>
  & Record<LogId | 'app' | 'lobby' | 'shell' | 'status' | 'notice' | 'roomCode' | 'playerCount' |
    'modeLabel' | 'players' | 'readyStatus' | 'turn' | 'hint' | 'scores' | 'clock' | 'miniNotice' |
    'miniHelp' | 'technicalOption' | 'roomTechnicalOption' | 'roomPanel' | 'chatTabs', HTMLElement>;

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
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase();
const resumeKey = 'molgame:room-session';
const roomInput = $('code');
const gameType = $('gameType');
gameType.onchange = () => {
  $('mode').disabled = gameType.selectedOptions[0].dataset.race === 'true';
  $('technicalOption').hidden = gameType.value !== 'wordchain';
};
const roomGameType = $('roomGameType');
const roomMode = $('roomMode');
for (const option of gameType.options) roomGameType.append(option.cloneNode(true));
for (const option of $('mode').options) roomMode.append(option.cloneNode(true));
if (invite && /^[A-F0-9]{12}$/.test(invite)) roomInput.value = invite;
let socket: WebSocket | null = null;
let session: Joined | null = null;
let request: JoinRequest | null = null;
let state: Snapshot | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let reconnectSince: number | undefined;
let lastChat = 0;
let lastGame = '';
let lastRoster = '';
let activeTab: TabName = 'room';
let unread = 0;
let tickCount = 0;

function readResume(): ResumeSession | null {
  const matchesRoom = (saved: unknown): saved is ResumeSession => !!invite && !!saved &&
    typeof saved === 'object' && 'code' in saved && saved.code === invite && /^[A-F0-9]{12}$/.test(invite) &&
    'name' in saved && typeof saved.name === 'string' && 'token' in saved &&
    typeof saved.token === 'string' && /^[a-f0-9]{64}$/.test(saved.token);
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

function append(id: LogId, value: string, tone: MessageTone, submitted = '') {
  const log = $(id);
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const line = document.createElement('p');
  line.className = 'message-' + tone;
  line.textContent = value;
  if (submitted) {
    const answer = document.createElement('span');
    answer.className = 'message-chat';
    answer.textContent = submitted;
    line.append(answer);
  }
  log.append(line);
  if (log.children.length > 100) log.firstElementChild?.remove();
  if (nearBottom || log.scrollHeight <= log.clientHeight + 50) log.scrollTop = log.scrollHeight;
}
function system(text: string, tone: MessageTone = 'system', submitted = '') {
  append('gameLog', '› ' + text, tone, submitted);
  append('systemLog', text, tone, submitted);
}
function send(message: RoomCommand) {
  if (socket?.readyState !== WebSocket.OPEN || (session && reconnectSince)) return false;
  socket.send(JSON.stringify(message));
  return true;
}
function action(message: RoomCommand) {
  if (!send(message)) system('연결을 복구하는 중입니다.', 'error');
}
function disconnect(text: string) {
  clearTimeout(retry);
  if (session || request?.type === 'join' && request.token) writeResume(null);
  request = session = state = null;
  reconnectSince = undefined;
  const old = socket;
  socket = null;
  old?.close();
  $('status').textContent = '연결 대기';
  shell.hidden = true;
  lobby.hidden = false;
  $('notice').textContent = text;
  $('join').disabled = $('create').disabled = false;
}
function connect() {
  const entry = request;
  if (!entry) return;
  const url = new URL('/api/game', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = socket = new WebSocket(url);
  const handshake = setTimeout(() => ws.close(), 8000);
  ws.onopen = () => {
    const body: JoinRequest = session ? { type: 'join', name: entry.name, code: session.code, token: session.token } : entry;
    ws.send(JSON.stringify(body));
  };
  ws.onclose = ({ code }) => {
    clearTimeout(handshake);
    if (socket !== ws) return;
    if (code === 4001) return disconnect('다른 탭에서 이 참가자로 연결했습니다.');
    if (!session && !(entry.type === 'join' && entry.token)) return disconnect('서버 연결을 열 수 없습니다.');
    reconnectSince ??= Date.now();
    if (Date.now() - reconnectSince >= 55_000) return disconnect('연결이 종료되었습니다. 다시 참가해 주세요.');
    $('status').textContent = '재연결 중';
    retry = setTimeout(connect, 2000);
  };
  ws.onmessage = event => {
    if (socket !== ws) return;
    const message: ServerMessage = JSON.parse(event.data);
    if (message.type === 'error') {
      if (!session || reconnectSince) disconnect(message.message);
      else system(message.message, 'error');
      return;
    }
    if (message.type === 'joined') {
      clearTimeout(handshake);
      const first = !session;
      session = message;
      writeResume({ code: session.code, token: session.token, name: entry.name });
      reconnectSince = undefined;
      $('status').textContent = '연결됨';
      if (!first) return;
      lobby.hidden = true;
      shell.hidden = false;
      $('roomCode').textContent = session.code;
      for (const id of ['gameLog', 'chatLog', 'systemLog'] as const) $(id).replaceChildren();
      lastChat = 0;
      lastGame = lastRoster = '';
      unread = 0;
      selectTab('room');
      system(entry.name + (entry.type === 'join' && entry.token ? '님이 방에 다시 연결했습니다.' : '님이 방에 들어왔습니다.'));
      $('word').focus();
      return;
    }
    if (message.type === 'state' && session) render(message, session.id);
  };
}
function render(message: Snapshot, participantId: string) {
  const previous = state;
  state = message;
  const { players, game, chat, host, mode, gameId } = message;
  const technicalWords = message.technicalWords === true;
  const name = (id: string | null) => players.find(p => p.id === id)?.name ?? '퇴장한 참가자';
  const count = players.length;
  $('playerCount').textContent = count + '/8';
  const label = Array.from(gameType.options).find(option => option.value === gameId)?.textContent ?? gameId;
  const modeLabel = mode === 'race' ? '5문제 점수제' :
    Array.from($('mode').options).find(option => option.value === mode)?.textContent ?? mode;
  $('systemTab').textContent = label;
  const settingsLabel = label + ' · ' + modeLabel + (technicalWords ? ' · 전문용어 허용' : '');
  $('modeLabel').textContent = settingsLabel;
  const settingsChanged = previous && (previous.gameId !== gameId || previous.mode !== mode ||
    (previous.technicalWords === true) !== technicalWords);
  if (settingsChanged) system('게임 변경 · ' + settingsLabel);
  if (!previous || settingsChanged || previous.host !== host || !!previous.game?.active !== !!game?.active) {
    roomGameType.value = gameId;
    roomMode.value = mode === 'race' ? 'timed' : mode;
    $('roomTechnicalWords').checked = technicalWords;
  }
  $('roomSettings').hidden = host !== participantId;
  updateRoomSettings();
  const current = game?.active && !game.simultaneous ? game.order[game.turn] : null;
  const roster = JSON.stringify([players, host, current, !!game?.active]);
  if (roster !== lastRoster) {
    if (lastRoster && previous) {
      for (const player of players.filter(p => !previous.players.some(old => old.id === p.id))) system(player.name + '님이 참가했습니다.');
      for (const player of previous.players.filter(p => !players.some(current => current.id === p.id))) system(player.name + '님이 나갔습니다.');
    }
    lastRoster = roster;
    $('players').replaceChildren(...players.map(player => {
      const item = document.createElement('li');
      item.textContent = player.name + (player.id === host ? ' · 방장' : game?.active ? '' : player.ready ? ' · 준비' : ' · 대기');
      if (player.id === current) item.className = 'current';
      return item;
    }));
  }
  for (const item of chat) {
    if (item.id <= lastChat) continue;
    append('chatLog', item.name + '  ' + item.value, 'chat');
    if (activeTab !== 'room') unread++;
  }
  lastChat = chat.at(-1)?.id ?? lastChat;
  $('roomTab').textContent = unread ? '방 채팅 (' + unread + ')' : '방 채팅';
  const changed = JSON.stringify(game);
  const lastGameState = previous?.game;
  const previousRace = lastGameState?.simultaneous ? lastGameState : null;
  if (changed !== lastGame) {
    lastGame = changed;
    if (game) {
      if (game.active && !lastGameState?.active) system('라운드 시작 · ' + (game.prompt ?? game.words[0]));
      else if (game.words.length > (lastGameState?.words.length ?? 0)) {
        for (const word of game.words.slice(lastGameState?.words.length ?? 0)) append('gameLog', '✓ ', 'system', word);
      }
      if (game.simultaneous && game.reveal && game.reveal.number !== previousRace?.reveal?.number) {
        if (game.reveal.player) system(name(game.reveal.player) + '님 정답 · ', 'system', game.reveal.answer);
        else system('정답 · ' + game.reveal.answer + ' · 시간 초과', 'error');
      }
      if (game.active && current) system(name(current) + '님 차례');
      else if (game.active && game.simultaneous && game.round !== previousRace?.round && lastGameState?.active) system('다음 문제 · ' + game.prompt);
      if (!game.active) {
        const result = game.winner ? name(game.winner) + '님 승리' : '라운드 종료';
        if (!game.simultaneous && game.endingWord) system(result + ' · 마무리 단어 ', 'system', game.endingWord);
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
  $('start').disabled = count < 2 || !!game?.active || guestsReady !== count - 1;
  $('ready').hidden = isHost || !!game?.active;
  $('ready').textContent = ready ? '준비 취소' : '준비';
  $('ready').setAttribute('aria-pressed', String(ready));
  $('readyStatus').textContent = game?.active ? '' : '준비 ' + guestsReady + '/' + Math.max(0, count - 1);
  $('end').disabled = !game?.active;
  $('pass').disabled = !myTurn;
  $('pass').hidden = mode === 'race';
  $('submitWord').disabled = !canAnswer;
  $('word').maxLength = mode === 'race' ? 240 : 20;
  $('word').placeholder = mode === 'race' ? '답 입력' : '단어 입력';
  $('turn').textContent = game?.active ? (game.simultaneous ? '문제 ' + game.round + '/' + game.total : myTurn ? '내 차례' : name(current) + '님 차례') : '라운드 대기 중';
  const lastWord = game?.words.at(-1) ?? '';
  const initials = game && !game.simultaneous ? game.initials : undefined;
  $('hint').textContent = game?.active ? game.prompt ?? ('마지막 단어 ' + lastWord + ' · 시작 글자 ' + (initials ?? [lastWord.at(-1)]).join(' / ')) : '방장이 시작하면 문제가 표시됩니다.';
  const scores = game?.simultaneous ? game.scores : undefined;
  $('scores').hidden = !scores;
  $('scores').textContent = scores ? Object.entries(scores).map(([id, score]) => name(id) + ' ' + score + '점').join(' · ') : '';
  countdown();
}
function updateRoomSettings() {
  const active = !!state?.game?.active;
  roomGameType.disabled = $('applySettings').disabled = active;
  roomMode.disabled = active || roomGameType.selectedOptions[0]?.dataset.race === 'true';
  $('roomTechnicalOption').hidden = roomGameType.value !== 'wordchain';
  $('roomTechnicalWords').disabled = active;
}
function countdown() {
  const deadline = state?.game?.active && state.game.deadline;
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null;
  $('clock').textContent = seconds === null ? '' : seconds + '초';
  $('clock').classList.toggle('message-error', seconds !== null && seconds <= 5);
}
setInterval(() => {
  countdown();
  if (session && (state?.game?.deadline && state.game.active || ++tickCount % 5 === 0)) send({ type: 'tick' });
}, 1000);

$('lobbyForm').onsubmit = event => {
  event.preventDefault();
  const name = $('name').value.trim();
  const code = roomInput.value.trim().toUpperCase();
  const type = event.submitter?.id === 'create' ? 'create' : 'join';
  if (!name || type === 'join' && !/^[A-F0-9]{12}$/.test(code)) {
    $('notice').textContent = '닉네임과 올바른 초대 코드를 확인하세요.';
    return;
  }
  $('notice').textContent = '';
  $('join').disabled = $('create').disabled = true;
  request = type === 'create'
    ? { type, name, gameId: gameType.value as GameId, mode: $('mode').value as TurnMode, technicalWords: $('technicalWords').checked }
    : { type, name, code };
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
      const css = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
      if (!css) throw Error('Missing game stylesheet');
      const stylesheet = target.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = css.href;
      target.head.append(stylesheet);
      mini.addEventListener('pagehide', () => {
        uiDocument = document;
        document.body.prepend(app);
        notice.hidden = true;
        miniWindow.hidden = false;
      }, { once: true });
      uiDocument = target;
      target.body.append(app);
      miniWindow.hidden = true;
      notice.hidden = false;
    } catch {
      const message = '이 브라우저에서는 미니 창을 열 수 없습니다.';
      if (session) system(message, 'error');
      else $('notice').textContent = message;
    } finally {
      miniWindow.disabled = false;
    }
  };
}
$('wordForm').onsubmit = event => {
  event.preventDefault();
  const field = $('word');
  const game = state?.game;
  if (field.value.trim() && send({ type: 'word', value: field.value, round: game?.simultaneous ? game.round : undefined })) field.value = '';
};
$('chatForm').onsubmit = event => {
  event.preventDefault();
  const field = $('chat');
  if (field.value.trim() && send({ type: 'chat', value: field.value })) field.value = '';
};
for (const type of ['start', 'pass', 'end'] as const) $(type).onclick = () => action({ type });
$('ready').onclick = () => {
  const player = state?.players.find(player => player.id === session?.id);
  if (player) action({ type: 'ready', ready: !player.ready });
};
roomGameType.onchange = updateRoomSettings;
$('roomSettings').onsubmit = event => {
  event.preventDefault();
  if (!$('applySettings').disabled) action({ type: 'configure', gameId: roomGameType.value as GameId, mode: roomMode.value as TurnMode,
    technicalWords: $('roomTechnicalWords').checked });
};
$('leave').onclick = () => {
  send({ type: 'quit' });
  roomInput.value = '';
  history.replaceState(null, '', location.pathname);
  disconnect('');
};
$('copy').onclick = async () => {
  try {
    const clipboard = uiDocument.defaultView?.navigator.clipboard;
    if (!clipboard) throw Error('Clipboard unavailable');
    await clipboard.writeText(location.href);
    system('초대 링크가 복사되었습니다.');
  } catch {
    system('주소 표시줄에서 초대 링크를 복사하세요.', 'error');
  }
};
function selectTab(tab: TabName) {
  activeTab = tab;
  if (tab === 'room') unread = 0;
  $('roomTab').textContent = unread ? '방 채팅 (' + unread + ')' : '방 채팅';
  $('roomTab').setAttribute('aria-selected', String(tab === 'room'));
  $('systemTab').setAttribute('aria-selected', String(tab === 'system'));
  $('roomPanel').hidden = tab !== 'room';
  $('systemLog').hidden = tab !== 'system';
  const log = $(tab === 'room' ? 'chatLog' : 'systemLog');
  log.scrollTop = log.scrollHeight;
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
  $('status').textContent = '재연결 중';
  lobby.hidden = true;
  request = { type: 'join', ...saved };
  connect();
}
