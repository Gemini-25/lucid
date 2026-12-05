/**
 * 2주 훈련 프로그램 계산 (순수 함수).
 * 무엇을 하는 프로그램인지(과제 문구)는 content/program.ts, 화면은 features/program 에 있습니다.
 *
 * 프로그램은 앱에 이미 있는 기록(꿈 일기, 훈련 기록, 수면 기록)만 보고 완료 여부를 계산합니다.
 * 따로 저장하는 것은 시작 날짜, 직접 체크하는 목표의 완료 표시, 현실 확인 하루 목표가 바뀐 기록뿐이에요.
 */
import { GOAL_TITLE, TASK_TITLE, goalDetail, taskDetail } from '../content/program'
import {
  DAY_START_HOUR,
  activityDayKey,
  activityDayStart,
  addDays,
  daysBetween,
  fromDateKey,
  isDateKey,
  toDateKey,
} from './dates'
import { PROGRAM_DAYS, type AppData, type ProgramRcTarget, type ProgramState } from './types'

/**
 * 프로그램의 하루는 새벽 4시에 바뀝니다. (앱 전체의 '오늘' 과 같은 경계: dates.ts 의 DAY_START_HOUR)
 * 자정을 넘겨 잠자리에 드는 사람이 잠들기 전에 한 훈련이 '오늘' 몫으로 세어지게 하기 위함이에요.
 */
export const PROGRAM_DAY_START_HOUR = DAY_START_HOUR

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

/** 지금 시각이 속한 프로그램 날짜 'YYYY-MM-DD' (새벽 4시 전이면 전날). dates.ts 의 activityDayKey 와 같아요. */
export const programToday: (now: number) => string = activityDayKey

