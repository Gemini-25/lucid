import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ToastHost } from '../../components/ui'
import {
  PROGRAM_EVIDENCE,
  PROGRAM_INTRO,
  PROGRAM_SAFETY,
  PROGRAM_STUDY_QUOTE,
  PROGRAM_TEXT,
  PROGRAM_WBTB_SAFETY,
} from '../../content/program'
import { SAFETY_NOTES } from '../../content/techniques'
import { addDays, fromDateKey, toDateKey } from '../../lib/dates'
import { defaultData } from '../../lib/sanitize'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import {
  DEFAULT_PLAN,
  type AppData,
  type DreamEntry,
  type PracticeLog,
  type PracticeType,
  type ProgramRcTarget,
  type ProgramState,
  type Settings,
  type SleepSession,
} from '../../lib/types'
import { HomeScreen } from '../home/HomeScreen'
import { DreamEditorScreen } from '../journal/DreamEditorScreen'
import { PracticeScreen } from '../practice/PracticeScreen'
import { ProgramScreen } from './ProgramScreen'

// 홈 화면이 알림을 다시 예약하려 할 때 실제 예약은 하지 않습니다.
vi.mock('../../lib/sync', () => ({
  resyncAll: vi.fn(() => Promise.resolve()),
}))

/** 2026년 12월 4일 금요일 오전 10:00 */
const NOW = new Date(2026, 11, 4, 10, 0, 0)
const TODAY = '2026-12-04'

/** 오늘로부터 n일 전(음수면 뒤)의 날짜 키 */
function dayKey(daysAgo: number): string {
  return toDateKey(addDays(fromDateKey(TODAY), -daysAgo))
}

/** 12월 d일의 로컬 시각(ms) */
function dec(d: number, h: number, min = 0): number {
  return new Date(2026, 11, d, h, min, 0, 0).getTime()
}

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

function log(type: PracticeType, at: number): PracticeLog {
  seq += 1
  return { id: `log-${seq}`, at, type, durationSec: 30 }
}

function wbtbNight(id: string, startedAt: number): SleepSession {
  return {
    id,
    startedAt,
    endedAt: startedAt + 7 * 3_600_000,
    plan: DEFAULT_PLAN,
    wbtbAt: startedAt + 5 * 3_600_000,
    cueTimes: [],
    wbtbWokeAt: startedAt + 5 * 3_600_000,
    backToSleepAt: startedAt + 5 * 3_600_000 + 600_000,
    techniques: ['wbtb', 'mild'],
  }
}

function seed(patch: Partial<Omit<AppData, 'settings'>> & { settings?: Partial<Settings> } = {}): void {
  const base = defaultData()
  const { settings, ...rest } = patch
  __resetStoreForTests({ ...base, ...rest, settings: { ...base.settings, onboarded: true, ...settings } })
}

/** startDate 에 시작한 프로그램 */
function program(startDate: string, manualDone: string[] = [], rcTargets: ProgramRcTarget[] = []): Partial<Settings> {
  return { program: { startDate, manualDone, rcTargets } }
}

/** 시작 버튼으로 막 시작한 프로그램의 저장 값 (현실 확인 목표 기록은 시작한 날의 설정 하나) */
function started(startDate: string): ProgramState {
  return { startDate, manualDone: [], rcTargets: [{ from: startDate, target: getState().settings.rcPerDay }] }
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

/** 마지막 주소를 연 상태로 그립니다. 앞의 주소들은 그 전에 거쳐 온 화면이에요. */
function renderAt(...entries: string[]) {
  return renderRoutes(entries, false)
}

/** renderAt 과 같지만 새 꿈 기록 화면(/journal/new)도 실제로 그립니다. */
function renderWithEditor(...entries: string[]) {
  return renderRoutes(entries, true)
}

function renderRoutes(entries: string[], withEditor: boolean) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/practice" element={<PracticeScreen />} />
        <Route path="/practice/program" element={<ProgramScreen />} />
        {withEditor ? <Route path="/journal/new" element={<DreamEditorScreen />} /> : null}
        <Route path="*" element={<div data-testid="other-route" />} />
      </Routes>
      <LocationProbe />
      <ToastHost />
    </MemoryRouter>,
  )
}

function pathname(): string {
  return screen.getByTestId('location').textContent ?? ''
}

/** 화면이 바뀐 직후에는 버튼이 잠깐 잠겨 있으므로, 풀릴 때까지 기다렸다가 누릅니다. */
async function tap(user: UserEvent, testId: string): Promise<void> {
  const el = await screen.findByTestId(testId)
  await waitFor(() => expect(el).toBeEnabled())
  await user.click(el)
}

