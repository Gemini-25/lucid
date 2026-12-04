import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { playCue } from '../../lib/audio'
import { formatTime } from '../../lib/dates'
import { getExactAlarmPermission, openExactAlarmSettings } from '../../lib/notifications'
import { MINUTE, buildSleepSchedule } from '../../lib/schedule'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { DEFAULT_PLAN, LIMITS, type SleepPlan, type SleepSession } from '../../lib/types'
import { MorningScreen, SleepActiveScreen, SleepScreen, WbtbScreen } from './SleepScreen'
import { buildEvents, getNextEvent, minutesBetween } from './shared'

vi.mock('../../lib/sync', () => ({ resyncAll: vi.fn() }))

vi.mock('../../lib/audio', () => ({
  playCue: vi.fn(),
  playSound: vi.fn(),
  playTicks: vi.fn(),
  stopAllSounds: vi.fn(),
}))

vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return { ...actual, getExactAlarmPermission: vi.fn(), openExactAlarmSettings: vi.fn() }
})

/**
 * 방금 나타난 버튼이 눌리기 시작할 때까지의 시간. 진짜 훅을 그대로 쓰되 시간만 조절합니다.
 * 기본은 아주 짧게(빠른 테스트), "직후에는 눌리지 않아요"를 확인할 때는 SOON_NEVER 로 길게 둡니다.
 * 실제 기본 시간(ARM_DELAY_MS)은 맨 아래 useArmed 테스트에서 따로 확인해요.
 */
const armDelay = vi.hoisted(() => ({ ms: 1 }))
const SOON_NEVER = 600_000

vi.mock('./useArmed', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useArmed')>()
  return { ...actual, useArmed: () => actual.useArmed(armDelay.ms) }
})

/** 2026-12-04 오후 11:30 (기기 로컬 시간) */
const NOW = new Date(2026, 11, 4, 23, 30, 0, 0).getTime()
const HOUR = 60 * MINUTE
const PERMISSION_KEY = 'lucid.test.notifPermission'

function Probe() {
  const location = useLocation()
  return <div data-testid="probe">{`${location.pathname}${location.search}`}</div>
}

function renderAt(path: string, strict = false) {
  const tree = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sleep" element={<SleepScreen />} />
        <Route path="/sleep/active" element={<SleepActiveScreen />} />
        <Route path="/sleep/wbtb" element={<WbtbScreen />} />
        <Route path="/sleep/morning" element={<MorningScreen />} />
        <Route path="*" element={<Probe />} />
      </Routes>
      <ToastHost />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

function makeSession(patch: Partial<SleepSession> = {}, plan: SleepPlan = DEFAULT_PLAN): SleepSession {
  const startedAt = patch.startedAt ?? NOW
  const schedule = buildSleepSchedule(startedAt, plan)
  return {
    id: 'session-1',
    startedAt,
    endedAt: null,
    plan,
    wbtbAt: schedule.wbtbAt,
    cueTimes: schedule.cueTimes,
    wbtbWokeAt: null,
    backToSleepAt: null,
    techniques: ['wbtb', 'cue'],
    ...patch,
  }
}

function seedActive(patch: Partial<SleepSession> = {}, plan: SleepPlan = DEFAULT_PLAN): SleepSession {
  const session = makeSession(patch, plan)
  __resetStoreForTests({ ...getState(), activeSession: session })
  return session
}

/** 앱이 백그라운드에서 돌아온 것처럼 시계를 즉시 갱신합니다. */
function resumeApp(): void {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** 앱으로 돌아온 뒤, 그때 시작된 비동기 확인(알림 권한 등)이 끝날 때까지 기다립니다. */
async function resumeAppAndSettle(): Promise<void> {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })
}

/**
 * 방금 나타난 확인 버튼과 화면 아래 버튼은 잠깐 눌리지 않아요 (두 번 누르기 방지).
 * 눌릴 수 있게 될 때까지 기다렸다가 누릅니다.
 */
async function clickWhenArmed(user: UserEvent, element: HTMLElement): Promise<void> {
  await waitForArmed(element)
  await user.click(element)
}

/** 버튼이 눌릴 수 있게 될 때까지 기다립니다. (기기가 느려도 흔들리지 않게 넉넉히) */
async function waitForArmed(element: HTMLElement): Promise<void> {
  await waitFor(() => expect(element).toBeEnabled(), { timeout: 4000 })
}

/** 화면이 꺼졌거나(hidden) 다시 켜진(visible) 상태를 흉내 냅니다. */
function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

function restoreVisibility(): void {
  Reflect.deleteProperty(document, 'visibilityState')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  armDelay.ms = 1
  localStorage.clear()
  __resetStoreForTests()
  vi.mocked(resyncAll).mockResolvedValue(undefined)
  vi.mocked(playCue).mockReturnValue(() => {})
  vi.mocked(getExactAlarmPermission).mockResolvedValue('granted')
  vi.mocked(openExactAlarmSettings).mockResolvedValue('granted')
})

afterEach(() => {
  cleanup()
  restoreVisibility()
  vi.useRealTimers()
})

describe('shared 계산', () => {
  it('알람을 시간순으로 정렬하고 잘못된 값은 버려요', () => {
    const events = buildEvents(300, [500, Number.NaN, 100, -5])
    expect(events).toEqual([
      { at: 100, kind: 'cue' },
      { at: 300, kind: 'wbtb' },
      { at: 500, kind: 'cue' },
    ])
    expect(buildEvents(null, [])).toEqual([])
    expect(buildEvents(null, undefined)).toEqual([])
  })

  it('다음 알람: 깨기 전에는 WBTB, 깬 뒤에는 다음 신호, 다 지나면 null', () => {
    const session = makeSession()
    expect(getNextEvent(session, NOW)).toEqual({ at: NOW + 300 * MINUTE, kind: 'wbtb' })
    // WBTB 시각이 지나면 다음 소리 신호
    expect(getNextEvent(session, NOW + 301 * MINUTE)).toEqual({ at: NOW + 360 * MINUTE, kind: 'cue' })
    // 미리 깼다고 기록하면 WBTB 알람은 더 울리지 않으므로 신호가 다음
    expect(getNextEvent({ ...session, wbtbWokeAt: NOW + 60 * MINUTE }, NOW + 61 * MINUTE)?.kind).toBe('cue')
    expect(getNextEvent(session, NOW + 20 * HOUR)).toBeNull()
    expect(getNextEvent({ ...session, wbtbAt: null, cueTimes: [] }, NOW)).toBeNull()
  })

  it('분 계산은 음수나 잘못된 값에도 0 을 돌려줘요', () => {
    expect(minutesBetween(NOW, NOW + 130 * MINUTE + 59_000)).toBe(130)
    expect(minutesBetween(NOW, NOW - MINUTE)).toBe(0)
    expect(minutesBetween(Number.NaN, NOW)).toBe(0)
  })
})

