import { beforeEach, describe, expect, it } from 'vitest'
import {
  RECURRING_WORDS_LIMIT,
  RECURRING_WORDS_MIN_COUNT,
  SIGN_FINDER_MAX_CANDIDATES,
  SIGN_FINDER_MIN_COUNT,
  SIGN_FINDER_MIN_DREAMS,
  __resetSignFinderForTests,
  findRecurringWords,
  findSignCandidates,
  type RecurringWord,
  type SignCandidate,
} from './signFinder'
import type { DreamEntry } from './types'

/* ------------------------------ 도우미 ------------------------------ */

const DAY = 86_400_000
const BASE = new Date(2026, 10, 30, 8, 0, 0).getTime()

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function dateKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** i 가 클수록 오래된 꿈 (하루에 한 편) */
function dream(i: number, title: string, content: string, prefix = 'd'): DreamEntry {
  const at = BASE - i * DAY
  return {
    id: `${prefix}${i}`,
    date: dateKey(at),
    createdAt: at,
    updatedAt: at,
    title,
    content,
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
  }
}

function journal(entries: ReadonlyArray<readonly [string, string]>, prefix = 'd'): DreamEntry[] {
  return entries.map(([title, content], i) => dream(i, title, content, prefix))
}

const NONE = { mySigns: [], ignored: [] } as const

/** 개수 제한 없이 모든 후보 */
function allCandidates(dreams: DreamEntry[]): SignCandidate[] {
  return findSignCandidates(dreams, { ...NONE, max: 1000 }).candidates
}

function stems(candidates: SignCandidate[]): string[] {
  return candidates.map((c) => c.stem)
}

/** 검증용: 그 낱말이 글에 들어 있는 꿈의 편수 (알고리즘과 무관하게 글자만 찾습니다) */
function dreamsContaining(dreams: DreamEntry[], word: string): number {
  return dreams.filter((d) => `${d.title}\n${d.content}`.includes(word)).length
}

beforeEach(() => {
  __resetSignFinderForTests()
})

/* ------------------------------ 첫 번째 일기: 여러 말투가 섞인 44편 ------------------------------ */

const JOURNAL_A: ReadonlyArray<readonly [string, string]> = [
  [
    '학교 복도',
    '오래된 학교 복도를 혼자 걸어가고 있었다. 복도 끝에 엘리베이터가 있었는데 버튼을 눌러도 문이 열리지가 않았다. 갑자기 뒤에서 누군가 쫓아와서 계단으로 뛰어 내려갔다.',
  ],
  [
    '',
    '엄마랑 같이 바다에 갔다. 파도가 높이 올라와서 무서웠는데 엄마는 아무렇지도 않게 물속으로 들어가 버렸다. 나는 따라가지 못하고 그냥 서 있었다.',
  ],
  [
    '이빨 빠지는 꿈',
    '거울을 보는데 이빨이 하나씩 흔들리더니 전부 빠져 버렸다. 손바닥에 이빨을 모아 들고 어떻게 해야 할지 몰라서 한참을 울었다.',
  ],
  [
    '시험',
    '시험 시간인데 교실을 찾을 수가 없었다. 학교 건물이 미로처럼 바뀌어 있었고 계단을 아무리 올라가도 같은 층이 나왔다. 결국 시험은 보지도 못했다.',
  ],
  [
    '',
    '강아지가 집 안으로 들어와서 침대 위에 올라갔다. 어릴 때 키우던 강아지 같았는데 이름을 불러도 쳐다보지 않았다. 할머니가 옆에서 웃고 계셨다.',
  ],
  [
    '엘리베이터 추락',
    '회사 건물 엘리베이터를 탔는데 갑자기 아래로 떨어지기 시작했다. 숫자 화면이 이상하게 깜빡거렸고 비상 버튼은 눌리지 않았다. 바닥에 닿기 직전에 깼다.',
  ],
  [
    '',
    '친구들이랑 바다에서 놀았음. 물이 엄청 맑았는데 갑자기 상어가 나타나서 다들 도망감. 나만 못 움직여서 그대로 서 있었음.',
  ],
  [
    '할머니 집',
    '돌아가신 할머니 집에 갔는데 할머니가 밥을 차려 주셨다. 창고에서 뭔가 꺼내 오라고 하셔서 창고 문을 열었더니 안이 끝없이 넓었다.',
  ],
  [
    '',
    '학교에서 시험을 보는데 문제가 하나도 안 읽혔어. 글자가 계속 바뀌고 옆자리 친구는 벌써 다 풀고 나갔어. 너무 불안했어.',
  ],
  [
    '계단',
    '끝이 없는 계단. 내려가도 내려가도 계속 계단이 나옴. 중간에 엄마 목소리가 들렸는데 어디서 나는지 모르겠음.',
  ],
  [
    '',
    '엘리베이터 안에 혼자 있었어요. 층수 화면에 이상한 글자가 떠 있었고 문이 열리자 바다가 보였어요. 정말 신기했어요.',
  ],
  [
    '강아지',
    '길에서 강아지를 주웠다. 집에 데려가려고 했는데 강아지가 자꾸 다른 쪽으로 뛰어갔다. 쫓아가다 보니 처음 보는 동네였다.',
  ],
  ['', '이빨이 흔들려서 치과에 갔다. 의사가 엘리베이터를 타고 올라가라고 했는데 엘리베이터가 옆으로 움직였다.'],
  [
    '시험 망함',
    '시험지를 받았는데 전부 모르는 문제였음. 친구한테 물어보려고 했는데 선생님이 쳐다봄. 식은땀 남.',
  ],
  [
    '',
    '엄마가 창고에 가 보라고 해서 갔더니 어릴 때 쓰던 물건들이 그대로 있었다. 먼지가 많이 쌓여 있었고 구석에 낡은 자전거가 있었다.',
  ],
  [
    '바다 위를 걸음',
    '바다 위를 걸어 다녔다. 발밑으로 물고기가 지나가는 게 보였다. 멀리 섬이 있어서 그쪽으로 걸어갔는데 아무리 가도 가까워지지 않았다.',
  ],
  [
    '',
    '친구가 전화를 해서 학교로 오라고 했다. 가 보니 학교 운동장에 아무도 없었고 교문은 잠겨 있었다. 전화를 다시 걸었는데 받지 않았다.',
  ],
  [
    '할머니',
    '할머니랑 시장에 갔어요. 할머니는 계속 앞으로 걸어가시는데 저는 따라갈 수가 없었어요. 사람들이 너무 많았어요.',
  ],
  ['', '화면이 깨진 휴대폰. 전화를 걸려고 하는데 화면에 숫자가 안 눌림. 계속 틀린 번호만 눌러짐.'],
  [
    '이빨',
    '웃다가 이빨이 우수수 떨어졌다. 엄마한테 보여 줬는데 엄마는 괜찮다고만 했다. 거울을 보니 이빨이 다시 자라고 있었다.',
  ],
  ['', '계단을 올라가는데 다리가 너무 무거웠다. 한 칸 올라갈 때마다 숨이 찼다. 위에서 친구가 빨리 오라고 소리쳤다.'],
  [
    '학교 옥상',
    '학교 옥상에서 하늘을 날았다. 처음에는 무서웠는데 점점 높이 올라가니까 기분이 좋아졌다. 아래로 운동장이 작게 보였다.',
  ],
  ['', '강아지랑 산책하다가 길을 잃었음. 처음 보는 골목. 강아지는 어느새 없어지고 혼자 남음.'],
  ['', '시험 보러 가는 길에 버스를 놓쳤다. 뛰어가다가 넘어졌는데 일어나 보니 바다 한가운데였다.'],
  ['엘리베이터', '엘리베이터 버튼이 전부 사라짐. 문도 안 열림. 누군가 밖에서 문을 두드렸는데 대답할 수가 없었음.'],
  [
    '',
    '친구랑 영화를 보러 갔다. 극장 화면이 너무 커서 고개를 들어야 했다. 영화 속 장면이 갑자기 현실이 되었고 우리는 화면 안으로 들어가 있었다.',
  ],
  ['', '할머니가 창고 열쇠를 주셨다. 창고 안에는 계단이 있었고 계단을 내려가니 넓은 방이 나왔다.'],
  ['늦잠', '늦잠을 자서 시험에 늦었어. 엄마가 왜 안 깨웠냐고 화를 냈는데 엄마는 아무 말도 안 했어.'],
  ['', '친구들과 여행을 갔다. 숙소가 이상하게 생겼고 방마다 문이 여러 개였다. 밤에 누군가 문을 두드려서 다들 깼다.'],
  ['', '낯선 도시를 걷고 있었다. 건물들이 전부 기울어져 있었고 사람은 한 명도 없었다. 조용해서 오히려 편안했다.'],
  ['비행', '하늘을 날아다녔다. 구름 사이를 지나갈 때 차가운 느낌이 들었다. 꿈이라는 걸 깨달을 수 있었는데 금방 깨 버렸다.'],
  ['', '집에 불이 났는데 아무도 도망가지 않았다. 나 혼자 소리를 질렀는데 목소리가 나오지를 않았다.'],
  ['지각', '회사에 늦어서 뛰어갔는데 신발이 자꾸 벗겨졌다. 겨우 도착했더니 회사 건물이 없어져 있었다.'],
  ['', '옛날에 살던 집. 방 구조가 조금 달랐음. 거실에 모르는 사람이 앉아 있었는데 이상하게 무섭지는 않았음.'],
  [
    '',
    '기차를 타고 어딘가로 가고 있었다. 창밖으로 눈이 내리고 있었고 옆자리에는 아무도 없었다. 내릴 역을 지나쳐 버렸다.',
  ],
  ['거울', '거울 속 내 얼굴이 조금 달라 보였다. 눈이 너무 커서 이상했는데 그때는 별로 신경 쓰지 않았다.'],
  ['', '비가 엄청 오는 날이었어요. 우산이 없어서 뛰었는데 물웅덩이에 빠졌어요. 옷이 다 젖었는데 금방 말랐어요.'],
  ['', '모르는 사람들이랑 식당에서 밥을 먹었다. 음식이 계속 나오는데 아무리 먹어도 배가 부르지 않았다.'],
  ['숲', '숲속을 걸었다. 나무가 엄청 컸고 새소리가 들렸다. 길을 따라가다 보니 작은 오두막이 나왔다.'],
  ['', '발표를 해야 하는데 준비한 자료가 없어졌다. 다들 나를 쳐다보는데 말이 나오지 않았다. 손이 떨렸다.'],
  ['', '지하철을 잘못 타서 모르는 역에 내렸음. 지도 앱도 안 열림. 그냥 걸었음.'],
  ['고양이', '창문으로 고양이가 들어왔다. 쓰다듬으려고 하니까 말을 했다. 무슨 말인지는 기억이 안 난다.'],
  ['', '수영장에서 수영을 하는데 물속에서도 숨을 쉴 수 있었다. 신기해서 계속 잠수했다.'],
  ['', '이사를 가는 날. 짐을 싸는데 상자가 계속 늘어남. 트럭은 오지도 않음.'],
]

/* ------------------------------ 두 번째 일기: 다른 말투, 다른 소재 30편 ------------------------------ */

