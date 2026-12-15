import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export function readQuizClues() {
  const db = new DatabaseSync(fileURLToPath(new URL('../quiz-clues.sqlite', import.meta.url)), { readOnly: true });
  try {
    return db.prepare('SELECT difficulty, answer, hint FROM clues ORDER BY id').all();
  } finally {
    db.close();
  }
}