/** 앱을 켜 둔 채(또는 백그라운드에 두었다가) 시간이 흐른 상황 */
function moveClockTo(time: Date): void {
  act(() => {
    vi.setSystemTime(time)
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  seq = 0
  localStorage.clear()
  __resetStoreForTests()
  consoleError = vi.spyOn(console, 'error')
  // 날짜만 고정합니다 (setTimeout 등은 실제 타이머 그대로).
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  // React 경고(key, 잘못된 DOM 중첩 등)나 화면 오류가 없어야 합니다.
  expect(consoleError).not.toHaveBeenCalled()
})

describe('ProgramScreen: 소개와 시작', () => {
  it('프로그램이 없으면 소개, 두 주의 개요, 근거와 안전 안내를 보여 준다', () => {
    seed()
    renderAt('/practice/program')
    expect(screen.getByTestId('program-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '2주 훈련 프로그램' })).toBeInTheDocument()
    expect(screen.getByTestId('program-intro')).toHaveTextContent(PROGRAM_INTRO.lead)

    const weekOne = screen.getByTestId('program-outline-1')
    expect(weekOne).toHaveTextContent('1주차')
    expect(weekOne).toHaveTextContent('기록과 관찰')
    for (const text of ['꿈 일기 쓰기', '현실 확인', '내 꿈 신호 3개 정하기', 'MILD 가이드 읽기', 'MILD 한 번 연습해 보기']) {
      expect(within(weekOne).getByText(text)).toBeInTheDocument()
    }
    expect(within(weekOne).queryByText('잠들기 전 MILD')).not.toBeInTheDocument()

    const weekTwo = screen.getByTestId('program-outline-2')
    expect(weekTwo).toHaveTextContent('기법 더하기')
    expect(within(weekTwo).getByText('잠들기 전 MILD')).toBeInTheDocument()
    expect(within(weekTwo).getByText('선택 목표')).toBeInTheDocument()
    expect(within(weekTwo).getByText('WBTB를 이틀 밤 해 보기')).toBeInTheDocument()
    // WBTB 목표가 나오는 곳에는 가이드의 안전 안내 문장이 그대로 함께 나옵니다.
    expect(SAFETY_NOTES).toContain(PROGRAM_WBTB_SAFETY)
    expect(within(weekTwo).getByText(PROGRAM_WBTB_SAFETY)).toBeInTheDocument()

    const evidence = screen.getByTestId('program-evidence')
    expect(within(evidence).getByText(PROGRAM_STUDY_QUOTE)).toBeInTheDocument()
    expect(evidence).toHaveTextContent('프로그램 자체가 연구로 확인된 것은 아니에요')
    expect(screen.getByTestId('program-honest')).toHaveTextContent(PROGRAM_EVIDENCE.honest)

    const safety = screen.getByTestId('program-safety')
    expect(PROGRAM_SAFETY.length).toBeGreaterThan(0)
    for (const note of PROGRAM_SAFETY) expect(within(safety).getByText(note)).toBeInTheDocument()
    expect(within(safety).getByRole('link', { name: '안전 안내 전체 보기' })).toHaveAttribute('href', '/more/guide')

    // 낮에는 '오늘부터 시작' 을 먼저 권합니다.
    expect(screen.getByTestId('program-start-today')).toHaveClass('btn-primary')
    expect(screen.getByTestId('program-start-tomorrow')).toHaveClass('btn-secondary')
    expect(screen.queryByTestId('program-start-hint')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-start-dates')).toHaveTextContent('오늘 12월 4일 (금) · 내일 12월 5일 (토)')
    expect(getState().settings.program).toBeNull()
  })

  it('오늘부터 시작하면 바로 1일차가 된다', async () => {
    const user = userEvent.setup()
    seed()
    renderAt('/practice/program')
    await tap(user, 'program-start-today')

    expect(getState().settings.program).toEqual(started(TODAY))
    expect(await screen.findByTestId('program-active')).toBeInTheDocument()
    expect(screen.getByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(screen.queryByTestId('program-intro')).not.toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveTextContent('프로그램을 시작했어요')
  })

  it('저녁에는 내일부터 시작하기를 먼저 권하고, 누르면 내일을 1일차로 잡는다', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 4, 20, 30, 0))
    seed()
    renderAt('/practice/program')

    expect(screen.getByTestId('program-start-tomorrow')).toHaveClass('btn-primary')
    expect(screen.getByTestId('program-start-today')).toHaveClass('btn-secondary')
    expect(screen.getByTestId('program-start-hint')).toHaveTextContent('오늘은 얼마 남지 않았어요')

    await tap(user, 'program-start-tomorrow')
    expect(getState().settings.program).toEqual(started('2026-12-05'))
    const card = await screen.findByTestId('program-upcoming')
    expect(card).toHaveTextContent('내일부터 시작해요')
    expect(screen.getByTestId('program-start-date')).toHaveTextContent('12월 5일 (토)')
    expect(screen.queryByTestId('program-tasks')).not.toBeInTheDocument()
    // 시작 전에도 무엇을 하게 되는지 미리 볼 수 있어요.
    expect(screen.getByTestId('program-outline-1')).toBeInTheDocument()
    expect(screen.getByTestId('program-honest')).toHaveTextContent(PROGRAM_EVIDENCE.honest)
  })

  it("자정을 넘긴 새벽에는 '오늘' 이 아직 전날이다", async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 1, 30, 0))
    seed()
    renderAt('/practice/program')
    expect(screen.getByTestId('program-start-dates')).toHaveTextContent('오늘 12월 4일 (금) · 내일 12월 5일 (토)')
    expect(screen.getByTestId('program-start-hint')).toBeInTheDocument()
    expect(screen.getByTestId('program-start-tomorrow')).toHaveClass('btn-primary')

    await tap(user, 'program-start-today')
    expect(getState().settings.program?.startDate).toBe('2026-12-04')
    expect(await screen.findByTestId('program-day')).toHaveTextContent('1일차 / 14일')
  })
})

