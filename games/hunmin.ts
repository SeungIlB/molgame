import { dictionary } from '../repository/dictionary-repository.ts';
import { approvedWords } from '../repository/approved-word-repository.ts';
import { createPromptTurns } from './prompt-turns.ts';

const consonants = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const hunminPromptFor = (word: string) => '초성 ' + [...word].map(syllable => consonants[Math.floor((syllable.charCodeAt(0) - 0xac00) / 588)]).join('');
function addWord(groups: Map<string, Set<string>>, word: string) {
  const prompt = hunminPromptFor(word);
  const words = groups.get(prompt) ?? new Set<string>();
  words.add(word);
  groups.set(prompt, words);
}
const groups = new Map<string, Set<string>>();
for (const word of dictionary.twoSyllableWords()) addWord(groups, word);
for (const word of approvedWords.hunmin) addWord(groups, word);
const prompts = new Map([...groups].filter(([, words]) => words.size >= 12));
export const hasHunminPrompt = (prompt: string) => prompts.has(prompt);
export const hunmin = createPromptTurns(prompts, '주어진 초성에 맞는 두 글자 사전 명사를 입력하세요.');
