import { describe, expect, it } from 'vitest'
import { defaultData } from './sanitize'
import { computeStats, countByLabel, journalStreak, realityChecksOn, weeklyStats } from './stats'
import type { DreamEntry, PracticeLog } from './types'

function dream(date: string, patch: Partial<DreamEntry> = {}): DreamEntry {
  return {
    id: `${date}-${Math.random()}`,
    date,
    createdAt: new Date(`${date}T08:00:00`).getTime(),
    updatedAt: new Date(`${date}T08:00:00`).getTime(),
    title: 't',
    content: 'c',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
    ...patch,
  }
}

describe('journalStreak', () => {
  it('빈 목록', () => {
    expect(journalStreak([], '2026-12-04')).toEqual({ current: 0, best: 0 })
  })
  it('오늘까지 이어진 연속 기록', () => {
    expect(journalStreak(['2026-12-02', '2026-12-03', '2026-12-04'], '2026-12-04')).toEqual({ current: 3, best: 3 })
  })
  it('오늘 아직 안 썼어도 어제까지 이어졌으면 유지', () => {
    expect(journalStreak(['2026-12-02', '2026-12-03'], '2026-12-04').current).toBe(2)
  })
  it('이틀 이상 비면 끊긴다 / 최장 기록은 유지', () => {
    const r = journalStreak(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-12-01'], '2026-12-04')
    expect(r).toEqual({ current: 0, best: 4 })
  })
  it('같은 날 여러 편, 월말/연말 경계', () => {
    expect(journalStreak(['2026-12-31', '2026-12-31', '2027-01-01'], '2027-01-01')).toEqual({ current: 2, best: 2 })
  })
})

describe('countByLabel', () => {
  it('빈도순 정렬과 개수 제한', () => {
    expect(countByLabel([['물', '하늘'], ['물'], ['학교', '물']], 2)).toEqual([
      { label: '물', count: 3 },
      { label: '하늘', count: 1 },
    ])
  })
})

describe('computeStats', () => {
  const now = new Date(2026, 11, 4, 12, 0)

  it('빈 데이터에서도 안전하다', () => {
    const s = computeStats(defaultData(), now)
    expect(s.totalDreams).toBe(0)
    expect(s.lucidRate).toBe(0)
    expect(s.avgVividness).toBeNull()
    expect(s.weekly).toHaveLength(8)
    expect(s.techniqueStats.every((t) => t.rate === 0)).toBe(true)
  })

  it('자각몽 비율, 기법 통계, 현실 확인 횟수', () => {
    const data = defaultData()
    data.dreams = [
      dream('2026-12-04', { lucid: true, techniques: ['mild', 'wbtb'], dreamSigns: ['물'], vividness: 5 }),
      dream('2026-12-03', { techniques: ['mild'], dreamSigns: ['물', '학교'], vividness: 3 }),
      dream('2026-11-01', { vividness: 1 }),
    ]
    const p = (at: Date, type: PracticeLog['type']): PracticeLog => ({ id: String(Math.random()), at: at.getTime(), type, durationSec: 10 })
    data.practice = [
      p(new Date(2026, 11, 4, 9), 'reality-check'),
      p(new Date(2026, 11, 4, 10), 'reality-check'),
      p(new Date(2026, 11, 3, 10), 'reality-check'),
      p(new Date(2026, 11, 4, 23), 'mild'),
    ]
    const s = computeStats(data, now)
    expect(s.totalDreams).toBe(3)
    expect(s.lucidDreams).toBe(1)
    expect(s.lucidRate).toBeCloseTo(1 / 3)
    expect(s.journalStreak).toBe(2)
    expect(s.dreamsLast7).toBe(2)
    expect(s.dreamsLast30).toBe(2)
    expect(s.avgVividness).toBe(3)
    expect(s.rcToday).toBe(2)
    expect(s.rcDailyAvg7).toBeCloseTo(3 / 7)
    expect(s.practiceCounts.mild).toBe(1)
    expect(s.topSigns[0]).toEqual({ label: '물', count: 2 })
    const mild = s.techniqueStats.find((t) => t.key === 'mild')!
    expect(mild).toMatchObject({ dreams: 2, lucid: 1, rate: 0.5 })
    expect(s.firstLucidDate).toBe('2026-12-04')
  })

  it('주간 통계는 월요일 시작 8주', () => {
    const w = weeklyStats([dream('2026-12-04', { lucid: true }), dream('2026-11-30')], now)
    expect(w).toHaveLength(8)
    expect(w[7]).toEqual({ weekStart: '2026-11-30', total: 2, lucid: 1 })
  })
})

describe('realityChecksOn', () => {
  const p = (at: Date, type: PracticeLog['type'] = 'reality-check'): PracticeLog => ({
    id: String(Math.random()),
    at: at.getTime(),
    type,
    durationSec: 10,
  })

  it('그날 새벽 4시부터 다음 날 새벽 4시 전까지의 현실 확인만 센다', () => {
    const practice = [
      p(new Date(2026, 11, 4, 3, 59, 59, 999)), // 3일 몫
      p(new Date(2026, 11, 4, 4, 0)),
      p(new Date(2026, 11, 4, 23, 0)),
      p(new Date(2026, 11, 5, 0, 10)), // 자정을 넘겼지만 4일 몫
      p(new Date(2026, 11, 5, 4, 0)), // 5일 몫
      p(new Date(2026, 11, 4, 12, 0), 'mild'),
    ]
    expect(realityChecksOn(practice, '2026-12-03')).toBe(1)
    expect(realityChecksOn(practice, '2026-12-04')).toBe(3)
    expect(realityChecksOn(practice, '2026-12-05')).toBe(1)
    expect(realityChecksOn([], '2026-12-04')).toBe(0)
  })

  it('통계의 오늘 횟수(rcToday)는 달력 날짜 그대로다', () => {
    const data = defaultData()
    data.practice = [p(new Date(2026, 11, 4, 0, 30)), p(new Date(2026, 11, 4, 9)), p(new Date(2026, 11, 3, 23))]
    expect(computeStats(data, new Date(2026, 11, 4, 12)).rcToday).toBe(2)
  })
})