describe('ProgramScreen: 시작 전', () => {
  it('오늘부터로 바꾸면 바로 1일차가 된다', async () => {
    const user = userEvent.setup()
    seed({ settings: program('2026-12-05') })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-upcoming')).toHaveTextContent('내일부터 시작해요')

    await tap(user, 'program-start-now')
    expect(getState().settings.program).toEqual(started(TODAY))
    expect(await screen.findByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(screen.queryByTestId('program-upcoming')).not.toBeInTheDocument()
  })

  it('시작을 취소하면 프로그램이 없는 상태로 돌아간다', async () => {
    const user = userEvent.setup()
    seed({ settings: program('2026-12-05') })
    renderAt('/practice/program')

    await tap(user, 'program-cancel')
    expect(getState().settings.program).toBeNull()
    expect(await screen.findByTestId('program-intro')).toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveTextContent('시작을 취소했어요')
    expect(pathname()).toBe('/practice/program')
  })

  it('며칠 뒤에 시작하는 프로그램은 남은 날 수로 알려 준다', () => {
    seed({ settings: program('2026-12-07') })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-upcoming')).toHaveTextContent('3일 뒤에 시작해요')
    expect(screen.getByTestId('program-start-date')).toHaveTextContent('12월 7일 (월)')
  })

  it("시작 날짜의 자정~새벽 4시에는 '새벽 4시에 시작해요' 라고 하고, 어제로 당기는 버튼은 보여 주지 않는다", async () => {
    vi.setSystemTime(new Date(2026, 11, 6, 0, 30, 0))
    seed({ settings: program('2026-12-06') })
    const first = renderAt('/practice/program')
    const card = screen.getByTestId('program-upcoming')
    expect(card).toHaveTextContent('새벽 4시에 시작해요')
    expect(card).not.toHaveTextContent('내일')
    expect(screen.getByTestId('program-start-date')).toHaveTextContent('12월 6일 (일)')
    expect(screen.queryByTestId('program-start-now')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-cancel')).toBeInTheDocument()
    first.unmount()

    const home = renderAt('/')
    expect(screen.getByTestId('home-program-upcoming')).toHaveTextContent('새벽 4시에 2주 프로그램이 시작돼요')
    home.unmount()
    renderAt('/practice')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent('새벽 4시에 시작해요')

    // 새벽 4시가 되면 시작 날짜가 그대로 1일차예요.
    moveClockTo(new Date(2026, 11, 6, 4, 0, 0))
    await waitFor(() => expect(screen.getByTestId('practice-program-status')).toHaveTextContent('1일차 진행 중'))
    expect(getState().settings.program?.startDate).toBe('2026-12-06')
  })

  it('화면을 켜 둔 채 새벽 4시를 넘기면 1일차가 시작된다', async () => {
    seed({ settings: program('2026-12-05') })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-upcoming')).toBeInTheDocument()

    moveClockTo(new Date(2026, 11, 5, 3, 59, 0))
    expect(screen.getByTestId('program-upcoming')).toBeInTheDocument()
    moveClockTo(new Date(2026, 11, 5, 4, 0, 0))
    expect(await screen.findByTestId('program-day')).toHaveTextContent('1일차 / 14일')
  })
})

describe('ProgramScreen: 진행 중', () => {
  it('1일차: 오늘 할 일 두 가지와 1주차 목표, 14일 칸을 보여 준다', () => {
    seed({ settings: program(TODAY) })
    renderAt('/practice/program')

    const head = screen.getByTestId('program-active')
    expect(screen.getByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(within(head).getByText('1주차')).toBeInTheDocument()
    expect(screen.getByTestId('program-week-title')).toHaveTextContent('기록과 관찰')
    expect(screen.getByTestId('program-dates')).toHaveTextContent('12월 4일 (금) ~ 12월 17일 (목)')
    expect(screen.getByRole('progressbar', { name: '프로그램 진행' })).toHaveAttribute('aria-valuenow', '7')

    const tasks = screen.getByTestId('program-tasks')
    expect(within(tasks).getAllByRole('button')).toHaveLength(2)
    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('program-task-journal')).toHaveTextContent('꿈 일기 쓰기')
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('program-task-rc')).toHaveTextContent('0/8회')
    expect(screen.queryByTestId('program-task-mild')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-today-count')).toHaveTextContent('0/2')

    const goals = screen.getByTestId('program-goals')
    expect(within(goals).getByTestId('program-goal-w1-signs')).toHaveTextContent('0/3개')
    expect(within(goals).getByTestId('program-goal-w1-read-mild')).toHaveAttribute('data-done', 'false')
    expect(within(goals).getByTestId('program-goal-w1-try-mild')).toHaveAttribute('data-done', 'false')
    // 2주차의 WBTB 목표와 지난 주 목표는 아직 없어요.
    expect(screen.queryByTestId('program-goal-w2-wbtb')).not.toBeInTheDocument()
    expect(screen.queryByTestId('program-wbtb-note')).not.toBeInTheDocument()
    expect(screen.queryByTestId('program-past-goals')).not.toBeInTheDocument()

    const grid = screen.getByTestId('program-grid')
    expect(within(grid).getAllByRole('listitem')).toHaveLength(14)
    expect(within(grid).getAllByRole('list')).toHaveLength(2)
    expect(screen.getByTestId('program-day-1')).toHaveAttribute('data-mark', 'today')
    expect(screen.getByTestId('program-day-2')).toHaveAttribute('data-mark', 'future')
    expect(screen.getByTestId('program-day-14')).toHaveAttribute('data-mark', 'future')
    expect(
      within(grid).getByRole('img', { name: '1일차, 12월 4일 (금), 오늘, 할 일 2개 중 0개 완료' }),
    ).toBeInTheDocument()
    expect(within(grid).getByRole('img', { name: '8일차, 12월 11일 (금), 아직 오지 않은 날' })).toBeInTheDocument()

    expect(screen.getByTestId('program-honest')).toHaveTextContent(PROGRAM_EVIDENCE.honest)
    // 현실 확인 알림이 켜져 있으면(기본값) 알림 안내는 없어요.
    expect(screen.queryByTestId('program-rc-off')).not.toBeInTheDocument()
  })

  it.each([
    ['program-task-journal', '/journal/new'],
    ['program-task-rc', '/practice/reality-check'],
    ['program-goal-w1-signs', '/more/signs'],
    ['program-goal-w1-read-mild-open', '/more/guide/mild'],
    ['program-goal-w1-try-mild', '/practice/mild'],
  ])('%s 줄을 누르면 해당 화면이 열린다', async (testId, path) => {
    const user = userEvent.setup()
    seed({ settings: program(TODAY) })
    renderAt('/practice/program')
    await user.click(screen.getByTestId(testId))
    expect(pathname()).toBe(path)
    expect(screen.getByTestId('other-route')).toBeInTheDocument()
  })

  it("자정~새벽 4시에 꿈 일기 줄을 누르면 프로그램의 '오늘' 날짜로 새 기록을 연다", async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 0, 30, 0))
    seed({ settings: program('2026-12-01') })
    const first = renderWithEditor('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('4일차 / 14일')
    await user.click(screen.getByTestId('program-task-journal'))
    expect(pathname()).toBe('/journal/new')
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-04')
    first.unmount()

    // 그 밖의 시간에는 기록 화면의 기본 날짜(오늘) 그대로예요.
    vi.setSystemTime(new Date(2026, 11, 5, 9, 0, 0))
    renderWithEditor('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('5일차 / 14일')
    await user.click(screen.getByTestId('program-task-journal'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
  })

  it('새벽 2시 30분에 꿈 일기 줄이 이미 체크돼 있으면, 달력의 오늘 날짜로 새 기록을 연다', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 2, 30, 0))
    seed({ settings: program('2026-12-01'), dreams: [dream('2026-12-04')] })
    renderWithEditor('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('4일차 / 14일')
    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
    await user.click(screen.getByTestId('program-task-journal'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
  })

  it('새벽 3시에 달력의 오늘 날짜로 적은 꿈이 있으면, 꿈 일기 줄은 하루 앞 날짜로 한 편 더 만들지 않는다', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 3, 0, 0))
    // 수면 모드의 '꿈 메모하기' 로 방금 적은 꿈 (12월 5일). 프로그램의 오늘은 아직 12월 4일(4일차)이에요.
    seed({ settings: program('2026-12-01'), dreams: [dream('2026-12-05')] })
    renderWithEditor('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('4일차 / 14일')
    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'false')
    await user.click(screen.getByTestId('program-task-journal'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
  })

  it('자정~새벽 4시에 꿈 일기 줄을 눌러도 쓰다 만 기록은 제 날짜 그대로 불러온다', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 6, 0, 20, 0))
    localStorage.setItem('lucid.draft.v1', JSON.stringify({ date: '2026-12-03', content: '물속을 걸었다' }))
    seed({ settings: program('2026-12-01') })
    renderWithEditor('/practice/program')
    await user.click(screen.getByTestId('program-task-journal'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-03')
    expect(screen.getByTestId('editor-content')).toHaveValue('물속을 걸었다')
    expect(screen.getByTestId('editor-draft-notice')).toHaveTextContent('12월 3일 (목) 날짜로 쓰다 만 기록을 불러왔어요.')
    expect(screen.getByTestId('editor-draft-notice')).not.toHaveTextContent('고른 날')
  })

  it('기록이 생기면 오늘 할 일이 바로 완료로 바뀐다', async () => {
    seed({ settings: { ...program(TODAY), rcPerDay: 2 } })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-today-count')).toHaveTextContent('0/2')

    act(() => {
      actions.logPractice('reality-check', 20)
    })
    expect(screen.getByTestId('program-task-rc')).toHaveTextContent('1/2회')
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
    act(() => {
      actions.logPractice('reality-check', 20)
      actions.addDream({
        date: TODAY,
        title: '방금 꾼 꿈',
        content: '',
        lucid: false,
        vividness: 3,
        mood: 'neutral',
        tags: [],
        dreamSigns: [],
        techniques: [],
      })
    })
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('program-task-rc')).toHaveTextContent('2/2회 · 오늘 목표를 채웠어요')
    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
    expect(within(screen.getByTestId('program-task-journal')).getByText('완료')).toBeInTheDocument()
    expect(screen.getByTestId('program-today-count')).toHaveTextContent('2/2')
    expect(
      screen.getByRole('img', { name: '1일차, 12월 4일 (금), 오늘, 할 일 2개 중 2개 완료' }),
    ).toBeInTheDocument()
  })

  it('MILD 가이드 읽기는 직접 체크하고, 체크한 것은 저장된다', async () => {
    const user = userEvent.setup()
    seed({ settings: program(TODAY) })
    const first = renderAt('/practice/program')
    const row = screen.getByTestId('program-goal-w1-read-mild')
    const box = within(row).getByRole('checkbox', { name: 'MILD 가이드 읽기 완료로 표시' })
    expect(box).not.toBeChecked()
    expect(row).toHaveAttribute('data-done', 'false')

    await user.click(box)
    expect(getState().settings.program?.manualDone).toEqual(['w1-read-mild'])
    expect(screen.getByTestId('program-goal-w1-read-mild-check')).toBeChecked()
    expect(screen.getByTestId('program-goal-w1-read-mild')).toHaveAttribute('data-done', 'true')
    // 체크만 했을 뿐 화면은 그대로예요.
    expect(pathname()).toBe('/practice/program')

    // 화면을 닫았다 다시 열어도 체크가 남아 있어요.
    first.unmount()
    renderAt('/practice/program')
    expect(screen.getByTestId('program-goal-w1-read-mild-check')).toBeChecked()

    await user.click(screen.getByTestId('program-goal-w1-read-mild-check'))
    expect(getState().settings.program?.manualDone).toEqual([])
    expect(screen.getByTestId('program-goal-w1-read-mild-check')).not.toBeChecked()
  })

  it('9일차: MILD 가 더해지고, WBTB 선택 목표와 1주차 목표를 함께 보여 준다', () => {
    seed({
      settings: { ...program(dayKey(8), ['w1-read-mild']), rcPerDay: 3, mySigns: ['학교', '물'] },
      dreams: [dream(TODAY, true), dream(dayKey(1)), dream(dayKey(7))],
      practice: [
        // 8일차(12월 3일): 현실 확인 세 번
        log('reality-check', dec(3, 10)),
        log('reality-check', dec(3, 14)),
        log('reality-check', dec(3, 19)),
        // 8일차 밤: 수면 모드를 켜 둔 채 WBTB 로 깬 뒤(4일 새벽 4시 20분)의 MILD 는 새벽 4시가 지났어도 8일차 몫이에요.
        log('mild', dec(4, 4, 20)),
        // 9일차(오늘): 수면을 끝낸 뒤 아침에 한 MILD 와 현실 확인 두 번
        log('mild', dec(4, 8)),
        log('reality-check', dec(4, 9)),
        log('reality-check', dec(4, 9, 30)),
        // 다른 훈련은 세지 않아요.
        log('ssild', dec(4, 9, 40)),
      ],
      sessions: [wbtbNight('night-8', dec(3, 23, 10))],
    })
    renderAt('/practice/program')

    expect(screen.getByTestId('program-day')).toHaveTextContent('9일차 / 14일')
    expect(within(screen.getByTestId('program-active')).getByText('2주차')).toBeInTheDocument()
    expect(screen.getByTestId('program-week-title')).toHaveTextContent('기법 더하기')
    expect(screen.getByRole('progressbar', { name: '프로그램 진행' })).toHaveAttribute('aria-valuenow', '64')

    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('program-task-rc')).toHaveTextContent('2/3회')
    expect(screen.getByTestId('program-task-mild')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('program-task-mild')).toHaveTextContent('잠들기 전 MILD')
    expect(screen.getByTestId('program-today-count')).toHaveTextContent('2/3')

    // 이번 주 목표: WBTB (선택) 와 가이드의 안전 안내
    const goals = screen.getByTestId('program-goals')
    expect(within(goals).getAllByRole('button')).toHaveLength(1)
    const wbtb = within(goals).getByTestId('program-goal-w2-wbtb')
    expect(wbtb).toHaveTextContent('WBTB를 이틀 밤 해 보기')
    expect(wbtb).toHaveTextContent('1/2밤')
    expect(wbtb).toHaveTextContent('건너뛰어도 괜찮아요')
    expect(within(wbtb).getByText('선택')).toBeInTheDocument()
    expect(wbtb).toHaveAttribute('data-done', 'false')
    expect(within(screen.getByTestId('program-wbtb-note')).getByText(PROGRAM_WBTB_SAFETY)).toBeInTheDocument()

    // 1주차 목표는 완료했든 아니든 작게 남아 있어요.
    const past = screen.getByTestId('program-past-goals')
    expect(past).toHaveClass('program-compact')
    expect(within(past).getByTestId('program-goal-w1-signs')).toHaveAttribute('data-done', 'false')
    expect(within(past).getByTestId('program-goal-w1-signs')).toHaveTextContent('2/3')
    expect(within(past).getByRole('checkbox', { name: 'MILD 가이드 읽기 완료로 표시' })).toBeChecked()
    expect(within(past).getByTestId('program-goal-w1-try-mild')).toHaveAttribute('data-done', 'true')

    // 14일 칸: 하지 않음 · 일부 · 모두 · 오늘 · 아직 오지 않은 날
    expect(screen.getByTestId('program-day-1')).toHaveAttribute('data-mark', 'none')
    expect(screen.getByTestId('program-day-2')).toHaveAttribute('data-mark', 'partial')
    expect(screen.getByTestId('program-day-2')).toHaveTextContent('1/2')
    expect(screen.getByTestId('program-day-8')).toHaveAttribute('data-mark', 'done')
    expect(screen.getByTestId('program-day-8')).toHaveTextContent('3/3')
    expect(screen.getByTestId('program-day-9')).toHaveAttribute('data-mark', 'today')
    expect(screen.getByTestId('program-day-10')).toHaveAttribute('data-mark', 'future')
    expect(screen.getByRole('img', { name: '8일차, 12월 3일 (목), 할 일 3개 중 3개 완료' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '9일차, 12월 4일 (금), 오늘, 할 일 3개 중 2개 완료' })).toBeInTheDocument()
  })

  it('WBTB 목표를 누르면 수면 탭으로, MILD 할 일을 누르면 MILD 화면으로 간다', async () => {
    const user = userEvent.setup()
    seed({ settings: program(dayKey(8)) })
    const first = renderAt('/practice/program')
    await user.click(screen.getByTestId('program-goal-w2-wbtb'))
    expect(pathname()).toBe('/sleep')
    first.unmount()

    renderAt('/practice/program')
    await user.click(screen.getByTestId('program-task-mild'))
    expect(pathname()).toBe('/practice/mild')
  })

  it('현실 확인 알림이 꺼져 있으면 알려 주고 설정으로 갈 수 있다', async () => {
    const user = userEvent.setup()
    seed({ settings: { ...program(TODAY), rcEnabled: false } })
    renderAt('/practice/program')
    const hint = screen.getByTestId('program-rc-off')
    expect(hint).toHaveTextContent('현실 확인 알림이 꺼져 있어요')
    await user.click(within(hint).getByRole('button', { name: '설정 열기' }))
    expect(pathname()).toBe('/more/settings')
  })

  it('그만두기는 확인을 거치고, 기록은 그대로 둔 채 프로그램만 끝낸다', async () => {
    const user = userEvent.setup()
    seed({ settings: program(dayKey(2), ['w1-read-mild']), dreams: [dream(TODAY)], practice: [log('mild', dec(4, 9))] })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('3일차 / 14일')

    await user.click(screen.getByTestId('program-quit'))
    const dialog = screen.getByTestId('confirm-dialog')
    expect(dialog).toHaveTextContent('프로그램을 그만둘까요?')
    expect(dialog).toHaveTextContent('꿈 일기와 훈련 기록은 그대로 남아요')
    await user.click(within(dialog).getByRole('button', { name: '계속하기' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(getState().settings.program).not.toBeNull()
    expect(screen.getByTestId('program-day')).toHaveTextContent('3일차 / 14일')

    await user.click(screen.getByTestId('program-quit'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '그만두기' }))
    expect(getState().settings.program).toBeNull()
    expect(getState().dreams).toHaveLength(1)
    expect(getState().practice).toHaveLength(1)
    expect(await screen.findByTestId('program-intro')).toBeInTheDocument()
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveTextContent('프로그램을 그만뒀어요')
  })

  it('화면을 켜 둔 채 새벽 4시를 넘기면 다음 날로 넘어간다', async () => {
    seed({ settings: { ...program(TODAY), rcPerDay: 1 }, practice: [log('reality-check', dec(4, 9))] })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'true')

    // 자정을 넘겨도 새벽 4시 전까지는 같은 날이에요.
    moveClockTo(new Date(2026, 11, 5, 3, 59, 0))
    expect(screen.getByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'true')

    moveClockTo(new Date(2026, 11, 5, 4, 0, 0))
    await waitFor(() => expect(screen.getByTestId('program-day')).toHaveTextContent('2일차 / 14일'))
    expect(screen.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('program-day-1')).toHaveAttribute('data-mark', 'partial')
    expect(screen.getByTestId('program-day-2')).toHaveAttribute('data-mark', 'today')
  })
})

