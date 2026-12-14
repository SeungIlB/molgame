import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import WebSocket from 'ws';
import server from './api/game.ts';
import { wordchain } from './wordchain.ts';
import type { ClientMessage, ServerMessage } from './shared/protocol.d.ts';

test('both modes, dictionary validation and timed elimination', () => {
  const game = wordchain.start('timed', ['a', 'b'], 0);
  assert.throws(() => wordchain.submit(game, 'b', 'word', '', 1), /차례/);
  assert.throws(() => wordchain.submit(game, 'a', 'word', 'xyz', 1), /사전/);
  assert.throws(() => wordchain.submit(game, 'a', 'word', game.words[0], 1), /이미/);
  const db = new DatabaseSync('words.sqlite', { readOnly: true });
  const first = game.words[0];
  const next = wordchain.allowedInitials(first)
    .map(initial => db.prepare('SELECT word FROM words WHERE initial = ? AND word <> ? LIMIT 1').get(initial, first))
    .find(Boolean)?.word;
  db.close();
  assert.ok(typeof next === 'string');
  wordchain.submit(game, 'a', 'word', next, 1);
  assert.equal(game.words.at(-1), next);
  const timed = wordchain.start('timed', ['a', 'b'], 0);
  wordchain.tick(timed, 30_000);
  assert.equal(timed.winner, 'b');
  const friendly = wordchain.start('friendly', ['a', 'b'], 0);
  wordchain.submit(friendly, 'a', 'pass', '', 1);
  assert.equal(friendly.turn, 1);
  assert.equal(friendly.deadline, null);
});

test('starting words allow at least three unused responses', t => {
  const db = new DatabaseSync('words.sqlite', { readOnly: true });
  t.after(() => db.close());
  const replies = db.prepare('SELECT count(*) AS total FROM words WHERE initial = ? AND word <> ?');
  const random = t.mock.method(Math, 'random', () => 0);
  for (let i = 0; i < 500; i++) {
    random.mock.mockImplementation(() => (i + 0.5) / 500);
    const { words: [first] } = wordchain.start('friendly', ['a', 'b'], 0);
    const total = wordchain.allowedInitials(first)
      .reduce((sum, initial) => sum + Number(replies.get(initial, first)?.total), 0);
    assert.ok(total >= 3, first);
  }
});

test('initial sound substitution preserves codas and applies only forward', () => {
  assert.deepEqual(wordchain.allowedInitials('괴력'), ['력', '역']);
  assert.deepEqual(wordchain.allowedInitials('남녀'), ['녀', '여']);
  assert.deepEqual(wordchain.allowedInitials('미래'), ['래', '내']);
  assert.deepEqual(wordchain.allowedInitials('기차역'), ['역']);
  const game = wordchain.start('friendly', ['a', 'b'], 0);
  game.words = ['괴력'];
  wordchain.submit(game, 'a', 'word', '역사', 1);
  assert.equal(game.words.at(-1), '역사');
  const continued = wordchain.start('friendly', ['a', 'b'], 0);
  continued.words = ['국가'];
  wordchain.submit(continued, 'a', 'word', '가래', 1);
  assert.equal(continued.active, true);
  wordchain.submit(continued, 'b', 'word', '내일', 2);
  assert.equal(continued.words.at(-1), '내일');
});

test('a word is credited as the finisher only when there is no available reply', () => {
  const game = wordchain.start('timed', ['a', 'b'], 0);
  const db = new DatabaseSync('words.sqlite', { readOnly: true });
  const replies = db.prepare('SELECT word FROM words WHERE initial = ?');
  game.words = wordchain.allowedInitials('주름').flatMap(initial => replies.all(initial).map(row => String(row.word)));
  db.close();
  game.words.push('소주');
  wordchain.submit(game, 'a', 'word', '주름', 1);
  assert.equal(game.active, false);
  assert.equal(game.winner, 'a');
  assert.equal(game.endingWord, '주름');

  const timed = wordchain.start('timed', ['a', 'b'], 0);
  wordchain.tick(timed, 30_000);
  assert.equal(timed.endingWord, undefined);
  const manual = wordchain.start('friendly', ['a', 'b'], 0);
  wordchain.end(manual);
  assert.equal(manual.endingWord, undefined);
});

test('a Standard Korean Dictionary noun with a numbered homograph is accepted', () => {
  const game = wordchain.start('friendly', ['a', 'b'], 0);
  game.words = ['기타'];
  wordchain.submit(game, 'a', 'word', '타당', 1);
  assert.equal(game.words.at(-1), '타당');
  assert.equal(game.active, true);
});

