/**
 * 꿈 신호 자동 찾기.
 * 꿈 일기(제목 + 내용)에서 여러 편에 되풀이되는 낱말을 찾아 '내 꿈 신호' 후보로 돌려줍니다.
 * 사전도 서버도 쓰지 않고 기기 안에서 글자만 세는, 일부러 단순하게 만든 규칙입니다.
 *
 * 원칙: 놓치는 것보다 엉뚱한 후보(동사 조각, 조사·부사)를 내놓는 쪽이 훨씬 나쁩니다.
 *  1) 어절 끝에서 조사를 떼어 냅니다. 받침에 맞는 조사만 인정해요. (이/을/은/과/으로 는 받침 뒤, 가/를/는/와/로 는 모음 뒤)
 *  2) 동사는 거의 받지 않는 조사(이/가, 을/를, 에, 에서, 의, 와/과 …)가 한 번이라도 붙어야 명사로 봅니다.
 *     은/는, 도, 만 같은 조사는 동사 어미이기도 해서 횟수에만 넣고 증거로는 쓰지 않아요.
 *  3) 서로 다른 꼴(조사 종류, 조사 없이 쓴 꼴)이 두 가지 이상이어야 합니다. ("나중에", "깨끗이" 같은 굳은 부사를 거릅니다)
 *  4) 동사 꼴로 보이는 어간, 뜻이 너무 넓은 낱말은 버립니다.
 */
import type { DreamEntry } from './types'

/** 후보가 나온 꿈 한 편의 짧은 발췌 */
export interface SignExample {
  dreamId: string
  /** 그 꿈의 날짜 키 'YYYY-MM-DD' */
  date: string
  /** 낱말이 적힌 그대로 들어 있는 한 줄 발췌 */
  text: string
  /** 발췌(text) 안에서 찾은 낱말이 시작하는 자리. 같은 글자가 다른 낱말 속에 먼저 나와도 이 자리가 센 낱말이에요. */
  at: number
}

export interface SignCandidate {
  /** 조사를 뗀 낱말 */
  stem: string
  /** 이 낱말이 나온 꿈의 편수 (한 편 안에서 여러 번 나와도 한 번) */
  count: number
  /** 낱말이 나온 꿈의 id (최신순) */
  dreamIds: string[]
  /** 가장 최근 꿈에서 뽑은 발췌 (최대 3개) */
  examples: SignExample[]
}

export interface SignFinderResult {
  /** 살펴본 꿈의 편수 (글이 있는 최근 꿈) */
  analyzed: number
  /** 찾아보기에 충분한 편수인지 (SIGN_FINDER_MIN_DREAMS 이상) */
  enough: boolean
  candidates: SignCandidate[]
  /** 찾았지만 이미 내 꿈 신호에 들어 있어서 뺀 낱말 수 */
  covered: number
  /** 찾았지만 "관심 없음" 으로 넘겨서 뺀 낱말 수 */
  dismissed: number
}

export interface SignFinderOptions {
  mySigns: readonly string[]
  ignored: readonly string[]
  /** 돌려줄 후보 수 (기본 SIGN_FINDER_MAX_CANDIDATES) */
  max?: number
}

/** 이보다 적은 편수로는 찾지 않습니다. */
export const SIGN_FINDER_MIN_DREAMS = 5
/** 후보가 되려면 서로 다른 꿈 몇 편에 나와야 하는지 */
export const SIGN_FINDER_MIN_COUNT = 3
/** 한 번에 보여 주는 후보 수 */
export const SIGN_FINDER_MAX_CANDIDATES = 12

/** 최근 몇 편까지 살펴볼지 */
const MAX_DREAMS = 300
/** 꿈 신호 후보와 되풀이되는 낱말을 셀 때 살펴보는 최근 꿈의 수 (글이 있는 꿈만) */
export const RECURRING_WORDS_WINDOW = MAX_DREAMS
/** 한 편에서 살펴볼 글자 수 (아주 긴 글이 화면을 멈추지 않게) */
const MAX_CHARS = 6000
const MAX_EXAMPLES = 3
const MIN_STEM = 2
const MAX_STEM = 8
/** 이보다 긴 한글 덩어리는 낱말로 보지 않습니다. */
const MAX_TOKEN = 14

/* ------------------------------ 한글 음절 ------------------------------ */

const HANGUL_FIRST = 0xac00

/** 받침 번호 (0 = 없음, 4 = ㄴ, 8 = ㄹ, 20 = ㅆ, 21 = ㅇ) */
function jongOf(code: number): number {
  return (code - HANGUL_FIRST) % 28
}

/** 모음 번호 (0 = ㅏ, 4 = ㅓ, 6 = ㅕ, 20 = ㅣ) */
function jungOf(code: number): number {
  return Math.floor(((code - HANGUL_FIRST) % 588) / 28)
}

function words(list: string): string[] {
  return list.split(/\s+/).filter(Boolean)
}

/* ------------------------------ 조사 ------------------------------ */

/** 증거 등급 */
const WEAK = 0
const STRONG = 1
/** 가/와: 명사 뒤의 조사일 수도, '들어가·나와' 같은 이동 동사의 끝일 수도 있어 따로 확인합니다. */
const MOTION = 2

/** 조사 앞 음절의 조건 */
type After = 'any' | 'vowel' | 'cons' | 'vowelOrL' | 'consNotL' | 'notL'

/** 꼴(frame) 번호. 보조사가 덧붙은 꼴(에는, 에도)은 바탕 조사와 같은 꼴로 셉니다. */
const FRAME = {
  bare: 0,
  subject: 1,
  object: 2,
  at: 3,
  from: 4,
  of: 5,
  with: 6,
  toward: 7,
  dative: 8,
  copula: 9,
  topic: 10,
  also: 11,
  only: 12,
  or: 13,
  misc: 14,
  daga: 15,
} as const

interface Particle {
  text: string
  after: After
  kind: number
  frame: number
  /**
   * '이' 로 시작하는 조사는 '이' 로 끝나는 명사와 헷갈립니다. (고양이랑 = 고양 + 이랑? 고양이 + 랑?)
   * 뒤쪽 해석으로 읽을 때의 꼴과 등급입니다.
   */
  alt?: { frame: number; kind: number }
  /** 사람에게 붙는 조사(한테·에게·께, 랑·이랑)인지. 사람 이름을 알아보는 데 씁니다. */
  person: boolean
}

