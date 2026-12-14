import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RoomCommand } from '../shared/protocol.d.ts';
import { createChatOutbox } from './chat-outbox.ts';

test('chat waits for confirmation and is sent again after a reconnect', () => {
  let online = true;
  const sent: string[] = [];
  const outbox = createChatOutbox((message: RoomCommand) => {
    if (online && 'value' in message) sent.push(message.value);
    return online;
  });
  const first = outbox.add('하나');
  const second = outbox.add('둘');
  assert.ok(first && second && second > first);
  assert.deepEqual(sent, ['하나']);
  online = false;
  outbox.reconnected();
  assert.deepEqual(sent, ['하나']);
  online = true;
  outbox.reconnected();
  assert.deepEqual(sent, ['하나', '하나']);
  assert.equal(outbox.settle(second), null);
  assert.equal(outbox.settle(first), '하나');
  assert.equal(outbox.settle(first), null);
  assert.deepEqual(sent, ['하나', '하나', '둘']);
  assert.equal(outbox.settle(second), '둘');
  assert.equal(outbox.stalled(), false);
});

test('a silent connection is reported and the waiting list is bounded', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const outbox = createChatOutbox(() => true);
  assert.equal(outbox.stalled(), false);
  outbox.add('응답 없음');
  t.mock.timers.tick(6_000);
  assert.equal(outbox.stalled(), true);
  outbox.reconnected();
  assert.equal(outbox.stalled(), false);
  for (let i = 0; i < 19; i++) assert.notEqual(outbox.add('대기'), null);
  assert.equal(outbox.add('넘침'), null);
  outbox.clear();
  assert.notEqual(outbox.add('다시'), null);
});