describe('SleepScreen · 계획 편집', () => {
  it('WBTB 토글과 스테퍼가 settings.plan 을 바로 저장해요', async () => {
    const user = userEvent.setup()
    renderAt('/sleep')
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '수면' })).toBeInTheDocument()

    const after = screen.getByTestId('sleep-wbtb-after')
    expect(within(after).getByText('5시간')).toBeInTheDocument()
    await user.click(within(after).getByRole('button', { name: /늘리기/ }))
    expect(getState().settings.plan.wbtbAfterMinutes).toBe(
      DEFAULT_PLAN.wbtbAfterMinutes + LIMITS.wbtbAfterMinutes.step,
    )
    expect(within(screen.getByTestId('sleep-wbtb-after')).getByText('5시간 15분')).toBeInTheDocument()

    const awake = screen.getByTestId('sleep-wbtb-awake')
    await user.click(within(awake).getByRole('button', { name: /늘리기/ }))
    expect(getState().settings.plan.wbtbAwakeMinutes).toBe(
      DEFAULT_PLAN.wbtbAwakeMinutes + LIMITS.wbtbAwakeMinutes.step,
    )

    const toggle = screen.getByTestId('sleep-wbtb-toggle')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await user.click(toggle)
    expect(getState().settings.plan.wbtbEnabled).toBe(false)
    expect(screen.getByTestId('sleep-wbtb-toggle')).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByTestId('sleep-wbtb-after')).not.toBeInTheDocument()
  })

  it('소리 신호 토글, 스테퍼, 크기 선택이 settings.plan 을 바꿔요', async () => {
    const user = userEvent.setup()
    renderAt('/sleep')

    await user.click(within(screen.getByTestId('sleep-cue-start')).getByRole('button', { name: /줄이기/ }))
    expect(getState().settings.plan.cueStartAfterMinutes).toBe(
      DEFAULT_PLAN.cueStartAfterMinutes - LIMITS.cueStartAfterMinutes.step,
    )

    await user.click(within(screen.getByTestId('sleep-cue-interval')).getByRole('button', { name: /늘리기/ }))
    expect(getState().settings.plan.cueIntervalMinutes).toBe(
      DEFAULT_PLAN.cueIntervalMinutes + LIMITS.cueIntervalMinutes.step,
    )

    const count = screen.getByTestId('sleep-cue-count')
    expect(within(count).getByText(`${DEFAULT_PLAN.cueCount}회`)).toBeInTheDocument()
    await user.click(within(count).getByRole('button', { name: /늘리기/ }))
    expect(getState().settings.plan.cueCount).toBe(DEFAULT_PLAN.cueCount + 1)

    await user.click(screen.getByRole('button', { name: '크게' }))
    expect(getState().settings.plan.cueVolume).toBe('loud')
    expect(screen.getByRole('button', { name: '크게' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: '신호 들어보기' }))
    expect(playCue).toHaveBeenCalledWith('loud')

    await user.click(screen.getByTestId('sleep-cue-toggle'))
    expect(getState().settings.plan.cueEnabled).toBe(false)
    expect(screen.queryByTestId('sleep-cue-start')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sleep-train-start')).not.toBeInTheDocument()
  })

  it('스테퍼는 허용 범위를 넘지 않아요', async () => {
    const user = userEvent.setup()
    actions.updatePlan({ wbtbAfterMinutes: LIMITS.wbtbAfterMinutes.max, cueCount: LIMITS.cueCount.min })
    renderAt('/sleep')
    const plus = within(screen.getByTestId('sleep-wbtb-after')).getByRole('button', { name: /늘리기/ })
    expect(plus).toBeDisabled()
    await user.click(plus)
    expect(getState().settings.plan.wbtbAfterMinutes).toBe(LIMITS.wbtbAfterMinutes.max)
    expect(within(screen.getByTestId('sleep-cue-count')).getByRole('button', { name: /줄이기/ })).toBeDisabled()
  })

  it('예상 시간표에 WBTB 시각과 신호 시각이 모두 나와요', async () => {
    const user = userEvent.setup()
    renderAt('/sleep')
    const timeline = within(screen.getByTestId('sleep-timeline'))
    // 오후 11:30 에 잠들면 5시간 뒤 WBTB, 6시간 뒤부터 30분 간격으로 신호 4번
    expect(timeline.getByText('오전 4:30 · WBTB 알람')).toBeInTheDocument()
    for (const time of ['오전 5:30', '오전 6:00', '오전 6:30', '오전 7:00']) {
      expect(timeline.getByText(`${time} · 소리 신호`)).toBeInTheDocument()
    }
    expect(timeline.getAllByRole('listitem')).toHaveLength(1 + DEFAULT_PLAN.cueCount)

    // 계획을 바꾸면 시간표도 바로 바뀌어요
    await user.click(within(screen.getByTestId('sleep-wbtb-after')).getByRole('button', { name: /줄이기/ }))
    expect(
      within(screen.getByTestId('sleep-timeline')).getByText('오전 4:15 · WBTB 알람'),
    ).toBeInTheDocument()
  })

  it('시간표는 실제 예약 계산(buildSleepSchedule)과 같아요', () => {
    actions.updatePlan({ cueStartAfterMinutes: 300, cueIntervalMinutes: 10, cueCount: 3 })
    renderAt('/sleep')
    const schedule = buildSleepSchedule(NOW, getState().settings.plan)
    const timeline = within(screen.getByTestId('sleep-timeline'))
    expect(schedule.cueTimes).toHaveLength(3)
    for (const t of schedule.cueTimes) {
      expect(timeline.getByText(`${formatTime(t)} · 소리 신호`)).toBeInTheDocument()
    }
  })

  it('알람을 모두 끄면 안내 문구를 보여 줘요', () => {
    actions.updatePlan({ wbtbEnabled: false, cueEnabled: false })
    renderAt('/sleep')
    const timeline = within(screen.getByTestId('sleep-timeline'))
    expect(timeline.getByText('예약할 알람이 없어요. 꿈 일기만 기록해요.')).toBeInTheDocument()
    expect(timeline.queryByRole('listitem')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sleep-train-start')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-start')).toBeInTheDocument()
  })

  it('잠들기 전 확인 목록을 보여 줘요', () => {
    renderAt('/sleep')
    const list = within(screen.getByTestId('sleep-checklist'))
    expect(list.getAllByRole('listitem')).toHaveLength(7)
    expect(list.getByText(/방해 금지 모드에서도 알람은 허용/)).toBeInTheDocument()
    // 워치가 휴대폰 알람 소리를 끄는 경우와, 밤사이 다시 시작되면 알람이 울리지 않는 경우를 알려 줘요
    expect(list.getByText(/스마트워치를 차고 잔다면/)).toBeInTheDocument()
    expect(list.getByText(/자동 다시 시작/)).toBeInTheDocument()
  })

  it('신호 훈련 후 시작은 훈련 화면으로 가요', async () => {
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-train-start'))
    expect(await screen.findByTestId('probe')).toHaveTextContent('/practice/cue-training?from=sleep')
    // 세션은 훈련 화면이 시작해요. 여기서는 만들지 않아요
    expect(getState().activeSession).toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(openExactAlarmSettings).not.toHaveBeenCalled()
  })

  it('신호 훈련 후 시작도 알림 권한이 없으면 먼저 알려 주고, 취소하면 그대로 있어요', async () => {
    // 훈련이 끝나면 그대로 잠들기 때문에, 알람이 울리지 않는다는 사실을 훈련 전에 알려야 해요
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-train-start'))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('알림이 허용되지 않았어요')).toBeInTheDocument()
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
    expect(screen.getByTestId('sleep-train-start')).toBeEnabled()
    expect(getState().activeSession).toBeNull()
  })

  it("신호 훈련 후 시작: 권한이 없어도 '그래도 시작'을 누르면 훈련 화면으로 가요", async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-train-start'))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '그래도 시작' }))

    expect(await screen.findByTestId('probe')).toHaveTextContent('/practice/cue-training?from=sleep')
    // 수면 세션을 여기서 시작해 버리면 안 돼요
    expect(getState().activeSession).toBeNull()
    expect(screen.queryByTestId('sleep-active')).not.toBeInTheDocument()
  })

  it('신호 훈련 후 시작: 방금 알림을 허용받으면 예약을 다시 맞추고, 정확한 알람 설정도 먼저 확인해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    vi.mocked(getExactAlarmPermission).mockResolvedValue('denied')
    vi.mocked(openExactAlarmSettings).mockResolvedValue('granted')
    renderAt('/sleep')
    const button = screen.getByTestId('sleep-train-start')
    fireEvent.click(button)
    fireEvent.click(button)

    expect(await screen.findByTestId('probe')).toHaveTextContent('/practice/cue-training?from=sleep')
    expect(localStorage.getItem(PERMISSION_KEY)).toBe('granted')
    expect(openExactAlarmSettings).toHaveBeenCalledTimes(1)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(getState().activeSession).toBeNull()
  })
})

