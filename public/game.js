let uiDocument = document;
const $ = id => uiDocument.getElementById(id);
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
let socket, session, request, state, retry, reconnectSince;
let lastChat = 0;
let lastGame = '';
let lastRoster = '';
let lastGameState = null;
let activeTab = 'room';
let unread = 0;
let tickCount = 0;
let settingsKey = '';

function readResume() {
  const matchesRoom = saved => !!invite && saved?.code === invite && /^[A-F0-9]{12}$/.test(saved.code) &&
    typeof saved.name === 'string' && typeof saved.token === 'string' && /^[a-f0-9]{64}$/.test(saved.token);
  const entry = history.state?.molgameSession;
  if (matchesRoom(entry)) return entry;
  try {
    const saved = JSON.parse(sessionStorage.getItem(resumeKey));
    if (matchesRoom(saved)) return saved;
  } catch {
    // Tab storage can be unavailable in some browser configurations.
  }
  return null;
}

function writeResume(record) {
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

function append(id, value, tone, submitted = '') {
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
  if (log.children.length > 100) log.firstElementChild.remove();
  if (nearBottom || log.scrollHeight <= log.clientHeight + 50) log.scrollTop = log.scrollHeight;
}
function system(text, tone = 'system', submitted = '') {
  append('gameLog', '› ' + text, tone, submitted);
  append('systemLog', text, tone, submitted);
}
function send(type, extra = {}) {
  if (socket?.readyState !== WebSocket.OPEN || (session && reconnectSince)) return false;
  socket.send(JSON.stringify({ type, ...extra }));
  return true;
}
function action(type, extra) {
  if (!send(type, extra)) system('연결을 복구하는 중입니다.', 'error');
}
function disconnect(text) {
  clearTimeout(retry);
  if (session || request?.token) writeResume(null);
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
  const url = new URL('/api/game', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = socket = new WebSocket(url);
  const handshake = setTimeout(() => ws.close(), 8000);
  ws.onopen = () => {
    const body = session ? { type: 'join', name: request.name, code: session.code, token: session.token } : request;
    ws.send(JSON.stringify(body));
  };
  ws.onclose = ({ code }) => {
    clearTimeout(handshake);
    if (socket !== ws) return;
    if (code === 4001) return disconnect('다른 탭에서 이 참가자로 연결했습니다.');
    if (!session && !request?.token) return disconnect('서버 연결을 열 수 없습니다.');
    reconnectSince ??= Date.now();
    if (Date.now() - reconnectSince >= 55_000) return disconnect('연결이 종료되었습니다. 다시 참가해 주세요.');
    $('status').textContent = '재연결 중';
    retry = setTimeout(connect, 2000);
  };
  ws.onmessage = event => {
    if (socket !== ws) return;
    const message = JSON.parse(event.data);
    if (message.type === 'error') {
      if (!session || reconnectSince) disconnect(message.message);
      else system(message.message, 'error');
      return;
    }
    if (message.type === 'joined') {
      clearTimeout(handshake);
      const first = !session;
      session = message;
      writeResume({ code: session.code, token: session.token, name: request.name });
      reconnectSince = undefined;
      $('status').textContent = '연결됨';
      if (!first) return;
      lobby.hidden = true;
      shell.hidden = false;
      $('roomCode').textContent = session.code;
      for (const id of ['gameLog', 'chatLog', 'systemLog']) $(id).replaceChildren();
      lastChat = 0;
      lastGame = lastRoster = '';
      lastGameState = null;
      settingsKey = '';
      unread = 0;
      selectTab('room');
      system(request.token ? request.name + '님이 방에 다시 연결했습니다.' : request.name + '님이 방에 들어왔습니다.');
      $('word').focus();
      return;
    }
    if (message.type === 'state' && session) render(message);
  };
}
function render(message) {
  state = message;
  const { players, game, chat, host, mode, gameId } = message;
  const technicalWords = message.technicalWords === true;
  const name = id => players.find(p => p.id === id)?.name ?? '퇴장한 참가자';
  const count = players.length;
  $('playerCount').textContent = count + '/8';
  const label = Array.from(gameType.options).find(option => option.value === gameId)?.textContent ?? gameId;
  const modeLabel = mode === 'race' ? '5문제 점수제' :
    Array.from($('mode').options).find(option => option.value === mode)?.textContent ?? mode;
  $('systemTab').textContent = label;
  const settingsLabel = label + ' · ' + modeLabel + (technicalWords ? ' · 전문용어 허용' : '');
  $('modeLabel').textContent = settingsLabel;
  const key = JSON.stringify([host, gameId, mode, !!game?.active, technicalWords]);
  if (settingsKey !== key) {
    if (settingsKey) {
      const [, previousGame, previousMode, , previousTechnicalWords] = JSON.parse(settingsKey);
      if (previousGame !== gameId || previousMode !== mode || previousTechnicalWords !== technicalWords) {
        system('게임 변경 · ' + settingsLabel);
      }
    }
    settingsKey = key;
    roomGameType.value = gameId;
    roomMode.value = mode === 'race' ? 'timed' : mode;
    $('roomTechnicalWords').checked = technicalWords;
  }
  $('roomSettings').hidden = host !== session.id;
  updateRoomSettings();
  const current = game?.active && !game.simultaneous ? game.order[game.turn] : null;
  const roster = JSON.stringify([players, host, current, !!game?.active]);
  if (roster !== lastRoster) {
    if (lastRoster) {
      const [previous] = JSON.parse(lastRoster);
      for (const player of players.filter(p => !previous.some(old => old.id === p.id))) system(player.name + '님이 참가했습니다.');
      for (const player of previous.filter(p => !players.some(current => current.id === p.id))) system(player.name + '님이 나갔습니다.');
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
  if (changed !== lastGame) {
    lastGame = changed;
    if (game) {
      if (game.active && !lastGameState?.active) system('라운드 시작 · ' + (game.prompt ?? game.words[0]));
      else if (game.words.length > (lastGameState?.words.length ?? 0)) {
        for (const word of game.words.slice(lastGameState?.words.length ?? 0)) append('gameLog', '✓ ', 'system', word);
      }
      if (game.reveal && game.reveal.number !== lastGameState?.reveal?.number) {
        if (game.reveal.player) system(name(game.reveal.player) + '님 정답 · ', 'system', game.reveal.answer);
        else system('정답 · ' + game.reveal.answer + ' · 시간 초과', 'error');
      }
      if (game.active && current) system(name(current) + '님 차례');
      else if (game.active && game.round !== lastGameState?.round && lastGameState?.active) system('다음 문제 · ' + game.prompt);
      if (!game.active) {
        const result = game.winner ? name(game.winner) + '님 승리' : '라운드 종료';
        if (game.endingWord) system(result + ' · 마무리 단어 ', 'system', game.endingWord);
        else system(result);
      }
    }
    lastGameState = game;
  }
  const myTurn = current === session.id;
  const canAnswer = myTurn || (game?.active && game.simultaneous && game.order.includes(session.id));
  const isHost = host === session.id;
  const guestsReady = players.filter(player => player.id !== host && player.ready).length;
  const ready = players.find(player => player.id === session.id)?.ready === true;
  $('start').hidden = $('end').hidden = !isHost;
  $('start').disabled = count < 2 || !!game?.active || guestsReady !== count - 1;
  $('ready').hidden = isHost || !!game?.active;
  $('ready').textContent = ready ? '준비 취소' : '준비';
  $('ready').setAttribute('aria-pressed', ready);
  $('readyStatus').textContent = game?.active ? '' : '준비 ' + guestsReady + '/' + Math.max(0, count - 1);
  $('end').disabled = !game?.active;
  $('pass').disabled = !myTurn;
  $('pass').hidden = mode === 'race';
  $('submitWord').disabled = !canAnswer;
  $('word').maxLength = mode === 'race' ? 240 : 20;
  $('word').placeholder = mode === 'race' ? '답 입력' : '단어 입력';
  $('turn').textContent = game?.active ? (game.simultaneous ? '문제 ' + game.round + '/' + game.total : myTurn ? '내 차례' : name(current) + '님 차례') : '라운드 대기 중';
  const lastWord = game?.words.at(-1);
  $('hint').textContent = game?.active ? game.prompt ?? ('마지막 단어 ' + lastWord + ' · 시작 글자 ' + (game.initials ?? [lastWord.at(-1)]).join(' / ')) : '방장이 시작하면 문제가 표시됩니다.';
  $('scores').hidden = !game?.scores;
  $('scores').textContent = game?.scores ? Object.entries(game.scores).map(([id, score]) => name(id) + ' ' + score + '점').join(' · ') : '';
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
  if (session && (state?.game?.deadline && state.game.active || ++tickCount % 5 === 0)) send('tick');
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
  request = { type, name, code, gameId: gameType.value, mode: $('mode').value,
    technicalWords: $('technicalWords').checked };
  connect();
};
const miniWindow = $('miniWindow');
const pictureInPicture = window.documentPictureInPicture;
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
      const css = document.querySelector('link[rel="stylesheet"]');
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
  if (field.value.trim() && send('word', { value: field.value, round: state?.game?.round })) field.value = '';
};
$('chatForm').onsubmit = event => {
  event.preventDefault();
  const field = $('chat');
  if (field.value.trim() && send('chat', { value: field.value })) field.value = '';
};
for (const id of ['start', 'pass', 'end']) $(id).onclick = () => action(id);
$('ready').onclick = () => {
  const player = state?.players.find(player => player.id === session?.id);
  if (player) action('ready', { ready: !player.ready });
};
roomGameType.onchange = updateRoomSettings;
$('roomSettings').onsubmit = event => {
  event.preventDefault();
  if (!$('applySettings').disabled) action('configure', { gameId: roomGameType.value, mode: roomMode.value,
    technicalWords: $('roomTechnicalWords').checked });
};
$('leave').onclick = () => {
  send('quit');
  roomInput.value = '';
  history.replaceState(null, '', location.pathname);
  disconnect('');
};
$('copy').onclick = async () => {
  try {
    await uiDocument.defaultView.navigator.clipboard.writeText(location.href);
    system('초대 링크가 복사되었습니다.');
  } catch {
    system('주소 표시줄에서 초대 링크를 복사하세요.', 'error');
  }
};
function selectTab(tab) {
  activeTab = tab;
  if (tab === 'room') unread = 0;
  $('roomTab').textContent = unread ? '방 채팅 (' + unread + ')' : '방 채팅';
  $('roomTab').setAttribute('aria-selected', tab === 'room');
  $('systemTab').setAttribute('aria-selected', tab === 'system');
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

