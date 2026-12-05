import { describe, expect, it } from 'vitest'
import {
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  addMonths,
  clampMonth,
  cloudStep,
  dayLabel,
  dayStats,
  daysInMonth,
  formatMonth,
  heatLevel,
  heatmapMonthLabels,
  heatmapSummary,
  heatmapWeeks,
  isDayEnabled,
  isMonthKey,
  monthBounds,
  monthKeyOf,
  monthMatrix,
  monthSummary,
} from './calendar'

/* ------------------------------ 검산용 도우미 ------------------------------ */
/* 기기 시간대와 상관없는 UTC 달력 계산으로, 로컬 시간대에서 만든 결과를 따로 확인합니다. */

function utc(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** 날짜 키의 요일 (0 = 일요일) */
function weekdayOf(key: string): number {
  return utc(key).getUTCDay()
}

/** 날짜 키의 다음 날 */
function nextDay(key: string): string {
  const d = utc(key)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 모든 달에서 지켜져야 하는 달력 표의 조건 */
function expectMatrixWellFormed(month: string): void {
  const rows = monthMatrix(month)
  expect(rows.length, month).toBeGreaterThanOrEqual(4)
  expect(rows.length, month).toBeLessThanOrEqual(6)
  const flat: string[] = []
  rows.forEach((row) => {
    expect(row, month).toHaveLength(7)
    row.forEach((key, column) => {
      if (key === null) return
      // 칸의 위치가 곧 요일 (일요일이 첫 칸)
      expect(weekdayOf(key), key).toBe(column)
      flat.push(key)
    })
  })
  expect(flat, month).toHaveLength(daysInMonth(month))
  flat.forEach((key, i) => expect(key).toBe(`${month}-${pad(i + 1)}`))
  // 첫 줄과 마지막 줄에는 그 달의 날짜가 하나는 들어 있어요 (빈 줄이 없어요)
  expect(rows[0].some((key) => key !== null)).toBe(true)
  expect(rows[rows.length - 1].some((key) => key !== null)).toBe(true)
}

/** 어느 날을 오늘로 잡아도 지켜져야 하는 히트맵 열의 조건 */
function expectWeeksWellFormed(today: string, count = 26): void {
  const weeks = heatmapWeeks(today, count)
  expect(weeks, today).toHaveLength(count)
  const flat = weeks.flat()
  expect(flat, today).toHaveLength(count * 7)
  expect(new Set(flat).size, `${today}: 겹치는 날짜`).toBe(count * 7)
  // 마지막 열이 오늘이 든 주
  expect(weeks[count - 1], today).toContain(today)
  expect(weeks[count - 1].indexOf(today), today).toBe(weekdayOf(today))
  flat.forEach((key, i) => {
    // 세로 한 줄은 일요일 → 토요일
    expect(weekdayOf(key), `${today}: ${key}`).toBe(i % 7)
    // 하루도 빠지거나 겹치지 않고 이어져요
    if (i > 0) expect(key, `${today}: ${flat[i - 1]} 다음 날`).toBe(nextDay(flat[i - 1]))
  })
}

/** 시간대를 바꿔서 실행합니다. (schedule.test.ts 와 같은 방식) */
function withZone(zone: string, run: () => void): void {
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
  const before = env.TZ
  env.TZ = zone
  try {
    run()
  } finally {
    if (before === undefined) delete env.TZ
    else env.TZ = before
  }
}

/* ------------------------------ 달 ------------------------------ */

describe('달 키', () => {
  it('isMonthKey / monthKeyOf / formatMonth', () => {
    expect(isMonthKey('2026-12')).toBe(true)
    expect(isMonthKey('2026-01')).toBe(true)
    expect(isMonthKey('2026-00')).toBe(false)
    expect(isMonthKey('2026-13')).toBe(false)
    expect(isMonthKey('2026-1')).toBe(false)
    expect(isMonthKey('2026-12-05')).toBe(false)
    expect(isMonthKey(202612)).toBe(false)
    expect(isMonthKey(null)).toBe(false)
    expect(monthKeyOf('2026-12-05')).toBe('2026-12')
    expect(formatMonth('2026-12')).toBe('2026년 12월')
    expect(formatMonth('2027-01')).toBe('2027년 1월')
  })

  it('addMonths 는 연도를 넘어가요', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(addMonths('2026-03', -15)).toBe('2024-12')
    expect(addMonths('2026-05', 0)).toBe('2026-05')
    expect(addMonths('2026-01', 23)).toBe('2027-12')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
  })

  it('daysInMonth 는 윤년을 알아요', () => {
    expect(daysInMonth('2028-02')).toBe(29)
    expect(daysInMonth('2027-02')).toBe(28)
    expect(daysInMonth('2100-02')).toBe(28)
    expect(daysInMonth('2000-02')).toBe(29)
    expect(daysInMonth('2026-04')).toBe(30)
    expect(daysInMonth('2026-12')).toBe(31)
  })

  it('요일 이름은 일요일부터예요', () => {
    expect(WEEKDAY_SHORT.join('')).toBe('일월화수목금토')
    expect(WEEKDAY_LONG[0]).toBe('일요일')
    expect(WEEKDAY_LONG[6]).toBe('토요일')
  })
})

describe('monthMatrix', () => {
  it('일요일에 시작하는 28일짜리 2월은 네 줄이 꽉 차요', () => {
    const rows = monthMatrix('2026-02')
    expect(rows).toHaveLength(4)
    expect(rows.every((row) => row.every((key) => key !== null))).toBe(true)
    expect(rows[0][0]).toBe('2026-02-01')
    expect(rows[3][6]).toBe('2026-02-28')
  })

  it('토요일에 시작하는 31일짜리 달은 여섯 줄이에요', () => {
    const rows = monthMatrix('2026-08')
    expect(rows).toHaveLength(6)
    expect(rows[0]).toEqual([null, null, null, null, null, null, '2026-08-01'])
    expect(rows[5]).toEqual(['2026-08-30', '2026-08-31', null, null, null, null, null])
  })

  it('2026년 12월은 화요일에 시작하고 5일이 토요일이에요', () => {
    const rows = monthMatrix('2026-12')
    expect(rows).toHaveLength(5)
    expect(rows[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(rows[4]).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null])
  })

  it('윤년 2월(29일)도 맞아요', () => {
    const rows = monthMatrix('2028-02')
    expect(rows.flat().filter((key) => key !== null)).toHaveLength(29)
    expect(rows[0][2]).toBe('2028-02-01')
    expect(rows[rows.length - 1][2]).toBe('2028-02-29')
  })

  it('2024~2028년의 모든 달: 칸의 위치가 요일과 같고 날짜가 차례대로 들어 있어요', () => {
    for (let y = 2024; y <= 2028; y++) {
      for (let m = 1; m <= 12; m++) expectMatrixWellFormed(`${y}-${pad(m)}`)
    }
  })
})

/* ------------------------------ 날짜별 집계 ------------------------------ */

const SAMPLE = [
  { date: '2026-12-05', lucid: true },
  { date: '2026-12-05', lucid: false },
  { date: '2026-11-30', lucid: false },
  { date: '2025-12-31', lucid: true },
  { date: 'bad', lucid: true },
  { date: '2026-02-30', lucid: true },
  { date: '', lucid: false },
]

describe('dayStats', () => {
  it('같은 날의 꿈을 모아 세고, 날짜가 올바르지 않은 기록은 건너뛰어요', () => {
    const stats = dayStats(SAMPLE)
    expect(stats.size).toBe(3)
    expect(stats.get('2026-12-05')).toEqual({ count: 2, lucid: 1 })
    expect(stats.get('2026-11-30')).toEqual({ count: 1, lucid: 0 })
    expect(stats.get('2025-12-31')).toEqual({ count: 1, lucid: 1 })
    expect(stats.has('bad')).toBe(false)
    expect(stats.has('2026-02-30')).toBe(false)
    expect(dayStats([]).size).toBe(0)
  })
})

describe('monthBounds / clampMonth', () => {
  const stats = dayStats(SAMPLE)

  it('가장 오래된 꿈의 달부터 이번 달까지예요', () => {
    expect(monthBounds(stats, '2026-12-05')).toEqual({ min: '2025-12', max: '2026-12' })
    // 꿈이 이번 달에만 있거나 하나도 없으면 이번 달뿐
    expect(monthBounds(new Map(), '2026-12-05')).toEqual({ min: '2026-12', max: '2026-12' })
    expect(monthBounds(dayStats([{ date: '2026-12-01', lucid: false }]), '2026-12-05')).toEqual({
      min: '2026-12',
      max: '2026-12',
    })
    // 해가 바뀌면 이번 달도 따라 넘어가요
    expect(monthBounds(stats, '2027-01-01')).toEqual({ min: '2025-12', max: '2027-01' })
  })

  it('오늘보다 뒤 날짜로 적힌 꿈이 있으면 그 달까지 넓혀요', () => {
    expect(monthBounds(dayStats([{ date: '2027-01-01', lucid: false }]), '2026-12-31')).toEqual({
      min: '2026-12',
      max: '2027-01',
    })
    expect(monthBounds(dayStats([{ date: '2026-12-20', lucid: false }]), '2026-12-05')).toEqual({
      min: '2026-12',
      max: '2026-12',
    })
  })

  it('clampMonth 는 범위를 벗어난 달과 잘못된 값을 바로잡아요', () => {
    const bounds = { min: '2025-12', max: '2026-12' }
    expect(clampMonth('2026-06', bounds, '2026-12')).toBe('2026-06')
    expect(clampMonth('2024-01', bounds, '2026-12')).toBe('2025-12')
    expect(clampMonth('2027-03', bounds, '2026-12')).toBe('2026-12')
    expect(clampMonth('nope', bounds, '2026-11')).toBe('2026-11')
    expect(clampMonth(undefined, bounds, '2026-11')).toBe('2026-11')
    // 대신 쓸 값도 범위 밖이면 범위 안으로
    expect(clampMonth(null, bounds, '2030-01')).toBe('2026-12')
    // 대신 쓸 값마저 잘못됐으면 범위의 끝
    expect(clampMonth(null, bounds, 'bad')).toBe('2026-12')
  })
})

describe('monthSummary', () => {
  const stats = dayStats(SAMPLE)

  it('그 달의 꿈, 자각몽, 기록한 날을 세요', () => {
    expect(monthSummary(stats, '2026-12')).toEqual({ dreams: 2, lucid: 1, days: 1 })
    expect(monthSummary(stats, '2026-11')).toEqual({ dreams: 1, lucid: 0, days: 1 })
    expect(monthSummary(stats, '2025-12')).toEqual({ dreams: 1, lucid: 1, days: 1 })
    expect(monthSummary(stats, '2026-10')).toEqual({ dreams: 0, lucid: 0, days: 0 })
  })
})

describe('isDayEnabled / dayLabel', () => {
  const stats = dayStats(SAMPLE)
  const today = '2026-12-05'

  it('오늘과 지난 날은 누를 수 있고, 앞날은 꿈이 적혀 있을 때만 누를 수 있어요', () => {
    expect(isDayEnabled('2026-12-05', today, undefined)).toBe(true)
    expect(isDayEnabled('2026-12-04', today, undefined)).toBe(true)
    expect(isDayEnabled('2025-01-01', today, undefined)).toBe(true)
    expect(isDayEnabled('2026-12-06', today, undefined)).toBe(false)
    expect(isDayEnabled('2027-01-01', today, undefined)).toBe(false)
    expect(isDayEnabled('2026-12-06', today, { count: 1, lucid: 0 })).toBe(true)
    expect(isDayEnabled('2026-12-06', today, { count: 0, lucid: 0 })).toBe(false)
  })

  it('날짜 버튼의 이름에 요일, 오늘, 꿈과 자각몽 수가 들어가요', () => {
    expect(dayLabel('2026-12-05', stats.get('2026-12-05'), today)).toBe('12월 5일 토요일, 오늘, 꿈 2편, 자각몽 1회')
    expect(dayLabel('2026-12-05', stats.get('2026-12-05'), '2026-12-06')).toBe('12월 5일 토요일, 꿈 2편, 자각몽 1회')
    expect(dayLabel('2026-11-30', stats.get('2026-11-30'), today)).toBe('11월 30일 월요일, 꿈 1편')
    expect(dayLabel('2026-12-04', undefined, today)).toBe('12월 4일 금요일, 기록 없음')
    expect(dayLabel('2026-12-05', undefined, today)).toBe('12월 5일 토요일, 오늘, 기록 없음')
    // 아직 오지 않은 날에는 '기록 없음' 을 붙이지 않아요
    expect(dayLabel('2026-12-06', undefined, today)).toBe('12월 6일 일요일')
    // 앞날에 적힌 꿈은 그대로 알려 줘요
    expect(dayLabel('2026-12-06', { count: 1, lucid: 1 }, today)).toBe('12월 6일 일요일, 꿈 1편, 자각몽 1회')
  })
})

/* ------------------------------ 히트맵 ------------------------------ */

/** 달이 바뀌는 날, 해가 바뀌는 날, 윤일, 여러 시간대에서 서머타임이 바뀌는 날 */
const TODAYS = [
  '2026-12-05',
  '2026-12-06',
  '2027-01-01',
  '2026-12-31',
  '2026-03-08',
  '2026-03-09',
  '2026-11-01',
  '2026-11-02',
  '2026-03-29',
  '2026-03-30',
  '2026-10-25',
  '2026-10-26',
  '2024-02-29',
  '2026-07-01',
  '2026-04-05',
  '2026-09-27',
]

describe('heatmapWeeks', () => {
  it('26열 × 7칸, 일요일부터 토요일까지 하루도 빠짐없이 이어져요', () => {
    for (const today of TODAYS) expectWeeksWellFormed(today)
  })

  it('맨 오른쪽 열이 이번 주이고, 맨 왼쪽 열은 25주 전의 일요일에서 시작해요', () => {
    // 2026-12-05 는 토요일: 이번 주가 꽉 차 있어요
    const saturday = heatmapWeeks('2026-12-05')
    expect(saturday[25]).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    expect(saturday[0][0]).toBe('2026-06-07')
    // 2026-12-06 은 일요일: 이번 주의 나머지 6일은 아직 오지 않았어요
    const sunday = heatmapWeeks('2026-12-06')
    expect(sunday[25][0]).toBe('2026-12-06')
    expect(sunday[25][6]).toBe('2026-12-12')
    expect(sunday[0][0]).toBe('2026-06-14')
  })

  it('해가 바뀌는 주도 이어져요', () => {
    const weeks = heatmapWeeks('2027-01-01')
    expect(weeks[25]).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])
    expect(weeks[0][0]).toBe('2026-07-05')
  })

  it('주 수를 바꿔도 같은 규칙이에요', () => {
    expectWeeksWellFormed('2026-12-05', 1)
    expectWeeksWellFormed('2026-12-02', 8)
    expectWeeksWellFormed('2026-12-05', 53)
    expect(heatmapWeeks('2026-12-02', 1)).toEqual([
      ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'],
    ])
  })
})

