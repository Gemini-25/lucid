/** 꿈 일기 화면에서 쓰는 순수 함수 모음 (목록 표시, 검색, 추천, 폼 비교). */
import { DREAM_SIGN_CATEGORIES } from '../../content/techniques'
import { isDateKey, todayKey } from '../../lib/dates'
import { countByLabel } from '../../lib/stats'
import {
  MOODS,
  MY_SIGNS_MAX,
  SIGN_MAX_LEN,
  TECHNIQUE_KEYS,
  type AppData,
  type DreamEntry,
  type DreamInput,
  type Mood,
  type SleepSession,
  type TechniqueKey,
} from '../../lib/types'

/** 편집 화면의 폼 값. 저장 입력값(DreamInput)과 같은 모양입니다. */
export type DreamForm = DreamInput

/** 저장소(sanitizeDream)의 제한과 같은 값 */
export const TITLE_MAX = 80
export const CONTENT_MAX = 20000
export const TAG_MAX_LEN = 20
export { MY_SIGNS_MAX, SIGN_MAX_LEN }
export const TAGS_MAX = 20
export const SIGNS_MAX = 20

export const UNTITLED = '제목 없는 꿈'

const HOUR_MS = 3_600_000
const CARD_TITLE_MAX = 40
const SNIPPET_MAX = 160
/** 미리보기를 만들 때 살펴볼 본문 길이 (긴 글 전체를 매번 다듬지 않도록) */
const SNIPPET_SCAN = 800

/* ------------------------------ 목록 표시 ------------------------------ */

/** 글자(코드 포인트) 기준으로 자르고 말줄임표를 붙입니다. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const chars = Array.from(text)
  if (chars.length <= max) return text
  return `${chars.slice(0, max).join('').trimEnd()}…`
}

function firstLine(content: string): string {
  for (const line of content.split('\n')) {
    const t = line.trim()
    if (t) return t
  }
  return ''
}

function flatten(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** 카드 제목: 제목이 없으면 내용의 첫 줄을 씁니다. */
export function cardTitle(dream: Pick<DreamEntry, 'title' | 'content'>): string {
  const title = dream.title.trim()
  if (title) return title
  const line = firstLine(dream.content)
  return line ? truncate(line, CARD_TITLE_MAX) : UNTITLED
}

/** 카드에 보여 줄 내용 미리보기 (CSS 로 두 줄까지만 표시) */
export function cardSnippet(dream: Pick<DreamEntry, 'title' | 'content'>): string {
  const content = dream.content
  if (dream.title.trim()) return truncate(flatten(content.slice(0, SNIPPET_SCAN)), SNIPPET_MAX)
  const line = firstLine(content)
  if (!line) return ''
  // 첫 줄이 길어서 제목에서 잘렸다면 내용을 처음부터 보여 줍니다.
  if (Array.from(line).length > CARD_TITLE_MAX) {
    return truncate(flatten(content.slice(0, SNIPPET_SCAN)), SNIPPET_MAX)
  }
  // 첫 줄은 제목 자리에 썼으니 나머지만 보여 줍니다.
  const start = content.indexOf(line)
  const rest = start >= 0 ? content.slice(start + line.length, start + line.length + SNIPPET_SCAN) : ''
  return truncate(flatten(rest), SNIPPET_MAX)
}

/* ------------------------------ 검색 ------------------------------ */

