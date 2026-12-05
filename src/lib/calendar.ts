/**
 * 꿈 달력 · 기록 히트맵 · 낱말 구름 계산 (순수 함수).
 * 날짜를 옮길 때 24시간(ms)을 더하지 않고 달력 필드(연·월·일)로만 계산합니다.
 * (서머타임이 바뀌는 날에는 하루가 23시간이나 25시간이라서, ms 로 세면 날짜가 겹치거나 건너뛰어요)
 */
import { fromDateKey, isDateKey, pad2, toDateKey } from './dates'

/** 'YYYY-MM' */
export type MonthKey = string

export interface DayStat {
  /** 그날 기록한 꿈 수 */
  count: number
  /** 그중 자각몽 수 */
  lucid: number
}

export const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토'] as const
export const WEEKDAY_LONG = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'] as const

export function isMonthKey(v: unknown): v is MonthKey {
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
}

export function monthKeyOf(dateKey: string): MonthKey {
  return dateKey.slice(0, 7)
}

function parts(month: MonthKey): [number, number] {
  const [y, m] = month.split('-').map(Number)
  return [y, m]
}

/** n 달 뒤(음수면 앞)의 달. 연도를 넘어갑니다. */
export function addMonths(month: MonthKey, n: number): MonthKey {
  const [y, m] = parts(month)
  const index = y * 12 + (m - 1) + n
  return `${Math.floor(index / 12)}-${pad2((((index % 12) + 12) % 12) + 1)}`
}

export function daysInMonth(month: MonthKey): number {
  const [y, m] = parts(month)
  return new Date(y, m, 0).getDate()
}

/**
 * 한 달을 주 단위(일요일 시작)로 나눈 표. 그 달에 속하지 않는 칸은 null.
 * 줄 수는 4(일요일에 시작하는 28일짜리 2월) ~ 6.
 */
export function monthMatrix(month: MonthKey): Array<Array<string | null>> {
  const [y, m] = parts(month)
  const lead = new Date(y, m - 1, 1).getDay()
  const total = daysInMonth(month)
  const rows: Array<Array<string | null>> = []
  for (let cell = 0; cell < lead + total; cell++) {
    if (cell % 7 === 0) rows.push([null, null, null, null, null, null, null])
    if (cell >= lead) rows[rows.length - 1][cell % 7] = `${month}-${pad2(cell - lead + 1)}`
  }
  return rows
}

/** 날짜별 꿈 수. 날짜 키가 올바르지 않은 기록은 세지 않습니다. */
export function dayStats(dreams: ReadonlyArray<{ date: string; lucid: boolean }>): Map<string, DayStat> {
  const map = new Map<string, DayStat>()
  for (const d of dreams) {
    if (!isDateKey(d.date)) continue
    const stat = map.get(d.date) ?? { count: 0, lucid: 0 }
    stat.count++
    if (d.lucid) stat.lucid++
    map.set(d.date, stat)
  }
  return map
}

/**
 * 넘겨 볼 수 있는 달의 범위. 가장 오래된 꿈의 달(없으면 이번 달) ~ 이번 달.
 * 오늘보다 뒤 날짜로 저장된 꿈(시간대 이동, 가져온 백업)이 있으면 그 달까지 넓혀서 볼 수 없는 기록이 생기지 않게 합니다.
 */
export function monthBounds(stats: ReadonlyMap<string, DayStat>, today: string): { min: MonthKey; max: MonthKey } {
  const current = monthKeyOf(today)
  let min = current
  let max = current
  for (const key of stats.keys()) {
    const month = monthKeyOf(key)
    if (month < min) min = month
    if (month > max) max = month
  }
  return { min, max }
}

/** 범위 안의 달로 맞춥니다. month 가 달 키가 아니면 fallback(그것도 아니면 범위의 끝)에서 시작해요. */
export function clampMonth(month: unknown, bounds: { min: MonthKey; max: MonthKey }, fallback: MonthKey): MonthKey {
  const wanted = isMonthKey(month) ? month : isMonthKey(fallback) ? fallback : bounds.max
  return wanted < bounds.min ? bounds.min : wanted > bounds.max ? bounds.max : wanted
}

export interface MonthSummary {
  /** 그 달에 기록한 꿈 수 */
  dreams: number
  /** 그중 자각몽 수 */
  lucid: number
  /** 꿈을 하나라도 기록한 날 수 */
  days: number
}

export function monthSummary(stats: ReadonlyMap<string, DayStat>, month: MonthKey): MonthSummary {
  const out: MonthSummary = { dreams: 0, lucid: 0, days: 0 }
  for (const [key, stat] of stats) {
    if (monthKeyOf(key) !== month || stat.count <= 0) continue
    out.dreams += stat.count
    out.lucid += stat.lucid
    out.days++
  }
  return out
}

/** '2026년 12월' */
export function formatMonth(month: MonthKey): string {
  const [y, m] = parts(month)
  return `${y}년 ${m}월`
}

/** 오늘이거나 지난 날, 또는 (드물게) 꿈이 기록된 앞날이면 누를 수 있습니다. */
export function isDayEnabled(key: string, today: string, stat: DayStat | undefined): boolean {
  return key <= today || (stat !== undefined && stat.count > 0)
}

