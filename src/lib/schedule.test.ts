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
  allMorningIds,
  allWbtbIds,
  buildMorningSchedule,
  buildRealityCheckSchedule,
  buildRefillNotice,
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

  it('미래 시각만, 고유한 ID 로, 2주 치를 만든다', () => {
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

describe('서머타임이 바뀌는 날', () => {
  it('현실 확인 알림이 설정한 시간대(벽시계 기준)를 벗어나지 않는다', () => {
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
    const before = env.TZ
    env.TZ = 'Europe/Berlin'
    try {
      // 시간대가 실제로 바뀌었는지 먼저 확인합니다. (겨울 UTC+1, 여름 UTC+2)
      expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(-60)
      expect(new Date(2026, 5, 15, 12).getTimezoneOffset()).toBe(-120)
      // 2026-03-29: 한 시간이 사라지는 날, 2026-10-25: 한 시간이 반복되는 날
      for (const d of [new Date(2026, 2, 29), new Date(2026, 9, 25), new Date(2026, 5, 1)]) {
        for (const rng of [() => 0, () => 0.999999, seededRng(String(d.getTime()))]) {
          const times = realityCheckTimesForDay(d, '09:00', '21:00', 8, rng)
          expect(times).toHaveLength(8)
          for (const t of times) {
            expect(t.getDate()).toBe(d.getDate())
            const minutes = t.getHours() * 60 + t.getMinutes()
            expect(minutes).toBeGreaterThanOrEqual(9 * 60)
            expect(minutes).toBeLessThanOrEqual(21 * 60)
          }
        }
      }
    } finally {
      if (before === undefined) delete env.TZ
      else env.TZ = before
    }
  })
})

describe('알림 ID 와 예약 기간', () => {
  it('종류별 ID 범위가 겹치지 않는다', () => {
    const rcIds = allRealityCheckIds()
    expect(rcIds).toHaveLength(RC_DAYS_AHEAD * RC_MAX_PER_DAY)
    expect(Math.max(...rcIds)).toBeLessThan(ID.morningBase)
    expect(Math.max(...allMorningIds())).toBeLessThan(ID.refill)
    expect(ID.refill).toBeLessThan(ID.wbtbBase)
    expect(Math.max(...allWbtbIds())).toBeLessThan(ID.cueBase)
    expect(Math.max(...allCueIds())).toBeLessThan(ID.test)
    const all = [...rcIds, ...allMorningIds(), ID.refill, ...allWbtbIds(), ...allCueIds()]
    expect(new Set(all).size).toBe(all.length)
  })

  it('가장 많이 예약해도 안드로이드의 앱당 알람 한도(500개)보다 충분히 적다', () => {
    const now = new Date(2026, 11, 4, 0, 0)
    const rcMax = buildRealityCheckSchedule(now, { ...rc, rcPerDay: 15, rcStart: '06:00', rcEnd: '23:00' }).length
    const total = rcMax + MORNING_DAYS_AHEAD + 1 + WBTB_RINGS + 12
    expect(rcMax).toBe(15 * RC_DAYS_AHEAD)
    expect(total).toBeLessThan(300)
  })

  it('예약이 끝나는 날 정오에 안내 알림을 둔다', () => {
    const now = new Date(2026, 11, 4, 22, 30)
    const notice = buildRefillNotice(now, { rcEnabled: true, morningEnabled: false })
    expect(notice).not.toBeNull()
    expect(notice!.id).toBe(ID.refill)
    expect(notice!.at.getTime()).toBe(new Date(2026, 11, 17, 12, 0).getTime())
    const lastRc = buildRealityCheckSchedule(now, rc).at(-1)!
    expect(toDateKey(lastRc.at)).toBe(toDateKey(notice!.at))
    expect(buildRefillNotice(now, { rcEnabled: false, morningEnabled: true })).not.toBeNull()
    expect(buildRefillNotice(now, { rcEnabled: false, morningEnabled: false })).toBeNull()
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