describe('heatLevel', () => {
  it('0 / 1 / 2 / 3편 이상의 네 단계예요', () => {
    expect([0, 1, 2, 3, 9, -1, NaN, Infinity].map(heatLevel)).toEqual([0, 1, 2, 3, 3, 0, 0, 0])
  })
})

describe('heatmapMonthLabels', () => {
  const show = (today: string): string =>
    heatmapMonthLabels(heatmapWeeks(today))
      .map((label) => label ?? '.')
      .join(' ')

  it('1일이 든 열에 달 이름을 적어요', () => {
    const weeks = heatmapWeeks('2026-12-05')
    const labels = heatmapMonthLabels(weeks)
    expect(labels).toHaveLength(26)
    labels.forEach((label, i) => {
      if (label === null || i === 0) return
      const first = weeks[i].find((key) => key.endsWith('-01'))
      expect(first, `${i}열`).toBeDefined()
      expect(label).toBe(`${Number(first?.slice(5, 7))}월`)
    })
    // 첫 열에 이름을 적을 때: 1일이 들어 있으면 그 달, 없으면 첫 열이 속한 달이에요
    for (const today of TODAYS) {
      const w = heatmapWeeks(today)
      const label = heatmapMonthLabels(w)[0]
      if (label === null) continue
      const key = w[0].find((k) => k.endsWith('-01')) ?? w[0][0]
      expect(label, today).toBe(`${Number(key.slice(5, 7))}월`)
    }
    expect(show('2026-12-05')).toBe('. . . 7월 . . . 8월 . . . . 9월 . . . 10월 . . . . 11월 . . . .')
  })

  it('이름끼리 겹치지 않게, 첫 열은 다음 이름과 4열 이상 떨어져 있을 때만 적어요', () => {
    // 첫 열(6월 14일 주)의 두 열 뒤에 7월이 적히므로 첫 열은 비워 둬요
    expect(show('2026-12-06')).toBe('. . 7월 . . . 8월 . . . . 9월 . . . 10월 . . . . 11월 . . . . .')
    expect(show('2027-01-01')).toBe('. . . 8월 . . . . 9월 . . . 10월 . . . . 11월 . . . 12월 . . . .')
    // 첫 열이 8월 2일 주이고 다음 이름(9월)이 4열 뒤라서, 첫 열에 그 주의 달(8월)을 적어요
    expect(show('2027-01-27')).toBe('8월 . . . 9월 . . . 10월 . . . . 11월 . . . 12월 . . . 1월 . . . .')
  })

  it('첫 열에 1일이 들어 있으면 앞 달이 아니라 그 달 이름을 적어요', () => {
    // 첫 열은 6월 28일 주(6월 28일 ~ 7월 4일)예요. 7월 이름이 빠지지 않아요
    expect(show('2026-12-20')).toBe('7월 . . . 8월 . . . . 9월 . . . 10월 . . . . 11월 . . . 12월 . . .')
  })

  it('마지막 두 열에서 시작하는 달은 적지 않아요', () => {
    for (const today of TODAYS) {
      const labels = heatmapMonthLabels(heatmapWeeks(today))
      expect(labels[24], today).toBeNull()
      expect(labels[25], today).toBeNull()
      // 이름은 서로 4열 이상 떨어져 있어요 (한 달은 4주가 넘으니까요)
      const at = labels.flatMap((label, i) => (label === null ? [] : [i]))
      expect(at.length, today).toBeGreaterThanOrEqual(5)
      for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1], today).toBeGreaterThanOrEqual(4)
    }
  })

  it('열이 없으면 이름도 없어요', () => {
    expect(heatmapMonthLabels([])).toEqual([])
  })
})

