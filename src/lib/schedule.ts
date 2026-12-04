/**
 * 알림 시각 계산 (순수 함수). 실제 예약은 notifications.ts 가 담당합니다.
 */
import { addDays, atTime, minutesOfDay, startOfDay, toDateKey } from './dates'
import type { Settings, SleepPlan } from './types'

export type Rng = () => number

export const MINUTE = 60_000

/**
 * 현실 확인 알림을 미리 예약해 두는 일수.
 * 알림은 앱이 열릴 때만 다시 채워지므로, 앱을 열지 않고 알림만 보며 지내도 한동안 끊기지 않게 2주 치를 잡아 둡니다.
 * (하루 최대 15개 × 14일 = 210개로, 안드로이드의 앱당 알람 한도 500개 안쪽입니다)
 */
export const RC_DAYS_AHEAD = 14
/** 하루 최대 알림 수 (ID 배정 폭) */
export const RC_MAX_PER_DAY = 20

/**
 * 하루 중 [start, end] 구간을 count 개의 칸으로 나누고 칸마다 무작위 시각을 하나 뽑습니다.
 * 칸의 가장자리 15% 는 피해서 알림이 서로 너무 붙지 않게 합니다.
 * end 가 start 보다 이르거나 같으면 다음 날로 넘어가는 구간으로 봅니다.
 */
export function realityCheckTimesForDay(
  day: Date,
  startHHMM: string,
  endHHMM: string,
  count: number,
  rng: Rng = Math.random,
): Date[] {
  const n = Math.max(0, Math.min(RC_MAX_PER_DAY, Math.floor(count)))
  if (n === 0) return []
  const startMin = minutesOfDay(startHHMM, 9 * 60)
  let endMin = minutesOfDay(endHHMM, 21 * 60)
  if (endMin <= startMin) endMin += 24 * 60
  const slot = (endMin - startMin) / n
  const out: Date[] = []
  for (let i = 0; i < n; i++) {
    const r = Math.min(0.999999, Math.max(0, rng()))
    const offset = startMin + slot * (i + 0.15 + r * 0.7)
    // 벽시계 기준으로 시각을 만듭니다. (서머타임이 바뀌는 날에도 설정한 시간대를 벗어나지 않게)
    const at = startOfDay(day)
    at.setHours(0, Math.round(offset), 0, 0)
    out.push(at)
  }
  return out
}

export interface PlannedNotification {
  id: number
  at: Date
}

export const ID = {
  rcBase: 1000,
  morningBase: 2000,
  /** 예약해 둔 알림이 곧 끝난다는 안내 (하나뿐) */
  refill: 2900,
  wbtbBase: 3000,
  cueBase: 4000,
  test: 9000,
} as const

export const MORNING_DAYS_AHEAD = 14
export const WBTB_RINGS = 3
/**
 * 못 듣고 지나쳤을 때를 위한 다시 울림 간격.
 * 안드로이드 8~11 의 도즈(Doze) 모드에서는 앱당 약 9분에 한 번만 알람이 허용되어,
 * 그 기기들에서는 두 번째·세 번째 알람이 약 9분·18분 뒤로 밀려 울립니다. (12 이상은 5분 간격 그대로)
 */
export const WBTB_RING_GAP_MINUTES = 5
export const CUE_MAX = 50

/** 현실 확인 알림이 쓸 수 있는 모든 ID (취소용) */
export function allRealityCheckIds(): number[] {
  const ids: number[] = []
  for (let i = 0; i < RC_DAYS_AHEAD * RC_MAX_PER_DAY; i++) ids.push(ID.rcBase + i)
  return ids
}

export function allMorningIds(): number[] {
  return Array.from({ length: MORNING_DAYS_AHEAD }, (_, i) => ID.morningBase + i)
}

export function allWbtbIds(): number[] {
  return Array.from({ length: WBTB_RINGS }, (_, i) => ID.wbtbBase + i)
}

export function allCueIds(): number[] {
  return Array.from({ length: CUE_MAX }, (_, i) => ID.cueBase + i)
}

