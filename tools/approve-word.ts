import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { hasHunminPrompt, hunminPromptFor } from '../games/hunmin.ts';
import { normalizeTopicAnswer, hasTopicAnswer, hasTopicPrompt } from '../games/topics.ts';
import { approvedWords } from '../repository/approved-word-repository.ts';
import { dictionary } from '../repository/dictionary-repository.ts';
import { NORMALIZATION } from '../shared/constants.ts';

const STORE = new URL('../data/approved-words.json', import.meta.url);
const SIMPLE_WORD = /^[가-힣]{2,20}$/u;
const TOPIC_WORD = /^[\p{L}\p{N} -]{1,40}$/u;
const EMPTY_TOPIC = new Set(['', '없음', '_No response_']);

function issueField(body: string, label: string) {
  const lines = body.split(/\r?\n/u);
  const values = lines.flatMap((line, index) => {
    if (line.startsWith(`${label}: `)) return [line.slice(label.length + 2).trim()];
    if (line.trim() === `### ${label}`) {
      const first = lines.slice(index + 1).find(value => value.trim());
      return [first?.startsWith('### ') ? '' : first?.trim() ?? ''];
    }
    return [];
  });
  if (values.length > 1) throw Error(`제보에서 '${label}' 항목을 하나만 입력해 주세요.`);
  return values[0] ?? '';
}

// The maintainer judges meaning and sources by closing the issue as completed.
// Only structured data from that closed issue can affect the answer bank.
export function applyApprovedReport(body: string, store = approvedWords) {
  const game = issueField(body, '게임');
  const topic = issueField(body, '주제 또는 초성').normalize(NORMALIZATION);
  const word = issueField(body, '제보 단어').normalize(NORMALIZATION).replace(/ +/gu, ' ');
  if (!TOPIC_WORD.test(word)) throw Error('제보 단어 형식이 올바르지 않습니다.');
  switch (game) {
    case '끝말잇기':
      if (!SIMPLE_WORD.test(word) || !EMPTY_TOPIC.has(topic)) throw Error('끝말잇기는 주제 없이 한글 2~20글자를 입력해 주세요.');
      if (dictionary.has(word) || store.wordchain.includes(word)) return false;
      store.wordchain.push(word);
      store.wordchain.sort();
      break;
    case '훈민정음': {
      const prompt = topic.startsWith('초성 ') ? topic : `초성 ${topic}`;
      if (!/^[가-힣]{2}$/u.test(word) || hunminPromptFor(word) !== prompt || !hasHunminPrompt(prompt)) {
        throw Error('훈민정음의 실제 문제 초성과 일치하는 한글 두 글자를 입력해 주세요.');
      }
      if (dictionary.has(word) || store.hunmin.includes(word)) return false;
      store.hunmin.push(word);
      store.hunmin.sort();
      break;
    }
    case '단어 대결': {
      const prompt = topic.startsWith('주제 ') ? topic : `주제 ${topic}`;
      if (!hasTopicPrompt(prompt)) throw Error('단어 대결에서 출제되는 주제를 입력해 주세요.');
      const answer = normalizeTopicAnswer(word, prompt);
      const words = store.topics[prompt] ?? [];
      if (hasTopicAnswer(prompt, answer) || words.includes(answer)) return false;
      store.topics[prompt] = [...words, answer].sort();
      break;
    }
    default:
      throw Error('끝말잇기, 훈민정음, 단어 대결 중 하나를 입력해 주세요.');
  }
  return true;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const eventPath = process.env.GITHUB_EVENT_PATH;
    if (!eventPath) throw Error('닫힌 GitHub 이슈 이벤트가 필요합니다.');
    const event = JSON.parse(await readFile(eventPath, 'utf8'));
    if (applyApprovedReport(event.issue?.body ?? '')) {
      await writeFile(STORE, JSON.stringify(approvedWords, null, 2) + '\n');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
