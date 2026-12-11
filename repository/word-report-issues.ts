const ISSUES_URL = 'https://api.github.com/repos/SeungIlB/molgame/issues';
const GITHUB_API_VERSION = '2026-03-10';
const REQUEST_TIMEOUT_MS = 5000;

export interface WordReport {
  game: string;
  topic?: string;
  word: string;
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
    body: JSON.stringify({
      title: `[정답 제보] ${report.game} · ${report.word}`,
      body: `게임: ${report.game}\n\n주제 또는 초성: ${report.topic ?? '없음'}\n\n제보 단어: ${report.word}`,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await response.body?.cancel();
  if (response.status !== 201) throw Error('GitHub issue creation failed: ' + response.status);
}