/** 문자열 시드로 만드는 결정적 난수 (mulberry32). 같은 시드면 항상 같은 수열이 나옵니다. */
export function seededRng(seed: string): Rng {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 앞으로 RC_DAYS_AHEAD 일 동안의 현실 확인 알림 계획 (지금으로부터 1분 이내는 제외).
 * 날짜별로 시드가 고정된 난수를 써서, 같은 설정이면 몇 번을 다시 계산해도 같은 시각이 나옵니다.
 * (앱을 열 때마다 다시 예약해도 알림이 중복되거나 흔들리지 않게 하기 위함)
 */
export function buildRealityCheckSchedule(
  now: Date,
  settings: Pick<Settings, 'rcEnabled' | 'rcPerDay' | 'rcStart' | 'rcEnd'>,
  rngForDay?: (dayKey: string) => Rng,
): PlannedNotification[] {
  if (!settings.rcEnabled) return []
  const out: PlannedNotification[] = []
  const today = startOfDay(now)
  const cutoff = now.getTime() + MINUTE
  for (let d = 0; d < RC_DAYS_AHEAD; d++) {
    const day = addDays(today, d)
    const dayKey = toDateKey(day)
    const rng = rngForDay
      ? rngForDay(dayKey)
      : seededRng(`${dayKey}|${settings.rcStart}|${settings.rcEnd}|${settings.rcPerDay}`)
    const times = realityCheckTimesForDay(day, settings.rcStart, settings.rcEnd, settings.rcPerDay, rng)
    times.forEach((at, i) => {
      if (at.getTime() > cutoff) out.push({ id: ID.rcBase + d * RC_MAX_PER_DAY + i, at })
    })
  }
  return out
}

/** 앞으로 MORNING_DAYS_AHEAD 일 동안의 아침 일기 알림 계획 */
export function buildMorningSchedule(
  now: Date,
  settings: Pick<Settings, 'morningEnabled' | 'morningTime'>,
): PlannedNotification[] {
  if (!settings.morningEnabled) return []
  const out: PlannedNotification[] = []
  const today = startOfDay(now)
  const cutoff = now.getTime() + MINUTE
  // 오늘 시각이 이미 지났으면 내일부터 시작해서 항상 MORNING_DAYS_AHEAD 개를 채웁니다.
  let d = 0
  while (out.length < MORNING_DAYS_AHEAD && d < MORNING_DAYS_AHEAD + 2) {
    const at = atTime(addDays(today, d), settings.morningTime)
    if (at.getTime() > cutoff) out.push({ id: ID.morningBase + out.length, at })
    d++
  }
  return out
}

/**
 * 예약해 둔 알림이 거의 끝나 갈 때(현실 확인 알림의 마지막 날 낮) 보내는 안내 알림 시각.
 * 그 뒤로 남는 알림은 그날 저녁의 현실 확인과, 많아야 다음 날 아침 알림 하나입니다.
 * 알림은 앱이 열릴 때만 다시 채워지므로, 오래 열지 않으면 조용히 멈추는 대신 한 번 알려 줍니다.
 * 받을 알림이 없으면 null.
 */
export function buildRefillNotice(
  now: Date,
  settings: Pick<Settings, 'rcEnabled' | 'morningEnabled'>,
): PlannedNotification | null {
  if (!settings.rcEnabled && !settings.morningEnabled) return null
  const lastDay = addDays(startOfDay(now), RC_DAYS_AHEAD - 1)
  return { id: ID.refill, at: atTime(lastDay, '12:00') }
}

export interface SleepSchedule {
  wbtbAt: number | null
  /** WBTB 알람이 반복해서 울리는 시각들 (wbtbAt 포함) */
  wbtbRings: number[]
  cueTimes: number[]
}

/**
 * 수면 시작 시각과 계획으로 WBTB 알람 / 소리 신호 시각을 계산합니다.
 * WBTB 로 깨어 있는 동안(알람 10분 전 ~ 다시 잠들 시간 20분 후)에는 신호를 울리지 않습니다.
 */
export function buildSleepSchedule(startedAt: number, plan: SleepPlan): SleepSchedule {
  const wbtbAt = plan.wbtbEnabled ? startedAt + plan.wbtbAfterMinutes * MINUTE : null
  const wbtbRings =
    wbtbAt === null
      ? []
      : Array.from({ length: WBTB_RINGS }, (_, i) => wbtbAt + i * WBTB_RING_GAP_MINUTES * MINUTE)
  const cueTimes: number[] = []
  if (plan.cueEnabled) {
    const quietFrom = wbtbAt === null ? null : wbtbAt - 10 * MINUTE
    const quietTo = wbtbAt === null ? null : wbtbAt + (plan.wbtbAwakeMinutes + 20) * MINUTE
    const count = Math.max(0, Math.min(CUE_MAX, Math.floor(plan.cueCount)))
    const interval = Math.max(1, plan.cueIntervalMinutes)
    let t = startedAt + plan.cueStartAfterMinutes * MINUTE
    // 조용한 구간을 건너뛰면서 정확히 count 개를 채웁니다. (무한 루프 방지용 상한 포함)
    for (let guard = 0; cueTimes.length < count && guard < CUE_MAX * 20; guard++) {
      const inQuiet = quietFrom !== null && quietTo !== null && t >= quietFrom && t <= quietTo
      if (!inQuiet) cueTimes.push(t)
      t += interval * MINUTE
    }
  }
  return { wbtbAt, wbtbRings, cueTimes }
}