describe('ProgramScreen: 마친 뒤', () => {
  /** 16일 전에 시작해 사흘 전에 끝난 프로그램 (11월 18일 ~ 12월 1일) */
  function seedFinished(): void {
    seed({
      settings: { ...program(dayKey(16)), rcPerDay: 1 },
      dreams: [
        dream('2026-11-17', true), // 시작 전
        dream('2026-11-18'), // 1일차 아침: 첫 밤 전이라 꿈 수와 꿈을 기록한 날에는 들지 않아요 (1일차의 꿈 일기 칸은 체크돼요)
        dream('2026-11-20'),
        dream('2026-11-25'),
        dream('2026-11-28', true),
        dream('2026-12-01'),
        dream('2026-12-02', true), // 14일차 밤 다음 날 아침: 2주차 꿈으로 셉니다
        dream('2026-12-03', true), // 끝난 뒤
      ],
      practice: [log('reality-check', new Date(2026, 10, 19, 12).getTime()), log('mild', new Date(2026, 10, 28, 23).getTime())],
    })
  }

  it('두 주의 내 기록을 까닭을 말하지 않고 숫자로만 보여 준다', () => {
    seedFinished()
    renderAt('/practice/program')

    expect(screen.getByTestId('program-finished')).toHaveTextContent('2주를 마쳤어요')
    expect(screen.getByTestId('program-dates')).toHaveTextContent('11월 18일 (수) ~ 12월 1일 (화)')
    // 꿈 수와 꿈을 기록한 날은 그 주의 밤 다음 날 아침의 기록: 1주차는 11월 19일 ~ 25일, 2주차는 11월 26일 ~ 12월 2일 아침이에요.
    expect(screen.getByTestId('program-summary-dreams-1')).toHaveTextContent('꿈 2편 · 자각몽 0회')
    expect(screen.getByTestId('program-summary-dream-dates-1')).toHaveTextContent('11월 19일 (목) ~ 11월 25일 (수) 아침의 꿈')
    expect(screen.getByTestId('program-summary-effort-1')).toHaveTextContent('꿈을 기록한 날 2/7일 · 마친 할 일 3/14개')
    expect(screen.getByTestId('program-summary-dreams-2')).toHaveTextContent('꿈 3편 · 자각몽 2회')
    expect(screen.getByTestId('program-summary-dream-dates-2')).toHaveTextContent('11월 26일 (목) ~ 12월 2일 (수) 아침의 꿈')
    expect(screen.getByTestId('program-summary-effort-2')).toHaveTextContent('꿈을 기록한 날 3/7일 · 마친 할 일 4/21개')
    expect(screen.getByTestId('program-summary')).toHaveTextContent(PROGRAM_TEXT.summaryDreamsNote)
    expect(screen.getByTestId('program-summary')).toHaveTextContent(PROGRAM_TEXT.summaryNote)
    expect(screen.getByTestId('program-closing')).toHaveTextContent('결과는 사람마다 달라요')

    // 14일 칸은 모두 지난 날이에요.
    expect(screen.getByTestId('program-day-1')).toHaveAttribute('data-mark', 'partial')
    expect(screen.getByTestId('program-day-4')).toHaveAttribute('data-mark', 'none')
    expect(screen.getByTestId('program-day-14')).toHaveAttribute('data-mark', 'partial')
    // 오늘 할 일과 시작 버튼은 없어요.
    expect(screen.queryByTestId('program-tasks')).not.toBeInTheDocument()
    expect(screen.queryByTestId('program-start-today')).not.toBeInTheDocument()
    expect(screen.queryByTestId('program-quit')).not.toBeInTheDocument()
  })

  it("꿈을 기록한 날도 꿈과 같은 아침으로 세어, '꿈 0편' 옆에 기록한 날이 붙지 않는다", () => {
    // 1일차(11월 18일) 아침의 꿈과 8일차(11월 25일) 아침의 자각몽만 있어요.
    seed({ settings: program(dayKey(16)), dreams: [dream('2026-11-18'), dream('2026-11-25', true)] })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-summary-dreams-1')).toHaveTextContent('꿈 1편 · 자각몽 1회')
    expect(screen.getByTestId('program-summary-effort-1')).toHaveTextContent('꿈을 기록한 날 1/7일')
    expect(screen.getByTestId('program-summary-dreams-2')).toHaveTextContent('꿈 0편 · 자각몽 0회')
    expect(screen.getByTestId('program-summary-effort-2')).toHaveTextContent('꿈을 기록한 날 0/7일')
    // 할 일은 그 주의 날로 세므로 1일차·8일차의 꿈 일기는 그대로 체크돼요. 안내 글이 그 차이를 알려 줘요.
    expect(screen.getByTestId('program-summary-effort-1')).toHaveTextContent('마친 할 일 1/14개')
    expect(screen.getByTestId('program-summary-effort-2')).toHaveTextContent('마친 할 일 1/21개')
    const note = screen.getByTestId('program-summary')
    expect(note).toHaveTextContent('꿈 수와 꿈을 기록한 날은 그 주의 밤을 보내고 맞은 아침의 날짜로 세요')
    expect(note).toHaveTextContent('마친 할 일은 주차 옆에 적힌 그 주의 날짜로 세요')
  })

  it('닫으면 프로그램을 정리하고 화면을 떠난다', async () => {
    const user = userEvent.setup()
    seedFinished()
    renderAt('/practice/program')

    await tap(user, 'program-close')
    expect(getState().settings.program).toBeNull()
    expect(getState().dreams).toHaveLength(8)
    await waitFor(() => expect(pathname()).toBe('/practice'))
    expect(screen.queryByTestId('program-screen')).not.toBeInTheDocument()
    // 훈련 탭의 카드는 다시 '시작 전' 모습이에요.
    expect(screen.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'none')
  })

  it('거쳐 온 화면이 있으면 닫을 때 그 화면으로 돌아간다', async () => {
    const user = userEvent.setup()
    // 실제 앱에서는 앞서 본 화면이 있으면 history.length 가 1보다 커요. (MemoryRouter 는 이 값을 바꾸지 않습니다)
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
    seedFinished()
    renderAt('/', '/practice/program')

    await tap(user, 'program-close')
    expect(getState().settings.program).toBeNull()
    await waitFor(() => expect(pathname()).toBe('/'))
    expect(screen.getByTestId('home-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('home-program-finished')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()
  })

  it('닫고 돌아간 곳이 또 이 화면이어도 빈 화면으로 남지 않는다', async () => {
    const user = userEvent.setup()
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
    seedFinished()
    renderAt('/practice/program', '/practice/program')

    await tap(user, 'program-close')
    expect(getState().settings.program).toBeNull()
    expect(await screen.findByTestId('program-intro')).toBeInTheDocument()
    expect(screen.getByTestId('program-start-today')).toBeInTheDocument()
  })

  it('돌아갈 화면이 없어 그대로 남으면 잠시 뒤 소개 화면을 보여 준다', async () => {
    const user = userEvent.setup()
    // history.length 는 1보다 크지만 실제로는 더 뒤로 갈 곳이 없는 경우
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
    seedFinished()
    renderAt('/practice/program')

    await tap(user, 'program-close')
    expect(getState().settings.program).toBeNull()
    expect(pathname()).toBe('/practice/program')
    expect(await screen.findByTestId('program-intro')).toBeInTheDocument()
  })

  it('다시 시작하기를 누르면 시작 버튼 두 개가 나오고, 고르면 1일차부터 새로 센다', async () => {
    const user = userEvent.setup()
    seedFinished()
    actions.setProgramTaskDone('w1-read-mild', true)
    renderAt('/practice/program')
    expect(screen.queryByTestId('program-start-today')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('program-restart'))
    expect(screen.queryByTestId('program-restart')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-start-tomorrow')).toBeInTheDocument()
    // 아직 고르지 않았으니 그대로예요.
    expect(getState().settings.program?.startDate).toBe(dayKey(16))

    await tap(user, 'program-start-today')
    expect(getState().settings.program).toEqual(started(TODAY))
    expect(await screen.findByTestId('program-day')).toHaveTextContent('1일차 / 14일')
    expect(screen.queryByTestId('program-finished')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-goal-w1-read-mild-check')).not.toBeChecked()
  })

  it('14일차의 새벽 4시가 지나면 요약으로 바뀐다', async () => {
    seed({ settings: program(dayKey(13)) })
    renderAt('/practice/program')
    expect(screen.getByTestId('program-day')).toHaveTextContent('14일차 / 14일')
    expect(screen.getByRole('progressbar', { name: '프로그램 진행' })).toHaveAttribute('aria-valuenow', '100')

    moveClockTo(new Date(2026, 11, 5, 4, 0, 0))
    expect(await screen.findByTestId('program-finished')).toBeInTheDocument()
    expect(screen.queryByTestId('program-active')).not.toBeInTheDocument()
  })
})

describe('ProgramScreen: 제목과 초점', () => {
  /** 화면의 제목들을 차례대로: 'H2:오늘 할 일 0/2' */
  function headings(): string[] {
    return screen.getAllByRole('heading').map((h) => `${h.tagName}:${h.textContent ?? ''}`)
  }

  /** 초점이 el 로 옮겨졌고, 그때 화면을 굴리지 않았는지 */
  function expectFocusedWithoutScroll(el: HTMLElement, focus: MockInstance<HTMLElement['focus']>): void {
    expect(el).toHaveFocus()
    expect(el).toHaveAttribute('tabindex', '-1')
    const i = focus.mock.contexts.lastIndexOf(el)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(focus.mock.calls[i]).toEqual([{ preventScroll: true }])
  }

  it('묶음 제목은 화면 낭독기로 건너다닐 수 있는 제목이고, 그 안의 카드 제목은 한 단계 아래예요', () => {
    seed({ settings: program(dayKey(8)) })
    const active = renderAt('/practice/program')
    expect(headings()).toEqual([
      'H1:2주 훈련 프로그램',
      'H2:9일차 / 14일',
      'H2:오늘 할 일 0/3',
      'H2:이번 주 목표',
      'H2:1주차 목표',
      'H2:14일 진행',
    ])
    expect(screen.getByRole('heading', { level: 2, name: '오늘 할 일 0/3' })).toHaveClass('section-title')
    expect(screen.getByRole('heading', { level: 2, name: '14일 진행' })).toHaveClass('section-title')
    active.unmount()

    seed()
    const intro = renderAt('/practice/program')
    expect(headings()).toEqual([
      'H1:2주 훈련 프로그램',
      `H2:${PROGRAM_INTRO.lead}`,
      'H2:2주 동안 하는 일',
      'H3:1주차 기록과 관찰',
      'H3:2주차 기법 더하기',
      `H2:${PROGRAM_EVIDENCE.title}`,
      'H2:시작하기 전에',
    ])
    expect(screen.getByRole('heading', { level: 3, name: '1주차 기록과 관찰' })).toBeInTheDocument()
    intro.unmount()

    seed({ settings: program('2026-12-05') })
    const upcoming = renderAt('/practice/program')
    expect(headings()).toEqual([
      'H1:2주 훈련 프로그램',
      'H2:내일부터 시작해요',
      'H2:2주 동안 하는 일',
      'H3:1주차 기록과 관찰',
      'H3:2주차 기법 더하기',
    ])
    upcoming.unmount()

    seed({ settings: program(dayKey(16)) })
    const finished = renderAt('/practice/program')
    expect(headings()).toEqual([
      'H1:2주 훈련 프로그램',
      'H2:2주를 마쳤어요',
      'H2:내 2주 기록',
      'H2:14일 진행',
      'H2:한 번 더 해 볼까요?',
    ])
    finished.unmount()

    // 다른 화면의 묶음 제목은 예전 그대로(제목이 아닌 div)예요.
    seed()
    renderAt('/')
    expect(screen.getByText('오늘의 루틴').closest('.section-title')?.tagName).toBe('DIV')
    expect(screen.queryByRole('heading', { name: '오늘의 루틴' })).not.toBeInTheDocument()
  })

  it('시작하면 새 화면의 제목으로 초점을 옮긴다 (내일부터 시작도)', async () => {
    const user = userEvent.setup()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    vi.setSystemTime(new Date(2026, 11, 4, 20, 0, 0))
    seed()
    const first = renderAt('/practice/program')
    // 들어오기만 했을 때는 초점을 옮기지 않아요.
    expect(document.body).toHaveFocus()

    await tap(user, 'program-start-tomorrow')
    expectFocusedWithoutScroll(await screen.findByRole('heading', { level: 2, name: '내일부터 시작해요' }), focus)
    first.unmount()

    vi.setSystemTime(NOW)
    seed()
    renderAt('/practice/program')
    await tap(user, 'program-start-today')
    expectFocusedWithoutScroll(await screen.findByTestId('program-day'), focus)
  })

  it('시작 날짜를 바꾸거나 취소해도 새 화면의 제목으로 초점을 옮긴다', async () => {
    const user = userEvent.setup()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    seed({ settings: program('2026-12-05') })
    const first = renderAt('/practice/program')
    expect(document.body).toHaveFocus()
    await tap(user, 'program-start-now')
    expectFocusedWithoutScroll(await screen.findByTestId('program-day'), focus)
    first.unmount()

    seed({ settings: program('2026-12-05') })
    renderAt('/practice/program')
    await tap(user, 'program-cancel')
    expectFocusedWithoutScroll(await screen.findByRole('heading', { level: 2, name: PROGRAM_INTRO.lead }), focus)
  })

  it('그만두면 소개 화면의 제목으로 초점을 옮긴다', async () => {
    const user = userEvent.setup()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    seed({ settings: program(dayKey(2)) })
    renderAt('/practice/program')
    await user.click(screen.getByTestId('program-quit'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '그만두기' }))
    expectFocusedWithoutScroll(await screen.findByRole('heading', { level: 2, name: PROGRAM_INTRO.lead }), focus)
  })

  it("'다시 시작하기' 를 누르면 그 카드의 제목으로, 시작하면 새 화면의 제목으로 초점을 옮긴다", async () => {
    const user = userEvent.setup()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    seed({ settings: program(dayKey(16)) })
    renderAt('/practice/program')
    expect(document.body).toHaveFocus()
    await user.click(screen.getByTestId('program-restart'))
    expectFocusedWithoutScroll(screen.getByRole('heading', { level: 2, name: '한 번 더 해 볼까요?' }), focus)

    await tap(user, 'program-start-today')
    expectFocusedWithoutScroll(await screen.findByTestId('program-day'), focus)
  })

  it('시각이 지나 저절로 단계가 바뀔 때는 초점을 옮기지 않는다', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 4, 20, 0, 0))
    seed()
    renderAt('/practice/program')
    await tap(user, 'program-start-tomorrow')
    const upcomingTitle = await screen.findByRole('heading', { level: 2, name: '내일부터 시작해요' })
    expect(upcomingTitle).toHaveFocus()

    // 다음 날 새벽 4시: 1일차가 되지만 초점은 그대로 둡니다.
    moveClockTo(new Date(2026, 11, 5, 4, 0, 0))
    const day = await screen.findByTestId('program-day')
    expect(day).not.toHaveFocus()
    // 14일차가 끝나 요약으로 바뀔 때도 마찬가지예요.
    moveClockTo(new Date(2026, 11, 19, 4, 0, 0))
    expect(await screen.findByTestId('program-finished')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '2주를 마쳤어요' })).not.toHaveFocus()
  })
})

