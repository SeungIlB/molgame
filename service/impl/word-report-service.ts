import { createHash } from 'node:crypto';
import { ERROR_MESSAGE } from '../../constants/errors.ts';
import type { Room, RoomSession } from '../../models/room.ts';
import { createWordReportIssue, wordReportDraftUrl } from '../../repository/word-report-issues.ts';
import { GAME_ID, MAX_REPORT_WORD_LENGTH, NORMALIZATION } from '../../shared/constants.ts';

const reportGames = {
  [GAME_ID.WORDCHAIN]: '끝말잇기',
  [GAME_ID.HUNMIN]: '훈민정음',
  [GAME_ID.TOPICS]: '단어 대결',
} as const;
const REPORT_WORD = /^[\p{L}\p{N} -]+$/u;
export const REPORT_RECEIVED = '정답 제보를 접수했습니다.';
export const REPORT_DRAFT_READY = 'GitHub에서 정답 제보를 제출해 주세요.';

export function createWordReportService(
  readRoom: (code: string) => Promise<Room | null>,
  reserveReport: (fingerprint: string) => Promise<boolean>,
  token = process.env.GITHUB_REPORT_TOKEN,
  createIssue = createWordReportIssue,
) {
  return async (session: RoomSession, value: unknown, expectedGame: unknown, expectedTopic: unknown, now: number) => {
    const room = await readRoom(session.code);
    const reporter = room?.players.find(player => player.id === session.id && player.token === session.token && player.until > now);
    if (!room || !reporter) {
      throw Error(ERROR_MESSAGE.PARTICIPATION_EXPIRED);
    }
    const word = typeof value === 'string' ? value.normalize(NORMALIZATION).trim().replace(/ +/g, ' ') : '';
    if (word.length > MAX_REPORT_WORD_LENGTH || !REPORT_WORD.test(word)) throw Error(ERROR_MESSAGE.REPORT_INVALID_WORD);
    const gameId = room.gameId;
    if (!Object.hasOwn(reportGames, gameId)) throw Error(ERROR_MESSAGE.REPORT_NO_CONTEXT);
    const game = reportGames[gameId as keyof typeof reportGames];
    const topic = room.game && !room.game.simultaneous ? room.game.prompt : undefined;
    if (gameId !== GAME_ID.WORDCHAIN && !topic) throw Error(ERROR_MESSAGE.REPORT_NO_CONTEXT);
    if (expectedGame !== gameId || expectedTopic !== topic) throw Error(ERROR_MESSAGE.REPORT_NO_CONTEXT);
    const report = { game, topic, word, reporter: reporter.name, reportedAt: now };
    if (!token) return wordReportDraftUrl(report);
    const fingerprint = createHash('sha256').update(JSON.stringify([gameId, topic, word.replaceAll(' ', '').toLowerCase()])).digest('hex');
    if (!await reserveReport(fingerprint)) throw Error(ERROR_MESSAGE.REPORT_LIMIT);
    try {
      await createIssue(token, report);
    } catch {
      throw Error(ERROR_MESSAGE.REPORT_FAILED);
    }
  };
}
