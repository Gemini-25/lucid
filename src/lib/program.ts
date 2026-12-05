/**
 * 2주 훈련 프로그램 계산 (순수 함수).
 * 무엇을 하는 프로그램인지(과제 문구)는 content/program.ts, 화면은 features/program 에 있습니다.
 *
 * 프로그램은 앱에 이미 있는 기록(꿈 일기, 훈련 기록, 수면 기록)만 보고 완료 여부를 계산합니다.
 * 따로 저장하는 것은 시작 날짜와, 직접 체크하는 목표의 완료 표시뿐이에요.
 */
import { GOAL_TITLE, TASK_TITLE, goalDetail, taskDetail } from '../content/program'
import { addDays, daysBetween, fromDateKey, isDateKey, toDateKey } from './dates'
import { PROGRAM_DAYS, type AppData, type ProgramState } from './types'

/**
 * 프로그램의 하루는 새벽 4시에 바뀝니다.
 * 자정을 넘겨 잠자리에 드는 사람이 잠들기 전에 한 훈련이 '오늘' 몫으로 세어지게 하기 위함이에요.
 */
export const PROGRAM_DAY_START_HOUR = 4

/** 한 주의 길이(일). 1~7일차가 1주차, 8~14일차가 2주차예요. */
export const PROGRAM_WEEK_DAYS = 7

/** '내 꿈 신호 정하기' 목표 개수 */
export const PROGRAM_SIGNS_TARGET = 3

/** 'WBTB 해 보기' 목표 밤 수 (안전 안내의 "일주일에 한두 번" 을 넘지 않게) */
export const PROGRAM_WBTB_TARGET = 2

/** 프로그램을 마친 뒤 홈에 결과 안내를 보여 주는 기간(일) */
export const PROGRAM_HOME_RESULT_DAYS = 7

/** 이 시각(시)부터 다음 날 새벽 4시 전까지는 '내일부터 시작' 을 먼저 권합니다. */
export const PROGRAM_LATE_START_HOUR = 18

/**
 * 지금 시각이 속한 프로그램 날짜 'YYYY-MM-DD' (새벽 4시 전이면 전날).
 * 4시간을 밀리초로 빼지 않고 시계의 '시' 와 달력으로 계산해서, 서머타임이 바뀌는 날에도 경계가 정확히 새벽 4시예요.
 */
export function programToday(now: number): string {
  const d = new Date(now)
  return toDateKey(d.getHours() < PROGRAM_DAY_START_HOUR ? addDays(d, -1) : d)
}

/** 프로그램 날짜 하루가 시작하는 시각(그날 새벽 4시, ms). 다음 날의 시작이 곧 이 날의 끝이에요. */
export function programDayStart(dateKey: string): number {
  const d = fromDateKey(dateKey)
  d.setHours(PROGRAM_DAY_START_HOUR, 0, 0, 0)
  return d.getTime()
}

/** upcoming: 아직 시작 전(내일부터 등) · active: 1~14일차 · finished: 14일이 지나 결과를 볼 차례 */
export type ProgramPhase = 'upcoming' | 'active' | 'finished'

/**
 * 프로그램의 며칠째인지 (1일차 = 1). 시작 전이면 0 이하, 끝난 뒤면 PROGRAM_DAYS 보다 큽니다.
 * today 에는 달력 날짜가 아니라 programToday(now) 를 넘기세요.
 */
export function programDayNumber(program: ProgramState, today: string): number {
  return daysBetween(program.startDate, today) + 1
}

export function programPhase(program: ProgramState, today: string): ProgramPhase {
  const day = programDayNumber(program, today)
  if (day < 1) return 'upcoming'
  return day > PROGRAM_DAYS ? 'finished' : 'active'
}

/* ------------------------------ 과제와 목표 ------------------------------ */

export type ProgramWeek = 1 | 2

/** 매일 하는 일 */
export type ProgramTaskId = 'journal' | 'rc' | 'mild'

/** 주마다 한 번 이루는 목표 */
export type ProgramGoalId = 'w1-signs' | 'w1-read-mild' | 'w1-try-mild' | 'w2-wbtb'

