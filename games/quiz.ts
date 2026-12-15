import { DEFAULT_QUESTION_COUNT, DIFFICULTY } from '../shared/constants.ts';
import { readQuizClues } from '../repository/quiz-clue-repository.ts';
import { createRace } from './race.ts';

const easyClues = [
  ['껍질을 벗겨 먹는 노란 과일', '바나나'],
  ['비가 올 때 펼쳐 쓰는 물건', '우산'],
  ['야옹 하고 우는 반려동물', '고양이'],
  ['손목에 차고 시간을 확인하는 물건', '시계'],
  ['햇빛 쪽으로 고개를 돌리는 노란 꽃', '해바라기'],
  ['페달을 밟아 두 바퀴로 달리는 탈것', '자전거'],
  ['음식이나 음료를 차갑게 보관하는 가전', '냉장고'],
  ['글씨를 쓰고 지우개로 지울 수 있는 필기구', '연필'],
  ['책을 빌리거나 열람하는 곳', '도서관'],
  ['비가 그치고 햇빛이 비칠 때 보이는 일곱 빛깔', '무지개'],
  ['초록색 줄무늬 껍질 안에 붉은 과육이 있는 여름 과일', '수박'],
  ['눈을 둥글게 뭉쳐 만든 사람 모양', '눈사람'],
  ['얼굴이나 모습을 비춰 볼 수 있는 물건', '거울'],
  ['교차로에서 빨간불과 초록불로 통행을 알리는 장치', '신호등'],
  ['밤하늘의 하얀 별무리를 강에 빗대어 부르는 말', '은하수'],
  ['활주로에서 이륙하는 탈것', '비행기'],
  ['손으로 손잡이를 돌려 연필 끝을 깎는 도구', '연필깎이'],
  ['밥이나 국을 떠먹을 때 쓰는 식기', '숟가락'],
  ['배가 떠내려가지 않도록 바닥에 내려 고정하는 물건', '닻'],
  ['방이나 복도에서 위아래 층을 걸어서 오가는 구조', '계단'],
];
const normalClues = [
  ["꽃과 나비나 새가 함께 나오는 그림","화조도"],
  ["기차나 전철을 타거나 내리려고 기다리는 곳","승강장"],
  ["땅속으로 빗물이 스며들어 모인 물","지하수"],
  ["바닷물이 가장 높아진 때","만조"],
  ["먼 곳의 물체를 크게 당겨 보는 기구","망원경"],
  ["전기가 일시적으로 모두 끊긴 상태","정전"],
  ["계절에 따라 먼 거리를 이동하는 새","철새"],
  ["빛을 받아 다른 방향으로 되돌려 보내는 판","반사판"],
  ["고체가 액체를 거치지 않고 기체가 되는 현상","승화"],
  ["배의 돛대에 달아 바람을 받아 움직이게 하는 천","돛"],
  ["보름달 다음 날에 뜨는 달","열엿새달"],
  ["바위나 금속에 새겨 넣은 글씨","명문"],
  ["숲과 들에서 저절로 자란 꽃","들꽃"],
  ["해가 뜨기 전 동쪽 하늘이 희미하게 밝아지는 현상","여명"],
  ["물고기의 몸을 덮고 있는 얇은 조각","비늘"],
  ["옛날에 밤 시간을 알리는 데 쓴 물시계","자격루"],
  ["바위나 지층 사이가 벌어진 틈","균열"],
  ["꽃에서 꽃가루를 만드는 기관","수술"],
  ["달이 지구 그림자에 들어가 어두워지는 현상","월식"],
  ["종이나 천의 가장자리에 둘러 장식한 부분","테두리"],
];

const hardClues = [
  ["여울을 이루는 물의 좁은 길목","여울목"],
  ["저녁 무렵에 하늘을 덮는 어스레한 기운","땅거미"],
  ["바다에 길게 뻗어 나간 뾰족한 땅","곶"],
  ["너럭바위나 용암이 굳어 평평해진 바닥을 가리키는 제주말","빌레"],
  ["한낮에 잠깐 쉬거나 자는 잠","오수"],
  ["큰 물줄기에서 갈라져 나온 작은 물줄기","갈래물"],
  ["천에 수를 놓을 때 천을 팽팽히 펴는 틀","수틀"],
  ["잠이 어렴풋이 들어 있거나 잠에서 덜 깬 상태","잠결"],
  ["물체가 열을 잃으면서 물방울이 맺히는 현상","응결"],
  ["물이 불어 강가의 땅을 깎아 만든 낭떠러지","하식애"],
  ["달이 지구와 가장 가까워지는 궤도상의 지점","근지점"],
  ["밤에 생물이나 물질이 스스로 빛을 내는 현상","야광"],
  ["현악기의 줄을 얹어 받치는 작은 받침","안족"],
  ["옛날에 임금의 명을 받고 지방에 몰래 파견되던 관리","암행어사"],
  ["비석 글씨를 종이에 옮겨 찍은 본","탁본"],
  ["어떤 일이 뜻밖에 저절로 일어나는 것","우연"],
  ["사람의 음성을 기록한 이른 녹음 장치의 하나","축음기"],
  ["뒤엉켜 일이 풀리지 않는 상황을 비유하는 말","교착"],
  ["차가운 안개가 나뭇가지에 달라붙어 생긴 흰 얼음","상고대"],
  ["강 어귀에 퇴적물이 쌓여 만들어진 삼각형 모양의 지형","삼각주"],
];

// Keep the original question indexes readable for rounds already stored in Redis.
const pools = { easy: [] as number[], normal: [] as number[], hard: [] as number[] };
const clues = [easyClues, normalClues, hardClues].flatMap((group, index) => {
  const pool = Object.values(pools)[index];
  const offset = [0, easyClues.length, easyClues.length + normalClues.length][index];
  pool.push(...group.map((_, position) => offset + position));
  return group;
});
for (const { difficulty, hint, answer } of readQuizClues()) {
  pools[difficulty as keyof typeof pools].push(clues.length);
  clues.push([String(hint), String(answer)]);
}
const questions = clues.map(([hint, answer]) => {
  const consonants = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const actual = [...answer].map(syllable => consonants[Math.floor((syllable.charCodeAt(0) - 0xac00) / 588)]).join('');
  return { prompt: actual + ' · ' + hint, answer };
});
export const quiz = createRace(questions, 20_000, '정답이 아닙니다. 초성과 힌트를 다시 확인하세요.',
  options => pools[options?.quizDifficulty ?? DIFFICULTY.NORMAL],
  options => options?.quizQuestions ?? DEFAULT_QUESTION_COUNT);