function buildParticles(): Map<string, Particle[]> {
  const list: Particle[] = []
  const add = (texts: string, after: After, kind: number, frame: number, alt?: Particle['alt']): void => {
    for (const text of words(texts)) {
      list.push({ text, after, kind, frame, alt, person: frame === FRAME.dative || /^이?랑/.test(text) })
    }
  }
  const bareAlt = { frame: FRAME.bare, kind: WEAK }

  // 격조사: 동사에는 거의 붙지 않아서 명사라는 증거가 됩니다.
  add('이', 'cons', STRONG, FRAME.subject, bareAlt)
  add('가', 'vowel', MOTION, FRAME.subject, bareAlt)
  add('께서 께서는 께서도', 'any', STRONG, FRAME.subject)
  add('을', 'cons', STRONG, FRAME.object, bareAlt)
  add('를', 'vowel', STRONG, FRAME.object)
  // '엔·에선·에겐·한텐' 은 '에는·에서는·에게는·한테는' 을 줄인 꼴이에요.
  add('에 에는 엔 에도 에만 에나 에까지 에를', 'any', STRONG, FRAME.at)
  add('에서 에서는 에선 에서도 에서만 에서의 에서나 에서부터 에서까지', 'any', STRONG, FRAME.from)
  add('의', 'any', STRONG, FRAME.of, bareAlt)
  add('와 와는 와도 와의', 'vowel', MOTION, FRAME.with)
  add('과', 'cons', STRONG, FRAME.with, bareAlt)
  add('과는 과도 과의', 'cons', STRONG, FRAME.with)
  add('랑 랑은 랑도', 'vowel', STRONG, FRAME.with)
  add('이랑 이랑은 이랑도', 'cons', STRONG, FRAME.with, { frame: FRAME.with, kind: STRONG })
  add('로', 'vowelOrL', STRONG, FRAME.toward, bareAlt)
  add('로는 로도 로만 로의 로부터', 'vowelOrL', STRONG, FRAME.toward)
  add('으로 으로는 으로도 으로만 으로의 으로부터', 'consNotL', STRONG, FRAME.toward)
  add('에게 에게는 에겐 에게도 에게만 에게서 한테 한테는 한텐 한테도 한테만 한테서', 'any', STRONG, FRAME.dative)
  // ㄹ 받침 뒤의 '께' 는 '할께·기다릴께' 처럼 '-ㄹ게' 를 잘못 적은 동사 끝이에요.
  add('께 께는 께도', 'notL', STRONG, FRAME.dative)

  // 서술격 조사(이다)의 과거·종결 꼴: 학교였다, 꿈이었는데, 학교예요
  const copulaEndings = words(
    '다 는데 는데요 고 어 어요 음 지만 던 을 나 습니다 으나 으며 으니 거든 거든요 다가 다는 다고 는지 지 죠 네 네요 구나',
  )
  for (const ending of copulaEndings) {
    add(`였${ending}`, 'vowel', STRONG, FRAME.copula)
    add(`이었${ending}`, 'cons', STRONG, FRAME.copula, { frame: FRAME.copula, kind: WEAK })
    // 받침 뒤에 '이였다' 로 잘못 적는 일이 흔해요. (선생님이였다 = 선생님 + 이였다, '선생님이' 가 아니에요)
    // '지영이였다' 처럼 '○○이' + 였다 로 읽을 수도 있지만, '움직이였다·반짝이였다' 같은 동사와 모양이 같아서 그쪽은 증거로 쓰지 않아요.
    add(`이였${ending}`, 'cons', STRONG, FRAME.copula, { frame: FRAME.copula, kind: WEAK })
  }
  add('예요', 'vowel', STRONG, FRAME.copula)
  add('이에요', 'cons', STRONG, FRAME.copula, { frame: FRAME.copula, kind: WEAK })
  // '로봇이예요' 처럼 잘못 적은 꼴
  add('이예요', 'cons', STRONG, FRAME.copula, { frame: FRAME.copula, kind: WEAK })

  // 보조사와 그 밖의 꼴: 동사 어미와 모양이 같아서 횟수에만 넣습니다.
  add('은', 'cons', WEAK, FRAME.topic)
  add('는', 'vowel', WEAK, FRAME.topic)
  add('도', 'any', WEAK, FRAME.also, bareAlt)
  add('만 만은 만도', 'any', WEAK, FRAME.only)
  add('나', 'vowel', WEAK, FRAME.or, bareAlt)
  add('이나', 'cons', WEAK, FRAME.or, { frame: FRAME.or, kind: WEAK })
  add('까지 까지는 까지도 까지만 부터 부터는 부터도 처럼 보다 보다는 보다도 마다 같이 대로 조차 마저 뿐', 'any', WEAK, FRAME.misc)
  add('라는 라서 라고', 'vowel', WEAK, FRAME.copula)
  add('이라는 이라서 이라고', 'cons', WEAK, FRAME.copula, { frame: FRAME.copula, kind: WEAK })
  add('인데 입니다', 'any', WEAK, FRAME.copula)

  // 끝 글자로 찾을 수 있게 묶고, 긴 것부터 맞춰 보도록 정렬합니다.
  const byLast = new Map<string, Particle[]>()
  for (const p of list) {
    const key = p.text[p.text.length - 1]
    const bucket = byLast.get(key)
    if (bucket) bucket.push(p)
    else byLast.set(key, [p])
  }
  for (const bucket of byLast.values()) bucket.sort((a, b) => b.text.length - a.text.length)
  return byLast
}

const PARTICLES = buildParticles()

function agrees(after: After, prevCode: number): boolean {
  if (after === 'any') return true
  const jong = jongOf(prevCode)
  if (after === 'vowel') return jong === 0
  if (after === 'cons') return jong !== 0
  if (after === 'vowelOrL') return jong === 0 || jong === 8
  if (after === 'notL') return jong !== 8
  return jong !== 0 && jong !== 8
}

/**
 * '이' 로 끝나는 흔한 명사. 받침 뒤의 '이' 를 조사로 떼어 내지 않습니다. (고양이 → '고양' + 이 가 되지 않게)
 * 목록에 없는 낱말(사람 이름 등)은 '○○이가' 처럼 쓰인 곳이 있는지를 보고 판단합니다.
 */
const NOUNS_ENDING_I = new Set(
  words(`
    고양이 호랑이 원숭이 거북이 부엉이 어린이 늙은이 젊은이 떡볶이 돌멩이 꼬맹이 알맹이 쌍둥이 몽둥이 궁둥이
    주둥이 막둥이 멍청이 사나이 못난이 얼간이 떠돌이 외톨이 책꽂이 해돋이 재떨이 가랑이 방망이 달팽이 꼬챙이
    지은이 글쓴이 젖먹이 손톱깎이 연필깎이 흰둥이 검둥이 누렁이 얼룩이 뚱뚱이 홀쭉이 똑똑이
  `),
)
const NOUN_I_SUFFIXES = words('쟁이 덩이 팡이 렁이 챙이 놀이 걸이 잡이')

function isKnownNounEndingI(word: string): boolean {
  if (NOUNS_ENDING_I.has(word)) return true
  if (word.length < 3) return false
  const tail = word.slice(-2)
  return NOUN_I_SUFFIXES.includes(tail)
}

/** 조사를 뗀 결과 */
interface Parsed {
  stem: string
  frame: number
  kind: number
  /** 조사의 첫 '이' 를 낱말 쪽으로 붙여 읽은 다른 해석 (그 낱말이 따로 확인될 때만 씁니다) */
  altStem: string
  altFrame: number
  altKind: number
  /** 사람에게 붙는 조사(한테·에게·께, 랑·이랑)를 뗐는지 (어느 해석으로 읽어도 같아요) */
  person: boolean
  /** 뗀 조사가 낱말의 끝 글자이기도 한 것(도, 나, 만, 대로)인지. 지하도·경기도 처럼 통째로 한 낱말일 수 있어요. */
  weakCut: boolean
}

const NO_ALT = ''

function parsed(
  stem: string,
  frame: number,
  kind: number,
  altStem = NO_ALT,
  altFrame = 0,
  altKind = 0,
  person = false,
  weakCut = false,
): Parsed {
  return { stem, frame, kind, altStem, altFrame, altKind, person, weakCut }
}

/** '친구들' → '친구'. 세 음절 이상일 때만 (아들, 그들 같은 낱말은 그대로) */
function singular(stem: string): string {
  return stem.length >= 3 && stem.endsWith('들') ? stem.slice(0, -1) : stem
}

