import { createInterface } from 'node:readline';
import type { ClientMessage, GameId, Joined, JoinRequest, ServerMessage } from '../shared/protocol.d.ts';
const production = 'wss://molgame.vercel.app/api/game';
const args = process.argv.slice(2);
const endpoint = /^wss?:\/\//.test(args[0] ?? '') ? args.shift() : production;
const [action, name, option, gameId] = args;
const mode = option === 'timed' || option === 'friendly' || option === 'survival' ? option : undefined;
if (!endpoint || !name || !['create', 'join'].includes(action) ||
    (action === 'create' && !mode) ||
    (action === 'join' && !/^[a-f0-9]{12}$/i.test(option ?? ''))) {
  console.log('node molgame.mjs create <닉네임> <friendly|timed|survival> [게임 ID]');
  console.log('node molgame.mjs join <닉네임> <초대코드>');
  process.exit(1);
}
const url = new URL(endpoint);
if (url.protocol !== 'wss:' && !(url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
  throw Error('원격 서버에는 wss://가 필요합니다.');
}
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const request: JoinRequest = action === 'create'
  ? { type: 'create', name, mode, gameId: gameId as GameId | undefined }
  : { type: 'join', name, code: option.toUpperCase() };
let ws: WebSocket;
let session: Joined | undefined;
let lastChat = 0;
let lastGame = '';
let quitting = false;
let retrySince: number | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let round: number | undefined;
let ready = false;
const print = (text: string) => {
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
function send(message: ClientMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function connect() {
  ws = new WebSocket(url);
  const startedAt = Date.now();
  const handshake = setTimeout(() => ws.close(), 8000);
  ws.addEventListener('open', () => send(session
    ? { type: 'join', code: session.code, name, token: session.token }
    : request));
  ws.addEventListener('close', ({ code }) => {
    clearTimeout(handshake);
    if (quitting) return stop();
    failures = Date.now() - startedAt < 10_000 ? failures + 1 : 0;
    retrySince ??= Date.now();
    if (!session || code === 4001 || failures >= 6 || Date.now() - retrySince > 55_000) {
      print('서버 연결이 종료되었습니다. 연결 종료 코드 ' + code);
      return stop();
    }
    timer = setTimeout(connect, Math.min(8000, 1000 * 2 ** failures));
  });
  ws.addEventListener('message', event => {
    const message: ServerMessage = JSON.parse(event.data);
    if (message.type === 'error') {
      print(message.message);
      if (!session || retrySince) stop();
      return;
    }
    if (message.type === 'joined') {
      clearTimeout(handshake);
      const firstJoin = !session;
      session = message;
      retrySince = undefined;
      if (firstJoin) {
        print('초대 코드 ' + message.code);
        print('참가 파일  https://molgame.vercel.app/molgame.mjs');
        const server = url.href === production ? '' : '"' + url.href + '" ';
        print('참가 명령  node .\\molgame.mjs ' + server + 'join "닉네임" ' + message.code);
      }
      return;
    }
    if (message.type !== 'state' || !session) return;
    const { players, game, chat, host } = message;
    round = game?.simultaneous ? game.round : undefined;
    const ownId = session.id;
    ready = players.find(player => player.id === ownId)?.ready === true;
    for (const item of chat) {
      if (item.id > lastChat) print(`[채팅] ${item.name}  ${item.value}`);
    }
    lastChat = chat.at(-1)?.id ?? 0;
    const summary = JSON.stringify([players, host, game]);
    if (summary === lastGame) return;
    lastGame = summary;
    const playerName = (id: string) => players.find(player => player.id === id)?.name ?? '퇴장한 참가자';
    print(`참가 ${players.length}/8  ${players.map(player => player.name + (player.id === host ? ' (방장)' : game?.active ? '' : player.ready ? ' (준비)' : ' (대기)')).join(', ')}`);
    if (game?.active) {
      const time = game.deadline ? ` · 남은 시간 약 ${Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000))}초` : '';
      const word = game.words.at(-1);
      const initials = game.simultaneous ? undefined : game.initials;
      const prompt = game.prompt ?? (word + ' → [' + (initials ?? [word?.at(-1)]).join(' / ') + ']');
      const turn = game.simultaneous ? `문제 ${game.round}/${game.total}` : playerName(game.order[game.turn]) + ' 차례';
      print(`${prompt}  ${turn}${time}`);
    } else if (game) {
      const result = game.winner ? `승리  ${playerName(game.winner)}` : '라운드 종료';
      print(result + (!game.simultaneous && game.endingWord ? ' · 마무리 단어 ' + game.endingWord : ''));
    }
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
  if (value === '/help') print('/ready  /start  /pass  /end  /chat 메시지  /quit  또는 단어 입력');
  else if (value === '/quit') {
    quitting = true;
    send({ type: 'quit' });
    timer = setTimeout(stop, 1500);
  } else if (!value) return;
  else if (ws.readyState !== WebSocket.OPEN || !session || retrySince) print('연결을 기다려 주세요.');
  else if (value.startsWith('/chat ')) send({ type: 'chat', value: value.slice(6) });
  else if (value === '/ready') send({ type: 'ready', ready: !ready });
  else if (value === '/start' || value === '/pass' || value === '/end') send({ type: value.slice(1) as 'start' | 'pass' | 'end' });
  else if (value.startsWith('/')) print('명령 목록은 /help를 입력하세요.');
  else send({ type: 'word', value, round });
  if (!quitting) rl.prompt();
});
rl.prompt();
