# molgame

Windows Terminal과 PowerShell에서 실행하는 2~8인 한국어 끝말잇기입니다.

## 브라우저에서 플레이

[molgame](https://molgame.vercel.app/)에서 닉네임을 입력해 방을 만듭니다. 방의 **초대 링크 복사** 버튼으로 참가 링크를 공유할 수 있습니다. 가운데에서 단어를 제출하고 오른쪽 아래 **방 채팅** 탭에서 대화합니다.

방장은 라운드 사이에 방 안의 **게임 변경**으로 게임과 진행 방식을 바꿀 수 있습니다. 초대 링크, 참가자, 채팅은 유지됩니다.

- **훈민정음**에서는 주어진 두 초성에 맞는 두 글자 명사를 돌아가며 답합니다. 예를 들어 `ㄱㅅ`에 `가수`, `가슴`을 낼 수 있습니다.
- **타자 대결**은 문장 5개를 사용합니다. 문제당 30초 안에 띄어쓰기와 문장 부호까지 처음으로 맞힌 사람이 1점을 얻습니다.
- **자음퀴즈**에서는 초성과 설명을 보고 정답 하나를 맞힙니다. 5문제이며, 문제당 20초 안에 먼저 맞힌 사람이 1점을 얻습니다.
- **단어 대결**에서는 과일, 동물, 채소, 악기, 탈것, 운동 중 한 주제에 해당하는 단어를 돌아가며 답합니다. 주제마다 등록된 단어 목록을 기준으로 판정합니다.

## PowerShell에서 플레이

온라인 참가자는 [molgame.mjs](https://molgame.vercel.app/molgame.mjs) 파일과 Node.js 24가 필요합니다. 다운로드한 폴더에서 `node .\molgame.mjs join "닉네임" 초대코드`를 실행합니다.

Node.js 24를 설치하고 저장소에서 `npm.cmd ci`를 실행합니다. 로컬 서버는 별도 터미널에서 `npm.cmd start`로 시작합니다.

```powershell
npm.cmd run play -- ws://127.0.0.1:3000 create "하늘" timed
npm.cmd run play -- ws://127.0.0.1:3000 join "바다" <초대코드>
```

`timed`는 한 턴에 30초이며 패스하거나 시간이 지나면 탈락합니다. `friendly`는 시간 제한 없이 진행합니다. 방장이 `/start`로 시작하고 `/end`로 라운드를 종료합니다. 단어를 그대로 입력하면 제출됩니다. `/chat 메시지`, `/pass`, `/help`, `/quit`도 사용할 수 있습니다.

앞 단어의 마지막 글자와 두음법칙으로 바뀐 글자를 모두 허용합니다. 예를 들어 `괴력 → 역사`, `남녀 → 여자`, `미래 → 내일`이 가능합니다. 변환은 앞 단어에서 다음 단어로 이어지는 방향에만 적용하며, 제출 단어는 사전에 등록되어 있어야 합니다.

첫 제시어는 두음법칙을 포함해 서로 다른 후속 단어가 3개 이상 있는 사전 단어에서 뽑습니다. 첫 제시어 자체는 후속 단어 수에 포함하지 않습니다.

## 배포

Vercel에서 이 저장소를 가져오고 Node.js 24와 Fluid Compute를 사용합니다. Redis 통합에서 TLS 연결 문자열을 받아 프로젝트 환경 변수 `REDIS_URL`에 등록합니다. 배포 후 CLI에 `wss://<프로젝트주소>/api/game`을 전달합니다. 로컬 서버는 기본적으로 루프백과 메모리 저장소를 사용합니다.

배포 연결은 TLS로 보호됩니다. 서버는 단어 판정을 위해 입력을 읽고 최근 채팅 30개를 방 상태에 보관합니다. 방은 마지막 갱신 후 한 시간 동안 유지됩니다. 재접속 토큰은 실행 중인 CLI 메모리에만 보관합니다.

## 단어 출처

`words.sqlite`는 [국립국어원 한국어기초사전](https://krdict.korean.go.kr/)의 2019년 8월 2일자 자료에서 한글 명사 표제어를 추출한 자료입니다. 원본과 가공된 단어 데이터에는 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)이 적용됩니다. 원본 미러 커밋은 `e7249562dca526461a347eb2cc5a2e67a17c4488`입니다.

```powershell
git clone https://github.com/spellcheck-ko/korean-dict-nikl-krdict.git .dictionary-source
git -C .dictionary-source checkout e7249562dca526461a347eb2cc5a2e67a17c4488
python tools/dictionary.py .dictionary-source words.sqlite
```

[모두의 말뭉치](https://kli.korean.go.kr/boards/faqList.do)의 분석 JSON을 이용할 수 있는 경우, 생성 명령에 `--approved-corpus <폴더>`를 추가하면 일반명사 빈도를 시작 단어 우선순위에 반영합니다. 외부에 제공하는 데이터에 반영하려면 국립국어원의 결과물 공개 승인이 필요합니다.

게임 규칙은 `wordchain.js`에 있고 방, 채팅, 전송은 `api/game.js`에서 관리합니다. 후속 게임은 같은 규칙 인터페이스를 구현하고 게임 목록과 방 생성 입력에 등록합니다.