/** 어절 하나에서 조사를 떼어 냅니다. 낱말로 볼 수 없으면 null */
function parseToken(token: string): Parsed | null {
  const n = token.length
  if (n < MIN_STEM || n > MAX_TOKEN) return null
  const bucket = PARTICLES.get(token[n - 1])
  if (bucket) {
    let demote = false
    for (const p0 of bucket) {
      const cut = n - p0.text.length
      if (cut < 1 || !token.endsWith(p0.text) || !agrees(p0.after, token.charCodeAt(cut - 1))) continue
      // 받침이 맞는 가장 긴 조사가 정합니다. 남는 낱말이 한 음절이면 통째로 한 낱말로 봅니다. (회의, 같이, 그대로)
      if (cut < MIN_STEM) {
        // '종이였다·콩이랑' 은 '종 + 이였다' 가 아니라 '종이 + 였다' 예요. 더 짧은 조사(였다, 랑)로 읽되,
        // '집이였음·집이랑' 같은 한 음절 낱말 + '이' 와 구별할 수 없어서 증거로는 쓰지 않아요.
        if (p0.text.length > 1 && p0.text[0] === '이') {
          demote = true
          continue
        }
        break
      }
      const p = demote ? { ...p0, kind: WEAK, alt: p0.alt && { ...p0.alt, kind: WEAK } } : p0
      const weakCut = WORD_END_PARTICLES.has(p0.text)
      const base = token.slice(0, cut)
      // '그저께·어저께·엊그저께' 는 한 낱말이에요. (높임의 '께' 가 아니에요)
      if (p.text[0] === '께' && base.endsWith('저')) continue
      // -다가: '바다가' 일 수도 '하다가' 일 수도 있어서 증거로 쓰지 않습니다.
      if (p.text === '가' && base.endsWith('다')) return parsed(base, FRAME.daga, WEAK)
      // '잠들기엔·믿기엔' 은 동사에 '-기' 가 붙은 꼴이에요. ('비행기엔' 같은 명사는 다른 꼴로 확인합니다)
      if (p.text === '엔' && base.endsWith('기')) return parsed(singular(base), p.frame, WEAK)
      // '말하였다·향하였는데' 는 '하다' 동사의 옛 꼴이에요. ('말하' + 였다 가 아니에요)
      if (p.frame === FRAME.copula && p.text[0] === '였' && base.endsWith('하')) return parsed(base, p.frame, WEAK)
      if (p.alt) {
        const altStem = `${base}이`
        const first = p.text[0] === '이'
        if (first && isKnownNounEndingI(altStem)) {
          return parsed(altStem, p.alt.frame, p.alt.kind, NO_ALT, 0, 0, p.person, weakCut)
        }
        // 한 음절 조사는 낱말의 끝 글자일 수도 있어요. (제주도, 활주로, 바나나)
        const whole = first ? altStem : token
        return parsed(singular(base), p.frame, p.kind, singular(whole), p.alt.frame, p.alt.kind, p.person, weakCut)
      }
      return parsed(singular(base), p.frame, p.kind, NO_ALT, 0, 0, p.person, weakCut)
    }
  }
  if (n > MAX_STEM + 1) return null
  return parsed(singular(token), FRAME.bare, WEAK)
}

/* ------------------------------ 버리는 낱말 ------------------------------ */

/**
 * 명사이긴 해도 꿈 신호로는 쓸모가 없는 낱말, 조사를 떼면 명사처럼 보이는 부사·대명사·동사 조각.
 * (뜻이 너무 넓거나, 꿈·잠 자체를 가리키거나, 때·자리·수를 나타내는 말)
 */
const STOP = new Set(
  words(`
    꿈속 꿈결 잠결 자각몽 자각 악몽 루시드 루시드드림 현실 일기 꿈일기 기록 줄거리 스토리 배경 등장
    꿈임 꿈인 꿈이 꿈인지 꿈인걸 꿈에서 꿈이라
    생각 느낌 기분 기억 마음 감정 정신 의식 상태 상황 분위기 장면 모습 모양 내용 이유 원인 방법 문제 결과
    의미 사실 진짜 가짜 정말 실제 존재 이야기 얘기 소리 시작 종류 방향 위치 장소 공간 정도 경우 대신 덕분 부분
    순간 다음 처음 마지막 때문 사이 동안 이후 이전 직후 직전 도중 중간 나중 동시 한참 한동안 오랜만 잠시 잠깐
    오늘 어제 내일 그제 모레 아침 저녁 새벽 밤중 한밤중 오전 오후 주말 평일 요즘 최근 예전 옛날 과거 미래
    현재 당시 그때 이때 그날 이날 다음날 전날 올해 작년 내년 이번 저번 지난번 다음번 하루 이틀 며칠 매일 매번
    평소 방금 아까 이제 지금 얼마 언제 시간 시절 시기 나이 무렵
    그곳 이곳 저곳 거기 여기 저기 어디 어딘가 여기저기 이리 저리 그리 주변 주위 근처 안쪽 바깥 바깥쪽 사방
    가운데 한가운데 맞은편 건너편 반대편 반대 아래 위아래 양옆 앞뒤 좌우 한쪽 양쪽
    누구 누군가 무엇 무언가 뭔가 아무 아무것 아무도 우리 저희 너희 자신 자기 본인 혼자 서로 스스로 각자
    그들 그녀 그분 이분 저분 그놈 이놈 그애 사람 사람들 모두 전부 전체 대부분 일부 절반 나머지 하나 여럿
    이것 그것 저것 이거 그거 저거 이게 그게 저게 그건 이건 그걸 이걸
    계속 다시 그냥 너무 조금 갑자기 그리고 그런데 그래서 하지만 그러다 그러나 그래도 그래 결국 역시 아마
    아직 벌써 이미 거의 매우 아주 가장 제일 훨씬 더욱 약간 살짝 문득 마치 분명 확실 완전 열심 가만
    한번 두번 여러번 큰일 별일 잘못 최고 최소한 마찬가지 한편 반면 그밖 그외 이외 그중 이상 이하 이내
    깨끗 따뜻 뚜렷 느긋 어렴풋 곰곰 일일 틈틈 일찍 멀찍 똑바 그대 제대 억지 의외 대체 절대 저절 때때
    차례 거꾸 함부 도대체 도망 스스 언젠가 원래 보통 가끔 점점 자꾸 일단 우선 먼저 드디어 마침내 그만
    앞으로 마음속 머릿속 기억속 가슴속 눈앞 그대로 제대로 이대로 저대로 마음대로 제멋대로 멋대로 뜻대로
    따로 새로 주로 바로 별로 다행 최악 순식간 한순간 금방 당연 비슷 여전 대단 굉장 엄청 상당 완벽 충분
    가득 잔뜩 온통 전혀 도저히 차라리 오히려 어쩌면 아마도 혹시 과연 설마 물론 결코 그다지 워낙
    나가 나오 떠나 지나 만나 끝나 빛나 혼나 화나 신나 겁나 어긋나 드러나 나타나 일어나 깨어나 태어나 벗어나
    살아나 물러나 달아나 생각나 기억나 건너 다가 다녀 꺼내 보내 끝내 지내 빼내 나서 아니
    올라 따라 골라 몰라 달라 놀라 잘라 발라 말라 갈라
    하기 보기 가기 오기 되기 먹기 놀기 걷기 쓰기 읽기 듣기 찾기 살기 죽기 주기 타기 서기 앉기 울기 웃기
    뛰기 날기 알기 하지 있지 없지 같지 싶지 할지 될지 갈지 올지 볼지 뭔지 왠지 건지
    본적 간적 한적 온적 된적
    낯선 어린 다른 빠른 바른 마른 푸른 모른 오른 부른 고른 자른 이른 색다른 남다른 또다른
    파란 노란 빨간 하얀 까만 누런 허연 환한 멍한 편한 심한 강한 약한 착한 독한 흔한 귀한 급한 변한 향한
    대한 위한 통한 관한 의한 인한 당한 속한 정한 전한 취한 구한 망한 반한
    더운 추운 매운 쉬운 고운 미운 누운 구운 주운 싸운 배운 키운 채운 태운 세운 지운 깨운 피운 외운 치운
    변해 향해 대해 위해 통해 인해 의해 관해 말해 비해 원해 정해 전해 취해 구해 망해 반해 당해 속해 편해
    심해 강해 약해 착해 흔해 귀해 급해 환해 멍해 못해 잘해 안해 다해 더해 덜해
    확인 실패 성공 유지 안정화 기법 알람 선명도
    어젯밤 간밤 지난밤 오늘밤 밤새 오늘꿈 자기전 그다음 그뒤 그후 그전
    어제밤 어제저녁 어젯저녁 오늘새벽 그날밤 전날밤 이번주 지난주 저번주 다음주 엊그제 새벽녘 한밤 그다음날
    그저께 어저께 엊그저께 이번꿈 저번꿈 옛날꿈 꿈내용
    초반 중반 후반 앞부분 뒷부분 시점 전개 결말
    어이 소용 신경 이해 영문 엄두 눈치 실감 한숨 걱정 준비 연락 대답
    애들 걔네 상대 차림 너머 자리 고개
    마리 번째 가지 켤레 개월 학년 교시 호선
    움직이기 기다리기 도망치기 숨쉬기 잠들기 믿기 느끼기 견디기 날라 같이 빨리
  `),
)

