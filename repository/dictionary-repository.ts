import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const db = new DatabaseSync(fileURLToPath(new URL('../words.sqlite', import.meta.url)), { readOnly: true });
const lookup = db.prepare('SELECT 1 FROM words WHERE word = ?');
const choices = db.prepare('SELECT word FROM words WHERE initial = ?');
const technicalDb = new DatabaseSync(fileURLToPath(new URL('../technical-words.sqlite', import.meta.url)), { readOnly: true });
const technicalLookup = technicalDb.prepare('SELECT 1 FROM words WHERE word = ?');
const technicalChoices = technicalDb.prepare('SELECT word FROM words WHERE initial = ?');

export const dictionary = {
  has(word: string) { return Boolean(lookup.get(word)); },
  hasTechnicalWord(word: string) { return Boolean(technicalLookup.get(word)); },
  wordsStartingWith(initial: string) { return choices.all(initial).map(row => String(row.word)); },
  technicalWordsStartingWith(initial: string) { return technicalChoices.all(initial).map(row => String(row.word)); },
  initialCounts() {
    return new Map(db.prepare('SELECT initial, count(*) AS total FROM words GROUP BY initial')
      .all().map(({ initial, total }) => [String(initial), Number(total)]));
  },
  wordsByFrequency() {
    return db.prepare('SELECT word FROM words ORDER BY frequency DESC, word').all().map(row => String(row.word));
  },
  twoSyllableWords() {
    return db.prepare('SELECT word FROM words WHERE length(word) = 2').all().map(row => String(row.word));
  },
};
