import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { SAFETY_NOTES, TECHNIQUES } from '../../content/techniques'
import { defaultData } from '../../lib/sanitize'
import { __resetStoreForTests, getState } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { DEFAULT_SETTINGS, LIMITS } from '../../lib/types'
import { OnboardingScreen } from './OnboardingScreen'

vi.mock('../../lib/sync', () => ({
  resyncAll: vi.fn(() => Promise.resolve()),
}))

const PERMISSION_KEY = 'lucid.test.notifPermission'

function renderOnboarding({ strict = false }: { strict?: boolean } = {}) {
  const tree = (
    <MemoryRouter initialEntries={['/onboarding']}>
      <Routes>
        <Route path="/onboarding" element={<OnboardingScreen />} />
        <Route path="/" element={<div data-testid="home-stub">홈</div>} />
      </Routes>
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

function currentStep(): string | null {
  return screen.getByTestId('onboarding-dots').getAttribute('data-step')
}

/** 1단계에서 시작해 원하는 단계까지 이동합니다 (3단계의 안내 확인 포함). */
async function goToStep(user: UserEvent, target: number): Promise<void> {
  for (let step = Number(currentStep()); step < target; step++) {
    if (step === 3) await user.click(screen.getByTestId('onboarding-ack'))
    await user.click(screen.getByTestId('onboarding-next'))
  }
  expect(currentStep()).toBe(String(target))
}

/** 단계가 바뀐 직후에는 '이전'과 '시작하기'가 잠깐 눌리지 않으므로, 눌릴 수 있게 된 뒤에 누릅니다. */
async function clickWhenReady(user: UserEvent, testId: string): Promise<void> {
  await waitUntilEnabled(testId)
  await user.click(screen.getByTestId(testId))
}

function waitUntilEnabled(testId: string): Promise<void> {
  return waitFor(() => expect(screen.getByTestId(testId)).toBeEnabled(), { timeout: 3000 })
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  vi.mocked(resyncAll).mockClear()
  consoleError = vi.spyOn(console, 'error')
})

afterEach(() => {
  cleanup()
  // React 경고(act, key, 잘못된 DOM 중첩 등)나 화면 오류가 없어야 합니다.
  expect(consoleError).not.toHaveBeenCalled()
})

describe('OnboardingScreen', () => {
  it('첫 화면에서 앱을 소개한다', () => {
    renderOnboarding()
    expect(screen.getByTestId('onboarding-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '루시드' })).toBeInTheDocument()
    expect(screen.getByText('꿈속에서 깨어나는 연습')).toBeInTheDocument()
    expect(currentStep()).toBe('1')
    expect(screen.getByTestId('onboarding-next')).toBeEnabled()
    expect(screen.queryByTestId('onboarding-prev')).not.toBeInTheDocument()
    expect(screen.queryByTestId('onboarding-start')).not.toBeInTheDocument()
  })

  it('두 번째 단계는 가이드 내용의 한 줄 소개로 네 가지 방법을 보여 준다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 2)

    const list = screen.getByTestId('onboarding-how-list')
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(4)
    expect(rows[0]).toHaveTextContent('꿈 일기')
    expect(rows[1]).toHaveTextContent('현실 확인')
    expect(rows[2]).toHaveTextContent('MILD + WBTB')
    expect(rows[3]).toHaveTextContent('소리 신호')

    const tagline = (id: string): string => TECHNIQUES.find((t) => t.id === id)?.tagline.trim() ?? ''
    const expected: Array<[number, string]> = [
      [0, tagline('journal')],
      [1, tagline('reality-check')],
      [2, tagline('mild')],
      [2, tagline('wbtb')],
      [3, tagline('cue')],
    ]
    for (const [index, text] of expected) {
      if (text) expect(rows[index]?.textContent ?? '').toContain(text)
    }
    expect(screen.getByText('연구에서 다뤄진 방법만, 근거 수준과 함께 담았어요')).toBeInTheDocument()
    expect(screen.getByTestId('onboarding-prev')).toBeInTheDocument()
  })

  it('안내를 확인하기 전에는 세 번째 단계를 넘어갈 수 없다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 3)

    const notes = SAFETY_NOTES.filter((n) => n.trim())
    if (notes.length > 0) {
      const items = within(screen.getByTestId('onboarding-safety-list')).getAllByRole('listitem')
      expect(items).toHaveLength(notes.length)
      expect(items[0]?.textContent ?? '').toContain(notes[0]?.trim() ?? '')
    }

    const next = screen.getByTestId('onboarding-next')
    const ack = screen.getByTestId('onboarding-ack')
    expect(ack).toHaveAttribute('aria-checked', 'false')
    expect(next).toBeDisabled()
    await user.click(next)
    fireEvent.click(next)
    expect(currentStep()).toBe('3')

    await user.click(ack)
    expect(ack).toHaveAttribute('aria-checked', 'true')
    expect(next).toBeEnabled()

    // 다시 끄면 또 막힙니다.
    await user.click(ack)
    expect(next).toBeDisabled()
    await user.click(ack)

    await user.click(next)
    expect(currentStep()).toBe('4')
    expect(getState().settings.onboarded).toBe(false)
  })

  it('이전 버튼으로 돌아가도 확인한 내용이 유지된다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    await clickWhenReady(user, 'onboarding-prev')
    expect(currentStep()).toBe('3')
    expect(screen.getByTestId('onboarding-ack')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('onboarding-next')).toBeEnabled()

    await clickWhenReady(user, 'onboarding-prev')
    await clickWhenReady(user, 'onboarding-prev')
    expect(currentStep()).toBe('1')
    expect(screen.queryByTestId('onboarding-prev')).not.toBeInTheDocument()
  })

  it('알림 단계는 저장된 설정으로 시작하고, 켠 항목의 세부 설정만 보여 준다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    const rcToggle = screen.getByTestId('onboarding-rc-toggle')
    const morningToggle = screen.getByTestId('onboarding-morning-toggle')
    expect(rcToggle).toHaveAttribute('aria-checked', String(DEFAULT_SETTINGS.rcEnabled))
    expect(morningToggle).toHaveAttribute('aria-checked', String(DEFAULT_SETTINGS.morningEnabled))
    expect(screen.getByTestId('onboarding-rc-count')).toHaveTextContent(`${DEFAULT_SETTINGS.rcPerDay}회`)
    expect(screen.getByTestId('onboarding-morning-time')).toHaveValue(DEFAULT_SETTINGS.morningTime)

    await user.click(rcToggle)
    expect(screen.queryByTestId('onboarding-rc-count')).not.toBeInTheDocument()
    await user.click(morningToggle)
    expect(screen.queryByTestId('onboarding-morning-time')).not.toBeInTheDocument()

    // 아직 아무것도 저장하지 않습니다.
    expect(getState().settings).toEqual(defaultData().settings)
  })

  it('하루 횟수는 허용 범위를 벗어나지 않는다', async () => {
    const user = userEvent.setup()
    const base = defaultData()
    __resetStoreForTests({ ...base, settings: { ...base.settings, rcPerDay: LIMITS.rcPerDay.max - 1 } })
    renderOnboarding()
    await goToStep(user, 4)

    const increase = screen.getByRole('button', { name: '하루 횟수 늘리기' })
    await user.click(increase)
    expect(screen.getByTestId('onboarding-rc-count')).toHaveTextContent(`${LIMITS.rcPerDay.max}회`)
    expect(increase).toBeDisabled()
  })

  it('알림 허용하기를 누르면 결과를 바로 보여 준다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    renderOnboarding()
    await goToStep(user, 4)

    expect(screen.getByTestId('onboarding-permission-result')).not.toHaveTextContent('허용됨')
    await user.click(screen.getByTestId('onboarding-allow'))
    await waitFor(() => expect(screen.getByTestId('onboarding-permission-result')).toHaveTextContent('허용됨'))
    expect(screen.getByTestId('onboarding-permission-result')).toHaveTextContent('설정에서')
    expect(screen.getByTestId('onboarding-allow')).toBeEnabled()
  })

  it('알림이 거부돼도 안내만 하고 계속 진행할 수 있다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'denied')
    renderOnboarding()
    await goToStep(user, 4)

    await user.click(screen.getByTestId('onboarding-allow'))
    await waitFor(() => expect(screen.getByTestId('onboarding-permission-result')).toHaveTextContent('거부됨'))
    expect(screen.getByTestId('onboarding-permission-result')).toHaveTextContent('설정에서')

    await user.click(screen.getByTestId('onboarding-next'))
    expect(currentStep()).toBe('5')
  })

  it('온보딩을 마치면 고른 알림 설정을 저장하고 홈으로 이동한다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    // 현실 확인: 8회 → 10회, 아침 알림 시각: 06:45
    const increase = screen.getByRole('button', { name: '하루 횟수 늘리기' })
    await user.click(increase)
    await user.click(increase)
    fireEvent.change(screen.getByTestId('onboarding-morning-time'), { target: { value: '06:45' } })
    expect(screen.getByTestId('onboarding-morning-time')).toHaveValue('06:45')

    await user.click(screen.getByTestId('onboarding-next'))
    expect(currentStep()).toBe('5')
    expect(screen.queryByTestId('onboarding-next')).not.toBeInTheDocument()
    expect(screen.getByTestId('onboarding-summary-rc')).toHaveTextContent(`하루 ${DEFAULT_SETTINGS.rcPerDay + 2}회`)
    expect(screen.getByTestId('onboarding-summary-morning')).toHaveTextContent('오전 6:45')
    expect(getState().settings.onboarded).toBe(false)
    expect(resyncAll).not.toHaveBeenCalled()

    await clickWhenReady(user, 'onboarding-start')

    const { settings } = getState()
    expect(settings.onboarded).toBe(true)
    expect(settings.rcEnabled).toBe(true)
    expect(settings.rcPerDay).toBe(DEFAULT_SETTINGS.rcPerDay + 2)
    expect(settings.morningEnabled).toBe(true)
    expect(settings.morningTime).toBe('06:45')
    // 다른 설정은 그대로여야 합니다.
    expect(settings.plan).toEqual(DEFAULT_SETTINGS.plan)
    expect(settings.rcStart).toBe(DEFAULT_SETTINGS.rcStart)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
    expect(screen.queryByTestId('onboarding-screen')).not.toBeInTheDocument()
  })

  it('알림을 모두 끄고 마치면 꺼진 상태로 저장한다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    await user.click(screen.getByTestId('onboarding-rc-toggle'))
    await user.click(screen.getByTestId('onboarding-morning-toggle'))
    await user.click(screen.getByTestId('onboarding-next'))
    expect(screen.getByTestId('onboarding-summary-rc')).toHaveTextContent('꺼짐')
    expect(screen.getByTestId('onboarding-summary-morning')).toHaveTextContent('꺼짐')

    await clickWhenReady(user, 'onboarding-start')

    const { settings } = getState()
    expect(settings.onboarded).toBe(true)
    expect(settings.rcEnabled).toBe(false)
    expect(settings.morningEnabled).toBe(false)
    expect(settings.rcPerDay).toBe(DEFAULT_SETTINGS.rcPerDay)
    expect(settings.morningTime).toBe(DEFAULT_SETTINGS.morningTime)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
  })

  it('잘못된 시각 입력은 무시한다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    const input = screen.getByTestId('onboarding-morning-time')
    fireEvent.change(input, { target: { value: '' } })
    expect(input).toHaveValue(DEFAULT_SETTINGS.morningTime)
    fireEvent.change(input, { target: { value: '05:10:30' } })
    expect(input).toHaveValue('05:10')
  })

  it('단계가 바뀌면 새 단계로 초점을 옮긴다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await user.click(screen.getByTestId('onboarding-next'))
    const step = screen.getByTestId('onboarding-step-2')
    expect(step).toHaveFocus()
    expect(step).toHaveAccessibleName('2단계: 루시드가 돕는 방법')
    expect(screen.getByTestId('onboarding-dots')).toHaveAccessibleName('5단계 중 2단계')
  })

  it('StrictMode 에서도 처음부터 끝까지 한 번씩만 처리한다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    renderOnboarding({ strict: true })
    expect(currentStep()).toBe('1')
    await goToStep(user, 4)
    await user.click(screen.getByTestId('onboarding-allow'))
    await waitFor(() => expect(screen.getByTestId('onboarding-permission-result')).toHaveTextContent('허용됨'))
    await goToStep(user, 5)

    await clickWhenReady(user, 'onboarding-start')
    expect(getState().settings.onboarded).toBe(true)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
  })

  it('다음을 연달아 두 번 탭해도 마지막 안내를 건너뛰고 끝나 버리지 않는다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 4)

    // 첫 번째 탭: 4단계 → 5단계. 두 번째 탭은 같은 자리에 나타난 '시작하기'에 떨어집니다.
    await user.click(screen.getByTestId('onboarding-next'))
    const start = screen.getByTestId('onboarding-start')
    expect(start).toBeDisabled()
    await user.click(start)
    fireEvent.click(start)
    expect(currentStep()).toBe('5')
    expect(getState().settings.onboarded).toBe(false)
    expect(resyncAll).not.toHaveBeenCalled()
    expect(screen.queryByTestId('home-stub')).not.toBeInTheDocument()

    // 잠시 뒤에는 정상적으로 눌립니다.
    await waitUntilEnabled('onboarding-start')
    await user.click(screen.getByTestId('onboarding-start'))
    expect(getState().settings.onboarded).toBe(true)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
  })

  it('첫 단계에서 다음을 연달아 두 번 탭해도 제자리로 돌아오지 않는다', async () => {
    const user = userEvent.setup()
    renderOnboarding()

    // 두 번째 탭은 '다음'이 있던 자리에 새로 나타난 '이전'에 떨어집니다.
    await user.click(screen.getByTestId('onboarding-next'))
    const prev = screen.getByTestId('onboarding-prev')
    expect(prev).toBeDisabled()
    await user.click(prev)
    fireEvent.click(prev)
    expect(currentStep()).toBe('2')

    await waitUntilEnabled('onboarding-prev')
    await user.click(screen.getByTestId('onboarding-prev'))
    expect(currentStep()).toBe('1')
  })

  it('시작하기를 연달아 눌러도 한 번만 저장한다', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await goToStep(user, 5)
    await waitUntilEnabled('onboarding-start')

    const start = screen.getByTestId('onboarding-start')
    fireEvent.click(start)
    fireEvent.click(start)
    expect(getState().settings.onboarded).toBe(true)
    expect(resyncAll).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
  })

  it('화면을 떠나면 대기 중인 타이머를 모두 정리한다', async () => {
    const user = userEvent.setup()
    const started = vi.spyOn(window, 'setTimeout')
    const cleared = vi.spyOn(window, 'clearTimeout')
    const view = renderOnboarding({ strict: true })
    await user.click(screen.getByTestId('onboarding-next'))
    expect(screen.getByTestId('onboarding-prev')).toBeDisabled()

    view.unmount()
    // 테스트 도구가 쓰는 0ms 타이머는 빼고, 화면이 건 타이머만 봅니다.
    const clearedIds = cleared.mock.calls.map((call) => call[0])
    const own = started.mock.calls
      .map((call, i) => ({ delay: Number(call[1] ?? 0), id: started.mock.results[i]?.value as unknown }))
      .filter((timer) => timer.delay > 0)
    expect(own.length).toBeGreaterThan(0)
    expect(own.filter((timer) => !clearedIds.includes(timer.id as never))).toHaveLength(0)

    // 떠난 뒤에는 아무 일도 일어나지 않아야 합니다 (afterEach 가 콘솔 오류를 확인합니다).
    await new Promise((resolve) => setTimeout(resolve, 450))
  })

  it('알림 재예약이 실패해도 온보딩은 끝난다', async () => {
    const user = userEvent.setup()
    vi.mocked(resyncAll).mockRejectedValueOnce(new Error('예약 실패'))
    renderOnboarding()
    await goToStep(user, 5)

    await clickWhenReady(user, 'onboarding-start')
    expect(getState().settings.onboarded).toBe(true)
    expect(await screen.findByTestId('home-stub')).toBeInTheDocument()
  })
})
