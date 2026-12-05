import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GOAL_TITLE,
  PROGRAM_EVIDENCE,
  PROGRAM_SAFETY,
  PROGRAM_STUDY_QUOTE,
  PROGRAM_WBTB_SAFETY,
  TASK_TITLE,
  dayCellLabel,
  homeUpcomingText,
  summaryLine,
  upcomingTitle,
  weekEffortText,
} from '../content/program'
import { FAQ, SAFETY_NOTES, TECHNIQUES } from '../content/techniques'
import {
  PROGRAM_DAILY_TASKS,
  PROGRAM_DAY_START_HOUR,
  PROGRAM_HOME_RESULT_DAYS,
  PROGRAM_SIGNS_TARGET,
  PROGRAM_WBTB_TARGET,
  PROGRAM_WEEK_GOALS,
  buildProgramView,
  programDayNumber,
  programDayStart,
  programPhase,
  programStartOptions,
  programToday,
  programWeekOfDay,
  type ProgramGoalId,
  type ProgramTaskId,
  type ProgramView,
} from './program'
import { defaultData } from './sanitize'
import { __resetStoreForTests, actions, getState } from './store'
import {
  DEFAULT_PLAN,
  PROGRAM_DAYS,
  type AppData,
  type DreamEntry,
  type PracticeLog,
  type PracticeType,
  type ProgramRcTarget,
  type ProgramState,
  type Settings,
  type SleepSession,
} from './types'

/** 로컬 시각 → ms (월은 1부터) */
function at(y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0): number {
  return new Date(y, m - 1, d, h, min, s, ms).getTime()
}

/** 2026년 12월의 로컬 시각 */
function dec(d: number, h = 12, min = 0, s = 0, ms = 0): number {
  return at(2026, 12, d, h, min, s, ms)
}

/** 프로그램 1일차 = 2026년 12월 1일 (화). N일차의 날짜는 12월 N일이에요. */
const START = '2026-12-01'

let seq = 0

function dream(date: string, lucid = false): DreamEntry {
  seq += 1
  return {
    id: `dream-${seq}`,
    date,
    createdAt: seq,
    updatedAt: seq,
    title: `꿈 ${seq}`,
    content: '',
    lucid,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
  }
}

function log(type: PracticeType, time: number): PracticeLog {
  seq += 1
  return { id: `log-${seq}`, at: time, type, durationSec: 30 }
}

function session(id: string, startedAt: number, woke: boolean, ended = true): SleepSession {
  return {
    id,
    startedAt,
    endedAt: ended ? startedAt + 7 * 3_600_000 : null,
    plan: DEFAULT_PLAN,
    wbtbAt: startedAt + 5 * 3_600_000,
    cueTimes: [],
    wbtbWokeAt: woke ? startedAt + 5 * 3_600_000 : null,
    backToSleepAt: null,
    techniques: ['wbtb'],
  }
}

/** 프로그램 상태. 현실 확인 목표 기록(rcTargets)은 따로 주지 않으면 비워 둡니다 (예전 데이터처럼 지금 설정을 따라요). */
function prog(startDate: string, manualDone: string[] = [], rcTargets: ProgramRcTarget[] = []): ProgramState {
  return { startDate, manualDone, rcTargets }
}

function makeData(
  patch: Partial<Omit<AppData, 'settings'>> & { settings?: Partial<Settings>; program?: ProgramState | null } = {},
): AppData {
  const base = defaultData()
  const { settings, program, ...rest } = patch
  return {
    ...base,
    ...rest,
    settings: {
      ...base.settings,
      onboarded: true,
      program: program === undefined ? prog(START) : program,
      ...settings,
    },
  }
}

/** 프로그램이 있다고 보고 계산 (없으면 테스트 실패) */
function viewOf(data: AppData, now: number): ProgramView {
  const view = buildProgramView(data, now)
  if (!view) throw new Error('프로그램 상태를 계산하지 못했어요')
  return view
}

function task(view: ProgramView, id: ProgramTaskId) {
  const found = view.tasks.find((t) => t.id === id)
  if (!found) throw new Error(`오늘 할 일에 ${id} 가 없어요`)
  return found
}

function goal(view: ProgramView, id: ProgramGoalId) {
  const found = view.goals.find((g) => g.id === id)
  if (!found) throw new Error(`목표에 ${id} 가 없어요`)
  return found
}

beforeEach(() => {
  seq = 0
})

describe('프로그램의 하루 (새벽 4시 경계)', () => {
  it('새벽 4시 전은 전날, 정각 4시부터는 그날이다', () => {
    expect(PROGRAM_DAY_START_HOUR).toBe(4)
    expect(programToday(dec(5, 3, 59, 59, 999))).toBe('2026-12-04')
    expect(programToday(dec(5, 4, 0, 0, 0))).toBe('2026-12-05')
    expect(programToday(dec(5, 0, 0))).toBe('2026-12-04')
    expect(programToday(dec(5, 23, 59, 59, 999))).toBe('2026-12-05')
    // 월과 해가 바뀌는 밤
    expect(programToday(dec(1, 2, 0))).toBe('2026-11-30')
    expect(programToday(at(2027, 1, 1, 3, 59))).toBe('2026-12-31')
    expect(programToday(at(2027, 1, 1, 4, 0))).toBe('2027-01-01')
  })

  it('하루의 시작은 그날 새벽 4시 정각이다', () => {
    expect(programDayStart('2026-12-05')).toBe(dec(5, 4, 0, 0, 0))
    expect(programDayStart('2027-01-01')).toBe(at(2027, 1, 1, 4))
    // 어떤 시각이든 그 시각이 속한 날의 구간 [시작, 다음 날 시작) 안에 있어야 합니다.
    for (const now of [dec(5, 3, 59, 59, 999), dec(5, 4), dec(5, 15, 30), dec(6, 0, 0), dec(6, 3, 59, 59, 999)]) {
      const today = programToday(now)
      expect(programDayStart(today)).toBeLessThanOrEqual(now)
      expect(programToday(programDayStart(today))).toBe(today)
      expect(programToday(programDayStart(today) - 1)).not.toBe(today)
    }
  })

  it('일차와 단계: 시작 전 · 1~14일차 · 끝난 뒤', () => {
    const program: ProgramState = prog(START)
    const cases: Array<[number, number, 'upcoming' | 'active' | 'finished']> = [
      [dec(1, 3, 59, 59, 999), 0, 'upcoming'],
      [dec(1, 4, 0, 0, 0), 1, 'active'],
      [dec(2, 3, 59, 59, 999), 1, 'active'],
      [dec(2, 4), 2, 'active'],
      [dec(8, 3, 59, 59, 999), 7, 'active'],
      [dec(8, 4), 8, 'active'],
      [dec(15, 3, 59, 59, 999), 14, 'active'],
      [dec(15, 4), 15, 'finished'],
    ]
    for (const [now, day, phase] of cases) {
      const today = programToday(now)
      expect(programDayNumber(program, today)).toBe(day)
      expect(programPhase(program, today)).toBe(phase)
    }
    expect(programWeekOfDay(1)).toBe(1)
    expect(programWeekOfDay(7)).toBe(1)
    expect(programWeekOfDay(8)).toBe(2)
    expect(programWeekOfDay(14)).toBe(2)
  })
})

