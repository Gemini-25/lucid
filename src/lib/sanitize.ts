/**
 * 저장소/백업에서 읽은 임의의 값을 안전한 AppData 로 정리합니다.
 * 어떤 입력이 들어와도 예외를 던지지 않고 유효한 값만 남깁니다.
 */
import { isDateKey, isHHMM, minutesOfDay, toDateKey } from './dates'
import {
  DEFAULT_PLAN,
  DEFAULT_SETTINGS,
  IGNORED_SIGNS_MAX,
  LIMITS,
  MOODS,
  MY_SIGNS_MAX,
  SEEN_SIGN_CANDIDATES_MAX,
  SIGN_MAX_LEN,
  TECHNIQUE_KEYS,
  type AppData,
  type CueVolume,
  type DreamEntry,
  type Mood,
  type PracticeLog,
  type PracticeType,
  type ProgramRcTarget,
  type ProgramState,
  type Settings,
  type SleepPlan,
  type SleepSession,
  type TechniqueKey,
} from './types'

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(num(v, fallback))
  return Math.min(max, Math.max(min, n))
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function str(v: unknown, maxLen: number, fallback = ''): string {
  return typeof v === 'string' ? v.slice(0, maxLen) : fallback
}

/** 문자열 배열: 공백 제거, 빈 값/중복 제거, 길이 제한 */
export function cleanList(v: unknown, maxItems = 30, maxLen = 30): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const item of v) {
    if (typeof item !== 'string') continue
    const s = item.trim().slice(0, maxLen)
    if (s && !out.includes(s)) out.push(s)
    if (out.length >= maxItems) break
  }
  return out
}

function ts(v: unknown, fallback: number): number {
  const n = num(v, fallback)
  return n > 0 && n < 8.64e15 ? Math.floor(n) : fallback
}

function nullableTs(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const n = ts(v, -1)
  return n > 0 ? n : null
}

function techniques(v: unknown): TechniqueKey[] {
  if (!Array.isArray(v)) return []
  return TECHNIQUE_KEYS.filter((k) => v.includes(k))
}

const CUE_VOLUMES: readonly CueVolume[] = ['soft', 'medium', 'loud']
const PRACTICE_TYPES: readonly PracticeType[] = ['reality-check', 'mild', 'ssild', 'cue-training']

export function sanitizePlan(raw: unknown): SleepPlan {
  const o = isObj(raw) ? raw : {}
  const d = DEFAULT_PLAN
  return {
    wbtbEnabled: bool(o.wbtbEnabled, d.wbtbEnabled),
    wbtbAfterMinutes: clampInt(
      o.wbtbAfterMinutes,
      LIMITS.wbtbAfterMinutes.min,
      LIMITS.wbtbAfterMinutes.max,
      d.wbtbAfterMinutes,
    ),
    wbtbAwakeMinutes: clampInt(
      o.wbtbAwakeMinutes,
      LIMITS.wbtbAwakeMinutes.min,
      LIMITS.wbtbAwakeMinutes.max,
      d.wbtbAwakeMinutes,
    ),
    cueEnabled: bool(o.cueEnabled, d.cueEnabled),
    cueStartAfterMinutes: clampInt(
      o.cueStartAfterMinutes,
      LIMITS.cueStartAfterMinutes.min,
      LIMITS.cueStartAfterMinutes.max,
      d.cueStartAfterMinutes,
    ),
    cueIntervalMinutes: clampInt(
      o.cueIntervalMinutes,
      LIMITS.cueIntervalMinutes.min,
      LIMITS.cueIntervalMinutes.max,
      d.cueIntervalMinutes,
    ),
    cueCount: clampInt(o.cueCount, LIMITS.cueCount.min, LIMITS.cueCount.max, d.cueCount),
    cueVolume: CUE_VOLUMES.includes(o.cueVolume as CueVolume) ? (o.cueVolume as CueVolume) : d.cueVolume,
  }
}

