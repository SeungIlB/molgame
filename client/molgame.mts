import { TEXT } from './text.ts';
import { GAME_PATH, HANDSHAKE_MS, INVITE_CODE, LOCAL_SOCKET_PROTOCOL, MAX_PLAYERS, MESSAGE, PRODUCTION_ORIGIN, RECONNECT_WINDOW_MS, ROOM_MODE, SECURE_SOCKET_PROTOCOL, SESSION_REPLACED } from '../shared/constants.ts';
import { createInterface } from 'node:readline';
import { createChatOutbox } from './chat-outbox.ts';
import type { ClientMessage, GameId, Joined, JoinRequest, ServerMessage } from '../shared/protocol.d.ts';
const production = PRODUCTION_ORIGIN.replace('https:', SECURE_SOCKET_PROTOCOL) + GAME_PATH;
const args = process.argv.slice(2);
const endpoint = /^wss?:\/\//.test(args[0] ?? '') ? args.shift() : production;
const [action, name, option, gameId] = args;
const mode = option === ROOM_MODE.TIMED || option === ROOM_MODE.FRIENDLY || option === ROOM_MODE.SURVIVAL ? option : undefined;
if (!endpoint || !name || (action !== MESSAGE.CREATE && action !== MESSAGE.JOIN) ||
    (action === MESSAGE.CREATE && !mode) ||
    (action === MESSAGE.JOIN && !INVITE_CODE.test(option?.toUpperCase() ?? ''))) {
  console.log('node molgame.mjs create <닉네임> <friendly|timed|survival> [게임 ID]');
  console.log('node molgame.mjs join <닉네임> <초대코드>');
  process.exit(1);
}
const url = new URL(endpoint);
if (url.protocol !== SECURE_SOCKET_PROTOCOL && !(url.protocol === LOCAL_SOCKET_PROTOCOL && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
  throw Error(TEXT.SECURE_SOCKET_REQUIRED);
}
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
const request: JoinRequest = action === MESSAGE.CREATE
  ? { type: MESSAGE.CREATE, name, mode, gameId: gameId as GameId | undefined }
  : { type: MESSAGE.JOIN, name, code: option.toUpperCase() };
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
const chatOutbox = createChatOutbox(message => !!session && !retrySince && send(message));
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
  if (ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(message));
  return true;
}
function connect() {
  ws = new WebSocket(url);
  const startedAt = Date.now();
  const handshake = setTimeout(() => ws.close(), HANDSHAKE_MS);
  ws.addEventListener('open', () => send(session
    ? { type: MESSAGE.JOIN, code: session.code, name, token: session.token }
    : request));
  ws.addEventListener('close', ({ code }) => {
    clearTimeout(handshake);
    if (quitting) return stop();
    failures = Date.now() - startedAt < 10_000 ? failures + 1 : 0;
    retrySince ??= Date.now();
    if (!session || code === SESSION_REPLACED || failures >= 6 || Date.now() - retrySince > RECONNECT_WINDOW_MS) {
      print(TEXT.SOCKET_CLOSED_PREFIX + code);
      return stop();
    }
    timer = setTimeout(connect, Math.min(8000, 1000 * 2 ** failures));
  });
  ws.addEventListener('message', event => {
    const message: ServerMessage = JSON.parse(event.data);
    if (message.type === MESSAGE.CHAT_RESULT) {
      chatOutbox.settle(message.seq);
      if (!message.ok) print(message.message);
      return;
    }
    if (message.type === MESSAGE.ERROR) {
      print(message.message);
      if (!session || retrySince) stop();
      return;
    }
    if (message.type === MESSAGE.JOINED) {
      clearTimeout(handshake);
      const firstJoin = !session;
      session = message;
      retrySince = undefined;
      chatOutbox.reconnected();
      if (firstJoin) {
        print(TEXT.INVITE_CODE_PREFIX + message.code);
        print(TEXT.JOIN_FILE_PREFIX + PRODUCTION_ORIGIN + '/molgame.mjs');
        const server = url.href === production ? '' : '"' + url.href + '" ';
        print('참가 명령  node .\\molgame.mjs ' + server + 'join "닉네임" ' + message.code);
      }
      return;
    }
    if (message.type !== MESSAGE.STATE || !session) return;
    const { players, game, chat, host } = message;
    const ownId = session.id;
    const ownInstall = game?.installing && game.active ? game.progress[ownId] : undefined;
    round = ownInstall ? ownInstall.line : game?.simultaneous && !game.falling && !game.installing ? game.round : undefined;
    ready = players.find(player => player.id === ownId)?.ready === true;
    for (const item of chat) {
      if (item.id > lastChat) print(`[채팅] ${item.name}  ${item.value}`);
    }
    lastChat = chat.at(-1)?.id ?? 0;
    const summary = JSON.stringify([players, host, game?.falling ? [game.active, game.lives, game.winner] :
      game?.installing ? [game.active, Object.entries(game.progress).map(([id, own]) => [id, own.line]), game.winner] : game]);
    if (summary === lastGame) return;
    lastGame = summary;
    const playerName = (id: string) => players.find(player => player.id === id)?.name ?? TEXT.FORMER_PLAYER;
    print(`참가 ${players.length}/${MAX_PLAYERS}  ${players.map(player => player.name + (player.id === host ? ' (방장)' : game?.active ? '' : player.ready ? ' (준비)' : ' (대기)')).join(', ')}`);
    print(players.map(player => player.name + ' ' + (player.wins ?? 0) + TEXT.WINS_SUFFIX).join(' · '));
    if (game?.falling && game.active) {
      print(TEXT.RAIN_WEB_ONLY + Object.entries(game.lives)
        .map(([id, lives]) => playerName(id) + ' ' + (lives ? TEXT.RAIN_LIVES_PREFIX + lives : TEXT.RAIN_OUT)).join(' · '));
    } else if (game?.installing && game.active) {
      print(Object.entries(game.progress).map(([id, own]) => playerName(id) + ' ' + own.line + '/' + game.lines.length).join(' · '));
      if (ownInstall && !ownInstall.place) print(game.lines[ownInstall.line]);
    } else if (game?.active && !game.falling && !game.installing) {
      const time = game.deadline ? ` · 남은 시간 약 ${Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000))}초` : '';
      const word = game.words.at(-1);
      const initials = game.simultaneous ? undefined : game.initials;
      const prompt = game.prompt ?? (word + ' → [' + (initials ?? [word?.at(-1)]).join(' / ') + ']');
      const turn = game.simultaneous
        ? TEXT.QUESTION_PREFIX + game.round + (game.total === null ? '' : '/' + game.total)
        : playerName(game.order[game.turn]) + ' 차례';
      print(`${prompt}  ${turn}${time}`);
    } else if (game) {
      const result = game.winner ? `승리  ${playerName(game.winner)}` : TEXT.ROUND_ENDED;
      print(result + (!game.simultaneous && game.endingWord ? TEXT.ENDING_WORD_PREFIX + game.endingWord : ''));
    }
  });
}
connect();
const tick = setInterval(() => { if (session && !retrySince) send({ type: MESSAGE.TICK }); }, 1000);
rl.on('close', () => {
  clearInterval(tick);
  if (!quitting) stop();
});
rl.on('line', line => {
  const value = line.trim();
  if (value === '/help') print(TEXT.CLI_HELP);
  else if (value === '/quit') {
    quitting = true;
    send({ type: MESSAGE.QUIT });
    timer = setTimeout(stop, 1500);
  } else if (!value) return;
  else if (session && value.startsWith('/chat ')) {
    if (chatOutbox.add(value.slice(6).trim()) === null) print(TEXT.WAIT_FOR_CONNECTION);
  }
  else if (ws.readyState !== WebSocket.OPEN || !session || retrySince) print(TEXT.WAIT_FOR_CONNECTION);
  else if (value === '/ready') send({ type: MESSAGE.READY, ready: !ready });
  else if (value === '/start' || value === '/pass' || value === '/end') send({ type: value.slice(1) as typeof MESSAGE.START | typeof MESSAGE.PASS | typeof MESSAGE.END });
  else if (value.startsWith('/')) print(TEXT.USE_HELP);
  else send({ type: MESSAGE.WORD, value, round });
  if (!quitting) rl.prompt();
});
rl.prompt();