const JOURNAL_B: ReadonlyArray<readonly [string, string]> = [
  [
    '회사',
    '회사에서 회의를 하는데 내 자리만 없었음. 팀장님이 계속 뭐라고 하는데 하나도 안 들림. 화장실에 가고 싶었는데 문이 다 잠겨 있었음.',
  ],
  [
    '',
    '지하철을 탔는데 내려야 할 역을 자꾸 지나침. 옆에 앉은 사람이 고양이를 안고 있었는데 고양이가 나를 계속 쳐다봄.',
  ],
  [
    '비행기 놓침',
    '공항에 늦게 도착해서 비행기를 놓쳤어. 여권도 없고 돈도 없어서 어떻게 할수가 없었어. 그냥 주저앉아서 울었어.',
  ],
  [
    '',
    '자동차를 운전하는데 브레이크가 안 밟혔다. 속도가 점점 빨라져서 너무 무서웠다. 핸들을 꺾었더니 그대로 하늘로 날아올랐다.',
  ],
  [
    '화장실 찾기',
    '화장실을 찾아다녔는데 가는 곳마다 문이 없거나 너무 더러웠다. 겨우 찾은 화장실은 벽이 유리로 되어 있었다.',
  ],
  [
    '',
    '전화가 계속 울리는데 받을 수가 없었어요. 화면을 눌러도 반응이 없었어요. 누구한테서 온 전화인지 알고 싶었어요.',
  ],
  [
    '',
    '고양이가 말을 걸어서 깜짝 놀랐다. 회사 얘기를 물어봤는데 제대로 대답하지 못했다. 고양이는 실망한 것 같았다.',
  ],
  ['돈', '길에서 돈을 엄청 많이 주웠음. 주머니에 넣는데 넣어도 넣어도 계속 나옴. 누가 볼까봐 불안했음.'],
  [
    '',
    '지하철 문이 열렸는데 바로 바다였어요. 사람들은 아무렇지 않게 걸어나가고 있었어요. 저만 이상하다고 느꼈어요.',
  ],
  [
    '',
    '회사에 지각해서 뛰어갔는데 엘리베이터가 고장나 있었다. 계단으로 올라가다가 구두가 벗겨졌다. 그런데도 계속 뛰었다.',
  ],
  [
    '비행기',
    '비행기 안에서 창밖을 보는데 날개가 없었음. 승무원한테 말했는데 원래 그런 거라고 함. 아무도 신경을 안 씀.',
  ],
  [
    '',
    '자동차 뒷자리에 앉아 있었는데 운전석에 아무도 없었다. 차는 혼자서 잘 가고 있었고 나는 이상하게 편안했다.',
  ],
  [
    '',
    '전화를 걸어야 하는데 번호가 생각나지 않았다. 손가락이 자꾸 다른 숫자를 눌렀다. 급한 일이었는데 결국 못 걸었다.',
  ],
  [
    '고양이 세 마리',
    '집에 고양이가 세 마리나 있었어. 우리 집은 고양이를 안 키우는데. 밥을 주려고 했는데 사료가 돈으로 바뀌었어.',
  ],
  ['', '화장실에 들어갔는데 칸막이가 없었다. 사람들이 지나가면서 쳐다보는데 나올 수도 없었다.'],
  [
    '',
    '지하철에서 잠들었다가 깼는데 종점이었다. 밖으로 나와 보니 어릴 때 살던 동네였다. 돌아갈 방법을 몰라서 한참 헤맸다.',
  ],
  [
    '회사 사람들',
    '회사 사람들이랑 여행을 갔는데 다들 나만 빼고 사진을 찍었음. 기분이 좀 그랬음. 비행기 시간이 다 돼서 뛰었음.',
  ],
  ['', '돈을 잃어버려서 온 집을 뒤졌다. 서랍 안에는 이상한 열쇠만 가득했다. 지갑은 끝내 못 찾았다.'],
  ['', '자동차가 물에 빠졌는데 숨을 쉴 수 있었어요. 창문을 열고 헤엄쳐서 나왔어요. 밖은 이상하게 밝았어요.'],
  ['', '전화로 누군가와 오래 이야기를 했음. 목소리는 익숙한데 누군지는 모르겠음. 끊고 나서 한참 멍했음.'],
  ['', '고양이랑 같이 지하철을 탔다. 사람들이 다 고양이 얼굴을 하고 있었다. 이상한 줄도 몰랐다.'],
  ['', '화장실 거울을 봤는데 내 얼굴이 아니었음. 손을 씻는데 물이 위로 올라감. 그때 꿈인 걸 알았는데 바로 깸.'],
  [
    '출장',
    '출장을 가야 하는데 비행기 표가 없어졌다. 가방을 다 뒤졌는데 안 나왔다. 회사에는 뭐라고 말해야 할지 걱정됐다.',
  ],
  ['', '주차장에서 자동차를 못 찾았어. 분명히 여기 세웠는데. 층마다 다 돌아다녔는데 내 차만 없었어.'],
  ['', '로또에 당첨돼서 돈을 받으러 갔는데 은행이 문을 닫았다. 내일 다시 오라고 했는데 내일이 오지를 않았다.'],
  ['', '모르는 번호로 전화가 왔다. 받았더니 돌아가신 할아버지였다. 잘 지내냐고 물으셔서 그렇다고 했다.'],
  ['', '수업 시간에 졸았는데 선생님이 내 이름을 불렀다. 일어나려고 했는데 다리가 움직이지가 않았다.'],
  ['', '산을 오르는데 정상이 보이지를 않았다. 올라가도 올라가도 끝이 없었다. 중간에 쉬었다가 다시 올라갔다.'],
  ['', '마트에서 장을 보는데 계산대가 없었음. 카트를 밀고 계속 돌아다님. 물건은 자꾸 늘어남.'],
  ['', '눈이 많이 와서 길이 다 막혔다. 차들이 줄지어 서 있었고 사람들은 걸어가고 있었다. 나도 걸어가 보기로 했다.'],
]

/* ------------------------------ 함정 모음: 명사처럼 보이는 동사·부사·덩어리 ------------------------------ */

const TRAPS: readonly string[] = [
  '방에 들어가 보니 아무도 없었다. 들어 보니 이상한 소리였다. 다리가 움직이지가 않았다. 어떻게 할수가 없었다. 내가 본것이 무엇인지 몰랐다. 꿈임을 깨달을 수 없었다. 정신없이 뛰었다. 실제로 일어난 일 같았다. 나중에 생각해 보니 이상했다. 방은 깨끗이 치워져 있었다. 낯선이 한 명이 서 있었다. 누군가가 나를 끌고가 버렸다. 뒤에서 뭔가가 쫓아와 겁이 났다. 가만히 있기로 하기가 어려웠다. 그런생각이 들었다. 어디인지를 알 수 없었다. 집에 갔다가 다시 나왔다. 오른쪽으로 돌았다. 그는 말없이 걸었다. 마침내 도착하였다.',
  '집에 들어가서 불을 켰다. 문 앞에 들어가 서 있었다. 손이 움직이지를 못했다. 할수는 있었지만 하지 않았다. 내가 본것을 말하지 못했다. 꿈임이 분명했다. 정신없는 하루였다. 실제로는 아무 일도 없었다. 나중에는 괜찮아졌다. 깨끗한 방이었다. 낯선 사람이 말을 걸었다. 누군가를 끌고 갔다. 뭔가를 쫓아 뛰었다. 하기로 한 일을 잊었다. 그런생각을 하다가 깼다. 누구인지는 몰랐다. 학교에 갔다는 기억만 있다. 오른쪽에 문이 있었다. 끝없이 이어진 길이었다. 한참을 생각하였다.',
  '안으로 들어가 앉았다. 소리를 들어 보려고 했다. 몸이 움직이지도 않았다. 할수 없이 돌아섰다. 본것 같기도 했다. 꿈임을 알았다. 정신없이 도망쳤다. 실제 상황 같았다. 나중 일은 기억나지 않는다. 깨끗이 잊었다. 낯선이 따라왔다. 끌고갔다. 쫓아왔다. 하기가 싫었다. 그런생각이 자꾸 났다. 했는지가 궁금했다. 갔다가 왔다. 왼쪽으로 갔다. 말없는 사람이었다. 끝없는 길처럼 보였다. 천천히 움직였다. 누가 속삭였다.',
]

function trapJournal(): DreamEntry[] {
  const out: DreamEntry[] = []
  for (let i = 0; i < 12; i++) out.push(dream(i, '', TRAPS[i % TRAPS.length], 't'))
  return out
}

/* ------------------------------ 동사·부사·접속어만 되풀이되는 글 ------------------------------ */

const VERBS_ONLY: readonly string[] = [
  '갑자기 뒤에서 누가 나를 불렀다. 돌아보니 아무도 없었고 다시 걸어가기 시작했다.',
  '어디론가 계속 걸어가고 있었는데 왜 가는지는 몰랐다. 그냥 가야만 할 것 같았다.',
  '누군가에게 쫓기고 있었다. 도망가려고 했는데 발이 떨어지지 않았다. 소리를 지르려고 해도 목소리가 나오지 않았다.',
  '높은 곳에서 떨어지는 꿈이었다. 떨어지다가 깜짝 놀라서 깼다.',
  '하늘을 날아다니다가 내려오고 싶었는데 내려오는 방법을 몰랐다.',
  '뭔가를 찾아다녔는데 뭘 찾는지는 모르겠다. 찾아도 찾아도 나오지 않았다.',
  '집으로 돌아가야 하는데 길을 잃어버렸다. 돌아가는 길이 계속 바뀌었다.',
  '문을 열고 나가 보니 전혀 다른 곳이었다. 나가자마자 문이 사라졌다.',
  '일어나 보니 꿈이었다. 일어나서 물을 마셨다. 다시 자려고 누웠는데 잠이 오지 않았다.',
  '올라가도 올라가도 끝이 없었다. 올라가다 지쳐서 주저앉았다.',
  '그 사람이 다가와 말을 걸었다. 다가와서는 아무 말도 하지 않았다. 다가오는 게 무서웠다.',
  '지나가는 사람들이 전부 나를 쳐다봤다. 지나가다 멈춰서 한참을 봤다.',
  '빠져나와 보니 밖은 밤이었다. 빠져나오는 데 한참 걸렸다.',
  '따라가 보니 막다른 길이었다. 따라가다가 놓쳤다. 따라오는 사람은 없었다.',
  '넘어가려고 했는데 담이 너무 높았다. 넘어가다 떨어졌다.',
  '건너가 보려고 했지만 다리가 끊겨 있었다. 건너가는 사람은 아무도 없었다.',
  '달려가 안겼다. 달려가다 넘어졌다. 달려가는 내내 울었다.',
  '날아가 버렸다. 날아가는 새를 봤다. 날아가다가 떨어졌다.',
  '뛰어가 문을 닫았다. 뛰어가다 숨이 찼다.',
  '찾아가 보니 빈집이었다. 찾아가는 길은 멀었다.',
  '들어와 앉으라고 했다. 들어와서 보니 방이 넓었다. 들어오는 사람마다 인사를 했다.',
  '나와 보니 비가 오고 있었다. 나와서 한참 걸었다. 나오는 길에 넘어졌다.',
  '내려와 보니 아무도 없었다. 내려와서 물을 마셨다.',
  '돌아와 보니 집이 없어졌다. 돌아와서 한참 울었다.',
  '걸어와 손을 잡았다. 걸어오는 모습이 낯설었다.',
  '했는데 안 됐다. 한다고 했는데 못 했다. 간다고 말했다. 본다고 했다.',
  '그런데 이상하게 무섭지가 않았다. 오히려 편안했다. 그래서 그냥 있었다. 하지만 곧 깼다.',
  '같이 가자고 했다. 많이 걸었다. 높이 뛰었다. 깊이 잠들었다. 멀리 갔다.',
  '그대로 멈췄다. 따로 떨어졌다. 서로 쳐다봤다. 새로 지은 집이었다. 주로 밤이었다. 바로 깼다. 제대로 보이지 않았다.',
  '아무도 없었다. 별로 무섭지 않았다. 그런 느낌이었다. 어떤 사람이 있었다. 있는 그대로였다. 없는 것 같았다. 같은 장소였다. 하는 수 없이 돌아섰다. 되는 일이 없었다.',
  '뭔가 이상했다. 누군가 있었다. 어딘가 익숙했다. 언젠가 본 곳이었다.',
  '때문에 늦었다. 나중에 알았다. 동시에 일어났다. 그 중에 하나였다.',
  '생각이 났다. 느낌이 이상했다. 기분이 좋았다. 기억이 안 난다. 순간 깼다. 다음 장면에서 처음으로 마지막까지 봤다.',
  '걸었어요. 뛰었어요. 무서웠어요. 좋았어요. 했습니다. 갔습니다. 있었는데 없었지만 가면서 보려고 하다가 그만뒀다.',
]

/** 문장을 세 편씩 돌려 가며 묶어, 모든 문장이 여러 편에 되풀이되게 합니다. */
function verbJournal(): DreamEntry[] {
  const out: DreamEntry[] = []
  for (let i = 0; i < 18; i++) {
    const parts: string[] = []
    for (let k = 0; k < VERBS_ONLY.length; k++) if ((k + i) % 3 !== 0) parts.push(VERBS_ONLY[k])
    out.push(dream(i, '', parts.join(i % 2 === 0 ? ' ' : '\n'), 'v'))
  }
  return out
}


/** 후보로 나오면 안 되는 것들: 동사 조각, 부사, 대명사, 뜻이 넓은 말, 조사가 붙은 채로 남은 꼴 */
const JUNK = `
  들어 들어가 들어와 나가 나와 올라 올라가 올라와 내려 내려가 내려와 돌아 돌아가 걸어 걸어가 뛰어 뛰어가 달려
  달려가 날아 날아가 따라 따라가 넘어 넘어가 떨어져 일어나 찾아 찾아가 쫓아 쫓아와 다가 다가와 지나 지나가
  건너 건너가 빠져나 빠져나와 도망 도망가 갔다 했다 있었다 봤다 간다 한다 있었 없었 했는 됐다 같았다
  같이 많이 높이 깊이 멀리 때문 나중 동시 뭔가 누군가 어딘가 언젠가 그대로 그대 따로 서로 새로 주로 바로
  제대로 제대 아무 아무도 별로 그런 어떤 있는 없는 같은 하는 되는 모르는 이상한
  꿈 꿈속 잠 생각 느낌 기분 기억 순간 다음 처음 마지막 정도 사이 동안 이후 오늘 어제 내일 아침 그때 그곳
  거기 여기 저기 어디 누구 무엇 우리 자신 자기 혼자 모습 장면 상황 이상 부분 하나 내용 이유 주변 근처 안쪽
  바깥 사람 사람들 모두 전부 계속 다시 그냥 정말 너무 조금 갑자기 그리고 그런데 그래서 하지만 그러다 결국
  역시 아마 현실 소리 문제 한참 다들
  학교에 학교에서 학교가 학교로 엄마가 엄마는 엄마랑 친구들 친구가 친구들이 바다가 바다에 바다에서 계단을
  회사에 회사에서 고양이가 고양 지하철을 전화가 화장실에
  움직이지 열리지 보이지 나오지 가까워지지 할수 할지 본것 하기 보기 깨달 떠오 정신없 실제 깨끗 낯선 끌고 타고
  한명 무슨일 그런생각 꿈임 오른쪽 왼쪽 말없 끝없 움직 속삭 도착하 생각하 어디인지 누구인지 했는지
`
  .split(/\s+/)
  .filter(Boolean)

