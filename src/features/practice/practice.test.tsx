import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { StrictMode, useEffect } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { DREAM_SIGN_CATEGORIES, MILD_PHRASE, REALITY_CHECKS, TECHNIQUES } from '../../content/techniques'
import { cueGain } from '../../lib/audio'
import { activityDayKey, todayKey } from '../../lib/dates'
import { setKeepAwake } from '../../lib/platform'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { CueTrainingScreen, MildScreen, PracticeScreen, RealityCheckScreen, SsildScreen } from './PracticeScreen'
import {
  CUE_GUIDE_LINES,
  CUE_PAUSE_TEXT,
  buildCueTimeline,
  buildSsildTimeline,
  cueMomentAt,
  ssildPhaseIndexAt,
} from './timelines'

// 네이티브 기능은 브라우저에서 아무 일도 하지 않으므로, 호출 여부만 확인할 수 있게 바꿔 둡니다.
vi.mock('../../lib/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../lib/platform')>()
  return {
    ...original,
    setKeepAwake: vi.fn(async () => {}),
    hapticTap: vi.fn(async () => {}),
    hapticSuccess: vi.fn(async () => {}),
    hapticBuzz: vi.fn(async () => {}),
  }
})

// @testing-library 는 가짜 타이머를 jest 전역으로만 알아봅니다. vitest 의 가짜 타이머에서도
// user-event 가 멈추지 않도록 최소한의 연결 고리를 둡니다. (진짜 타이머일 때는 아무 영향이 없어요)
;(globalThis as { jest?: unknown }).jest = {
  advanceTimersByTime: (ms: number) => {
    vi.advanceTimersByTime(ms)
  },
}

type SoundWindow = Window & { __lucidSounds?: string[] }

/** lib/notifications 의 브라우저 백엔드가 남기는 예약 목록 */
type NotifWindow = Window & { __lucidNotifications?: Array<{ kind: string; channelId: string; at: number }> }

function pendingTestNotifications() {
  return ((window as NotifWindow).__lucidNotifications ?? []).filter((n) => n.kind === 'test')
}

/** lib/audio 가 남기는 재생 기록 */
function played(name: string): number {
  return ((window as SoundWindow).__lucidSounds ?? []).filter((s) => s === name).length
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="other-route">{`${location.pathname}${location.search}`}</div>
}

/** 테스트에서 "알림을 눌러 다른 주소로 들어온 상황"을 만들 수 있게 라우터의 navigate 를 꺼내 둡니다. */
let navigateTo: ((path: string) => void) | null = null

function NavHandle() {
  const navigate = useNavigate()
  useEffect(() => {
    navigateTo = (path) => {
      void navigate(path)
    }
    return () => {
      navigateTo = null
    }
  }, [navigate])
  return null
}