/** 주차별 매일 할 일 (2주차는 1주차의 것에 MILD 를 더합니다) */
export const PROGRAM_DAILY_TASKS: Record<ProgramWeek, readonly ProgramTaskId[]> = {
  1: ['journal', 'rc'],
  2: ['journal', 'rc', 'mild'],
}

/** 주차별 목표 */
export const PROGRAM_WEEK_GOALS: Record<ProgramWeek, readonly ProgramGoalId[]> = {
  1: ['w1-signs', 'w1-read-mild', 'w1-try-mild'],
  2: ['w2-wbtb'],
}

const TASK_ROUTE: Record<ProgramTaskId, string> = {
  journal: '/journal/new',
  rc: '/practice/reality-check',
  mild: '/practice/mild',
}

const GOAL_ROUTE: Record<ProgramGoalId, string> = {
  'w1-signs': '/more/signs',
  'w1-read-mild': '/more/guide/mild',
  'w1-try-mild': '/practice/mild',
  'w2-wbtb': '/sleep',
}

/** 직접 체크하는 목표 (기록으로는 알 수 없는 것). 나머지는 기록을 보고 자동으로 채워집니다. */
export const PROGRAM_MANUAL_GOALS: readonly ProgramGoalId[] = ['w1-read-mild']

/** 해도 되고 건너뛰어도 되는 목표 */
export const PROGRAM_OPTIONAL_GOALS: readonly ProgramGoalId[] = ['w2-wbtb']

/** '3/8' 처럼 보여 줄 진행 수치 */
export interface ProgramProgress {
  current: number
  target: number
}

export interface ProgramTaskView {
  id: ProgramTaskId
  title: string
  /** 상태에 맞는 한 줄 설명 (횟수가 있는 과제는 'n/목표회' 포함) */
  detail: string
  done: boolean
  /** 횟수를 세는 과제만 */
  progress: ProgramProgress | null
  /** 누르면 열 화면 */
  route: string
}

export interface ProgramGoalView {
  id: ProgramGoalId
  week: ProgramWeek
  title: string
  detail: string
  done: boolean
  /** 개수를 세는 목표만. current 는 target 을 넘지 않게 맞춰 둡니다. */
  progress: ProgramProgress | null
  /** true 면 사용자가 직접 체크합니다 (actions.setProgramTaskDone(id, done)) */
  manual: boolean
  /** true 면 선택 목표 */
  optional: boolean
  route: string
}

export type ProgramDayState = 'past' | 'today' | 'future'

export interface ProgramDayCell {
  /** 1~14 */
  day: number
  date: string
  week: ProgramWeek
  state: ProgramDayState
  /** 그날 마친 할 일 수 (아직 오지 않은 날은 0) */
  tasksDone: number
  tasksTotal: number
}

/** 한 주의 내 기록 요약. 숫자를 세기만 하고, 무엇 때문인지는 말하지 않습니다. */
export interface ProgramWeekSummary {
  week: ProgramWeek
  startDate: string
  endDate: string
  /** 그 주 날짜로 기록한 꿈 수 */
  dreams: number
  /** 그중 자각몽 수 */
  lucidDreams: number
  /** 꿈을 한 편 이상 기록한 날 수 */
  journalDays: number
  tasksDone: number
  tasksTotal: number
}

export interface ProgramView {
  phase: ProgramPhase
  /** 화면에 보여 줄 일차 (1~14 로 맞춤. 시작 전이면 1, 끝난 뒤면 14) */
  day: number
  week: ProgramWeek
  startDate: string
  /** 14일차의 날짜 */
  endDate: string
  /** 계산에 쓴 프로그램 날짜 (programToday(now)) */
  today: string
  /** 시작까지 남은 날 수 (내일 시작이면 1, 시작했으면 0) */
  daysUntilStart: number
  /** 마지막 날 뒤로 지난 날 수 (마지막 날 다음 날이면 1, 아직 안 끝났으면 0) */
  daysSinceEnd: number
  /** 오늘 할 일 (진행 중일 때만, 그 밖에는 빈 배열) */
  tasks: ProgramTaskView[]
  tasksDone: number
  tasksTotal: number
  /** 두 주의 목표 전부 (1주차 → 2주차 순서) */
  goals: ProgramGoalView[]
  /** 14일 칸 */
  days: ProgramDayCell[]
  /** [1주차, 2주차] */
  weeks: [ProgramWeekSummary, ProgramWeekSummary]
}