/** 모든 후보가 지켜야 하는 조건 */
function expectWellFormed(candidates: SignCandidate[], dreams: DreamEntry[]): void {
  const byId = new Map(dreams.map((d) => [d.id, d]))
  for (const c of candidates) {
    expect(c.stem, c.stem).toMatch(/^[가-힣]{2,}$/)
    expect(c.count, c.stem).toBeGreaterThanOrEqual(SIGN_FINDER_MIN_COUNT)
    expect(c.dreamIds, c.stem).toHaveLength(c.count)
    expect(new Set(c.dreamIds).size, c.stem).toBe(c.count)
    expect(JUNK, c.stem).not.toContain(c.stem)
    // 낱말이 실제로 그 꿈들에 적혀 있어요
    for (const id of c.dreamIds) {
      const d = byId.get(id)
      expect(d, `${c.stem} ${id}`).toBeDefined()
      expect(`${d?.title}\n${d?.content}`, `${c.stem} ${id}`).toContain(c.stem)
    }
    // 발췌: 가장 최근 꿈부터 최대 3개, 낱말이 적힌 그대로 들어 있고 한 줄
    expect(c.examples.length, c.stem).toBe(Math.min(3, c.count))
    expect(c.examples.map((e) => e.dreamId)).toEqual(c.dreamIds.slice(0, c.examples.length))
    for (const e of c.examples) {
      expect(e.text, c.stem).toContain(c.stem)
      // at 은 발췌 안에서 센 낱말이 시작하는 자리예요
      expect(e.text.startsWith(c.stem, e.at), `${c.stem} @${e.at} ${e.text}`).toBe(true)
      expect(e.at === 0 || !/[가-힣]/.test(e.text[e.at - 1]), `${c.stem} @${e.at} ${e.text}`).toBe(true)
      expect(e.text, c.stem).not.toContain('\n')
      expect(e.text.length, e.text).toBeLessThanOrEqual(70)
      expect(e.date).toBe(byId.get(e.dreamId)?.date)
    }
  }
  // 많이 나온 순 → 최근에 나온 순 → 가나다순
  for (let i = 1; i < candidates.length; i++) {
    const a = candidates[i - 1]
    const b = candidates[i]
    expect(a.count, `${a.stem} / ${b.stem}`).toBeGreaterThanOrEqual(b.count)
  }
}

describe('findSignCandidates: 여러 말투가 섞인 일기', () => {
  const dreams = journal(JOURNAL_A)
  /** 되풀이되도록 심어 둔 명사와, 그 낱말이 나오는 꿈의 편수 */
  const EXPECTED: Record<string, number> = {
    친구: 7,
    학교: 5,
    계단: 5,
    엘리베이터: 5,
    바다: 5,
    엄마: 5,
    시험: 5,
    건물: 4,
    할머니: 4,
    화면: 4,
    버튼: 3,
    이빨: 3,
    거울: 3,
    강아지: 3,
    창고: 3,
  }

  it('일기는 44편이에요', () => {
    expect(dreams).toHaveLength(44)
  })

  it('심어 둔 명사를 정확한 편수와 함께 찾아요', () => {
    const result = findSignCandidates(dreams, { ...NONE, max: 1000 })
    expect(result.analyzed).toBe(44)
    expect(result.enough).toBe(true)
    const found = Object.fromEntries(result.candidates.map((c) => [c.stem, c.count]))
    expect(found).toEqual(EXPECTED)
    // 편수는 글자만 세어 본 값과도 같아요 (알고리즘과 무관한 검산)
    for (const c of result.candidates) expect(c.count, c.stem).toBe(dreamsContaining(dreams, c.stem))
  })

  it('동사 조각·부사·뜻이 넓은 말은 하나도 나오지 않아요', () => {
    const list = allCandidates(dreams)
    for (const junk of JUNK) expect(stems(list), junk).not.toContain(junk)
    expectWellFormed(list, dreams)
  })

  it('많이 나온 순, 같으면 최근에 나온 순으로 늘 같은 차례예요', () => {
    const order = stems(allCandidates(dreams))
    expect(order).toEqual([
      '친구',
      '학교',
      '계단',
      '엘리베이터',
      '바다',
      '엄마',
      '시험',
      '건물',
      '할머니',
      '화면',
      '버튼',
      '이빨',
      '거울',
      '강아지',
      '창고',
    ])
    // 저장된 순서가 뒤섞여 있어도 결과는 같아요 (날짜로 다시 정렬)
    const shuffled = dreams.slice().sort((a, b) => (a.id.length - b.id.length) * 7 + a.content.length - b.content.length)
    __resetSignFinderForTests()
    expect(stems(allCandidates(shuffled))).toEqual(order)
    expect(allCandidates(shuffled)).toEqual(allCandidates(dreams.slice().reverse()))
  })

  it('기본으로는 12개까지만 돌려줘요', () => {
    const result = findSignCandidates(dreams, NONE)
    expect(SIGN_FINDER_MAX_CANDIDATES).toBe(12)
    expect(result.candidates).toHaveLength(12)
    expect(stems(result.candidates)).toEqual(stems(allCandidates(dreams)).slice(0, 12))
  })

  it('복수형 "친구들" 은 "친구" 로 합쳐 세요', () => {
    const friend = allCandidates(dreams).find((c) => c.stem === '친구')
    expect(friend?.count).toBe(7)
    // 0번이 가장 최근 꿈: 친구들이랑(6), 친구는(8), 친구한테(13) …
    expect(friend?.dreamIds).toEqual(['d6', 'd8', 'd13', 'd16', 'd20', 'd25', 'd28'])
    expect(friend?.examples[0].text).toContain('친구들이랑')
  })

  it('발췌는 낱말 앞뒤를 보여 주고, 잘린 쪽에 말줄임표를 붙여요', () => {
    const list = allCandidates(dreams)
    const school = list.find((c) => c.stem === '학교')
    expect(school?.examples[0]).toEqual({
      dreamId: 'd0',
      date: dreams[0].date,
      text: '오래된 학교 복도를 혼자 걸어가고 있었다. 복도 끝에 엘리베이터가 있었는데 버튼을 눌러도 문이…',
      at: 4,
    })
    const stairs = list.find((c) => c.stem === '계단')
    expect(stairs?.examples[0].text).toMatch(/^….*계단으로 뛰어 내려갔다\.$/)
    // 제목에만 낱말이 있으면 제목을 보여 줘요
    const exam = list.find((c) => c.stem === '시험')
    expect(exam?.examples.map((e) => e.dreamId)).toEqual(['d3', 'd8', 'd13'])
    expect(exam?.examples[2].text).toBe('시험 망함')
  })
})

describe('findSignCandidates: 다른 말투의 일기', () => {
  const dreams = journal(JOURNAL_B, 'b')
  const EXPECTED: Record<string, number> = {
    회사: 5,
    화장실: 4,
    고양이: 4,
    지하철: 4,
    비행기: 4,
    자동차: 4,
    전화: 4,
  }

  it('일기는 30편이에요', () => {
    expect(dreams).toHaveLength(30)
  })

  it('되풀이되는 명사만, 군더더기 없이 찾아요', () => {
    const list = allCandidates(dreams)
    expect(Object.fromEntries(list.map((c) => [c.stem, c.count]))).toEqual(EXPECTED)
    for (const c of list) expect(c.count, c.stem).toBe(dreamsContaining(dreams, c.stem))
    for (const junk of JUNK) expect(stems(list), junk).not.toContain(junk)
    expectWellFormed(list, dreams)
  })

  it('한 음절 낱말(돈, 문, 집)은 여러 번 나와도 후보가 아니에요', () => {
    expect(dreamsContaining(dreams, '돈')).toBeGreaterThanOrEqual(5)
    expect(stems(allCandidates(dreams))).not.toContain('돈')
  })

  it('두 일기를 합쳐도 엉뚱한 낱말이 끼지 않아요', () => {
    const both = [...journal(JOURNAL_A), ...dreams]
    const list = allCandidates(both)
    expectWellFormed(list, both)
    const allowed = new Set([
      ...Object.keys(EXPECTED),
      ...words('친구 학교 계단 엘리베이터 바다 엄마 시험 건물 할머니 화면 버튼 이빨 거울 강아지 창고'),
      // 합치면 세 편을 넘기는 명사
      ...words('하늘 숫자 번호 얼굴 목소리'),
    ])
    for (const c of list) expect(allowed.has(c.stem), c.stem).toBe(true)
    expect(list.find((c) => c.stem === '엘리베이터')?.count).toBe(6)
  })
})

function words(list: string): string[] {
  return list.split(/\s+/).filter(Boolean)
}

/** 문단들을 번갈아 n 편의 일기로 만듭니다. */
function repeated(paragraphs: readonly string[], n: number, prefix: string): DreamEntry[] {
  const out: DreamEntry[] = []
  for (let i = 0; i < n; i++) out.push(dream(i, '', paragraphs[i % paragraphs.length], prefix))
  return out
}

describe('findSignCandidates: 명사처럼 보이는 함정', () => {
  it('되풀이되는 동사·부사·붙여 쓴 덩어리는 후보가 되지 않아요', () => {
    // 들어가/들어, 움직이지가, 할수가, 본것이, 꿈임을, 정신없이, 실제로, 나중에, 깨끗이, 낯선이, 끌고가, 쫓아와 …
    expect(allCandidates(trapJournal())).toEqual([])
  })

  it('동사와 접속어만 되풀이되는 글에서는 아무것도 찾지 않아요', () => {
    const dreams = verbJournal()
    expect(dreams).toHaveLength(18)
    expect(allCandidates(dreams)).toEqual([])
  })

  it('뜻이 너무 넓은 말은 조사가 여러 가지로 붙어도 내놓지 않아요', () => {
    const dreams = repeated(
      [
        '집에 가면 엄마가 있었다. 물건을 사고 나왔다. 그렇게 하게 됐다. 가게 됐다. 타고가 버렸다. 떠오를 때마다 무서웠다. 먹을 수 없었다. 잡아먹을 듯이 봤다. 그럴리가 없다고 생각했다. 가는중에 깼다. 한명이 서 있었다. 무슨일이 있었는지 몰랐다. 아무것도 없었다. 그것이 뭔지 몰랐다. 여기에 있었다. 거기에서 기다렸다. 어디에도 없었다. 이것을 봤다. 우리가 갔다. 자신이 없었다. 모두가 웃었다. 하나가 남았다. 혼자가 됐다. 오늘은 맑았다. 어제의 일이었다. 아침에 깼다. 그때의 기분이었다. 그곳에 갔다. 사람이 많았다. 사람들이 봤다. 현실이 아니었다. 결국은 깼다. 생각이 났다. 느낌이 왔다. 순간에 깼다. 처음에 봤다. 마지막에 웃었다.',
        '집에 가면 좋겠다고 생각했다. 옷을 사고 싶었다. 하게 되면 좋겠다. 가게 되어 기뻤다. 타고가 보니 멀었다. 타고 있었다. 떠오를 수 없었다. 먹을 것이 없었다. 잡아먹은 줄 알았다. 그럴리는 없었다. 가는중이었다. 한명은 웃었다. 무슨일을 하는지 물었다. 아무것이 없었다. 그것을 들었다. 여기는 어디인지 몰랐다. 거기가 어딘지 몰랐다. 어디가 어딘지 몰랐다. 이것이 뭔지 몰랐다. 우리는 걸었다. 자신을 봤다. 모두를 불렀다. 하나를 골랐다. 혼자를 택했다. 오늘이 며칠인지 몰랐다. 어제가 생각났다. 아침이 왔다. 그때가 좋았다. 그곳이 그리웠다. 사람을 봤다. 사람들을 불렀다. 현실을 잊었다. 결국에는 깼다. 생각을 했다. 느낌을 받았다. 순간이 지나갔다. 처음이 아니었다. 마지막이 됐다.',
        '가면 뭐하냐고 했다. 사고 싶은 것을 샀다. 하게 뒀다. 가게 뒀다. 타고가 좋았다. 타고는 있었다. 떠오를 것 같았다. 먹은 것이 없었다. 잡아먹을 것 같았다. 그럴리 없었다. 가는중에도 생각했다. 한명을 봤다. 무슨일은 없었다. 아무것은 아니었다. 그것은 꿈이었다. 여기를 떠났다. 거기를 지났다. 어디를 가는지 몰랐다. 이것은 뭔지 몰랐다. 우리를 봤다. 자신은 몰랐다. 모두는 아니었다. 하나는 남았다. 혼자는 싫었다. 오늘을 기억한다. 어제를 떠올렸다. 아침을 먹었다. 그때를 기억한다. 그곳을 떠났다. 사람은 없었다. 사람들은 갔다. 현실은 달랐다. 결국을 몰랐다. 생각은 없었다. 느낌은 좋았다. 순간을 놓쳤다. 처음을 떠올렸다. 마지막을 봤다.',
      ],
      9,
      's',
    )
    expect(allCandidates(dreams)).toEqual([])
  })

  it('이동 동사(들어가, 나와, 올라가 …)를 "명사 + 가/와" 로 읽지 않아요', () => {
    const chains = words(
      '들어가 들어와 나가 나와 올라가 올라와 내려가 내려와 돌아가 돌아와 걸어가 걸어와 뛰어가 뛰어와 달려가 달려와 날아가 날아와 따라가 따라와 넘어가 넘어와 찾아가 찾아와 쫓아가 쫓아와 다가가 다가와 지나가 건너가 건너와 빠져나가 빠져나와 도망가 튀어나와 걸어나와 흘러나와 떠내려가 끌려가 잡혀가 데려가 가져가 다녀와',
    )
    // 한 편은 '○○가 보니', 다음 편은 어간만(들어 보니), 그다음은 '○○갔다' 꼴
    const a = chains.map((v) => `${v} 보니 어두웠다.`).join(' ')
    const b = chains.map((v) => `${v.slice(0, -1)} 보려고 했다.`).join(' ')
    const c = chains.map((v) => `${v.slice(0, -1)}${v.endsWith('가') ? '갔다' : '왔다'}.`).join(' ')
    const list = allCandidates(repeated([a, b, c], 9, 'm'))
    expect(list).toEqual([])
  })

  it('붙여 쓴 이동 동사가 있으면 "가/와" 만 붙은 낱말은 믿지 않아요', () => {
    const verb = repeated(['역으로 마중나가 기다렸다.', '마중나와 있었다.', '마중나갔다.'], 9, 'n')
    expect(stems(allCandidates(verb))).not.toContain('마중나')
    // 같은 꼴이라도 그런 흔적이 없는 명사는 그대로 찾아요
    const noun = repeated(['아저씨가 문을 열었다.', '아저씨와 걸었다.', '아저씨 목소리.'], 9, 'n')
    expect(stems(allCandidates(noun))).toEqual(['아저씨'])
  })

  it('"-지 않다 / -지 못하다" 앞의 말은 조사가 붙어도 동사예요', () => {
    const dreams = repeated(
      ['다리가 움직이지가 않았다. 문이 열리지를 않았다.', '몸이 움직이지를 못했다. 문은 열리지가 않았다.', '움직이지 못했다. 열리지도 않았다.'],
      9,
      'g',
    )
    expect(allCandidates(dreams)).toEqual([])
  })

  it('"-ㄹ 수 / -ㄹ 때" 앞의 "을/를" 은 목적격 조사가 아니에요', () => {
    const dreams = repeated(
      ['꿈이라는 걸 깨달을 수 있었다. 얼굴이 떠오를 때마다 울었다.', '깨달은 순간 깼다. 떠오른 얼굴은 낯설었다.', '깨달을 것 같았다. 떠오를 듯 말 듯 했다.'],
      9,
      'k',
    )
    expect(stems(allCandidates(dreams))).toEqual(['얼굴'])
  })

  it('"학교였다 / 엄마였다" 는 명사라는 증거이고, 동사 "움직였다" 는 아니에요', () => {
    const dreams = repeated(
      ['배경은 도서관이었다. 옆에 있던 사람은 이모였다.', '도서관 3층. 이모 목소리가 들렸다.', '도서관이었는데 책이 없었음. 이모였는데 얼굴이 달랐음. 뭔가 움직였다. 움직이는 게 보였다.'],
      9,
      'c',
    )
    expect(Object.fromEntries(allCandidates(dreams).map((c) => [c.stem, c.count]))).toEqual({ 도서관: 9, 이모: 9 })
  })

  it('한 가지 꼴로만 쓰인 말(굳은 부사일 수 있어요)은 내놓지 않아요', () => {
    const dreams = repeated(['공원에 갔다.', '공원에 있었다.', '공원에는 아무도 없었다.'], 6, 'o')
    expect(allCandidates(dreams)).toEqual([])
    __resetSignFinderForTests()
    const two = repeated(['공원에 갔다.', '공원을 걸었다.', '공원에는 아무도 없었다.'], 6, 'o')
    expect(stems(allCandidates(two))).toEqual(['공원'])
  })

  it('은/는, 도, 만 만 붙은 말은 명사라는 증거가 없어서 내놓지 않아요', () => {
    const dreams = repeated(['나오는 길. 나오도 못함.', '나오는 중. 나오만 함.', '나오는 곳. 나오'], 6, 'w')
    expect(allCandidates(dreams)).toEqual([])
  })
})

