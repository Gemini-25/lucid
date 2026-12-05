/** 통계 계산 (순수 함수) */
import { activityDayRange, addDays, startOfDay, toDateKey, todayKey } from './dates'
import {
  TECHNIQUE_KEYS,
  type AppData,
  type DreamEntry,
  type PracticeLog,
  type PracticeType,
  type TechniqueKey,
} from './types'

export interface CountItem {
  label: string
  count: number
}

export interface TechniqueStat {
  key: TechniqueKey
  /** 이 기법을 표시한 꿈 기록 수 */
  dreams: number
  /** 그중 자각몽 수 */
  lucid: number
  /** 자각몽 비율 0~1 (기록이 없으면 0) */
  rate: number
}

export interface WeekStat {
  /** 주의 시작일(월요일) 날짜 키 */
  weekStart: string
  total: number
  lucid: number
}

export interface Stats {
  totalDreams: number
  lucidDreams: number
  /** 0~1 */
  lucidRate: number
  /** 연속 기록 일수 (오늘 또는 어제까지 이어진 경우) */
  journalStreak: number
  bestJournalStreak: number
  dreamsLast7: number
  dreamsLast30: number
  lucidLast30: number
  avgVividness: number | null
  firstLucidDate: string | null
  lastLucidDate: string | null
  /**
   * 오늘(달력 날짜) 한 현실 확인 횟수.
   * 화면에 보여 주는 '오늘' 횟수(홈·훈련 탭·통계)는 새벽 4시에 바뀌는 하루로 세므로 realityChecksOn(practice, activityDayKey(now)) 를 쓰세요.
   */
  rcToday: number
  /** 최근 7일(오늘 포함) 하루 평균 현실 확인 횟수 */
  rcDailyAvg7: number
  practiceCounts: Record<PracticeType, number>
  topSigns: CountItem[]
  topTags: CountItem[]
  techniqueStats: TechniqueStat[]
  /** 최근 8주 (오래된 주 → 이번 주) */
  weekly: WeekStat[]
  /** 기록된 수면 세션 수 */
  nights: number
}

/** 날짜 키 목록으로 현재/최장 연속 일수를 계산합니다. */
export function journalStreak(dateKeys: string[], today: string = todayKey()): { current: number; best: number } {
  const days = new Set(dateKeys)
  if (days.size === 0) return { current: 0, best: 0 }
  const sorted = [...days].sort()
  let best = 1
  let run = 1
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(`${sorted[i - 1]}T00:00:00`)
    const expected = toDateKey(addDays(prev, 1))
    run = sorted[i] === expected ? run + 1 : 1
    if (run > best) best = run
  }
  const todayDate = new Date(`${today}T00:00:00`)
  let cursor = days.has(today) ? todayDate : addDays(todayDate, -1)
  let current = 0
  while (days.has(toDateKey(cursor))) {
    current++
    cursor = addDays(cursor, -1)
  }
  return { current, best: Math.max(best, current) }
}

export function countByLabel(lists: string[][], limit = 8): CountItem[] {
  const map = new Map<string, number>()
  for (const list of lists) for (const label of list) map.set(label, (map.get(label) ?? 0) + 1)
  return [...map.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'))
    .slice(0, limit)
}

/**
 * 앱의 하루(dayKey 날짜의 새벽 4시 ~ 다음 날 새벽 4시, dates.ts 의 activityDayKey) 동안 한 현실 확인 횟수.
 * '오늘' 횟수는 activityDayKey(now) 를 넘기세요. 홈, 훈련 탭, 현실 확인 완료 화면, 2주 프로그램이 같은 하루로 셉니다.
 */
export function realityChecksOn(practice: readonly PracticeLog[], dayKey: string): number {
  const { start, end } = activityDayRange(dayKey)
  let n = 0
  for (const p of practice) if (p.type === 'reality-check' && p.at >= start && p.at < end) n++
  return n
}

function mondayOf(d: Date): Date {
  const r = startOfDay(d)
  const dow = (r.getDay() + 6) % 7
  return addDays(r, -dow)
}

export function weeklyStats(dreams: DreamEntry[], now: Date = new Date(), weeks = 8): WeekStat[] {
  const thisMonday = mondayOf(now)
  const out: WeekStat[] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const start = addDays(thisMonday, -7 * w)
    const startKey = toDateKey(start)
    const endKey = toDateKey(addDays(start, 6))
    let total = 0
    let lucid = 0
    for (const d of dreams) {
      if (d.date >= startKey && d.date <= endKey) {
        total++
        if (d.lucid) lucid++
      }
    }
    out.push({ weekStart: startKey, total, lucid })
  }
  return out
}

export function computeStats(data: AppData, now: Date = new Date()): Stats {
  const { dreams, practice, sessions } = data
  const today = toDateKey(now)
  const key7 = toDateKey(addDays(startOfDay(now), -6))
  const key30 = toDateKey(addDays(startOfDay(now), -29))

  const lucid = dreams.filter((d) => d.lucid)
  const lucidDates = lucid.map((d) => d.date).sort()
  const streak = journalStreak(
    dreams.map((d) => d.date),
    today,
  )

  const practiceCounts: Record<PracticeType, number> = {
    'reality-check': 0,
    mild: 0,
    ssild: 0,
    'cue-training': 0,
  }
  let rc7 = 0
  let rcToday = 0
  for (const p of practice) {
    practiceCounts[p.type]++
    if (p.type === 'reality-check') {
      const k = toDateKey(p.at)
      if (k >= key7 && k <= today) rc7++
      if (k === today) rcToday++
    }
  }

  const techniqueStats: TechniqueStat[] = TECHNIQUE_KEYS.map((key) => {
    const used = dreams.filter((d) => d.techniques.includes(key))
    const l = used.filter((d) => d.lucid).length
    return { key, dreams: used.length, lucid: l, rate: used.length ? l / used.length : 0 }
  })

  const vivid = dreams.map((d) => d.vividness)
  return {
    totalDreams: dreams.length,
    lucidDreams: lucid.length,
    lucidRate: dreams.length ? lucid.length / dreams.length : 0,
    journalStreak: streak.current,
    bestJournalStreak: streak.best,
    dreamsLast7: dreams.filter((d) => d.date >= key7 && d.date <= today).length,
    dreamsLast30: dreams.filter((d) => d.date >= key30 && d.date <= today).length,
    lucidLast30: lucid.filter((d) => d.date >= key30 && d.date <= today).length,
    avgVividness: vivid.length ? vivid.reduce((a, b) => a + b, 0) / vivid.length : null,
    firstLucidDate: lucidDates[0] ?? null,
    lastLucidDate: lucidDates[lucidDates.length - 1] ?? null,
    rcToday,
    rcDailyAvg7: rc7 / 7,
    practiceCounts,
    topSigns: countByLabel(dreams.map((d) => d.dreamSigns)),
    topTags: countByLabel(dreams.map((d) => d.tags)),
    techniqueStats,
    weekly: weeklyStats(dreams, now),
    nights: sessions.length,
  }
}