/** 앞에 다른 말이 붙어 있어도 버리는 낱말 (그런생각, 이상한느낌, 꿈속장면, 끝부분, 그다음 …) */
const STOP_HEADS = new Set(
  words('생각 느낌 기분 기억 사람 사람들 순간 때문 정도 동안 사이 장면 상황 모습 이유 소리 이야기 얘기 부분 다음'),
)

/**
 * 낱말의 끝 글자이기도 한 조사 (지하도, 경기도, 광화문대로, 바나나, 고구마…). 내 꿈 신호에서 이것을 떼어 낸 앞부분은
 * 다른 낱말일 수 있어서 그 낱말을 가린 것으로 보지 않아요. ('엄마는·고양이처럼' 처럼 낱말 끝에 오지 않는 조사는 떼어 봐요)
 */
const WORD_END_PARTICLES = new Set(words('도 나 만 대로'))

/** 모양은 동사·의존 명사 꼴이지만 실제로는 명사인 낱말 (규칙의 예외) */
const KEEP = new Set(
  words(`
    자전거 선거 근거 철거 별거 물건 안건 문건 흔적 실적 인적 산적 천적 친척 실수 철수 필수 관중 군중 민중
    존중 신중 젤리 물리 샤워 타워 파워 기와 달러 킬러 롤러 컬러 스릴러 트레일러 딜러
    악어 국어 한국어 중국어 외국어 유아 고아 육아 자아 소아 영아 코코아 동아
    게임 모임 책임 움직임 타임 프레임 속삭임 끄덕임 망설임 반짝임 쓰임
    사물함 잠수함 우편함 보관함 보석함 구축함 수납함 투표함 분실함
    담임 선임 후임 주임 보드게임 컴퓨터게임 가족모임 눈사람 목소리 발소리 웃음소리 휠체어 스크린도어
    해바라기 지푸라기 실오라기 오라기
  `),
)

/** 끝 음절이 이 글자이면 용언(동사·형용사)의 어간으로 봅니다. 명사 끝에는 오지 않는 글자만 골랐어요. */
const PREDICATE_LAST = new Set(
  words(
    '없 같 싶 맡 붙 흩 깊 높 덮 엎 찾 잊 맞 늦 꽂 짖 맺 갖 쫓 읽 밝 맑 늙 낡 굵 붉 넓 짧 얇 밟 닮 굶 젊 옮 묶 섞 닦 볶 꺾 깎 엮 앉 얹',
  ),
)

/** '들어가·빠져나와' 같은 이동 동사에서 가/오/나 바로 앞에 오는 음절 */
const MOTION_PREV = new Set(words('아 어 여 져 쳐 러 려 겨 혀 켜'))
const MOTION_PREV_GO = new Set(words('아 어 여 져 쳐 러 려 겨 혀 켜 라 나 너 가 녀 고'))

/** 조사 없이 쓰면 동사인지 명사인지 알 수 없는 두 음절 낱말 (가면, 사고, 보고, 가게 …) 의 앞·뒤 음절 */
const VERB_ROOT_1 = new Set(
  words('가 오 하 보 사 자 타 주 두 서 지 차 쓰 끄 켜 매 메 이 되 내 대 세 새 깨 떠 뜨 크 커 파 피 치 기 비 시 미 끼 나'),
)
const VERB_END_1 = new Set(words('고 면 서 니 게 자 다 며 지 나 러 려 든 던 야 도'))

/** 세는 말: 한명, 두마리, 몇번, 첫번째 … */
const COUNTER_RE =
  /^(한|두|세|네|몇|여러|첫|다섯|여섯|일곱|여덟|아홉|열)(명|마리|개|번|번째|대|채|권|장|잔|병|살|층|시|분|초|달|해|주|쌍|벌|켤레|송이|그루|줄|곳|군데|가지|종류|사람|차례)$/
/** 때를 가리키는 말을 붙여 쓴 꼴: 오늘아침, 그날저녁, 다음날밤, 지난주말, 이번꿈 … */
const TIME_COMPOUND_RE =
  /^(오늘|어제|어젯|내일|그날|전날|다음날|이번|저번|지난|다음|옛날|그다음)(밤|아침|저녁|새벽|낮|주|주말|꿈|날)$/
/** 꾸미는 말이 붙은 채 굳은 덩어리: 무슨일, 그런생각, 아무말 … */
const MODIFIER_RE = /^(무슨|어떤|어느|이런|그런|저런|아무|모든|여러|온갖|다른|같은)/
/** -는지/-ㄹ지: 누구인지, 했는지, 어떨지 */
const WHETHER_RE = /(는지|은지|인지|건지|런지|던지|을지|할지|될지|줄지|갈지|올지|볼지|떨지)$/
/** 의존 명사를 붙여 쓴 꼴: 본것, 할거, 하는게, 가는데, 한채, 간줄 (앞 음절이 ㄴ/ㄹ 받침) */
const DEPENDENT_LAST = new Set(words('거 게 걸 건 데 줄 채 척'))

/** 의존 명사·접미사를 붙여 쓴 덩어리의 끝인지: 본것, 그곳, 할수, 가는중, 하는게, 한채 … */
function isDependentChunk(last: string, n: number, prevJong: number): boolean {
  switch (last) {
    case '것':
    case '곳':
    case '때':
    case '쪽':
    case '듯':
    case '뿐':
    case '쯤':
    case '씩':
      return true
    case '적':
    case '만':
    case '밖':
      return n >= 3
    case '수':
      // 할수, 볼수, 움직일수
      return prevJong === 8
    case '리':
      // 그럴리, 없을리
      return prevJong === 8 && n >= 3
    case '중':
      // 가는중, 하던중
      return prevJong === 4
    default:
      return DEPENDENT_LAST.has(last) && (prevJong === 4 || prevJong === 8)
  }
}

/**
 * 낱말의 생김새만으로 명사가 아니라고 볼 수 있으면 true
 * person: '한테·에게·께, 랑·이랑' 이 붙은 적이 있는 낱말. 동사는 이런 조사를 받지 않으니 사람 이름(수아, 민아, 지은)일 수 있어서,
 *         끝 글자를 동사 어미로 보는 규칙은 건너뜁니다. 뜻이 넓은 말, 꾸미는 말, 의존 명사 덩어리는 그대로 버려요.
 */
