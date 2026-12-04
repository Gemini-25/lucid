import { describe, expect, it } from 'vitest'
import {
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
