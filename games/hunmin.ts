import { dictionary } from '../repository/dictionary-repository.ts';
import { createPromptTurns } from './prompt-turns.ts';

const consonants = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const groups = new Map<string, Set<string>>();
for (const word of dictionary.twoSyllableWords()) {
  const initials = [...word].map(syllable => consonants[Math.floor((syllable.charCodeAt(0) - 0xac00) / 588)]).join('');
  const prompt = '초성 ' + initials;
  const words = groups.get(prompt) ?? new Set<string>();
  words.add(word);
  groups.set(prompt, words);
}
const prompts = new Map([...groups].filter(([, words]) => words.size >= 12));
export const hunmin = createPromptTurns(prompts, '주어진 초성에 맞는 두 글자 사전 명사를 입력하세요.');