describe('findSignCandidates: 동사 어미처럼 끝나는 명사', () => {
  const NOUNS = words(
    '바다 강아지 창고 화면 할머니 가게 동네 상어 치아 판다 가면 사고 자전거 물건 친척 어른 샤워 고양이 제주도 바나나 회의 복도 미로 도로 인어',
  )
  const dreams = repeated(
    [
      '바다에 갔다. 강아지가 짖었다. 창고에 들어갔다. 화면이 켜졌다. 할머니가 웃으셨다. 가게에 갔다. 동네가 조용했다. 상어가 나타났다. 치아가 빠졌다. 판다가 대나무를 먹었다. 가면을 쓴 사람이 있었다. 사고가 났다. 자전거를 탔다. 물건을 샀다. 친척이 왔다. 어른이 됐다. 샤워를 했다. 고양이 한 마리가 있었다. 제주도에 갔다. 바나나를 먹었다. 회의에 늦었다. 복도를 걸었다. 미로에 갇혔다. 도로가 막혔다. 인어를 봤다.',
      '바다를 봤다. 강아지를 안았다. 창고가 넓었다. 화면을 눌렀다. 할머니를 만났다. 가게를 찾았다. 동네를 걸었다. 상어를 피했다. 치아를 뽑았다. 판다를 봤다. 가면이 떨어졌다. 사고를 당했다. 자전거가 넘어졌다. 물건이 쏟아졌다. 친척을 만났다. 어른을 불렀다. 샤워가 끝났다. 고양이를 쓰다듬었다. 제주도 바다였다. 바나나가 떨어졌다. 회의가 길었다. 복도에 서 있었다. 미로를 헤맸다. 도로를 건넜다. 인어가 노래했다.',
    ],
    6,
    'n',
  )

  it('끝 글자만 보고 버리지 않아요', () => {
    const list = allCandidates(dreams)
    expect(stems(list).slice().sort()).toEqual(NOUNS.slice().sort())
    for (const c of list) expect(c.count, c.stem).toBe(6)
    expectWellFormed(list, dreams)
  })

  it('조사 없이 쓴 "가면·사고" 는 동사일 수 있어서 세지 않아요', () => {
    // '가면' 이 탈이라는 증거는 한 편뿐이고, 나머지는 '집에 가면' 이에요
    const few = repeated(
      ['가면을 쓴 사람이 있었다. 사고가 났다.', '집에 가면 좋겠다. 옷을 사고 나왔다.', '빨리 가면 된다. 표를 사고 탔다.', '가면 안 된다. 사고 싶었다.'],
      8,
      'h',
    )
    expect(allCandidates(few)).toEqual([])
  })

  it('"고양이" 를 "고양 + 이" 로 자르지 않아요', () => {
    const cat = repeated(['고양이 나옴.', '고양이랑 산책.', '또 고양이. 고양이나 강아지나.'], 6, 'q')
    expect(Object.fromEntries(allCandidates(cat).map((c) => [c.stem, c.count]))).toEqual({ 고양이: 6 })
  })

  it('목록에 없는 "-이" 낱말은 "○○이가" 처럼 쓰인 곳을 보고 알아봐요', () => {
    const name = repeated(['지훈이가 웃었다.', '지훈이 또 나옴.', '지훈이랑 걸었다.'], 6, 'j')
    expect(Object.fromEntries(allCandidates(name).map((c) => [c.stem, c.count]))).toEqual({ 지훈이: 6 })
    __resetSignFinderForTests()
    // 받침 있는 명사 + 이: 조사로 읽어요
    const teacher = repeated(['선생님이 웃었다.', '선생님을 만났다.', '선생님이랑 걸었다.'], 6, 'j')
    expect(Object.fromEntries(allCandidates(teacher).map((c) => [c.stem, c.count]))).toEqual({ 선생님: 6 })
  })

  it('"학교" 를 찾았으면 "학교에·학교에서" 같은 꼴은 따로 나오지 않아요', () => {
    const school = repeated(['학교에 갔다. 학교에를 왜 갔는지 모르겠다.', '학교에서 놀았다. 학교에서의 일.', '학교가 보였다. 학교에도 없었다.'], 9, 'e')
    expect(stems(allCandidates(school))).toEqual(['학교'])
  })
})

describe('findSignCandidates: 받침과 겹치는 꼴', () => {
  it('받침이 맞지 않으면 조사로 읽지 않아요 (반짝였다 ≠ 반짝 + 였다)', () => {
    const dreams = repeated(
      ['멀리서 불빛이 반짝였다. 눈을 깜빡였다.', '뭔가 반짝 하고 빛났다. 깜빡 잊고 있었다.', '별이 반짝였는데 금방 사라졌다. 불이 깜빡였음.'],
      9,
      'y',
    )
    expect(allCandidates(dreams)).toEqual([])
  })

  it('"○○" 와 "○○이" 가 모두 통과하면 짧은 쪽 하나로 합쳐 세요', () => {
    // 짧은 쪽이어야 센 꿈마다 그 낱말이 글자 그대로 들어 있어요 ('지훈이가' 에도 '지훈' 이 들어 있으니까요)
    const same = repeated(['지훈이가 웃었다. 지훈을 불렀다.', '지훈이를 봤다. 지훈과 걸었다.'], 6, 'z')
    expect(stems(allCandidates(same))).toEqual(['지훈'])
    __resetSignFinderForTests()
    const more = repeated(['지훈이가 웃었다. 지훈을 불렀다.', '지훈이를 봤다. 지훈과 걸었다.', '지훈은 말이 없었다.', '지훈의 집.'], 8, 'z')
    expect(Object.fromEntries(allCandidates(more).map((c) => [c.stem, c.count]))).toEqual({ 지훈: 8 })
  })
})

describe('findSignCandidates: 제외와 경계', () => {
  const dreams = journal(JOURNAL_A)

  it('내 꿈 신호에 이미 들어 있는 낱말은 빼요 (신호가 그 낱말을 품고 있어도)', () => {
    const result = findSignCandidates(dreams, { mySigns: ['돌아가신 할머니', '학교', '엘리베이터 고장'], ignored: [], max: 1000 })
    expect(stems(result.candidates)).not.toContain('할머니')
    expect(stems(result.candidates)).not.toContain('학교')
    expect(stems(result.candidates)).not.toContain('엘리베이터')
    expect(stems(result.candidates)).toContain('친구')
    expect(result.candidates).toHaveLength(12)
    expect(result.covered).toBe(3)
    expect(result.dismissed).toBe(0)
  })

  it('낱말이 신호보다 길면 따로 후보로 남겨요', () => {
    // '학' 이나 '교' 를 적어 두었다고 '학교' 가 가려지지는 않아요
    const result = findSignCandidates(dreams, { mySigns: ['학', '할머'], ignored: [], max: 1000 })
    expect(stems(result.candidates)).toContain('학교')
    expect(stems(result.candidates)).toContain('할머니')
    expect(result.covered).toBe(0)
  })

  it('"관심 없음" 으로 넘긴 낱말은 정확히 같은 것만 빼요', () => {
    const result = findSignCandidates(dreams, { mySigns: [], ignored: ['친구', '바', '계단 '], max: 1000 })
    expect(stems(result.candidates)).not.toContain('친구')
    expect(stems(result.candidates)).toContain('바다')
    expect(stems(result.candidates)).toContain('계단')
    expect(result.dismissed).toBe(1)
    expect(result.candidates).toHaveLength(14)
  })

  it("'지영이' 를 넘겼으면 '지영' 으로 합쳐 센 같은 이름도 넘긴 것으로 봐요", () => {
    const names = oneLiners(['지영이가 왔다.', '지영이랑 놀았다.', '지영이한테 말했다.', '지영이는 웃었다.', '학교에 갔다.', '지영을 봤다.', '지영의 집.', '지영과 걸었다.'])
    expect(allCandidates(names).map((c) => [c.stem, c.count])).toEqual([['지영', 7]])
    const result = findSignCandidates(names, { mySigns: [], ignored: ['지영이'], max: 1000 })
    expect(result.candidates).toEqual([])
    expect(result.dismissed).toBe(1)
    // '지영' 으로 넘겨도 마찬가지예요
    expect(findSignCandidates(names, { mySigns: [], ignored: ['지영'], max: 1000 }).dismissed).toBe(1)
  })

  it('빠진 자리는 다음 후보가 채워요', () => {
    const top = stems(findSignCandidates(dreams, NONE).candidates)
    const next = findSignCandidates(dreams, { mySigns: [top[0]], ignored: [top[1]] })
    expect(next.candidates).toHaveLength(12)
    expect(stems(next.candidates)).toEqual(stems(allCandidates(dreams)).filter((s) => s !== top[0] && s !== top[1]).slice(0, 12))
    expect(next.covered).toBe(1)
    expect(next.dismissed).toBe(1)
  })

  it('전부 넣거나 넘겼으면 후보는 없고, 몇 개가 가려졌는지 알려 줘요', () => {
    const all = stems(allCandidates(dreams))
    const result = findSignCandidates(dreams, { mySigns: all.slice(0, 10), ignored: all.slice(10) })
    expect(result.enough).toBe(true)
    expect(result.candidates).toEqual([])
    expect(result.covered).toBe(10)
    expect(result.dismissed).toBe(5)
  })

  it(`글이 있는 꿈이 ${SIGN_FINDER_MIN_DREAMS}편보다 적으면 찾지 않아요`, () => {
    expect(SIGN_FINDER_MIN_DREAMS).toBe(5)
    const four = repeated(['학교에 갔다. 학교가 컸다.'], 4, 'f')
    expect(findSignCandidates(four, NONE)).toEqual({ analyzed: 4, enough: false, candidates: [], covered: 0, dismissed: 0 })
    __resetSignFinderForTests()
    const five = repeated(['학교에 갔다. 학교가 컸다.'], 5, 'f')
    const result = findSignCandidates(five, NONE)
    expect(result.analyzed).toBe(5)
    expect(result.enough).toBe(true)
    expect(result.candidates.map((c) => [c.stem, c.count])).toEqual([['학교', 5]])
    expect(findSignCandidates([], NONE)).toEqual({ analyzed: 0, enough: false, candidates: [], covered: 0, dismissed: 0 })
  })

  it('세 편에 나와야 후보가 돼요 (한 편에서 여러 번 나와도 한 번)', () => {
    expect(SIGN_FINDER_MIN_COUNT).toBe(3)
    const entries: Array<[string, string]> = [
      ['', '기차를 탔다. 기차가 흔들렸다. 기차에서 내렸다. 기차는 떠났다.'],
      ['', '기차를 놓쳤다. 기차가 가 버렸다.'],
      ['', '아무 일도 없었다.'],
      ['', '그냥 걸었다.'],
      ['', '비가 왔다.'],
    ]
    expect(allCandidates(journal(entries, 'r'))).toEqual([])
    __resetSignFinderForTests()
    entries[2] = ['기차', '']
    expect(allCandidates(journal(entries, 'r')).map((c) => [c.stem, c.count])).toEqual([['기차', 3]])
  })

  it('제목만 있거나 내용만 있는 꿈도 세고, 글이 없는 꿈은 세지 않아요', () => {
    const entries = [
      dream(0, '우산', ''),
      dream(1, '', '우산을 잃어버렸다.'),
      dream(2, '   ', ' \n\t '),
      dream(3, '', '우산이 뒤집혔다.'),
      dream(4, '', ''),
      dream(5, '', '비가 왔다.'),
      dream(6, '', '바람이 불었다.'),
    ]
    const result = findSignCandidates(entries, NONE)
    expect(result.analyzed).toBe(5)
    expect(result.candidates.map((c) => [c.stem, c.count, c.dreamIds])).toEqual([['우산', 3, ['d0', 'd1', 'd3']]])
    expect(result.candidates[0].examples.map((e) => e.text)).toEqual(['우산', '우산을 잃어버렸다.', '우산이 뒤집혔다.'])
  })

  it('가장 최근 300편, 한 편에서는 앞의 6000자까지만 살펴봐요', () => {
    const many: DreamEntry[] = []
    for (let i = 0; i < 320; i++) many.push(dream(i, '', i >= 300 ? '등대가 보였다. 등대에 올라갔다.' : `걸었다 ${i}`))
    const result = findSignCandidates(many, NONE)
    expect(result.analyzed).toBe(300)
    expect(result.candidates).toEqual([])
    __resetSignFinderForTests()
    const filler = '그냥 걸었다. '.repeat(900)
    const long = repeated([`${filler}등대가 보였다. 등대에 올라갔다.`], 6, 'l')
    expect(long[0].content.length).toBeGreaterThan(6000)
    expect(findSignCandidates(long, NONE).candidates).toEqual([])
    __resetSignFinderForTests()
    const short = repeated([`등대가 보였다. 등대에 올라갔다. ${filler}`], 6, 'l')
    expect(stems(findSignCandidates(short, NONE).candidates)).toEqual(['등대'])
  })

  it('긴 글에서도 발췌는 한 줄, 50자 안팎이에요', () => {
    const before = '안개가 낀 길을 한참 동안 걷고 또 걸었는데 아무리 가도 끝이 보이지 않았고 다리가 아팠다 '
    const after = ' 앞에서 누가 손을 흔들고 있었는데 가까이 가 보니 처음 보는 사람이었고 말없이 사라졌다'
    const text = `첫 줄은 상관없는 이야기.\n${before}등대가${after}\n셋째 줄도 상관없는 이야기.`
    const result = findSignCandidates(repeated([text, '등대에 올라갔다.'], 6, 'x'), NONE)
    const example = result.candidates[0].examples[0].text
    expect(example).toContain('등대가')
    expect(example.startsWith('…')).toBe(true)
    expect(example.endsWith('…')).toBe(true)
    expect(example).not.toContain('상관없는')
    expect(example.length).toBeGreaterThanOrEqual(40)
    expect(example.length).toBeLessThanOrEqual(62)
    // 낱말 중간에서 자르지 않아요: 말줄임표를 뺀 양 끝이 원문의 띄어쓰기와 맞아요
    const inner = example.slice(1, -1)
    const at = text.indexOf(inner)
    expect(at).toBeGreaterThan(0)
    expect(text[at - 1]).toBe(' ')
    expect(text[at + inner.length]).toBe(' ')
  })
})