/** 프로그램 날짜 하루가 시작하는 시각(그날 새벽 4시, ms). dates.ts 의 activityDayStart 와 같아요. */
export const programDayStart: (dateKey: string) => number = activityDayStart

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
  /**
   * 그 주의 밤을 보내고 맞은 아침의 날짜로 기록한 꿈 수. 1주차는 2~8일차, 2주차는 9~15일차 날짜예요.
   * (꿈의 날짜는 아침이고 MILD·WBTB 는 그 전날 밤에 하므로, 마지막 밤 다음 날 아침의 꿈까지 2주차로 셉니다)
   * 아직 오지 않은 아침은 세지 않아요.
   */
  dreams: number
  /** 그중 자각몽 수 */
  lucidDreams: number
  /** 꿈 수를 센 첫 아침의 날짜 (그 주 첫날의 다음 날) */
  dreamsFrom: string
  /** 꿈 수를 센 마지막 아침의 날짜 (그 주 마지막 날의 다음 날) */
  dreamsTo: string
  /**
   * 꿈을 한 편 이상 기록한 아침의 수. 꿈 수(dreams)와 같은 아침(dreamsFrom ~ dreamsTo, 아직 오지 않은 아침은 빼고)으로 세므로
   * 꿈 수보다 많아지지 않아요. (그래서 14일 칸의 꿈 일기 체크와는 하루씩 어긋납니다: 1일차 아침의 꿈은 빼고 15일차 아침의 꿈은 셉니다)
   */
  journalDays: number
  /** 그 주의 날(1~7일차 / 8~14일차)에 마친 할 일 수. 아직 오지 않은 날은 세지 않아요. */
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
  /**
   * 아직 시작 전이지만 달력으로는 이미 시작 날짜일 때(그날 자정 ~ 새벽 4시) true.
   * 이때 1일차는 '내일' 이 아니라 몇 시간 뒤 새벽 4시에 시작해요.
   */
  startsToday: boolean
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

  // keys[i] = (i + 1)일차의 날짜, bounds[i] = (i + 1)일차가 시작하는 시각.
  // 마지막 밤 다음 날(15일차)의 날짜와 시작도 함께 둡니다: keys[14], bounds[14] (= 14일차의 끝)
  const first = fromDateKey(program.startDate)
  const keys: string[] = []
  const bounds: number[] = []
  for (let i = 0; i <= PROGRAM_DAYS; i++) {
    const key = toDateKey(addDays(first, i))
    keys.push(key)
    bounds.push(activityDayStart(key))
  }
  const dates = keys.slice(0, PROGRAM_DAYS)

  // 수면 기록을 한 번만 훑어, 프로그램 기간에 시작한 수면이 몇 번째 날 밤인지 모읍니다.
  // (같은 수면이 기록과 진행 중 양쪽에 있어도 결과는 같아요)
  const sleeps: Array<{ day: number; start: number; end: number }> = []
  // WBTB 로 실제 깬 밤: 2주차(8~14일차)에 시작한 수면만, 밤(시작한 날)마다 한 번씩 셉니다.
  const wbtbNights = new Set<number>()
  for (const session of [...data.sessions, data.activeSession]) {
    if (!session) continue
    const i = dayIndexAt(bounds, session.startedAt)
    if (i < 0) continue
    sleeps.push({ day: i, start: session.startedAt, end: session.endedAt ?? Number.POSITIVE_INFINITY })
    if (session.wbtbWokeAt !== null && i >= PROGRAM_WEEK_DAYS) wbtbNights.add(i)
  }

  // nightEnds[i] = (i + 1)일차 밤 다음 날의 낮 12시. 그 밤의 수면 중에 한 MILD 를 그 밤 몫으로 세는 마지막 시각이에요.
  // (끝내지 않고 둔 수면이 다음 날 낮이나 밤의 MILD 까지 가져가지 않게)
  const nightEnds = keys.slice(1).map((key) => {
    const d = fromDateKey(key)
    d.setHours(12, 0, 0, 0)
    return d.getTime()
  })

  /**
   * MILD 를 몇 번째 날(0~13)의 몫으로 셀지. 어느 날에도 들지 않으면 -1.
   * 새벽 4시 규칙을 따르되, 전날 밤에 시작한 수면 모드를 켜 둔 채 한 MILD(WBTB 로 깬 뒤 등)는
   * 새벽 4시가 지나도 그 밤의 몫이에요. 그래서 14일차 밤의 MILD 는 15일차 아침의 것도 셉니다.
   */
  const mildDayIndex = (at: number): number => {
    const byClock = at >= bounds[PROGRAM_DAYS] ? PROGRAM_DAYS : dayIndexAt(bounds, at)
    if (byClock < 0) return -1
    const night = byClock - 1
    if (night >= 0 && at < nightEnds[night] && sleeps.some((s) => s.day === night && s.start <= at && at <= s.end)) {
      return night
    }
    return byClock < PROGRAM_DAYS ? byClock : -1
  }

  // 훈련 기록을 한 번만 훑어 날짜별로 모읍니다.
  const rcCount = new Array<number>(PROGRAM_DAYS).fill(0)
  const mildOn = new Array<boolean>(PROGRAM_DAYS).fill(false)
  let mildSinceStart = false
  for (const log of data.practice) {
    if (log.type === 'reality-check') {
      const i = dayIndexAt(bounds, log.at)
      if (i >= 0) rcCount[i]++
    } else if (log.type === 'mild' && log.at >= bounds[0]) {
      mildSinceStart = true
      const i = mildDayIndex(log.at)
      if (i >= 0) mildOn[i] = true
    }
  }

  // 날짜(아침)별 꿈 수. 마지막 칸(15일차 아침)은 요약에서만 씁니다.
  const dreamCount = new Array<number>(PROGRAM_DAYS + 1).fill(0)
  const lucidCount = new Array<number>(PROGRAM_DAYS + 1).fill(0)
  const indexOfDate = new Map(keys.map((date, i) => [date, i]))
  for (const dream of data.dreams) {
    const i = indexOfDate.get(dream.date)
    if (i === undefined) continue
    dreamCount[i]++
    if (dream.lucid) lucidCount[i]++
  }

  // 현실 확인 목표: 오늘과 앞으로의 날은 지금 설정(현실 확인 화면의 목표와 같게), 지난 날은 그날 쓰던 목표예요.
  // 설정을 바꿔도 이미 지난 날의 완료 표시는 그대로 남습니다. (기록이 없는 날은 지금 설정으로 봐요)
  const liveTarget = rcGoal(data.settings.rcPerDay)
  const rcTargets = dates.map((date, i) => (i + 1 >= rawDay ? liveTarget : (targetOn(program.rcTargets, date) ?? liveTarget)))

  const tasksOf = (i: number): ProgramTaskView[] =>
    PROGRAM_DAILY_TASKS[programWeekOfDay(i + 1)].map((id) => {
      const progress = id === 'rc' ? { current: rcCount[i], target: rcTargets[i] } : null
      const done = id === 'journal' ? dreamCount[i] > 0 : id === 'rc' ? rcCount[i] >= rcTargets[i] : mildOn[i]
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
    // 꿈과 꿈을 기록한 날은 그 주의 밤을 보내고 맞은 아침(각 날의 다음 날짜)으로 셉니다. 아직 오지 않은 아침은 빼요.
    // (같은 아침으로 세야 '꿈을 기록한 날' 이 꿈 수보다 많아지지 않아요)
    const firstMorning = cells[0].day // 그 주 첫날 다음 날의 칸 번호 (0부터)
    let dreams = 0
    let lucidDreams = 0
    let journalDays = 0
    for (let i = firstMorning; i < firstMorning + cells.length && i + 1 <= rawDay; i++) {
      dreams += dreamCount[i]
      lucidDreams += lucidCount[i]
      if (dreamCount[i] > 0) journalDays++
    }
    return {
      week,
      startDate: cells[0].date,
      endDate: cells[cells.length - 1].date,
      dreams,
      lucidDreams,
      dreamsFrom: keys[firstMorning],
      dreamsTo: keys[firstMorning + cells.length - 1],
      journalDays,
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
    startsToday: phase === 'upcoming' && toDateKey(now) === dates[0],
    daysSinceEnd: Math.max(0, rawDay - PROGRAM_DAYS),
    tasks,
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    goals,
    days,
    weeks: [summaryOf(1), summaryOf(2)],
  }
}

/** 현실 확인 하루 목표 (저장된 값이 이상해도 1 이상의 정수) */
function rcGoal(value: number): number {
  return Math.max(1, Math.round(value) || 1)
}

/** date 에 쓰던 현실 확인 목표: from 이 date 이하인 기록 중 가장 늦은 것. 그런 기록이 없으면 null */
function targetOn(targets: readonly ProgramRcTarget[] | undefined, date: string): number | null {
  let found: ProgramRcTarget | null = null
  for (const t of Array.isArray(targets) ? targets : []) {
    if (t.from <= date && (found === null || t.from >= found.from)) found = t
  }
  return found ? rcGoal(found.target) : null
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