describe('heatmapSummary', () => {
  const stats = dayStats(SAMPLE)

  it('기간 안의 날, 기록한 날, 자각몽을 꾼 날, 꿈을 세요', () => {
    expect(heatmapSummary(heatmapWeeks('2026-12-05'), stats, '2026-12-05')).toEqual({
      totalDays: 182,
      days: 2,
      lucidDays: 1,
      dreams: 3,
    })
    // 기간(26주)보다 오래된 꿈은 세지 않아요
    expect(heatmapSummary(heatmapWeeks('2026-12-05'), dayStats([{ date: '2026-06-06', lucid: true }]), '2026-12-05')).toEqual({
      totalDays: 182,
      days: 0,
      lucidDays: 0,
      dreams: 0,
    })
    expect(heatmapSummary(heatmapWeeks('2026-12-05'), dayStats([{ date: '2026-06-07', lucid: true }]), '2026-12-05').days).toBe(1)
  })

  it('기간의 날 수는 오늘의 요일에 따라 176 ~ 182일이에요', () => {
    // 2026-12-06(일) ~ 2026-12-12(토)
    const totals = [6, 7, 8, 9, 10, 11, 12].map((day) => {
      const today = `2026-12-${pad(day)}`
      return heatmapSummary(heatmapWeeks(today), new Map(), today).totalDays
    })
    expect(totals).toEqual([176, 177, 178, 179, 180, 181, 182])
  })

  it('이번 주의 아직 오지 않은 날에 적힌 꿈은 세지 않아요', () => {
    const today = '2026-12-02'
    const future = dayStats([
      { date: '2026-12-02', lucid: false },
      { date: '2026-12-04', lucid: true },
    ])
    expect(heatmapSummary(heatmapWeeks(today), future, today)).toEqual({ totalDays: 179, days: 1, lucidDays: 0, dreams: 1 })
  })
})

