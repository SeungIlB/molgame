import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Room } from '../../models/room.ts';
import { createWordReportService } from './word-report-service.ts';
import { createWordReportIssue } from '../../repository/word-report-issues.ts';

const session = { code: 'room', id: 'player', token: 'session-secret' };
const room: Room = {
  host: session.id, gameId: 'topics', mode: 'friendly',
  game: { active: false, mode: 'friendly', turn: 0, order: [], words: [], prompt: '주제 악기', deadline: null, winner: null },
  players: [{ id: session.id, token: session.token, name: '닉네임', until: 100 }],
  chat: [{ id: 1, name: '닉네임', value: '채팅' }], chatId: 1, version: 1,
};

test('word reports validate room context and deduplicate equivalent entries', async () => {
  const fingerprints = new Set<string>();
  const sent: unknown[] = [];
  const submit = createWordReportService(async () => room, async key => {
    if (fingerprints.has(key)) return false;
    fingerprints.add(key);
    return true;
  }, 'server-token', async (_token, report) => { sent.push(report); });

  await assert.rejects(submit({ ...session, token: 'other' }, '베이스', 'topics', '주제 악기', 0), /참가 정보/);
  await assert.rejects(submit(session, '@mention', 'topics', '주제 악기', 0), /문자/);
  await assert.rejects(submit(session, '베이스', 'topics', '주제 과일', 0), /제보할 수/);
  await submit(session, ' 베이스 기타 ', 'topics', '주제 악기', 0);
  await assert.rejects(submit(session, '베이스기타', 'topics', '주제 악기', 0), /이미 접수/);
  assert.deepEqual(sent, [{ game: '단어 대결', topic: '주제 악기', word: '베이스 기타', reporter: '닉네임', reportedAt: 0 }]);
});

test('GitHub issue contains the game context, word, game nickname and KST report time', async () => {
  await createWordReportIssue('server-token', { game: '끝말잇기', word: '예시', reporter: '닉네임', reportedAt: 0 }, async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/SeungIlB/molgame/issues');
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), {
      title: '[정답 제보] 끝말잇기 · 예시',
      body: '게임: 끝말잇기\n\n주제 또는 초성: 없음\n\n제보 단어: 예시\n\n제보자 (게임 닉네임): 닉네임\n\n제보 시각: 1970. 1. 1. 9:00:00 KST',
      labels: ['word-addition'],
    });
    return new Response(null, { status: 201 });
  });
});

test('a missing server token returns a prefilled public issue without posting', async () => {
  const submit = createWordReportService(async () => room, async () => assert.fail(), '', async () => assert.fail());
  const draft = await submit(session, '베이스 기타', 'topics', '주제 악기', 0);
  assert.ok(draft);
  const url = new URL(draft);
  assert.equal(url.origin + url.pathname, 'https://github.com/SeungIlB/molgame/issues/new');
  assert.equal(url.searchParams.get('title'), '[정답 제보] 단어 대결 · 베이스 기타');
  assert.equal(url.searchParams.get('template'), 'word-addition.yml');
  assert.equal(url.searchParams.get('game'), '단어 대결');
  assert.equal(url.searchParams.get('topic'), '주제 악기');
  assert.equal(url.searchParams.get('word'), '베이스 기타');
  assert.equal(url.searchParams.get('reporter'), '닉네임');
  assert.equal(url.searchParams.get('reportedAt'), '1970. 1. 1. 9:00:00 KST');
});