describe('SleepScreen · 수면 시작', () => {
  it('시작하면 activeSession 이 생기고 수면 모드 화면으로 가요', async () => {
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()

    const session = getState().activeSession
    expect(session).not.toBeNull()
    expect(session?.startedAt).toBe(NOW)
    expect(session?.wbtbAt).toBe(NOW + DEFAULT_PLAN.wbtbAfterMinutes * MINUTE)
    expect(session?.cueTimes).toHaveLength(DEFAULT_PLAN.cueCount)
    expect(session?.plan).toEqual(getState().settings.plan)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(openExactAlarmSettings).not.toHaveBeenCalled()
  })

  it('연속으로 눌러도 세션은 한 번만 시작돼요', async () => {
    const startSpy = vi.spyOn(actions, 'startSession')
    renderAt('/sleep')
    const button = screen.getByTestId('sleep-start')
    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(startSpy).toHaveBeenCalledTimes(1)
    expect(resyncAll).toHaveBeenCalledTimes(1)
  })

  it('알림 권한이 없으면 안내 창을 띄우고, 취소하면 시작하지 않아요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('알림이 허용되지 않았어요')).toBeInTheDocument()
    expect(getState().activeSession).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(getState().activeSession).toBeNull()
    expect(screen.getByTestId('sleep-start')).toBeEnabled()
  })

  it("권한이 없어도 '그래도 시작'을 누르면 시작해요", async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '그래도 시작' }))

    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
    expect(openExactAlarmSettings).not.toHaveBeenCalled()
    // 알람이 울리지 않는다는 사실을 수면 모드 화면에서도 알려 줘요
    expect(await screen.findByText(/알림이 꺼져 있어서 알람이 울리지 않아요/)).toBeInTheDocument()
  })

  it('알람이 없는 계획은 권한이 없어도 바로 시작해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    actions.updatePlan({ wbtbEnabled: false, cueEnabled: false })
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const session = getState().activeSession
    expect(session?.wbtbAt).toBeNull()
    expect(session?.cueTimes).toEqual([])
    expect(screen.getByTestId('sleep-next')).toHaveTextContent('남은 알람이 없어요')
  })

  it('정확한 알람 권한이 없으면 설정 화면을 연 뒤에 시작해요', async () => {
    vi.mocked(getExactAlarmPermission).mockResolvedValue('denied')
    vi.mocked(openExactAlarmSettings).mockResolvedValue('denied')
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(openExactAlarmSettings).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/알람 및 리마인더/)).toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
  })

  it('권한을 확인하는 사이에 화면을 떠나면 시작하지 않아요', async () => {
    let resolveExact: (v: 'granted' | 'denied') => void = () => {}
    vi.mocked(getExactAlarmPermission).mockReturnValue(
      new Promise((resolve) => {
        resolveExact = resolve
      }),
    )
    const user = userEvent.setup()
    const { unmount } = renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    await vi.waitFor(() => expect(getExactAlarmPermission).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('sleep-start')).toBeDisabled()
    unmount()
    await act(async () => {
      resolveExact('granted')
      await Promise.resolve()
    })
    expect(getState().activeSession).toBeNull()
    expect(resyncAll).not.toHaveBeenCalled()
  })

  it('신호 미리 듣기는 화면을 떠나면 멈춰요', async () => {
    const stop = vi.fn()
    vi.mocked(playCue).mockReturnValue(stop)
    const user = userEvent.setup()
    const { unmount } = renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-cue-preview'))
    expect(playCue).toHaveBeenCalledWith(DEFAULT_PLAN.cueVolume)
    expect(stop).not.toHaveBeenCalled()
    // 다시 누르면 앞의 소리를 멈추고 새로 재생해요
    await user.click(screen.getByTestId('sleep-cue-preview'))
    expect(stop).toHaveBeenCalledTimes(1)
    unmount()
    expect(stop).toHaveBeenCalledTimes(2)
  })

  it('권한 확인이 실패해도 오류 없이 시작해요', async () => {
    vi.mocked(getExactAlarmPermission).mockRejectedValue(new Error('boom'))
    vi.mocked(resyncAll).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
  })
})

