import { MESSAGE, NORMALIZATION } from '../shared/constants.ts';
import type { InstallView, RoomCommand } from '../shared/protocol.d.ts';
import type { ServerClock } from './server-clock.ts';
import { TEXT } from './text.ts';

const FRAME_MS = 80;
const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const compoundVowels = new Set([9, 10, 11, 14, 15, 16, 19]);
const compoundCodas = new Set([3, 5, 6, 9, 10, 11, 12, 13, 14, 15, 18]);

/** Key presses on a Korean keyboard, which is how typing speed is usually quoted. */
function strokes(text: string) {
  let total = 0;
  for (const character of text) {
    const code = character.charCodeAt(0) - 0xac00;
    if (code < 0 || code >= 11172) { total++; continue; }
    const coda = code % 28;
    total += 1 + (compoundVowels.has(Math.floor(code % 588 / 28)) ? 2 : 1) + (coda ? compoundCodas.has(coda) ? 2 : 1 : 0);
  }
  return total;
}

const typedText = (game: InstallView, line: number, typed: number) =>
  game.lines.slice(0, line).join('') + (game.lines[line] ?? '').slice(0, typed);

export function installSpeed(game: InstallView, id: string, now: number) {
  const { line, typed, finishedAt } = game.progress[id];
  const elapsed = (finishedAt ?? now) - game.startsAt;
  return elapsed < 1_000 ? 0 : Math.round(strokes(typedText(game, line, typed)) * 60_000 / elapsed);
}

export function installResult(game: InstallView, id: string) {
  const { place, finishedAt } = game.progress[id];
  return place && finishedAt ? place + TEXT.INSTALL_PLACE_SUFFIX + ' ' + ((finishedAt - game.startsAt) / 1000).toFixed(1) + TEXT.SECONDS_SUFFIX : '';
}

export function installPercent(game: InstallView, id: string) {
  const { line, typed } = game.progress[id];
  return Math.floor(typedText(game, line, typed).length * 100 / game.lines.join('').length);
}

type Lane = Record<'row' | 'spinner' | 'name' | 'state' | 'bar' | 'percent' | 'rate', HTMLElement> & { shown: number };