describe('findSignCandidates: 이상한 입력', () => {
  it('빈 글, 공백, 이모지, 기호, 아주 긴 덩어리가 섞여도 멈추지 않아요', () => {
    const weird: DreamEntry[] = [
      dream(0, '', ''),
      dream(1, '   ', '\n\n\t  '),
      dream(2, '😱😱😱', '🌙✨ 우와아아아아아아아아아아아아아아아아아아아아아아아 😴'),
      dream(3, '', '가'.repeat(5000)),
      dream(4, '', `${'하'.repeat(40)}를 ${'하'.repeat(40)}가 ${'하'.repeat(40)}에`),
      dream(5, 'TV 3대, Wi-Fi…', 'the cat sat on the mat. THE CAT. 2026-12-05 ???? !!!! ㅋㅋㅋㅋ ㅠㅠ ㅎㅎ'),
      dream(6, '', '을 를 이 가 에 의 와 과 로 도 만 는 은 에서 에게 까지 부터'),
      dream(7, '', '\u1112\u1161\u11a8\u1100\u116d에 갔다. \u1112\u1161\u11a8\u1100\u116d가 컸다.'),
      dream(8, '', '🐶를 봤다. 🐶가 짖었다. 👻에게 쫓겼다.'),
      dream(9, '', 'ㄱㄴㄷ ㅏㅑㅓ 가\u200b나\u200b다 \ud83d 깨진 글자 \udc00'),
      dream(10, '', '학교에 갔다. 학교가 컸다.'),
      dream(11, '', '학교에 갔다. 학교가 컸다.'),
    ]
    const result = findSignCandidates(weird, { ...NONE, max: 1000 })
    expect(result.enough).toBe(true)
    // 풀어쓴 자모(NFD)로 적힌 '학교' 도 같은 낱말로 세요
    expect(result.candidates.map((c) => [c.stem, c.count])).toEqual([['학교', 3]])
    expect(result.candidates[0].dreamIds).toEqual(['d7', 'd10', 'd11'])
  })

  it('영어 낱말과 숫자는 세지 않아요', () => {
    const dreams = repeated(['the school 에 갔다. school 이 컸다. 3층에서 봤다.', 'school 을 봤다. 3층이 높았다.'], 6, 'u')
    expect(findSignCandidates(dreams, NONE).candidates).toEqual([])
  })

  it('목록이 배열이 아니어도 예외를 던지지 않아요', () => {
    const broken = undefined as unknown as string[]
    expect(() => findSignCandidates(journal(JOURNAL_B), { mySigns: broken, ignored: broken })).not.toThrow()
    expect(() => findSignCandidates(undefined as unknown as DreamEntry[], NONE)).not.toThrow()
  })
})

describe('findSignCandidates: 속도와 기억', () => {
  /** 두 일기의 문장을 섞어 만든 긴 글 (매번 같은 결과가 나오는 난수) */
  function bigJournal(count: number, chars: number): DreamEntry[] {
    const sentences = [...JOURNAL_A, ...JOURNAL_B].flatMap(([, content]) => content.split('. '))
    let seed = 12345
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed
    }
    const out: DreamEntry[] = []
    for (let i = 0; i < count; i++) {
      let text = ''
      while (text.length < chars) text += `${sentences[next() % sentences.length]}. `
      out.push(dream(i, '', text, 'p'))
    }
    return out
  }

  it('300편 × 3000자도 금방 끝나요 (글 길이에 비례해서만 늘어요)', () => {
    const dreams = bigJournal(300, 3000)
    expect(dreams.reduce((n, d) => n + d.content.length, 0)).toBeGreaterThan(900_000)
    const started = performance.now()
    const result = findSignCandidates(dreams, NONE)
    const elapsed = performance.now() - started
    expect(result.analyzed).toBe(300)
    expect(result.candidates).toHaveLength(12)
    expect(elapsed).toBeLessThan(1500)
    // 섞어 놓아도 엉뚱한 낱말은 없어요
    const list = findSignCandidates(dreams, { ...NONE, max: 1000 }).candidates
    for (const junk of JUNK) expect(stems(list), junk).not.toContain(junk)
    for (const c of list) expect(c.stem, c.stem).toMatch(/^[가-힣]{2,}$/)
  })

  it('같은 입력으로 다시 부르면 지난 결과를 그대로 돌려줘요', () => {
    const dreams = journal(JOURNAL_A)
    const mySigns = ['학교']
    const ignored = ['친구']
    const first = findSignCandidates(dreams, { mySigns, ignored })
    expect(findSignCandidates(dreams, { mySigns, ignored })).toBe(first)
    // 설정이 새로 저장되어 배열이 새로 만들어져도 내용이 같으면 같은 결과
    expect(findSignCandidates(dreams, { mySigns: [...mySigns], ignored: [...ignored] })).toBe(first)
    const changed = findSignCandidates(dreams, { mySigns: [], ignored })
    expect(changed).not.toBe(first)
    expect(stems(changed.candidates)).toContain('학교')
    // 일기가 바뀌면(새 배열) 다시 계산
    const edited = [dream(-1, '', '등대에 갔다.'), ...dreams]
    const again = findSignCandidates(edited, { mySigns: [], ignored })
    expect(again.analyzed).toBe(45)
    expect(again).not.toBe(changed)
  })

  it('기억해 둔 결과를 쓸 때는 다시 분석하지 않아요', () => {
    const dreams = bigJournal(300, 3000)
    findSignCandidates(dreams, NONE)
    const started = performance.now()
    for (let i = 0; i < 200; i++) findSignCandidates(dreams, { mySigns: [], ignored: [] })
    // 목록만 바뀌면 낱말 분석은 다시 하지 않고 걸러 내기만 해요
    for (let i = 0; i < 20; i++) findSignCandidates(dreams, { mySigns: [`신호${i}`], ignored: [] })
    expect(performance.now() - started).toBeLessThan(200)
  })
})

/* ------------------------------ 흔한 말버릇·맞춤법 실수 ------------------------------ */

/** 한 편에 한 문장씩 적고, 모자라면 '비가 왔다.' 로 다섯 편을 채운 일기 */
function oneLiners(sentences: readonly string[], prefix = 'q'): DreamEntry[] {
  const out = sentences.map((s, i) => dream(i, '', s, prefix))
  for (let i = out.length; i < SIGN_FINDER_MIN_DREAMS; i++) out.push(dream(i, '', '비가 왔다.', prefix))
  return out
}

/** 그 일기에서 찾은 모든 후보와 편수 */
function found(sentences: readonly string[]): Record<string, number> {
  __resetSignFinderForTests()
  return Object.fromEntries(allCandidates(oneLiners(sentences)).map((c) => [c.stem, c.count]))
}