describe('SleepScreen · 진행 중인 세션', () => {
  it('시작 시각, 지난 시간, 다음 알람을 보여 줘요', () => {
    const session = seedActive({ startedAt: NOW - 130 * MINUTE })
    renderAt('/sleep')
    const card = within(screen.getByTestId('sleep-active-card'))
    expect(card.getByText('수면 모드 진행 중')).toBeInTheDocument()
    expect(card.getByText(formatTime(session.startedAt))).toBeInTheDocument()
    expect(card.getByTestId('sleep-elapsed')).toHaveTextContent('2시간 10분')
    expect(card.getByTestId('sleep-next')).toHaveTextContent(`${formatTime(session.wbtbAt ?? 0)} · WBTB 알람`)
    expect(screen.queryByTestId('sleep-start')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sleep-wbtb-toggle')).not.toBeInTheDocument()
  })

  it('WBTB 로 깬 뒤에는 다음 소리 신호를, 다 지나면 남은 알람이 없다고 알려 줘요', () => {
    const session = seedActive({ startedAt: NOW - 310 * MINUTE, wbtbWokeAt: NOW - 8 * MINUTE })
    const { unmount } = renderAt('/sleep')
    expect(screen.getByTestId('sleep-next')).toHaveTextContent(`${formatTime(session.cueTimes[0])} · 소리 신호`)
    unmount()

    seedActive({ startedAt: NOW - 12 * HOUR })
    renderAt('/sleep')
    expect(screen.getByTestId('sleep-next')).toHaveTextContent('남은 알람이 없어요')
  })

  it('알림이 꺼져 있으면 알람이 울린다고 하지 않고, 설정에서 켜고 돌아오면 다시 예약해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seedActive({ startedAt: NOW - 30 * MINUTE })
    renderAt('/sleep')
    const note = screen.getByTestId('sleep-alarm-note')
    await vi.waitFor(() => expect(note).toHaveTextContent('알림이 꺼져 있어서 알람이 울리지 않아요'))
    expect(note).not.toHaveTextContent('앱을 닫아도 울려요')
    expect(resyncAll).not.toHaveBeenCalled()

    // 휴대폰 설정에서 알림을 허용하고 앱으로 돌아옴
    localStorage.setItem(PERMISSION_KEY, 'granted')
    await resumeAppAndSettle()
    expect(note).toHaveTextContent('알람은 화면이 꺼져 있거나 앱을 닫아도 울려요.')
    expect(resyncAll).toHaveBeenCalledTimes(1)

    // 그 뒤로는 앱을 오갈 때마다 다시 예약하지 않아요
    await resumeAppAndSettle()
    expect(resyncAll).toHaveBeenCalledTimes(1)
  })

  it('울릴 알람이 없는 세션에서는 알람이 울린다는 안내를 하지 않아요', async () => {
    seedActive({ startedAt: NOW - 30 * MINUTE, wbtbAt: null, cueTimes: [], techniques: [] })
    renderAt('/sleep')
    await resumeAppAndSettle()
    const note = screen.getByTestId('sleep-alarm-note')
    expect(note).toHaveTextContent('오늘 밤 계획은 세션을 끝낸 뒤에 바꿀 수 있어요.')
    expect(note).not.toHaveTextContent('울려요')
    expect(note).not.toHaveTextContent('울리지 않아요')
    expect(screen.queryByTestId('sleep-session-timeline')).not.toBeInTheDocument()
  })

  it('수면 모드 열기는 수면 모드 화면으로 가요', async () => {
    seedActive({ startedAt: NOW - 10 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep')
    await user.click(screen.getByTestId('sleep-open-active'))
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
  })

  it('세션 종료는 확인을 거쳐 아침 화면으로 가요', async () => {
    seedActive({ startedAt: NOW - 7 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep')

    await user.click(screen.getByTestId('sleep-end'))
    let dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(getState().activeSession).not.toBeNull()
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()

    await user.click(screen.getByTestId('sleep-end'))
    dialog = screen.getByRole('dialog')
    await clickWhenArmed(user, within(dialog).getByRole('button', { name: '세션 종료' }))
    expect(await screen.findByTestId('morning-screen')).toBeInTheDocument()
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions).toHaveLength(1)
  })
})

describe('SleepActiveScreen', () => {
  it('진행 중인 세션이 없으면 수면 탭으로 돌아가요', () => {
    renderAt('/sleep/active')
    expect(screen.queryByTestId('sleep-active')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
  })

  it('시계, 잠든 시간, 다음 알람, 안내를 보여 줘요', async () => {
    const session = seedActive({ startedAt: NOW - 130 * MINUTE })
    renderAt('/sleep/active')
    expect(screen.getByTestId('sleep-clock')).toHaveTextContent('오후 11:30')
    expect(screen.getByText('잠자리에 든 지 2시간 10분')).toBeInTheDocument()
    expect(screen.getByTestId('sleep-next')).toHaveTextContent(
      `다음 알람 · ${formatTime(session.wbtbAt ?? 0)} · WBTB 알람`,
    )
    expect(await screen.findByText('화면을 끄고 주무세요. 알람은 그대로 울려요.')).toBeInTheDocument()
    // WBTB 시각 전에는 눈에 띄지 않는 버튼
    expect(screen.getByTestId('sleep-woke')).toHaveClass('btn-ghost')
  })

  it('백그라운드에서 돌아오면 시각 기준으로 다시 계산해요', () => {
    seedActive({ startedAt: NOW - 10 * MINUTE })
    renderAt('/sleep/active')
    expect(screen.getByText('잠자리에 든 지 10분')).toBeInTheDocument()

    vi.setSystemTime(NOW + 291 * MINUTE)
    resumeApp()
    expect(screen.getByText('잠자리에 든 지 5시간 1분')).toBeInTheDocument()
    expect(screen.getByTestId('sleep-clock')).toHaveTextContent('오전 4:21')
    // WBTB 시각이 지났고 아직 깼다고 하지 않았으면 버튼이 눈에 띄어요
    expect(screen.getByTestId('sleep-woke')).toHaveClass('btn-secondary')
    expect(screen.getByTestId('sleep-next')).toHaveTextContent('소리 신호')
  })

  it('알림이 꺼져 있으면 경고하고, 설정에서 켜고 돌아오면 알람을 다시 예약해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seedActive({ startedAt: NOW - 30 * MINUTE })
    renderAt('/sleep/active', true)
    const hint = screen.getByTestId('sleep-hint')
    await vi.waitFor(() => expect(hint).toHaveTextContent('알림이 꺼져 있어서 알람이 울리지 않아요'))
    expect(resyncAll).not.toHaveBeenCalled()

    // 화면이 꺼진 동안에는 확인하지 않아요
    localStorage.setItem(PERMISSION_KEY, 'granted')
    setVisibility('hidden')
    await resumeAppAndSettle()
    expect(hint).toHaveTextContent('알림이 꺼져 있어서 알람이 울리지 않아요')
    expect(resyncAll).not.toHaveBeenCalled()

    // 휴대폰 설정에서 알림을 허용하고 앱으로 돌아옴
    setVisibility('visible')
    await resumeAppAndSettle()
    expect(hint).toHaveTextContent('화면을 끄고 주무세요. 알람은 그대로 울려요.')
    expect(resyncAll).toHaveBeenCalledTimes(1)

    await resumeAppAndSettle()
    expect(resyncAll).toHaveBeenCalledTimes(1)
  })

  it('화면을 떠난 뒤에는 알림 권한을 다시 확인하지 않아요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seedActive({ startedAt: NOW - 30 * MINUTE })
    const { unmount } = renderAt('/sleep/active')
    await vi.waitFor(() => expect(screen.getByTestId('sleep-hint')).toHaveTextContent('알림이 꺼져 있어서'))
    unmount()
    localStorage.setItem(PERMISSION_KEY, 'granted')
    await resumeAppAndSettle()
    expect(resyncAll).not.toHaveBeenCalled()
  })

  it('남은 알람이 없으면 알람이 울린다는 안내 대신 아침 기록을 안내해요', async () => {
    // 알림이 꺼져 있어도, 더 울릴 알람이 없으면 경고할 필요가 없어요
    localStorage.setItem(PERMISSION_KEY, 'denied')
    seedActive({ startedAt: NOW - 9 * HOUR })
    renderAt('/sleep/active')
    await resumeAppAndSettle()
    expect(screen.getByTestId('sleep-next')).toHaveTextContent('남은 알람이 없어요')
    expect(screen.getByTestId('sleep-hint')).toHaveTextContent('화면을 끄고 주무세요. 아침에 일어나면 꿈을 기록해요.')
  })

  it('깼어요 버튼은 WBTB 화면으로 가요', async () => {
    seedActive({ startedAt: NOW - 301 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW)
  })

  it('WBTB 알람 전에 깼어요를 누르면, 알람이 꺼진다고 알리고 한 번 더 물어봐요', async () => {
    // WBTB 화면에 들어가면 예약된 알람이 꺼지므로, 어두운 데서 잘못 눌렀을 때 알람을 잃지 않게 해요
    const session = seedActive({ startedAt: NOW - 60 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))

    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('지금 WBTB 를 시작할까요?')).toBeInTheDocument()
    expect(dialog).toHaveTextContent(`${formatTime(session.wbtbAt ?? 0)}에 맞춰 둔 WBTB 알람은 울리지 않아요`)
    expect(screen.queryByTestId('wbtb-screen')).not.toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()

    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    dialog = screen.getByRole('dialog')
    await clickWhenArmed(user, within(dialog).getByRole('button', { name: '지금 시작' }))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW)
  })

  it('WBTB 알람이 없거나 이미 깼다고 기록한 세션에서는 묻지 않고 바로 가요', async () => {
    const user = userEvent.setup()
    seedActive({ startedAt: NOW - 60 * MINUTE, wbtbAt: null, techniques: ['cue'] })
    const first = renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    first.unmount()

    seedActive({ startedAt: NOW - 60 * MINUTE, wbtbWokeAt: NOW - 5 * MINUTE })
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW - 5 * MINUTE)
  })

  it('알람 시각이 지났는지는 화면에 그려진 시계가 아니라 누르는 순간의 시각으로 판단해요', async () => {
    seedActive({ startedAt: NOW - 299 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    // 화면은 아직 갱신되지 않았지만(1초 간격) 실제로는 알람 시각이 지남
    vi.setSystemTime(NOW + 2 * MINUTE)
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 2 * MINUTE)
  })

  it('세션 종료 확인 버튼은 창이 뜬 직후에는 눌리지 않아요 (두 번 누르기 방지)', async () => {
    // 수면 모드 화면에서는 종료 버튼과 확인 버튼이 같은 자리에 있어서, 두 번 누르면 확인까지 넘어가 버려요
    seedActive({ startedAt: NOW - 2 * HOUR })
    renderAt('/sleep/active')
    const end = screen.getByTestId('sleep-end')
    await waitForArmed(end)

    armDelay.ms = SOON_NEVER
    fireEvent.click(end)
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: '세션 종료' })
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    expect(screen.queryByTestId('morning-screen')).not.toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
    expect(getState().sessions).toHaveLength(0)

    // 취소는 바로 눌려요
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
  })

  it('확인 창을 닫았다가 다시 열면 확인 버튼이 다시 잠깐 막혀요', async () => {
    seedActive({ startedAt: NOW - 2 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-end'))
    let dialog = screen.getByRole('dialog')
    await waitForArmed(within(dialog).getByRole('button', { name: '세션 종료' }))
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    armDelay.ms = SOON_NEVER
    await user.click(screen.getByTestId('sleep-end'))
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: '세션 종료' })).toBeDisabled()
    expect(getState().activeSession).not.toBeNull()
  })

  it("'지금 수면 시작'을 두 번 눌러도, 같은 자리에 나타난 버튼이 따라 눌리지 않아요", async () => {
    armDelay.ms = SOON_NEVER
    renderAt('/sleep')
    fireEvent.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    // 수면 모드 화면이 뜬 직후에 이어진 두 번째 터치
    for (const id of ['sleep-note', 'sleep-woke', 'sleep-end']) {
      expect(screen.getByTestId(id)).toBeDisabled()
      fireEvent.click(screen.getByTestId(id))
    }
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument()
    expect(screen.queryByTestId('wbtb-screen')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()
  })

  it('꿈 메모하기는 일기 작성 화면으로 가요', async () => {
    seedActive({ startedAt: NOW - 60 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByRole('button', { name: '꿈 메모하기' }))
    expect(screen.getByTestId('probe')).toHaveTextContent('/journal/new')
    expect(getState().activeSession).not.toBeNull()
  })

  it('세션 종료는 확인을 거쳐 아침 화면에서 마무리돼요', async () => {
    seedActive({ startedAt: NOW - 8 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep/active')
    await clickWhenArmed(user, screen.getByTestId('sleep-end'))
    await clickWhenArmed(user, within(screen.getByRole('dialog')).getByRole('button', { name: '세션 종료' }))
    expect(await screen.findByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('8시간')
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions).toHaveLength(1)
  })
})

describe('WbtbScreen', () => {
  it('진행 중인 세션이 없으면 수면 탭으로 돌아가요', () => {
    renderAt('/sleep/wbtb')
    expect(screen.queryByTestId('wbtb-screen')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
  })

  it('들어오면 wbtbWokeAt 을 기록하고 안내를 보여 줘요', () => {
    seedActive({ startedAt: NOW - 300 * MINUTE, techniques: ['cue'] })
    renderAt('/sleep/wbtb', true)
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(screen.getByText('잠깐 깨어 있어요')).toBeInTheDocument()

    const session = getState().activeSession
    expect(session?.wbtbWokeAt).toBe(NOW)
    expect(session?.backToSleepAt).toBeNull()
    expect(session?.techniques).toEqual(['cue', 'wbtb'])
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('0:00')
    expect(screen.getByText('불을 약하게 켜고 몸을 일으켜 앉으세요')).toBeInTheDocument()
    expect(screen.getByText('방금 꾼 꿈을 떠올리고 짧게 메모하세요')).toBeInTheDocument()
    expect(screen.getByText('화면은 오래 보지 마세요')).toBeInTheDocument()
  })

  it('깨어 있는 시간은 처음 깬 시각 기준으로 흐르고, 목표에 닿으면 알려 줘요', () => {
    seedActive({ startedAt: NOW - 300 * MINUTE })
    renderAt('/sleep/wbtb')
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('0:00')
    expect(screen.queryByText('이제 다시 잠자리에 들 시간이에요')).not.toBeInTheDocument()

    vi.setSystemTime(NOW + 4 * MINUTE + 5_000)
    resumeApp()
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('4:05')
    expect(screen.getByTestId('wbtb-status')).toHaveTextContent('6분쯤 더 깨어 있어요')

    vi.setSystemTime(NOW + DEFAULT_PLAN.wbtbAwakeMinutes * MINUTE)
    resumeApp()
    expect(screen.getByText('이제 다시 잠자리에 들 시간이에요')).toBeInTheDocument()
    // 처음 깬 시각은 그대로
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW)
  })

  it('이미 기록된 깬 시각은 다시 들어와도 유지돼요', () => {
    seedActive({ startedAt: NOW - 311 * MINUTE, wbtbWokeAt: NOW - 11 * MINUTE })
    renderAt('/sleep/wbtb')
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW - 11 * MINUTE)
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('11:00')
    expect(screen.getByText('이제 다시 잠자리에 들 시간이에요')).toBeInTheDocument()
  })

  it('다시 잠들었다가 한참 뒤에 또 깨면 시간을 처음부터 다시 재요', () => {
    seedActive({
      startedAt: NOW - 400 * MINUTE,
      wbtbWokeAt: NOW - 100 * MINUTE,
      backToSleepAt: NOW - 85 * MINUTE,
    })
    renderAt('/sleep/wbtb', true)
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW)
    expect(getState().activeSession?.backToSleepAt).toBeNull()
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('0:00')
  })

  it('화면이 꺼진 채 알람으로 열리면 기록을 미루고, 화면을 켜는 순간 기록해요', () => {
    // 아직 자고 있을 수 있으므로 남은 WBTB 알람이 취소되면 안 돼요
    seedActive({ startedAt: NOW - 300 * MINUTE })
    setVisibility('hidden')
    renderAt('/sleep/wbtb', true)
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()

    // 화면이 꺼진 동안의 이벤트로는 기록하지 않아요
    vi.setSystemTime(NOW + 5 * MINUTE)
    resumeApp()
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()

    vi.setSystemTime(NOW + 7 * MINUTE)
    setVisibility('visible')
    resumeApp()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 7 * MINUTE)
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('0:00')

    // 한 번 기록한 뒤에는 화면을 껐다 켜도 바뀌지 않아요
    vi.setSystemTime(NOW + 9 * MINUTE)
    resumeApp()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 7 * MINUTE)
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('2:00')
  })

  it('화면이 꺼진 채 화면을 떠나면 깼다고 기록하지 않아요', () => {
    seedActive({ startedAt: NOW - 300 * MINUTE })
    setVisibility('hidden')
    const { unmount } = renderAt('/sleep/wbtb')
    unmount()
    setVisibility('visible')
    resumeApp()
    fireEvent.pointerDown(document.body)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()
  })

  it('화면 상태를 잘못 알려 주는 기기에서도, 화면을 만지면 깼다고 기록해요', () => {
    // 기록이 안 되면 남은 WBTB 알람이 안내를 따라 하는 동안 계속 울리게 돼요
    seedActive({ startedAt: NOW - 300 * MINUTE })
    setVisibility('hidden')
    renderAt('/sleep/wbtb', true)
    expect(getState().activeSession?.wbtbWokeAt).toBeNull()

    vi.setSystemTime(NOW + 2 * MINUTE)
    act(() => {
      fireEvent.pointerDown(screen.getByTestId('wbtb-screen'))
    })
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 2 * MINUTE)

    // 처음 한 번만 기록해요
    vi.setSystemTime(NOW + 3 * MINUTE)
    act(() => {
      fireEvent.pointerDown(screen.getByTestId('wbtb-screen'))
    })
    setVisibility('visible')
    resumeApp()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 2 * MINUTE)
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('1:00')
  })

  it('벌써 아침이면 WBTB 화면에서도 세션을 끝낼 수 있어요', async () => {
    seedActive({ startedAt: NOW - 9 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep/wbtb')
    await user.click(screen.getByTestId('wbtb-end'))
    await clickWhenArmed(user, within(screen.getByRole('dialog')).getByRole('button', { name: '세션 종료' }))
    expect(await screen.findByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('9시간')
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions).toHaveLength(1)
  })

  it('WBTB 를 다녀온 뒤에도 뒤로 한 번이면 수면 탭으로 나가고, 깬 기록은 그대로예요', async () => {
    seedActive({ startedAt: NOW - 300 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/wbtb')
    await clickWhenArmed(user, screen.getByTestId('wbtb-back-to-sleep'))
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    const before = getState().activeSession

    // 예전에는 기록(history)에 남은 WBTB 화면으로 되돌아가서, 깬 시각을 다시 쓰고 backToSleepAt 을 지웠어요.
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('wbtb-screen')).not.toBeInTheDocument()
    expect(getState().activeSession).toEqual(before)
  })

  it('WBTB 화면의 뒤로는 언제나 수면 모드로 가요', async () => {
    seedActive({ startedAt: NOW - 300 * MINUTE })
    const user = userEvent.setup()
    renderAt('/sleep/wbtb')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
  })

  it("'그냥 다시 자기'는 backToSleepAt 을 기록하고 수면 모드로 돌아가요", async () => {
    // WBTB 직후 20분 안에 울릴 신호(5분 뒤)는 건너뛰어야 해요
    const startedAt = NOW - 300 * MINUTE
    seedActive({ startedAt, cueTimes: [NOW + 5 * MINUTE, NOW + 40 * MINUTE, NOW + 70 * MINUTE] })
    const user = userEvent.setup()
    renderAt('/sleep/wbtb')
    await clickWhenArmed(user, screen.getByTestId('wbtb-back-to-sleep'))

    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    const session = getState().activeSession
    expect(session?.backToSleepAt).toBe(NOW)
    expect(session?.wbtbWokeAt).toBe(NOW)
    expect(session?.cueTimes).toEqual([NOW + 40 * MINUTE, NOW + 70 * MINUTE])
    expect(screen.getByTestId('sleep-next')).toHaveTextContent(`${formatTime(NOW + 40 * MINUTE)} · 소리 신호`)
  })

  it('들어온 직후에는 아래 버튼이 눌리지 않아요 (두 번 누르기 방지)', () => {
    armDelay.ms = SOON_NEVER
    seedActive({ startedAt: NOW - 300 * MINUTE })
    renderAt('/sleep/wbtb')
    for (const id of ['wbtb-back-to-sleep', 'wbtb-mild', 'wbtb-ssild']) {
      expect(screen.getByTestId(id)).toBeDisabled()
      fireEvent.click(screen.getByTestId(id))
    }
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument()
    // 깼다는 기록은 그대로 남고, 다시 잠든 것으로는 기록하지 않아요
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW)
    expect(getState().activeSession?.backToSleepAt).toBeNull()
  })

  it('MILD / SSILD / 꿈 메모 버튼이 각 화면으로 가요', async () => {
    const user = userEvent.setup()
    seedActive({ startedAt: NOW - 300 * MINUTE })

    let view = renderAt('/sleep/wbtb')
    await clickWhenArmed(user, screen.getByTestId('wbtb-mild'))
    expect(screen.getByTestId('probe')).toHaveTextContent('/practice/mild?from=wbtb')
    view.unmount()

    view = renderAt('/sleep/wbtb')
    await clickWhenArmed(user, screen.getByTestId('wbtb-ssild'))
    expect(screen.getByTestId('probe')).toHaveTextContent('/practice/ssild?from=wbtb')
    view.unmount()

    renderAt('/sleep/wbtb')
    await user.click(screen.getByRole('button', { name: '꿈 메모하기' }))
    expect(screen.getByTestId('probe')).toHaveTextContent('/journal/new')
    // 다른 화면에 다녀와도 다시 잠든 것으로 기록하지 않아요
    expect(getState().activeSession?.backToSleepAt).toBeNull()
  })
})