test('chemical names are opt-in, recognize registered spellings and share aliases', () => {
  const basic = wordchain.start('friendly', ['a', 'b'], 0);
  basic.words = ['물질'];
  assert.throws(() => wordchain.submit(basic, 'a', 'word', '질산나트륨', 1), /사전에/);

  const technical = wordchain.start('friendly', ['a', 'b'], 0, { technicalWords: true });
  technical.words = ['물질'];
  assert.throws(() => wordchain.submit(technical, 'a', 'word', '질산화 나트륨', 1), /등록된/);
  wordchain.submit(technical, 'a', 'word', '질산 나트륨', 1);
  assert.equal(technical.words.at(-1), '질산나트륨');

  const sodium = wordchain.start('friendly', ['a', 'b'], 0, { technicalWords: true });
  sodium.words = ['주소'];
  wordchain.submit(sodium, 'a', 'word', '소듐', 1);
  assert.deepEqual(wordchain.allowedInitials(sodium.words.at(-1) ?? ''), ['듐']);
  const alias = wordchain.start('friendly', ['a', 'b'], 0, { technicalWords: true });
  alias.words = ['소듐', '누나'];
  assert.throws(() => wordchain.submit(alias, 'a', 'word', '나트륨', 1), /이미/);
});

test('registered chemical replies can keep a chain alive', t => {
  const db = new DatabaseSync('words.sqlite', { readOnly: true });
  t.after(() => db.close());
  const used = db.prepare("SELECT word FROM words WHERE initial = '질'").all().map(row => String(row.word));
  const game = wordchain.start('friendly', ['a', 'b'], 0, { technicalWords: true });
  game.words = [...used, '곡물'];
  wordchain.submit(game, 'a', 'word', '물질', 1);
  assert.equal(game.active, true);
  wordchain.submit(game, 'b', 'word', '질산소듐', 2);
  assert.equal(game.words.at(-1), '질산소듐');
});

test('the specialist option accepts terms from multiple dictionary fields', () => {
  for (const [previous, term, normalized] of [
    ['신경', '경제 성장률', '경제성장률'],
    ['대미', '미분 방정식', '미분방정식'],
    ['자동', '동맥 경화증', '동맥경화증'],
    ['조상', '상대성 이론', '상대성이론'],
  ]) {
    const base = wordchain.start('friendly', ['a', 'b'], 0);
    base.words = [previous];
    assert.throws(() => wordchain.submit(base, 'a', 'word', normalized, 1), /사전에/);
    const game = wordchain.start('friendly', ['a', 'b'], 0, { technicalWords: true });
    game.words = [previous];
    wordchain.submit(game, 'a', 'word', term, 1);
    assert.equal(game.words.at(-1), normalized);
  }
});

