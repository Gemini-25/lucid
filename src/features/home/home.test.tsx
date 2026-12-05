import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ToastHost } from '../../components/ui'
import { STABILIZATION_TIPS, TECHNIQUES } from '../../content/techniques'
import { addDays, toDateKey } from '../../lib/dates'
import { defaultData } from '../../lib/sanitize'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { DEFAULT_PLAN, type AppData, type DreamEntry, type PracticeLog, type PracticeType, type SleepSession } from '../../lib/types'
import { DreamEditorScreen } from '../journal/DreamEditorScreen'
import { HomeScreen } from './HomeScreen'
import {
  collectTips,
  dayOfYear,
  dreamHeadline,
  greetingFor,
  hasBedtimePractice,
  pickDailyTip,
  planSummary,
  recentDreams,
} from './helpers'

vi.mock('../../lib/sync', () => ({
  resyncAll: vi.fn(() => Promise.resolve()),
}))

const PERMISSION_KEY = 'lucid.test.notifPermission'
/** 2026년 12월 4일 금요일 오전 8:30 */
const NOW = new Date(2026, 11, 4, 8, 30, 0)
const TODAY = toDateKey(NOW)
const YESTERDAY = toDateKey(addDays(NOW, -1))

let seq = 0

function dream(patch: Partial<DreamEntry> = {}): DreamEntry {
  seq += 1
  return {
    id: `dream-${seq}`,
    date: TODAY,
    createdAt: NOW.getTime() - 60_000 + seq,
    updatedAt: NOW.getTime() - 60_000 + seq,
    title: `꿈 ${seq}`,
    content: '',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
    ...patch,
  }
}

function log(type: PracticeType, at: number = NOW.getTime() - 5 * 60_000): PracticeLog {
  seq += 1
  return { id: `log-${seq}`, at, type, durationSec: 30 }
}

function session(patch: Partial<SleepSession> = {}): SleepSession {
  const startedAt = new Date(2026, 11, 3, 23, 40, 0).getTime()
  return {
    id: 'session-1',
    startedAt,
    endedAt: null,
    plan: DEFAULT_PLAN,
    wbtbAt: startedAt + 300 * 60_000,
    cueTimes: [],
    wbtbWokeAt: null,
    backToSleepAt: null,
    techniques: ['wbtb'],
    ...patch,
  }
}