/* ------------------------------ 낱말 구름 ------------------------------ */

describe('cloudStep', () => {
  it('가장 적은 횟수가 1단계, 가장 많은 횟수가 5단계예요', () => {
    expect([2, 3, 4, 6, 10].map((n) => cloudStep(n, 2, 10))).toEqual([1, 2, 3, 4, 5])
    expect([2, 40].map((n) => cloudStep(n, 2, 40))).toEqual([1, 5])
  })

  it('가장 많은 횟수가 4배가 안 되면 크기 차이도 그만큼만 둬요', () => {
    // 한 편 차이(2편과 3편)가 가장 작은 글자와 가장 큰 글자로 벌어지지 않아요
    expect([2, 3].map((n) => cloudStep(n, 2, 3))).toEqual([1, 2])
    expect([2, 3, 5].map((n) => cloudStep(n, 2, 5))).toEqual([1, 2, 4])
    expect([2, 8].map((n) => cloudStep(n, 2, 8))).toEqual([1, 5])
    expect([2, 40].map((n) => cloudStep(n, 2, 40))).toEqual([1, 5])
  })

  it('모두 같은 횟수이거나 범위가 이상하면 가운데 단계예요', () => {
    expect(cloudStep(4, 4, 4)).toBe(3)
    expect(cloudStep(4, 5, 2)).toBe(3)
    expect(cloudStep(4, 0, 9)).toBe(3)
    expect(cloudStep(NaN, 2, 9)).toBe(3)
  })

  it('범위를 벗어난 횟수는 끝 단계로 맞춰요', () => {
    expect(cloudStep(1, 2, 10)).toBe(1)
    expect(cloudStep(99, 2, 10)).toBe(5)
  })
})

