import { describe, expect, it } from 'vitest'
import { toDateKey } from './dates'
import {
  ID,
  MINUTE,
  MORNING_DAYS_AHEAD,
  RC_DAYS_AHEAD,
  RC_MAX_PER_DAY,
  WBTB_RINGS,
  WBTB_RING_GAP_MINUTES,
  allCueIds,
  allRealityCheckIds,
  buildMorningSchedule,
  buildRealityCheckSchedule,
  buildSleepSchedule,
  realityCheckTimesForDay,
  seededRng,
} from './schedule'
import { DEFAULT_PLAN, type SleepPlan } from './types'

const day = new Date(2026, 11, 4, 0, 0, 0, 0)
const rc = { rcEnabled: true, rcPerDay: 8, rcStart: '09:00', rcEnd: '21:00' }

describe('realityCheckTimesForDay', () => {
  it('구간 안에서 오름차순으로 count 개를 만든다', () => {
    for (const rng of [() => 0, () => 0.5, () => 0.999999, seededRng('x')]) {
      const times = realityCheckTimesForDay(day, '09:00', '21:00', 8, rng)
      expect(times).toHaveLength(8)
      const start = new Date(2026, 11, 4, 9, 0).getTime()
      const end = new Date(2026, 11, 4, 21, 0).getTime()
      times.forEach((t, i) => {
        expect(t.getTime()).toBeGreaterThanOrEqual(start)
        expect(t.getTime()).toBeLessThanOrEqual(end)
        if (i > 0) expect(t.getTime()).toBeGreaterThan(times[i - 1].getTime())
      })
    }
  })

  it('알림 사이에 최소 간격이 있다', () => {
    const times = realityCheckTimesForDay(day, '09:00', '21:00', 12, seededRng('gap'))
    for (let i = 1; i < times.length; i++) {
      expect(times[i].getTime() - times[i - 1].getTime()).toBeGreaterThanOrEqual(15 * MINUTE)
    }
  })

  it('0 이하/과도한 개수와 잘못된 시각을 안전하게 처리한다', () => {
    expect(realityCheckTimesForDay(day, '09:00', '21:00', 0)).toEqual([])
    expect(realityCheckTimesForDay(day, '09:00', '21:00', -3)).toEqual([])
    expect(realityCheckTimesForDay(day, '09:00', '21:00', 999)).toHaveLength(RC_MAX_PER_DAY)
    expect(realityCheckTimesForDay(day, 'bad', 'worse', 3)).toHaveLength(3)
  })

  it('종료가 시작보다 이르면 자정을 넘는 구간으로 본다', () => {
    const times = realityCheckTimesForDay(day, '20:00', '02:00', 3, () => 0.5)
    expect(times[2].getDate()).toBe(5)
  })
})

describe('buildRealityCheckSchedule', () => {
  const now = new Date(2026, 11, 4, 12, 0, 0, 0)

  it('꺼져 있으면 비어 있다', () => {
    expect(buildRealityCheckSchedule(now, { ...rc, rcEnabled: false })).toEqual([])
  })

  it('미래 시각만, 고유한 ID 로, 7일치를 만든다', () => {
    const plan = buildRealityCheckSchedule(now, rc)
    expect(plan.length).toBeGreaterThan(8 * (RC_DAYS_AHEAD - 1))
    expect(plan.length).toBeLessThanOrEqual(8 * RC_DAYS_AHEAD)
    const ids = new Set(plan.map((p) => p.id))
    expect(ids.size).toBe(plan.length)
    const valid = new Set(allRealityCheckIds())
    for (const p of plan) {
      expect(p.at.getTime()).toBeGreaterThan(now.getTime())
      expect(valid.has(p.id)).toBe(true)
      expect(p.id).toBeLessThan(ID.morningBase)
    }
  })

  it('같은 설정이면 다시 계산해도 같은 시각이 나온다 (재예약 안정성)', () => {
    const a = buildRealityCheckSchedule(now, rc)
    const later = new Date(now.getTime() + 5 * MINUTE)
    const b = buildRealityCheckSchedule(later, rc)
    const mapA = new Map(a.map((p) => [p.id, p.at.getTime()]))
    for (const p of b) expect(mapA.get(p.id)).toBe(p.at.getTime())
  })

  it('날마다 시각이 달라진다', () => {
    const plan = buildRealityCheckSchedule(new Date(2026, 11, 4, 0, 0), rc)
    const byDay = new Map<string, number[]>()
    for (const p of plan) {
      const k = toDateKey(p.at)
      byDay.set(k, [...(byDay.get(k) ?? []), p.at.getHours() * 60 + p.at.getMinutes()])
    }
    const lists = [...byDay.values()].map((l) => l.join(','))
    expect(new Set(lists).size).toBeGreaterThan(1)
  })
})