export function programWeekOfDay(day: number): ProgramWeek {
  return day <= PROGRAM_WEEK_DAYS ? 1 : 2
}

/** at 이 몇 번째 날의 구간 [bounds[i], bounds[i + 1]) 에 드는지. 어느 날에도 들지 않으면 -1 */
function dayIndexAt(bounds: readonly number[], at: number): number {
  if (!(at >= bounds[0]) || at >= bounds[bounds.length - 1]) return -1
  let i = 0
  while (at >= bounds[i + 1]) i++
  return i
}

/**
 * 화면에 필요한 프로그램 상태를 한 번에 계산합니다. 프로그램이 없으면(또는 시작 날짜가 올바르지 않으면) null.
 *
 * D일차의 날짜는 시작 날짜 + (D - 1)일, D일차의 구간은 [그날 새벽 4시, 다음 날 새벽 4시) 예요.
 * 날짜는 24시간을 더하지 않고 달력으로 계산하므로 서머타임이 바뀌어도 구간이 밀리지 않습니다.
 */
export function buildProgramView(data: AppData, now: number): ProgramView | null {
  const program = data.settings.program
  if (!program || !isDateKey(program.startDate) || !Number.isFinite(now)) return null

  const today = programToday(now)
  const rawDay = programDayNumber(program, today)
  const phase = programPhase(program, today)
  const day = Math.min(PROGRAM_DAYS, Math.max(1, rawDay))

  // dates[i] = (i + 1)일차의 날짜, bounds[i] = (i + 1)일차가 시작하는 시각. bounds[14] 는 15일차의 시작(= 14일차의 끝)
  const first = fromDateKey(program.startDate)
  const dates: string[] = []
  const bounds: number[] = []
  for (let i = 0; i <= PROGRAM_DAYS; i++) {
    const key = toDateKey(addDays(first, i))
    if (i < PROGRAM_DAYS) dates.push(key)
    bounds.push(programDayStart(key))
  }

  // 훈련 기록을 한 번만 훑어 날짜별로 모읍니다.
  const rcCount = new Array<number>(PROGRAM_DAYS).fill(0)
  const mildOn = new Array<boolean>(PROGRAM_DAYS).fill(false)
  let mildSinceStart = false
  for (const log of data.practice) {
    if (log.type !== 'reality-check' && log.type !== 'mild') continue
    if (!(log.at >= bounds[0])) continue
    if (log.type === 'mild') mildSinceStart = true
    const i = dayIndexAt(bounds, log.at)
    if (i < 0) continue
    if (log.type === 'mild') mildOn[i] = true
    else rcCount[i]++
  }

  const dreamCount = new Array<number>(PROGRAM_DAYS).fill(0)
  const lucidCount = new Array<number>(PROGRAM_DAYS).fill(0)
  const indexOfDate = new Map(dates.map((date, i) => [date, i]))
  for (const dream of data.dreams) {
    const i = indexOfDate.get(dream.date)
    if (i === undefined) continue
    dreamCount[i]++
    if (dream.lucid) lucidCount[i]++
  }

  // 목표 횟수는 지금 설정을 따릅니다. (설정을 바꾸면 지난 날의 완료 표시도 새 기준으로 다시 계산돼요)
  const rcTarget = Math.max(1, Math.round(data.settings.rcPerDay) || 1)

  const tasksOf = (i: number): ProgramTaskView[] =>
    PROGRAM_DAILY_TASKS[programWeekOfDay(i + 1)].map((id) => {
      const progress = id === 'rc' ? { current: rcCount[i], target: rcTarget } : null
      const done = id === 'journal' ? dreamCount[i] > 0 : id === 'rc' ? rcCount[i] >= rcTarget : mildOn[i]
      return { id, title: TASK_TITLE[id], detail: taskDetail(id, done, progress), done, progress, route: TASK_ROUTE[id] }
    })

  const days: ProgramDayCell[] = dates.map((date, i) => {
    const n = i + 1
    const state: ProgramDayState = n < rawDay ? 'past' : n === rawDay ? 'today' : 'future'
    const tasks = tasksOf(i)
    return {
      day: n,
      date,
      week: programWeekOfDay(n),
      state,
      // 아직 오지 않은 날은 세지 않습니다. (날짜를 앞당겨 적은 꿈이 미리 체크되지 않게)
      tasksDone: state === 'future' ? 0 : tasks.filter((t) => t.done).length,
      tasksTotal: tasks.length,
    }
  })

  const tasks = phase === 'active' ? tasksOf(day - 1) : []

  // WBTB 로 실제 깬 밤: 2주차(8일차 새벽 4시 ~ 15일차 새벽 4시)에 시작한 수면 세션만 셉니다.
  const wbtbNights = new Set<string>()
  for (const session of [...data.sessions, data.activeSession]) {
    if (!session || session.wbtbWokeAt === null) continue
    if (session.startedAt >= bounds[PROGRAM_WEEK_DAYS] && session.startedAt < bounds[PROGRAM_DAYS]) {
      wbtbNights.add(session.id)
    }
  }

  const goalState: Record<ProgramGoalId, { done: boolean; progress: ProgramProgress | null }> = {
    'w1-signs': countGoal(data.settings.mySigns.length, PROGRAM_SIGNS_TARGET),
    'w1-read-mild': { done: program.manualDone.includes('w1-read-mild'), progress: null },
    'w1-try-mild': { done: mildSinceStart, progress: null },
    'w2-wbtb': countGoal(wbtbNights.size, PROGRAM_WBTB_TARGET),
  }
  const goals: ProgramGoalView[] = ([1, 2] as const).flatMap((week) =>
    PROGRAM_WEEK_GOALS[week].map((id) => {
      const { done, progress } = goalState[id]
      return {
        id,
        week,
        title: GOAL_TITLE[id],
        detail: goalDetail(id, done, progress),
        done,
        progress,
        manual: PROGRAM_MANUAL_GOALS.includes(id),
        optional: PROGRAM_OPTIONAL_GOALS.includes(id),
        route: GOAL_ROUTE[id],
      }
    }),
  )

  const summaryOf = (week: ProgramWeek): ProgramWeekSummary => {
    const cells = days.filter((cell) => cell.week === week)
    const counted = cells.filter((cell) => cell.state !== 'future')
    const sum = (pick: (cell: ProgramDayCell) => number, list: ProgramDayCell[]): number =>
      list.reduce((total, cell) => total + pick(cell), 0)
    return {
      week,
      startDate: cells[0].date,
      endDate: cells[cells.length - 1].date,
      dreams: sum((cell) => dreamCount[cell.day - 1], counted),
      lucidDreams: sum((cell) => lucidCount[cell.day - 1], counted),
      journalDays: counted.filter((cell) => dreamCount[cell.day - 1] > 0).length,
      tasksDone: sum((cell) => cell.tasksDone, counted),
      tasksTotal: sum((cell) => cell.tasksTotal, cells),
    }
  }

  return {
    phase,
    day,
    week: programWeekOfDay(day),
    startDate: dates[0],
    endDate: dates[PROGRAM_DAYS - 1],
    today,
    daysUntilStart: Math.max(0, 1 - rawDay),
    daysSinceEnd: Math.max(0, rawDay - PROGRAM_DAYS),
    tasks,
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    goals,
    days,
    weeks: [summaryOf(1), summaryOf(2)],
  }
}

function countGoal(count: number, target: number): { done: boolean; progress: ProgramProgress } {
  const current = Math.min(target, Math.max(0, count))
  return { done: current >= target, progress: { current, target } }
}

/* ------------------------------ 시작 ------------------------------ */

export interface ProgramStartOptions {
  /** '오늘부터 시작' 의 1일차 날짜 (programToday) */
  today: string
  /** '내일부터 시작' 의 1일차 날짜 */
  tomorrow: string
  /** 오늘이 얼마 남지 않아(저녁 6시 ~ 새벽 4시) 내일부터 시작하기를 먼저 권할 때 true */
  preferTomorrow: boolean
}

export function programStartOptions(now: number): ProgramStartOptions {
  const today = programToday(now)
  const hour = new Date(now).getHours()
  return {
    today,
    tomorrow: toDateKey(addDays(fromDateKey(today), 1)),
    preferTomorrow: hour >= PROGRAM_LATE_START_HOUR || hour < PROGRAM_DAY_START_HOUR,
  }
}
