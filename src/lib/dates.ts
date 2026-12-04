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

/** 오늘/어제/날짜 */
export function formatRelativeDate(key: string): string {
  const today = startOfDay(new Date())
  const d = fromDateKey(key)
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000)
  if (diff === 0) return '오늘'
  if (diff === 1) return '어제'
  return formatDate(key, d.getFullYear() !== today.getFullYear())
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
