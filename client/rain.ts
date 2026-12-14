import { NORMALIZATION, RAIN_GRACE_MS } from '../shared/constants.ts';
import type { RainDrop, RainView } from '../shared/protocol.d.ts';
import type { ServerClock } from './server-clock.ts';

/** Animates the falling words. `onMissed` runs once for each word the player lets through. */
export function createRainField(field: HTMLElement, clock: ServerClock, onMissed: () => void) {
  const elements = new Map<number, HTMLElement>();
  // Words typed here but not yet confirmed by the server.
  const pending = new Set<number>();
  const missed = new Set<number>();
  let game: RainView | null = null;
  let player = '';
  let cancel = () => {};

  function isCleared(drop: RainDrop) {
    if (!game) return true;
    if (!game.order.includes(player)) return game.order.every(id => game?.cleared[id]?.includes(drop.id));
    return pending.has(drop.id) || game.cleared[player].includes(drop.id);
  }

  function draw() {
    cancel = () => {};
    if (!game?.active) return;
    const now = clock.now();
    const height = field.clientHeight;
    const visible = game.drops.filter(drop => drop.at <= now && !isCleared(drop));
    for (const [id, element] of elements) {
      if (visible.some(drop => drop.id === id)) continue;
      element.remove();
      elements.delete(id);
    }
    for (const drop of visible) {
      let element = elements.get(drop.id);
      if (!element) {
        element = field.ownerDocument.createElement('span');
        element.textContent = drop.word;
        element.style.left = drop.x + '%';
        elements.set(drop.id, element);
        field.append(element);
      }
      const fallen = Math.min(1, (now - drop.at) / (drop.lands - drop.at));
      element.style.transform = `translate(-${drop.x}%, calc(${(fallen * height).toFixed(1)}px - ${(fallen * 100).toFixed(2)}%))`;
      element.classList.toggle('falling-low', fallen > .75);
      if (now > drop.lands + RAIN_GRACE_MS && game.order.includes(player) && !missed.has(drop.id)) {
        missed.add(drop.id);
        onMissed();
      }
    }
    // The field can move into the mini window, and only the visible window runs animation frames.
    const view = field.ownerDocument.defaultView;
    if (!view) return;
    const frame = view.requestAnimationFrame(draw);
    cancel = () => view.cancelAnimationFrame(frame);
  }

  function restart() {
    cancel();
    draw();
  }

  function clear() {
    cancel();
    for (const element of elements.values()) element.remove();
    elements.clear();
    pending.clear();
    missed.clear();
    game = null;
  }

  return {
    restart,
    clear,
    show(next: RainView, playerId: string) {
      const running = game?.active === true;
      game = next;
      player = playerId;
      if (!running) restart();
    },
    /** The server refused a word or the connection dropped, so stop assuming unconfirmed words are gone. */
    forgetPending() { pending.clear(); },
    find(value: string) {
      const word = value.trim().normalize(NORMALIZATION);
      const now = clock.now();
      return game?.drops.find(drop => drop.word === word && drop.at <= now && !isCleared(drop))?.id;
    },
    take(id: number) {
      pending.add(id);
      elements.get(id)?.remove();
      elements.delete(id);
    },
  };
}