function looksLikeNonNoun(stem: string, person = false): boolean {
  if (KEEP.has(stem)) return false
  const n = stem.length
  const last = stem[n - 1]
  const prev = stem[n - 2]
  const lastJong = jongOf(stem.charCodeAt(n - 1))
  const prevCode = stem.charCodeAt(n - 2)
  const prevJong = jongOf(prevCode)
  const prevVowel = jungOf(prevCode)

  // 용언 어간: 받침 ㅆ·ㄶ·ㅀ·ㅎ·ㄵ (했, 않, 싫, 좋, 앉) 과 '없·같·싶 …'
  if (lastJong === 20 || lastJong === 6 || lastJong === 15 || lastJong === 27 || lastJong === 5) return true
  if (PREDICATE_LAST.has(last)) return true
  if (COUNTER_RE.test(stem) || MODIFIER_RE.test(stem) || TIME_COMPOUND_RE.test(stem)) return true
  for (let len = 2; len <= 3 && len < n; len++) {
    if (STOP_HEADS.has(stem.slice(n - len))) return true
  }
  // 조사 '에' 가 붙은 채 남은 꼴: '집에가 보니' → 집에 (명사는 '에' 로 끝나지 않아요)
  if (last === '에') return true
  if (isDependentChunk(last, n, prevJong)) return true
  if (person) return false

  switch (last) {
    // 관형형·연결형 어미로 끝나는 꼴
    case '은':
    case '는':
    case '려':
    case '져':
    case '쳐':
    case '켜':
    case '혀':
    case '겨':
    case '여':
    case '워':
    case '와':
      return true
    case '해':
    case '운':
    case '한':
    case '란':
    case '하':
    case '함':
      return n >= 3
    case '임':
      return true
    case '음':
      // 했음, 있었음, 없음
      return prevJong === 20 || PREDICATE_LAST.has(prev)
    case '어':
      // 먹어·들어·뛰어 는 버리고 상어·문어·캐리어 는 남깁니다. (어간이 ㅇ 받침으로 끝나는 동사는 없어요)
      return !(prevJong === 21 || prevJong === 4 || (prevJong === 0 && prevVowel === 20 && n >= 3))
    case '아':
      // 찾아·돌아 는 버리고 치아·미아 는 남깁니다. (ㅣ 뒤에는 '-아' 가 오지 않아요)
      return !(prevJong === 0 && prevVowel === 20)
    case '러':
      return prevJong === 8 || prev === '르'
    case '라':
      return stem.endsWith('올라') || stem.endsWith('따라')
    case '나':
      return n >= 3 && MOTION_PREV.has(prev)
    case '가':
    case '오':
      return n >= 3 && MOTION_PREV_GO.has(prev)
    case '내':
      return n >= 3 && (prev === '아' || prev === '어' || prev === '해')
    case '보':
      return n >= 3 && (prev === '다' || prev === '엿' || prev === '돋' || prev === '선' || prev === '쳐' || prev === '라')
    case '싸':
      return n >= 3
    case '기':
      // 하기·되기, 있기·없기, 들어가기 처럼 동사에 '-기' 가 붙은 꼴 (달리기·비행기 는 남습니다)
      if (prevJong === 20 || PREDICATE_LAST.has(prev)) return true
      if (n < 3) return false
      // 현실이라기·무섭다기: '-다기/-라기(보다)' 꼴이에요. ('해바라기·지푸라기' 같은 명사는 KEEP 에 있어요)
      if (prev === '다' || prev === '라') return true
      if (prev === '하' || prev === '되') return true
      return isRejectedStem(stem.slice(0, -1))
    case '지':
      return n >= 3 && WHETHER_RE.test(stem)
    default:
      return false
  }
}

function isRejectedStem(stem: string, person = false): boolean {
  return STOP.has(stem) || looksLikeNonNoun(stem, person)
}

/** 조사 없이 쓴 꼴을 믿을 수 없는 낱말인지 (가면 = 탈? 가다 + 면?) */
function isAmbiguousBare(stem: string): boolean {
  return stem.length === 2 && VERB_ROOT_1.has(stem[0]) && VERB_END_1.has(stem[1])
}

/* ------------------------------ 문맥으로 알아보는 동사 ------------------------------ */

/** '-ㄹ' 관형형 뒤에만 오는 말: (먹)을 수, (떠오)를 때, (갈) 것 … */
const DEPENDENT_NEXT = new Set(
  words(`
    수 수가 수는 수도 수밖에 수조차 수만 수록 것 것이 것은 것을 것도 것만 것처럼 것같다 것같았다
    거 거야 거라 거라고 거라는 거란 거였다 거예요 거다 거고 거지 거면 게 때 때는 때도 때면 때마다 때까지 때쯤
    때부터 때처럼 듯 듯이 듯한 듯했다 듯하다 듯했고 뻔 뻔했다 뻔한 뻔했는데 뻔했고 뿐 뿐이다 뿐이었다 뿐인데
    뿐이고 뿐만 리 리가 리는 리도 리없다 테 텐데 테니 테니까 테고 테지만 터 터라 터였다 만큼 법 법한 법도
    바 바를 바가 바에 줄은 줄도 줄이야 줄만 줄로만
  `),
)
/** '-지 않다' 의 앞말: 보이지, 움직이지가, 열리지를 */
const NEGATED_RE = /지(를|가|도|는|만|조차)?$/
/** '-지 못하다 / -지 말다' 의 뒷말 (조사 없이 '-지' 로 끝난 앞말에만 적용) */
const CANNOT_RE = /^(못[하했해한할함]|말[았라자지]|마$|마라|마세|맙)/

/** 앞 어절이 뒤따르는 말로 보아 동사 꼴인지 */
function isVerbByContext(prev: string, next: string): boolean {
  const last = prev[prev.length - 1]
  if ((last === '을' || last === '를') && DEPENDENT_NEXT.has(next)) return true
  const first = next[0]
  if (first === '않') return NEGATED_RE.test(prev)
  if (first === '못' || first === '말' || first === '마' || first === '맙') return last === '지' && CANNOT_RE.test(next)
  return false
}

function onlySpacesBetween(text: string, from: number, to: number): boolean {
  if (to <= from) return false
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i)
    if (c !== 0x20 && c !== 0x09) return false
  }
  return true
}

/** 붙여 쓴 이동 동사의 흔적: (학교)갔다, (쫓아)왔는데, (끌고)가서 */
const MOTION_AUX_RE = /(갔|왔|가서|와서|가는|오는|가고|오고|가니|오니|가던|오던|가면|오면|가려|오려|간다|온다|가버|와버|가야|와야|가자|가다|오다)/g

/* ------------------------------ 분석 ------------------------------ */

const TOKEN_RE = /[가-힣]+/g
/** 풀어쓴 자모(NFD)가 섞여 있는지 */
const JAMO_RE = /[\u1100-\u11ff]/

/** '-는 바람에' 앞에 와도 진짜 부는 바람인 말 (세게 부는 바람에 우산이 뒤집혔다) */
const WIND_BEFORE_RE = /(부는|불어오는|몰아치는|스치는|들이치는)$/
/** '바람에' 앞에 와도 '-는 바람에' 가 아닌 주어 (나는 바람에 날려, 배는 바람에 떠밀려) */
const WIND_TOPICS = new Set(words('나는 너는 저는 그는 그녀는 우리는 저희는 너희는 걔는 쟤는 얘는 배는'))
/** 앞말이 이 글자로 끝나면 '나는·배는' 은 주어가 아니라 동사예요 (소리가 나는, 하늘을 나는, 땀이 배는) */
const VERB_OBJECT_END_RE = /[가이을를]$/
/**
 * 동사(나다·날다, 널다, 절다, 배다)와 모양이 같은 주어. 앞에 다른 말이 있으면(기침이 자꾸 나는, 쾅 소리 나는)
 * 동사일 수 있어서, 문장 첫머리에 올 때만 주어로 봅니다. 그 밖에는 '날려·휩쓸려' 가 뒤따를 때만 진짜 바람이에요.
 */
const VERB_LIKE_TOPICS = new Set(words('나는 너는 저는 배는'))
/** '바람에' 바로 뒤에 오면 진짜 바람인 말 (바람에 날려, 바람에 흔들렸다, 바람에 떠밀려) */
const WIND_AFTER_RE = /[ \t]+(날려|날아|날리|흔들|떠밀|휩쓸|실려)/y

/** at 바로 앞에 띄어쓰기를 두고 놓인 어절의 끝 글자. 띄어쓰기 없이 줄의 처음이거나 문장부호가 오면 '' */
function wordEndBefore(text: string, at: number): string {
  let i = at - 1
  while (i >= 0 && (text.charCodeAt(i) === 0x20 || text.charCodeAt(i) === 0x09)) i--
  return i >= 0 && i < at - 1 ? text[i] : ''
}

/**
 * 이 자리의 어절은 세지 않습니다.
 *  - 숫자에 붙은 말: 2호선, 3학년, 5교시 (숫자를 떼면 세는 말만 남아요)
 *  - '넘어지는 바람에 깼다' 의 '바람에': 부는 바람이 아니라 '-는 바람에(그 탓에)' 라는 굳은 말이에요.
 *    '나는 바람에 날려' 처럼 주어 뒤에 오거나 '날려·흔들' 이 뒤따르면 진짜 바람이라 셉니다.
 */
