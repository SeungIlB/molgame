# molgame

Windows Terminal과 PowerShell에서 실행하는 2~8인 한국어 끝말잇기입니다.

## 브라우저에서 플레이

메인 화면에서 **자음퀴즈 연습**이나 **타자 대결 연습**을 시작하면 첫 판은 5문제로 진행됩니다. 이후 방 설정에서 문제 수를 바꿀 수 있습니다. 끝나면 정답 수를 표시하고, 타자 대결에서는 분당 글자 수도 표시합니다. **산성비 연습**은 목숨 5개를 모두 잃을 때까지 진행합니다. **타자 레이스 연습**에서는 기록과 분당 타수를 확인할 수 있습니다.

[molgame](https://molgame.vercel.app/)에서 닉네임을 입력해 방을 만듭니다. 방의 **초대 링크 복사** 버튼으로 참가 링크를 공유할 수 있습니다. 가운데에서 단어를 제출하고 오른쪽 아래 **방 채팅** 탭에서 대화합니다.

지원하는 데스크톱 브라우저에서는 방 안의 **미니 창** 버튼으로 크기를 조절할 수 있는 별도 창을 열 수 있습니다. 미니 창은 다른 창 위에 표시되며, 닫으면 같은 방이 원래 탭에 돌아옵니다.

방장은 라운드 사이에 방 안의 **게임 변경**으로 게임과 진행 방식을 바꿀 수 있습니다. 초대 링크, 참가자, 채팅은 유지됩니다.

모든 참가자가 **준비**를 누르면 방장이 게임을 시작할 수 있습니다. 준비는 라운드 시작과 게임 변경 시 초기화됩니다. 터미널에서는 `/ready`를 사용합니다.

같은 브라우저 탭에서 새로고침하면 자리 유지 시간 안에 기존 방으로 자동 재접속합니다. **방 나가기**를 누르면 해당 탭의 재접속 정보가 지워집니다.

초대 링크에서 닉네임을 입력하고 **관전하기**를 누르면 경기를 보면서 방 채팅에 참여할 수 있습니다. 답 제출은 플레이어만 할 수 있습니다. 방 안에서는 라운드 사이에 **관전하기** 또는 **플레이 참가** 버튼으로 역할을 바꿀 수 있고, 같은 방의 승수는 유지됩니다. 방마다 참가자 8명과 별도로 관전자 최대 16명이 접속할 수 있습니다.

- **훈민정음**에서는 주어진 두 초성에 맞는 두 글자 명사를 돌아가며 답합니다. 예를 들어 `ㄱㅅ`에 `가수`, `가슴`을 낼 수 있습니다.
- **타자 대결**은 3,000개 문장에서 출제합니다. 문제당 30초 안에 띄어쓰기와 문장 부호까지 처음으로 맞힌 사람이 1점을 얻습니다.
- **자음퀴즈**는 쉬움·보통·어려움을 합쳐 20,000개 문제에서 출제합니다. 초성과 설명을 보고 문제당 20초 안에 먼저 맞힌 사람이 1점을 얻습니다.
- 두 게임은 방장이 **5·10·15·20·30문제** 또는 **무제한**을 선택할 수 있습니다. 무제한은 문제별 시간 제한을 유지하며, 방장이 종료하면 그때의 점수로 승자를 정합니다. 출제 목록을 한 바퀴 소진한 뒤에는 다시 섞습니다.
- **단어 대결**에서는 방장이 고른 난이도에 따라 주제가 출제됩니다. 쉬움에는 과일·분식 메뉴·직업 등 10개, 보통에는 악기·한국 도시·세계 나라 등 12개, 어려움에는 광물·공룡 이름·태양계 탐사선 등 21개 주제가 있습니다. 같은 방에서는 직전 주제를 건너뜁니다. 주제마다 등록된 단어 목록을 기준으로 판정합니다.
- **산성비**는 떨어지는 단어를 바닥에 닿기 전에 입력하는 생존전입니다. 모두에게 같은 단어가 떨어지고 각자 자기 화면의 단어를 없앱니다. 단어를 놓치면 목숨 5개 중 하나를 잃고, 마지막까지 남은 사람이 이깁니다. 참가자들이 단어를 많이 없앨수록 모두의 비가 빨라지고 단어가 길어집니다. 동시에 탈락하면 없앤 단어가 많은 사람이 이깁니다. 웹 브라우저에서 할 수 있습니다.
- **타자 레이스**는 모두가 같은 문장 5개를 처음부터 끝까지 입력하는 경주입니다. 라운드 중에는 화면이 `npm install` 설치 로그처럼 보입니다. 막대는 각 참가자의 실제 진행률, `kB/s`는 분당 타수이며, 오타가 있으면 고칠 때까지 멈추고 `Retrying`으로 표시됩니다. 가장 먼저 끝낸 사람이 이기고, 나머지는 30초 안에 들어오면 순위를 얻습니다.

### 정답 제보

끝말잇기, 훈민정음, 단어 대결에서 제보한 단어는 공개 GitHub 이슈에 등록됩니다. 제보에 게임 종류, 주제 또는 초성, 게임 닉네임, 서버에서 받은 시각(KST)이 표시됩니다. [GitHub Issues](https://github.com/SeungIlB/molgame/issues)

서버 토큰이 비어 있으면 **GitHub에서 이슈 제출** 링크를 표시합니다. 링크를 열어 GitHub에서 제출하면 접수됩니다. 자동 접수를 켜려면 `SeungIlB/molgame` 저장소에만 **Issues: Read and write** 권한이 있는 fine-grained 토큰을 Vercel Production의 `GITHUB_REPORT_TOKEN`에 등록하고 재배포합니다.

저장소 소유자가 `word-addition` 이슈를 **완료로 닫기** 하면 그 단어를 승인한 것으로 처리합니다. 등록을 원하지 않으면 **계획 없음으로 닫기**를 선택하세요. Actions가 중복·형식·초성 또는 주제 존재 여부를 검사하고, 승인 목록과 게임 테스트를 통과한 변경을 PR로 만들어 병합합니다. 단어의 뜻과 주제 적합성은 이슈를 닫기 전에 직접 확인합니다. 처리 결과는 해당 이슈 댓글에 표시됩니다.

이 기능은 기본 브랜치에 워크플로가 올라간 뒤 작동합니다. 저장소의 **Settings → Actions → General → Workflow permissions**에서 **Allow GitHub Actions to create and approve pull requests**를 켜고, 저장소가 squash merge를 허용해야 합니다. 기본 브랜치에 추가 병합 조건이 있으면 해당 조건도 충족해야 합니다. [GitHub Actions 저장소 설정](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)

## PowerShell에서 플레이

온라인 참가자는 [molgame.mjs](https://molgame.vercel.app/molgame.mjs) 파일과 Node.js 24가 필요합니다. 다운로드한 폴더에서 `node .\molgame.mjs join "닉네임" 초대코드`를 실행합니다.

Node.js 24를 설치하고 저장소에서 `npm.cmd ci`를 실행합니다. 로컬 서버는 별도 터미널에서 `npm.cmd start`로 시작합니다. 먼저 `npm.cmd run build`를 실행해 두면 브라우저에서 `http://127.0.0.1:3000`으로도 플레이할 수 있습니다.

```powershell
npm.cmd run play -- ws://127.0.0.1:3000 create "하늘" timed
npm.cmd run play -- ws://127.0.0.1:3000 join "바다" <초대코드>
```

끝말잇기, 훈민정음, 단어 대결은 세 가지 진행 방식을 지원합니다.

- **친선** (`friendly`)은 시간 제한 없이 진행하며 패스하면 차례를 넘깁니다.
- **30초** (`timed`)는 차례마다 30초이고, 패스하거나 시간이 지나면 탈락합니다.
- **서바이벌** (`survival`)은 15초로 시작합니다. 정답이 나올 때마다 다음 사람에게 주어지는 시간이 1초씩 줄어 최소 5초가 되며, 패스하거나 시간이 지나면 탈락합니다.

방장이 `/start`로 시작하고 `/end`로 라운드를 종료합니다. 단어를 그대로 입력하면 제출됩니다. `/chat 메시지`, `/pass`, `/help`, `/quit`도 사용할 수 있습니다.

앞 단어의 마지막 글자와 두음법칙으로 바뀐 글자를 모두 허용합니다. 예를 들어 `괴력 → 역사`, `남녀 → 여자`, `미래 → 내일`이 가능합니다. 변환은 앞 단어에서 다음 단어로 이어지는 방향에만 적용하며, 제출 단어는 사전에 등록되어 있어야 합니다.

첫 제시어는 두음법칙을 포함해 서로 다른 후속 단어가 3개 이상 있는 사전 단어에서 뽑습니다. 첫 제시어 자체는 후속 단어 수에 포함하지 않습니다.

끝말잇기에서 **전문용어 허용**을 켜면 [대한화학회 화학 명명법](https://kchem.org/iupacname)의 원소·화합물 이름을 추가로 사용할 수 있습니다. 원본 명명법의 한글 2~20글자 표기를 추렸고, 웹 표에 없는 네 원소는 [대한화학회 무기화합물 명명법](https://kchem.org/media?key=kcs%2Fhomepage%2Fiupacname1.pdf#page=8)에서 보완했습니다. `tools/chemical_names.py`는 원본 HTML에서 가공 파일을 다시 생성합니다(Beautiful Soup 필요).

등록된 전문용어는 띄어쓰기 유무와 관계없이 입력할 수 있으며, `소듐`과 `나트륨`처럼 같은 물질의 다른 이름은 라운드당 한 번만 사용할 수 있습니다. 다음 글자는 실제로 낸 표기의 마지막 글자를 따릅니다.

전문용어 옵션에는 국립국어원 **표준국어대사전**의 수학, 물리, 의학, 정보·통신, 법률, 음악 등 전문 분야가 표시된 명사와 구도 포함됩니다. 인명·지명·책명·일반 고유명은 제외했습니다. `technical-words.sqlite`는 표제어만 정규화해 담은 자료이며 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)을 적용합니다. 원본은 [표준국어대사전 XML 미러](https://github.com/spellcheck-ko/korean-dict-nikl-stdict)의 커밋 `3bac283568a6a2ef5e2645a752fd011de56893a2`이며, `python tools/technical_words.py <XML 폴더> technical-words.sqlite`로 재생성할 수 있습니다.

## 배포

Vercel에서 이 저장소를 가져오고 Node.js 24와 Fluid Compute를 사용합니다. Redis 통합에서 TLS 연결 문자열을 받아 프로젝트 환경 변수 `REDIS_URL`에 등록합니다. 배포 후 CLI에 `wss://<프로젝트주소>/api/game`을 전달합니다. 로컬 서버는 기본적으로 루프백과 메모리 저장소를 사용합니다.

배포 연결은 TLS로 보호됩니다. 서버는 단어 판정을 위해 입력을 읽고 최근 채팅 30개를 방 상태에 보관합니다. 방은 마지막 갱신 후 한 시간 동안 유지됩니다. 재접속 토큰은 실행 중인 CLI 메모리에만 보관합니다.

## 단어 출처

`words.sqlite`는 [국립국어원 한국어기초사전](https://krdict.korean.go.kr/) 2019년 8월 2일자 명사 목록과 [표준국어대사전 XML 미러](https://github.com/spellcheck-ko/korean-dict-nikl-stdict)의 일반 명사 표제어를 합친 자료입니다. 게임 규칙에 맞게 한글 2~20글자 단어를 수록하고, 동형어 번호를 제거한 뒤 중복을 합칩니다. 첫 제시어 후보는 한국어기초사전에서 고릅니다. 원본과 가공된 단어 데이터에는 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)이 적용됩니다.

```powershell
git clone https://github.com/spellcheck-ko/korean-dict-nikl-krdict.git .dictionary-source
git -C .dictionary-source checkout e7249562dca526461a347eb2cc5a2e67a17c4488
git clone https://github.com/spellcheck-ko/korean-dict-nikl-stdict.git .dictionary-source/standard
git -C .dictionary-source/standard checkout 3bac283568a6a2ef5e2645a752fd011de56893a2
python tools/dictionary.py .dictionary-source words.sqlite --standard-source .dictionary-source/standard
python tools/technical_words.py .dictionary-source/standard technical-words.sqlite
python tools/quiz_dictionary.py .dictionary-source/standard words.sqlite games/quiz.ts quiz-clues.sqlite
```

`quiz-clues.sqlite`는 같은 표준국어대사전 XML에서 한글 명사와 뜻풀이를 추려 만든 자음퀴즈 자료입니다. 뜻풀이의 공백을 정리하고 표제어를 직접 드러내는 힌트와 중복을 제외했습니다. 원본 사전에서 추출한 데이터에는 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)을 적용합니다.

[모두의 말뭉치](https://kli.korean.go.kr/boards/faqList.do)의 분석 JSON을 이용할 수 있는 경우, 생성 명령에 `--approved-corpus <폴더>`를 추가하면 일반명사 빈도를 시작 단어 우선순위에 반영합니다. 외부에 제공하는 데이터에 반영하려면 국립국어원의 결과물 공개 승인이 필요합니다.

게임 규칙은 `wordchain.ts`와 `games/`에 있고, WebSocket 연결은 `controller/`, 방·채팅 로직은 `service/impl/`, Redis·SQLite 접근은 `repository/`, 서버 모델은 `models/`에 있습니다. 서버, 브라우저, 터미널은 `shared/`의 메시지 타입과 상수를 공유합니다.

`npm.cmd run typecheck`로 타입을 검사하고, `npm.cmd test`로 테스트를 실행합니다. `npm.cmd run build`는 배포용 브라우저 및 터미널 파일을 생성합니다. Vercel 배포에도 같은 빌드 명령을 사용합니다.