/* ------------------------------ 서머타임 ------------------------------ */

describe('서머타임이 바뀌는 날 (하루가 23시간이나 25시간인 날)', () => {
  it('아바나: 자정이 없는 날(2026-03-08)에도 달력과 히트맵의 날짜가 밀리지 않아요', () => {
    withZone('America/Havana', () => {
      // 시간대가 실제로 바뀌었는지 먼저 확인합니다. (겨울 UTC-5, 여름 UTC-4, 3월 8일 0시는 없는 시각)
      expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(300)
      expect(new Date(2026, 6, 15, 12).getTimezoneOffset()).toBe(240)
      expect(new Date(2026, 2, 8, 0).getHours()).toBe(1)

      expectMatrixWellFormed('2026-03')
      expectMatrixWellFormed('2026-11')
      expect(monthMatrix('2026-03')[1][0]).toBe('2026-03-08')
      for (const today of TODAYS) expectWeeksWellFormed(today)
      // 서머타임이 시작하는 날(3월 8일)과 끝나는 날(11월 1일)이 오늘일 때
      expect(heatmapWeeks('2026-03-08')[25]).toEqual([
        '2026-03-08',
        '2026-03-09',
        '2026-03-10',
        '2026-03-11',
        '2026-03-12',
        '2026-03-13',
        '2026-03-14',
      ])
      expect(heatmapWeeks('2026-11-01')[25][0]).toBe('2026-11-01')
      expect(heatmapWeeks('2026-11-07')[25][0]).toBe('2026-11-01')
      // 기간 안에 두 번의 전환이 모두 들어 있어도 날 수가 맞아요
      expect(heatmapSummary(heatmapWeeks('2026-04-04'), new Map(), '2026-04-04').totalDays).toBe(182)
      expect(heatmapSummary(heatmapWeeks('2026-11-07'), new Map(), '2026-11-07').totalDays).toBe(182)
      expect(dayLabel('2026-03-08', undefined, '2026-03-08')).toBe('3월 8일 일요일, 오늘, 기록 없음')
      expect(dayStats([{ date: '2026-03-08', lucid: true }]).get('2026-03-08')).toEqual({ count: 1, lucid: 1 })
    })
  })

  it('베를린: 한 시간이 사라지는 날(3월 29일)과 되풀이되는 날(10월 25일)', () => {
    withZone('Europe/Berlin', () => {
      expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(-60)
      expect(new Date(2026, 5, 15, 12).getTimezoneOffset()).toBe(-120)

      expectMatrixWellFormed('2026-03')
      expectMatrixWellFormed('2026-10')
      for (const today of TODAYS) expectWeeksWellFormed(today)
      expect(heatmapWeeks('2026-03-29')[25][0]).toBe('2026-03-29')
      expect(heatmapWeeks('2026-03-30')[25].slice(0, 2)).toEqual(['2026-03-29', '2026-03-30'])
      expect(heatmapWeeks('2026-10-25')[25][0]).toBe('2026-10-25')
      expect(heatmapWeeks('2026-10-31')[25]).toEqual([
        '2026-10-25',
        '2026-10-26',
        '2026-10-27',
        '2026-10-28',
        '2026-10-29',
        '2026-10-30',
        '2026-10-31',
      ])
      expect(heatmapSummary(heatmapWeeks('2026-10-31'), new Map(), '2026-10-31').totalDays).toBe(182)
      expect(dayLabel('2026-10-25', { count: 1, lucid: 0 }, '2026-10-26')).toBe('10월 25일 일요일, 꿈 1편')
    })
  })

  it('다른 시간대에서도 모든 달과 모든 기준일이 같은 결과예요', () => {
    const reference = {
      months: ['2026-02', '2026-03', '2026-08', '2026-10', '2026-11', '2028-02'].map((m) => monthMatrix(m)),
      weeks: TODAYS.map((today) => heatmapWeeks(today)),
      labels: TODAYS.map((today) => heatmapMonthLabels(heatmapWeeks(today))),
    }
    const zones = [
      'UTC',
      'Asia/Seoul',
      'America/New_York',
      'America/Havana',
      'Europe/Berlin',
      'Australia/Lord_Howe',
      'Pacific/Auckland',
      'Pacific/Kiritimati',
      'America/Santiago',
    ]
    for (const zone of zones) {
      withZone(zone, () => {
        for (let y = 2025; y <= 2027; y++) {
          for (let m = 1; m <= 12; m++) expectMatrixWellFormed(`${y}-${pad(m)}`)
        }
        for (const today of TODAYS) expectWeeksWellFormed(today)
        expect(
          ['2026-02', '2026-03', '2026-08', '2026-10', '2026-11', '2028-02'].map((m) => monthMatrix(m)),
          zone,
        ).toEqual(reference.months)
        expect(TODAYS.map((today) => heatmapWeeks(today)), zone).toEqual(reference.weeks)
        expect(TODAYS.map((today) => heatmapMonthLabels(heatmapWeeks(today))), zone).toEqual(reference.labels)
      })
    }
  })
})