function skipOccurrence(text: string, index: number, token: string, prev: string, prevEnd: number): boolean {
  if (index > 0) {
    const c = text.charCodeAt(index - 1)
    if ((c >= 0x30 && c <= 0x39) || (c >= 0xff10 && c <= 0xff19)) return true
  }
  if (token !== '바람에' || !prev.endsWith('는') || WIND_BEFORE_RE.test(prev) || !onlySpacesBetween(text, prevEnd, index)) {
    return false
  }
  if (WIND_TOPICS.has(prev)) {
    const before = wordEndBefore(text, prevEnd - prev.length)
    const subject = VERB_LIKE_TOPICS.has(prev) ? !/[가-힣]/.test(before) : !VERB_OBJECT_END_RE.test(before)
    if (subject) return false
  }
  WIND_AFTER_RE.lastIndex = index + token.length
  return !WIND_AFTER_RE.test(text)
}

interface StemStat {
  /** 쓰인 꼴의 비트 묶음 */
  frames: number
  strong: boolean
  motion: boolean
  /** 사람에게 붙는 조사(한테·에게·께, 랑·이랑)가 붙은 적이 있는지 */
  person: boolean
  tokens: string[]
}

interface Found {
  stem: string
  /** 낱말이 나온 꿈의 번호 (작을수록 최근) */
  docs: number[]
  /** 이 낱말로 읽은 어절들 (발췌를 만들 때 씁니다) */
  tokens: Set<string>
}

interface Analysis {
  /** 살펴본 꿈 (최신순) */
  dreams: DreamEntry[]
  texts: string[]
  /** 조건을 통과한 낱말 (많이 나온 순) */
  found: Found[]
}

function dreamText(dream: DreamEntry): string {
  const title = typeof dream.title === 'string' ? dream.title.trim() : ''
  const content = typeof dream.content === 'string' ? dream.content : ''
  let text = title ? `${title}\n${content}` : content
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS)
  return JAMO_RE.test(text) ? text.normalize('NFC') : text
}

/** 낱말을 셀 때 살펴볼 수 있는 꿈(제목이나 내용에 글이 있는 꿈)의 수. recentWithText 와 같은 규칙이에요. */
export function countDreamsWithText(dreams: readonly DreamEntry[]): number {
  let n = 0
  for (const dream of dreams) {
    if (dream !== null && typeof dream === 'object' && dreamText(dream).trim() !== '') n++
  }
  return n
}

/** 글이 있는 꿈을 최신순으로 MAX_DREAMS 편까지 고릅니다. (저장 순서를 믿지 않아요) */
function recentWithText(dreams: readonly DreamEntry[]): { dreams: DreamEntry[]; texts: string[] } {
  const sorted = dreams
    .filter((d) => d !== null && typeof d === 'object')
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1
      if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  const picked: DreamEntry[] = []
  const texts: string[] = []
  for (const dream of sorted) {
    if (picked.length >= MAX_DREAMS) break
    const text = dreamText(dream)
    if (text.trim() === '') continue
    picked.push(dream)
    texts.push(text)
  }
  return { dreams: picked, texts }
}

function bitCount(n: number): number {
  let count = 0
  for (let v = n; v !== 0; v &= v - 1) count++
  return count
}

/**
 * minCount: 낱말이 나와야 하는 서로 다른 꿈의 편수, minDreams: 이보다 적은 편수로는 찾지 않습니다.
 * (꿈 신호 후보는 3편·5편, 통계의 '자주 나오는 낱말' 은 2편·2편. 낱말을 고르는 규칙은 같아요)
 */
function analyze(
  source: readonly DreamEntry[],
  minCount: number = SIGN_FINDER_MIN_COUNT,
  minDreams: number = SIGN_FINDER_MIN_DREAMS,
): Analysis {
  const { dreams, texts } = recentWithText(source)
  if (dreams.length < minDreams) return { dreams, texts, found: [] }

  // 1) 어절마다 어느 꿈에 나왔는지 모읍니다.
  const tokenDocs = new Map<string, number[]>()
  const verbTokens = new Set<string>()
  for (let d = 0; d < texts.length; d++) {
    const text = texts[d]
    TOKEN_RE.lastIndex = 0
    let prev = ''
    let prevEnd = -1
    for (let m = TOKEN_RE.exec(text); m !== null; m = TOKEN_RE.exec(text)) {
      const token = m[0]
      if (prev !== '' && isVerbByContext(prev, token) && onlySpacesBetween(text, prevEnd, m.index)) verbTokens.add(prev)
      const skip = skipOccurrence(text, m.index, token, prev, prevEnd)
      prev = token
      prevEnd = m.index + token.length
      if (skip || token.length < MIN_STEM || token.length > MAX_TOKEN) continue
      const docs = tokenDocs.get(token)
      if (docs === undefined) tokenDocs.set(token, [d])
      else if (docs[docs.length - 1] !== d) docs.push(d)
    }
  }

  // 2) 어절에서 조사를 떼고, 격조사가 붙은 적이 있는 낱말을 먼저 알아 둡니다.
  const parses = new Map<string, Parsed>()
  const evidenced = new Set<string>()
  for (const token of tokenDocs.keys()) {
    const p = parseToken(token)
    if (p === null) continue
    parses.set(token, p)
    if (p.kind !== WEAK) evidenced.add(p.stem)
    // '바둑이는·바둑이만' 처럼 모음 뒤에 오는 조사가 붙은 '○○이' 는 '○○이' 가 한 낱말이라는 표시예요.
    // (그래서 '바둑이랑·바둑이' 도 '바둑 + 이랑/이' 가 아니라 '바둑이' 로 읽습니다)
    else if (p.frame !== FRAME.bare && p.altStem === NO_ALT && p.stem.length >= 3 && p.stem.endsWith('이')) {
      evidenced.add(p.stem)
    }
  }

  // 3) 낱말별로 쓰인 꼴을 모읍니다.
  const stats = new Map<string, StemStat>()
  const stemOf = (p: Parsed): string => (p.altStem !== NO_ALT && evidenced.has(p.altStem) ? p.altStem : p.stem)
  for (const [token, p] of parses) {
    const useAlt = p.altStem !== NO_ALT && evidenced.has(p.altStem)
    const stem = useAlt ? p.altStem : p.stem
    const frame = useAlt ? p.altFrame : p.frame
    const kind = useAlt ? p.altKind : p.kind
    if (stem.length < MIN_STEM || stem.length > MAX_STEM) continue
    // 조사 없이 쓴 '가면·사고·보고' 는 동사일 수 있어서 세지 않습니다.
    if (frame === FRAME.bare && isAmbiguousBare(stem)) continue
    let stat = stats.get(stem)
    if (stat === undefined) {
      stat = { frames: 0, strong: false, motion: false, person: false, tokens: [] }
      stats.set(stem, stat)
    }
    stat.frames |= 1 << frame
    if (kind === STRONG) stat.strong = true
    else if (kind === MOTION) stat.motion = true
    if (p.person) stat.person = true
    stat.tokens.push(token)
  }

  // 뒤따르는 말로 동사임이 드러난 낱말
  const verbStems = new Set<string>()
  for (const token of verbTokens) {
    const p = parses.get(token)
    verbStems.add(p ? stemOf(p) : token)
  }

  // 4) 조건을 통과한 낱말만 남깁니다.
  const found: Found[] = []
  const motionOnly: Found[] = []
  const stamp = new Int32Array(texts.length).fill(-1)
  let round = 0
  for (const [stem, stat] of stats) {
    if (!stat.strong && !stat.motion) continue
    if (bitCount(stat.frames) < 2) continue
    if (verbStems.has(stem) || isRejectedStem(stem, stat.person)) continue
    const docs: number[] = []
    for (const token of stat.tokens) {
      for (const d of tokenDocs.get(token) ?? []) {
        if (stamp[d] !== round) {
          stamp[d] = round
          docs.push(d)
        }
      }
    }
    round++
    if (docs.length < minCount) continue
    docs.sort((a, b) => a - b)
    const item: Found = { stem, docs, tokens: new Set(stat.tokens) }
    if (stat.strong) found.push(item)
    // '가/와' 만 붙은 낱말: '-고' 로 끝나면(끌고가) 버리고, 나머지는 붙여 쓴 이동 동사가 있는지 더 봅니다.
    else if (!stem.endsWith('고')) motionOnly.push(item)
  }
  if (motionOnly.length > 0) {
    const verbPrefixes = new Set<string>()
    for (const token of tokenDocs.keys()) {
      if (token.length < 3) continue
      MOTION_AUX_RE.lastIndex = MIN_STEM
      for (let m = MOTION_AUX_RE.exec(token); m !== null; m = MOTION_AUX_RE.exec(token)) {
        verbPrefixes.add(token.slice(0, m.index))
        MOTION_AUX_RE.lastIndex = m.index + 1
      }
    }
    for (const item of motionOnly) {
      if (!verbPrefixes.has(item.stem)) found.push(item)
    }
  }

  return { dreams, texts, found: rank(dropNested(found)) }
}