describe('buildMorningSchedule', () => {
  it('항상 14일치를 미래 시각으로 채운다', () => {
    const before = buildMorningSchedule(new Date(2026, 11, 4, 6, 0), { morningEnabled: true, morningTime: '07:30' })
    const after = buildMorningSchedule(new Date(2026, 11, 4, 8, 0), { morningEnabled: true, morningTime: '07:30' })
    expect(before).toHaveLength(MORNING_DAYS_AHEAD)
    expect(after).toHaveLength(MORNING_DAYS_AHEAD)
    expect(before[0].at.getDate()).toBe(4)
    expect(after[0].at.getDate()).toBe(5)
    expect(after.every((p) => p.at.getHours() === 7 && p.at.getMinutes() === 30)).toBe(true)
    expect(buildMorningSchedule(new Date(), { morningEnabled: false, morningTime: '07:30' })).toEqual([])
  })
})

describe('buildSleepSchedule', () => {
  const start = new Date(2026, 11, 4, 23, 0).getTime()

  it('기본 계획: 5시간 뒤 WBTB, 6시간 뒤부터 신호', () => {
    const s = buildSleepSchedule(start, DEFAULT_PLAN)
    expect(s.wbtbAt).toBe(start + 300 * MINUTE)
    expect(s.wbtbRings).toHaveLength(WBTB_RINGS)
    expect(s.wbtbRings[1] - s.wbtbRings[0]).toBe(WBTB_RING_GAP_MINUTES * MINUTE)
    expect(s.cueTimes).toHaveLength(DEFAULT_PLAN.cueCount)
    expect(s.cueTimes[0]).toBe(start + 360 * MINUTE)
    expect(s.cueTimes[1] - s.cueTimes[0]).toBe(DEFAULT_PLAN.cueIntervalMinutes * MINUTE)
  })

  it('WBTB 로 깨어 있는 동안에는 신호를 울리지 않되 횟수는 채운다', () => {
    const plan: SleepPlan = { ...DEFAULT_PLAN, cueStartAfterMinutes: 295, cueIntervalMinutes: 10, cueCount: 5, wbtbAwakeMinutes: 10 }
    const s = buildSleepSchedule(start, plan)
    const quietFrom = s.wbtbAt! - 10 * MINUTE
    const quietTo = s.wbtbAt! + 30 * MINUTE
    expect(s.cueTimes).toHaveLength(5)
    for (const t of s.cueTimes) expect(t < quietFrom || t > quietTo).toBe(true)
  })

  it('끄면 아무것도 만들지 않는다', () => {
    const s = buildSleepSchedule(start, { ...DEFAULT_PLAN, wbtbEnabled: false, cueEnabled: false })
    expect(s).toEqual({ wbtbAt: null, wbtbRings: [], cueTimes: [] })
  })

  it('신호 횟수는 ID 범위를 넘지 않는다', () => {
    const s = buildSleepSchedule(start, { ...DEFAULT_PLAN, cueCount: 9999 })
    expect(s.cueTimes.length).toBeLessThanOrEqual(allCueIds().length)
  })
})
