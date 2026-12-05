import { describe, expect, it } from 'vitest'
import {
  DAY_START_HOUR,
  activityDayKey,
  activityDayRange,
  activityDayStart,
  addDays,
  atTime,
  daysBetween,
  formatClock,
  formatDate,
  formatDuration,
  formatHHMM,
  formatRelativeDate,
  formatTime,
  fromDateKey,
  isDateKey,
  isHHMM,
  minutesOfDay,
  toDateKey,
  todayKey,
} from './dates'

describe('날짜 키', () => {
  it('로컬 날짜로 만들고 되돌린다', () => {
    const d = new Date(2026, 0, 5, 23, 59)
    expect(toDateKey(d)).toBe('2026-01-05')
    expect(toDateKey(fromDateKey('2026-01-05'))).toBe('2026-01-05')
    expect(fromDateKey('2026-01-05').getHours()).toBe(0)
  })

  it('유효성 검사: 형식과 실제 날짜를 모두 본다', () => {
    expect(isDateKey('2026-12-04')).toBe(true)
    expect(isDateKey('2024-02-29')).toBe(true)
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '', 'abcd-ef-gh', null, 20261204, undefined]) {
      expect(isDateKey(bad)).toBe(false)
    }
  })

  it('월말/연말을 넘어가는 날짜 더하기', () => {
    expect(toDateKey(addDays(new Date(2026, 11, 31), 1))).toBe('2027-01-01')
    expect(toDateKey(addDays(new Date(2026, 2, 1), -1))).toBe('2026-02-28')
    expect(daysBetween('2026-12-31', '2027-01-02')).toBe(2)
    expect(daysBetween('2026-12-04', '2026-12-04')).toBe(0)
    expect(daysBetween('2026-12-04', '2026-12-01')).toBe(-3)
  })
})

describe('시각', () => {
  it('HH:MM 검사와 변환', () => {
    expect(isHHMM('00:00')).toBe(true)
    expect(isHHMM('23:59')).toBe(true)
    for (const bad of ['24:00', '7:30', '12:60', 'ab:cd', '', null, 730]) expect(isHHMM(bad)).toBe(false)
    expect(minutesOfDay('07:30')).toBe(450)
    expect(minutesOfDay('bad', 99)).toBe(99)
    const t = atTime(new Date(2026, 11, 4, 15, 20), '07:30')
    expect([t.getDate(), t.getHours(), t.getMinutes(), t.getSeconds()]).toEqual([4, 7, 30, 0])
  })

  it('한국어 표시', () => {
    expect(formatTime(new Date(2026, 11, 4, 7, 5))).toBe('오전 7:05')
    expect(formatTime(new Date(2026, 11, 4, 0, 0))).toBe('오전 12:00')
    expect(formatTime(new Date(2026, 11, 4, 12, 0))).toBe('오후 12:00')
    expect(formatTime(new Date(2026, 11, 4, 23, 59))).toBe('오후 11:59')
    expect(formatHHMM('21:00')).toBe('오후 9:00')
    expect(formatDate('2026-12-04')).toBe('12월 4일 (금)')
    expect(formatDate('2026-12-04', true)).toBe('2026년 12월 4일 (금)')
    expect(formatRelativeDate(todayKey())).toBe('오늘')
    expect(formatRelativeDate(toDateKey(addDays(new Date(), -1)))).toBe('어제')
    // 기준 날짜를 주면 그 날을 '오늘' 로 봐요 (훈련 탭은 새벽 4시에 바뀌는 하루를 넘겨요).
    expect(formatRelativeDate('2026-12-04', '2026-12-04')).toBe('오늘')
    expect(formatRelativeDate('2026-12-03', '2026-12-04')).toBe('어제')
    expect(formatRelativeDate('2026-12-01', '2026-12-04')).toBe('12월 1일 (화)')
    expect(formatRelativeDate('2025-12-31', '2026-01-01')).toBe('어제')
    expect(formatRelativeDate('2025-12-30', '2026-01-01')).toBe('2025년 12월 30일 (화)')
  })

  it('길이 표시', () => {
    expect(formatDuration(0)).toBe('0분')
    expect(formatDuration(45)).toBe('45분')
    expect(formatDuration(60)).toBe('1시간')
    expect(formatDuration(315)).toBe('5시간 15분')
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65)).toBe('1:05')
    expect(formatClock(3600)).toBe('60:00')
    expect(formatClock(-5)).toBe('0:00')
  })
})

describe("앱의 '오늘' (새벽 4시에 바뀌는 하루)", () => {
  const at = (m: number, d: number, h = 0, min = 0, sec = 0, ms = 0): number => new Date(2026, m - 1, d, h, min, sec, ms).getTime()

  it('새벽 4시 전은 전날, 정각 4시부터는 그날이다', () => {
    expect(DAY_START_HOUR).toBe(4)
    expect(activityDayKey(at(12, 5, 0, 0))).toBe('2026-12-04')
    expect(activityDayKey(at(12, 5, 3, 59, 59, 999))).toBe('2026-12-04')
    expect(activityDayKey(at(12, 5, 4, 0))).toBe('2026-12-05')
    expect(activityDayKey(at(12, 5, 23, 59, 59, 999))).toBe('2026-12-05')
    // 달과 해가 바뀌는 밤
    expect(activityDayKey(at(12, 1, 2))).toBe('2026-11-30')
    expect(activityDayKey(new Date(2027, 0, 1, 3, 59).getTime())).toBe('2026-12-31')
  })

  it('하루의 구간은 [그날 새벽 4시, 다음 날 새벽 4시) 이다', () => {
    expect(activityDayStart('2026-12-05')).toBe(at(12, 5, 4))
    expect(activityDayRange('2026-12-05')).toEqual({ start: at(12, 5, 4), end: at(12, 6, 4) })
    expect(activityDayRange('2026-12-31')).toEqual({ start: at(12, 31, 4), end: new Date(2027, 0, 1, 4).getTime() })
    for (const time of [at(12, 5, 4), at(12, 5, 15), at(12, 6, 3, 59, 59, 999)]) {
      const { start, end } = activityDayRange(activityDayKey(time))
      expect(start <= time && time < end).toBe(true)
    }
  })
})