describe('MorningScreen', () => {
  it('세션을 정확히 한 번 종료하고 수면 시간을 보여 줘요', () => {
    seedActive({ startedAt: NOW - 450 * MINUTE, techniques: ['wbtb', 'cue', 'mild'] })
    const endSpy = vi.spyOn(actions, 'endSession')
    renderAt('/sleep/morning', true)

    expect(endSpy).toHaveBeenCalledTimes(1)
    const state = getState()
    expect(state.activeSession).toBeNull()
    expect(state.sessions).toHaveLength(1)
    expect(state.sessions[0]?.id).toBe('session-1')
    expect(state.sessions[0]?.endedAt).toBe(NOW)

    expect(screen.getByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByText('좋은 아침이에요')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('7시간 30분')
    expect(screen.getByText('움직이기 전에, 꿈을 떠올려 보세요')).toBeInTheDocument()
    const chips = within(screen.getByTestId('morning-techniques'))
    expect(chips.getByText('WBTB')).toBeInTheDocument()
    expect(chips.getByText('소리 신호')).toBeInTheDocument()
    expect(chips.getByText('MILD')).toBeInTheDocument()
  })

  it('종료한 뒤 시간이 흘러도 같은 요약을 계속 보여 줘요', () => {
    seedActive({ startedAt: NOW - 6 * HOUR })
    renderAt('/sleep/morning')
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('6시간')
    // 다른 상태 변화(설정 저장 등)로 다시 그려져도 화면이 유지돼요
    act(() => {
      actions.updateSettings({ haptics: false })
    })
    expect(screen.getByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('6시간')
    expect(getState().sessions).toHaveLength(1)
  })

  it('진행 중인 세션도 최근 기록도 없으면 홈으로 가요', () => {
    const endSpy = vi.spyOn(actions, 'endSession')
    renderAt('/sleep/morning')
    expect(screen.queryByTestId('morning-screen')).not.toBeInTheDocument()
    expect(screen.getByTestId('probe')).toHaveTextContent('/')
    expect(endSpy).not.toHaveBeenCalled()
  })

  it('18시간 안에 끝난 마지막 세션은 다시 보여 줘요', () => {
    const ended = makeSession({ startedAt: NOW - 10 * HOUR, endedAt: NOW - 2 * HOUR, techniques: [] })
    __resetStoreForTests({ ...getState(), sessions: [ended] })
    renderAt('/sleep/morning')
    expect(screen.getByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('8시간')
    expect(screen.queryByTestId('morning-techniques')).not.toBeInTheDocument()
    expect(getState().sessions).toHaveLength(1)
  })

  it('오래전에 끝난 세션만 있으면 홈으로 가요', () => {
    const old = makeSession({ startedAt: NOW - 30 * HOUR, endedAt: NOW - 19 * HOUR })
    __resetStoreForTests({ ...getState(), sessions: [old] })
    renderAt('/sleep/morning')
    expect(screen.queryByTestId('morning-screen')).not.toBeInTheDocument()
    expect(screen.getByTestId('probe')).toHaveTextContent('/')
  })

  it('들어온 직후에는 아래 버튼이 눌리지 않아요 (세션 종료 확인을 두 번 눌러도 요약을 건너뛰지 않게)', () => {
    armDelay.ms = SOON_NEVER
    seedActive({ startedAt: NOW - 7 * HOUR })
    renderAt('/sleep/morning')
    for (const id of ['morning-skip', 'morning-record']) {
      expect(screen.getByTestId(id)).toBeDisabled()
      fireEvent.click(screen.getByTestId(id))
    }
    expect(screen.getByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('7시간')
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument()
    expect(screen.queryByText(/꿈 기억은 연습할수록 좋아져요/)).not.toBeInTheDocument()
  })

  it('꿈 기록하기는 일기 작성 화면으로 가요', async () => {
    seedActive({ startedAt: NOW - 7 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep/morning')
    await clickWhenArmed(user, screen.getByTestId('morning-record'))
    expect(screen.getByTestId('probe')).toHaveTextContent('/journal/new')
    expect(getState().sessions).toHaveLength(1)
  })

  it('기억나지 않아요는 격려와 함께 홈으로 가요', async () => {
    seedActive({ startedAt: NOW - 7 * HOUR })
    const user = userEvent.setup()
    renderAt('/sleep/morning')
    await clickWhenArmed(user, screen.getByTestId('morning-skip'))
    expect(screen.getByTestId('probe')).toHaveTextContent('/')
    expect(screen.getByText(/꿈 기억은 연습할수록 좋아져요/)).toBeInTheDocument()
    expect(getState().activeSession).toBeNull()
  })
})

describe('전체 흐름 (StrictMode)', () => {
  it('시작 → 수면 모드 → WBTB → 다시 자기 → 아침까지 오류나 경고 없이 이어져요', async () => {
    const errorSpy = vi.spyOn(console, 'error')
    const warnSpy = vi.spyOn(console, 'warn')
    const startSpy = vi.spyOn(actions, 'startSession')
    const endSpy = vi.spyOn(actions, 'endSession')
    const user = userEvent.setup()
    renderAt('/sleep', true)

    await user.click(screen.getByTestId('sleep-start'))
    expect(await screen.findByTestId('sleep-active')).toBeInTheDocument()
    expect(startSpy).toHaveBeenCalledTimes(1)
    expect(getState().activeSession?.startedAt).toBe(NOW)

    // 5시간 뒤: 알람 소리에 깨서 화면을 켬 (그동안 앱은 백그라운드)
    vi.setSystemTime(NOW + 301 * MINUTE)
    await resumeAppAndSettle()
    expect(screen.getByText('잠자리에 든 지 5시간 1분')).toBeInTheDocument()
    expect(screen.getByTestId('sleep-woke')).toHaveClass('btn-secondary')
    await clickWhenArmed(user, screen.getByTestId('sleep-woke'))
    expect(screen.getByTestId('wbtb-screen')).toBeInTheDocument()
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 301 * MINUTE)

    // 11분 깨어 있다가 다시 잠자리에
    vi.setSystemTime(NOW + 312 * MINUTE)
    await resumeAppAndSettle()
    expect(screen.getByTestId('wbtb-awake-time')).toHaveTextContent('11:00')
    expect(screen.getByText('이제 다시 잠자리에 들 시간이에요')).toBeInTheDocument()
    await clickWhenArmed(user, screen.getByTestId('wbtb-back-to-sleep'))
    expect(screen.getByTestId('sleep-active')).toBeInTheDocument()
    expect(getState().activeSession?.backToSleepAt).toBe(NOW + 312 * MINUTE)
    expect(getState().activeSession?.wbtbWokeAt).toBe(NOW + 301 * MINUTE)

    // 아침: 세션 종료 → 요약 → 꿈 기록
    vi.setSystemTime(NOW + 8 * HOUR)
    await resumeAppAndSettle()
    expect(screen.getByTestId('sleep-next')).toHaveTextContent('남은 알람이 없어요')
    await clickWhenArmed(user, screen.getByTestId('sleep-end'))
    await clickWhenArmed(user, within(screen.getByRole('dialog')).getByRole('button', { name: '세션 종료' }))
    expect(await screen.findByTestId('morning-screen')).toBeInTheDocument()
    expect(screen.getByTestId('morning-duration')).toHaveTextContent('8시간')
    expect(endSpy).toHaveBeenCalledTimes(1)
    const state = getState()
    expect(state.activeSession).toBeNull()
    expect(state.sessions).toHaveLength(1)
    expect(state.sessions[0]?.startedAt).toBe(NOW)
    expect(state.sessions[0]?.endedAt).toBe(NOW + 8 * HOUR)

    await clickWhenArmed(user, screen.getByTestId('morning-record'))
    expect(screen.getByTestId('probe')).toHaveTextContent('/journal/new')

    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it.each(['/sleep', '/sleep/active', '/sleep/wbtb', '/sleep/morning'])(
    '%s: 진행 중인 세션이 없어도 오류 없이 열려요',
    async (path) => {
      const errorSpy = vi.spyOn(console, 'error')
      renderAt(path, true)
      await resumeAppAndSettle()
      // 세션이 필요한 화면은 수면 탭이나 홈으로 돌려보내요
      if (path === '/sleep/morning') expect(screen.getByTestId('probe')).toHaveTextContent('/')
      else expect(screen.getByTestId('sleep-screen')).toBeInTheDocument()
      expect(getState().activeSession).toBeNull()
      expect(getState().sessions).toHaveLength(0)
      expect(errorSpy).not.toHaveBeenCalled()
    },
  )

  it.each(['/sleep', '/sleep/active', '/sleep/wbtb', '/sleep/morning'])(
    '%s: 진행 중인 세션이 있을 때도 오류 없이 열리고, 닫아도 뒤처리가 깔끔해요',
    async (path) => {
      const errorSpy = vi.spyOn(console, 'error')
      seedActive({ startedAt: NOW - 305 * MINUTE })
      const { unmount } = renderAt(path, true)
      await resumeAppAndSettle()
      unmount()
      // 화면을 닫은 뒤의 시간 흐름이나 앱 전환이 상태를 바꾸면 안 돼요
      const before = getState()
      vi.setSystemTime(NOW + 30 * MINUTE)
      await resumeAppAndSettle()
      expect(getState()).toBe(before)
      expect(errorSpy).not.toHaveBeenCalled()
    },
  )
})

describe('useArmed (실제 지연 시간)', () => {
  it('기본 시간 동안은 false, 그 뒤에는 true 이고, 화면을 떠나면 타이머를 정리해요', async () => {
    const { useArmed: realUseArmed, ARM_DELAY_MS } = await vi.importActual<typeof import('./useArmed')>('./useArmed')
    // 사람이 두 번 누르는 간격(보통 0.1~0.3초)보다는 길고, 기다린다고 느낄 만큼 길지는 않게
    expect(ARM_DELAY_MS).toBeGreaterThanOrEqual(350)
    expect(ARM_DELAY_MS).toBeLessThanOrEqual(600)

    vi.useFakeTimers()
    function Probe2() {
      return <div data-testid="armed">{realUseArmed() ? 'yes' : 'no'}</div>
    }
    const view = render(
      <StrictMode>
        <Probe2 />
      </StrictMode>,
    )
    expect(screen.getByTestId('armed')).toHaveTextContent('no')
    act(() => {
      vi.advanceTimersByTime(ARM_DELAY_MS - 1)
    })
    expect(screen.getByTestId('armed')).toHaveTextContent('no')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('armed')).toHaveTextContent('yes')
    expect(vi.getTimerCount()).toBe(0)
    view.unmount()

    // 눌리기 전에 화면을 떠나도 남는 타이머가 없어요
    const second = render(<Probe2 />)
    expect(vi.getTimerCount()).toBe(1)
    second.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