function renderAt(path: string, strict = false) {
  const tree = (
    <MemoryRouter initialEntries={[path]}>
      <NavHandle />
      <Routes>
        <Route path="/practice" element={<PracticeScreen />} />
        <Route path="/practice/reality-check" element={<RealityCheckScreen />} />
        <Route path="/practice/mild" element={<MildScreen />} />
        <Route path="/practice/ssild" element={<SsildScreen />} />
        <Route path="/practice/cue-training" element={<CueTrainingScreen />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <ToastHost />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

/** 가짜 시계를 ms 만큼 한 번에 진행 */
function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** 가짜 시계를 1초씩 나눠 진행 (단계가 바뀔 때마다 화면이 다시 그려지도록) */
function advanceSeconds(seconds: number): void {
  for (let i = 0; i < seconds; i++) advance(1000)
}

/** 앱이 백그라운드에 있다가 돌아온 상황: 타이머는 멈춰 있었고 시계만 흘렀어요 */
function resumeAfter(ms: number): void {
  act(() => {
    vi.setSystemTime(Date.now() + ms)
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

function fakeUser(): UserEvent {
  vi.useFakeTimers()
  return userEvent.setup({
    advanceTimers: (ms) => {
      vi.advanceTimersByTime(ms)
    },
  })
}

/** 단계가 바뀐 직후에는 버튼이 잠깐 잠겨 있으므로, 풀릴 때까지 기다렸다가 누릅니다. */
async function tap(user: UserEvent, testId: string): Promise<void> {
  advance(450)
  const el = screen.getByTestId(testId)
  expect(el).toBeEnabled()
  await user.click(el)
}

/** 이름으로 찾은 버튼을, 잠금이 풀릴 때까지 기다렸다가 누릅니다. */
async function tapButton(user: UserEvent, name: string): Promise<void> {
  advance(450)
  const el = screen.getByRole('button', { name })
  expect(el).toBeEnabled()
  await user.click(el)
}

/** 마지막으로 재생한 소리의 음량 (0~1) */
function lastPlayedVolume(): number | undefined {
  const contexts = vi.mocked(window.HTMLMediaElement.prototype.play).mock.contexts as HTMLMediaElement[]
  return contexts.length > 0 ? contexts[contexts.length - 1].volume : undefined
}

/** 내용 파일의 글에 줄바꿈이나 겹친 공백이 있어도 화면 글자와 비교할 수 있게 다듬습니다. */
function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** 소리 신호 훈련 시작. 세션을 함께 시작할 때는 알림 권한을 먼저 확인하므로 진행 화면이 뜰 때까지 기다립니다. */
async function startCueTraining(user: UserEvent): Promise<void> {
  await user.click(screen.getByTestId('cue-start'))
  // 가짜 시계는 건드리지 않고, 대기 중인 Promise 와 이펙트만 흘려보냅니다.
  for (let i = 0; i < 5 && !screen.queryByTestId('cue-stop'); i++) await act(async () => {})
  await act(async () => {})
  expect(screen.getByTestId('cue-stop')).toBeInTheDocument()
}

function practiceLogs() {
  return getState().practice
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  vi.clearAllMocks()
  ;(window as SoundWindow).__lucidSounds = []
  // jsdom 은 소리를 재생하지 못하므로 조용히 성공한 것으로 처리합니다.
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/* ------------------------------ 훈련 탭 ------------------------------ */

describe('PracticeScreen', () => {
  it('오늘 현실 확인 횟수와 네 가지 훈련 카드를 보여 줘요', () => {
    renderAt('/practice')
    expect(screen.getByTestId('practice-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '훈련' })).toBeInTheDocument()
    expect(screen.getByTestId('practice-today-count')).toHaveTextContent(`0 / ${getState().settings.rcPerDay}`)

    const names: Array<[string, string]> = [
      ['practice-rc', '현실 확인'],
      ['practice-mild', 'MILD'],
      ['practice-ssild', 'SSILD'],
      ['practice-cue', '소리 신호 훈련'],
    ]
    for (const [testId, name] of names) {
      const card = screen.getByTestId(testId)
      expect(within(card).getByText(name)).toBeInTheDocument()
      expect(within(card).getByText('아직 안 해봤어요')).toBeInTheDocument()
    }
    expect(within(screen.getByTestId('practice-rc')).getByText(/낮 동안/)).toBeInTheDocument()
    expect(within(screen.getByTestId('practice-ssild')).getByText(/WBTB 후/)).toBeInTheDocument()

    // 가이드 내용(한 줄 소개, 근거 수준)은 content 에서 읽어 옵니다.
    const mild = TECHNIQUES.find((t) => t.id === 'mild')
    if (mild) {
      const card = screen.getByTestId('practice-mild')
      expect(card).toHaveTextContent(norm(mild.tagline))
      const label = { strong: '근거 강함', moderate: '근거 보통', limited: '근거 제한적' }[mild.evidence]
      expect(within(card).getByText(label)).toBeInTheDocument()
    }
  })

  it('해 본 횟수와 마지막으로 한 날, 오늘 진행 상황을 보여 줘요', () => {
    actions.logPractice('reality-check', 30)
    actions.logPractice('reality-check', 30)
    actions.logPractice('mild', 300)
    renderAt('/practice')
    expect(screen.getByTestId('practice-today-count')).toHaveTextContent(`2 / ${getState().settings.rcPerDay}`)
    expect(screen.getByTestId('practice-rc-usage')).toHaveTextContent('총 2번 · 마지막 오늘')
    expect(screen.getByTestId('practice-mild-usage')).toHaveTextContent('총 1번 · 마지막 오늘')
    expect(screen.getByTestId('practice-ssild-usage')).toHaveTextContent('아직 안 해봤어요')
    expect(screen.getByRole('progressbar', { name: '오늘 현실 확인 진행' })).toHaveAttribute(
      'aria-valuenow',
      String(Math.round(Math.min(1, 2 / getState().settings.rcPerDay) * 100)),
    )
  })

  it.each([
    ['practice-rc', 'rc-screen'],
    ['practice-mild', 'mild-screen'],
    ['practice-ssild', 'ssild-screen'],
    ['practice-cue', 'cue-screen'],
  ])('%s 카드를 누르면 해당 훈련 화면으로 가요', async (cardId, screenId) => {
    const user = userEvent.setup()
    renderAt('/practice')
    await user.click(screen.getByTestId(cardId))
    expect(screen.getByTestId(screenId)).toBeInTheDocument()
  })

  it('기법 가이드로 이동할 수 있어요', async () => {
    const user = userEvent.setup()
    renderAt('/practice')
    await user.click(screen.getByRole('link', { name: '기법 가이드 보기' }))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/more/guide')
  })
})

/* ------------------------------ 현실 확인 ------------------------------ */

describe('RealityCheckScreen', () => {
  it('3단계를 마치면 현실 확인 기록이 하나 남아요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    expect(screen.getByTestId('rc-screen')).toBeInTheDocument()
    expect(screen.getByText('지금, 꿈꾸고 있나요?')).toBeInTheDocument()
    expect(screen.getByText('주위를 둘러보세요 - 이상한 점은 없나요?')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)

    await tap(user, 'rc-next')
    const first = REALITY_CHECKS[0]
    if (first) {
      expect(screen.getByTestId('rc-method-name')).toHaveTextContent(norm(first.name))
      expect(screen.getByTestId('rc-method')).toHaveTextContent(norm(first.how))
      expect(screen.getByTestId('rc-method')).toHaveTextContent(`꿈이라면: ${norm(first.dreamResult)}`)
    }
    // 다른 방법으로 바꾸기
    let expected = first
    if (REALITY_CHECKS.length > 1) {
      await user.click(screen.getByRole('button', { name: '다른 방법' }))
      expected = REALITY_CHECKS[1]
      expect(screen.getByTestId('rc-method-name')).toHaveTextContent(norm(REALITY_CHECKS[1].name))
    }

    advanceSeconds(20)
    await tap(user, 'rc-next')
    expect(screen.getByText('지금은 깨어 있어요.')).toBeInTheDocument()
    expect(screen.getByTestId('rc-phrase')).toHaveTextContent(norm(MILD_PHRASE))

    await tap(user, 'rc-done')
    const logs = practiceLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('reality-check')
    expect(logs[0].durationSec).toBeGreaterThanOrEqual(20)
    expect(logs[0].durationSec).toBeLessThan(40)
    if (expected) expect(logs[0].note).toBe(expected.id)

    expect(screen.getByTestId('rc-complete')).toBeInTheDocument()
    expect(screen.getByTestId('rc-today-count')).toHaveTextContent(`1 / ${getState().settings.rcPerDay}`)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)

    // 닫기는 완료 버튼과 같은 자리에 나타나므로, 연달아 눌러도 완료 안내를 건너뛰지 않게 잠깐 잠겨 있어요.
    expect(screen.getByTestId('rc-close')).toBeDisabled()
    await user.click(screen.getByTestId('rc-close'))
    expect(screen.getByTestId('rc-complete')).toBeInTheDocument()

    await tapButton(user, '닫기')
    expect(screen.getByTestId('other-route')).toHaveTextContent('/')
    expect(practiceLogs()).toHaveLength(1)
  })

  it('기록한 횟수에 따라 확인 방법이 돌아가며 나오고, 내 다짐 문구를 보여 줘요', async () => {
    actions.logPractice('reality-check', 20)
    actions.updateSettings({ mildPhrase: '꿈을 꾸면 손을 볼 거야' })
    const user = fakeUser()
    renderAt('/practice/reality-check?from=reminder')
    expect(screen.getByText(/알림을 보고 멈춰 선 것/)).toBeInTheDocument()
    await tap(user, 'rc-next')
    if (REALITY_CHECKS.length > 0) {
      const expected = REALITY_CHECKS[1 % REALITY_CHECKS.length]
      expect(screen.getByTestId('rc-method-name')).toHaveTextContent(norm(expected.name))
    }
    await tap(user, 'rc-next')
    expect(screen.getByTestId('rc-phrase')).toHaveTextContent('꿈을 꾸면 손을 볼 거야')
  })

  it('헤더의 뒤로 버튼으로 이전 단계로 돌아갈 수 있어요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    await tap(user, 'rc-next')
    expect(screen.getByTestId('rc-step-check')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('rc-step-question')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/')
    expect(practiceLogs()).toHaveLength(0)
  })

  it('같은 자리를 연달아 눌러도 단계를 건너뛰지 않아요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    expect(screen.getByTestId('rc-next')).toBeDisabled()
    advance(450)
    await user.dblClick(screen.getByTestId('rc-next'))
    expect(screen.getByTestId('rc-step-check')).toBeInTheDocument()
    expect(screen.queryByTestId('rc-step-intention')).not.toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(0)
  })

  it('완료하지 않고 나가면 기록하지 않고, 화면 꺼짐 방지를 풀어요', () => {
    vi.useFakeTimers()
    const view = renderAt('/practice/reality-check')
    advance(1000)
    view.unmount()
    expect(practiceLogs()).toHaveLength(0)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })

  async function completeOnce(user: UserEvent): Promise<void> {
    await tap(user, 'rc-next')
    await tap(user, 'rc-next')
    await tap(user, 'rc-done')
    expect(screen.getByTestId('rc-complete')).toBeInTheDocument()
  }

  it('완료 화면을 켜 둔 채 앱을 떠났다가 한참 뒤에 돌아오면(다음 알림 등) 새 현실 확인으로 시작해요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check?from=reminder')
    await completeOnce(user)
    expect(practiceLogs()).toHaveLength(1)

    // 잠깐 다른 앱을 보고 온 정도로는 완료 안내가 그대로 있어요.
    resumeAfter(10_000)
    expect(screen.getByTestId('rc-complete')).toBeInTheDocument()

    // 한 시간 뒤 다음 알림을 눌러 같은 화면으로 돌아오면 처음 질문부터 다시 시작해요.
    resumeAfter(3_600_000)
    expect(screen.queryByTestId('rc-complete')).not.toBeInTheDocument()
    expect(screen.getByTestId('rc-step-question')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    expect(practiceLogs()).toHaveLength(1)

    await tap(user, 'rc-next')
    if (REALITY_CHECKS.length > 0) {
      // 확인 방법도 다음 차례로 넘어가 있어요.
      const expected = REALITY_CHECKS[1 % REALITY_CHECKS.length]
      expect(screen.getByTestId('rc-method-name')).toHaveTextContent(norm(expected.name))
    }
    await tap(user, 'rc-next')
    await tap(user, 'rc-done')
    const logs = practiceLogs()
    expect(logs.map((p) => p.type)).toEqual(['reality-check', 'reality-check'])
    // 두 번째 기록의 시간은 다시 시작한 뒤부터 잽니다.
    expect(logs[1].durationSec).toBeLessThan(30)
    // '오늘' 은 새벽 4시에 바뀌는 하루예요. (한 시간 사이에 새벽 4시를 넘기면 앞의 기록은 어제 몫)
    const today = logs.filter((p) => activityDayKey(p.at) === activityDayKey(Date.now())).length
    expect(screen.getByTestId('rc-today-count')).toHaveTextContent(`${today} / ${getState().settings.rcPerDay}`)
  })

  it('진행하다 만 화면도 오래 지난 뒤에 돌아오면 처음 질문부터 다시 시작해요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    await tap(user, 'rc-next')
    expect(screen.getByTestId('rc-step-check')).toBeInTheDocument()

    resumeAfter(60_000)
    expect(screen.getByTestId('rc-step-check')).toBeInTheDocument()

    resumeAfter(15 * 60_000)
    expect(screen.getByTestId('rc-step-question')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(0)
  })

  it('완료 화면이 떠 있을 때 알림을 눌러 같은 화면으로 다시 들어오면 새 현실 확인을 보여 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    await completeOnce(user)

    act(() => {
      navigateTo?.('/practice/reality-check?from=reminder')
    })
    expect(screen.queryByTestId('rc-complete')).not.toBeInTheDocument()
    expect(screen.getByTestId('rc-step-question')).toBeInTheDocument()
    expect(screen.getByText(/알림을 보고 멈춰 선 것/)).toBeInTheDocument()

    await completeOnce(user)
    expect(practiceLogs().map((p) => p.type)).toEqual(['reality-check', 'reality-check'])
  })

  it('하다 만 채로 내려놓으면 몇 분 뒤에는 화면이 꺼질 수 있게 풀어 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check')
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advance(2 * 60_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advance(61_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)

    // 다시 이어서 하면 화면 꺼짐 방지도 다시 켜져요.
    await user.click(screen.getByTestId('rc-next'))
    expect(screen.getByTestId('rc-step-check')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
  })

  it('StrictMode 에서도 한 번만 기록해요', async () => {
    const user = fakeUser()
    renderAt('/practice/reality-check', true)
    await completeOnce(user)
    expect(practiceLogs()).toHaveLength(1)
    resumeAfter(3_600_000)
    expect(screen.getByTestId('rc-step-question')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(1)
  })

  it("완료 화면의 '오늘' 횟수는 새벽 4시에 바뀌는 하루로 세요", async () => {
    const user = fakeUser()
    vi.setSystemTime(new Date(2026, 11, 5, 20, 0, 0))
    const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m).getTime()
    // 12월 5일 새벽 0시 10분의 현실 확인은 4일 몫이에요. 오늘(5일)은 낮에 여섯 번 했어요.
    const logs = [at(0, 10), at(9), at(10), at(11), at(12), at(13), at(14)].map((time, i) => ({
      id: `rc-${i}`,
      at: time,
      type: 'reality-check' as const,
      durationSec: 20,
    }))
    __resetStoreForTests({ ...getState(), practice: logs })
    renderAt('/practice/reality-check')
    await completeOnce(user)
    expect(screen.getByTestId('rc-today-count')).toHaveTextContent(`7 / ${getState().settings.rcPerDay}`)
  })
})

describe("훈련 탭의 '오늘' 은 새벽 4시에 바뀌어요", () => {
  it('자정을 넘겨도 새벽 4시 전까지는 전날의 현실 확인 횟수를 보여 줘요', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 5, 0, 30, 0))
    __resetStoreForTests({
      ...getState(),
      practice: [10, 14, 18].map((h, i) => ({
        id: `rc-${i}`,
        at: new Date(2026, 11, 4, h).getTime(),
        type: 'reality-check' as const,
        durationSec: 20,
      })),
    })
    renderAt('/practice')
    expect(screen.getByTestId('practice-today-count')).toHaveTextContent(`3 / ${getState().settings.rcPerDay}`)
    // 카드의 '마지막으로 한 날' 도 같은 하루로 세서, 위의 '오늘' 횟수와 어긋나지 않아요.
    expect(screen.getByTestId('practice-rc-usage')).toHaveTextContent('총 3번 · 마지막 오늘')

    act(() => {
      vi.setSystemTime(new Date(2026, 11, 5, 4, 0, 0))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.getByTestId('practice-today-count')).toHaveTextContent(`0 / ${getState().settings.rcPerDay}`)
    expect(screen.getByTestId('practice-rc-usage')).toHaveTextContent('총 3번 · 마지막 어제')
  })
})

/* ------------------------------ MILD ------------------------------ */

describe('MildScreen', () => {
  async function walkToLastStep(user: UserEvent): Promise<void> {
    for (let i = 0; i < 4; i++) await tap(user, 'mild-next')
  }

  it('다섯 단계를 마치면 MILD 기록이 남고 완료 안내를 보여 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    expect(screen.getByTestId('mild-screen')).toBeInTheDocument()
    expect(screen.getByText('최근에 꾼 꿈을 하나 떠올려 보세요')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '이전' })).toBeDisabled()

    await tap(user, 'mild-next')
    // 꿈 신호가 아직 없으면 분류별 예시를 보여 줍니다.
    const ideas = screen.getByTestId('mild-sign-ideas')
    for (const c of DREAM_SIGN_CATEGORIES) expect(ideas).toHaveTextContent(norm(c.name))

    await tap(user, 'mild-next')
    expect(screen.getByTestId('mild-phrase')).toHaveTextContent(norm(MILD_PHRASE))
    expect(screen.getByTestId('mild-rep-count')).toHaveTextContent('0번')
    for (let i = 0; i < 3; i++) await user.click(screen.getByTestId('mild-rep'))
    expect(screen.getByTestId('mild-rep-count')).toHaveTextContent('3번')
    expect(screen.getByRole('progressbar', { name: '다짐 반복 진행' })).toHaveAttribute('aria-valuenow', '20')

    // 이전으로 돌아갔다 와도 횟수는 그대로예요.
    await user.click(screen.getByRole('button', { name: '이전' }))
    expect(screen.getByTestId('mild-step-signs')).toBeInTheDocument()
    await tap(user, 'mild-next')
    expect(screen.getByTestId('mild-rep-count')).toHaveTextContent('3번')

    await tap(user, 'mild-next')
    expect(screen.getByText('아, 지금 꿈이구나')).toBeInTheDocument()
    await tap(user, 'mild-next')
    expect(screen.getByText('이 다짐이 잠들기 전 마지막 생각이 되게 하세요')).toBeInTheDocument()
    expect(screen.queryByTestId('mild-next')).not.toBeInTheDocument()

    advanceSeconds(60)
    await tap(user, 'mild-done')
    const logs = practiceLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('mild')
    expect(logs[0].durationSec).toBeGreaterThanOrEqual(60)
    expect(getState().activeSession).toBeNull()
    expect(screen.getByTestId('mild-complete')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)

    // 완료 버튼 자리에 나타나는 버튼은 잠깐 잠겨 있어서, 연달아 눌러도 완료 안내를 건너뛰지 않아요.
    expect(screen.getByTestId('mild-back')).toBeDisabled()
    await user.click(screen.getByTestId('mild-back'))
    expect(screen.getByTestId('mild-complete')).toBeInTheDocument()

    await tapButton(user, '훈련으로 돌아가기')
    expect(screen.getByTestId('practice-screen')).toBeInTheDocument()
    expect(screen.getByTestId('practice-mild-usage')).toHaveTextContent('총 1번')
  })

  it('WBTB 로 깨서 왔다면 완료할 때 다시 잠든 것으로 기록하고 수면 화면으로 돌아가요', async () => {
    actions.startSession()
    actions.markWbtbWoke()
    expect(getState().activeSession?.backToSleepAt).toBeNull()
    const user = fakeUser()
    renderAt('/practice/mild?from=wbtb')
    expect(screen.getByText('방금 꾼 꿈을 최대한 자세히 떠올려 보세요')).toBeInTheDocument()

    await walkToLastStep(user)
    await tap(user, 'mild-done')

    const session = getState().activeSession
    expect(session).not.toBeNull()
    expect(session?.backToSleepAt).not.toBeNull()
    expect(session?.techniques).toContain('mild')
    expect(practiceLogs().map((p) => p.type)).toEqual(['mild'])
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('수면 세션 중이지만 WBTB 가 아니면 기법만 추가하고 완료 안내를 보여 줘요', async () => {
    actions.startSession()
    const user = fakeUser()
    renderAt('/practice/mild?from=sleep')
    await walkToLastStep(user)
    await tap(user, 'mild-done')
    expect(getState().activeSession?.techniques).toContain('mild')
    expect(getState().activeSession?.backToSleepAt).toBeNull()
    expect(screen.getByTestId('mild-complete')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(1)
  })

  it('from=wbtb 인데 진행 중인 세션이 없어도 오류 없이 완료 안내를 보여 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild?from=wbtb')
    await walkToLastStep(user)
    await tap(user, 'mild-done')
    expect(practiceLogs()).toHaveLength(1)
    expect(getState().activeSession).toBeNull()
    expect(screen.getByTestId('mild-complete')).toBeInTheDocument()
  })

  it('잠자리에서 왔다면(from=sleep) 완료 안내에서 수면 탭으로 돌아갈 수 있어요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild?from=sleep')
    await walkToLastStep(user)
    await tap(user, 'mild-done')
    expect(screen.getByTestId('mild-complete')).toBeInTheDocument()
    await tapButton(user, '수면 탭으로 돌아가기')
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep')
  })

  it('완료를 연달아 눌러도 한 번만 기록해요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    await walkToLastStep(user)
    advance(450)
    await user.dblClick(screen.getByTestId('mild-done'))
    expect(practiceLogs()).toHaveLength(1)
  })

  it('가장 최근 꿈과 꿈 신호를 보여 주고, 고른 신호를 장면 그리기에서 다시 보여 줘요', async () => {
    actions.updateSettings({ mySigns: ['하늘을 날기', '옛 학교'] })
    actions.addDream({
      date: todayKey(),
      title: '바다 위를 걷는 꿈',
      content: '파도 위를 걸어서 섬까지 갔다.',
      lucid: false,
      vividness: 4,
      mood: 'calm',
      tags: [],
      dreamSigns: ['옛 학교', '물 위 걷기'],
      techniques: [],
    })
    const user = fakeUser()
    renderAt('/practice/mild')
    const card = screen.getByTestId('mild-dream')
    expect(within(card).getByText('바다 위를 걷는 꿈')).toBeInTheDocument()
    expect(within(card).getByText('파도 위를 걸어서 섬까지 갔다.')).toBeInTheDocument()

    await tap(user, 'mild-next')
    const chips = within(screen.getByTestId('mild-signs')).getAllByRole('button')
    expect(chips.map((c) => c.textContent)).toEqual(['하늘을 날기', '옛 학교', '물 위 걷기'])
    await user.click(screen.getByRole('button', { name: '물 위 걷기' }))
    await user.click(screen.getByRole('button', { name: '하늘을 날기' }))
    await user.click(screen.getByRole('button', { name: '하늘을 날기' }))
    expect(screen.getByRole('button', { name: '물 위 걷기' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '하늘을 날기' })).toHaveAttribute('aria-pressed', 'false')

    await tap(user, 'mild-next')
    await tap(user, 'mild-next')
    expect(screen.getByTestId('mild-chosen')).toHaveTextContent('물 위 걷기')
    expect(screen.getByTestId('mild-chosen')).not.toHaveTextContent('하늘을 날기')
    // 설정의 꿈 신호는 바뀌지 않아요 (화면 안에서만 고릅니다).
    expect(getState().settings.mySigns).toEqual(['하늘을 날기', '옛 학교'])
  })

  it('다짐 문구를 바꾸고, 비우면 기본 문구로 돌아가요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    await tap(user, 'mild-next')
    await tap(user, 'mild-next')

    await user.click(screen.getByRole('button', { name: '문구 바꾸기' }))
    const input = screen.getByLabelText('나만의 다짐')
    expect(input).toHaveAttribute('maxlength', '120')
    await user.type(input, '꿈속에서 나는 깨어 있어')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(getState().settings.mildPhrase).toBe('꿈속에서 나는 깨어 있어')
    expect(screen.getByTestId('mild-phrase')).toHaveTextContent('꿈속에서 나는 깨어 있어')
    expect(screen.queryByTestId('mild-phrase-modal')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '문구 바꾸기' }))
    await user.clear(screen.getByLabelText('나만의 다짐'))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(getState().settings.mildPhrase).toBe('')
    expect(screen.getByTestId('mild-phrase')).toHaveTextContent(norm(MILD_PHRASE))
  })

  it('헤더의 뒤로 버튼은 이전 단계로, 첫 단계에서는 화면 밖으로 나가요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    await tap(user, 'mild-next')
    await tap(user, 'mild-next')
    expect(screen.getByTestId('mild-step-repeat')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('mild-step-signs')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('mild-step-recall')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/')
    expect(practiceLogs()).toHaveLength(0)
  })

  it('하다가 그대로 잠들어도 화면이 밤새 켜져 있지 않아요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    await tap(user, 'mild-next')
    await tap(user, 'mild-next')
    await user.click(screen.getByTestId('mild-rep'))
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)

    advance(9 * 60_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advance(61_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    expect(practiceLogs()).toHaveLength(0)

    // 다시 손을 대면 화면 꺼짐 방지가 다시 켜지고, 진행 상황은 그대로예요.
    await user.click(screen.getByTestId('mild-rep'))
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    expect(screen.getByTestId('mild-rep-count')).toHaveTextContent('2번')

    // 예전 단계로 돌아갔다가 와도 바로 꺼지지 않아요.
    advance(10 * 60_000 + 1000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    await user.click(screen.getByRole('button', { name: '이전' }))
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    await tap(user, 'mild-next')
    expect(screen.getByTestId('mild-step-repeat')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
  })

  it('StrictMode 에서도 한 번만 기록하고 수면 세션을 한 번만 갱신해요', async () => {
    actions.startSession()
    actions.markWbtbWoke()
    const user = fakeUser()
    renderAt('/practice/mild?from=wbtb', true)
    await walkToLastStep(user)
    await tap(user, 'mild-done')
    expect(practiceLogs().map((p) => p.type)).toEqual(['mild'])
    expect(getState().activeSession?.techniques.filter((t) => t === 'mild')).toHaveLength(1)
    expect(getState().activeSession?.backToSleepAt).not.toBeNull()
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })

  it('꿈 메모하기는 꿈 일기 작성 화면으로 가요', async () => {
    const user = fakeUser()
    renderAt('/practice/mild')
    await user.click(screen.getByRole('button', { name: '꿈 메모하기' }))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/journal/new')
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })
})