function seed(patch: Partial<AppData> = {}): void {
  const base = defaultData()
  __resetStoreForTests({ ...base, settings: { ...base.settings, onboarded: true }, ...patch })
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

function renderHome({ strict = false, editor = false }: { strict?: boolean; editor?: boolean } = {}) {
  const tree = (
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        {editor ? <Route path="/journal/new" element={<DreamEditorScreen />} /> : null}
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <ToastHost />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

/** 권한 확인 같은 비동기 작업이 끝날 시간을 줍니다. */
function settle(ms = 20): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  seq = 0
  localStorage.clear()
  __resetStoreForTests()
  vi.mocked(resyncAll).mockClear()
  consoleError = vi.spyOn(console, 'error')
  // 날짜만 고정합니다 (setTimeout 등은 실제 타이머 그대로).
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  // React 경고(act, key, 잘못된 DOM 중첩 등)나 화면 오류가 없어야 합니다.
  expect(consoleError).not.toHaveBeenCalled()
})

describe('홈 화면 도우미 함수', () => {
  it('시간대에 맞는 인사말을 고른다', () => {
    expect(greetingFor(5)).toBe('좋은 아침이에요')
    expect(greetingFor(10)).toBe('좋은 아침이에요')
    expect(greetingFor(11)).toBe('좋은 오후예요')
    expect(greetingFor(16)).toBe('좋은 오후예요')
    expect(greetingFor(17)).toBe('좋은 저녁이에요')
    expect(greetingFor(20)).toBe('좋은 저녁이에요')
    expect(greetingFor(21)).toBe('편안한 밤 되세요')
    expect(greetingFor(0)).toBe('편안한 밤 되세요')
    expect(greetingFor(4)).toBe('편안한 밤 되세요')
  })

  it('오늘 밤 계획을 한 줄로 요약한다', () => {
    expect(planSummary(DEFAULT_PLAN)).toBe('5시간 뒤 WBTB 알람 · 6시간 뒤부터 소리 신호 4회')
    expect(planSummary({ ...DEFAULT_PLAN, cueEnabled: false, wbtbAfterMinutes: 270 })).toBe('4시간 30분 뒤 WBTB 알람')
    expect(planSummary({ ...DEFAULT_PLAN, wbtbEnabled: false, cueCount: 6 })).toBe('6시간 뒤부터 소리 신호 6회')
    expect(planSummary({ ...DEFAULT_PLAN, wbtbEnabled: false, cueEnabled: false })).toBe('알람 없이 꿈 일기만')
  })

  it('오늘의 팁은 날짜에 따라 정해지고, 팁이 없어도 안전하다', () => {
    const tips = [
      { text: 'a', source: 's' },
      { text: 'b', source: 's' },
      { text: 'c', source: 's' },
    ]
    expect(dayOfYear(new Date(2026, 0, 1))).toBe(1)
    expect(dayOfYear(new Date(2026, 11, 31))).toBe(365)
    expect(pickDailyTip(new Date(2026, 0, 1), tips)?.text).toBe('b')
    expect(pickDailyTip(new Date(2026, 0, 2), tips)?.text).toBe('c')
    expect(pickDailyTip(new Date(2026, 0, 3), tips)?.text).toBe('a')
    expect(pickDailyTip(new Date(2026, 0, 3, 23, 59), tips)?.text).toBe('a')
    expect(pickDailyTip(new Date(2026, 0, 1), [])).toBeNull()
    expect(pickDailyTip(new Date(Number.NaN), tips)).not.toBeNull()
  })

  it('가이드 내용에서 팁을 모은다', () => {
    const tips = collectTips()
    for (const tip of tips) {
      expect(tip.text.trim()).not.toBe('')
      expect(tip.source.trim()).not.toBe('')
    }
    // 모든 기법의 팁과 안정화 팁이 빠짐없이 들어 있어야 합니다 (내용이 바뀌어도 성립).
    const filled = (list: string[]): string[] => list.map((t) => t.trim()).filter((t) => t !== '')
    const expected = [...TECHNIQUES.flatMap((t) => filled(t.tips)), ...filled(STABILIZATION_TIPS)]
    expect(tips.map((tip) => tip.text)).toEqual(expected)
    // 날짜를 하루씩 넘기면 모든 팁이 한 번씩 돌아가며 나옵니다.
    const seen = new Set<string>()
    for (let i = 0; i < tips.length; i++) seen.add(pickDailyTip(new Date(2026, 0, 1 + i), tips)?.text ?? '')
    expect(seen.size).toBe(new Set(expected).size)
  })

  it('꿈 제목이 없으면 내용의 첫 줄을 쓴다', () => {
    expect(dreamHeadline({ title: ' 하늘을 날았다 ', content: '본문' })).toBe('하늘을 날았다')
    expect(dreamHeadline({ title: '', content: '\n\n  바다 위를 걸었다\n둘째 줄' })).toBe('바다 위를 걸었다')
    expect(dreamHeadline({ title: '', content: '   ' })).toBe('제목 없는 꿈')
    expect(Array.from(dreamHeadline({ title: '', content: '가'.repeat(500) })).length).toBe(61)
  })

  it('최근 꿈을 최신순으로 고르고 원본을 바꾸지 않는다', () => {
    const a = dream({ id: 'a', date: YESTERDAY, createdAt: 1 })
    const b = dream({ id: 'b', date: TODAY, createdAt: 2 })
    const c = dream({ id: 'c', date: TODAY, createdAt: 3 })
    const d = dream({ id: 'd', date: '2026-11-01', createdAt: 4 })
    const list = [a, b, c, d]
    expect(recentDreams(list, 3).map((x) => x.id)).toEqual(['c', 'b', 'a'])
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(recentDreams([], 3)).toEqual([])
  })

  it('잠들기 전 훈련 기록은 오늘 것만 센다', () => {
    const start = new Date(2026, 11, 4).getTime()
    const end = new Date(2026, 11, 5).getTime()
    expect(hasBedtimePractice([log('reality-check')], start, end)).toBe(false)
    expect(hasBedtimePractice([log('mild', start - 1)], start, end)).toBe(false)
    expect(hasBedtimePractice([log('ssild', start)], start, end)).toBe(true)
    expect(hasBedtimePractice([log('cue-training', end)], start, end)).toBe(false)
  })
})

describe('HomeScreen', () => {
  it('데이터가 없어도 기본 화면을 보여 준다', async () => {
    seed()
    renderHome()

    expect(screen.getByTestId('home-screen')).toBeInTheDocument()
    expect(screen.getByTestId('home-greeting')).toHaveTextContent('좋은 아침이에요')
    expect(screen.getByTestId('home-date')).toHaveTextContent('12월 4일 (금)')

    const tonight = screen.getByTestId('home-tonight')
    expect(tonight).toHaveTextContent('5시간 뒤 WBTB 알람 · 6시간 뒤부터 소리 신호 4회')
    expect(within(tonight).getByTestId('home-start-sleep')).toHaveTextContent('오늘 밤 시작하기')
    expect(screen.queryByTestId('home-open-sleep')).not.toBeInTheDocument()

    expect(screen.getByText('어젯밤 꿈, 기억나세요?')).toBeInTheDocument()
    expect(screen.getByTestId('home-add-dream')).toHaveTextContent('꿈 기록하기')

    expect(screen.getByTestId('home-streak')).toHaveTextContent('0일')
    expect(screen.getByTestId('home-lucid-count')).toHaveTextContent('0회')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('0/8')

    expect(screen.getByTestId('home-reality-check')).toHaveTextContent('지금 현실 확인하기')
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-routine-rc')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'false')

    expect(screen.getByTestId('home-recent-empty')).toHaveTextContent('아직 기록한 꿈이 없어요')
    expect(screen.queryByTestId('home-recent-dream')).not.toBeInTheDocument()

    // 권한이 허용된 상태(브라우저 기본값)에서는 확인이 끝난 뒤에도 배너가 없어야 합니다.
    await settle()
    expect(screen.queryByTestId('home-allow-notifications')).not.toBeInTheDocument()
    expect(resyncAll).not.toHaveBeenCalled()
  })

  it('오늘의 팁은 가이드 내용 중 하나를 보여 준다', () => {
    seed()
    renderHome()
    const tips = collectTips()
    if (tips.length === 0) {
      expect(screen.queryByTestId('home-tip')).not.toBeInTheDocument()
      return
    }
    const expected = pickDailyTip(NOW, tips)
    expect(expected).not.toBeNull()
    expect(screen.getByTestId('home-tip-text')).toHaveTextContent(expected?.text ?? '')
  })

  it('밤에는 밤 인사를 건넨다', () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 10, 0))
    seed()
    renderHome()
    expect(screen.getByTestId('home-greeting')).toHaveTextContent('편안한 밤 되세요')
  })

  it('계획의 알람을 모두 끄면 꿈 일기만 안내한다', () => {
    const base = defaultData()
    seed({
      settings: { ...base.settings, onboarded: true, plan: { ...DEFAULT_PLAN, wbtbEnabled: false, cueEnabled: false } },
    })
    renderHome()
    expect(screen.getByTestId('home-plan-summary')).toHaveTextContent('알람 없이 꿈 일기만')
  })

  it('오늘 밤 시작하기를 누르면 수면 탭으로 간다', async () => {
    const user = userEvent.setup()
    seed()
    renderHome()
    await user.click(screen.getByTestId('home-start-sleep'))
    expect(screen.getByTestId('location')).toHaveTextContent('/sleep')
  })

  it('진행 중인 수면 세션이 있으면 수면 모드 카드를 보여 준다', async () => {
    const user = userEvent.setup()
    seed({ activeSession: session() })
    renderHome()

    const tonight = screen.getByTestId('home-tonight')
    expect(tonight).toHaveTextContent('수면 모드 진행 중')
    expect(tonight).toHaveTextContent('오후 11:40에 시작했어요')
    expect(screen.queryByTestId('home-start-sleep')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('home-open-sleep'))
    expect(screen.getByTestId('location')).toHaveTextContent('/sleep/active')
  })

  it('WBTB 로 이미 깼으면 알람 예정 시각을 보여 주지 않는다', () => {
    const startedAt = new Date(2026, 11, 4, 4, 0, 0).getTime()
    seed({ activeSession: session({ startedAt, wbtbAt: startedAt + 300 * 60_000 }) })
    const first = renderHome()
    expect(screen.getByTestId('home-tonight')).toHaveTextContent('WBTB 알람은 오전 9:00에 울려요')
    first.unmount()

    seed({ activeSession: session({ startedAt, wbtbAt: startedAt + 300 * 60_000, wbtbWokeAt: NOW.getTime() - 1000 }) })
    renderHome()
    expect(screen.getByTestId('home-tonight')).not.toHaveTextContent('WBTB 알람은')
  })

  it('기록한 꿈과 훈련이 통계와 루틴에 반영된다', async () => {
    const user = userEvent.setup()
    const todayDream = dream({ id: 'today-1', title: '하늘을 나는 꿈', lucid: true, createdAt: NOW.getTime() - 1000 })
    const yesterdayDream = dream({ id: 'yesterday-1', date: YESTERDAY, title: '', content: '바닷가를 걸었다\n파도가 높았다' })
    const older = dream({ id: 'older-1', date: '2026-11-20', title: '옛날 집' })
    const oldest = dream({ id: 'oldest-1', date: '2026-11-10', title: '가장 오래된 꿈' })
    seed({
      dreams: [oldest, yesterdayDream, todayDream, older],
      practice: [log('reality-check'), log('reality-check'), log('reality-check'), log('mild')],
    })
    renderHome()

    expect(screen.getByTestId('home-streak')).toHaveTextContent('2일')
    expect(screen.getByTestId('home-lucid-count')).toHaveTextContent('1회')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('3/8')

    expect(screen.queryByText('어젯밤 꿈, 기억나세요?')).not.toBeInTheDocument()
    expect(screen.getByText('오늘의 꿈을 기록했어요')).toBeInTheDocument()
    expect(screen.getByTestId('home-add-dream')).toHaveTextContent('하나 더 기록')

    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('home-routine-rc')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-routine-rc')).toHaveTextContent('3/8회')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'true')

    const rows = screen.getAllByTestId('home-recent-dream')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('하늘을 나는 꿈')
    expect(rows[0]).toHaveTextContent('오늘')
    expect(rows[0]).toHaveTextContent('자각몽')
    expect(rows[1]).toHaveTextContent('바닷가를 걸었다')
    expect(rows[1]).toHaveTextContent('어제')
    expect(rows[1]).not.toHaveTextContent('자각몽')
    expect(rows[2]).toHaveTextContent('옛날 집')
    expect(screen.queryByText('가장 오래된 꿈')).not.toBeInTheDocument()
    expect(screen.queryByTestId('home-recent-empty')).not.toBeInTheDocument()

    await user.click(rows[1])
    expect(screen.getByTestId('location')).toHaveTextContent('/journal/yesterday-1')
  })

  it('어제 한 훈련과 현실 확인은 오늘 기록으로 세지 않는다', () => {
    const yesterdayNoon = NOW.getTime() - 20 * 60 * 60_000
    seed({ practice: [log('reality-check', yesterdayNoon), log('ssild', yesterdayNoon)] })
    renderHome()
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('0/8')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'false')
  })

  it('현실 확인 목표를 채우면 루틴에 완료로 표시된다', () => {
    const base = defaultData()
    seed({
      settings: { ...base.settings, onboarded: true, rcPerDay: 2 },
      practice: [log('reality-check'), log('reality-check')],
    })
    renderHome()
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('2/2')
    expect(screen.getByTestId('home-routine-rc')).toHaveAttribute('data-done', 'true')
  })

  it('앱을 켜 둔 채 날짜가 바뀌면 오늘 기준도 따라 바뀐다', async () => {
    seed({ dreams: [dream({ id: 'last-night' })], practice: [log('reality-check'), log('mild')] })
    renderHome()
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('1/8')
    expect(screen.getByTestId('home-add-dream')).toHaveTextContent('하나 더 기록')

    // 앱을 백그라운드에 두었다가 다음 날 저녁에 다시 연 경우
    vi.setSystemTime(new Date(2026, 11, 5, 18, 0, 0))
    document.dispatchEvent(new Event('visibilitychange'))

    await waitFor(() => expect(screen.getByTestId('home-date')).toHaveTextContent('12월 5일 (토)'))
    expect(screen.getByTestId('home-greeting')).toHaveTextContent('좋은 저녁이에요')
    expect(screen.getByText('어젯밤 꿈, 기억나세요?')).toBeInTheDocument()
    expect(screen.getByTestId('home-add-dream')).toHaveTextContent('꿈 기록하기')
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('0/8')
    // 어제 기록이 있으므로 연속 기록은 아직 이어집니다.
    expect(screen.getByTestId('home-streak')).toHaveTextContent('1일')
    expect(screen.getAllByTestId('home-recent-dream')[0]).toHaveTextContent('어제')
  })

  it("자정을 넘겨도 새벽 4시 전까지는 전날이 '오늘' 이다", async () => {
    vi.setSystemTime(new Date(2026, 11, 5, 0, 30, 0))
    seed({
      dreams: [dream({ id: 'dec-4', date: '2026-12-04' })],
      practice: [
        log('reality-check', new Date(2026, 11, 4, 22, 0).getTime()),
        log('mild', new Date(2026, 11, 4, 23, 30).getTime()),
      ],
    })
    renderHome()
    // 날짜 표시와 연속 기록은 달력 날짜 그대로예요.
    expect(screen.getByTestId('home-date')).toHaveTextContent('12월 5일 (토)')
    expect(screen.getByTestId('home-streak')).toHaveTextContent('1일')
    // '오늘' 횟수와 루틴은 새벽 4시에 바뀌어요.
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('1/8')
    expect(screen.getByTestId('home-morning-done')).toBeInTheDocument()
    expect(screen.queryByText('어젯밤 꿈, 기억나세요?')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.getByTestId('home-routine-rc')).toHaveTextContent('1/8회')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'true')
    // 최근 꿈도 같은 '오늘' 로 적어요. ('오늘의 꿈을 기록했어요' 바로 아래에 '어제' 라고 하지 않게요)
    expect(screen.getAllByTestId('home-recent-dream')[0]).toHaveTextContent('오늘')

    vi.setSystemTime(new Date(2026, 11, 5, 4, 0, 0))
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByTestId('home-rc-today')).toHaveTextContent('0/8'))
    expect(screen.getByText('어젯밤 꿈, 기억나세요?')).toBeInTheDocument()
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'false')
    expect(screen.getByTestId('home-routine-practice')).toHaveAttribute('data-done', 'false')
    expect(screen.getAllByTestId('home-recent-dream')[0]).toHaveTextContent('어제')
  })

  it("자정~새벽 4시에 꿈 기록하기를 누르면 그 '오늘' 날짜로 새 기록을 연다", async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 0, 30, 0))
    for (const testId of ['home-add-dream', 'home-routine-journal']) {
      seed()
      const view = renderHome({ editor: true })
      await user.click(screen.getByTestId(testId))
      expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-04')
      view.unmount()
    }
    // 새벽 4시부터는 기록 화면의 기본 날짜(오늘) 그대로예요.
    vi.setSystemTime(new Date(2026, 11, 5, 8, 0, 0))
    seed()
    renderHome({ editor: true })
    await user.click(screen.getByTestId('home-add-dream'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
  })

  it("새벽 2시 30분에 그 '오늘' 의 꿈을 이미 적었다면, '하나 더 기록' 은 달력의 오늘 날짜로 연다", async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 5, 2, 30, 0))
    const dreams = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((date) =>
      dream({ id: date, date, createdAt: new Date(`${date}T08:00:00`).getTime() }),
    )
    for (const testId of ['home-add-dream', 'home-routine-journal']) {
      seed({ dreams })
      const view = renderHome({ editor: true })
      expect(screen.getByTestId('home-morning-done')).toBeInTheDocument()
      expect(screen.getByTestId('home-add-dream')).toHaveTextContent('하나 더 기록')
      expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'true')
      // 그날의 꿈 일기는 이미 체크됐으니, 지금 꾼 꿈은 깨어난 날(12월 5일)로 적어야 연속 기록도 이어져요.
      await user.click(screen.getByTestId(testId))
      expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
      view.unmount()
    }
  })

  it('자정~새벽 4시에 달력의 오늘 날짜로 적은 꿈이 있으면, 기억나냐고 다시 묻지 않는다', async () => {
    const user = userEvent.setup()
    // 수면 모드의 '꿈 메모하기' 처럼 날짜를 따로 넘기지 않고 새벽 3시에 적은 꿈 (달력의 오늘, 12월 5일)
    vi.setSystemTime(new Date(2026, 11, 5, 3, 0, 0))
    seed({ dreams: [dream({ id: 'stairs', date: '2026-12-05', title: '계단 꿈', createdAt: new Date(2026, 11, 5, 2, 50).getTime() })] })
    renderHome({ editor: true })
    expect(screen.queryByTestId('home-morning-prompt')).not.toBeInTheDocument()
    expect(screen.queryByText('어젯밤 꿈, 기억나세요?')).not.toBeInTheDocument()
    expect(screen.getByTestId('home-morning-done')).toBeInTheDocument()
    expect(screen.getByTestId('home-routine-journal')).toHaveAttribute('data-done', 'true')
    expect(screen.getAllByTestId('home-recent-dream')[0]).toHaveTextContent('계단 꿈')
    expect(screen.getAllByTestId('home-recent-dream')[0]).toHaveTextContent('오늘')
    // 하나 더 적을 때도 같은 날짜로 열어요.
    await user.click(screen.getByTestId('home-add-dream'))
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-05')
  })

  it("자정~새벽 4시에도 쓰다 만 기록은 제 날짜 그대로 불러오고, '고른 날로 맞췄다' 고 하지 않는다", async () => {
    const user = userEvent.setup()
    const cases: Array<[Date, string, string]> = [
      // [지금, 쓰다 만 기록의 날짜, 알림 글]
      [new Date(2026, 11, 6, 0, 20, 0), '2026-12-06', '쓰다 만 기록을 불러왔어요.'],
      [new Date(2026, 11, 5, 3, 10, 0), '2026-12-05', '쓰다 만 기록을 불러왔어요.'],
      [new Date(2026, 11, 6, 0, 20, 0), '2026-12-03', '12월 3일 (목) 날짜로 쓰다 만 기록을 불러왔어요.'],
    ]
    for (const [now, date, notice] of cases) {
      vi.setSystemTime(now)
      localStorage.setItem('lucid.draft.v1', JSON.stringify({ date, content: '계단을 내려가는 꿈' }))
      seed()
      const view = renderHome({ editor: true })
      await user.click(screen.getByTestId('home-add-dream'))
      expect(screen.getByTestId('editor-date')).toHaveValue(date)
      expect(screen.getByTestId('editor-content')).toHaveValue('계단을 내려가는 꿈')
      expect(screen.getByTestId('editor-draft-notice')).toHaveTextContent(notice)
      expect(screen.getByTestId('editor-draft-notice')).not.toHaveTextContent('고른 날')
      view.unmount()
      // 열어 보기만 했으니 쓰다 만 기록도 제 날짜 그대로예요.
      expect(JSON.parse(localStorage.getItem('lucid.draft.v1') ?? '{}')).toMatchObject({ date })
    }
  })

  it('저장소가 바뀌면 화면도 바로 바뀐다', async () => {
    seed()
    renderHome()
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('0/8')

    actions.logPractice('reality-check', 20)
    await waitFor(() => expect(screen.getByTestId('home-rc-today')).toHaveTextContent('1/8'))

    const added = actions.addDream({
      date: TODAY,
      title: '방금 꾼 꿈',
      content: '',
      lucid: true,
      vividness: 4,
      mood: 'joy',
      tags: [],
      dreamSigns: [],
      techniques: [],
    })
    expect(added).not.toBeNull()
    await waitFor(() => expect(screen.getByTestId('home-lucid-count')).toHaveTextContent('1회'))
    expect(screen.getByTestId('home-streak')).toHaveTextContent('1일')
    expect(screen.getByText('오늘의 꿈을 기록했어요')).toBeInTheDocument()
    expect(getState().dreams).toHaveLength(1)
  })

  it('루틴과 빠른 실행 버튼이 알맞은 화면으로 이동한다', async () => {
    const user = userEvent.setup()
    const targets: Array<[string, string]> = [
      ['home-add-dream', '/journal/new'],
      ['home-reality-check', '/practice/reality-check'],
      ['home-routine-journal', '/journal/new'],
      ['home-routine-rc', '/practice/reality-check'],
      ['home-routine-practice', '/practice'],
    ]
    for (const [testId, path] of targets) {
      seed()
      const view = renderHome()
      await user.click(screen.getByTestId(testId))
      expect(screen.getByTestId('location')).toHaveTextContent(path)
      view.unmount()
    }
  })

  it('알림 권한이 없으면 배너를 보여 주고, 허용하면 다시 예약한 뒤 숨긴다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    seed()
    renderHome()

    const allow = await screen.findByTestId('home-allow-notifications')
    expect(screen.getByText('알림이 꺼져 있어요')).toBeInTheDocument()

    await user.click(allow)
    await waitFor(() => expect(screen.queryByTestId('home-allow-notifications')).not.toBeInTheDocument())
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('알림을 켰어요')
  })

  it('권한이 계속 거부되면 휴대폰 설정을 안내하고 배너를 유지한다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seed()
    renderHome()

    await user.click(await screen.findByTestId('home-allow-notifications'))
    expect(await screen.findByRole('status')).toHaveTextContent('휴대폰 설정에서 루시드의 알림을 허용해 주세요')
    expect(screen.getByTestId('home-allow-notifications')).toBeEnabled()
    expect(resyncAll).not.toHaveBeenCalled()
  })

  it('알림을 쓰지 않으면 권한이 없어도 배너를 보여 주지 않는다', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const base = defaultData()
    seed({ settings: { ...base.settings, onboarded: true, rcEnabled: false, morningEnabled: false } })
    const first = renderHome()
    // 권한 확인이 끝날 시간을 준 뒤에도 배너가 없어야 합니다.
    await settle()
    expect(screen.queryByTestId('home-allow-notifications')).not.toBeInTheDocument()
    first.unmount()

    // 알림은 꺼 두었지만 수면 세션이 진행 중이면 배너가 필요합니다.
    seed({
      settings: { ...base.settings, onboarded: true, rcEnabled: false, morningEnabled: false },
      activeSession: session(),
    })
    renderHome()
    expect(await screen.findByTestId('home-allow-notifications')).toBeInTheDocument()
  })

  it('휴대폰 설정에서 알림을 켜고 돌아오면 배너를 숨기고 다시 예약한다', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seed()
    renderHome()
    await screen.findByTestId('home-allow-notifications')

    localStorage.setItem(PERMISSION_KEY, 'granted')
    document.dispatchEvent(new Event('visibilitychange'))

    await waitFor(() => expect(screen.queryByTestId('home-allow-notifications')).not.toBeInTheDocument())
    expect(resyncAll).toHaveBeenCalledTimes(1)
  })

  it('StrictMode 에서도 효과가 중복되지 않는다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    seed({ dreams: [dream({ lucid: true })], practice: [log('reality-check')], activeSession: session() })
    renderHome({ strict: true })

    expect(screen.getByTestId('home-lucid-count')).toHaveTextContent('1회')
    expect(screen.getByTestId('home-rc-today')).toHaveTextContent('1/8')
    await user.click(await screen.findByTestId('home-allow-notifications'))
    await waitFor(() => expect(screen.queryByTestId('home-allow-notifications')).not.toBeInTheDocument())
    expect(resyncAll).toHaveBeenCalledTimes(1)
  })

  it('화면을 떠나면 등록한 리스너와 타이머를 모두 정리한다', async () => {
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    const intervals = vi.spyOn(window, 'setInterval')
    const cleared = vi.spyOn(window, 'clearInterval')
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seed()
    const view = renderHome({ strict: true })
    await screen.findByTestId('home-allow-notifications')

    view.unmount()
    const count = (spy: MockInstance, type: string): number => spy.mock.calls.filter((c) => c[0] === type).length
    expect(count(added, 'visibilitychange')).toBeGreaterThan(0)
    expect(count(removed, 'visibilitychange')).toBe(count(added, 'visibilitychange'))
    expect(intervals.mock.calls.length).toBeGreaterThan(0)
    expect(cleared.mock.calls.length).toBeGreaterThanOrEqual(intervals.mock.calls.length)

    // 떠난 뒤에 권한이 바뀌어도 아무 일도 일어나지 않아야 합니다.
    localStorage.setItem(PERMISSION_KEY, 'granted')
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(resyncAll).not.toHaveBeenCalled()
  })
})