describe('buildProgramView: 기본', () => {
  it('프로그램이 없거나 값이 올바르지 않으면 null', () => {
    expect(buildProgramView(defaultData(), dec(5))).toBeNull()
    expect(buildProgramView(makeData({ program: null }), dec(5))).toBeNull()
    expect(buildProgramView(makeData({ program: prog('내일') }), dec(5))).toBeNull()
    expect(buildProgramView(makeData({ program: prog('2026-02-30') }), dec(5))).toBeNull()
    expect(buildProgramView(makeData(), Number.NaN)).toBeNull()
    expect(buildProgramView(makeData(), Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('기록이 하나도 없어도 빈 값으로 안전하게 계산한다', () => {
    const view = viewOf(makeData(), dec(1, 9))
    expect(view.phase).toBe('active')
    expect(view.day).toBe(1)
    expect(view.week).toBe(1)
    expect(view.startDate).toBe('2026-12-01')
    expect(view.endDate).toBe('2026-12-14')
    expect(view.today).toBe('2026-12-01')
    expect(view.daysUntilStart).toBe(0)
    expect(view.daysSinceEnd).toBe(0)
    expect(view.tasks.map((t) => t.id)).toEqual(['journal', 'rc'])
    expect(view.tasks.every((t) => !t.done)).toBe(true)
    expect([view.tasksDone, view.tasksTotal]).toEqual([0, 2])
    expect(view.goals.map((g) => g.id)).toEqual(['w1-signs', 'w1-read-mild', 'w1-try-mild', 'w2-wbtb'])
    expect(view.goals.every((g) => !g.done)).toBe(true)
    expect(view.days).toHaveLength(PROGRAM_DAYS)
    expect(view.days.map((c) => c.date)).toEqual(
      Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`),
    )
    expect(view.days.map((c) => c.state)).toEqual(['today', ...Array.from({ length: 13 }, () => 'future')])
    expect(view.days.map((c) => c.tasksTotal)).toEqual([2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3])
    expect(view.days.every((c) => c.tasksDone === 0)).toBe(true)
    expect(view.weeks.map((w) => [w.week, w.startDate, w.endDate])).toEqual([
      [1, '2026-12-01', '2026-12-07'],
      [2, '2026-12-08', '2026-12-14'],
    ])
    expect(view.weeks.map((w) => [w.dreams, w.lucidDreams, w.journalDays, w.tasksDone, w.tasksTotal])).toEqual([
      [0, 0, 0, 0, 14],
      [0, 0, 0, 0, 21],
    ])
  })

  it('과제와 목표에는 제목·설명·열 화면이 들어 있다', () => {
    const view = viewOf(makeData({ settings: { rcPerDay: 5 } }), dec(9, 9))
    expect(view.tasks.map((t) => [t.id, t.title, t.route])).toEqual([
      ['journal', '꿈 일기 쓰기', '/journal/new'],
      ['rc', '현실 확인', '/practice/reality-check'],
      ['mild', '잠들기 전 MILD', '/practice/mild'],
    ])
    expect(task(view, 'journal').progress).toBeNull()
    expect(task(view, 'rc').progress).toEqual({ current: 0, target: 5 })
    expect(task(view, 'rc').detail).toBe('0/5회')
    expect(task(view, 'mild').progress).toBeNull()
    for (const t of view.tasks) expect(t.detail.trim()).not.toBe('')

    expect(view.goals.map((g) => [g.id, g.week, g.title, g.route, g.manual, g.optional])).toEqual([
      ['w1-signs', 1, '내 꿈 신호 3개 정하기', '/more/signs', false, false],
      ['w1-read-mild', 1, 'MILD 가이드 읽기', '/more/guide/mild', true, false],
      ['w1-try-mild', 1, 'MILD 한 번 연습해 보기', '/practice/mild', false, false],
      ['w2-wbtb', 2, 'WBTB를 이틀 밤 해 보기', '/sleep', false, true],
    ])
    expect(goal(view, 'w1-signs').progress).toEqual({ current: 0, target: PROGRAM_SIGNS_TARGET })
    expect(goal(view, 'w2-wbtb').progress).toEqual({ current: 0, target: PROGRAM_WBTB_TARGET })
    expect(goal(view, 'w2-wbtb').detail).toContain('건너뛰어도 괜찮아요')
    // 주차별 구성은 한 곳(PROGRAM_DAILY_TASKS, PROGRAM_WEEK_GOALS)에서 정합니다.
    expect(PROGRAM_DAILY_TASKS[1]).toEqual(['journal', 'rc'])
    expect(PROGRAM_DAILY_TASKS[2]).toEqual(['journal', 'rc', 'mild'])
    expect(PROGRAM_WEEK_GOALS[1]).toEqual(['w1-signs', 'w1-read-mild', 'w1-try-mild'])
    expect(PROGRAM_WEEK_GOALS[2]).toEqual(['w2-wbtb'])
  })
})

describe('buildProgramView: 단계와 주차 경계', () => {
  const data = makeData()

  it('시작 전(내일부터)에는 오늘 할 일이 없고 모든 칸이 아직 오지 않은 날이다', () => {
    const view = viewOf(data, dec(1, 3, 59, 59, 999))
    expect(view.phase).toBe('upcoming')
    expect(view.daysUntilStart).toBe(1)
    expect(view.day).toBe(1)
    expect(view.tasks).toEqual([])
    expect([view.tasksDone, view.tasksTotal]).toEqual([0, 0])
    expect(view.days.every((c) => c.state === 'future')).toBe(true)
    expect(viewOf(data, at(2026, 11, 28, 12)).daysUntilStart).toBe(3)
  })

  it('7일차와 8일차 사이: 새벽 4시에 2주차로 넘어가며 MILD 가 더해진다', () => {
    const before = viewOf(data, dec(8, 3, 59, 59, 999))
    expect([before.day, before.week]).toEqual([7, 1])
    expect(before.tasks.map((t) => t.id)).toEqual(['journal', 'rc'])
    const after = viewOf(data, dec(8, 4, 0, 0, 0))
    expect([after.day, after.week]).toEqual([8, 2])
    expect(after.tasks.map((t) => t.id)).toEqual(['journal', 'rc', 'mild'])
  })

  it('14일차와 15일차 사이: 새벽 4시에 끝난다', () => {
    const last = viewOf(data, dec(15, 3, 59, 59, 999))
    expect([last.phase, last.day, last.daysSinceEnd]).toEqual(['active', 14, 0])
    expect(last.days[13].state).toBe('today')
    const done = viewOf(data, dec(15, 4, 0, 0, 0))
    expect([done.phase, done.day, done.week, done.daysSinceEnd]).toEqual(['finished', 14, 2, 1])
    expect(done.tasks).toEqual([])
    expect(done.days.every((c) => c.state === 'past')).toBe(true)
    // 홈에 결과를 보여 주는 마지막 날과 그다음 날
    expect(viewOf(data, dec(14 + PROGRAM_HOME_RESULT_DAYS, 12)).daysSinceEnd).toBe(PROGRAM_HOME_RESULT_DAYS)
    expect(viewOf(data, dec(15 + PROGRAM_HOME_RESULT_DAYS, 12)).daysSinceEnd).toBe(PROGRAM_HOME_RESULT_DAYS + 1)
  })

  it('아주 오래전에 시작했거나 먼 훗날 시작하는 프로그램도 안전하다', () => {
    const old = viewOf(makeData({ program: prog('2020-01-01') }), dec(5))
    expect(old.phase).toBe('finished')
    expect(old.day).toBe(14)
    expect(old.endDate).toBe('2020-01-14')
    expect(old.daysSinceEnd).toBeGreaterThan(2000)
    expect(old.days.every((c) => c.state === 'past' && c.tasksDone === 0)).toBe(true)

    const far = viewOf(makeData({ program: prog('2031-03-01') }), dec(5))
    expect(far.phase).toBe('upcoming')
    expect(far.daysUntilStart).toBeGreaterThan(1000)
    expect(far.tasks).toEqual([])
  })
})

describe('buildProgramView: 매일 할 일', () => {
  it('꿈 일기: 그날 날짜로 기록한 꿈이 있어야 한다', () => {
    const data = makeData({ dreams: [dream('2026-12-03'), dream('2026-11-30'), dream('2026-12-15')] })
    expect(task(viewOf(data, dec(2, 12)), 'journal').done).toBe(false)
    expect(task(viewOf(data, dec(3, 12)), 'journal').done).toBe(true)
    // 자정을 넘겨도 새벽 4시 전까지는 3일차예요.
    expect(task(viewOf(data, dec(4, 3, 59)), 'journal').done).toBe(true)
    expect(task(viewOf(data, dec(4, 4, 0)), 'journal').done).toBe(false)
    const view = viewOf(data, dec(5, 12))
    expect(view.days.map((c) => c.tasksDone)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  })

  it('꿈 일기: 자정 넘어 다음 날 날짜로 적은 꿈은 그 날이 시작돼야 세어진다', () => {
    // 4일 새벽 2시(프로그램으로는 아직 3일차)에 4일 날짜로 적은 꿈
    const data = makeData({ dreams: [dream('2026-12-04')] })
    const night = viewOf(data, dec(4, 2, 0))
    expect(night.day).toBe(3)
    expect(task(night, 'journal').done).toBe(false)
    expect(night.days[3]).toMatchObject({ day: 4, state: 'future', tasksDone: 0 })
    expect(night.weeks[0].dreams).toBe(0)
    const morning = viewOf(data, dec(4, 4, 0))
    expect(morning.day).toBe(4)
    expect(task(morning, 'journal').done).toBe(true)
    expect(morning.weeks[0].dreams).toBe(1)
  })

  it('현실 확인: 그날 새벽 4시부터 다음 날 새벽 4시 전까지의 기록만 센다', () => {
    const data = makeData({
      settings: { rcPerDay: 3 },
      practice: [
        log('reality-check', dec(3, 3, 59, 59, 999)), // 2일차
        log('reality-check', dec(3, 4, 0, 0, 0)), // 3일차 (정각 4시)
        log('reality-check', dec(3, 23, 0)), // 3일차
        log('reality-check', dec(4, 3, 59, 59, 999)), // 3일차 (자정 넘어)
        log('reality-check', dec(4, 4, 0, 0, 0)), // 4일차
        // 다른 종류의 훈련은 현실 확인으로 세지 않습니다.
        log('mild', dec(3, 12)),
        log('ssild', dec(3, 12)),
        log('cue-training', dec(3, 12)),
      ],
    })
    const day3 = viewOf(data, dec(4, 3, 0))
    expect(day3.day).toBe(3)
    expect(task(day3, 'rc')).toMatchObject({ done: true, progress: { current: 3, target: 3 } })
    expect(task(day3, 'rc').detail).toBe('3/3회 · 오늘 목표를 채웠어요')
    expect(day3.days.slice(0, 4).map((c) => c.tasksDone)).toEqual([0, 0, 1, 0])

    const day4 = viewOf(data, dec(4, 5, 0))
    expect(task(day4, 'rc')).toMatchObject({ done: false, progress: { current: 1, target: 3 } })
    expect(task(day4, 'rc').detail).toBe('1/3회')
    // 2일차에는 한 번뿐이라 채우지 못했어요.
    expect(day4.days[1].tasksDone).toBe(0)
    expect(day4.days[2].tasksDone).toBe(1)
  })

  it('현실 확인: 1일차의 첫 순간부터 14일차의 마지막 순간까지만 프로그램의 날로 센다', () => {
    const doneByDay = (time: number): number[] =>
      viewOf(makeData({ settings: { rcPerDay: 1 }, practice: [log('reality-check', time)] }), dec(20)).days.map(
        (c) => c.tasksDone,
      )
    const none = new Array<number>(14).fill(0)
    // 시작 날짜의 새벽 4시 직전은 아직 프로그램 전이에요.
    expect(doneByDay(dec(1, 3, 59, 59, 999))).toEqual(none)
    expect(doneByDay(dec(1, 4, 0, 0, 0))).toEqual([1, ...none.slice(1)])
    // 14일차는 15일째 날짜의 새벽 4시 직전까지예요.
    expect(doneByDay(dec(15, 3, 59, 59, 999))).toEqual([...none.slice(1), 1])
    expect(doneByDay(dec(15, 4, 0, 0, 0))).toEqual(none)
  })

  it('현실 확인: 목표 횟수를 바꾸면 새 기준으로 다시 계산한다', () => {
    const practice = [log('reality-check', dec(3, 10)), log('reality-check', dec(3, 11)), log('reality-check', dec(3, 12))]
    const now = dec(3, 13)
    expect(task(viewOf(makeData({ practice, settings: { rcPerDay: 4 } }), now), 'rc')).toMatchObject({
      done: false,
      progress: { current: 3, target: 4 },
    })
    expect(task(viewOf(makeData({ practice, settings: { rcPerDay: 3 } }), now), 'rc').done).toBe(true)
    // 목표보다 많이 해도 횟수는 그대로 보여 줍니다.
    expect(task(viewOf(makeData({ practice, settings: { rcPerDay: 2 } }), now), 'rc')).toMatchObject({
      done: true,
      progress: { current: 3, target: 2 },
    })
    // 저장된 값이 이상해도 목표는 1 이상이에요.
    expect(task(viewOf(makeData({ practice, settings: { rcPerDay: 0 } }), now), 'rc').progress).toEqual({
      current: 3,
      target: 1,
    })
    expect(task(viewOf(makeData({ settings: { rcPerDay: Number.NaN } }), now), 'rc')).toMatchObject({
      done: false,
      progress: { current: 0, target: 1 },
    })
  })

  it('MILD: 2주차에만 할 일이고, 자정을 넘겨 한 것도 그날 몫이다', () => {
    const late = makeData({ practice: [log('mild', dec(10, 1, 30))] }) // 9일차 밤, 자정 넘어
    expect(task(viewOf(late, dec(10, 2, 0)), 'mild').done).toBe(true)
    expect(task(viewOf(late, dec(9, 22, 0)), 'mild').done).toBe(true)
    expect(task(viewOf(late, dec(10, 4, 0)), 'mild').done).toBe(false)

    // 9일 새벽 3시 59분의 MILD 는 8일차 몫이에요.
    const early = makeData({ practice: [log('mild', dec(9, 3, 59, 59, 999))] })
    expect(task(viewOf(early, dec(9, 12)), 'mild').done).toBe(false)
    expect(viewOf(early, dec(9, 12)).days[7].tasksDone).toBe(1)
    expect(task(viewOf(makeData({ practice: [log('mild', dec(9, 4, 0, 0, 0))] }), dec(9, 12)), 'mild').done).toBe(true)

    // SSILD 나 소리 신호 훈련은 MILD 로 세지 않습니다.
    const other = makeData({ practice: [log('ssild', dec(9, 12)), log('cue-training', dec(9, 12))] })
    expect(task(viewOf(other, dec(9, 13)), 'mild').done).toBe(false)

    // 1주차에는 MILD 를 해도 오늘 할 일에 없어요. (목표 'MILD 한 번 연습해 보기' 만 채워집니다)
    const weekOne = viewOf(makeData({ practice: [log('mild', dec(3, 22))] }), dec(3, 23))
    expect(weekOne.tasks.map((t) => t.id)).toEqual(['journal', 'rc'])
    expect(weekOne.days[2]).toMatchObject({ tasksDone: 0, tasksTotal: 2 })
    expect(goal(weekOne, 'w1-try-mild').done).toBe(true)
  })

  it('오늘 마친 할 일 수를 센다', () => {
    const data = makeData({
      settings: { rcPerDay: 1 },
      dreams: [dream('2026-12-09')],
      practice: [log('reality-check', dec(9, 10)), log('mild', dec(9, 23))],
    })
    expect([viewOf(data, dec(9, 9)).tasksDone, viewOf(data, dec(9, 9)).tasksTotal]).toEqual([3, 3])
    expect(viewOf(data, dec(9, 9)).days[8]).toMatchObject({ day: 9, state: 'today', tasksDone: 3, tasksTotal: 3 })
    expect([viewOf(data, dec(10, 9)).tasksDone, viewOf(data, dec(10, 9)).tasksTotal]).toEqual([0, 3])
    expect(viewOf(data, dec(10, 9)).days[8]).toMatchObject({ state: 'past', tasksDone: 3 })
  })
})

describe('buildProgramView: 주간 목표', () => {
  it('내 꿈 신호: 3개 이상이면 완료, 진행 수치는 목표를 넘지 않는다', () => {
    const now = dec(2)
    expect(goal(viewOf(makeData({ settings: { mySigns: ['학교', '물'] } }), now), 'w1-signs')).toMatchObject({
      done: false,
      progress: { current: 2, target: 3 },
    })
    expect(goal(viewOf(makeData({ settings: { mySigns: ['학교', '물', '시계'] } }), now), 'w1-signs').done).toBe(true)
    expect(
      goal(viewOf(makeData({ settings: { mySigns: ['학교', '물', '시계', '비행', '옛집'] } }), now), 'w1-signs'),
    ).toMatchObject({ done: true, progress: { current: 3, target: 3 } })
  })

  it('MILD 가이드 읽기: 직접 체크한 것만 완료다', () => {
    const now = dec(2)
    expect(goal(viewOf(makeData(), now), 'w1-read-mild').done).toBe(false)
    expect(
      goal(viewOf(makeData({ program: prog(START, ['다른-과제']) }), now), 'w1-read-mild').done,
    ).toBe(false)
    const checked = viewOf(makeData({ program: prog(START, ['w1-read-mild']) }), now)
    expect(goal(checked, 'w1-read-mild')).toMatchObject({ done: true, manual: true })
    // 직접 체크는 다른 목표에 영향을 주지 않아요.
    expect(checked.goals.filter((g) => g.done).map((g) => g.id)).toEqual(['w1-read-mild'])
  })

  it('MILD 한 번 연습: 1일차 새벽 4시 이후의 MILD 기록이 있어야 한다', () => {
    const now = dec(5)
    expect(goal(viewOf(makeData({ practice: [log('mild', dec(1, 3, 59, 59, 999))] }), now), 'w1-try-mild').done).toBe(false)
    expect(goal(viewOf(makeData({ practice: [log('mild', at(2026, 11, 20, 23))] }), now), 'w1-try-mild').done).toBe(false)
    expect(goal(viewOf(makeData({ practice: [log('mild', dec(1, 4, 0, 0, 0))] }), now), 'w1-try-mild').done).toBe(true)
    expect(goal(viewOf(makeData({ practice: [log('ssild', dec(2, 23))] }), now), 'w1-try-mild').done).toBe(false)
    // 2주차에 처음 해 봐도, 프로그램이 끝난 뒤에 봐도 완료로 남아요.
    const lateData = makeData({ practice: [log('mild', dec(12, 23))] })
    expect(goal(viewOf(lateData, dec(13)), 'w1-try-mild').done).toBe(true)
    expect(goal(viewOf(lateData, dec(20)), 'w1-try-mild').done).toBe(true)
  })

  it('WBTB: 2주차에 시작한 수면 중 실제로 깬 밤만, 진행 중인 수면도 함께 센다', () => {
    const sessions = [
      session('a', dec(8, 3, 59, 59, 999), true), // 7일차 밤 → 세지 않음
      session('b', dec(8, 4, 0, 0, 0), true), // 8일차 → 셈
      session('c', dec(14, 23, 30), false), // 깨지 않음 → 세지 않음
      session('e', dec(15, 4, 0, 0, 0), true), // 15일차 → 세지 않음
      session('f', dec(3, 23, 0), true), // 1주차 → 세지 않음
    ]
    const now = dec(15, 3, 59, 59, 999)
    const one = viewOf(makeData({ sessions }), now)
    expect(goal(one, 'w2-wbtb')).toMatchObject({ done: false, progress: { current: 1, target: 2 } })
    expect(goal(one, 'w2-wbtb').detail).toBe('1/2밤 · 선택 목표예요. 건너뛰어도 괜찮아요')

    // 14일차 밤(15일 새벽 3시 59분)에 시작해 지금 진행 중인 수면
    const active = session('d', dec(15, 3, 59, 59, 999), true, false)
    const two = viewOf(makeData({ sessions, activeSession: active }), now)
    expect(goal(two, 'w2-wbtb')).toMatchObject({ done: true, progress: { current: 2, target: 2 } })

    // 진행 중인 수면이라도 아직 깨지 않았으면 세지 않습니다.
    const asleep = viewOf(makeData({ sessions, activeSession: session('d', dec(14, 23), false, false) }), now)
    expect(goal(asleep, 'w2-wbtb').progress).toEqual({ current: 1, target: 2 })

    // 같은 수면이 기록과 진행 중 양쪽에 있어도 한 번만 세요.
    const twice = viewOf(makeData({ sessions, activeSession: session('b', dec(8, 4), true, false) }), now)
    expect(goal(twice, 'w2-wbtb').progress).toEqual({ current: 1, target: 2 })

    // 세 밤을 해도 진행 수치는 목표(이틀)를 넘지 않아요.
    const many = viewOf(
      makeData({ sessions: [...sessions, session('g', dec(10, 23), true), session('h', dec(12, 23), true)] }),
      now,
    )
    expect(goal(many, 'w2-wbtb')).toMatchObject({ done: true, progress: { current: 2, target: 2 } })
  })
})

describe('buildProgramView: 14일 칸과 요약', () => {
  const data = makeData({
    settings: { rcPerDay: 1 },
    dreams: [
      dream('2026-11-30'), // 시작 전
      dream('2026-12-01', true), // 1일차 아침: 첫 밤 전이라 요약의 꿈 수와 꿈을 기록한 날에는 들지 않아요 (1일차의 꿈 일기 칸은 체크돼요)
      dream('2026-12-01'),
      dream('2026-12-03'),
      dream('2026-12-07', true),
      dream('2026-12-08'),
      dream('2026-12-14', true),
      dream('2026-12-15', true), // 14일차 밤 다음 날 아침: 2주차 꿈으로 셉니다
      dream('2026-12-16', true), // 끝난 뒤
    ],
    practice: [log('reality-check', dec(2, 12)), log('reality-check', dec(9, 12)), log('mild', dec(9, 22))],
  })

  it('지난 날 · 오늘 · 아직 오지 않은 날을 나누고, 날마다 마친 할 일을 센다', () => {
    const view = viewOf(data, dec(5, 12))
    expect(view.days.map((c) => c.state)).toEqual([
      'past',
      'past',
      'past',
      'past',
      'today',
      ...Array.from({ length: 9 }, () => 'future'),
    ])
    expect(view.days.map((c) => c.week)).toEqual([1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2])
    expect(view.days.map((c) => c.day)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1))
    // 아직 오지 않은 날(7일 등)의 기록은 미리 세지 않습니다.
    expect(view.days.map((c) => c.tasksDone)).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    // 요약의 꿈과 꿈을 기록한 날은 밤 다음 날 아침(2일차~)의 것만, 아직 오지 않은 아침은 빼고 셉니다: 12월 3일 한 편
    expect(view.weeks[0]).toMatchObject({ dreams: 1, lucidDreams: 0, journalDays: 1, tasksDone: 3, tasksTotal: 14 })
    expect(view.weeks[1]).toMatchObject({ dreams: 0, lucidDreams: 0, journalDays: 0, tasksDone: 0, tasksTotal: 21 })
  })

  it('끝난 뒤에는 두 주의 내 기록을 센다 (프로그램 날짜 밖의 꿈은 빼고)', () => {
    const view = viewOf(data, dec(20, 12))
    expect(view.phase).toBe('finished')
    expect(view.days.map((c) => c.tasksDone)).toEqual([1, 1, 1, 0, 0, 0, 1, 1, 2, 0, 0, 0, 0, 1])
    expect(view.weeks[0]).toEqual({
      week: 1,
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      // 12월 2일 ~ 8일 아침: 3일, 7일(자각몽), 8일 (꿈을 기록한 날도 이 세 날)
      dreams: 3,
      lucidDreams: 1,
      dreamsFrom: '2026-12-02',
      dreamsTo: '2026-12-08',
      journalDays: 3,
      tasksDone: 4,
      tasksTotal: 14,
    })
    expect(view.weeks[1]).toEqual({
      week: 2,
      startDate: '2026-12-08',
      endDate: '2026-12-14',
      // 12월 9일 ~ 15일 아침: 14일(자각몽), 15일(자각몽) (꿈을 기록한 날도 이 두 날)
      dreams: 2,
      lucidDreams: 2,
      dreamsFrom: '2026-12-09',
      dreamsTo: '2026-12-15',
      journalDays: 2,
      tasksDone: 4,
      tasksTotal: 21,
    })
    expect(summaryLine(view.weeks)).toBe('1주차: 꿈 3편 · 자각몽 1회 / 2주차: 꿈 2편 · 자각몽 2회')
    expect(weekEffortText(view.weeks[0], 7)).toBe('꿈을 기록한 날 3/7일 · 마친 할 일 4/14개')
  })
})

describe('buildProgramView: 현실 확인 목표가 바뀐 경우', () => {
  /** 1~7일차: 날마다 꿈을 기록하고 현실 확인을 세 번(10시 · 14시 · 18시) 했어요. */
  const weekOne = {
    dreams: Array.from({ length: 7 }, (_, i) => dream(`2026-12-0${i + 1}`)),
    practice: Array.from({ length: 7 }, (_, i) => [10, 14, 18].map((h) => log('reality-check', dec(i + 1, h)))).flat(),
  }

  it('9일차에 목표를 올려도 지난 날은 그날의 목표로 판단한다', () => {
    const program = prog(START, [], [
      { from: START, target: 3 },
      { from: '2026-12-09', target: 8 },
    ])
    const view = viewOf(makeData({ ...weekOne, program, settings: { rcPerDay: 8 } }), dec(9, 12))
    expect(view.days.slice(0, 7).map((c) => c.tasksDone)).toEqual([2, 2, 2, 2, 2, 2, 2])
    // 꿈을 기록한 날은 꿈 수와 같은 아침(12월 2일 ~ 8일)으로 세요. 8일 아침의 꿈은 아직 없어요.
    expect(weekEffortText(view.weeks[0], 7)).toBe('꿈을 기록한 날 6/7일 · 마친 할 일 14/14개')
    // 오늘은 바뀐 설정을 따릅니다.
    expect(task(view, 'rc').progress).toEqual({ current: 0, target: 8 })
  })

  it('목표를 낮춰도 지난 날이 부풀지 않는다', () => {
    const practice = Array.from({ length: 7 }, (_, i) => log('reality-check', dec(i + 1, 10)))
    const program = prog(START, [], [
      { from: START, target: 3 },
      { from: '2026-12-09', target: 1 },
    ])
    const view = viewOf(makeData({ dreams: weekOne.dreams, practice, program, settings: { rcPerDay: 1 } }), dec(9, 12))
    expect(view.days.slice(0, 7).map((c) => c.tasksDone)).toEqual([1, 1, 1, 1, 1, 1, 1])
    expect(view.weeks[0].tasksDone).toBe(7)
  })

  it('목표 기록이 없거나(예전 데이터) 그날보다 늦게 시작하면 지금 설정을 쓴다', () => {
    const old = viewOf(makeData({ ...weekOne, settings: { rcPerDay: 3 } }), dec(9, 12))
    expect(old.days.slice(0, 7).map((c) => c.tasksDone)).toEqual([2, 2, 2, 2, 2, 2, 2])
    // 5일차부터의 기록만 있으면 1~4일차는 지금 설정(8회)으로 봅니다. 순서가 뒤섞여 있어도 날짜로 고릅니다.
    const program = prog(START, [], [
      { from: '2026-12-08', target: 8 },
      { from: '2026-12-05', target: 3 },
    ])
    const view = viewOf(makeData({ ...weekOne, program, settings: { rcPerDay: 8 } }), dec(9, 12))
    expect(view.days.slice(0, 7).map((c) => c.tasksDone)).toEqual([1, 1, 1, 1, 2, 2, 2])
  })

  it('오늘과 앞으로의 날은 언제나 지금 설정을 따른다 (현실 확인 화면의 목표와 같게)', () => {
    const program = prog(START, [], [{ from: START, target: 3 }])
    const view = viewOf(makeData({ program, settings: { rcPerDay: 5 } }), dec(3, 12))
    expect(task(view, 'rc').progress).toEqual({ current: 0, target: 5 })
    expect(viewOf(makeData({ program, settings: { rcPerDay: 5 } }), at(2026, 11, 30, 12)).tasks).toEqual([])
  })

  it('설정 화면에서 목표를 바꾸면 그날부터 새 목표를 쓴다 (저장소와 함께)', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      __resetStoreForTests()
      vi.setSystemTime(dec(1, 9))
      actions.updateSettings({ rcPerDay: 3 })
      actions.startProgram(START)
      __resetStoreForTests({ ...getState(), dreams: weekOne.dreams, practice: weekOne.practice })
      vi.setSystemTime(dec(9, 12))
      actions.updateSettings({ rcPerDay: 8 })
      const view = viewOf(getState(), dec(9, 12))
      expect(view.days.slice(0, 7).map((c) => c.tasksDone)).toEqual([2, 2, 2, 2, 2, 2, 2])
      expect(task(view, 'rc').progress).toEqual({ current: 0, target: 8 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('buildProgramView: 요약의 꿈은 밤 다음 날 아침의 기록', () => {
  it('마지막 밤 다음 날 아침의 자각몽도 2주차 요약에 든다', () => {
    const data = makeData({
      dreams: [dream('2026-12-01'), dream('2026-12-15', true)],
      practice: [log('mild', dec(14, 23))],
    })
    for (const now of [dec(15, 9), dec(20, 9)]) {
      const view = viewOf(data, now)
      expect(view.phase).toBe('finished')
      expect(view.days[13].tasksDone).toBe(1)
      expect(summaryLine(view.weeks)).toBe('1주차: 꿈 0편 · 자각몽 0회 / 2주차: 꿈 1편 · 자각몽 1회')
      // 1일차 아침의 꿈(첫 밤 전)은 꿈 수에도, 꿈을 기록한 날에도 들지 않아요. (1일차의 꿈 일기 칸은 체크돼요)
      expect(view.weeks.map((w) => w.journalDays)).toEqual([0, 1])
      expect(view.days[0].tasksDone).toBe(1)
    }
  })

  it('1주차는 2~8일차, 2주차는 9~15일차 날짜의 꿈을 센다', () => {
    const data = makeData({
      dreams: [dream('2026-12-01'), dream('2026-12-02'), dream('2026-12-08', true), dream('2026-12-09'), dream('2026-12-16')],
    })
    const view = viewOf(data, dec(20))
    expect(view.weeks.map((w) => [w.dreamsFrom, w.dreamsTo, w.dreams, w.lucidDreams])).toEqual([
      ['2026-12-02', '2026-12-08', 2, 1],
      ['2026-12-09', '2026-12-15', 1, 0],
    ])
    // 꿈을 기록한 날도 꿈과 같은 아침(2~8일차, 9~15일차 날짜)으로 셉니다.
    expect(view.weeks.map((w) => w.journalDays)).toEqual([2, 1])
  })

  it('꿈을 기록한 날도 꿈과 같은 아침으로 세어, 꿈 수보다 많아지지 않는다', () => {
    // 1일차 아침의 꿈과 8일차 아침의 자각몽: 1주차는 꿈 1편에 기록한 날 1일, 2주차는 둘 다 0
    const sparse = viewOf(makeData({ dreams: [dream('2026-12-01'), dream('2026-12-08', true)] }), dec(16, 10))
    expect(sparse.weeks.map((w) => [w.dreams, w.lucidDreams, w.journalDays])).toEqual([
      [1, 1, 1],
      [0, 0, 0],
    ])

    // 1~14일차에 하루도 빠짐없이 적고, 15일차 아침의 꿈을 적기 전에 결과를 연 경우: 2주차는 6편에 6일
    const daily = Array.from({ length: 14 }, (_, i) => dream(`2026-12-${String(i + 1).padStart(2, '0')}`))
    const before = viewOf(makeData({ dreams: daily }), dec(15, 7))
    expect(before.phase).toBe('finished')
    expect(before.weeks.map((w) => [w.dreams, w.journalDays])).toEqual([
      [7, 7],
      [6, 6],
    ])
    for (const week of before.weeks) expect(week.journalDays).toBeLessThanOrEqual(week.dreams)
    // 할 일 칸(그 주의 날)은 그대로라 14일 모두 꿈 일기가 체크돼요.
    expect(before.days.every((c) => c.tasksDone >= 1)).toBe(true)
  })
})

describe('buildProgramView: MILD 는 그 밤의 몫', () => {
  /** 9일차(12월 9일) 밤 11시에 시작한 수면. WBTB 로 10일 새벽 4시 20분에 깼어요. */
  const night9 = (ended = true): SleepSession => ({
    ...session('night-9', dec(9, 23), true, ended),
    wbtbAt: dec(10, 4, 20),
    wbtbWokeAt: dec(10, 4, 20),
  })

  it('수면 모드를 켜 둔 채 새벽 4시가 지나 깨서 한 MILD 는 전날 밤 몫이다', () => {
    const data = makeData({ sessions: [night9()], practice: [log('mild', dec(10, 4, 30))] })
    const view = viewOf(data, dec(10, 5))
    expect(view.day).toBe(10)
    expect(view.days[8].tasksDone).toBe(1)
    expect(task(view, 'mild').done).toBe(false)
    // 아직 끝내지 않은 수면이어도 같아요.
    const active = makeData({ activeSession: night9(false), practice: [log('mild', dec(10, 4, 30))] })
    expect(viewOf(active, dec(10, 5)).days[8].tasksDone).toBe(1)
    expect(task(viewOf(active, dec(10, 5)), 'mild').done).toBe(false)
  })

  it('수면 밖에서 한 MILD 는 새벽 4시 규칙을 그대로 따른다', () => {
    // 수면을 끝낸 뒤(오전 6시)에 한 MILD, 낮에 한 MILD 는 그날 몫이에요.
    const ended = { ...night9(), endedAt: dec(10, 5, 30) }
    for (const time of [dec(10, 6), dec(10, 10), dec(10, 13)]) {
      const view = viewOf(makeData({ sessions: [ended], practice: [log('mild', time)] }), dec(10, 22))
      expect(task(view, 'mild').done).toBe(true)
      expect(view.days[8].tasksDone).toBe(0)
    }
    // 같은 날 밤에 시작한 수면 안의 MILD (자정 전) 도 그날 몫이에요.
    const view = viewOf(makeData({ sessions: [night9()], practice: [log('mild', dec(9, 23, 30))] }), dec(9, 23, 45))
    expect(task(view, 'mild').done).toBe(true)
  })

  it('끝내지 않고 둔 수면이라도 다음 날 낮 12시부터의 MILD 는 그날 몫이다', () => {
    const data = makeData({ activeSession: night9(false), practice: [log('mild', dec(10, 12, 0))] })
    const view = viewOf(data, dec(10, 13))
    expect(task(view, 'mild').done).toBe(true)
    expect(view.days[8].tasksDone).toBe(0)
  })

  it('14일차 밤의 MILD 는 15일 새벽 4시가 지나도 14일차 몫이다 (낮 12시 전까지)', () => {
    const night14 = { ...session('night-14', dec(14, 23), true, false), wbtbWokeAt: dec(15, 4, 20) }
    const counted = viewOf(makeData({ activeSession: night14, practice: [log('mild', dec(15, 4, 30))] }), dec(15, 5))
    expect(counted.phase).toBe('finished')
    expect(counted.days[13].tasksDone).toBe(1)
    expect(counted.weeks[1].tasksDone).toBe(1)
    const late = viewOf(makeData({ activeSession: night14, practice: [log('mild', dec(15, 12, 0))] }), dec(15, 13))
    expect(late.days[13].tasksDone).toBe(0)
    // 수면 밖이면 15일 새벽의 MILD 는 프로그램 밖이에요.
    const outside = viewOf(makeData({ practice: [log('mild', dec(15, 4, 30))] }), dec(15, 5))
    expect(outside.days[13].tasksDone).toBe(0)
  })
})

describe('buildProgramView: WBTB 는 밤마다 한 번', () => {
  it('한 밤에 수면을 두 번 시작해 두 번 깼어도 한 밤으로 센다', () => {
    const a: SleepSession = { ...session('a', dec(9, 22), true), wbtbWokeAt: dec(10, 1), endedAt: dec(10, 1, 5) }
    const b: SleepSession = { ...session('b', dec(10, 1, 10), true, false), wbtbWokeAt: dec(10, 4, 10) }
    const view = viewOf(makeData({ sessions: [a], activeSession: b }), dec(10, 4, 15))
    expect(goal(view, 'w2-wbtb')).toMatchObject({ done: false, progress: { current: 1, target: 2 } })
    expect(goal(view, 'w2-wbtb').detail).toBe('1/2밤 · 선택 목표예요. 건너뛰어도 괜찮아요')
  })
})

describe('buildProgramView: 시작 날짜의 새벽', () => {
  it('자정~새벽 4시에 달력으로는 이미 시작 날짜면 알려 준다', () => {
    const data = makeData({ program: prog('2026-12-06') })
    expect(viewOf(data, dec(5, 23, 59)).startsToday).toBe(false)
    expect(viewOf(data, dec(6, 0, 30))).toMatchObject({ phase: 'upcoming', daysUntilStart: 1, startsToday: true })
    expect(viewOf(data, dec(6, 3, 59, 59, 999)).startsToday).toBe(true)
    expect(viewOf(data, dec(6, 4)).startsToday).toBe(false)
    expect(viewOf(makeData({ program: prog('2026-12-07') }), dec(6, 0, 30)).startsToday).toBe(false)
    expect(upcomingTitle(1, true)).toBe('새벽 4시에 시작해요')
    expect(homeUpcomingText(1, true)).toBe('새벽 4시에 2주 프로그램이 시작돼요')
    expect(upcomingTitle(1, false)).toBe('내일부터 시작해요')
    expect(homeUpcomingText(3, false)).toBe('3일 뒤에 2주 프로그램이 시작돼요')
  })
})

describe('시작 · 다시 시작', () => {
  beforeEach(() => {
    __resetStoreForTests()
  })

  it('저녁 6시부터 새벽 4시 전까지는 내일부터 시작하기를 먼저 권한다', () => {
    expect(programStartOptions(dec(5, 4, 0))).toEqual({ today: '2026-12-05', tomorrow: '2026-12-06', preferTomorrow: false })
    expect(programStartOptions(dec(5, 17, 59, 59, 999)).preferTomorrow).toBe(false)
    expect(programStartOptions(dec(5, 18, 0, 0, 0))).toEqual({
      today: '2026-12-05',
      tomorrow: '2026-12-06',
      preferTomorrow: true,
    })
    expect(programStartOptions(dec(5, 23, 59)).preferTomorrow).toBe(true)
    // 자정을 넘긴 새벽: '오늘' 은 아직 전날이고, '내일' 이 곧 밝을 아침이에요.
    expect(programStartOptions(dec(6, 3, 59, 59, 999))).toEqual({
      today: '2026-12-05',
      tomorrow: '2026-12-06',
      preferTomorrow: true,
    })
    // 월말과 연말
    expect(programStartOptions(at(2026, 12, 31, 20))).toMatchObject({ today: '2026-12-31', tomorrow: '2027-01-01' })
    expect(programStartOptions(at(2027, 3, 1, 1))).toMatchObject({ today: '2027-02-28', tomorrow: '2027-03-01' })
  })

  it('오늘부터 시작하면 바로 1일차, 내일부터 시작하면 새벽 4시에 1일차가 된다', () => {
    const now = dec(5, 21, 0)
    const options = programStartOptions(now)

    actions.startProgram(options.today)
    const today = viewOf(getState(), now)
    expect([today.phase, today.day, today.startDate, today.endDate]).toEqual(['active', 1, '2026-12-05', '2026-12-18'])

    actions.startProgram(options.tomorrow)
    const waiting = viewOf(getState(), now)
    expect([waiting.phase, waiting.daysUntilStart, waiting.startDate]).toEqual(['upcoming', 1, '2026-12-06'])
    expect(waiting.tasks).toEqual([])
    expect(viewOf(getState(), dec(6, 3, 59, 59, 999)).phase).toBe('upcoming')
    const started = viewOf(getState(), dec(6, 4, 0, 0, 0))
    expect([started.phase, started.day]).toEqual(['active', 1])
    expect(started.tasks.map((t) => t.id)).toEqual(['journal', 'rc'])
  })

  it('다시 시작하면 직접 체크한 것과 예전 기록으로 채워진 것이 새로 시작된다', () => {
    actions.startProgram(START)
    actions.setProgramTaskDone('w1-read-mild', true)
    actions.updateSettings({ mySigns: ['학교', '물', '시계'] })
    __resetStoreForTests({
      ...getState(),
      practice: [log('mild', dec(9, 23)), log('reality-check', dec(9, 12))],
      sessions: [session('a', dec(9, 23), true), session('b', dec(10, 23), true)],
      dreams: [dream('2026-12-09')],
    })
    const now = dec(11, 12)
    const before = viewOf(getState(), now)
    expect(before.day).toBe(11)
    expect(before.goals.map((g) => g.done)).toEqual([true, true, true, true])
    expect(before.weeks[1].dreams).toBe(1)

    actions.startProgram(programStartOptions(now).today)
    // 새로 시작하면 현실 확인 목표 기록도 그날의 설정 하나로 새로 시작해요.
    expect(getState().settings.program).toEqual({
      startDate: '2026-12-11',
      manualDone: [],
      rcTargets: [{ from: '2026-12-11', target: getState().settings.rcPerDay }],
    })
    const after = viewOf(getState(), now)
    expect([after.phase, after.day, after.week]).toEqual(['active', 1, 1])
    // 내 꿈 신호는 설정에 그대로 있으므로 완료, 나머지는 새 프로그램 기간의 기록이 없으니 미완료
    expect(after.goals.map((g) => [g.id, g.done])).toEqual([
      ['w1-signs', true],
      ['w1-read-mild', false],
      ['w1-try-mild', false],
      ['w2-wbtb', false],
    ])
    expect(after.days.every((c) => c.tasksDone === 0)).toBe(true)
    expect(after.weeks.map((w) => w.dreams)).toEqual([0, 0])

    actions.endProgram()
    expect(buildProgramView(getState(), now)).toBeNull()
  })
})

describe('서머타임이 있는 시간대', () => {
  // 테스트는 Node 위에서 돌지만 앱의 타입 설정에는 Node 타입이 없어서, 필요한 만큼만 적어 둡니다.
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
  const original = env.TZ
  /** 실행 환경이 시간대를 바꿔 주지 않으면(드문 경우) 아래 두 테스트는 건너뛰고, 첫 테스트가 그 사실을 알려 줍니다. */
  let switched = false

  beforeAll(() => {
    env.TZ = 'America/New_York'
    // 2026년 3월 8일 새벽 2시에 한 시간 건너뛰고, 11월 1일 새벽 2시에 한 시간 되돌아갑니다.
    switched = at(2026, 3, 8, 12) - at(2026, 3, 7, 12) === 23 * 3_600_000
  })

  afterAll(() => {
    if (original === undefined) delete env.TZ
    else env.TZ = original
  })

  it('시간대를 바꿔 확인할 수 있는 환경이다', () => {
    expect(switched).toBe(true)
  })

  it('한 시간이 사라지는 날에도 하루의 경계는 새벽 4시다', (ctx) => {
    if (!switched) ctx.skip()
    // 3월 7일의 하루는 23시간이에요. 24시간을 더했다면 8일 새벽 5시까지가 7일로 잡혔을 거예요.
    expect(programDayStart('2026-03-08') - programDayStart('2026-03-07')).toBe(23 * 3_600_000)
    expect(programToday(at(2026, 3, 8, 3, 59, 59, 999))).toBe('2026-03-07')
    expect(programToday(at(2026, 3, 8, 4, 0, 0, 0))).toBe('2026-03-08')
    expect(programToday(at(2026, 3, 8, 4, 30))).toBe('2026-03-08')

    const data = makeData({
      program: prog('2026-03-07'),
      settings: { rcPerDay: 1 },
      practice: [log('reality-check', at(2026, 3, 8, 4, 30))],
    })
    const view = viewOf(data, at(2026, 3, 8, 4, 30))
    expect(view.day).toBe(2)
    expect(view.days.slice(0, 2).map((c) => c.tasksDone)).toEqual([0, 1])
    expect(task(view, 'rc').done).toBe(true)
    expect(viewOf(data, at(2026, 3, 8, 3, 30)).day).toBe(1)
  })

  it('한 시간이 되풀이되는 날에도 하루의 경계는 새벽 4시다', (ctx) => {
    if (!switched) ctx.skip()
    // 10월 31일의 하루는 25시간이에요. 24시간을 더했다면 11월 1일 새벽 3시부터가 1일로 잡혔을 거예요.
    expect(programDayStart('2026-11-01') - programDayStart('2026-10-31')).toBe(25 * 3_600_000)
    expect(programToday(at(2026, 11, 1, 3, 30))).toBe('2026-10-31')
    expect(programToday(at(2026, 11, 1, 4, 0))).toBe('2026-11-01')

    const data = makeData({
      program: prog('2026-10-31'),
      settings: { rcPerDay: 1 },
      practice: [log('reality-check', at(2026, 11, 1, 3, 30))],
    })
    const view = viewOf(data, at(2026, 11, 1, 12))
    expect(view.day).toBe(2)
    expect(view.days.slice(0, 2).map((c) => c.tasksDone)).toEqual([1, 0])
    // 14일이 지나는 동안 날짜가 하루도 밀리지 않아요.
    expect(view.days.map((c) => c.date)[13]).toBe('2026-11-13')
    expect(view.endDate).toBe('2026-11-13')
    expect(viewOf(data, at(2026, 11, 14, 3, 59)).phase).toBe('active')
    expect(viewOf(data, at(2026, 11, 14, 4, 0)).phase).toBe('finished')
  })
})

describe('프로그램 문구', () => {
  const guideText = [
    ...FAQ.flatMap((item) => [item.q, item.a]),
    ...SAFETY_NOTES,
    ...TECHNIQUES.flatMap((t) => [t.evidenceSummary, t.whenToUse, ...t.steps, ...t.tips, ...t.cautions]),
  ].join('\n')

  it('연구 수치가 든 문장은 가이드에 있는 문장 그대로다', () => {
    expect(guideText).toContain(PROGRAM_STUDY_QUOTE)
    // 그 문장 말고는 프로그램 소개에 수치(%)를 새로 적지 않습니다.
    const own = PROGRAM_EVIDENCE.paragraphs.filter((p) => p !== PROGRAM_STUDY_QUOTE)
    expect(own.length).toBe(PROGRAM_EVIDENCE.paragraphs.length - 1)
    for (const paragraph of own) expect(paragraph).not.toMatch(/[%\d]/)
    expect(PROGRAM_EVIDENCE.honest).not.toContain('%')
    // 가까이 풀어 쓴 문장의 뼈대가 가이드에 그대로 있는지
    expect(guideText).toContain('MILD의 효과를 확인한 대규모 연구 두 편')
    expect(guideText).toContain('WBTB와 함께 진행됐어요')
    expect(guideText).toContain('사람마다 달라요')
    expect(PROGRAM_EVIDENCE.honest).toContain('사람마다 달라요')
    expect(PROGRAM_EVIDENCE.honest).toContain('자각몽을 꾸지 못할 수 있어요')
  })

  it('안전 안내는 가이드의 문장을 그대로 가져온다', () => {
    expect(PROGRAM_SAFETY).toHaveLength(3)
    for (const note of PROGRAM_SAFETY) expect(SAFETY_NOTES).toContain(note)
    expect(SAFETY_NOTES).toContain(PROGRAM_WBTB_SAFETY)
    expect(PROGRAM_WBTB_SAFETY).toContain('WBTB는 잠을 끊는 방법이에요')
    expect(PROGRAM_WBTB_SAFETY).toContain('매일 밤 하지 말고')
    expect(PROGRAM_WBTB_SAFETY).toContain('일주일에 한두 번만')
  })

  it('제목에 적힌 개수는 계산에 쓰는 목표와 같다', () => {
    expect(GOAL_TITLE['w1-signs']).toContain(`${PROGRAM_SIGNS_TARGET}개`)
    expect(PROGRAM_WBTB_TARGET).toBe(2)
    expect(GOAL_TITLE['w2-wbtb']).toContain('이틀')
    expect(Object.keys(TASK_TITLE).sort()).toEqual(['journal', 'mild', 'rc'])
  })

  it('14일 칸을 읽어 주는 말', () => {
    expect(dayCellLabel(3, '12월 3일 (목)', 'partial', 1, 2)).toBe('3일차, 12월 3일 (목), 할 일 2개 중 1개 완료')
    expect(dayCellLabel(5, '12월 5일 (토)', 'today', 0, 2)).toBe('5일차, 12월 5일 (토), 오늘, 할 일 2개 중 0개 완료')
    expect(dayCellLabel(9, '12월 9일 (수)', 'future', 0, 3)).toBe('9일차, 12월 9일 (수), 아직 오지 않은 날')
  })
})
