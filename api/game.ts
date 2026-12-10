import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createStore } from '../store.ts';
import { wordchain } from '../wordchain.ts';
import { hunmin } from '../games/hunmin.ts';
import { typing } from '../games/typing.ts';
import { quiz } from '../games/quiz.ts';
import { topics } from '../games/topics.ts';
import type { GameRules, Room } from '../server-types.ts';
import type { GameId, ServerMessage } from '../shared/protocol.d.ts';

interface IncomingMessage {
  type: string;
  [field: string]: unknown;
}

class GameSocket extends WebSocket {
  code?: string;
  token?: string;
  id?: string;
  version = 0;
  renewed = 0;
  connected = 0;
  alive = true;
}

const games: Record<GameId, GameRules> = { wordchain, hunmin, typing, quiz, topics };
const lease = 60_000;
const rooms = new Map<string, Set<GameSocket>>();
const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('molgame Windows terminal game');
});
const sockets = new WebSocketServer({ server, WebSocket: GameSocket, maxPayload: 4096 });
const send = (ws: GameSocket, message: ServerMessage) => {
  if (ws.readyState === 1 && ws.bufferedAmount < 256_000) ws.send(JSON.stringify(message));
};
function snapshot(ws: GameSocket, state: Room) {
  if (ws.version >= state.version) return;
  ws.version = state.version;
  const { players, game, ...rest } = state;
  const rules = games[state.gameId];
  const lastWord = game?.active ? game.words.at(-1) : undefined;
  const initials = lastWord && rules.allowedInitials?.(lastWord);
  const view = rules.view ? rules.view(game) : game?.simultaneous ? null : game;
  send(ws, { type: 'state', ...rest, game: view && !view.simultaneous && initials ? { ...view, initials } : view,
    players: players.map(({ id, name, ready }) => ({ id, name, ready: ready === true })) });
}
const update = createStore((code, state) => {
  for (const ws of rooms.get(code) ?? []) snapshot(ws, state);
});

function sweep(room: Room, now: number) {
  const rules = games[room.gameId];
  const expired = room.players.filter(player => player.until <= now);
  room.players = room.players.filter(player => player.until > now);
  for (const player of expired) rules.leave(room.game, player.id, now);
  if (!room.players.some(player => player.id === room.host)) room.host = room.players[0]?.id ?? null;
  const elapsed = room.game?.active && room.game.deadline && room.game.deadline <= now;
  rules.tick(room.game, now);
  return expired.length > 0 || elapsed;
}

function detach(ws: GameSocket) {
  const code = ws.code;
  if (!code) return;
  const peers = rooms.get(code);
  peers?.delete(ws);
  if (peers?.size === 0) rooms.delete(code);
}

function gameSettings(gameId: unknown, mode: unknown, technicalWords: unknown): Pick<Room, 'gameId' | 'mode' | 'technicalWords'> {
  if (typeof gameId !== 'string' || !Object.hasOwn(games, gameId)) throw Error('게임 종류를 확인해 주세요.');
  const selected = gameId as GameId;
  return { gameId: selected, mode: games[selected].race ? 'race' :
    mode === 'timed' || mode === 'survival' ? mode : 'friendly',
    technicalWords: selected === 'wordchain' && technicalWords === true };
}

