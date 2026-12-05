/** 날짜/시간 유틸. 모든 날짜 키는 기기 로컬 시간대 기준입니다. */

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** 로컬 날짜 키 'YYYY-MM-DD' */
export function toDateKey(d: Date | number): string {
  const date = typeof d === 'number' ? new Date(d) : d
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function todayKey(): string {
  return toDateKey(new Date())
}

export function isDateKey(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = fromDateKey(s)
  return !Number.isNaN(d.getTime()) && toDateKey(d) === s
}

/** 날짜 키 → 해당 날짜의 로컬 자정 Date */
export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0)
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d.getTime())
  r.setDate(r.getDate() + n)
  return r
}

export function startOfDay(d: Date | number): Date {
  const r = new Date(typeof d === 'number' ? d : d.getTime())
  r.setHours(0, 0, 0, 0)
  return r
}

/* ------------------------------ 앱의 '오늘' (활동일) ------------------------------ */

/**
 * 앱의 '오늘' 이 바뀌는 시각(시). 자정을 넘겨 잠드는 사람이 잠들기 전에 한 일이 그날 몫으로 남도록 새벽 4시에 하루를 넘깁니다.
 * 홈과 훈련 탭의 '오늘' 횟수·루틴, 현실 확인 완료 화면, 통계 화면의 '오늘 현실 확인', 2주 프로그램이 이 경계를 함께 써요.
 * 꿈의 날짜, 연속 기록과 그 밖의 통계, 달력, 알림은 이 경계를 쓰지 않고 달력 날짜 그대로예요.
 */
export const DAY_START_HOUR = 4

/**
 * at 이 속한 활동일 'YYYY-MM-DD' (새벽 4시 전이면 전날).
 * 4시간을 밀리초로 빼지 않고 시계의 '시' 와 달력으로 계산해서, 서머타임이 바뀌는 날에도 경계가 정확히 새벽 4시예요.
 */
export function activityDayKey(at: number): string {
  const d = new Date(at)
  return toDateKey(d.getHours() < DAY_START_HOUR ? addDays(d, -1) : d)
}

/** 활동일 하루가 시작하는 시각(그날 새벽 4시, ms). 다음 날의 시작이 곧 이 날의 끝이에요. */
export function activityDayStart(dateKey: string): number {
  const d = fromDateKey(dateKey)
  d.setHours(DAY_START_HOUR, 0, 0, 0)
  return d.getTime()
}

/** 활동일 하루의 구간 [그날 새벽 4시, 다음 날 새벽 4시) (ms) */
export function activityDayRange(dateKey: string): { start: number; end: number } {
  return { start: activityDayStart(dateKey), end: activityDayStart(toDateKey(addDays(fromDateKey(dateKey), 1))) }
}

export function isHHMM(s: unknown): s is string {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
}

/** 'HH:MM' → 자정부터의 분. 형식이 틀리면 fallback */
export function minutesOfDay(hhmm: string, fallback = 0): number {
  if (!isHHMM(hhmm)) return fallback
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** 특정 날짜의 'HH:MM' 시각 Date */
export function atTime(day: Date, hhmm: string): Date {
  const mins = minutesOfDay(hhmm)
  const r = startOfDay(day)
  r.setHours(Math.floor(mins / 60), mins % 60, 0, 0)
  return r
}

/** '오전 7:30' */
export function formatTime(ts: number | Date): string {
  const d = typeof ts === 'number' ? new Date(ts) : ts
  const h = d.getHours()
  const m = d.getMinutes()
  const ampm = h < 12 ? '오전' : '오후'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${ampm} ${h12}:${pad2(m)}`
}

/** 'HH:MM' → '오전 7:30' */
export function formatHHMM(hhmm: string): string {
  const mins = minutesOfDay(hhmm)
  const d = new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60)
  return formatTime(d)
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

/** '12월 4일 (금)' — 날짜 키 또는 타임스탬프 */
export function formatDate(v: string | number | Date, withYear = false): string {
  const d = typeof v === 'string' ? fromDateKey(v) : typeof v === 'number' ? new Date(v) : v
  if (Number.isNaN(d.getTime())) return ''
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`
  return withYear ? `${d.getFullYear()}년 ${base}` : base
}

/** 오늘/어제/날짜. today 에 날짜 키를 주면 그 날을 '오늘' 로 봅니다 (기본은 달력의 오늘). */
export function formatRelativeDate(key: string, today: string = todayKey()): string {
  const base = fromDateKey(today)
  const d = fromDateKey(key)
  const diff = Math.round((base.getTime() - d.getTime()) / 86400000)
  if (diff === 0) return '오늘'
  if (diff === 1) return '어제'
  return formatDate(key, d.getFullYear() !== base.getFullYear())
}

/** 분 → '5시간 30분' */
export function formatDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m}분`
  if (m === 0) return `${h}시간`
  return `${h}시간 ${m}분`
}

/** 초 → 'm:ss' */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`
}

/** 두 날짜 키 사이의 일수 (b - a) */
export function daysBetween(a: string, b: string): number {
  return Math.round((fromDateKey(b).getTime() - fromDateKey(a).getTime()) / 86400000)
}