/** 프로그램 상태. 시작 날짜가 올바르지 않으면 '진행 중인 프로그램 없음'(null) 으로 봅니다. */
export function sanitizeProgram(raw: unknown): ProgramState | null {
  if (!isObj(raw) || !isDateKey(raw.startDate)) return null
  return {
    startDate: raw.startDate,
    manualDone: cleanList(raw.manualDone, 60, 40),
    rcTargets: sanitizeRcTargets(raw.rcTargets),
  }
}

/** 날짜순으로 정렬하고, 같은 날짜는 나중 것만 남깁니다. (예전 데이터에는 없으므로 빈 목록) */
function sanitizeRcTargets(raw: unknown): ProgramRcTarget[] {
  if (!Array.isArray(raw)) return []
  const byDate = new Map<string, number>()
  for (const item of raw) {
    if (!isObj(item) || !isDateKey(item.from)) continue
    const target = clampInt(item.target, LIMITS.rcPerDay.min, LIMITS.rcPerDay.max, NaN)
    if (!Number.isFinite(target)) continue
    byDate.delete(item.from)
    byDate.set(item.from, target)
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(-60)
    .map(([from, target]) => ({ from, target }))
}

/** 오래된 것부터 버리는 목록: 넘치면 뒤쪽(최근)을 남깁니다. */
function cleanRecentList(v: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return []
  return cleanList([...v].reverse(), maxItems, maxLen).reverse()
}

export function sanitizeSettings(raw: unknown): Settings {
  const o = isObj(raw) ? raw : {}
  const d = DEFAULT_SETTINGS
  // 알림 시간대는 설정 화면과 같은 규칙(끝이 시작보다 1시간 이상 뒤)만 받아들입니다.
  let rcStart = isHHMM(o.rcStart) ? o.rcStart : d.rcStart
  let rcEnd = isHHMM(o.rcEnd) ? o.rcEnd : d.rcEnd
  if (minutesOfDay(rcEnd) - minutesOfDay(rcStart) < 60) {
    rcStart = d.rcStart
    rcEnd = d.rcEnd
  }
  return {
    onboarded: bool(o.onboarded, d.onboarded),
    rcEnabled: bool(o.rcEnabled, d.rcEnabled),
    rcPerDay: clampInt(o.rcPerDay, LIMITS.rcPerDay.min, LIMITS.rcPerDay.max, d.rcPerDay),
    rcStart,
    rcEnd,
    morningEnabled: bool(o.morningEnabled, d.morningEnabled),
    morningTime: isHHMM(o.morningTime) ? o.morningTime : d.morningTime,
    plan: sanitizePlan(o.plan),
    haptics: bool(o.haptics, d.haptics),
    voiceGuide: bool(o.voiceGuide, d.voiceGuide),
    mildPhrase: str(o.mildPhrase, 120).trim(),
    mySigns: cleanList(o.mySigns, MY_SIGNS_MAX, SIGN_MAX_LEN),
    program: sanitizeProgram(o.program),
    // 오래된 것부터 버리도록, 새로 넣을 때는 뒤에 붙이고 넘치면 앞을 자릅니다 (store 의 액션 참고).
    ignoredSigns: cleanRecentList(o.ignoredSigns, IGNORED_SIGNS_MAX, SIGN_MAX_LEN),
    seenSignCandidates: cleanRecentList(o.seenSignCandidates, SEEN_SIGN_CANDIDATES_MAX, SIGN_MAX_LEN),
  }
}

export function sanitizeDream(raw: unknown): DreamEntry | null {
  if (!isObj(raw)) return null
  const id = str(raw.id, 64)
  if (!id) return null
  const now = Date.now()
  const createdAt = ts(raw.createdAt, now)
  const title = str(raw.title, 80).trim()
  const content = str(raw.content, 20000)
  if (!title && !content.trim()) return null
  return {
    id,
    date: isDateKey(raw.date) ? raw.date : toDateKey(createdAt),
    createdAt,
    updatedAt: ts(raw.updatedAt, createdAt),
    title,
    content,
    lucid: bool(raw.lucid, false),
    vividness: clampInt(raw.vividness, 1, 5, 3),
    mood: MOODS.includes(raw.mood as Mood) ? (raw.mood as Mood) : 'neutral',
    tags: cleanList(raw.tags, 20, 20),
    dreamSigns: cleanList(raw.dreamSigns, 20, 30),
    techniques: techniques(raw.techniques),
  }
}

export function sanitizePractice(raw: unknown): PracticeLog | null {
  if (!isObj(raw)) return null
  const id = str(raw.id, 64)
  const at = ts(raw.at, -1)
  if (!id || at < 0) return null
  if (!PRACTICE_TYPES.includes(raw.type as PracticeType)) return null
  const note = str(raw.note, 200)
  const log: PracticeLog = {
    id,
    at,
    type: raw.type as PracticeType,
    durationSec: clampInt(raw.durationSec, 0, 24 * 3600, 0),
  }
  if (note) log.note = note
  return log
}

export function sanitizeSession(raw: unknown): SleepSession | null {
  if (!isObj(raw)) return null
  const id = str(raw.id, 64)
  const startedAt = ts(raw.startedAt, -1)
  if (!id || startedAt < 0) return null
  const cueTimes = Array.isArray(raw.cueTimes)
    ? raw.cueTimes
        .map((t) => ts(t, -1))
        .filter((t) => t > 0)
        .slice(0, 50)
    : []
  return {
    id,
    startedAt,
    endedAt: nullableTs(raw.endedAt),
    plan: sanitizePlan(raw.plan),
    wbtbAt: nullableTs(raw.wbtbAt),
    cueTimes,
    wbtbWokeAt: nullableTs(raw.wbtbWokeAt),
    backToSleepAt: nullableTs(raw.backToSleepAt),
    techniques: techniques(raw.techniques),
  }
}

function list<T>(raw: unknown, fn: (v: unknown) => T | null, max: number): T[] {
  if (!Array.isArray(raw)) return []
  const out: T[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const v = fn(item)
    if (!v) continue
    const id = (v as { id?: string }).id
    if (id) {
      if (seen.has(id)) continue
      seen.add(id)
    }
    out.push(v)
    if (out.length >= max) break
  }
  return out
}

/** 보관 한도. 한도를 넘으면 가장 오래된 것부터 버립니다. */
export const DREAMS_MAX = 20000
export const PRACTICE_MAX = 20000
export const SESSIONS_MAX = 2000

export function defaultData(): AppData {
  return {
    version: 1,
    settings: sanitizeSettings(undefined),
    dreams: [],
    practice: [],
    sessions: [],
    activeSession: null,
  }
}

export function sanitizeData(raw: unknown): AppData {
  const o = isObj(raw) ? raw : {}
  const active = sanitizeSession(o.activeSession)
  // 훈련 기록과 수면 기록은 오래된 것 → 새것 순서로 쌓이므로, 한도를 넘으면 뒤쪽(최신)을 남깁니다.
  const practice = list(o.practice, sanitizePractice, Number.POSITIVE_INFINITY).slice(-PRACTICE_MAX)
  const sessions = list(o.sessions, sanitizeSession, Number.POSITIVE_INFINITY)
    .filter((s) => s.endedAt !== null)
    .slice(-SESSIONS_MAX)
  // 세션 종료를 저장하는 도중에 앱이 꺼지면 같은 세션이 '진행 중' 과 '기록' 양쪽에 남을 수 있습니다.
  // 그때는 이미 끝난 것으로 봅니다.
  const activeOk = active !== null && active.endedAt === null && !sessions.some((s) => s.id === active.id)
  return {
    version: 1,
    settings: sanitizeSettings(o.settings),
    // 꿈은 최신순으로 저장되므로 앞쪽(최신)을 남깁니다.
    dreams: list(o.dreams, sanitizeDream, DREAMS_MAX),
    practice,
    sessions,
    activeSession: activeOk ? active : null,
  }
}
