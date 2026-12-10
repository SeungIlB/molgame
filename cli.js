import { createInterface } from 'node:readline';
import WebSocket from 'ws';

const [endpoint, action, name, option] = process.argv.slice(2);
if (!endpoint || !name || !['create', 'join'].includes(action) ||
    (action === 'create' && !['timed', 'friendly'].includes(option)) ||
    (action === 'join' && !/^[a-f0-9]{12}$/i.test(option ?? ''))) {
  console.log('npm run play -- <wss://서버/api/game> create <닉네임> <timed|friendly>');
  console.log('npm run play -- <wss://서버/api/game> join <닉네임> <초대코드>');
  process.exit(1);
}
const url = new URL(endpoint);
if (url.protocol !== 'wss:' && !(url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
  throw Error('원격 서버에는 wss://가 필요합니다.');
}
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
let ws;
let session;
let lastChat = 0;
let lastGame = '';
let quitting = false;
let retrySince;
let timer;
const print = text => {
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[2K');
  console.log(text);
  if (process.stdout.isTTY && !quitting) rl.prompt(true);
};
function stop() {
  quitting = true;
  clearTimeout(timer);
  ws?.close();
  rl.close();
}
function send(message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function connect() {
  ws = new WebSocket(url, { handshakeTimeout: 5000 });
  ws.on('open', () => send(session
    ? { type: 'join', code: session.code, name, token: session.token }
    : { type: action, name, code: option?.toUpperCase(), mode: option }));
  ws.on('error', () => {});
  ws.on('close', (code) => {
    if (quitting) return stop();
    retrySince ??= Date.now();
    if (!session || code === 4001 || Date.now() - retrySince > 55_000) {
      print('서버 연결이 종료되었습니다.');
      return stop();
    }
    timer = setTimeout(connect, 1500);
  });
  ws.on('message', data => {
    const message = JSON.parse(data);
    if (message.type === 'error') {
      print(message.message);
      if (!session || retrySince) stop();
      return;
    }
    if (message.type === 'joined') {
      session = message;
      retrySince = undefined;
      print('초대 코드 ' + message.code);
      print('참가 명령  npm run play -- "' + url.href + '" join "닉네임" ' + message.code);
      return;
    }
    if (message.type !== 'state') return;
    const { players, game, chat, host } = message;
    for (const item of chat) {
      if (item.id > lastChat) print(`[채팅] ${item.name}  ${item.value}`);
    }
    lastChat = chat.at(-1)?.id ?? 0;
    const summary = JSON.stringify([players, host, game]);
    if (summary === lastGame) return;
    lastGame = summary;
    const playerName = id => players.find(player => player.id === id)?.name ?? '퇴장한 참가자';
    print(`참가 ${players.length}/8  ${players.map(player => player.name + (player.id === host ? ' (방장)' : '')).join(', ')}`);
    if (game?.active) {
      const word = game.words.at(-1);
      const time = game.deadline ? ` · 남은 시간 약 ${Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000))}초` : '';
      print(`${word} → [${word.at(-1)}]  ${playerName(game.order[game.turn])} 차례${time}`);
    } else if (game) print(game.winner ? `승리  ${playerName(game.winner)}` : '라운드 종료');
  });
}
connect();
const tick = setInterval(() => { if (session && !retrySince) send({ type: 'tick' }); }, 1000);
rl.on('close', () => {
  clearInterval(tick);
  if (!quitting) stop();
});
rl.on('line', line => {
  const value = line.trim();
  if (value === '/help') print('/start  /pass  /end  /chat 메시지  /quit  또는 단어 입력');
  else if (value === '/quit') {
    quitting = true;
    send({ type: 'quit' });
    timer = setTimeout(stop, 1500);
  } else if (!value) return;
  else if (ws.readyState !== WebSocket.OPEN || !session || retrySince) print('연결을 기다려 주세요.');
  else if (value.startsWith('/chat ')) send({ type: 'chat', value: value.slice(6) });
  else if (['/start', '/pass', '/end'].includes(value)) send({ type: value.slice(1) });
  else if (value.startsWith('/')) print('명령 목록은 /help를 입력하세요.');
  else send({ type: 'word', value });
  if (!quitting) rl.prompt();
});
rl.prompt();

