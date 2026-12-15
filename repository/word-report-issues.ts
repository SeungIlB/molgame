const ISSUES_URL = 'https://api.github.com/repos/SeungIlB/molgame/issues';
const NEW_ISSUE_URL = 'https://github.com/SeungIlB/molgame/issues/new';
const GITHUB_API_VERSION = '2026-03-10';
const REQUEST_TIMEOUT_MS = 5000;
const WORD_ADDITION_LABEL = 'word-addition';
const WORD_ADDITION_TEMPLATE = 'word-addition.yml';
const TIME_ZONE = 'Asia/Seoul';
const reportTime = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: TIME_ZONE, hourCycle: 'h23',
});
const formatReportTime = (at: number) => `${reportTime.format(at)} KST`;

export interface WordReport {
  game: string;
  topic?: string;
  word: string;
  reporter: string;
  reportedAt: number;
}

function issueFields(report: WordReport) {
  return {
    title: `[정답 제보] ${report.game} · ${report.word}`,
    body: `게임: ${report.game}\n\n주제 또는 초성: ${report.topic ?? '없음'}\n\n제보 단어: ${report.word}\n\n제보자 (게임 닉네임): ${report.reporter}\n\n제보 시각: ${formatReportTime(report.reportedAt)}`,
  };
}

export function wordReportDraftUrl(report: WordReport) {
  const url = new URL(NEW_ISSUE_URL);
  url.search = new URLSearchParams({
    template: WORD_ADDITION_TEMPLATE,
    title: issueFields(report).title,
    game: report.game,
    topic: report.topic ?? '',
    word: report.word,
    reporter: report.reporter,
    reportedAt: formatReportTime(report.reportedAt),
  }).toString();
  return url.href;
}

export async function createWordReportIssue(token: string, report: WordReport, request = fetch) {
  const response = await request(ISSUES_URL, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...issueFields(report), labels: [WORD_ADDITION_LABEL] }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await response.body?.cancel();
  if (response.status !== 201) throw Error('GitHub issue creation failed: ' + response.status);
}