function normalizeText(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

/** 검색어를 공백으로 나눈 낱말 목록 (소문자, 앞의 # 제거) */
export function searchTerms(query: string): string[] {
  return normalizeText(query)
    .split(/\s+/)
    .map((t) => t.replace(/^#+/, ''))
    .filter(Boolean)
}

/** 제목·내용·태그·꿈 신호에 모든 낱말이 들어 있으면 true */
export function matchesTerms(dream: DreamEntry, terms: readonly string[]): boolean {
  if (terms.length === 0) return true
  const haystack = normalizeText([dream.title, dream.content, ...dream.tags, ...dream.dreamSigns].join('\n'))
  return terms.every((t) => haystack.includes(t))
}

/* ------------------------------ 추천 목록 ------------------------------ */

/** 문자열만 남기고, 공백 제거 · 길이 제한 · 중복 제거 */
export function cleanLabels(items: readonly unknown[], maxLen: number, maxItems = Infinity): string[] {
  const out: string[] = []
  for (const item of items) {
    if (out.length >= maxItems) break
    if (typeof item !== 'string') continue
    const s = item.trim().slice(0, maxLen).trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/** 안내 콘텐츠의 꿈 신호 예시를 분류별로 번갈아 가며 모읍니다. */
function exampleSigns(): string[] {
  const lists: string[][] = []
  for (const category of Array.isArray(DREAM_SIGN_CATEGORIES) ? DREAM_SIGN_CATEGORIES : []) {
    const examples: unknown = category?.examples
    if (!Array.isArray(examples)) continue
    // 너무 긴 예시는 잘린 채로 추천하지 않도록 건너뜁니다.
    lists.push(
      examples.filter((e): e is string => typeof e === 'string' && e.trim().length > 0 && e.trim().length <= SIGN_MAX_LEN),
    )
  }
  const longest = lists.reduce((max, list) => Math.max(max, list.length), 0)
  const out: string[] = []
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const value = list[i]
      if (value !== undefined) out.push(value)
    }
  }
  return out
}

/** 꿈 신호 추천: 내 꿈 신호 → 이전 기록에서 자주 쓴 신호 → 안내 예시 */
export function signSuggestions(mySigns: readonly string[], dreams: readonly DreamEntry[]): string[] {
  const frequent = countByLabel(
    dreams.map((d) => d.dreamSigns),
    12,
  ).map((c) => c.label)
  return cleanLabels([...mySigns, ...frequent, ...exampleSigns()], SIGN_MAX_LEN)
}

/** 태그 추천: 이전 기록에서 자주 쓴 태그 */
export function tagSuggestions(dreams: readonly DreamEntry[]): string[] {
  const frequent = countByLabel(
    dreams.map((d) => d.tags),
    12,
  ).map((c) => c.label)
  return cleanLabels(frequent, TAG_MAX_LEN)
}

/** 태그 입력값 정리: 쉼표로 나누고, 앞의 # 제거, 저장 길이에 맞춤, 중복 제거 */
export function normalizeTags(tags: readonly string[]): string[] {
  return cleanLabels(
    tags.flatMap((t) => t.split(',')).map((t) => t.trim().replace(/^#+/, '')),
    TAG_MAX_LEN,
    TAGS_MAX,
  )
}

/* ------------------------------ 폼 ------------------------------ */

export function orderTechniques(list: readonly unknown[]): TechniqueKey[] {
  return TECHNIQUE_KEYS.filter((k) => list.includes(k))
}

export function isMood(v: unknown): v is Mood {
  return typeof v === 'string' && (MOODS as readonly string[]).includes(v)
}

/**
 * 새 기록의 기본 기법: 가장 최근에 끝난 수면 세션이 18시간 이내면 그 세션의 기법,
 * 아니면 진행 중인 세션의 기법, 둘 다 없으면 빈 목록.
 */
export function defaultTechniques(
  data: Pick<AppData, 'sessions' | 'activeSession'>,
  now: number = Date.now(),
): TechniqueKey[] {
  let latest: SleepSession | null = null
  let latestEnd = -Infinity
  for (const session of data.sessions) {
    if (session.endedAt === null) continue
    if (session.endedAt > latestEnd) {
      latest = session
      latestEnd = session.endedAt
    }
  }
  if (latest && now - latestEnd <= 18 * HOUR_MS) return orderTechniques(latest.techniques)
  if (data.activeSession) return orderTechniques(data.activeSession.techniques)
  return []
}

/** 새 기록의 기본값 */
export function newDreamDefaults(data: Pick<AppData, 'sessions' | 'activeSession'>, now: number = Date.now()): DreamForm {
  return {
    date: todayKey(),
    title: '',
    content: '',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: defaultTechniques(data, now),
  }
}

export function formFromDream(dream: DreamEntry): DreamForm {
  return {
    date: dream.date,
    title: dream.title,
    content: dream.content,
    lucid: dream.lucid,
    vividness: dream.vividness,
    mood: dream.mood,
    tags: [...dream.tags],
    dreamSigns: [...dream.dreamSigns],
    techniques: orderTechniques(dream.techniques),
  }
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

export function formsEqual(a: DreamForm, b: DreamForm): boolean {
  return (
    a.date === b.date &&
    a.title === b.title &&
    a.content === b.content &&
    a.lucid === b.lucid &&
    a.vividness === b.vividness &&
    a.mood === b.mood &&
    sameList(a.tags, b.tags) &&
    sameList(a.dreamSigns, b.dreamSigns) &&
    sameList(a.techniques, b.techniques)
  )
}

/**
 * 유효한 날짜 키이고 max(기본: 오늘) 이전이면 그대로, 아니면 오늘.
 * 날짜 입력을 지웠거나 입력 도중의 값이 들어와도 항상 올바른 날짜 키를 돌려줍니다.
 */
export function effectiveDate(raw: unknown, today: string = todayKey(), max: string = today): string {
  return isDateKey(raw) && raw <= max ? raw : today
}

/** 폼 → 저장 입력값 (date 는 이미 확인된 날짜 키) */
export function toDreamInput(form: DreamForm, date: string): DreamInput {
  return {
    date,
    title: form.title.trim().slice(0, TITLE_MAX),
    content: form.content.slice(0, CONTENT_MAX),
    lucid: form.lucid,
    vividness: Math.min(5, Math.max(1, Math.round(form.vividness))),
    mood: isMood(form.mood) ? form.mood : 'neutral',
    tags: normalizeTags(form.tags),
    dreamSigns: cleanLabels(form.dreamSigns, SIGN_MAX_LEN, SIGNS_MAX),
    techniques: orderTechniques(form.techniques),
  }
}

/**
 * 내 꿈 신호 목록에 새 신호를 합칩니다 (중복 없이, 최대 30개 — 넘치면 오래된 것부터 뺍니다).
 * 추가할 것이 없으면 null.
 */
export function mergeSigns(current: readonly string[], added: readonly string[]): string[] | null {
  const fresh = cleanLabels(added, SIGN_MAX_LEN).filter((s) => !current.includes(s))
  if (fresh.length === 0) return null
  return [...current, ...fresh].slice(-MY_SIGNS_MAX)
}

/* ------------------------------ 화면 이동 ------------------------------ */

/**
 * 기록 상세 화면 주소. 가져온 백업의 id 에 '/', '?', '#', '%' 같은 문자가 섞여 있어도
 * 주소가 깨지지 않도록 id 를 인코딩합니다 (useParams 가 다시 풀어 줍니다).
 */
export function dreamPath(id: string): string {
  return `/journal/${encodeURIComponent(id)}`
}

/** 기록 수정 화면 주소 */
export function dreamEditPath(id: string): string {
  return `${dreamPath(id)}/edit`
}

/** 상세 화면에서 수정 화면으로 넘어갈 때 넘기는 라우터 state (저장 후 '뒤로'로 돌아가기 위함) */
export const FROM_DETAIL_STATE = { fromDetail: true } as const

export function cameFromDetail(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { fromDetail?: unknown }).fromDetail === true
}

/**
 * 수면 모드/WBTB 화면에서 '꿈 메모하기' 로 들어온 경우의 라우터 state.
 * 저장한 뒤 상세 화면 대신 원래 화면으로 돌아갑니다. (밤중에 흐름이 끊기지 않게)
 */
export function shouldReturnAfterSave(state: unknown): boolean {
  return (
    typeof state === 'object' && state !== null && (state as { returnAfterSave?: unknown }).returnAfterSave === true
  )
}

/** 목록에서 꿈을 눌러 상세로 들어갈 때 넘기는 라우터 state */
export const FROM_LIST_STATE = { fromList: true } as const

export function cameFromList(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { fromList?: unknown }).fromList === true
}

/**
 * 목록에서 열어 본 꿈의 상세에서 목록으로 돌아갈 때 쓰는 이동 옵션.
 * 목록이 보던 검색어·필터·스크롤 위치를 되살리게 합니다.
 * (홈·아침 화면 등 다른 곳에서 들어온 상세라면 쓰지 않아요. 그때 목록은 처음 상태로 엽니다)
 */
export const BACK_TO_LIST = { replace: true, state: { restoreList: true } } as const

export function shouldRestoreList(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { restoreList?: unknown }).restoreList === true
}

/** 꿈 달력 화면 주소 */
export const CALENDAR_PATH = '/journal/calendar'

/**
 * 꿈(또는 새 기록 화면)을 연 화면이 기록(history) 한 칸 뒤에 그대로 남아 있을 때 넘기는 라우터 state.
 * 상세의 '뒤로'·삭제가 목록으로 바꿔 넣지 않고, 기록을 한 칸 되돌려 보던 화면으로 돌아갑니다. (꿈 달력, 꿈 신호 찾기)
 *
 * 이 표시는 두 경우에만 붙입니다. 그래서 표시가 있으면 한 칸 뒤는 언제나 그 화면이에요.
 *  - 연 화면이 꿈(또는 새 기록 화면)을 기록에 새로 쌓을 때
 *  - 그렇게 연 새 기록을 저장하고, 그 자리를 상세로 바꿔 넣을 때 (returnStateAfterSave)
 */
export interface ReturnByHistoryState {
  returnByHistory: true
  /** 연 화면의 주소. 되돌아갈 기록이 없을 때(주소를 직접 연 경우)에만 대신 그리로 갑니다. */
  opener: string
}

export function returnByHistoryState(opener: string): ReturnByHistoryState {
  return { returnByHistory: true, opener }
}

export function returnsByHistory(state: unknown): boolean {
  return (
    typeof state === 'object' && state !== null && (state as { returnByHistory?: unknown }).returnByHistory === true
  )
}

/** 되돌아갈 기록이 없을 때 대신 갈 화면. 앱 안의 경로가 적혀 있지 않으면 꿈 일기 목록입니다. */
export function returnFallbackPath(state: unknown): string {
  const opener = typeof state === 'object' && state !== null ? (state as { opener?: unknown }).opener : undefined
  return typeof opener === 'string' && /^\/(?!\/)/.test(opener) ? opener : '/journal'
}

/**
 * 새 기록을 저장한 뒤 그 자리에 바꿔 넣는 상세 화면으로 넘길 state.
 * 연 화면이 한 칸 뒤에 남아 있다는 표시만 이어 주고, 그 밖의 값(고른 날짜 등)은 넘기지 않습니다.
 */
export function returnStateAfterSave(state: unknown): ReturnByHistoryState | undefined {
  return returnsByHistory(state) ? returnByHistoryState(returnFallbackPath(state)) : undefined
}

/** 꿈 달력에서 고른 날짜로 새 기록을 시작할 때 넘기는 state */
export function newDreamState(date: string): ReturnByHistoryState & { date: string } {
  return { date, ...returnByHistoryState(CALENDAR_PATH) }
}

/**
 * 사용자가 고른 날짜가 아니라, 새 기록의 기본 날짜로 써 달라고 넘기는 state.
 * 홈과 2주 프로그램의 '꿈 기록하기' 가 자정 ~ 새벽 4시에 앱의 '오늘'(새벽 4시에 바뀌는 하루, 곧 전날) 날짜로 새 기록을 열 때 씁니다.
 * 기록 화면은 이 날짜를 빈 폼에만 쓰고, 쓰다 만 기록은 제 날짜 그대로 불러와요. (꿈 달력의 newDreamState 와 달리 날짜를 맞추지 않아요)
 */
export function defaultDateState(date: string): { date: string; dateIsDefault: true } {
  return { date, dateIsDefault: true }
}

/** 넘어온 날짜(requestedDate)가 사용자가 고른 날짜가 아니라 기본 날짜인지 (defaultDateState) */
export function isDefaultDate(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { dateIsDefault?: unknown }).dateIsDefault === true
}

/** 새 기록의 날짜로 써 달라고 넘어온 값. 올바른 날짜 키이고 오늘이거나 지난 날일 때만 받아들입니다. */
export function requestedDate(state: unknown, today: string = todayKey()): string | null {
  const date = typeof state === 'object' && state !== null ? (state as { date?: unknown }).date : undefined
  return isDateKey(date) && date <= today ? date : null
}

/** 검색어로 넘겨받는 낱말의 최대 길이 */
const SEARCH_STATE_MAX = 50

/** 통계의 '자주 나오는 낱말' 에서 목록으로 넘어갈 때 넘기는 state: 그 낱말로 검색한 채 엽니다. */
export function searchState(word: string): { search: string } {
  return { search: word }
}

/** 목록을 열 때 미리 넣어 달라고 넘어온 검색어. 없거나 빈 글이면 null */
export function initialSearch(state: unknown): string | null {
  const search = typeof state === 'object' && state !== null ? (state as { search?: unknown }).search : undefined
  if (typeof search !== 'string') return null
  const word = search.trim().slice(0, SEARCH_STATE_MAX).trim()
  return word === '' ? null : word
}
