import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyApprovedReport } from './approve-word.ts';

const newStore = () => ({ wordchain: [] as string[], hunmin: [] as string[], topics: {} as Record<string, string[]> });

test('approved reports parse both app issues and GitHub forms and only affect the matching game', () => {
  const store = newStore();
  const wordchain = '게임: 끝말잇기\n\n주제 또는 초성: 없음\n\n제보 단어: 야스오';
  const hunmin = '### 게임\n\n훈민정음\n\n### 주제 또는 초성\n\nㄱㄹ\n\n### 제보 단어\n\n가렌';
  const topics = '게임: 단어 대결\n\n주제 또는 초성: 주제 악기\n\n제보 단어: 기타리라';
  for (const report of [wordchain, hunmin, topics]) {
    assert.equal(applyApprovedReport(report, store), true);
    assert.equal(applyApprovedReport(report, store), false);
  }
  assert.deepEqual(store, { wordchain: ['야스오'], hunmin: ['가렌'], topics: { '주제 악기': ['기타리라'] } });
});

test('approval rejects unknown topics, mismatched initials and ambiguous fields', () => {
  const store = newStore();
  assert.throws(() => applyApprovedReport('게임: 단어 대결\n주제 또는 초성: 임의 주제\n제보 단어: 드럼', store), /주제/);
  assert.throws(() => applyApprovedReport('게임: 훈민정음\n주제 또는 초성: ㅂㄹ\n제보 단어: 가렌', store), /초성/);
  assert.throws(() => applyApprovedReport('게임: 끝말잇기\n제보 단어: 예시\n제보 단어: 사과', store), /하나만/);
  assert.equal(applyApprovedReport('게임: 끝말잇기\n제보 단어: 나트륨', store), false);
  assert.equal(applyApprovedReport('게임: 단어 대결\n주제 또는 초성: 악기\n제보 단어: 베이스기타', store), false);
  assert.deepEqual(store, newStore());
});