/** 조사처럼 보이는 꼬리 (학교 + 에, 친구 + 들) */
const PARTICLE_TAILS = new Set<string>(['들'])
for (const bucket of PARTICLES.values()) for (const p of bucket) PARTICLE_TAILS.add(p.text)

/** 오름차순으로 정렬된 두 번호 목록을 겹치지 않게 합칩니다. */
function mergeDocs(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const next = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++]
    if (out.length === 0 || out[out.length - 1] !== next) out.push(next)
  }
  return out
}

/**
 * '학교' 가 통과했으면 '학교에' 같은 꼴은 함께 내놓지 않습니다.
 * '지영'·'지영이' 처럼 이름을 두 가지로 쓴 경우에는 짧은 쪽으로 합쳐 셉니다. (센 꿈마다 그 낱말이 글자 그대로 들어 있어요)
 */
function dropNested(found: Found[]): Found[] {
  const byStem = new Map<string, Found>()
  for (const item of found) byStem.set(item.stem, item)
  const dropped = new Set<string>()
  for (const item of found) {
    const whole = item.stem
    for (let cut = MIN_STEM; cut < whole.length; cut++) {
      const base = byStem.get(whole.slice(0, cut))
      if (base === undefined) continue
      const tail = whole.slice(cut)
      if (!PARTICLE_TAILS.has(tail)) continue
      dropped.add(whole)
      if (tail === '이') {
        base.docs = mergeDocs(base.docs, item.docs)
        for (const token of item.tokens) base.tokens.add(token)
      }
    }
  }
  return dropped.size === 0 ? found : found.filter((item) => !dropped.has(item.stem))
}

/** 많이 나온 순 → 최근에 나온 순 → 가나다순 */
function rank(found: Found[]): Found[] {
  return found.sort((a, b) => {
    if (a.docs.length !== b.docs.length) return b.docs.length - a.docs.length
    const n = Math.min(a.docs.length, b.docs.length)
    for (let i = 0; i < n; i++) {
      if (a.docs[i] !== b.docs[i]) return a.docs[i] - b.docs[i]
    }
    return a.stem < b.stem ? -1 : a.stem > b.stem ? 1 : 0
  })
}

/* ------------------------------ 발췌 ------------------------------ */

const EXCERPT_LEN = 52
const EXCERPT_BEFORE = 18

function isSpace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0d || code === 0x3000 || code === 0xa0
}

/**
 * 낱말(start 부터 len 글자)이 들어 있는 한 줄을 EXCERPT_LEN 글자 안팎으로 잘라 냅니다.
 * at: 잘라 낸 글 안에서 그 낱말이 시작하는 자리
 */
function excerptAt(text: string, start: number, len: number): { text: string; at: number } {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const nextBreak = text.indexOf('\n', start)
  const lineEnd = nextBreak < 0 ? text.length : nextBreak
  const end = start + len

  let from = Math.max(lineStart, start - EXCERPT_BEFORE)
  let to = Math.min(lineEnd, Math.max(end, from + EXCERPT_LEN))
  // 줄 끝에 닿아 자리가 남으면 앞쪽을 더 보여 줍니다.
  from = Math.max(lineStart, Math.min(from, to - EXCERPT_LEN))

  // 낱말 중간에서 끊기지 않게 가까운 띄어쓰기에 맞춥니다.
  if (from > lineStart && !isSpace(text.charCodeAt(from - 1))) {
    let i = from
    while (i < start && !isSpace(text.charCodeAt(i))) i++
    if (i < start) from = i + 1
  }
  if (to < lineEnd && !isSpace(text.charCodeAt(to))) {
    let i = to
    while (i > end && !isSpace(text.charCodeAt(i - 1))) i--
    if (i > end) to = i
  }
  // 이모지(서로게이트 쌍)의 가운데를 자르지 않습니다.
  const head = text.charCodeAt(from)
  if (from < start && head >= 0xdc00 && head <= 0xdfff) from++
  const tail = text.charCodeAt(to - 1)
  if (to > end && tail >= 0xd800 && tail <= 0xdbff) to--

  const body = text.slice(from, to).replace(/\s+/g, ' ').trim()
  const cutBefore = text.slice(lineStart, from).trim() !== ''
  const cutAfter = text.slice(to, lineEnd).trim() !== ''
  // 낱말은 띄어쓰기로 시작하지 않으므로, 앞쪽을 같은 방식으로 다듬은 길이가 곧 낱말의 자리예요.
  const at = (cutBefore ? 1 : 0) + text.slice(from, start).replace(/\s+/g, ' ').trimStart().length
  return { text: `${cutBefore ? '…' : ''}${body}${cutAfter ? '…' : ''}`, at }
}

/** 제목처럼 낱말만 덩그러니 있는 줄보다, 앞뒤 글이 있는 줄을 먼저 고릅니다. */
const EXAMPLE_MIN_CONTEXT = 6

function exampleFor(analysis: Analysis, item: Found, doc: number): SignExample | null {
  const text = analysis.texts[doc]
  const dream = analysis.dreams[doc]
  let fallback: { text: string; at: number } | null = null
  let prev = ''
  let prevEnd = -1
  TOKEN_RE.lastIndex = 0
  for (let m = TOKEN_RE.exec(text); m !== null; m = TOKEN_RE.exec(text)) {
    const token = m[0]
    // 세지 않은 자리(2호선, '-는 바람에')는 발췌로도 고르지 않아요.
    const skip = skipOccurrence(text, m.index, token, prev, prevEnd)
    prev = token
    prevEnd = m.index + token.length
    if (skip || !item.tokens.has(token)) continue
    const excerpt = excerptAt(text, m.index, token.length)
    if (excerpt.text.length >= token.length + EXAMPLE_MIN_CONTEXT) return { dreamId: dream.id, date: dream.date, ...excerpt }
    if (fallback === null) fallback = excerpt
  }
  return fallback === null ? null : { dreamId: dream.id, date: dream.date, ...fallback }
}

function toCandidate(analysis: Analysis, item: Found): SignCandidate {
  const examples: SignExample[] = []
  for (const doc of item.docs) {
    if (examples.length >= MAX_EXAMPLES) break
    const example = exampleFor(analysis, item, doc)
    if (example) examples.push(example)
  }
  return {
    stem: item.stem,
    count: item.docs.length,
    dreamIds: item.docs.map((d) => analysis.dreams[d].id),
    examples,
  }
}

/* ------------------------------ 공개 함수 ------------------------------ */