/** Draws the race as a package install and follows what the player types. */
export function createInstallScreen(field: HTMLElement, input: HTMLInputElement, clock: ServerClock, send: (message: RoomCommand) => boolean) {
  const create = (className: string, parent: HTMLElement, tag = 'div') => {
    const element = field.ownerDocument.createElement(tag);
    element.className = className;
    parent.append(element);
    return element;
  };
  const command = create('install-command', field);
  const bars = create('install-bars', field);
  const text = create('install-text', field);
  text.dataset.typingPrompt = '';
  const lanes = new Map<string, Lane>();
  let game: InstallView | null = null;
  let player = '';
  let nameOf = (id: string) => id;
  // The player's own position runs ahead of the server's copy by one round trip.
  let line = 0;
  let typed = 0;
  let typo = false;
  let sent = '';
  let sentAt = 0;
  let drawnAt = 0;
  let resend = false;
  let rollback = false;
  let cancel = () => {};

  const racing = () => !!game?.active && !!game.progress[player] && line < game.lines.length;

  function renderText() {
    if (!game) return;
    text.replaceChildren(...game.lines.map((content, index) => {
      const row = field.ownerDocument.createElement('p');
      const part = (className: string, value: string) => { create(className, row, 'span').textContent = value; };
      part('install-tag', 'npm notice ');
      const watching = !game?.progress[player];
      row.className = watching || index > line ? 'next' : index < line ? 'done' : 'now';
      if (row.className !== 'now') part('', content);
      else {
        const wrong = typo ? Math.max(1, input.value.trimStart().length - typed) : 0;
        part('typed', content.slice(0, typed));
        part('wrong', content.slice(typed, typed + wrong));
        part('', content.slice(typed + wrong));
      }
      return row;
    }));
  }

  function setLocal(next: number) {
    line = next;
    typed = 0;
    typo = false;
    renderText();
  }

  function lane(id: string) {
    const existing = lanes.get(id);
    if (existing) return existing;
    const row = create('install-lane', bars);
    const cell = (className: string) => create('install-' + className, row, 'span');
    const created: Lane = { row, spinner: cell('spinner'), name: cell('name'), state: cell('state'), bar: cell('bar'),
      percent: cell('percent'), rate: cell('rate'), shown: 0 };
    lanes.set(id, created);
    return created;
  }

  function measureCharacter() {
    const probe = create('', bars, 'span');
    probe.textContent = '='.repeat(20);
    const width = probe.getBoundingClientRect().width / 20;
    probe.remove();
    return width || 8;
  }

  function reportProgress(now: number) {
    if (!game || !racing()) return;
    const next = [line, typed, typo].join();
    // Every update is stored and sent to the whole room, so a full room reports less often.
    if (next === sent || now - sentAt < (game.order.length > 4 ? 1_000 : 500)) return;
    if (send({ type: MESSAGE.PROGRESS, line, typed, typo })) {
      sent = next;
      sentAt = now;
    }
  }

  function drawLanes(now: number, elapsed: number) {
    if (!game) return;
    const started = now >= game.startsAt;
    const total = game.lines.join('').length;
    for (const [id, { row }] of lanes) {
      if (game.progress[id]) continue;
      row.remove();
      lanes.delete(id);
    }
    const current = game.order.map(id => ({ id, cells: lane(id) }));
    const character = measureCharacter();
    const width = current[0] ? Math.max(8, Math.floor(current[0].cells.bar.clientWidth / character) - 3) : 0;
    for (const { id, cells } of current) {
      const own = id === player;
      const state = own ? { ...game.progress[id], line, typed, typo } : game.progress[id];
      const view = { ...game, progress: { ...game.progress, [id]: state } };
      const target = typedText(game, state.line, state.typed).length / total;
      cells.shown += (target - cells.shown) * Math.min(1, elapsed / (own ? 120 : 450));
      if (Math.abs(target - cells.shown) < .002) cells.shown = target;
      const filled = Math.round(cells.shown * width);
      const finished = state.line >= game.lines.length;
      cells.row.className = 'install-lane' + (own ? ' own' : '') + (finished ? ' finished' : state.typo ? ' typo' : '');
      cells.spinner.textContent = finished ? '✔' : SPINNER[Math.floor(now / FRAME_MS) % SPINNER.length];
      cells.name.textContent = nameOf(id);
      cells.state.textContent = finished ? 'Installed' : !started ? 'Resolving' : state.typo ? 'Retrying' : 'Downloading';
      cells.bar.textContent = '[' + '='.repeat(filled) + (filled < width ? '>' + ' '.repeat(width - filled) : '=') + ']';
      cells.percent.textContent = Math.floor(cells.shown * 100) + '%';
      cells.rate.textContent = installResult(game, id) || (started ? installSpeed(view, id, now) : 0) + ' kB/s';
    }
  }

  function draw() {
    cancel = () => {};
    if (!game?.active) return;
    const now = clock.now();
    if (now - drawnAt >= FRAME_MS) {
      const waiting = Math.ceil((game.startsAt - now) / 1000);
      const remaining = Math.max(0, Math.ceil(((game.deadline ?? now) - now) / 1000));
      const someoneFinished = Object.values(game.progress).some(own => own.place);
      input.readOnly = waiting > 0;
      command.textContent = '$ npm install' + (waiting > 0 ? '   ' + waiting + TEXT.INSTALL_COUNTDOWN_SUFFIX
        : someoneFinished || remaining <= 30 ? '   ' + TEXT.INSTALL_REMAINING_PREFIX + remaining + TEXT.SECONDS_SUFFIX : '');
      drawLanes(now, drawnAt ? now - drawnAt : 0);
      reportProgress(now);
      drawnAt = now;
    }
    // The screen can move into the mini window, and only the visible window runs animation frames.
    const view = field.ownerDocument.defaultView;
    if (!view) return;
    const frame = view.requestAnimationFrame(draw);
    cancel = () => view.cancelAnimationFrame(frame);
  }

  return {
    restart() {
      cancel();
      drawnAt = 0;
      draw();
    },
    clear() {
      if (!game) return;
      cancel();
      for (const { row } of lanes.values()) row.remove();
      lanes.clear();
      text.replaceChildren();
      input.readOnly = false;
      input.value = '';
      game = null;
    },
    show(next: InstallView, playerId: string, name: (id: string) => string) {
      const fresh = game?.startsAt !== next.startsAt;
      game = next;
      player = playerId;
      nameOf = name;
      const confirmed = next.progress[player]?.line ?? 0;
      if (fresh || rollback && confirmed < line) {
        sent = '';
        input.value = '';
        setLocal(confirmed);
      } else if (resend) {
        // Lines finished while the connection was down never reached the server.
        for (let index = confirmed; index < line; index++) send({ type: MESSAGE.WORD, value: next.lines[index], round: index });
        if (confirmed > line) setLocal(confirmed);
        sent = '';
      }
      resend = rollback = false;
      if (fresh) this.restart();
    },
    /** Compares the input with the current line and moves on as soon as the line is complete. */
    type(composing: boolean) {
      if (!game || !racing() || clock.now() < game.startsAt) return;
      const value = input.value.trimStart().normalize(NORMALIZATION);
      const target = game.lines[line];
      if (value === target && !composing) {
        send({ type: MESSAGE.WORD, value, round: line });
        input.value = '';
        setLocal(line + 1);
        return;
      }
      typed = 0;
      while (typed < value.length && value[typed] === target[typed]) typed++;
      // The syllable still being composed may yet turn into the right one.
      typo = typed < value.length - (composing ? 1 : 0);
      typed = Math.min(typed, target.length - 1);
      renderText();
    },
    reconnected() { resend = true; },
    /** The server refused something, so return to the last line it confirmed. */
    refused() { rollback = true; },
    reportedRecently: () => !!game && clock.now() - sentAt < 1_000,
  };
}