describe('findSignCandidates: 흔한 맞춤법 실수와 말버릇', () => {
  it("'-이였다 / -이예요' 로 잘못 적어도 조사 '이' 를 낱말에 붙이지 않아요", () => {
    expect(found(['알고 보니 모르는 사람이였음.', '사람이 엄청 많았음.', '사람이 계속 따라왔음.', '어떤 사람이 말을 걸었음.', '사람이 아무도 없었음.'])).toEqual({})
    expect(found(['여긴 우리 집이였음.', '집이 엄청 컸음.', '집이 무너졌음.', '집이 물에 잠겼음.'])).toEqual({})
    expect(found(['떨어지는 느낌이였음.', '이상한 느낌이 들었음.', '누가 보는 느낌이 났음.', '붕 뜨는 느낌이 좋았음.'])).toEqual({})
    const teacher = ['선생님이 문을 열고 들어왔다.', '선생님이 내 이름을 불렀다.', '복도에서 선생님을 만났다.', '알고 보니 그 사람이 선생님이였다.', '선생님이 화를 냈다.']
    expect(found(teacher)).toEqual({ 선생님: 5 })
    // 내 꿈 신호에 적어 둔 '선생님' 이 그대로 그 낱말을 가려요
    const covered = findSignCandidates(oneLiners(teacher), { mySigns: ['선생님'], ignored: [], max: 1000 })
    expect(covered.candidates).toEqual([])
    expect(covered.covered).toBe(1)
    expect(found(['친구가 사실은 로봇이예요.', '로봇이 걸어왔어요.', '로봇이 말을 했어요.', '로봇을 따라갔어요.', '로봇은 조용했어요.'])).toEqual({ 로봇: 5 })
    // '이' 로 끝나는 낱말은 그대로 남아요
    expect(found(['그건 고양이였다.', '고양이가 울었다.', '고양이를 안았다.'])).toEqual({ 고양이: 3 })
    expect(found(['알고 보니 지영이였다.', '지영이가 웃었다.', '지영이랑 걸었다.'])).toEqual({ 지영이: 3 })
    // '-이다' 동사(반짝이다, 움직이다)를 '-이였다' 로 적은 꼴은 명사의 증거가 아니에요
    expect(found(['불빛이 반짝이였다.', '반짝이는 별을 봤다.', '별이 반짝이였다.', '반짝이는 물결.', '다시 반짝이였다.'])).toEqual({})
    expect(found(['몸이 움직이였다.', '뭔가 움직이는 게 보였다.', '손이 움직이였다.', '움직이는 그림자가 있었다.', '다시 움직이였다.'])).toEqual({})
  })

  it('숫자에 붙은 말(2호선, 3학년, 5교시)과 띄어 쓴 세는 말(두 마리, 두 번째, 두 가지)은 내놓지 않아요', () => {
    expect(found(['2호선을 탔다.', '2호선 열차가 멈췄다.', '9호선으로 갈아탔다.', '2호선에 사람이 없었다.'])).toEqual({})
    expect(found(['3학년 때 교실이었다.', '1학년 애들이 뛰어다녔다.', '2학년으로 돌아가 있었다.', '3학년이 됐는데 시험을 안 봤다.'])).toEqual({})
    expect(found(['5교시에 체육을 했다.', '1교시가 시작됐다.', '6교시 끝나고 집에 갔다.', '3교시를 빼먹었다.'])).toEqual({})
    expect(found(['강아지 두 마리가 따라왔다.', '고양이 한 마리를 안았다.', '새 세 마리가 날아갔다.', '물고기 몇 마리가 헤엄쳤다.'])).toEqual({})
    expect(found(['두 번째로 꾼 꿈이었다.', '첫 번째 꿈에서는 바다에 있었다.', '세 번째에는 깼다.', '두 번째는 기억이 안 난다.'])).toEqual({})
    expect(found(['두 가지가 기억난다.', '여러 가지를 봤다.', '세 가지 꿈을 꿨다.', '한 가지는 분명했다.'])).toEqual({})
    // 숫자 뒤에 띄어 쓴 낱말은 그대로 세요
    expect(found(['10 정거장을 지났다.', '정거장에서 내렸다.', '정거장이 멀었다.'])).toEqual({ 정거장: 3 })
  })

  it('앱의 연습 말, 굳은 말버릇, 때를 가리키는 말은 꿈 신호로 내놓지 않아요', () => {
    const probes: string[][] = [
      ['현실 확인을 했다.', '현실 확인을 깜빡했다.', '현실 확인은 못 했다.', '현실 확인 성공.'],
      ['왜 그랬는지 이해가 안 됐다.', '이해를 못 했다.', '도무지 이해가 되지 않았다.', '이해 불가.'],
      ['계속 신경이 쓰였다.', '별로 신경을 안 썼다.', '신경 쓰지 않았다.', '신경이 곤두섰다.'],
      ['소리쳐도 소용이 없었다.', '도망쳐도 소용 없었다.', '소용이 없다는 걸 알았다.', '아무 소용도 없었다.'],
      ['간밤에 꾼 꿈.', '간밤의 꿈은 길었다.', '간밤에는 두 번 깼다.', '간밤 꿈.', '오늘밤에도 꿀까.'],
      ['어젯밤에 꾼 꿈.', '어젯밤의 꿈은 길었다.', '어젯밤은 조용했다.', '어젯밤 꿈.'],
      ['걔네가 따라옴.', '걔네랑 놀았음.', '걔네 집에 감.', '걔네는 웃기만 함.'],
      ['애들이 뛰어다녔음.', '애들을 피해 숨었음.', '애들이랑 놀았음.', '애들은 웃었음.'],
      ['어이가 없어서 웃었다.', '어이 없음.', '진짜 어이가 없었다.', '어이가 없네.'],
      [
        '자각은 실패였다. 유지를 못 하고 깼다. 알람을 끄고 다시 잤다.',
        '안정화를 해 봤다. 기법이 잘 안 맞았다. 실패를 또 했다.',
        '알람이 울렸다. 유지가 어려웠다. 기법을 바꿨다.',
        '실패가 계속됐다. 안정화가 필요했다. 선명도가 낮았다.',
        '알람에 깼다. 안정화에 들어갔다. 유지에 힘썼다. 기법에 익숙해졌다.',
        '선명도가 높았다. 선명도를 올리려고 했다. 실패의 연속.',
      ],
      ['꿈 초반에는 학교였다. 후반에는 바다였다.', '초반이 길었다. 후반이 짧았다.', '초반을 잊었다. 후반을 기억한다.', '초반에 깼다가 후반에 다시 잤다.'],
      [
        '그다음에 문이 열렸다. 그뒤로 기억이 없다. 그후에 깼다.',
        '그다음이 기억나지 않는다. 그뒤에 깼다. 그후로 잤다.',
        '그다음은 모른다. 그뒤에도 계속. 그후에도 마찬가지.',
      ],
      ['끝부분이 기억난다.', '끝부분을 놓쳤다.', '끝부분에서 깼다.'],
      ['몸을 움직이기가 힘들었다.', '움직이기도 어려웠다.', '움직이기가 싫었다.', '움직이기 힘듦.'],
      ['기다리기가 지루했다.', '기다리기로 했다.', '기다리기만 했다.', '기다리기 싫었다.'],
      ['도망치기로 했다.', '도망치기가 힘들었다.', '도망치기에는 늦었다.'],
      ['회식 자리에 앉았다.', '내 자리가 없었다.', '자리를 옮겼다.'],
      ['고개를 끄덕였다.', '고개를 저었다.', '고개가 아팠다.', '고개 숙여 인사했다.'],
    ]
    for (const probe of probes) expect(found(probe), probe[0]).toEqual({})
  })

  it("'-는 바람에' 는 부는 바람으로 세지 않고, 예시로도 고르지 않아요", () => {
    expect(found(['넘어지는 바람에 깼다.', '알람이 울리는 바람에 깼다.', '누가 부르는 바람에 돌아봤다.', '창밖에 바람이 세게 불었다.'])).toEqual({})
    __resetSignFinderForTests()
    const wind = allCandidates(
      oneLiners(['넘어지는 바람에 깼다. 그 전에는 바람이 불었다.', '바람에 모자가 날아갔다.', '세게 부는 바람에 우산이 뒤집혔다.', '바람을 맞으며 걸었다.']),
    )
    expect(wind.map((c) => [c.stem, c.count])).toEqual([['바람', 4]])
    const first = wind[0].examples[0]
    expect(first.dreamId).toBe('q0')
    expect(first.text.slice(first.at)).toMatch(/^바람이 불었다/)
    // 앞말에 '가/이/을/를' 이 붙은 '나는' 은 '나다·날다' 동사예요 (소리가 나는 바람에 = 소리가 난 탓에)
    expect(found(['큰 소리가 나는 바람에 깼다.', '하늘을 나는 바람에 늦었다.', '화가 나는 바람에 소리쳤다.', '바람이 불었다.', '바람을 맞았다.'])).toEqual({})
    // 꾸미는 말이나 조사 없는 말이 앞에 와도 '나는' 은 동사예요 (기침이 자꾸 나는 바람에, 쾅 소리 나는 바람에)
    expect(found(['기침이 자꾸 나는 바람에 깼다.', '쾅 소리 나는 바람에 깼다.', '짜증 나는 바람에 소리쳤다.', '하늘을 날았다.', '창밖에 바람이 불었다.'])).toEqual({})
    expect(found(['기침이 자꾸 나는 바람에 깼다.', '눈물이 계속 나는 바람에 앞이 안 보였다.', '땀이 너무 나는 바람에 옷이 젖었다.', '바람이 불었다.', '바람을 맞았다.'])).toEqual({})
  })

  it("주어에 붙은 '는'(나는·배는) 뒤나 '날려·흔들' 앞의 '바람에' 는 부는 바람으로 세요", () => {
    expect(found(['나는 바람에 날려 하늘로 올라갔다.', '배는 바람에 떠밀려 갔다.', '나무는 바람에 흔들렸다.', '바람이 세게 불었다.', '차가운 바람을 맞았다.'])).toEqual({ 바람: 5 })
    expect(found(['나는 바람에 몸을 맡기고 날았다.', '그녀는 바람에 머리를 맡겼다.', '우리는 바람에 맞서 걸었다.', '바람이 불었다.', '바람을 느꼈다.'])).toEqual({ 바람: 5 })
    expect(found(['그때 나는 바람에 실려 바다 위를 날았다.', '모자는 바람에 날아갔다.', '꽃잎이 바람에 휩쓸려 갔다.', '바람이 불었다.'])).toEqual({ 바람: 4 })
  })

  it("동사·부사 조각(말하였다, 날라가, 붙여 쓴 '집에가 / 같이가')은 내놓지 않아요", () => {
    expect(
      found([
        '나는 그에게 조용히 말하였다. 문 쪽을 향하였다.',
        '그가 말하는 소리를 들었다. 나를 향하는 눈이 있었다.',
        '무언가 말하였으나 들리지 않았다. 빛을 향하였는데 멀었다.',
        '다시 말하였다. 숲을 향하는 길이었다.',
      ]),
    ).toEqual({})
    expect(found(['풍선이 하늘로 날라가 버렸다.', '새가 날라와 어깨에 앉았다.', '모자가 바람에 날라가 버렸다.', '종이가 날라와 얼굴에 붙었다.'])).toEqual({})
    expect(found(['집에가 보니 아무도 없었음.', '집에 엄마가 있었음.', '집에 불이 났음.', '얼른 집에가 쉬고 싶었음.'])).toEqual({})
    expect(found(['나도 같이가 하고 따라감.', '친구랑 같이 걸었음.', '같이 밥을 먹었음.', '엄마가 같이가 준다고 함.'])).toEqual({})
  })

  it("조사 '가/를' 없이 쓴 '○○이' 이름을 다른 낱말로 잘라 내지 않아요 (바둑이, 곰돌이)", () => {
    expect(found(['바둑이랑 산책함.', '바둑이 또 나옴.', '바둑이는 계속 짖음.', '바둑이랑 놀았음.'])).toEqual({ 바둑이: 4 })
    expect(found(['곰돌이 인형을 안고 잤다.', '곰돌이랑 놀았다.', '곰돌이는 웃고 있었다.', '곰돌이 인형이 말을 했다.'])).toEqual({ 곰돌이: 4 })
  })

  it('끝 모양 때문에 버리던 흔한 명사도 찾아요 (담임, 목소리, 휠체어 …)', () => {
    const probes: Record<string, string[]> = {
      담임: ['담임이 들어옴.', '담임한테 혼남.', '복도에서 담임을 만남.', '담임은 웃고 있었음.', '담임 얼굴이 이상했음.'],
      선임: ['선임이 나를 불렀다.', '선임에게 혼났다.', '선임을 피해 숨었다.', '선임은 말이 없었다.', '선임 목소리가 들렸다.'],
      목소리: ['목소리가 안 나왔다.', '엄마 목소리를 들었다.', '목소리는 익숙했다.', '목소리가 점점 커졌다.', '낯선 목소리가 불렀다.'],
      눈사람: ['눈사람이 걸어왔다.', '눈사람을 만들었다.', '눈사람이 녹았다.', '눈사람은 웃고 있었다.', '눈사람 옆에 섰다.'],
      휠체어: ['휠체어를 타고 있었다.', '휠체어가 굴러갔다.', '휠체어에 앉았다.', '휠체어는 낡았다.', '휠체어를 밀었다.'],
      스크린도어: ['스크린도어가 안 열렸다.', '스크린도어에 비친 얼굴.', '스크린도어를 두드렸다.', '스크린도어가 닫혔다.', '스크린도어 앞에 섰다.'],
      보드게임: ['보드게임을 했다.', '보드게임이 끝나지 않았다.', '보드게임에서 졌다.', '보드게임을 정리했다.', '보드게임 상자가 있었다.'],
      가족모임: ['가족모임에 갔다.', '가족모임이 있었다.', '가족모임에서 울었다.', '가족모임을 했다.', '가족모임 날이었다.'],
    }
    for (const [word, probe] of Object.entries(probes)) expect(found(probe), word).toEqual({ [word]: 5 })
  })

  it("'한테·에게·께·랑' 이 붙은 적 있는 낱말은 사람 이름일 수 있어서 끝 모양만으로 버리지 않아요 (수아, 민아, 지은)", () => {
    expect(found(['수아가 웃었다.', '수아랑 걸었다.', '수아를 불렀다.', '수아는 말이 없었다.', '수아한테 물었다.'])).toEqual({ 수아: 5 })
    expect(found(['민아가 웃었다.', '민아랑 걸었다.', '민아를 불렀다.', '민아는 말이 없었다.', '민아한테 물었다.'])).toEqual({ 민아: 5 })
    expect(found(['지은은 웃었다.', '지은을 불렀다.', '지은의 손을 잡았다.', '지은과 걸었다.', '지은에게 물었다.'])).toEqual({ 지은: 5 })
  })

  it('이름을 알아보는 규칙이 동사 조각이나 붙여 쓴 덩어리를 들이지는 않아요', () => {
    // '-ㄹ께' 는 '-ㄹ게' 를 잘못 적은 동사 끝이에요 (높임의 조사 '께' 가 아니에요)
    expect(found(['내가 기다릴께.', '기다릴 수가 없었다.', '조금만 기다릴께 하고 말했다.', '기다릴 줄 알았다.', '거기서 기다릴께.'])).toEqual({})
    // 의존 명사를 붙여 쓴 덩어리(이상한것)는 '한테' 가 붙어도 버려요
    expect(found(['이상한것한테 쫓겼다.', '이상한것이 보였다.', '이상한것을 봤다.', '이상한것한테 말을 걸었다.'])).toEqual({})
    // '하고' 는 '말하고·생각하고' 같은 동사 끝과 같아서 사람이라는 증거로 쓰지 않아요
    expect(found(['수아하고 놀았다.', '수아가 웃었다.', '수아를 불렀다.', '수아는 말이 없었다.', '수아하고 싸웠다.'])).toEqual({})
    // 한테·랑 꼴이 없으면 '-아' 로 끝나는 말은 예전처럼 걸러요 ('찾아·돌아' 같은 동사와 구별할 수 없어요)
    expect(found(['수아가 웃었다.', '수아를 불렀다.', '수아는 말이 없었다.', '수아가 뛰었다.'])).toEqual({})
  })

  it("'엔 / 에선 / 에겐 / 한텐 / (이)라고 / 였거든요' 로 쓴 꿈도 편수에 넣어요", () => {
    expect(found(['교실엔 아무도 없었다.', '교실에선 냄새가 났다.', '교실에 들어갔다.', '교실을 나왔다.', '교실이 넓었다.', '여긴 교실이라고 했다.'])).toEqual({ 교실: 6 })
    expect(found(['학교였어요. 친구가 있었어요.', '학교에 갔어요. 친구를 만났어요.', '학교였거든요. 친구였거든요.', '학교가 컸어요. 친구는 웃었어요.'])).toEqual({ 학교: 4, 친구: 4 })
    expect(found(['민수에겐 비밀이었다.', '민수한텐 말하지 않았다.', '민수가 웃었다.', '민수를 불렀다.', '민수라고 불렀다.'])).toEqual({ 민수: 5 })
    expect(found(['떡볶이를 먹었다.', '떡볶이가 매웠다.', '그건 떡볶이라고 했다.', '떡볶이에 치즈를 넣었다.'])).toEqual({ 떡볶이: 4 })
  })

  it("'-기엔 / -다기엔 / -라기엔' 은 명사라는 증거가 아니에요 (잠들기, 믿기, 현실이라기)", () => {
    expect(found(['잠들기 전에 MILD.', '잠들기 전 현실 확인.', '잠들기 전에 일기를 읽음.', '잠들기 전 명상.', '잠들기엔 이른 시간이었다.'])).toEqual({})
    expect(found(['잠들기 전에 MILD.', '잠들기 전 명상.', '잠들기에는 일렀다.'])).toEqual({})
    expect(found(['믿기 힘들 정도로 생생했다.', '믿기 어려웠다.', '믿기엔 너무 진짜 같았다.'])).toEqual({})
    expect(found(['내가 느끼기엔 진짜 같았다.', '느끼기 힘든 감각.', '느끼기엔 너무 생생했다.', '그걸 느끼기 어려웠다.'])).toEqual({})
    expect(found(['현실이라기엔 이상했다.', '현실이라기엔 너무 조용했다.', '현실이라기보다 영화 같았다.'])).toEqual({})
    expect(found(['현실이라기에는 이상했다.', '현실이라기보다 영화 같았다.', '현실이라기에는 조용했다.'])).toEqual({})
    expect(found(['무섭다기엔 웃겼다.', '무섭다기보다 슬펐다.', '무섭다기에는 귀여웠다.'])).toEqual({})
    // STOP 에 없는 동사 + '-기엔' 도 증거가 아니에요 (조사 '엔' 을 보고 명사로 보지 않아요)
    expect(found(['버티기 힘들었다.', '버티기엔 무서웠다.', '버티기 어려웠다.'])).toEqual({})
    expect(found(['참기 힘들었다.', '참기엔 너무 아팠다.', '참기 어려웠다.'])).toEqual({})
    // '기' 로 끝나는 진짜 명사는 다른 꼴로 세요
    expect(found(['비행기엔 아무도 없었다.', '비행기를 탔다.', '비행기에서 내렸다.'])).toEqual({ 비행기: 3 })
    // '-라기' 로 끝나는 진짜 명사도 남아요
    expect(found(['해바라기를 봤다.', '해바라기가 가득한 밭.', '해바라기에 물을 줬다.'])).toEqual({ 해바라기: 3 })
    expect(found(['지푸라기를 잡았다.', '지푸라기가 날렸다.', '지푸라기에 불이 붙었다.'])).toEqual({ 지푸라기: 3 })
  })

  it("'종이였다 · 콩이였어요' 처럼 받침 + '이' 로 끝나는 두 음절 낱말의 '-였다' 도 세요", () => {
    expect(found(['종이였다.', '종이에 적었다.', '종이를 찢었다.'])).toEqual({ 종이: 3 })
    expect(found(['하얀 종이였다.', '종이를 접었다.', '그건 종이였는데 글씨가 움직였다.', '종이에 이름을 적었다.', '종이였음.'])).toEqual({ 종이: 5 })
    expect(found(['종이예요.', '종이에 적었어요.', '종이를 찢었어요.'])).toEqual({ 종이: 3 })
    expect(found(['콩이였어요, 우리 강아지.', '콩이가 짖었다.', '콩이를 안았다.'])).toEqual({ 콩이: 3 })
    expect(found(['그건 놀이였다.', '놀이를 했다.', '놀이였는데 무서웠다.', '놀이에 끼었다.', '놀이였음.'])).toEqual({ 놀이: 5 })
    // 한 음절 낱말에 '이였' 을 붙인 꼴은 여전히 '집이' 의 증거가 아니에요
    expect(found(['여긴 우리 집이였음.', '집이랑 똑같았음.', '집이 엄청 컸음.', '집이 무너졌음.'])).toEqual({})
  })

  it('때를 가리키는 말을 붙여 쓴 꼴(어제밤, 이번주, 그저께 …)도 꿈 신호로 내놓지 않아요', () => {
    const times = words(`
      어제밤 어제저녁 어젯저녁 오늘새벽 그날밤 전날밤 이번주 지난주 저번주 다음주 엊그제 새벽녘 한밤 그다음날
      이번꿈 저번꿈 옛날꿈 꿈내용 그저께 어저께 엊그저께
    `)
    for (const w of times) {
      const topic = (w.charCodeAt(w.length - 1) - 0xac00) % 28 === 0 ? '는' : '은'
      expect(found([`${w}에 꿈을 꿨다.`, `${w} 꿈은 길었다.`, `${w}의 꿈.`, `${w}${topic} 조용했다.`, `${w}에도 같은 꿈.`]), w).toEqual({})
    }
    // 때를 가리키는 말 + 밤·아침·저녁·주말·꿈 … 은 목록에 없어도 걸러요
    for (const w of words('오늘아침 어제아침 내일아침 오늘저녁 그날저녁 그날아침 다음날밤 어젯새벽 전날저녁 지난주말')) {
      expect(found([`${w}에 꿈을 꿨다.`, `${w} 꿈은 길었다.`, `${w}의 꿈.`, `${w}도 조용했다.`, `${w}에도 같은 꿈.`]), w).toEqual({})
    }
    // '그저께' 는 '그저 + 께' 가 아니에요
    expect(found(['그저께 꿈.', '그저께도 같은 꿈.', '그저께 본 사람.', '그저 웃었다.', '그저께 일.'])).toEqual({})
    expect(found(['어저께 꿈.', '어저께도 같은 꿈.', '어저께는 비가 왔다.', '어저 하고 멈췄다.'])).toEqual({})
  })

  it("'○○' 와 '○○이' 로 번갈아 쓴 이름은 짧은 쪽으로 합쳐 세요 (센 꿈마다 낱말이 글자 그대로 들어 있게)", () => {
    const dreams = journal(
      [
        '지영이가 웃었다.',
        '지영이랑 걸었다.',
        '지영을 불렀다.',
        '지영의 집에 갔다.',
        '지영과 놀았다.',
        '지영이가 울었다.',
        '지영은 말이 없었다.',
        '지영이한테 물었다.',
        '지영에게 편지를 썼다.',
        '지영이는 웃기만 했다.',
      ].map((content) => ['', content] as const),
      'm',
    )
    const list = allCandidates(dreams)
    expect(list.map((c) => [c.stem, c.count])).toEqual([['지영', 10]])
    expectWellFormed(list, dreams)
    expect(list[0].dreamIds).toEqual(dreams.map((d) => d.id))
  })
})

