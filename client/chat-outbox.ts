import { MESSAGE } from '../shared/constants.ts';
import type { RoomCommand } from '../shared/protocol.d.ts';

const MAX_WAITING = 20;
const STALL_MS = 5_000;

/**
 * Keeps every chat message until the server confirms it, so one sent into a dying connection is sent again.
 * Messages go out one at a time to keep their order, and the server drops a number it has already stored.
 */
export function createChatOutbox(send: (message: RoomCommand) => boolean) {
  let waiting: { seq: number; value: string }[] = [];
  let sentAt = 0;
  let lastSeq = 0;
  const flush = () => {
    if (!sentAt && waiting.length && send({ type: MESSAGE.CHAT, ...waiting[0] })) sentAt = Date.now();
  };
  return {
    /** Returns the message's number, or null when too many are already waiting. */
    add(value: string) {
      if (waiting.length >= MAX_WAITING) return null;
      // Based on the time so that numbers keep growing after the page is reloaded.
      lastSeq = Math.max(lastSeq + 1, Date.now());
      waiting.push({ seq: lastSeq, value });
      flush();
      return lastSeq;
    },
    /** Returns the text if the message was still waiting. */
    settle(seq: number | undefined) {
      if (seq === undefined || waiting[0]?.seq !== seq) return null;
      const { value } = waiting[0];
      waiting.shift();
      sentAt = 0;
      flush();
      return value;
    },
    reconnected() {
      sentAt = 0;
      flush();
    },
    /** A connection can die without closing, for example when a laptop changes networks. */
    stalled: () => sentAt > 0 && Date.now() - sentAt > STALL_MS,
    clear() {
      waiting = [];
      sentAt = 0;
    },
  };
}