function sameList(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** 가장 최근 계산 하나만 기억합니다. (홈 화면은 상태가 바뀔 때마다 다시 그려져요) */
let lastAnalysis: { source: readonly DreamEntry[]; analysis: Analysis } | null = null
let lastResult: {
  analysis: Analysis
  mySigns: readonly string[]
  ignored: readonly string[]
  max: number
  result: SignFinderResult
} | null = null

/**
 * 내 꿈 신호에 적힌 낱말들: 한글 덩어리 그대로와, 거기서 조사를 뗀 꼴.
 * ('돌아가신 할머니' → 돌아가신·할머니, '학교에서 길을 잃음' → 학교에서·학교·길을·잃음, '우리 친구들' → 우리·친구들·친구)
 * 도·나·만·대로 처럼 낱말의 끝 글자이기도 한 조사는 떼지 않아요. ('지하도' 는 '지하' 가, '경기도' 는 '경기' 가 아니에요)
 */
function signWords(mySigns: readonly unknown[]): Set<string> {
  const set = new Set<string>()
  for (const sign of mySigns) {
    if (typeof sign !== 'string') continue
    const text = JAMO_RE.test(sign) ? sign.normalize('NFC') : sign
    for (const run of text.match(TOKEN_RE) ?? []) {
      set.add(run)
      const p = parseToken(run)
      if (p === null || p.weakCut) continue
      set.add(p.stem)
      if (p.altStem !== NO_ALT) set.add(p.altStem)
    }
  }
  return set
}

/**
 * 일기에서 되풀이되는 낱말을 찾아 꿈 신호 후보로 돌려줍니다.
 *  - 글이 있는 최근 꿈 300편까지 살펴보고, 서로 다른 꿈 3편 이상에 나온 낱말만 후보로 삼습니다.
 *  - 이미 내 꿈 신호에 들어 있는 낱말(신호의 낱말 하나가 바로 그 낱말인 경우)과 "관심 없음" 으로 넘긴 낱말은 뺍니다.
 *    ('지영이' 로 넘긴 이름은 '지영' 으로 합쳐 셀 때도 빼요)
 *    글자만 겹치는 다른 낱말은 가리지 않아요. ('할아버지' 가 '아버지' 를, '수영장' 이 '수영' 을 가리지 않습니다)
 *  - 같은 입력으로 다시 부르면 지난 결과를 그대로 돌려줍니다.
 */
export function findSignCandidates(dreams: readonly DreamEntry[], opts: SignFinderOptions): SignFinderResult {
  const source = Array.isArray(dreams) ? dreams : []
  if (lastAnalysis === null || lastAnalysis.source !== source) {
    lastAnalysis = { source, analysis: analyze(source) }
  }
  const analysis = lastAnalysis.analysis
  const mySigns = Array.isArray(opts?.mySigns) ? opts.mySigns : []
  const ignored = Array.isArray(opts?.ignored) ? opts.ignored : []
  const max = typeof opts?.max === 'number' && opts.max > 0 ? Math.floor(opts.max) : SIGN_FINDER_MAX_CANDIDATES
  if (
    lastResult !== null &&
    lastResult.analysis === analysis &&
    lastResult.max === max &&
    sameList(lastResult.mySigns, mySigns) &&
    sameList(lastResult.ignored, ignored)
  ) {
    return lastResult.result
  }

  const analyzed = analysis.dreams.length
  const result: SignFinderResult = {
    analyzed,
    enough: analyzed >= SIGN_FINDER_MIN_DREAMS,
    candidates: [],
    covered: 0,
    dismissed: 0,
  }
  if (analysis.found.length > 0) {
    const ignoredSet = new Set(ignored)
    const covering = signWords(mySigns)
    for (const item of analysis.found) {
      // '지영이' 로 넘긴 이름은 '지영' 으로 합쳐 세어도 넘긴 것으로 봅니다. (dropNested 가 '○○이' 를 '○○' 에 합쳐요)
      if (ignoredSet.has(item.stem) || ignoredSet.has(`${item.stem}이`)) {
        result.dismissed++
        continue
      }
      if (covering.has(item.stem)) {
        result.covered++
        continue
      }
      if (result.candidates.length < max) result.candidates.push(toCandidate(analysis, item))
    }
  }
  lastResult = { analysis, mySigns: [...mySigns], ignored: [...ignored], max, result }
  return result
}

/* ------------------------------ 자주 나오는 낱말 (통계의 낱말 구름) ------------------------------ */

export interface RecurringWord {
  /** 조사를 뗀 낱말 */
  word: string
  /** 이 낱말이 나온 꿈의 편수 (한 편 안에서 여러 번 나와도 한 번) */
  count: number
}

export interface RecurringWordsOptions {
  /** 낱말이 나와야 하는 서로 다른 꿈의 편수 (기본 2, 2보다 작게는 받지 않아요) */
  minCount?: number
  /** 돌려줄 낱말 수 (기본 30) */
  limit?: number
}

/** 한 번만 나온 낱말은 '되풀이' 가 아니므로 받지 않습니다. */
export const RECURRING_WORDS_MIN_COUNT = 2
export const RECURRING_WORDS_LIMIT = 30

/** 꿈 일기의 검색(제목·내용에서 글자 그대로 찾기)이 살펴보는 것과 같은 꼴로 다듬은 글 */
function searchableText(dream: DreamEntry): string {
  const title = typeof dream.title === 'string' ? dream.title : ''
  const content = typeof dream.content === 'string' ? dream.content : ''
  return `${title}\n${content}`.normalize('NFC').toLowerCase()
}

let lastWords: {
  source: readonly DreamEntry[]
  minCount: number
  limit: number
  result: RecurringWord[]
} | null = null

/**
 * 일기의 여러 편에 되풀이되는 낱말을 돌려줍니다. (통계 화면의 '자주 나오는 낱말')
 *  - 낱말을 고르는 규칙은 꿈 신호 후보와 같습니다. 놓치더라도 엉뚱한 낱말을 내놓지 않는 쪽을 택해요.
 *    내 꿈 신호에 이미 있는 낱말이나 "관심 없음" 으로 넘긴 낱말도 빼지 않고 그대로 셉니다.
 *  - 글이 있는 최근 꿈 300편까지 살펴보고, 많이 나온 순 → 최근에 나온 순 → 가나다순으로 limit 개까지 돌려줍니다.
 *  - 돌려주는 낱말은 센 꿈마다 그 꿈의 제목이나 내용에 글자 그대로 들어 있습니다. 그래서 그 낱말로
 *    꿈 일기를 검색하면(글자 그대로 찾는 검색) 여기서 말한 편수보다 적게 나오는 일이 없어요.
 *  - 같은 입력으로 다시 부르면 지난 결과를 그대로 돌려줍니다.
 */
export function findRecurringWords(dreams: readonly DreamEntry[], opts: RecurringWordsOptions = {}): RecurringWord[] {
  const source = Array.isArray(dreams) ? dreams : []
  const minCount =
    typeof opts?.minCount === 'number' && opts.minCount >= RECURRING_WORDS_MIN_COUNT
      ? Math.floor(opts.minCount)
      : RECURRING_WORDS_MIN_COUNT
  const limit = typeof opts?.limit === 'number' && opts.limit > 0 ? Math.floor(opts.limit) : RECURRING_WORDS_LIMIT
  if (lastWords !== null && lastWords.source === source && lastWords.minCount === minCount && lastWords.limit === limit) {
    return lastWords.result
  }

  const analysis = analyze(source, minCount, minCount)
  const searchable: Array<string | undefined> = []
  const counted: RecurringWord[] = []
  for (const item of analysis.found) {
    // 분석은 긴 글의 앞부분만, 풀어쓴 자모는 합쳐서 봅니다. 검색이 보는 글에 낱말이 그대로 있는 꿈만 셉니다.
    let count = 0
    for (const doc of item.docs) {
      let text = searchable[doc]
      if (text === undefined) {
        text = searchableText(analysis.dreams[doc])
        searchable[doc] = text
      }
      if (text.includes(item.stem)) count++
    }
    if (count >= minCount) counted.push({ word: item.stem, count })
  }
  // analysis.found 는 이미 많이 나온 순 → 최근 순 → 가나다순입니다. 편수가 줄어든 낱말이 있을 때만 차례가 달라져요.
  // (정렬은 같은 편수끼리의 차례를 그대로 둡니다)
  counted.sort((a, b) => b.count - a.count)
  const result = counted.slice(0, limit)
  lastWords = { source, minCount, limit, result }
  return result
}

/** 테스트 전용: 기억해 둔 계산을 지웁니다. */
export function __resetSignFinderForTests(): void {
  lastAnalysis = null
  lastResult = null
  lastWords = null
}