test('room capacity, chat, host settings and reconnect', async t => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clients: WebSocket[] = [];
  t.after(async () => {
    for (const socket of clients) socket.terminate();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = 'ws://127.0.0.1:' + address.port + '/api/game';
  async function client() {
    const socket = new WebSocket(url);
    clients.push(socket);
    const messages: ServerMessage[] = [];
    socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    await once(socket, 'open');
    return {
      socket,
      send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
      async find<Type extends ServerMessage['type']>(
        type: Type, predicate: (message: Extract<ServerMessage, { type: Type }>) => boolean = () => true,
      ) {
        for (let i = 0; i < 100; i++) {
          const result = messages.find((message): message is Extract<ServerMessage, { type: Type }> =>
            message.type === type && predicate(message as Extract<ServerMessage, { type: Type }>));
          if (result) return result;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.fail('Expected WebSocket event');
      },
    };
  }
  const host = await client();
  host.send({ type: 'create', name: '방장', mode: 'friendly' });
  const { code } = await host.find('joined');
  const members = await Promise.all(Array.from({ length: 7 }, (_, i) => client().then(async peer => {
    peer.send({ type: 'join', name: '참가자' + i, code });
    const session = await peer.find('joined');
    return { peer, ...session };
  })));
  await host.find('state', message => message.players.length === 8);
  const overflow = await client();
  overflow.send({ type: 'join', name: '추가', code });
  assert.match((await overflow.find('error')).message, /가득/);
  const watcher = await client();
  watcher.send({ type: 'join', name: '관전자', code, spectator: true });
  const watchSession = await watcher.find('joined');
  assert.equal(watchSession.spectator, true);
  const watching = await watcher.find('state', message => message.spectatorCount === 1);
  assert.equal(watching.players.length, 8);
  assert.ok(!('spectators' in watching));
  watcher.send({ type: 'setSpectator', spectator: false });
  await watcher.find('error', message => /방이 가득/.test(message.message));
  watcher.send({ type: 'chat', value: '관전자 메시지' });
  const spectatorChat = await host.find('state', message => message.chat.some(item => item.value === '관전자 메시지'));
  assert.equal(spectatorChat.chat.at(-1)?.name, '관전자');
  watcher.send({ type: 'word', value: '사과' });
  await watcher.find('error', message => /관전 중/.test(message.message));
  const resumedWatch = await client();
  resumedWatch.send({ type: 'join', name: '관전자', code, token: watchSession.token, spectator: false });
  const resumed = await resumedWatch.find('joined');
  assert.equal(resumed.id, watchSession.id);
  assert.equal(resumed.spectator, true);
  resumedWatch.send({ type: 'quit' });
  await host.find('state', message => message.version > watching.version && message.spectatorCount === 0);
  members[0].peer.send({ type: 'chat', value: '안녕하세요' });
  const chat = await host.find('state', message => message.chat.at(-1)?.value === '안녕하세요');
  assert.ok(chat.players.every(player => !('token' in player)));
  // A client that never saw the confirmation sends the same number again, which must not post twice.
  for (let i = 0; i < 2; i++) members[0].peer.send({ type: 'chat', value: '한 번만 👨‍👩‍👧', seq: 7 });
  await members[0].peer.find('chatResult', message => message.seq === 7 && message.ok);
  members[0].peer.send({ type: 'chat', value: '보이지 않는\u200b글자', seq: 8 });
  const refusal = await members[0].peer.find('chatResult', message => message.seq === 8);
  assert.ok(!refusal.ok && /채팅은/.test(refusal.message));
  members[0].peer.send({ type: 'chat', value: '다음', seq: 9 });
  const resent = await host.find('state', message => message.chat.at(-1)?.value === '다음');
  assert.deepEqual(resent.chat.slice(-3).map(item => item.value), ['안녕하세요', '한 번만 👨‍👩‍👧', '다음']);
  assert.ok(resent.players.every(player => !('chatSeq' in player)));
  const guest = members[0].peer;
  guest.send({ type: 'configure', gameId: 'quiz' });
  await guest.find('error', message => /방장/.test(message.message));
  host.send({ type: 'configure', gameId: 'wordchain', mode: 'friendly', technicalWords: true });
  await guest.find('state', message => message.gameId === 'wordchain' && message.technicalWords === true);
  host.send({ type: 'configure', gameId: 'hunmin', mode: 'timed' });
  const settings = await guest.find('state', message => message.gameId === 'hunmin');
  assert.equal(settings.mode, 'timed');
  assert.equal(settings.technicalWords, false);
  assert.equal(settings.players.length, 8);
  assert.deepEqual(settings.chat, resent.chat);
  host.send({ type: 'start' });
  await host.find('error', message => /모든 참가자/.test(message.message));
  guest.send({ type: 'ready', ready: true });
  const ready = await host.find('state', message => message.players.find(player => player.id === members[0].id)?.ready === true);
  guest.send({ type: 'ready', ready: false });
  await host.find('state', message => message.version > ready.version && message.players.every(player => !player.ready));
  for (const { peer } of members) peer.send({ type: 'ready', ready: true });
  await host.find('state', message => message.players.filter(player => player.ready).length === 7);
  host.send({ type: 'start' });
  const active = await guest.find('state', message => message.gameId === 'hunmin' && message.game?.active === true);
  assert.ok(active.players.every(player => !player.ready));
  host.send({ type: 'configure', gameId: 'quiz' });
  await host.find('error', message => /종료/.test(message.message));
  host.send({ type: 'end' });
  await guest.find('state', message => message.gameId === 'hunmin' && message.game?.active === false);
  guest.send({ type: 'ready', ready: true });
  await host.find('state', message => message.game?.active === false && message.players.find(player => player.id === members[0].id)?.ready === true);
  host.send({ type: 'configure', gameId: 'quiz' });
  const switched = await guest.find('state', message => message.gameId === 'quiz');
  assert.equal(switched.mode, 'race');
  assert.equal(switched.game, null);
  assert.ok(switched.players.every(player => !player.ready));
  assert.deepEqual(switched.chat, resent.chat);
  assert.equal(switched.quizQuestions, 5);
  host.send({ type: 'configure', gameId: 'quiz', quizQuestions: 20 });
  const longer = await guest.find('state', message => message.gameId === 'quiz' && message.quizQuestions === 20);
  host.send({ type: 'configure', gameId: 'quiz', quizQuestions: 9_999 });
  await guest.find('state', message => message.version > longer.version && message.quizQuestions === 5);
  members[0].peer.socket.close();
  const replacement = await client();
  replacement.send({ type: 'join', name: '참가자0', code, token: members[0].token });
  assert.equal((await replacement.find('joined')).id, members[0].id);

  const scoreHost = await client();
  scoreHost.send({ type: 'create', name: '전적방장', mode: 'timed' });
  const scoreRoom = await scoreHost.find('joined');
  const scoreGuest = await client();
  scoreGuest.send({ type: 'join', name: '전적참가', code: scoreRoom.code });
  const scoreMember = await scoreGuest.find('joined');
  scoreGuest.send({ type: 'ready', ready: true });
  await scoreHost.find('state', state => state.players.some(player => player.ready));
  scoreHost.send({ type: 'start' });
  const first = await scoreHost.find('state', state => state.game?.active === true);
  scoreHost.send({ type: 'pass' });
  const completed = await scoreGuest.find('state', state => state.version > first.version && state.game?.winner === scoreMember.id);
  assert.equal(completed.players.find(player => player.id === scoreMember.id)?.wins, 1);
  scoreGuest.send({ type: 'ready', ready: true });
  await scoreHost.find('state', state => state.version > completed.version && state.players.some(player => player.ready));
  scoreHost.send({ type: 'start' });
  const second = await scoreHost.find('state', state => state.version > completed.version && state.game?.active === true);
  scoreGuest.send({ type: 'setSpectator', spectator: true });
  await scoreGuest.find('error', message => /라운드가 끝난 뒤/.test(message.message));
  scoreHost.send({ type: 'end' });
  const cancelled = await scoreGuest.find('state', state => state.version > second.version && state.game?.active === false);
  assert.equal(cancelled.game?.winner, null);
  assert.equal(cancelled.players.find(player => player.id === scoreMember.id)?.wins, 1);
  assert.equal(cancelled.players.find(player => player.id === scoreRoom.id)?.wins, 0);
  scoreGuest.send({ type: 'setSpectator', spectator: true });
  const switchedToWatch = await scoreGuest.find('state', state => state.version > cancelled.version && state.spectatorCount === 1);
  assert.equal(switchedToWatch.players.length, 1);
  scoreGuest.send({ type: 'setSpectator', spectator: false });
  const backToPlay = await scoreGuest.find('state', state => state.version > switchedToWatch.version && state.players.length === 2);
  assert.equal(backToPlay.spectatorCount, 0);
  assert.deepEqual(backToPlay.players.find(player => player.id === scoreMember.id),
    { id: scoreMember.id, name: '전적참가', wins: 1, ready: false });

  const rotationHost = await client();
  rotationHost.send({ type: 'create', name: '순서방장', mode: 'timed' });
  const rotationRoom = await rotationHost.find('joined');
  const rotationGuests = await Promise.all(['순서참가A', '순서참가B'].map(async name => {
    const peer = await client();
    peer.send({ type: 'join', name, code: rotationRoom.code });
    return { peer, id: (await peer.find('joined')).id };
  }));
  for (const { peer } of rotationGuests) peer.send({ type: 'ready', ready: true });
  await rotationHost.find('state', state => state.players.filter(player => player.ready).length === 2);
  rotationHost.send({ type: 'start' });
  const rotationStarted = await rotationHost.find('state', state => state.game?.active === true);
  const [, secondId, winnerId] = rotationStarted.game!.order;
  rotationHost.send({ type: 'pass' });
  await rotationHost.find('state', state => state.game?.order.length === 2);
  rotationGuests.find(guest => guest.id === secondId)!.peer.send({ type: 'pass' });
  const rotationEnded = await rotationHost.find('state', state => state.game?.winner === winnerId);
  const nextGuest = await client();
  nextGuest.send({ type: 'join', name: '다음순서', code: rotationRoom.code });
  const nextMember = await nextGuest.find('joined');
  nextGuest.send({ type: 'ready', ready: true });
  for (const { peer } of rotationGuests) peer.send({ type: 'ready', ready: true });
  await rotationHost.find('state', state => state.version > rotationEnded.version && state.players.filter(player => player.ready).length === 3);
  rotationHost.send({ type: 'start' });
  const rotated = await rotationHost.find('state', state => state.version > rotationEnded.version && state.game?.active === true);
  assert.deepEqual(rotated.game?.order, [nextMember.id, rotationRoom.id, secondId, winnerId]);

  const solo = await client();
  solo.send({ type: 'create', name: '혼자연습', gameId: 'typing', practice: true });
  const soloSession = await solo.find('joined');
  let practice = await solo.find('state', state => state.practice === true && state.game?.active === true);
  assert.equal(practice.players.length, 1);
  const outsider = await client();
  outsider.send({ type: 'join', name: '연습관전', code: soloSession.code, spectator: true });
  await outsider.find('error', message => /혼자 연습/.test(message.message));
  for (let round = 1; round <= 5; round++) {
    assert.ok(practice.game?.simultaneous && !practice.game.falling && !practice.game.installing);
    const after = practice.version;
    solo.send({ type: 'word', round, value: practice.game.prompt });
    practice = await solo.find('state', state => state.version > after &&
      state.game?.simultaneous === true && !state.game.falling && !state.game.installing && state.game.reveal?.number === round);
  }
  assert.equal(practice.practiceResult?.correct, 5);
  assert.equal(practice.practiceResult?.total, 5);
  assert.ok((practice.practiceResult?.charactersPerMinute ?? 0) > 0);
  assert.equal(practice.players[0].wins, 0);
  const finished = practice.version;
  solo.send({ type: 'start' });
  const restarted = await solo.find('state', state => state.version > finished && state.game?.active === true);
  assert.equal(restarted.practiceResult, undefined);

  const rainHost = await client();
  rainHost.send({ type: 'create', name: '비방장', gameId: 'rain' });
  const rainRoom = await rainHost.find('joined');
  const rainGuest = await client();
  rainGuest.send({ type: 'join', name: '비참가', code: rainRoom.code });
  const rainMember = await rainGuest.find('joined');
  rainGuest.send({ type: 'ready', ready: true });
  await rainHost.find('state', state => state.players.some(player => player.ready));
  rainHost.send({ type: 'start' });
  const raining = await rainGuest.find('state', state => state.game?.active === true);
  assert.ok(raining.game?.falling);
  assert.ok(Math.abs(raining.serverTime - Date.now()) < 5_000);
  assert.ok(!('nextAt' in raining.game));
  const [firstDrop] = raining.game.drops;
  await new Promise(resolve => setTimeout(resolve, Math.max(0, firstDrop.at - Date.now())));
  // Both players clear their own copy of the same word.
  rainHost.send({ type: 'word', value: firstDrop.word });
  rainGuest.send({ type: 'word', value: firstDrop.word });
  const bothCleared = await rainHost.find('state', state => state.game?.falling === true &&
    state.game.scores[rainRoom.id] === 1 && state.game.scores[rainMember.id] === 1);
  assert.ok(bothCleared.game?.falling && !bothCleared.game.drops.some(drop => drop.id === firstDrop.id));
  rainGuest.send({ type: 'quit' });
  const survived = await rainHost.find('state', state => state.game?.active === false && state.game.winner === rainRoom.id);
  assert.equal(survived.players[0].wins, 1);

  const racer = await client();
  racer.send({ type: 'create', name: '경주방장', gameId: 'install' });
  const raceRoom = await racer.find('joined');
  const rival = await client();
  rival.send({ type: 'join', name: '경주참가', code: raceRoom.code });
  const rivalMember = await rival.find('joined');
  rival.send({ type: 'ready', ready: true });
  await racer.find('state', state => state.players.some(player => player.ready));
  racer.send({ type: 'start' });
  const racing = await rival.find('state', state => state.game?.active === true);
  assert.ok(racing.game?.installing);
  const { lines, startsAt } = racing.game;
  racer.send({ type: 'word', value: lines[0], round: 0 });
  await racer.find('error', message => /문제가 바뀌었습니다/.test(message.message));
  await new Promise(resolve => setTimeout(resolve, Math.max(0, startsAt - Date.now())));
  // A rival sees the bar move within a line, and whole lines only count with their exact text.
  racer.send({ type: 'progress', line: 0, typed: 7, typo: true });
  await rival.find('state', state => state.game?.installing === true &&
    state.game.progress[raceRoom.id].typed === 7 && state.game.progress[raceRoom.id].typo);
  racer.send({ type: 'word', value: lines[0].slice(0, -1), round: 0 });
  await racer.find('error', message => /그대로/.test(message.message));
  for (const [round, value] of lines.entries()) racer.send({ type: 'word', value, round });
  const led = await rival.find('state', state => state.game?.installing === true && state.game.progress[raceRoom.id].place === 1);
  assert.equal(led.game?.active, true);
  for (const [round, value] of lines.entries()) rival.send({ type: 'word', value, round });
  const raced = await rival.find('state', state => state.game?.installing === true && !state.game.active);
  assert.ok(raced.game?.installing);
  assert.equal(raced.game.winner, raceRoom.id);
  assert.equal(raced.game.progress[rivalMember.id].place, 2);
  assert.equal(raced.players.find(player => player.id === raceRoom.id)?.wins, 1);
});
