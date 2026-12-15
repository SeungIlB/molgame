import data from '../data/approved-words.json' with { type: 'json' };

export const approvedWords: { wordchain: string[]; hunmin: string[]; topics: Record<string, string[]> } = data;
export const approvedWordchain = new Set(approvedWords.wordchain);
export const approvedWordchainByInitial = new Map<string, string[]>();
for (const word of approvedWordchain) {
  const words = approvedWordchainByInitial.get(word[0]) ?? [];
  words.push(word);
  approvedWordchainByInitial.set(word[0], words);
}