describe('findSignCandidates: 발췌 속 낱말의 자리', () => {
  it("at 은 센 낱말을 가리켜요 ('기다리고' 속 다리, '기차역' 속 기차, '초등학교' 속 학교가 아니라)", () => {
    const dreams = oneLiners([
      '누군가를 기다리고 있었는데 다리가 무너졌다.',
      '다리를 건넜다.',
      '다리에서 떨어졌다.',
      '기차역에서 기차를 기다렸다.',
      '기차가 오지 않았다.',
      '기차에 탔다.',
      '초등학교 때 다니던 학교에 다시 갔다.',
      '학교가 물에 잠겨 있었다.',
      '학교를 헤매다가 옛 교실을 찾았다.',
    ])
    const list = allCandidates(dreams)
    const first = (stem: string) => list.find((c) => c.stem === stem)?.examples[0]
    const bridge = first('다리')
    expect(bridge?.text).toBe('누군가를 기다리고 있었는데 다리가 무너졌다.')
    expect(bridge?.at).toBe(bridge?.text.indexOf('다리가'))
    const train = first('기차')
    expect(train?.text).toBe('기차역에서 기차를 기다렸다.')
    expect(train?.at).toBe(6)
    const school = first('학교')
    expect(school?.text).toBe('초등학교 때 다니던 학교에 다시 갔다.')
    expect(school?.at).toBe(school?.text.indexOf('학교에'))
    expectWellFormed(list, dreams)
  })

  it('잘린 발췌와 여러 칸 띄어 쓴 글에서도 자리가 맞아요', () => {
    const long = '안개가    낀 길을 한참 동안 걷고 또 걸었는데 아무리 가도 끝이 보이지 않았고 다리가 아팠다   등대가 저 멀리 보였다 그리고 한참 뒤에'
    const list = allCandidates(oneLiners([long, '등대에 올라갔다.', '등대를 봤다.']))
    const e = list.find((c) => c.stem === '등대')?.examples[0]
    expect(e?.text.startsWith('…')).toBe(true)
    expect(e?.text.slice(e.at)).toMatch(/^등대가 저 멀리/)
  })
})

describe('findSignCandidates: 내 꿈 신호와 낱말 단위로 견줘요', () => {
  it('내 꿈 신호 안에 글자만 들어 있는 다른 낱말은 가리지 않아요 (할아버지 ≠ 아버지, 수영장 ≠ 수영)', () => {
    const father = oneLiners(['아버지가 운전을 하고 있었다.', '아버지를 따라 시장에 갔다.', '아버지와 낚시를 했다.'])
    const result = findSignCandidates(father, { mySigns: ['돌아가신 할아버지'], ignored: [], max: 1000 })
    expect(result.candidates.map((c) => [c.stem, c.count])).toEqual([['아버지', 3]])
    expect(result.covered).toBe(0)
    __resetSignFinderForTests()
    const swim = oneLiners(['수영을 했는데 물이 차가웠다.', '수영이 너무 즐거웠다.', '친구와 수영 대회에 나갔다.'])
    const swimResult = findSignCandidates(swim, { mySigns: ['수영장', '돌고래'], ignored: [], max: 1000 })
    expect(swimResult.candidates.map((c) => c.stem)).toEqual(['수영'])
    expect(swimResult.covered).toBe(0)
  })

  it('같은 낱말이면 조사가 붙어 있거나 여러 낱말 중 하나여도 가려요', () => {
    const father = oneLiners(['아버지가 운전을 하고 있었다.', '아버지를 따라 시장에 갔다.', '아버지와 낚시를 했다.'])
    // 마지막은 자모로 풀어 쓴(NFD) '아버지' 예요 (붙여 넣은 글에서 생길 수 있어요)
    for (const sign of ['아버지', '아버지와 낚시', '운전하는 아버지가', '우리 아버지들', '아버지'.normalize('NFD')]) {
      const result = findSignCandidates(father, { mySigns: [sign], ignored: [], max: 1000 })
      expect(result.candidates, sign).toEqual([])
      expect(result.covered, sign).toBe(1)
    }
    // '콩이랑' 은 '콩 + 이랑' 이 아니라 '콩이 + 랑' 이에요
    const dog = oneLiners(['콩이가 짖었다.', '콩이를 안았다.', '콩이가 뛰었다.', '콩이를 불렀다.'])
    const walk = findSignCandidates(dog, { mySigns: ['콩이랑 산책'], ignored: [], max: 1000 })
    expect(walk.candidates).toEqual([])
    expect(walk.covered).toBe(1)
  })

  it("낱말 끝 글자이기도 한 '도·대로' 를 떼어 낸 앞부분은 다른 낱말이라 가리지 않아요 (지하도 ≠ 지하, 경기도 ≠ 경기)", () => {
    const probes: Array<[string, readonly string[], readonly string[]]> = [
      ['지하', ['지하에 내려갔다.', '지하로 도망쳤다.', '지하에서 물이 샜다.'], ['지하도', '어두운 지하도']],
      ['경기', ['경기에서 졌다.', '경기를 보러 갔다.', '경기가 끝나지 않았다.'], ['경기도', '경기도 할머니 댁']],
      ['광화문', ['광화문에 갔다.', '광화문을 걸었다.', '광화문에서 길을 잃었다.'], ['광화문대로']],
    ]
    for (const [word, sentences, signs] of probes) {
      const dreams = oneLiners(sentences)
      for (const sign of signs) {
        const result = findSignCandidates(dreams, { mySigns: [sign], ignored: [], max: 1000 })
        expect(result.candidates.map((c) => [c.stem, c.count]), sign).toEqual([[word, 3]])
        expect(result.covered, sign).toBe(0)
      }
    }
    // 낱말 끝에 오지 않는 조사(은/는, 처럼, 까지, 마다, 이라고)는 떼고 견줘요
    const covers: Array<[string, readonly string[], string]> = [
      ['엄마', ['엄마가 울었다.', '엄마를 불렀다.', '엄마에게 갔다.'], '엄마는 늘 화가 나 있음'],
      ['고양이', ['고양이가 말했다.', '고양이를 안았다.', '고양이에게 물렸다.'], '고양이처럼 말하는 사람'],
      ['고양이', ['고양이가 말했다.', '고양이를 안았다.', '고양이에게 물렸다.'], '고양이까지 말함'],
      ['선생님', ['선생님이 왔다.', '선생님을 만났다.', '선생님에게 혼났다.'], '선생님마다 얼굴이 없음'],
      ['선생님', ['선생님이 왔다.', '선생님을 만났다.', '선생님에게 혼났다.'], '선생님이라고 불리는 로봇'],
    ]
    for (const [word, sentences, sign] of covers) {
      const result = findSignCandidates(oneLiners(sentences), { mySigns: [sign], ignored: [], max: 1000 })
      expect(result.candidates.map((c) => c.stem), sign).not.toContain(word)
      expect(result.covered, sign).toBe(1)
    }
  })
})

/* ------------------------------ 자주 나오는 낱말 (통계의 낱말 구름) ------------------------------ */

/** 개수 제한 없이 모든 낱말 */
function allWords(dreams: DreamEntry[], minCount?: number): RecurringWord[] {
  return findRecurringWords(dreams, { minCount, limit: 100_000 })
}

function wordCounts(list: RecurringWord[]): Record<string, number> {
  return Object.fromEntries(list.map((w) => [w.word, w.count]))
}

/** 꿈 일기의 검색이 살펴보는 꼴(NFC, 소문자)의 제목·내용에 그 낱말이 글자 그대로 들어 있는 꿈의 편수 */
function dreamsSearchable(dreams: DreamEntry[], word: string): number {
  return dreams.filter((d) => `${d.title}\n${d.content}`.normalize('NFC').toLowerCase().includes(word)).length
}

/** 모든 낱말이 지켜야 하는 조건 */
function expectWordsWellFormed(list: RecurringWord[], dreams: DreamEntry[], minCount = 2): void {
  expect(new Set(list.map((w) => w.word)).size).toBe(list.length)
  for (const w of list) {
    expect(w.word, w.word).toMatch(/^[가-힣]{2,8}$/)
    expect(Number.isInteger(w.count), w.word).toBe(true)
    expect(w.count, w.word).toBeGreaterThanOrEqual(minCount)
    expect(JUNK, w.word).not.toContain(w.word)
    // 그 낱말로 꿈 일기를 검색하면(글자 그대로 찾기) 적어도 여기서 말한 편수만큼은 나와요
    expect(dreamsSearchable(dreams, w.word), w.word).toBeGreaterThanOrEqual(w.count)
  }
  // 많이 나온 순
  for (let i = 1; i < list.length; i++) expect(list[i - 1].count).toBeGreaterThanOrEqual(list[i].count)
}