describe('홈 화면의 프로그램 카드', () => {
  it('프로그램이 없으면 카드 없이 오늘의 루틴을 보여 준다', () => {
    seed()
    renderAt('/')
    expect(screen.getByTestId('home-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('home-program')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-program-upcoming')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-program-finished')).not.toBeInTheDocument()
    expect(screen.getByText('오늘의 루틴')).toBeInTheDocument()
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()
  })

  it('진행 중에는 오늘의 루틴 대신 프로그램의 오늘 할 일을 보여 준다', async () => {
    const user = userEvent.setup()
    seed({
      settings: { ...program(dayKey(2)), rcPerDay: 2 },
      dreams: [dream(TODAY)],
      practice: [log('reality-check', dec(4, 9))],
    })
    const first = renderAt('/')

    const card = screen.getByTestId('home-program')
    expect(screen.getByTestId('home-program-title')).toHaveTextContent('2주 프로그램 · 3일차')
    expect(card).toHaveTextContent('1주차 · 기록과 관찰')
    expect(screen.getByTestId('home-program-count')).toHaveTextContent('1/2')
    expect(within(card).getAllByTestId(/^program-task-/)).toHaveLength(2)
    expect(within(card).getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
    expect(within(card).getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
    expect(within(card).getByTestId('program-task-rc')).toHaveTextContent('1/2회')

    expect(screen.queryByText('오늘의 루틴')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-routine')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-routine-journal')).not.toBeInTheDocument()

    await user.click(within(card).getByTestId('program-task-rc'))
    expect(pathname()).toBe('/practice/reality-check')
    first.unmount()

    renderAt('/')
    await user.click(screen.getByTestId('home-program-open'))
    expect(pathname()).toBe('/practice/program')
    expect(await screen.findByTestId('program-day')).toHaveTextContent('3일차 / 14일')
  })

  it("자정을 넘긴 새벽에도 홈과 훈련 탭의 '오늘' 이 프로그램과 같다", () => {
    vi.setSystemTime(new Date(2026, 11, 5, 0, 30, 0))
    seed({
      settings: { ...program('2026-12-01'), rcPerDay: 8 },
      dreams: [dream('2026-12-04')],
      practice: Array.from({ length: 8 }, (_, i) => log('reality-check', dec(4, 10 + i))),
    })
    const home = renderAt('/')
    expect(screen.getByTestId('home-program-title')).toHaveTextContent('2주 프로그램 · 4일차')
    expect(screen.getByTestId('program-task-rc')).toHaveTextContent('8/8회 · 오늘 목표를 채웠어요')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('8/8')
    expect(screen.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.queryByTestId('home-morning-prompt')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-morning-done')).toBeInTheDocument()
    home.unmount()

    renderAt('/practice')
    expect(screen.getByTestId('practice-today-count')).toHaveTextContent('8 / 8')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent('4일차 진행 중 · 오늘 할 일 2/2')
  })

  it('2주차에는 MILD 까지 세 가지를 보여 준다', () => {
    seed({ settings: program(dayKey(8)), practice: [log('mild', dec(4, 4, 30))] })
    renderAt('/')
    const card = screen.getByTestId('home-program')
    expect(screen.getByTestId('home-program-title')).toHaveTextContent('2주 프로그램 · 9일차')
    expect(within(card).getAllByTestId(/^program-task-/)).toHaveLength(3)
    expect(within(card).getByTestId('program-task-mild')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('home-program-count')).toHaveTextContent('1/3')
    expect(screen.queryByTestId('home-routine')).not.toBeInTheDocument()
  })

  it('내일부터 시작이면 한 줄로 알려 주고, 오늘의 루틴은 그대로 둔다', async () => {
    const user = userEvent.setup()
    seed({ settings: program('2026-12-05') })
    renderAt('/')
    const line = screen.getByTestId('home-program-upcoming')
    expect(line).toHaveTextContent('내일부터 2주 프로그램이 시작돼요')
    expect(screen.queryByTestId('home-program')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()

    await user.click(line)
    expect(pathname()).toBe('/practice/program')
    expect(await screen.findByTestId('program-upcoming')).toBeInTheDocument()
  })

  it('마친 뒤 7일 동안은 결과 보기를 보여 주고, 그 뒤에는 내린다', async () => {
    const user = userEvent.setup()
    // 14일차 다음 날부터 7일째 되는 날 (시작한 지 21일째)
    // 2일차 아침(첫 밤 다음 날)의 꿈과 11일차 아침의 자각몽
    seed({ settings: program(dayKey(20)), dreams: [dream(dayKey(19)), dream(dayKey(10), true)] })
    const first = renderAt('/')
    const card = screen.getByTestId('home-program-finished')
    expect(card).toHaveTextContent('2주 프로그램을 마쳤어요')
    expect(screen.getByTestId('home-program-summary')).toHaveTextContent(
      '1주차: 꿈 1편 · 자각몽 0회 / 2주차: 꿈 1편 · 자각몽 1회',
    )
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()
    await user.click(screen.getByTestId('home-program-result'))
    expect(pathname()).toBe('/practice/program')
    expect(await screen.findByTestId('program-finished')).toBeInTheDocument()
    first.unmount()

    // 하루가 더 지나면 홈에서는 보이지 않아요. (프로그램은 그대로 남아 있습니다)
    seed({ settings: program(dayKey(21)) })
    renderAt('/')
    expect(screen.queryByTestId('home-program-finished')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-program')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()
    expect(getState().settings.program).not.toBeNull()
  })

  it('홈을 켜 둔 채 14일차가 끝나면 카드와 루틴이 함께 바뀐다', async () => {
    seed({ settings: program(dayKey(13)) })
    renderAt('/')
    expect(screen.getByTestId('home-program-title')).toHaveTextContent('2주 프로그램 · 14일차')
    expect(screen.queryByTestId('home-routine')).not.toBeInTheDocument()

    moveClockTo(new Date(2026, 11, 5, 4, 0, 0))
    expect(await screen.findByTestId('home-program-finished')).toBeInTheDocument()
    expect(screen.queryByTestId('home-program')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-routine')).toBeInTheDocument()
  })
})

describe('훈련 탭의 프로그램 카드', () => {
  it('프로그램이 없으면 한 줄 소개를 보여 주고, 누르면 프로그램 화면이 열린다', async () => {
    const user = userEvent.setup()
    seed()
    renderAt('/practice')
    const card = screen.getByTestId('practice-program')
    expect(card).toHaveTextContent('2주 훈련 프로그램')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent(
      '무엇부터 할지 모르겠다면, 2주 동안 하루씩 따라 해 보세요',
    )
    expect(screen.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'none')
    expect(screen.queryByTestId('practice-program-cta')).not.toBeInTheDocument()
    // '훈련 고르기' 보다 위에 있어요.
    const title = screen.getByText('훈련 고르기')
    expect(card.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.click(card)
    expect(pathname()).toBe('/practice/program')
    expect(screen.getByTestId('program-intro')).toBeInTheDocument()
  })

  it('진행 중이면 며칠째인지와 오늘 할 일 수를 보여 준다', async () => {
    const user = userEvent.setup()
    seed({ settings: { ...program(dayKey(8)), rcPerDay: 1 }, practice: [log('reality-check', dec(4, 9))] })
    renderAt('/practice')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent('9일차 진행 중 · 오늘 할 일 1/3')
    expect(screen.getByTestId('practice-program-cta')).toHaveTextContent('이어서 하기')
    expect(screen.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'active')

    await user.click(screen.getByTestId('practice-program'))
    expect(await screen.findByTestId('program-day')).toHaveTextContent('9일차 / 14일')
  })

  it('시작 전과 마친 뒤에도 상태에 맞는 한 줄을 보여 준다', () => {
    seed({ settings: program('2026-12-05') })
    const first = renderAt('/practice')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent('내일부터 시작해요')
    expect(screen.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'upcoming')
    expect(screen.queryByTestId('practice-program-cta')).not.toBeInTheDocument()
    first.unmount()

    // 마친 지 오래돼 홈에서는 내려갔어도 여기서는 결과를 볼 수 있어요.
    seed({ settings: program(dayKey(40)) })
    renderAt('/practice')
    expect(screen.getByTestId('practice-program-status')).toHaveTextContent('2주를 마쳤어요')
    expect(screen.getByTestId('practice-program-cta')).toHaveTextContent('결과 보기')
    expect(screen.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'finished')
  })
})