/* ------------------------------ SSILD ------------------------------ */

describe('SsildScreen', () => {
  it('시간에 따라 감각이 바뀌고, 끝까지 가면 마무리 화면에서 SSILD 를 기록해요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    expect(screen.getByTestId('ssild-screen')).toBeInTheDocument()
    expect(screen.getByTestId('ssild-total')).toHaveTextContent('약 5분')
    expect(setKeepAwake).not.toHaveBeenCalledWith(true)

    await user.click(screen.getByTestId('ssild-start'))
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('빠른 주기 1/4')
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    expect(screen.getByText('감은 눈 뒤의 어둠을 그저 바라보세요')).toBeInTheDocument()
    expect(screen.getByTestId('ssild-remaining')).toHaveTextContent('4:36')

    advanceSeconds(2)
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    expect(played('tick')).toBe(1)
    advanceSeconds(2) // 4초
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('청각')
    expect(played('tick')).toBe(3)
    advanceSeconds(3) // 7초
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('촉각')
    expect(played('tick')).toBe(6)
    advanceSeconds(3) // 10초
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('빠른 주기 2/4')
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')

    advanceSeconds(28) // 38초: 빠른 주기(36초)가 끝나고 느린 주기 시작
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('느린 주기 1/4')
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    advanceSeconds(20) // 58초
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('청각')
    advanceSeconds(20) // 78초
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('촉각')

    expect(practiceLogs()).toHaveLength(0)
    advanceSeconds(199) // 277초: 전체 276초 종료
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    expect(screen.getByText(/가장 편한 자세로 돌아누워 그대로 잠드세요/)).toBeInTheDocument()
    // 단계마다 1·2·3번 틱: (1+2+3) × 8주기 = 48번, 끝날 때 종소리 한 번
    expect(played('tick')).toBe(48)
    expect(played('bell')).toBe(1)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    // 안내대로 완료를 누르지 않고 그대로 잠들어도 기록은 이미 남아 있어요.
    expect(practiceLogs()).toHaveLength(1)
    expect(screen.getByTestId('ssild-recorded')).toBeInTheDocument()

    advanceSeconds(5)
    expect(played('bell')).toBe(1)
    await tap(user, 'ssild-done')
    // 완료를 눌러도 두 번 기록되지 않아요.
    const logs = practiceLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('ssild')
    expect(logs[0].durationSec).toBe(276)
    expect(screen.getByTestId('ssild-complete')).toBeInTheDocument()

    await tapButton(user, '훈련으로 돌아가기')
    expect(screen.getByTestId('practice-screen')).toBeInTheDocument()
  })

  it('주기 횟수와 감각당 시간을 바꾸면 전체 길이가 달라져요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    await user.click(screen.getByRole('button', { name: '6회' }))
    await user.click(screen.getByRole('button', { name: '30초' }))
    expect(screen.getByRole('button', { name: '6회' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('ssild-total')).toHaveTextContent('약 10분')
    await user.click(screen.getByTestId('ssild-start'))
    // 36초 + 6 × 3 × 30초 = 576초
    expect(screen.getByTestId('ssild-remaining')).toHaveTextContent('9:36')
    advanceSeconds(38)
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('느린 주기 1/6')
  })

  it('일시정지한 동안에는 시간이 흐르지 않아요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(2)
    await user.click(screen.getByRole('button', { name: '일시정지' }))
    expect(screen.getByRole('button', { name: '계속' })).toBeInTheDocument()
    advanceSeconds(30)
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('빠른 주기 1/4')
    expect(played('tick')).toBe(1)

    await user.click(screen.getByRole('button', { name: '계속' }))
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    advanceSeconds(2) // 진행 시간 4초
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('청각')
    expect(played('tick')).toBe(3)
  })

  it('일시정지한 채 오래 두면 화면이 꺼질 수 있게 풀고, 계속하면 다시 켜 둬요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    // 전체 576초짜리 세션 (36초 + 6 × 3 × 30초)
    await user.click(screen.getByRole('button', { name: '6회' }))
    await user.click(screen.getByRole('button', { name: '30초' }))
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(2)
    await tap(user, 'ssild-pause')
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advance(4 * 60_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advance(61_000)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    // 화면 꺼짐 방지만 풀릴 뿐, 세션은 멈춘 자리에 그대로 있어요.
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    expect(screen.getByRole('button', { name: '계속' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '계속' }))
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    advanceSeconds(3) // 진행 시간 5초 남짓
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('청각')
    // 진행 중일 때는 5분이 넘어도 화면을 계속 켜 둡니다.
    advance(5 * 60_000 + 1000)
    expect(screen.getByTestId('ssild-run')).toBeInTheDocument()
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('느린 주기')
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
  })

  it('진행 중에 헤더의 뒤로 버튼을 누르면 세션을 멈추고 처음 화면으로 돌아가요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(3)
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByTestId('ssild-start')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(0)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })

  it('그만하기를 누르면 기록 없이 처음 화면으로 돌아가요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(5)
    await tap(user, 'ssild-stop')
    expect(screen.getByTestId('ssild-start')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(0)
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)

    // 그만하기 자리에 시작 버튼이 나타나므로, 연달아 눌러도 곧바로 다시 시작되지 않아요.
    expect(screen.getByTestId('ssild-start')).toBeDisabled()
    await user.click(screen.getByTestId('ssild-start'))
    expect(screen.queryByTestId('ssild-run')).not.toBeInTheDocument()

    const ticks = played('tick')
    advanceSeconds(30)
    expect(played('tick')).toBe(ticks)
    expect(played('bell')).toBe(0)

    // 잠금이 풀린 뒤에는 처음부터 다시 시작할 수 있어요.
    await tap(user, 'ssild-start')
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('빠른 주기 1/4')
    expect(screen.getByTestId('ssild-remaining')).toHaveTextContent('4:36')
    advance(100)
    expect(played('tick')).toBe(ticks + 1)
  })

  it('앱이 백그라운드에 있다가 돌아와도 흐른 시간에 맞는 단계를 보여 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(1)
    resumeAfter(50_000) // 51초: 느린 주기 1 의 시각(36~56초)
    expect(screen.getByTestId('ssild-cycle')).toHaveTextContent('느린 주기 1/4')
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('시각')
    const ticks = played('tick')
    resumeAfter(600_000)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    // 끝난 지 한참 뒤에야 돌아왔다면 뒤늦게 종이나 틱 소리를 울리지 않아요.
    expect(played('bell')).toBe(0)
    expect(played('tick')).toBe(ticks)
    advanceSeconds(5)
    expect(played('bell')).toBe(0)

    // 뒤늦게 알게 된 경우에는 저절로 기록하지 않고, 완료를 눌렀을 때 기록해요.
    expect(practiceLogs()).toHaveLength(0)
    expect(screen.queryByTestId('ssild-recorded')).not.toBeInTheDocument()
    await tap(user, 'ssild-done')
    expect(practiceLogs().map((p) => p.type)).toEqual(['ssild'])
  })

  it('WBTB 로 깨서 왔다면 완료할 때 수면 화면으로 돌아가요', async () => {
    actions.startSession()
    actions.markWbtbWoke()
    const user = fakeUser()
    renderAt('/practice/ssild?from=wbtb')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(277)
    // 주기가 끝나는 순간, 완료를 누르지 않아도 다시 잠든 것으로 기록해요.
    expect(getState().activeSession?.backToSleepAt).not.toBeNull()
    expect(getState().activeSession?.techniques).toContain('ssild')
    expect(practiceLogs().map((p) => p.type)).toEqual(['ssild'])
    await tap(user, 'ssild-done')
    const session = getState().activeSession
    expect(session?.techniques).toContain('ssild')
    expect(session?.backToSleepAt).not.toBeNull()
    expect(practiceLogs().map((p) => p.type)).toEqual(['ssild'])
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('수면 세션 중에 마쳤다면 완료 안내에서 수면 화면으로 갈 수 있어요', async () => {
    actions.startSession()
    const user = fakeUser()
    renderAt('/practice/ssild?from=sleep')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(277)
    await tap(user, 'ssild-done')
    expect(screen.getByTestId('ssild-complete')).toBeInTheDocument()
    expect(getState().activeSession?.techniques).toContain('ssild')
    expect(getState().activeSession?.backToSleepAt).toBeNull()
    await tapButton(user, '수면 화면으로 가기')
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('진행 중에 화면을 떠나면 소리와 화면 꺼짐 방지를 정리해요', async () => {
    const user = fakeUser()
    const view = renderAt('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(5)
    const ticks = played('tick')
    view.unmount()
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    advanceSeconds(60)
    expect(played('tick')).toBe(ticks)
    expect(practiceLogs()).toHaveLength(0)
  })

  it('StrictMode 에서도 단계 신호가 겹치지 않아요', async () => {
    const user = fakeUser()
    renderAt('/practice/ssild', true)
    await user.click(screen.getByTestId('ssild-start'))
    advanceSeconds(2)
    expect(played('tick')).toBe(1)
    advanceSeconds(4)
    expect(played('tick')).toBe(3)
  })
})

/* ------------------------------ 소리 신호 훈련 ------------------------------ */

describe('CueTrainingScreen', () => {
  it('처음에는 전체 훈련, 해 본 적이 있으면 짧은 훈련이 기본이에요', () => {
    const first = renderAt('/practice/cue-training')
    expect(screen.getByTestId('cue-screen')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /전체 훈련/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('switch', { name: '훈련 중에 수면 세션 시작' })).toHaveAttribute('aria-checked', 'false')
    first.unmount()

    actions.logPractice('cue-training', 1200)
    renderAt('/practice/cue-training?from=sleep')
    expect(screen.getByRole('button', { name: /짧은 훈련/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('switch', { name: '훈련 중에 수면 세션 시작' })).toHaveAttribute('aria-checked', 'true')
  })

  it('신호 크기를 바꾸면 수면 계획에 저장되고, 신호를 들어볼 수 있어요', async () => {
    const user = userEvent.setup()
    renderAt('/practice/cue-training')
    const group = screen.getByRole('group', { name: '신호 크기' })
    expect(within(group).getByRole('button', { name: '작게' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(group).getByRole('button', { name: '보통' }))
    expect(getState().settings.plan.cueVolume).toBe('medium')
    expect(within(group).getByRole('button', { name: '보통' })).toHaveAttribute('aria-pressed', 'true')

    expect(played('cue')).toBe(0)
    await user.click(screen.getByTestId('cue-play'))
    expect(played('cue')).toBe(1)
    expect(practiceLogs()).toHaveLength(0)
  })

  it('실제 알림으로 들어보기: 허용돼 있으면 지금 고른 크기의 신호 알림을 5초 뒤로 예약해요', async () => {
    actions.updatePlan({ cueVolume: 'medium' })
    const user = userEvent.setup()
    renderAt('/practice/cue-training')
    const before = Date.now()
    await user.click(screen.getByRole('button', { name: '실제 알림으로 들어보기' }))
    expect(await screen.findByText('5초 뒤에 알림이 울려요')).toBeInTheDocument()
    const pending = pendingTestNotifications()
    expect(pending).toHaveLength(1)
    expect(pending[0].channelId).toContain('cue_medium')
    expect(pending[0].at - before).toBeGreaterThanOrEqual(4_000)
    expect(pending[0].at - before).toBeLessThan(10_000)
  })

  it('실제 알림으로 들어보기: 수면 세션 중이면 오늘 밤 울릴 크기로 예약해요', async () => {
    actions.updatePlan({ cueVolume: 'loud' })
    actions.startSession()
    actions.updatePlan({ cueVolume: 'soft' })
    const user = userEvent.setup()
    renderAt('/practice/cue-training')
    await user.click(screen.getByRole('button', { name: '실제 알림으로 들어보기' }))
    expect(await screen.findByText('5초 뒤에 알림이 울려요')).toBeInTheDocument()
    const pending = pendingTestNotifications()
    expect(pending).toHaveLength(1)
    expect(pending[0].channelId).toContain('cue_loud')
  })

  it('실제 알림으로 들어보기: 알림이 막혀 있으면 이유를 알려 줘요', async () => {
    localStorage.setItem('lucid.test.notifPermission', 'denied')
    const user = userEvent.setup()
    renderAt('/practice/cue-training')
    await user.click(screen.getByRole('button', { name: '실제 알림으로 들어보기' }))
    expect(await screen.findByText(/알림이 허용되지 않았어요/)).toBeInTheDocument()
    expect(screen.queryByText('5초 뒤에 알림이 울려요')).not.toBeInTheDocument()
  })

  it('짧은 훈련: 안내 → 신호만 울리는 구간에서 수면 세션 시작 → 끝나면 기록하고 수면 화면으로 가요', async () => {
    actions.updatePlan({ cueEnabled: false })
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    expect(screen.getByRole('switch', { name: '훈련 중에 수면 세션 시작' })).toHaveAttribute('aria-checked', 'true')

    await startCueTraining(user)
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    expect(played('cue')).toBe(1)
    expect(screen.getByTestId('cue-line')).toHaveTextContent(CUE_GUIDE_LINES[0])
    expect(screen.getByText('안내 1 / 1')).toBeInTheDocument()

    // 안내 문장은 9초마다 넘어가요.
    for (let i = 1; i < CUE_GUIDE_LINES.length; i++) {
      advanceSeconds(9)
      expect(screen.getByTestId('cue-line')).toHaveTextContent(CUE_GUIDE_LINES[i])
    }
    advanceSeconds(9) // 45초: 조용히 머무는 30초
    expect(screen.getByTestId('cue-line')).toHaveTextContent(CUE_PAUSE_TEXT)
    expect(getState().activeSession).toBeNull()
    expect(played('cue')).toBe(1)

    advanceSeconds(31) // 76초: 신호만 울리는 구간
    expect(screen.getByTestId('cue-dim')).toBeInTheDocument()
    expect(screen.getByText(/이제 눈을 감으세요/)).toBeInTheDocument()
    expect(screen.getByTestId('cue-remaining')).toHaveTextContent('남은 신호 4번')
    const session = getState().activeSession
    expect(session).not.toBeNull()
    expect(session?.techniques).not.toContain('cue')
    expect(screen.getByTestId('cue-stop')).toBeEnabled()

    advanceSeconds(45) // 121초: 첫 번째 신호(120초)
    expect(played('cue')).toBe(2)
    expect(screen.getByTestId('cue-remaining')).toHaveTextContent('남은 신호 3번')
    advanceSeconds(190) // 311초: 마지막 신호(310초)
    expect(played('cue')).toBe(5)
    expect(screen.getByTestId('cue-remaining')).toHaveTextContent('남은 신호 0번')
    expect(practiceLogs()).toHaveLength(0)

    advanceSeconds(30) // 341초: 전체 340초 종료
    const logs = practiceLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('cue-training')
    expect(logs[0].durationSec).toBe(340)
    expect(getState().activeSession?.id).toBe(session?.id)
    expect(getState().activeSession?.techniques).toContain('cue')
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    expect(played('cue')).toBe(5)

    advanceSeconds(120)
    expect(practiceLogs()).toHaveLength(1)
    expect(played('cue')).toBe(5)
  })

  it('알림이 막혀 있어도 훈련은 시작하고, 밤 알람이 울리지 않는다는 것을 알려 줘요', async () => {
    localStorage.setItem('lucid.test.notifPermission', 'denied')
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    expect(screen.getByText(/알림이 꺼져 있어 오늘 밤 알람과 신호가 울리지 않아요/)).toBeInTheDocument()
    expect(screen.getByTestId('cue-guided')).toBeInTheDocument()
    expect(played('cue')).toBe(1)
    advanceSeconds(76)
    expect(getState().activeSession).not.toBeNull()
  })

  it('세션을 시작하지 않으면 끝난 뒤 완료 안내를 보여 줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(341)
    expect(getState().activeSession).toBeNull()
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(screen.getByTestId('cue-complete')).toBeInTheDocument()
    expect(screen.getByTestId('cue-plan-status')).toHaveTextContent('켜져 있어요')
    expect(screen.getByRole('button', { name: '수면 계획 보기' })).toBeInTheDocument()

    await user.click(screen.getByTestId('cue-done'))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/')
    expect(practiceLogs()).toHaveLength(1)
  })

  it('완료 안내에서 수면 계획으로 갈 수 있어요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(341)
    await user.click(screen.getByRole('button', { name: '수면 계획 보기' }))
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep')
  })

  it('이미 수면 세션 중이면 스위치 대신 안내를 보여 주고, 끝나면 수면 화면으로 돌아가요', async () => {
    actions.updatePlan({ cueEnabled: false })
    const session = actions.startSession()
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.getByTestId('cue-session-note')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(341)
    expect(getState().activeSession?.id).toBe(session.id)
    expect(getState().activeSession?.techniques).toContain('cue')
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('그만하기는 기록하지 않고, 이미 시작한 수면 세션은 그대로 둬요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    expect(screen.getByTestId('cue-stop')).toBeDisabled()
    advanceSeconds(80)
    expect(getState().activeSession).not.toBeNull()
    await user.click(screen.getByTestId('cue-stop'))

    expect(screen.getByTestId('cue-start')).toBeInTheDocument()
    expect(practiceLogs()).toHaveLength(0)
    expect(getState().activeSession).not.toBeNull()
    expect(screen.getByTestId('cue-session-note')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)

    // 그만하기 자리에 훈련 시작 버튼이 나타나므로, 연달아 눌러도 한밤중에 신호가 다시 울리지 않아요.
    const cues = played('cue')
    expect(screen.getByTestId('cue-start')).toBeDisabled()
    await user.click(screen.getByTestId('cue-start'))
    expect(screen.queryByTestId('cue-stop')).not.toBeInTheDocument()
    expect(played('cue')).toBe(cues)

    advanceSeconds(400)
    expect(played('cue')).toBe(cues)
    expect(practiceLogs()).toHaveLength(0)
    expect(screen.getByTestId('cue-start')).toBeEnabled()
  })

  it('백그라운드에서 놓친 신호는 다시 울리지 않고 가장 최근 것만 울려요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(1)
    expect(played('cue')).toBe(1)

    resumeAfter(250_000) // 251초: 120·190·245초 신호를 놓침
    expect(played('cue')).toBe(2)
    expect(screen.getByTestId('cue-remaining')).toHaveTextContent('남은 신호 1번')
    advanceSeconds(5)
    expect(played('cue')).toBe(2)

    resumeAfter(3_600_000) // 끝난 지 한참 뒤에 돌아옴: 신호 없이 마무리
    expect(played('cue')).toBe(2)
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(practiceLogs()[0].durationSec).toBe(340)
    expect(screen.getByTestId('cue-complete')).toBeInTheDocument()
  })

  it('안내 도중 앱을 떠났다가 훈련이 다 끝난 뒤에(다음 날 아침 등) 돌아오면 수면 세션을 뒤늦게 시작하지 않아요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(10)
    expect(getState().activeSession).toBeNull()

    resumeAfter(8 * 3_600_000)
    // 아침에 수면 세션이 시작되면 알람이 한낮에 잡히므로 시작하지 않고, 그 사실을 알려 줘요.
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions).toHaveLength(0)
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(played('cue')).toBe(1)
    expect(screen.getByTestId('cue-complete')).toBeInTheDocument()
    expect(screen.getByTestId('cue-session-skipped')).toHaveTextContent('수면 세션은 시작하지 않았어요')

    advanceSeconds(30)
    expect(getState().activeSession).toBeNull()
    expect(practiceLogs()).toHaveLength(1)
  })

  it('안내 도중 앱을 떠났다가 신호만 울리는 구간에 돌아오면 그때 수면 세션을 시작해요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(10)
    expect(getState().activeSession).toBeNull()

    resumeAfter(120_000) // 130초: 신호만 울리는 구간(75초~)
    expect(screen.getByTestId('cue-dim')).toBeInTheDocument()
    expect(getState().activeSession).not.toBeNull()
    expect(practiceLogs()).toHaveLength(0)

    advanceSeconds(211) // 341초: 끝
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(getState().activeSession?.techniques).toContain('cue')
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('신호만 울리는 구간에서 세션을 시작한 뒤라면, 한참 뒤에 돌아와도 기록하고 수면 화면으로 가요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep')
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(80)
    const session = getState().activeSession
    expect(session).not.toBeNull()

    resumeAfter(7 * 3_600_000) // 그대로 잠들었다가 아침에 화면을 켬
    expect(getState().activeSession?.id).toBe(session?.id)
    expect(getState().activeSession?.techniques).toContain('cue')
    expect(practiceLogs().map((p) => p.type)).toEqual(['cue-training'])
    expect(played('cue')).toBe(1)
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })

  it('수면 세션 중에 신호 크기를 바꾸면 오늘 밤 울릴 신호와 훈련 신호가 같은 크기가 돼요', async () => {
    actions.startSession()
    expect(getState().activeSession?.plan.cueVolume).toBe('soft')
    const user = fakeUser()
    renderAt('/practice/cue-training')
    const group = screen.getByRole('group', { name: '신호 크기' })
    await user.click(within(group).getByRole('button', { name: '크게' }))
    expect(getState().settings.plan.cueVolume).toBe('loud')
    expect(getState().activeSession?.plan.cueVolume).toBe('loud')
    expect(within(group).getByRole('button', { name: '크게' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByTestId('cue-play'))
    expect(lastPlayedVolume()).toBe(cueGain('loud'))

    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    expect(played('cue')).toBe(2)
    expect(lastPlayedVolume()).toBe(cueGain('loud'))
  })

  it('수면 세션에 복사된 신호 크기가 설정과 다르면 오늘 밤 실제로 울릴 크기를 보여 줘요', () => {
    actions.updatePlan({ cueVolume: 'medium' })
    actions.startSession()
    actions.updatePlan({ cueVolume: 'soft' })
    renderAt('/practice/cue-training')
    const group = screen.getByRole('group', { name: '신호 크기' })
    expect(within(group).getByRole('button', { name: '보통' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('전체 훈련은 안내가 있는 신호를 네 번 들려줘요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training')
    expect(screen.getByRole('button', { name: /전체 훈련/ })).toHaveAttribute('aria-pressed', 'true')
    await startCueTraining(user)
    expect(screen.getByText('안내 1 / 4')).toBeInTheDocument()
    advanceSeconds(76)
    expect(screen.getByText('안내 2 / 4')).toBeInTheDocument()
    expect(screen.getByTestId('cue-line')).toHaveTextContent(CUE_GUIDE_LINES[0])
    expect(played('cue')).toBe(2)
    advanceSeconds(225) // 301초: 신호만 울리는 구간
    expect(played('cue')).toBe(4)
    expect(screen.getByTestId('cue-remaining')).toHaveTextContent('남은 신호 12번')
    expect(getState().activeSession).toBeNull()
  })

  it('StrictMode 에서도 한 번만 기록하고 세션도 하나만 시작해요', async () => {
    const user = fakeUser()
    renderAt('/practice/cue-training?from=sleep', true)
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await startCueTraining(user)
    advanceSeconds(341)
    expect(practiceLogs()).toHaveLength(1)
    expect(getState().activeSession).not.toBeNull()
    expect(getState().sessions).toHaveLength(0)
    expect(screen.getByTestId('other-route')).toHaveTextContent('/sleep/active')
  })
})

/* ------------------------------ 진행표 ------------------------------ */

describe('timelines', () => {
  it('SSILD: 빠른 주기 4번(감각마다 3초) 뒤에 느린 주기가 이어져요', () => {
    const t = buildSsildTimeline(4, 20)
    expect(t.phases).toHaveLength(24)
    expect(t.totalMs).toBe(276_000)
    expect(t.phases[0]).toMatchObject({ kind: 'quick', cycle: 1, cycleCount: 4, sense: 'sight', ticks: 1, startMs: 0 })
    expect(t.phases[2]).toMatchObject({ sense: 'touch', ticks: 3, startMs: 6_000, endMs: 9_000 })
    expect(t.phases[12]).toMatchObject({ kind: 'slow', cycle: 1, sense: 'sight', startMs: 36_000, endMs: 56_000 })
    expect(ssildPhaseIndexAt(t, -5)).toBe(0)
    expect(ssildPhaseIndexAt(t, 2_999)).toBe(0)
    expect(ssildPhaseIndexAt(t, 3_000)).toBe(1)
    expect(ssildPhaseIndexAt(t, 275_999)).toBe(23)
    expect(ssildPhaseIndexAt(t, 276_000)).toBe(24)
    expect(buildSsildTimeline(6, 30).totalMs).toBe(576_000)
    // 이상한 값이 들어와도 멈추지 않아요.
    expect(buildSsildTimeline(Number.NaN, Number.NaN).totalMs).toBe(276_000)
  })

  it('소리 신호 훈련: 전체는 20분, 짧은 훈련은 6분이 조금 안 돼요', () => {
    const full = buildCueTimeline('full')
    expect(full.guidedBlocks).toBe(4)
    expect(full.cueTimes).toHaveLength(16)
    expect(full.cueTimes.slice(0, 5)).toEqual([0, 75_000, 150_000, 225_000, 345_000])
    expect(full.unguidedStartMs).toBe(300_000)
    expect(full.totalMs).toBe(1_200_000)

    const short = buildCueTimeline('short')
    expect(short.cueTimes).toEqual([0, 120_000, 190_000, 245_000, 310_000])
    expect(short.totalMs).toBe(340_000)

    expect(cueMomentAt(short, 0)).toMatchObject({ guided: true, block: 0, lineIndex: 0, lastCueIndex: 0 })
    expect(cueMomentAt(short, 44_999)).toMatchObject({ guided: true, lineIndex: 4 })
    expect(cueMomentAt(short, 45_000)).toMatchObject({ guided: true, lineIndex: null })
    expect(cueMomentAt(short, 75_000)).toMatchObject({ guided: false, lastCueIndex: 0, cuesRemaining: 4 })
    expect(cueMomentAt(short, 200_000)).toMatchObject({ lastCueIndex: 2, cuesRemaining: 2, sinceCueMs: 10_000 })
    expect(cueMomentAt(short, 339_999).finished).toBe(false)
    expect(cueMomentAt(short, 340_000).finished).toBe(true)
    expect(cueMomentAt(full, 80_000)).toMatchObject({ guided: true, block: 1, lineIndex: 0, lastCueIndex: 1 })
  })
})
