/** Follows the server's clock, because the player's own computer may be set a few minutes off. */
export function createServerClock() {
  // Messages only ever arrive late, so the largest difference seen is the closest to the real offset.
  let offset = -Infinity;
  return {
    sync(serverTime: number) { offset = Math.max(offset, serverTime - Date.now()); },
    /** A new connection may go through a different server with its own clock. */
    reset() { offset = -Infinity; },
    now: () => Date.now() + (Number.isFinite(offset) ? offset : 0),
  };
}

export type ServerClock = ReturnType<typeof createServerClock>;