async function dispatch(ws: GameSocket, message: IncomingMessage) {
  const { type } = message;
  const now = Date.now();
  const value = typeof message.value === 'string' ? message.value.trim() : '';
  if (!ws.code) {
    if (!['create', 'join'].includes(type)) throw Error('방을 먼저 선택하세요.');
    const name = typeof message.name === 'string' ? message.name.trim() : '';
    if (!/^[\p{L}\p{N}_ -]{1,20}$/u.test(name)) throw Error('닉네임은 1~20자의 문자, 숫자, 공백을 사용하세요.');
    const code = type === 'create' ? randomBytes(6).toString('hex').toUpperCase() : message.code;
    if (typeof code !== 'string' || !/^[A-F0-9]{12}$/.test(code)) throw Error('초대 코드가 올바르지 않습니다.');
    const token = randomBytes(32).toString('hex');
    const id = randomBytes(8).toString('hex');
    const resumeToken = message.token;
    const state = await update(code, room => {
      if (type === 'create') {
        if (room) throw Error('방을 다시 생성해 주세요.');
        const settings = gameSettings(message.gameId ?? 'wordchain', message.mode, message.technicalWords);
        room = { host: null, players: [], ...settings, game: null, chat: [], chatId: 0, version: 0 };
      }
      if (!room) throw Error('방을 찾을 수 없습니다.');
      sweep(room, now);
      if (resumeToken) {
        const player = room.players.find(item => item.token === resumeToken);
        if (!player) throw Error('재접속 시간이 만료되었습니다.');
        player.until = now + lease;
        return room;
      }
      if (room.players.length >= 8) throw Error('방이 가득 찼습니다.');
      if (room.players.some(player => player.name === name)) throw Error('이미 사용 중인 닉네임입니다.');
      room.players.push({ name, id, token, until: now + lease });
      room.host ??= id;
      return room;
    });
    if (ws.readyState !== 1) return;
    const player = state?.players.find(player => player.token === (resumeToken || token));
    if (!player) throw Error('참가 정보가 만료되었습니다.');
    ws.code = code;
    ws.token = player.token;
    ws.id = player.id;
    ws.renewed = now;
    const peers = rooms.get(code) ?? new Set<GameSocket>();
    for (const peer of peers) if (peer.id === ws.id) peer.close(4001, 'session replaced');
    peers.add(ws);
    rooms.set(code, peers);
    send(ws, { type: 'joined', code, token: ws.token, id: ws.id });
    const latest = await update(code, () => null);
    if (latest) snapshot(ws, latest);
    return;
  }

  await update(ws.code, room => {
    if (!room) throw Error('방이 만료되었습니다.');
    const changed = sweep(room, now);
    const player = room.players.find(item => item.token === ws.token);
    if (!player) throw Error('참가 정보가 만료되었습니다.');
    if (type === 'tick' && !changed && now - ws.renewed < 20_000) return null;
    const rules = games[room.gameId];
    if (['start', 'end', 'configure'].includes(type) && player.id !== room.host) throw Error('방장만 사용할 수 있습니다.');
    switch (type) {
      case 'tick': break;
      case 'quit':
        room.players = room.players.filter(item => item !== player);
        if (room.host === player.id) room.host = room.players[0]?.id ?? null;
        rules.leave(room.game, player.id, now);
        break;
      case 'chat':
        if (!value || value.length > 240 || /[\p{C}\p{Zl}\p{Zp}]/u.test(value)) throw Error('채팅은 1~240자의 일반 텍스트로 입력하세요.');
        room.chat.push({ id: ++room.chatId, name: player.name, value });
        room.chat = room.chat.slice(-30);
        break;
      case 'ready':
        if (player.id === room.host || room.game?.active) throw Error('대기 중인 참가자만 준비 상태를 변경할 수 있습니다.');
        if (typeof message.ready !== 'boolean') throw Error('준비 상태를 확인해 주세요.');
        player.ready = message.ready;
        break;
      case 'start':
        if (room.game?.active || room.players.length < 2) throw Error('대기 중인 참가자가 두 명 이상 필요합니다.');
        if (room.players.some(item => item.id !== room.host && item.ready !== true)) {
          throw Error('모든 참가자가 준비해야 게임을 시작할 수 있습니다.');
        }
        room.game = rules.start(room.mode, room.players.map(item => item.id), now, { technicalWords: room.technicalWords });
        for (const item of room.players) item.ready = false;
        break;
      case 'configure': {
        if (room.game?.active) throw Error('라운드를 종료한 뒤 게임을 변경하세요.');
        const settings = gameSettings(message.gameId, message.mode, message.technicalWords ?? room.technicalWords);
        if (settings.gameId !== room.gameId || settings.mode !== room.mode ||
            settings.technicalWords !== (room.technicalWords === true)) {
          Object.assign(room, settings, { game: null });
          for (const item of room.players) item.ready = false;
        }
        break;
      }
      case 'end':
        if (!room.game?.active) throw Error('진행 중인 라운드가 없습니다.');
        rules.end(room.game);
        break;
      case 'word':
      case 'pass':
        if (changed) throw Error('차례가 변경되었습니다. 상태를 확인하세요.');
        rules.submit(room.game, player.id, type, value, now, typeof message.round === 'number' ? message.round : undefined);
        break;
      default: throw Error('알 수 없는 명령입니다.');
    }
    if (type !== 'quit') player.until = now + lease;
    return room;
  });
  if (type !== 'tick' || now - ws.renewed >= 20_000) ws.renewed = now;
  if (type === 'quit') ws.close(1000);
}

const attempts = new Map<string | undefined, { count: number; until: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [address, entry] of attempts) if (entry.until <= now) attempts.delete(address);
  for (const ws of sockets.clients) {
    if (!ws.alive || (!ws.code && now - ws.connected > 30_000)) ws.terminate();
    else {
      ws.alive = false;
      ws.ping();
    }
  }
}, 15_000).unref();

sockets.on('connection', (ws, req) => {
  const forwarded = process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] : undefined;
  const address = (Array.isArray(forwarded) ? forwarded[0] : forwarded) ?? req.socket.remoteAddress;
  const now = Date.now();
  const previous = attempts.get(address);
  const entry = previous && previous.until > now ? previous : { count: 0, until: now + 60_000 };
  attempts.set(address, entry);
  if (++entry.count > 60) return ws.close(1008, 'rate limit');
  ws.alive = true;
  ws.connected = now;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => detach(ws));
  let pending = 0;
  let windowStart = now;
  let count = 0;
  let queue = Promise.resolve();
  ws.on('message', data => {
    if (Date.now() - windowStart >= 10_000) {
      windowStart = Date.now();
      count = 0;
    }
    if (++count > 40 || pending >= 8) return ws.close(1008, 'rate limit');
    pending++;
    queue = queue.then(async () => {
      if (ws.readyState !== 1) return;
      const message: unknown = JSON.parse(data.toString());
      if (!message || typeof message !== 'object' || !('type' in message) || typeof message.type !== 'string') {
        throw Error('메시지 형식이 올바르지 않습니다.');
      }
      await dispatch(ws, message as IncomingMessage);
    }).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : '';
      send(ws, { type: 'error', message: /[가-힣]/.test(detail) ? detail : '요청을 처리할 수 없습니다.' });
    }).finally(() => { pending--; });
  });
});
export default server;