/** 화면 낭독기용 이름: '12월 5일 토요일, 오늘, 꿈 2편, 자각몽 1회' */
export function dayLabel(key: string, stat: DayStat | undefined, today: string): string {
  const d = fromDateKey(key)
  const out = [`${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAY_LONG[d.getDay()]}`]
  if (key === today) out.push('오늘')
  if (!stat || stat.count === 0) {
    // 아직 오지 않은 날은 누를 수 없으므로 '기록 없음' 을 붙이지 않습니다.
    if (key <= today) out.push('기록 없음')
  } else {
    out.push(`꿈 ${stat.count}편`)
    if (stat.lucid > 0) out.push(`자각몽 ${stat.lucid}회`)
  }
  return out.join(', ')
}

/* ------------------------------ 히트맵 ------------------------------ */

/**
 * 최근 weeks 주를 주(열) 단위로 돌려줍니다. 오래된 주 → 이번 주, 각 주는 일요일 → 토요일의 날짜 키 7개.
 * 마지막 열은 오늘이 들어 있는 주라서 오늘보다 뒤 날짜가 최대 6개 들어 있습니다.
 */
export function heatmapWeeks(today: string, weeks = 26): string[][] {
  const t = fromDateKey(today)
  const y = t.getFullYear()
  const m = t.getMonth()
  // 이번 주 일요일의 '일'. 0 이하가 되어도 Date 가 앞 달로 넘겨 줍니다.
  const sunday = t.getDate() - t.getDay()
  const out: string[][] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const column: string[] = []
    // 정오를 기준으로 삼아, 자정이 없는 날(서머타임이 자정에 바뀌는 시간대)에도 날짜가 밀리지 않게 합니다.
    for (let dow = 0; dow < 7; dow++) column.push(toDateKey(new Date(y, m, sunday - 7 * w + dow, 12)))
    out.push(column)
  }
  return out
}

/** 색 단계: 0 = 없음, 1 = 1편, 2 = 2편, 3 = 3편 이상 */
export function heatLevel(count: number): 0 | 1 | 2 | 3 {
  if (!Number.isFinite(count) || count < 1) return 0
  return count >= 3 ? 3 : count >= 2 ? 2 : 1
}

/**
 * 열마다 위에 적을 달 이름('12월'). 그 열에 1일이 들어 있으면 적습니다.
 * 글자가 겹치거나 카드 밖으로 나가지 않도록, 첫 열은 다음 이름과 4열 이상 떨어져 있을 때만 적고
 * 마지막 두 열에서 시작하는 달은 적지 않습니다. (맨 오른쪽이 이번 주라는 안내가 따로 있어요)
 */
export function heatmapMonthLabels(weeks: readonly string[][]): Array<string | null> {
  const name = (key: string): string => `${Number(key.slice(5, 7))}월`
  const labels: Array<string | null> = weeks.map((column, i) => {
    if (i === 0 || i > weeks.length - 3) return null
    const first = column.find((key) => key.endsWith('-01'))
    return first ? name(first) : null
  })
  const next = labels.findIndex((l) => l !== null)
  // 첫 열에 1일이 들어 있으면 그 달을, 없으면 첫 열이 속한 달을 적어요.
  // (1일이 든 첫 열에 앞 달 이름을 적으면, 그 달 이름은 어디에도 나오지 않아요)
  if (weeks.length > 0 && (next === -1 || next >= 4)) {
    labels[0] = name(weeks[0].find((key) => key.endsWith('-01')) ?? weeks[0][0])
  }
  return labels
}

export interface HeatmapSummary {
  /** 기간에 들어 있는 날 수 (첫 열의 일요일부터 오늘까지) */
  totalDays: number
  /** 꿈을 기록한 날 수 */
  days: number
  /** 자각몽을 기록한 날 수 */
  lucidDays: number
  /** 기간에 기록한 꿈 수 */
  dreams: number
}

/** 히트맵에 그린 기간의 합계. 오늘보다 뒤 날짜는 세지 않습니다. */
export function heatmapSummary(
  weeks: readonly string[][],
  stats: ReadonlyMap<string, DayStat>,
  today: string,
): HeatmapSummary {
  const out: HeatmapSummary = { totalDays: 0, days: 0, lucidDays: 0, dreams: 0 }
  for (const column of weeks) {
    for (const key of column) {
      if (key > today) continue
      out.totalDays++
      const stat = stats.get(key)
      if (!stat || stat.count === 0) continue
      out.days++
      out.dreams += stat.count
      if (stat.lucid > 0) out.lucidDays++
    }
  }
  return out
}

/* ------------------------------ 낱말 구름 ------------------------------ */

/**
 * 글자 크기 단계 1(가장 작음) ~ 5. 횟수의 로그 비율로 나눕니다. 모두 같은 횟수면 가운데(3).
 * 가장 많은 횟수가 가장 적은 횟수의 4배가 안 되면 크기 차이도 그만큼만 둡니다.
 * (2편과 3편처럼 한 편 차이가 가장 작은 글자와 가장 큰 글자로 벌어지지 않게요)
 */
export function cloudStep(count: number, min: number, max: number): 1 | 2 | 3 | 4 | 5 {
  if (!(max > min) || !(min > 0)) return 3
  const t = (Math.log(Math.min(Math.max(count, min), max)) - Math.log(min)) / Math.log(Math.max(max / min, 4))
  if (!Number.isFinite(t)) return 3
  return (1 + Math.round(t * 4)) as 1 | 2 | 3 | 4 | 5
}
