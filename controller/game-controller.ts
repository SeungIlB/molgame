import { ERROR_MESSAGE } from '../constants/errors.ts';
import { MESSAGE, RENEW_INTERVAL_MS, SESSION_REPLACED } from '../shared/constants.ts';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createRoomRepository } from '../repository/room-repository.ts';
import { createRoomService } from '../service/impl/room-service.ts';
import { createWordReportService, REPORT_DRAFT_READY, REPORT_RECEIVED } from '../service/impl/word-report-service.ts';
import type { IncomingMessage, Room, RoomSession } from '../models/room.ts';
import type { ServerMessage } from '../shared/protocol.d.ts';

class GameSocket extends WebSocket {
  session?: RoomSession;
  version = 0;
  renewed = 0;
  connected = 0;
  alive = true;
}

const HTTP_HEADERS = { 'content-type': 'text/plain; charset=utf-8' };
const HEALTH_RESPONSE = 'molgame Windows terminal game';
const FORWARDED_ADDRESS_HEADER = 'x-vercel-forwarded-for';
const CLOSE_NORMAL = 1000;
const CLOSE_POLICY_VIOLATION = 1008;
const CLOSE_REASONS = { REPLACED: 'session replaced', RATE_LIMIT: 'rate limit' } as const;
const HEARTBEAT_MS = 15_000;
const UNJOINED_TIMEOUT_MS = 30_000;
const CONNECTION_WINDOW_MS = 60_000;
const MAX_CONNECTIONS_PER_WINDOW = 60;
const MESSAGE_WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 40;
const MAX_PENDING_MESSAGES = 8;
const MAX_PAYLOAD_BYTES = 4096;
const MAX_BUFFERED_BYTES = 256_000;

const rooms = new Map<string, Set<GameSocket>>();
const server = createServer((_req, res) => {
  res.writeHead(200, HTTP_HEADERS);
  res.end(HEALTH_RESPONSE);
});
const sockets = new WebSocketServer({ server, WebSocket: GameSocket, maxPayload: MAX_PAYLOAD_BYTES });
const send = (ws: GameSocket, message: ServerMessage) => {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_BUFFERED_BYTES) ws.send(JSON.stringify(message));
};
function snapshot(ws: GameSocket, state: Room) {
  if (ws.version >= state.version) return;
  ws.version = state.version;
  send(ws, service.snapshot(state));
}
const repository = createRoomRepository((code, state) => {
  for (const ws of rooms.get(code) ?? []) snapshot(ws, state);
});
const service = createRoomService(repository.update);
const reportWord = createWordReportService(service.read, repository.reserveReport);

function describe(error: unknown, fallback: string) {
  const detail = error instanceof Error ? error.message : '';
  return /[가-힣]/.test(detail) ? detail : fallback;
}

function detach(ws: GameSocket) {
  const code = ws.session?.code;
  if (!code) return;
  const peers = rooms.get(code);
  peers?.delete(ws);
  if (peers?.size === 0) rooms.delete(code);
}

async function dispatch(ws: GameSocket, message: IncomingMessage) {
  const now = Date.now();
  if (!ws.session) {
    const session = await service.join(message);
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.session = session;
    ws.renewed = now;
    const peers = rooms.get(session.code) ?? new Set<GameSocket>();
    for (const peer of peers) if (peer.session?.id === session.id) peer.close(SESSION_REPLACED, CLOSE_REASONS.REPLACED);
    peers.add(ws);
    rooms.set(session.code, peers);
    send(ws, { type: MESSAGE.JOINED, ...session });
    const latest = await service.read(session.code);
    if (latest) snapshot(ws, latest);
    return;
  }
  if (message.type === MESSAGE.REPORT_WORD) {
    try {
      const draftUrl = await reportWord(ws.session, message.value, message.gameId, message.topic, now);
      send(ws, { type: MESSAGE.WORD_REPORT_RESULT, ok: true, draftUrl, message: draftUrl ? REPORT_DRAFT_READY : REPORT_RECEIVED });
    } catch (error) {
      send(ws, { type: MESSAGE.WORD_REPORT_RESULT, ok: false, message: describe(error, ERROR_MESSAGE.REPORT_FAILED) });
    }
    return;
  }
  const chatSeq = message.type === MESSAGE.CHAT && typeof message.seq === 'number' ? message.seq : undefined;
  try {
    const latest = await service.dispatch(ws.session, message, ws.renewed, now);
    // Catches up a player whose instance missed an update, even when this message changed nothing.
    if (latest) snapshot(ws, latest);
  } catch (error) {
    if (chatSeq === undefined) throw error;
    send(ws, { type: MESSAGE.CHAT_RESULT, seq: chatSeq, ok: false, message: describe(error, ERROR_MESSAGE.REQUEST_FAILED) });
    return;
  }
  if (chatSeq !== undefined) send(ws, { type: MESSAGE.CHAT_RESULT, seq: chatSeq, ok: true });
  const routine = message.type === MESSAGE.TICK || message.type === MESSAGE.PROGRESS;
  if (!routine || now - ws.renewed >= RENEW_INTERVAL_MS) ws.renewed = now;
  if (message.type === MESSAGE.QUIT) ws.close(CLOSE_NORMAL);
}

const attempts = new Map<string | undefined, { count: number; until: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [address, entry] of attempts) if (entry.until <= now) attempts.delete(address);
  for (const ws of sockets.clients) {
    if (!ws.alive || (!ws.session && now - ws.connected > UNJOINED_TIMEOUT_MS)) ws.terminate();
    else {
      ws.alive = false;
      ws.ping();
    }
  }
}, HEARTBEAT_MS).unref();

sockets.on('connection', (ws, req) => {
  const forwarded = process.env.VERCEL ? req.headers[FORWARDED_ADDRESS_HEADER] : undefined;
  const address = (Array.isArray(forwarded) ? forwarded[0] : forwarded) ?? req.socket.remoteAddress;
  const now = Date.now();
  const previous = attempts.get(address);
  const entry = previous && previous.until > now ? previous : { count: 0, until: now + CONNECTION_WINDOW_MS };
  attempts.set(address, entry);
  if (++entry.count > MAX_CONNECTIONS_PER_WINDOW) return ws.close(CLOSE_POLICY_VIOLATION, CLOSE_REASONS.RATE_LIMIT);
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
    if (Date.now() - windowStart >= MESSAGE_WINDOW_MS) {
      windowStart = Date.now();
      count = 0;
    }
    if (++count > MAX_MESSAGES_PER_WINDOW || pending >= MAX_PENDING_MESSAGES) return ws.close(CLOSE_POLICY_VIOLATION, CLOSE_REASONS.RATE_LIMIT);
    pending++;
    queue = queue.then(async () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const message: unknown = JSON.parse(data.toString());
      if (!message || typeof message !== 'object' || !('type' in message) || typeof message.type !== 'string') {
        throw Error(ERROR_MESSAGE.INVALID_MESSAGE);
      }
      await dispatch(ws, message as IncomingMessage);
    }).catch((error: unknown) => {
      send(ws, { type: MESSAGE.ERROR, message: describe(error, ERROR_MESSAGE.REQUEST_FAILED) });
    }).finally(() => { pending--; });
  });
});
export default server;