describe('findRecurringWords: 두 편 이상에 나온 낱말', () => {
  const a = journal(JOURNAL_A)
  const b = journal(JOURNAL_B, 'b')

  it('기본은 두 편 이상, 30개까지예요', () => {
    expect(RECURRING_WORDS_MIN_COUNT).toBe(2)
    expect(RECURRING_WORDS_LIMIT).toBe(30)
    const both = [...a, ...b]
    const words = findRecurringWords(both)
    expect(words).toHaveLength(30)
    expect(words).toEqual(allWords(both).slice(0, 30))
    expect(words.every((w) => w.count >= 2)).toBe(true)
    expectWordsWellFormed(words, both)
  })

  it('세 편 이상에 나온 낱말은 꿈 신호 후보와 같은 낱말, 같은 편수, 같은 차례예요', () => {
    const candidates = allCandidates(a)
    const words = allWords(a)
    expect(words.filter((w) => w.count >= 3)).toEqual(candidates.map((c) => ({ word: c.stem, count: c.count })))
    expect(allWords(a, 3)).toEqual(candidates.map((c) => ({ word: c.stem, count: c.count })))
    expect(allWords(b, 3)).toEqual(allCandidates(b).map((c) => ({ word: c.stem, count: c.count })))
  })

  it('두 편에만 나온 명사도 찾고, 엉뚱한 낱말은 끼지 않아요', () => {
    expect(wordCounts(allWords(a).filter((w) => w.count === 2))).toEqual({ 물속: 2, 숫자: 2, 회사: 2, 옆자리: 2, 운동장: 2 })
    expect(wordCounts(allWords(b))).toEqual({
      회사: 5,
      화장실: 4,
      고양이: 4,
      지하철: 4,
      비행기: 4,
      자동차: 4,
      전화: 4,
      번호: 2,
      얼굴: 2,
    })
    for (const dreams of [a, b, [...a, ...b]]) {
      const words = allWords(dreams)
      for (const junk of JUNK) expect(words.map((w) => w.word), junk).not.toContain(junk)
      expectWordsWellFormed(words, dreams)
      // 편수는 글자만 세어 본 값과도 같아요 (알고리즘과 무관한 검산)
      for (const w of words) expect(w.count, w.word).toBe(dreamsContaining(dreams, w.word))
    }
  })

  it('많이 나온 순, 같으면 최근에 나온 순으로 늘 같은 차례예요', () => {
    const order = allWords(a).map((w) => w.word)
    expect(order.slice(0, 7)).toEqual(['친구', '학교', '계단', '엘리베이터', '바다', '엄마', '시험'])
    expect(order.slice(-5)).toEqual(['물속', '숫자', '회사', '옆자리', '운동장'])
    // 저장된 순서가 뒤섞여 있어도 결과는 같아요
    expect(allWords(a.slice().reverse())).toEqual(allWords(a))
    const shuffled = a.slice().sort((x, y) => (x.id.length - y.id.length) * 7 + x.content.length - y.content.length)
    expect(allWords(shuffled).map((w) => w.word)).toEqual(order)
  })

  it('꿈이 두 편뿐이어도 찾아요 (꿈 신호 후보처럼 다섯 편을 기다리지 않아요)', () => {
    const two = journal(
      [
        ['', '기차를 탔다. 창밖으로 바다가 보였다.'],
        ['', '기차가 떠나 버렸다. 한참 걸었다.'],
      ],
      't',
    )
    expect(findRecurringWords(two)).toEqual([{ word: '기차', count: 2 }])
    expect(findSignCandidates(two, NONE).candidates).toEqual([])
    // 한 편 안에서 여러 번 나온 것은 되풀이가 아니에요
    const one = journal([['기차', '기차를 탔다. 기차가 흔들렸다. 기차에서 내렸다.']], 'o')
    expect(findRecurringWords(one)).toEqual([])
    expect(findRecurringWords([])).toEqual([])
  })

  it('한 편에서 여러 번 나와도 한 번으로 세요', () => {
    const dreams = journal(
      [
        ['', '등대를 봤다. 등대가 높았다. 등대에 올라갔다.'],
        ['', '등대가 깜빡였다.'],
        ['', '비가 왔다.'],
      ],
      'c',
    )
    expect(findRecurringWords(dreams)).toEqual([{ word: '등대', count: 2 }])
  })

  it('내 꿈 신호에 있거나 "관심 없음" 으로 넘긴 낱말도 빼지 않아요', () => {
    const hidden = findSignCandidates(a, { mySigns: ['학교', '돌아가신 할머니'], ignored: ['친구', '바다'], max: 1000 })
    expect(stems(hidden.candidates)).not.toContain('학교')
    expect(stems(hidden.candidates)).not.toContain('친구')
    const words = wordCounts(allWords(a))
    expect(words).toMatchObject({ 학교: 5, 할머니: 4, 친구: 7, 바다: 5 })
  })

  it('minCount 와 limit 이 이상하면 기본값을 써요', () => {
    const base = findRecurringWords(a)
    for (const minCount of [0, 1, -3, NaN, 1.9]) {
      __resetSignFinderForTests()
      expect(findRecurringWords(a, { minCount }), String(minCount)).toEqual(base)
    }
    for (const limit of [0, -1, NaN]) {
      __resetSignFinderForTests()
      expect(findRecurringWords(a, { limit }), String(limit)).toEqual(base)
    }
    __resetSignFinderForTests()
    expect(findRecurringWords(a, { limit: 3.7 })).toEqual(base.slice(0, 3))
    expect(findRecurringWords(a, { minCount: 5.2, limit: 1000 }).map((w) => w.count)).toEqual([7, 5, 5, 5, 5, 5, 5])
    expect(findRecurringWords(a, { minCount: 99 })).toEqual([])
    expect(() => findRecurringWords(undefined as unknown as DreamEntry[])).not.toThrow()
    expect(findRecurringWords(undefined as unknown as DreamEntry[])).toEqual([])
    expect(() => findRecurringWords(a, null as unknown as { limit: number })).not.toThrow()
  })
})

describe('findRecurringWords: 낱말은 센 꿈마다 글자 그대로 들어 있어요', () => {
  it('풀어쓴 자모(NFD)로 적힌 낱말은 합친 글자로 돌려주고, 검색에서도 그대로 찾을 수 있어요', () => {
    const nfd = '\u1112\u1161\u11a8\u1100\u116d' // 학교
    expect(nfd.normalize('NFC')).toBe('학교')
    const dreams = [dream(0, '', `${nfd}에 갔다.`), dream(1, '', '학교가 컸다.'), dream(2, '', `${nfd}를 헤맸다.`)]
    const words = findRecurringWords(dreams)
    expect(words).toEqual([{ word: '학교', count: 3 }])
    expect(dreamsSearchable(dreams, '학교')).toBe(3)
    // 글자만 그대로 세면(합치지 않으면) 한 편뿐이에요
    expect(dreamsContaining(dreams, '학교')).toBe(1)
  })

  it('긴 글이 낱말 한가운데에서 잘려 다른 낱말처럼 보여도, 검색에 나오지 않을 꿈은 세지 않아요', () => {
    // 풀어쓴 자모로 적은 '바닥'(ᄇ ᅡ ᄃ ᅡ ᆨ)이 6000자 경계에 걸려 받침이 잘리면, 앞부분만 보는 분석에는 '바다' 로 보여요.
    const floorNfd = '\u1107\u1161\u1103\u1161\u11a8'
    expect(floorNfd.normalize('NFC')).toBe('바닥')
    // 제목이 없으면 내용만 봐요. 앞의 5996자 뒤에 자모 다섯 개가 오면 마지막 하나(받침)가 6000자 밖으로 밀려나요.
    const head = `${'걸었다. '.repeat(1199)} `
    expect(head).toHaveLength(6000 - 4)
    const cut = dream(0, '', `${head}${floorNfd} 위에 누웠다.`)
    expect(cut.content.slice(0, 6000).normalize('NFC').endsWith(' 바다')).toBe(true)
    expect(cut.content.normalize('NFC')).toContain('바닥 위에')
    expect(cut.content.normalize('NFC')).not.toContain('바다')
    const dreams = [
      cut,
      dream(1, '', '바다를 봤다.'),
      dream(2, '', '바다에 갔다.'),
      dream(3, '', '비가 왔다.'),
      dream(4, '', '하늘을 날았다.'),
    ]
    // 앞부분만 보는 분석은 잘린 글도 '바다' 가 나온 꿈으로 세요 (꿈 신호 후보의 편수)
    expect(findSignCandidates(dreams, NONE).candidates.map((c) => [c.stem, c.count])).toEqual([['바다', 3]])
    // 낱말 구름은 검색으로 찾을 수 있는 두 편만 세요
    expect(dreamsSearchable(dreams, '바다')).toBe(2)
    expect(findRecurringWords(dreams)).toEqual([{ word: '바다', count: 2 }])
    // 그렇게 줄어서 기준(두 편)에 못 미치면 내놓지 않아요
    __resetSignFinderForTests()
    expect(findRecurringWords([cut, dream(1, '', '바다를 봤다.'), dream(2, '', '비가 왔다.')])).toEqual([])
  })

  it('편수가 줄어든 낱말은 줄어든 편수의 자리로 내려가요', () => {
    const floorNfd = '\u1107\u1161\u1103\u1161\u11a8'
    const head = `${'걸었다. '.repeat(1199)} `
    const dreams = [
      dream(0, '', `${head}${floorNfd} 위에 누웠다.`),
      dream(1, '', '바다를 봤다. 등대가 보였다.'),
      dream(2, '', '바다에 갔다. 등대에 올라갔다.'),
      dream(3, '', '등대를 그렸다.'),
    ]
    expect(findRecurringWords(dreams)).toEqual([
      { word: '등대', count: 3 },
      { word: '바다', count: 2 },
    ])
  })

  it('이상한 글이 섞여도 멈추지 않고, 약속은 그대로 지켜요', () => {
    const weird: DreamEntry[] = [
      dream(0, '', ''),
      dream(1, '   ', '\n\n\t  '),
      dream(2, '😱😱😱', '🌙✨ 우와아아아아아아아아아아아아아아아아아아아아아아아 😴'),
      dream(3, '', '가'.repeat(5000)),
      dream(4, 'TV 3대, Wi-Fi…', 'the cat sat on the mat. THE CAT. 2026-12-05 ???? !!!! ㅋㅋㅋㅋ ㅠㅠ ㅎㅎ'),
      dream(5, '', '을 를 이 가 에 의 와 과 로 도 만 는 은 에서 에게 까지 부터'),
      dream(6, '', '\u1112\u1161\u11a8\u1100\u116d에 갔다. \u1112\u1161\u11a8\u1100\u116d가 컸다.'),
      dream(7, '', 'ㄱㄴㄷ ㅏㅑㅓ 가\u200b나\u200b다 \ud83d 깨진 글자 \udc00'),
      dream(8, '', '학교에 갔다. 학교가 컸다.'),
      { ...dream(9, '', '학교를 헤맸다.'), title: 42 as unknown as string },
      { ...dream(10, '', ''), content: null as unknown as string },
    ]
    const words = findRecurringWords(weird)
    expect(words).toEqual([{ word: '학교', count: 3 }])
    expectWordsWellFormed(words, weird)
  })
})

describe('findRecurringWords: 속도와 기억', () => {
  it('같은 입력으로 다시 부르면 지난 결과를 그대로 돌려줘요', () => {
    const dreams = journal(JOURNAL_A)
    const first = findRecurringWords(dreams)
    expect(findRecurringWords(dreams)).toBe(first)
    expect(findRecurringWords(dreams, {})).toBe(first)
    expect(findRecurringWords(dreams, { minCount: 2, limit: 30 })).toBe(first)
    // 꿈 신호 후보를 찾는 계산과 서로 기억을 지우지 않아요
    const candidates = findSignCandidates(dreams, NONE)
    expect(findRecurringWords(dreams)).toBe(first)
    expect(findSignCandidates(dreams, NONE)).toBe(candidates)
    // 조건이 바뀌거나 일기가 바뀌면(새 배열) 다시 계산
    const fewer = findRecurringWords(dreams, { limit: 5 })
    expect(fewer).not.toBe(first)
    expect(fewer).toEqual(first.slice(0, 5))
    const edited = [dream(-1, '', '운동장에 갔다.'), ...dreams]
    const again = findRecurringWords(edited, { limit: 1000 })
    expect(again.find((w) => w.word === '운동장')).toEqual({ word: '운동장', count: 3 })
  })

  it('300편 × 20000자도 금방 끝나고, 기억해 둔 결과는 다시 계산하지 않아요', () => {
    const sentences = [...JOURNAL_A, ...JOURNAL_B].flatMap(([, content]) => content.split('. '))
    let seed = 2026
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed
    }
    const dreams: DreamEntry[] = []
    for (let i = 0; i < 300; i++) {
      let text = ''
      while (text.length < 20_000) text += `${sentences[next() % sentences.length]}. `
      dreams.push(dream(i, '', text.slice(0, 20_000), 'w'))
    }
    const started = performance.now()
    const words = findRecurringWords(dreams)
    const elapsed = performance.now() - started
    // 같은 문장들을 되풀이해 만든 글이라 낱말의 가짓수는 많지 않아요.
    expect(words.length).toBeGreaterThan(10)
    expect(words.length).toBeLessThanOrEqual(RECURRING_WORDS_LIMIT)
    expect(elapsed).toBeLessThan(2000)
    expectWordsWellFormed(words, dreams)

    const again = performance.now()
    for (let i = 0; i < 500; i++) expect(findRecurringWords(dreams)).toBe(words)
    expect(performance.now() - again).toBeLessThan(100)
  })
})
