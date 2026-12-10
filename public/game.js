const $ = id => document.getElementById(id);
const lobby = $('lobby');
const shell = $('shell');
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase();
const roomInput = $('code');
if (invite && /^[A-F0-9]{12}$/.test(invite)) roomInput.value = invite;
let socket, session, request, state, retry, reconnectSince;
let lastChat = 0;
let lastGame = '';
let lastRoster = '';
let lastGameState = null;
let activeTab = 'room';
let unread = 0;
let tickCount = 0;

function append(id, value) {
  const log = $(id);
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const line = document.createElement('p');
  line.textContent = value;
  log.append(line);
  if (log.children.length > 100) log.firstElementChild.remove();
  if (nearBottom || log.scrollHeight <= log.clientHeight + 50) log.scrollTop = log.scrollHeight;
}
function system(text) {
  append('gameLog', '› ' + text);
  append('systemLog', text);
}
function send(type, extra = {}) {
  if (socket?.readyState !== WebSocket.OPEN || (session && reconnectSince)) return false;
  socket.send(JSON.stringify({ type, ...extra }));
  return true;
}
function action(type, extra) {
  if (!send(type, extra)) system('연결을 복구하는 중입니다.');
}
function disconnect(text) {
  clearTimeout(retry);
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
  ws.onclose = () => {
    clearTimeout(handshake);
    if (socket !== ws) return;
    if (!session) return disconnect('서버 연결을 열 수 없습니다.');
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
      else system(message.message);
      return;
    }
    if (message.type === 'joined') {
      clearTimeout(handshake);
      const first = !session;
      session = message;
      reconnectSince = undefined;
      $('status').textContent = '연결됨';
      if (!first) return;
      lobby.hidden = true;
      shell.hidden = false;
      $('roomCode').textContent = session.code;
      const url = new URL(location.href);
      url.searchParams.set('room', session.code);
      history.replaceState(null, '', url);
      for (const id of ['gameLog', 'chatLog', 'systemLog']) $(id).replaceChildren();
      lastChat = 0;
      lastGame = lastRoster = '';
      lastGameState = null;
      unread = 0;
      selectTab('room');
      system(request.name + '님이 방에 들어왔습니다.');
      $('word').focus();
      return;
    }
    if (message.type === 'state' && session) render(message);
  };
}
function render(message) {
  state = message;
  const { players, game, chat, host, mode } = message;
  const name = id => players.find(p => p.id === id)?.name ?? '퇴장한 참가자';
  const count = players.length;
  $('playerCount').textContent = count + '/8';
  $('modeLabel').textContent = mode === 'timed' ? '30초 탈락' : '친선';
  const roster = JSON.stringify([players, host, game?.active && game.order[game.turn]]);
  if (roster !== lastRoster) {
    if (lastRoster) {
      const [previous] = JSON.parse(lastRoster);
      for (const player of players.filter(p => !previous.some(old => old.id === p.id))) system(player.name + '님이 참가했습니다.');
      for (const player of previous.filter(p => !players.some(current => current.id === p.id))) system(player.name + '님이 나갔습니다.');
    }
    lastRoster = roster;
    $('players').replaceChildren(...players.map(player => {
      const item = document.createElement('li');
      item.textContent = player.name + (player.id === host ? ' · 방장' : '');
      if (game?.active && player.id === game.order[game.turn]) item.className = 'current';
      return item;
    }));
  }
  for (const item of chat) {
    if (item.id <= lastChat) continue;
    append('chatLog', item.name + '  ' + item.value);
    if (activeTab !== 'room') unread++;
  }
  lastChat = chat.at(-1)?.id ?? lastChat;
  $('roomTab').textContent = unread ? '방 채팅 (' + unread + ')' : '방 채팅';
  const changed = JSON.stringify(game);
  if (changed !== lastGame) {
    lastGame = changed;
    if (game) {
      if (game.active && !lastGameState?.active) system('라운드 시작 · ' + game.words[0]);
      else if (game.words.length > (lastGameState?.words.length ?? 0)) {
        for (const word of game.words.slice(lastGameState?.words.length ?? 0)) append('gameLog', '✓ ' + word);
      }
      if (game.active) system(name(game.order[game.turn]) + '님 차례');
      else system(game.winner ? name(game.winner) + '님 승리' : '라운드 종료');
    }
    lastGameState = game;
  }
  const myTurn = game?.active && game.order[game.turn] === session.id;
  $('start').hidden = $('end').hidden = host !== session.id;
  $('start').disabled = count < 2 || !!game?.active;
  $('end').disabled = !game?.active;
  $('pass').disabled = !myTurn;
  $('submitWord').disabled = !myTurn;
  $('turn').textContent = game?.active ? (myTurn ? '내 차례' : name(game.order[game.turn]) + '님 차례') : '라운드 대기 중';
  $('hint').textContent = game?.active ? '마지막 단어 ' + game.words.at(-1) + ' · 시작 글자 ' + (game.initials ?? [game.words.at(-1).at(-1)]).join(' / ') : '방장이 게임을 시작하면 첫 단어가 표시됩니다.';
  countdown();
}
function countdown() {
  const deadline = state?.game?.active && state.game.deadline;
  $('clock').textContent = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) + '초' : '';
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
  request = { type, name, code, mode: $('mode').value };
  connect();
};
$('wordForm').onsubmit = event => {
  event.preventDefault();
  const field = $('word');
  if (field.value.trim() && send('word', { value: field.value })) field.value = '';
};
$('chatForm').onsubmit = event => {
  event.preventDefault();
  const field = $('chat');
  if (field.value.trim() && send('chat', { value: field.value })) field.value = '';
};
for (const id of ['start', 'pass', 'end']) $(id).onclick = () => action(id);
$('leave').onclick = () => {
  send('quit');
  roomInput.value = '';
  history.replaceState(null, '', location.pathname);
  disconnect('');
};
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    system('초대 링크가 복사되었습니다.');
  } catch {
    system('주소 표시줄에서 초대 링크를 복사하세요.');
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

