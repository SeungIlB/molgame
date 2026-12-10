import { ERROR_MESSAGE } from '../constants/errors.ts';
import { Redis } from 'ioredis';
import type { Room } from '../models/room.ts';

const ttl = 3600;
const namespace = 'molgame:room:';
const compareAndSet = `
local old = redis.call('GET', KEYS[1])
if (old or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
redis.call('PUBLISH', KEYS[1], ARGV[2])
return 1
`;

export function createRoomRepository(onUpdate: (code: string, room: Room) => void) {
  const url = process.env.REDIS_URL || process.env.KV_URL;
  const memory = new Map<string, { raw: string; expires: number }>();
  const redis = url ? new Redis(url, { maxRetriesPerRequest: 2 }) : null;
  const subscriber = redis?.duplicate();
  for (const connection of [redis, subscriber]) connection?.on('error', () => {});
  subscriber?.on('pmessage', (_pattern, key, value) => onUpdate(key.slice(namespace.length), JSON.parse(value)));
  const ready = subscriber ? subscriber.psubscribe(namespace + '*') : Promise.resolve();
  ready.catch(() => {});
  const local = (code: string) => {
    const item = memory.get(code);
    return item && item.expires > Date.now() ? item.raw : null;
  };
  if (!redis) setInterval(() => {
    for (const code of memory.keys()) if (!local(code)) memory.delete(code);
  }, 60_000).unref();
  return async function update(code: string, change: (state: Room | null) => Room | null): Promise<Room | null> {
    if (process.env.VERCEL && !redis) throw Error(ERROR_MESSAGE.STORAGE_UNCONFIGURED);
    await ready;
    for (let i = 0; i < 24; i++) {
      const key = namespace + code;
      const raw = redis ? await redis.get(key) : local(code);
      const state: Room | null = raw ? JSON.parse(raw) : null;
      const next = change(state);
      if (!next) return state;
      next.version = (state?.version ?? 0) + 1;
      const encoded = JSON.stringify(next);
      if (redis) {
        if (!await redis.eval(compareAndSet, 1, key, raw ?? '', encoded, ttl)) continue;
      } else {
        memory.set(code, { raw: encoded, expires: Date.now() + ttl * 1000 });
      }
      onUpdate(code, next);
      return next;
    }
    throw Error(ERROR_MESSAGE.CONCURRENT_REQUESTS);
  };
}

export type UpdateRoom = ReturnType<typeof createRoomRepository>;
