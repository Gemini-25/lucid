import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { MILD_PHRASE } from '../../content/techniques'
import { hapticBuzz, setKeepAwake } from '../../lib/platform'
import { sanitizeSettings } from '../../lib/sanitize'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { FAKE_LATE_REPORT_MS, FAKE_LATE_START_MS, estimateSpeechMs, stopSpeaking, ttsStatus, type SpeechRecord } from '../../lib/tts'
import { DEFAULT_SETTINGS } from '../../lib/types'
import { CueTrainingScreen, MildScreen, SsildScreen } from './PracticeScreen'
import { CUE_GUIDE_LINES, CUE_LINE_MS, CUE_PAUSE_TEXT, SENSE_HINT, buildCueTimeline, buildSsildTimeline } from './timelines'
import { START_DEADLINE_MS, WATCHDOG_EXTRA_MS, useVoiceGuide, type SayResult, type VoiceGuide } from './useVoiceGuide'
import {
  CUE_UNGUIDED_VOICE,
  CUE_VOICE_AFTER_CUE_MS,
  SSILD_FINISH_VOICE,
  cueVoiceAt,
  mildVoiceLine,
  ssildVoiceAt,
  ssildVoiceLine,
} from './voiceScript'

// 엔진을 붙잡아 두려고 상태를 묻는지 셀 수 있게, 진짜 ttsStatus 를 감싸 둡니다.
vi.mock('../../lib/tts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../lib/tts')>()
  return { ...original, ttsStatus: vi.fn(original.ttsStatus) }
})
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
;(globalThis as { jest?: unknown }).jest = {
  advanceTimersByTime: (ms: number) => {
    vi.advanceTimersByTime(ms)
  },
}

type TestWindow = Window & { __lucidSounds?: string[]; __lucidSpeech?: SpeechRecord[] }

const MODE_KEY = 'lucid.test.speech'
/** 어림한 시간이 4초쯤인 문장 (감시 타이머와 "늦음" 기준을 따져 보기 좋은 길이) */
const LONG_LINE = SENSE_HINT.sight

function played(name: string): number {
  return ((window as TestWindow).__lucidSounds ?? []).filter((s) => s === name).length
}
function spoken(): SpeechRecord[] {
  return (window as TestWindow).__lucidSpeech ?? []
}
function texts(): string[] {
  return spoken().map((r) => r.text)
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="other-route">{`${location.pathname}${location.search}`}</div>
}

function renderAt(path: string, strict = false) {
  const tree = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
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

/** 가짜 시계를 진행하고, 그사이 끝난 말하기의 결과까지 흘려보냅니다. */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
async function advanceSeconds(seconds: number): Promise<void> {
  for (let i = 0; i < seconds; i++) await advance(1000)
}
/** 앱을 떠났다가 ms 뒤에 돌아온 것처럼: 시계만 건너뛰고(타이머는 돌지 않음) 화면이 다시 보였다고 알립니다. */
async function resumeAfter(ms: number): Promise<void> {
  await act(async () => {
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
async function tap(user: UserEvent, testId: string): Promise<void> {
  await advance(450)
  const el = screen.getByTestId(testId)
  expect(el).toBeEnabled()
  await user.click(el)
}

/** 음성 안내를 켜고(기기 상태는 mode) 화면을 엽니다. */
async function open(path: string, mode: string | null = 'korean', strict = false) {
  if (mode !== null) localStorage.setItem(MODE_KEY, mode)
  actions.updateSettings({ voiceGuide: true })
  const view = renderAt(path, strict)
  await act(async () => {}) // 음성 상태 확인이 끝나도록
  return view
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  vi.clearAllMocks()
  ;(window as TestWindow).__lucidSounds = []
  ;(window as TestWindow).__lucidSpeech = []
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  stopSpeaking()
  vi.useRealTimers()
})

/* ------------------------------ 설정값 ------------------------------ */

describe('voiceGuide 설정', () => {
  it('기본값은 꺼짐이고, 예전 데이터와 이상한 값도 꺼짐으로 읽어요', () => {
    expect(DEFAULT_SETTINGS.voiceGuide).toBe(false)
    expect(getState().settings.voiceGuide).toBe(false)
    const { voiceGuide: _dropped, ...old } = DEFAULT_SETTINGS
    expect(sanitizeSettings(old).voiceGuide).toBe(false)
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, voiceGuide: 'yes' }).voiceGuide).toBe(false)
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, voiceGuide: true }).voiceGuide).toBe(true)
    expect(sanitizeSettings(null).voiceGuide).toBe(false)
  })
})

/* ------------------------------ 문장 ------------------------------ */

describe('voiceScript', () => {
  it('SSILD: 빠른 주기의 한 단어는 3초 안에, 느린 주기 첫 바퀴의 안내는 20초 안에 넉넉히 끝나요', () => {
    const t = buildSsildTimeline(4, 20)
    for (const phase of t.phases) {
      const line = ssildVoiceLine(phase)
      expect(estimateSpeechMs(line)).toBeLessThanOrEqual((phase.endMs - phase.startMs) / 2)
    }
    expect(ssildVoiceLine(t.phases[0])).toBe('시각')
    expect(ssildVoiceLine(t.phases[12])).toBe(`느린 주기. 시각. ${SENSE_HINT.sight}.`)
    expect(ssildVoiceLine(t.phases[13])).toBe(`청각. ${SENSE_HINT.sound}.`)
    expect(ssildVoiceLine(t.phases[15])).toBe('시각')
  })

  it('SSILD: 단계 중간에 돌아왔다면 감각 이름만, 곧 넘어갈 단계라면 아무 말도 하지 않아요', () => {
    const t = buildSsildTimeline(4, 20)
    const slow = t.phases[12] // 느린 주기 1 의 시각: 36~56초
    expect(ssildVoiceAt(slow, slow.startMs)).toBe(ssildVoiceLine(slow))
    expect(ssildVoiceAt(slow, slow.startMs + 1_500)).toBe(ssildVoiceLine(slow))
    expect(ssildVoiceAt(slow, slow.startMs + 1_501)).toBe('시각')
    expect(ssildVoiceAt(slow, slow.endMs - 3_000)).toBe('시각')
    expect(ssildVoiceAt(slow, slow.endMs - 2_999)).toBeNull()
    const quick = t.phases[1] // 빠른 주기의 청각: 3~6초
    expect(ssildVoiceAt(quick, quick.startMs + 250)).toBe('청각')
    expect(ssildVoiceAt(quick, quick.startMs + 1_600)).toBeNull()
  })

  it('소리 신호 훈련: 모든 문장이 다음 문장이나 다음 신호보다 1초 넘게 먼저 끝나요', () => {
    for (const mode of ['short', 'full'] as const) {
      const t = buildCueTimeline(mode)
      const lines: Array<{ key: string; text: string; startMs: number }> = []
      for (let e = 0; e < t.totalMs; e += 250) {
        const line = cueVoiceAt(t, e)
        if (line && lines[lines.length - 1]?.key !== line.key) lines.push(line)
      }
      expect(lines).toHaveLength(t.guidedBlocks * (CUE_GUIDE_LINES.length + 1) + 1)
      lines.forEach((line, i) => {
        const end = line.startMs + estimateSpeechMs(line.text)
        const nextLine = lines[i + 1]?.startMs ?? Number.POSITIVE_INFINITY
        const nextCue = t.cueTimes.find((c) => c > line.startMs) ?? Number.POSITIVE_INFINITY
        expect(end + 1000).toBeLessThanOrEqual(Math.min(nextLine, nextCue))
        // 신호가 울린 직후 2초 동안은 어떤 문장도 시작하지 않아요.
        for (const c of t.cueTimes) expect(line.startMs < c || line.startMs >= c + CUE_VOICE_AFTER_CUE_MS).toBe(true)
      })
      // 신호만 울리는 구간에서는 처음 한 번만 말해요.
      expect(lines[lines.length - 1]).toMatchObject({ key: 'unguided', startMs: t.unguidedStartMs })
      expect(cueVoiceAt(t, t.totalMs)).toBeNull()
    }
  })

  it('소리 신호 훈련의 안내 한 줄은 9초 칸에 들어가요', () => {
    CUE_GUIDE_LINES.forEach((line, i) => {
      const offset = i === 0 ? CUE_VOICE_AFTER_CUE_MS : 0
      const slot = i === CUE_GUIDE_LINES.length - 1 ? CUE_LINE_MS + 3_000 : CUE_LINE_MS
      expect(offset + estimateSpeechMs(line)).toBeLessThanOrEqual(slot - 1000)
    })
  })

  it('MILD: 단계마다 읽을 문장이 있고, 다짐 단계에서는 지금의 다짐 문구를 읽어요', () => {
    for (const variant of ['wbtb', 'dream', 'none'] as const) {
      for (let step = 0; step < 5; step++) expect(mildVoiceLine(step, variant, MILD_PHRASE)).not.toBe('')
    }
    expect(mildVoiceLine(2, 'none', '나는 꿈을 알아차린다')).toContain('나는 꿈을 알아차린다')
    expect(mildVoiceLine(5, 'none', MILD_PHRASE)).toBe('')
  })
})

/* ------------------------------ 훅 ------------------------------ */

describe('useVoiceGuide', () => {
  /** say() 가 어떻게 끝났는지(아직이면 null) 지켜봅니다. */
  function watch(p: Promise<SayResult>): { result: SayResult | null } {
    const box: { result: SayResult | null } = { result: null }
    void p.then((r) => {
      box.result = r
    })
    return box
  }

  async function mount(mode: string | null = 'korean', enabled = true) {
    vi.useFakeTimers()
    if (mode !== null) localStorage.setItem(MODE_KEY, mode)
    actions.updateSettings({ voiceGuide: enabled })
    const hook = renderHook(() => useVoiceGuide())
    await act(async () => {})
    const say = (text: string, opts?: { delayMs?: number }): { result: SayResult | null } => {
      let box: { result: SayResult | null } = { result: null }
      act(() => {
        box = watch(hook.result.current.say(text, opts))
      })
      return box
    }
    const stop = (): void => act(() => hook.result.current.stop())
    const voice = (): VoiceGuide => hook.result.current
    return { hook, say, stop, voice }
  }

  it('꺼져 있으면 아무 말도 하지 않아요 (한국어 음성이 있으면 켤 수는 있어요)', async () => {
    const { say, voice } = await mount('korean', false)
    expect(voice()).toMatchObject({ state: 'off', active: false, usable: true })
    const said = say(LONG_LINE)
    await advance(0)
    expect(said.result).toBe('off')
    expect(spoken()).toHaveLength(0)
  })

  it.each([
    ['no-korean', 'no-korean'],
    [null, 'unsupported'],
  ] as const)('켜져 있어도 음성을 쓸 수 없으면(%s) 말하지 않아요', async (mode, state) => {
    const { say, voice } = await mount(mode)
    expect(voice()).toMatchObject({ state, active: false, usable: false })
    const said = say(LONG_LINE)
    await advance(0)
    expect(said.result).toBe('off')
    expect(spoken()).toHaveLength(0)
  })

  it('한 문장을 끝까지 말하면 done, 빈 문장은 말하지 않아요', async () => {
    const { say, voice } = await mount()
    expect(voice()).toMatchObject({ state: 'ready', active: true, usable: true })
    const said = say(LONG_LINE)
    expect(spoken()).toHaveLength(1)
    await advance(estimateSpeechMs(LONG_LINE) - 1)
    expect(said.result).toBeNull()
    await advance(1)
    expect(said.result).toBe('done')
    const empty = say('   ')
    await advance(0)
    expect(empty.result).toBe('off')
    expect(spoken()).toHaveLength(1)
  })

  it('새 문장은 말하던 문장을 끊어요. 줄을 세우지 않고, 곧바로 끊은 것은 실패로 세지 않아요', async () => {
    const { say, voice } = await mount()
    const all = []
    for (let i = 0; i < 6; i++) {
      all.push(say(LONG_LINE))
      await advance(500)
    }
    expect(all.slice(0, 5).map((s) => s.result)).toEqual(['cut', 'cut', 'cut', 'cut', 'cut'])
    await advance(estimateSpeechMs(LONG_LINE))
    expect(all[5].result).toBe('done')
    expect(spoken().map((r) => r.end)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled', 'cancelled', 'done'])
    expect(voice().state).toBe('ready')
  })

  it('기다렸다 말하기(delayMs): 기다리는 동안 멈추면 엔진에 넘기지도 않아요', async () => {
    const { say, stop } = await mount()
    const first = say(LONG_LINE, { delayMs: 400 })
    await advance(399)
    expect(spoken()).toHaveLength(0)
    stop()
    await advance(1_000)
    expect(first.result).toBe('cut')
    expect(spoken()).toHaveLength(0)
    const second = say(LONG_LINE, { delayMs: 400 })
    await advance(400)
    expect(spoken()).toHaveLength(1)
    await advance(estimateSpeechMs(LONG_LINE))
    expect(second.result).toBe('done')
  })

  it('끝났다는 소식이 오지 않는 엔진: 멈추면 대답을 기다리지 않고 바로 cut 으로 끝나요', async () => {
    const { say, stop, voice } = await mount('hang')
    const said = say(LONG_LINE)
    await advance(1_000)
    expect(said.result).toBeNull()
    stop()
    await advance(0)
    expect(said.result).toBe('cut')
    expect(spoken()[0].end).toBe('cancelled')
    expect(voice().state).toBe('ready')
  })

  it('끝났다는 소식이 오지 않는 엔진: 기다리다 엔진을 멈추고 실패로 보고, 두 번이면 더 말하지 않아요', async () => {
    const { say, voice } = await mount('hang')
    const watchdog = estimateSpeechMs('시각') * 1.5 + WATCHDOG_EXTRA_MS
    const first = say('시각')
    await advance(watchdog - 1)
    expect(first.result).toBeNull()
    await advance(1)
    expect(first.result).toBe('failed')
    expect(spoken()[0].end).toBe('cancelled') // 엔진도 멈춰 둡니다
    expect(voice().state).toBe('ready')
    const second = say('청각')
    await advance(watchdog)
    expect(second.result).toBe('failed')
    expect(voice()).toMatchObject({ state: 'failed', active: false, usable: true })
    const third = say('촉각')
    await advance(60_000)
    expect(third.result).toBe('off')
    expect(spoken()).toHaveLength(2)
  })

  it('끝났어야 할 문장이 아직도 끝나지 않은 채 끊기면 실패로 세고, 한도를 넘긴 그 자리에서 failed 로 답해요', async () => {
    const { say, voice } = await mount('hang')
    const first = say('시각') // 어림 0.8초. 2.3초가 넘도록 소식이 없으면 "늦은" 것
    await advance(3_000)
    const second = say('청각')
    await advance(0)
    expect(first.result).toBe('cut')
    await advance(3_000)
    const third = say('촉각')
    await advance(0)
    expect(second.result).toBe('cut')
    expect(third.result).toBe('failed')
    expect(spoken()).toHaveLength(2)
    expect(voice().state).toBe('failed')
  })

  it('끝났다는 소식만 늦은 엔진: 읽기 시작한 문장이면 늦게 끊어도 실패로 세지 않아요', async () => {
    const { say, voice } = await mount('late')
    const all = []
    for (const word of ['시각', '청각', '촉각']) {
      all.push(say(word))
      await advance(3_000)
    }
    expect(all.slice(0, 2).map((s) => s.result)).toEqual(['cut', 'cut'])
    expect(voice()).toMatchObject({ state: 'ready', active: true })
    await advance(FAKE_LATE_REPORT_MS + 1_000)
    expect(all[2].result).toBe('done')
    expect(spoken().map((r) => r.end)).toEqual(['cancelled', 'cancelled', 'done'])
  })

  it('읽기 시작했다는 소식을 보내는 엔진이면, 시작조차 하지 않는 긴 문장은 감시 타이머까지 기다리지 않아요', async () => {
    const { say, voice } = await mount('korean')
    const first = say('시각')
    await advance(estimateSpeechMs('시각'))
    expect(first.result).toBe('done')

    // 엔진이 갑자기 말을 하지 않게 된 경우: 긴 문장도 START_DEADLINE_MS 에 실패로 보고 틱으로 넘길 수 있어요
    localStorage.setItem(MODE_KEY, 'hang')
    const watchdog = estimateSpeechMs(LONG_LINE) * 1.5 + WATCHDOG_EXTRA_MS
    expect(watchdog).toBeGreaterThan(START_DEADLINE_MS + 5_000)
    const second = say(LONG_LINE)
    await advance(START_DEADLINE_MS - 1)
    expect(second.result).toBeNull()
    await advance(1)
    expect(second.result).toBe('failed')
    expect(spoken()[1].end).toBe('cancelled')
    expect(voice().state).toBe('ready')

    // 늦게라도 읽기 시작하는 엔진은 일찍 끊지 않아요
    localStorage.setItem(MODE_KEY, 'late')
    const longer = `${LONG_LINE} ${LONG_LINE}`
    const doneAt = FAKE_LATE_START_MS + estimateSpeechMs(longer) + FAKE_LATE_REPORT_MS
    expect(doneAt).toBeGreaterThan(START_DEADLINE_MS + 1_000)
    const third = say(longer)
    await advance(START_DEADLINE_MS + 1_000) // 1초에 읽기 시작했으니, 시작 기한이 지나도 끊지 않아요
    expect(third.result).toBeNull()
    expect(spoken()[2].end).toBe('speaking')
    await advance(doneAt - START_DEADLINE_MS - 1_000)
    expect(third.result).toBe('done')
  })

  it('읽기 시작했다는 소식을 아직 본 적이 없으면 감시 타이머만 써요 (예전 앱과 같아요)', async () => {
    const { say } = await mount('hang')
    const said = say(LONG_LINE)
    await advance(START_DEADLINE_MS + 1_000)
    expect(said.result).toBeNull()
    await advance(estimateSpeechMs(LONG_LINE) * 1.5 + WATCHDOG_EXTRA_MS)
    expect(said.result).toBe('failed')
  })

  it('엔진에 새로 연결하는 동안(네이티브는 6초까지 기다려요)에는 감시 타이머가 먼저 끊지 않아요', async () => {
    const { say } = await mount('hang')
    const said = say('시각')
    await advance(6_000 + estimateSpeechMs('시각') * 1.5)
    expect(said.result).toBeNull()
    expect(spoken()[0].end).toBe('speaking')
  })

  it('앱이 가려져서 끊긴 문장은 늦었더라도 실패로 세지 않아요', async () => {
    const { say, voice } = await mount('hang')
    const estimate = estimateSpeechMs(LONG_LINE)
    for (let i = 0; i < 3; i++) {
      const said = say(LONG_LINE)
      await advance(estimate * 1.5 + 2_000) // 늦었지만, 감시 타이머(어림×1.5 + WATCHDOG_EXTRA_MS)보다는 이른 때
      expect(said.result).toBeNull()
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(said.result).toBe('cut')
      expect(spoken()[i].end).toBe('cancelled')
    }
    expect(voice().state).toBe('ready')
  })

  it('앱이 가려져 있는 동안에는 새로 말을 시작하지 않고, 그것을 실패로 세지도 않아요', async () => {
    const { say, voice } = await mount()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    for (let i = 0; i < 3; i++) {
      const said = say(LONG_LINE)
      await advance(0)
      expect(said.result).toBe('failed') // 부른 쪽은 지금까지의 신호로 이어 가면 돼요
      const later = say(LONG_LINE, { delayMs: 400 })
      await advance(1_000)
      expect(later.result).toBe('failed')
    }
    expect(spoken()).toHaveLength(0)
    expect(voice()).toMatchObject({ state: 'ready', active: true })
    visibility.mockRestore()
    const again = say(LONG_LINE)
    await advance(estimateSpeechMs(LONG_LINE))
    expect(again.result).toBe('done')
  })

  it('실패는 연달아 두 번일 때만 물러나요. 한 번 제대로 말하면 다시 처음부터 세요', async () => {
    const { say, voice } = await mount('fail')
    const first = say(LONG_LINE)
    await advance(0)
    expect(first.result).toBe('failed')
    localStorage.setItem(MODE_KEY, 'korean')
    const second = say(LONG_LINE)
    await advance(estimateSpeechMs(LONG_LINE))
    expect(second.result).toBe('done')
    localStorage.setItem(MODE_KEY, 'fail')
    const third = say(LONG_LINE)
    await advance(0)
    expect(third.result).toBe('failed')
    expect(voice().state).toBe('ready')
    const fourth = say(LONG_LINE)
    await advance(0)
    expect(fourth.result).toBe('failed')
    expect(voice().state).toBe('failed')
  })

  it('설정을 껐다 켜면 다시 시도해요', async () => {
    const { say, voice } = await mount('fail')
    say(LONG_LINE)
    await advance(0)
    say(LONG_LINE)
    await advance(0)
    expect(voice().state).toBe('failed')
    act(() => actions.updateSettings({ voiceGuide: false }))
    expect(voice().state).toBe('off')
    localStorage.setItem(MODE_KEY, 'korean')
    act(() => actions.updateSettings({ voiceGuide: true }))
    expect(voice()).toMatchObject({ state: 'ready', active: true })
    const again = say(LONG_LINE)
    await advance(estimateSpeechMs(LONG_LINE))
    expect(again.result).toBe('done')
  })

  it('늦은 문장을 말하던 중에 스위치를 꺼도 실패로 굳지 않아요', async () => {
    const { say, stop, voice } = await mount('hang')
    say('시각')
    await advance(3_000)
    say('청각') // 앞 문장이 늦었으므로 첫 번째 실패
    await advance(3_000)
    // 화면이 말을 멈추는 것(두 번째 실패)과 스위치를 끄는 것이 한꺼번에 일어나는 경우
    act(() => {
      voice().stop()
      actions.updateSettings({ voiceGuide: false })
    })
    expect(voice()).toMatchObject({ state: 'off', active: false })
    localStorage.setItem(MODE_KEY, 'korean')
    act(() => actions.updateSettings({ voiceGuide: true }))
    expect(voice()).toMatchObject({ state: 'ready', active: true })
    const again = say(LONG_LINE)
    await advance(estimateSpeechMs(LONG_LINE))
    expect(again.result).toBe('done')
    stop()
    expect(voice().state).toBe('ready')
  })

  it('설정을 끄거나 화면을 떠나면 말하던 것을 바로 멈춰요', async () => {
    const { hook, say } = await mount()
    const first = say(LONG_LINE)
    await advance(500)
    act(() => actions.updateSettings({ voiceGuide: false }))
    await advance(0)
    expect(first.result).toBe('cut')
    expect(spoken()[0].end).toBe('cancelled')

    act(() => actions.updateSettings({ voiceGuide: true }))
    const second = say(LONG_LINE)
    await advance(500)
    hook.unmount()
    await advance(0)
    expect(second.result).toBe('cut')
    expect(spoken()[1].end).toBe('cancelled')
    await advance(60_000)
    expect(spoken()).toHaveLength(2)
  })

  it('음성 안내를 쓰는 동안에는 4분마다 엔진 상태를 물어, 엔진과의 연결이 쉬다 끊기지 않게 해요', async () => {
    const { hook } = await mount()
    const base = vi.mocked(ttsStatus).mock.calls.length
    await advance(4 * 60_000 - 1)
    expect(ttsStatus).toHaveBeenCalledTimes(base)
    await advance(1)
    expect(ttsStatus).toHaveBeenCalledTimes(base + 1)
    // 앱이 가려져 있는 동안에는 묻지 않아요.
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await advance(4 * 60_000)
    expect(ttsStatus).toHaveBeenCalledTimes(base + 1)
    visibility.mockRestore()
    await advance(4 * 60_000)
    expect(ttsStatus).toHaveBeenCalledTimes(base + 2)
    // 화면을 떠나면 그만 물어요.
    hook.unmount()
    await advance(20 * 60_000)
    expect(ttsStatus).toHaveBeenCalledTimes(base + 2)
  })

  it('음성 안내가 꺼져 있으면 엔진을 붙잡아 두지 않아요', async () => {
    await mount('korean', false)
    const base = vi.mocked(ttsStatus).mock.calls.length
    await advance(20 * 60_000)
    expect(ttsStatus).toHaveBeenCalledTimes(base)
  })

  it('휴대폰 음성 설정에 다녀오면(앱으로 돌아오면) 음성을 다시 확인해요', async () => {
    const { voice } = await mount('no-korean')
    expect(voice().state).toBe('no-korean')
    localStorage.setItem(MODE_KEY, 'korean')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(voice()).toMatchObject({ state: 'ready', active: true, usable: true })
    // 음성이 없어졌다면 말하던 것도 멈춰요.
    act(() => {
      void voice().say(LONG_LINE)
    })
    localStorage.setItem(MODE_KEY, 'no-korean')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(voice()).toMatchObject({ state: 'no-korean', active: false })
    expect(spoken()[0].end).toBe('cancelled')
  })
})

/* ------------------------------ SSILD ------------------------------ */

describe('SSILD 음성 안내', () => {
  it('틱 대신 감각 이름을 말하고, 느린 주기 첫 바퀴에서만 안내 문장까지 읽어요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    // 음성이 나오지 않을 때 돌아가는 틱의 뜻도 미리 알려 둬요.
    expect(screen.getByTestId('ssild-voice-note')).toHaveTextContent('틱으로 알려요(1번 시각, 2번 청각, 3번 촉각)')
    await user.click(screen.getByTestId('ssild-start'))
    await advance(100)
    expect(texts()).toEqual(['시각'])
    await advanceSeconds(9) // 빠른 주기 한 바퀴
    expect(texts()).toEqual(['시각', '청각', '촉각', '시각'])
    expect(played('tick')).toBe(0)
    expect(hapticBuzz).toHaveBeenCalledTimes(4)
    await advanceSeconds(28) // 37초 남짓: 느린 주기 1 의 시각
    expect(texts()[12]).toBe(`느린 주기. 시각. ${SENSE_HINT.sight}.`)
    await advanceSeconds(60) // 느린 주기 2 의 시각 (96초~)
    expect(texts().slice(13, 16)).toEqual([`청각. ${SENSE_HINT.sound}.`, `촉각. ${SENSE_HINT.touch}.`, '시각'])

    await advanceSeconds(180) // 끝 (276초)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    expect(played('bell')).toBe(1)
    expect(played('tick')).toBe(0)
    expect(texts()).toHaveLength(24)
    await advanceSeconds(4) // 종소리가 끝난 뒤에 마무리 문장
    expect(texts()[24]).toBe(SSILD_FINISH_VOICE)
    expect(spoken().every((r, i) => i === 24 || r.end === 'done')).toBe(true)

    // 완료를 누르면 말하던 것을 멈추고, 화면도 꺼질 수 있게 놓아 줘요.
    await tap(user, 'ssild-done')
    expect(spoken()[24].end).toBe('cancelled')
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
  })

  it('마무리 문장을 읽는 동안에는 화면이 꺼지지 않게 하고, 다 읽으면 놓아 줘요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(277)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    await advanceSeconds(3) // 종소리가 끝난 뒤 마무리 문장을 읽는 중
    expect(spoken()[24]).toMatchObject({ text: SSILD_FINISH_VOICE, end: 'speaking' })
    expect(setKeepAwake).toHaveBeenLastCalledWith(true)
    await advance(estimateSpeechMs(SSILD_FINISH_VOICE))
    expect(spoken()[24].end).toBe('done')
    expect(setKeepAwake).toHaveBeenLastCalledWith(false)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
  })

  it('켜지 않았다면 한국어 음성이 있어도 지금까지와 똑같이 틱으로 안내해요', async () => {
    const user = fakeUser()
    localStorage.setItem(MODE_KEY, 'korean')
    renderAt('/practice/ssild')
    await act(async () => {})
    expect(screen.queryByTestId('ssild-voice-note')).not.toBeInTheDocument()
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(281)
    expect(texts()).toHaveLength(0)
    expect(played('tick')).toBe(48)
    expect(played('bell')).toBe(1)
  })

  it('일시정지하면 말을 멈추고, 계속하면 지금 감각을 한 번 더 알려 줘요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(37)
    expect(spoken()[12].end).toBe('speaking')
    await user.click(screen.getByRole('button', { name: '일시정지' }))
    expect(spoken()[12].end).toBe('cancelled')
    await advanceSeconds(30)
    expect(texts()).toHaveLength(13)
    await user.click(screen.getByRole('button', { name: '계속' }))
    expect(texts()).toHaveLength(14)
    expect(texts()[13]).toBe('시각')
    expect(played('tick')).toBe(0)
  })

  it('앱을 떠났다가 돌아와도 밀린 문장을 몰아서 말하지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(1)
    expect(texts()).toEqual(['시각'])
    await resumeAfter(50_000) // 51초: 느린 주기 1 의 시각(36~56초) 한가운데
    expect(texts()).toEqual(['시각', '시각'])
    await resumeAfter(24_000) // 75초: 청각(56~76초)이 1초 남음 → 아무 말도 하지 않음
    expect(texts()).toHaveLength(2)
    await resumeAfter(600_000) // 끝난 지 한참 뒤
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    await advanceSeconds(10)
    expect(texts()).toHaveLength(2)
    expect(played('bell')).toBe(0)
    expect(played('tick')).toBe(0)
  })

  it('그만하기와 화면 떠나기는 말을 바로 멈춰요', async () => {
    const user = fakeUser()
    const view = await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(37)
    await tap(user, 'ssild-stop')
    expect(spoken()[spoken().length - 1].end).toBe('cancelled')
    const count = texts().length
    await advanceSeconds(30)
    expect(texts()).toHaveLength(count)

    await tap(user, 'ssild-start')
    await advance(100)
    expect(spoken()[count]).toMatchObject({ text: '시각', end: 'speaking' })
    view.unmount()
    expect(spoken()[count].end).toBe('cancelled')
  })

  it('마무리 문장을 기다리는 동안 화면을 떠나면 읽지 않아요', async () => {
    const user = fakeUser()
    const view = await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(277)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    expect(texts()).toHaveLength(24)
    view.unmount()
    await advanceSeconds(10)
    expect(texts()).toHaveLength(24)
  })

  it('앱이 화면에서 사라지면(홈 버튼, 화면 꺼짐) 말하던 것을 멈춰요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(37)
    expect(spoken()[12].end).toBe('speaking')
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(spoken()[12].end).toBe('cancelled')
    visibility.mockRestore()
  })

  it('앱이 가려진 동안 타이머가 계속 돌아도 새로 말하지 않고 틱으로 알리며, 돌아오면 다시 말해요', async () => {
    const user = fakeUser()
    await open('/practice/ssild')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(1)
    expect(texts()).toEqual(['시각'])
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await advanceSeconds(7) // 8초: 청각(3초~), 촉각(6초~)을 가려진 채로 지나감
    expect(texts()).toEqual(['시각'])
    expect(played('tick')).toBe(2 + 3)
    visibility.mockRestore()
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(texts()).toEqual(['시각']) // 돌아왔다고 해서 지나간 단계를 다시 말하지는 않아요
    await advanceSeconds(2) // 10초: 다음 시각(9초~)
    expect(texts()).toEqual(['시각', '시각'])
    await advanceSeconds(3)
    expect(texts()).toEqual(['시각', '시각', '청각'])
    expect(played('tick')).toBe(5)
    expect(screen.queryByText('음성이 나오지 않아 소리와 진동으로 안내하고 있어요.')).not.toBeInTheDocument()
  })

  it('말하기에 실패하면 그 자리에서 틱으로 돌아가고, 두 번 연달아 실패하면 더는 시도하지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/ssild', 'fail')
    await user.click(screen.getByTestId('ssild-start'))
    await advance(100)
    expect(texts()).toHaveLength(1)
    expect(played('tick')).toBe(1) // 시각: 틱 1번
    await advanceSeconds(4) // 청각
    expect(texts()).toHaveLength(2)
    expect(played('tick')).toBe(3)
    await advanceSeconds(3) // 촉각: 이제는 말하려고 하지 않아요
    expect(texts()).toHaveLength(2)
    expect(played('tick')).toBe(6)
    expect(screen.getByText('음성이 나오지 않아 소리와 진동으로 안내하고 있어요.')).toBeInTheDocument()
    await advanceSeconds(275)
    expect(texts()).toHaveLength(2)
    expect(played('tick')).toBe(48)
    expect(played('bell')).toBe(1)
    expect(hapticBuzz).toHaveBeenCalledTimes(25) // 단계 24번 + 끝
  })

  it('느리게 시작하고 끝났다는 소식도 늦은 엔진이어도, 빠른 주기의 감각 이름을 모두 말하고 틱으로 돌아가지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/ssild', 'late')
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(37) // 빠른 주기 네 바퀴(36초)가 지나고 느린 주기의 첫 문장을 읽는 중
    const quick = ['시각', '청각', '촉각', '시각', '청각', '촉각', '시각', '청각', '촉각', '시각', '청각', '촉각']
    expect(texts().slice(0, 12)).toEqual(quick)
    // 끝났다는 소식이 3초보다 늦게 와서 다음 단계가 끊었지만, 모두 읽기 시작한 뒤였어요.
    expect(spoken().slice(0, 12).every((r) => r.end === 'cancelled')).toBe(true)
    expect(played('tick')).toBe(0)
    expect(screen.queryByText('음성이 나오지 않아 소리와 진동으로 안내하고 있어요.')).not.toBeInTheDocument()
    await advanceSeconds(19)
    expect(spoken()[12]).toMatchObject({ text: `느린 주기. 시각. ${SENSE_HINT.sight}.`, end: 'done' })
    expect(played('tick')).toBe(0)
    expect(screen.queryByText('음성이 나오지 않아 소리와 진동으로 안내하고 있어요.')).not.toBeInTheDocument()
  })

  it('끝났다는 소식을 보내지 않는 엔진이어도 주기는 그대로 흐르고, 두 단계 뒤부터는 틱으로 돌아가요', async () => {
    const user = fakeUser()
    await open('/practice/ssild', 'hang')
    await user.click(screen.getByTestId('ssild-start'))
    await advance(100)
    expect(spoken()).toMatchObject([{ text: '시각', end: 'speaking' }])
    await advanceSeconds(3) // 청각: 앞 문장이 아직도 끝나지 않았어요 (첫 번째 실패)
    expect(spoken()).toMatchObject([
      { text: '시각', end: 'cancelled' },
      { text: '청각', end: 'speaking' },
    ])
    expect(played('tick')).toBe(0)
    await advanceSeconds(3) // 촉각: 두 번째 실패. 이 단계부터 틱으로 알려요
    await advance(900) // 틱 세 번이 울릴 시간
    expect(texts()).toHaveLength(2)
    expect(spoken()[1].end).toBe('cancelled')
    expect(played('tick')).toBe(3)
    expect(screen.getByText('음성이 나오지 않아 소리와 진동으로 안내하고 있어요.')).toBeInTheDocument()
    expect(screen.getByTestId('ssild-phase')).toHaveTextContent('촉각')
    await advanceSeconds(3) // 다음 시각: 틱 1번
    expect(played('tick')).toBe(4)
    await advanceSeconds(272)
    expect(screen.getByTestId('ssild-finish')).toBeInTheDocument()
    expect(texts()).toHaveLength(2)
    expect(played('tick')).toBe(48 - 3)
    expect(played('bell')).toBe(1)
  })

  it.each([
    ['no-korean', '한국어 음성을 찾지 못해'],
    [null, '이 환경에서는 음성 안내를 쓸 수 없어'],
  ])('음성을 쓸 수 없으면(%s) 지금까지와 똑같이 틱으로 안내해요', async (mode, hint) => {
    const user = fakeUser()
    await open('/practice/ssild', mode)
    expect(screen.getByTestId('voice-hint')).toHaveTextContent(hint)
    expect(screen.queryByTestId('voice-toggle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ssild-voice-note')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(277)
    expect(texts()).toHaveLength(0)
    expect(played('tick')).toBe(48)
    expect(played('bell')).toBe(1)
  })

  it('시작 화면의 스위치로 켜고 끌 수 있어요', async () => {
    const user = fakeUser()
    localStorage.setItem(MODE_KEY, 'korean')
    renderAt('/practice/ssild')
    await act(async () => {})
    const toggle = screen.getByTestId('voice-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('ssild-voice-note')).not.toBeInTheDocument()
    await user.click(toggle)
    expect(getState().settings.voiceGuide).toBe(true)
    expect(screen.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('ssild-voice-note')).toBeInTheDocument()
    await user.click(screen.getByTestId('voice-toggle'))
    expect(getState().settings.voiceGuide).toBe(false)
    expect(screen.queryByTestId('ssild-voice-note')).not.toBeInTheDocument()
    expect(texts()).toHaveLength(0)
  })

  // 한 번에 한 문장만 읽는 것은 엔진이 보장해요(새 문장이 앞 문장을 끊음). 여기서는 훅이 문장을 두 번 넘기지 않는지 봅니다.
  it('StrictMode 에서도 단계마다 한 번씩 끝까지 읽어요', async () => {
    const user = fakeUser()
    await open('/practice/ssild', 'korean', true)
    await user.click(screen.getByTestId('ssild-start'))
    await advanceSeconds(7)
    expect(spoken().filter((r) => r.end === 'done').map((r) => r.text)).toEqual(['시각', '청각', '촉각'])
    // 개발 모드에서만 이펙트를 한 번 더 실행하면서 첫 문장을 곧바로 다시 말해요. 그 밖에 끊긴 문장은 없어요.
    const cancelled = spoken().filter((r) => r.end === 'cancelled')
    expect(cancelled.length).toBeLessThanOrEqual(1)
    if (cancelled.length === 1) expect(spoken()[0]).toBe(cancelled[0])
    expect(spoken().length).toBe(3 + cancelled.length)
    expect(played('tick')).toBe(0)
  })
})

/* ------------------------------ 소리 신호 훈련 ------------------------------ */

describe('소리 신호 훈련 음성 안내', () => {
  async function start(user: UserEvent): Promise<void> {
    await user.click(screen.getByRole('button', { name: /짧은 훈련/ }))
    await user.click(screen.getByTestId('cue-start'))
    for (let i = 0; i < 5 && !screen.queryByTestId('cue-stop'); i++) await act(async () => {})
  }

  it('신호가 끝난 뒤에 안내를 읽고, 신호만 울리는 구간에서는 처음 한 번만 말해요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    expect(screen.getByTestId('cue-voice-note')).toBeInTheDocument()
    await start(user)
    const startedAt = Date.now()
    expect(played('cue')).toBe(1)
    await advance(1900)
    expect(texts()).toHaveLength(0) // 신호 직후에는 조용히
    await advance(200)
    expect(texts()).toEqual([CUE_GUIDE_LINES[0]])
    for (let i = 1; i < CUE_GUIDE_LINES.length; i++) {
      await advance(i === 1 ? 7_000 : 9_000)
      expect(texts()[i]).toBe(CUE_GUIDE_LINES[i])
    }
    await advance(9_000) // 45초 남짓: 화면은 '그대로 머물러 보세요', 목소리는 3초 뒤에
    expect(screen.getByTestId('cue-line')).toHaveTextContent(CUE_PAUSE_TEXT)
    expect(texts()).toHaveLength(5)
    await advance(3_000)
    expect(texts()[5]).toBe(`${CUE_PAUSE_TEXT}.`)
    await advanceSeconds(28) // 76초 남짓: 신호만 울리는 구간
    expect(texts()[6]).toBe(CUE_UNGUIDED_VOICE)
    await advanceSeconds(270) // 끝까지
    expect(texts()).toHaveLength(7)
    expect(played('cue')).toBe(5)
    expect(spoken().every((r) => r.end === 'done')).toBe(true)

    // 어떤 문장도 신호와 겹치지 않았어요: 신호 1.2초 전부터 신호가 울린 뒤 1.2초까지는 조용해요.
    const t = buildCueTimeline('short')
    for (const r of spoken()) {
      const from = r.at - startedAt
      const to = from + estimateSpeechMs(r.text)
      for (const c of t.cueTimes) expect(to <= c - 1200 || from >= c + 1200).toBe(true)
    }
  })

  it('켜지 않았다면 아무 말도 하지 않아요', async () => {
    const user = fakeUser()
    localStorage.setItem(MODE_KEY, 'korean')
    renderAt('/practice/cue-training')
    await act(async () => {})
    expect(screen.queryByTestId('cue-voice-note')).not.toBeInTheDocument()
    // 헤더의 음성 안내 스위치는 '신호 들어보기'의 스피커 아이콘과 다른 아이콘을 써요. (꺼져 있어도 "신호 소리 꺼짐"으로 읽히지 않게)
    const toggle = screen.getByTestId('voice-toggle')
    expect(toggle).toHaveAttribute('aria-label', '음성 안내')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    const icon = (el: HTMLElement): string => el.querySelector('svg')?.innerHTML ?? ''
    expect(icon(toggle)).not.toBe('')
    expect(icon(toggle)).not.toBe(icon(screen.getByTestId('cue-play')))
    await start(user)
    await advanceSeconds(80)
    expect(texts()).toHaveLength(0)
    expect(played('cue')).toBe(1)
  })

  it('앱을 떠났다가 돌아오면 가장 최근 신호만 울리고, 늦은 문장은 읽지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    await start(user)
    await advanceSeconds(3)
    expect(texts()).toHaveLength(1)
    await resumeAfter(14_000) // 17초: 둘째 문장(9~18초)의 끝 무렵
    expect(texts()).toHaveLength(1)
    expect(spoken()[0].end).toBe('cancelled') // 떠나기 전에 읽던 문장도 이어 읽지 않아요
    await advanceSeconds(2) // 19초: 셋째 문장은 제때 읽어요
    expect(texts()[1]).toBe(CUE_GUIDE_LINES[2])
    await resumeAfter(111_000) // 130초: 신호만 울리는 구간. 120초 신호를 지금 울림
    expect(played('cue')).toBe(2)
    await advanceSeconds(20)
    expect(texts()).toHaveLength(2)
  })

  it('돌아오자마자 놓친 신호가 울렸다면, 제때인 문장이라도 신호 위에 겹쳐 읽지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    // 전체 훈련: 둘째 안내 블록이 75초에 신호와 함께 시작하고, 그 첫 문장은 77초에 읽어요.
    await user.click(screen.getByRole('button', { name: /전체 훈련/ }))
    await user.click(screen.getByTestId('cue-start'))
    for (let i = 0; i < 5 && !screen.queryByTestId('cue-stop'); i++) await act(async () => {})
    await advanceSeconds(70)
    expect(texts()).toHaveLength(6)
    expect(played('cue')).toBe(1)
    await resumeAfter(7_500) // 77.5초: 75초의 신호를 지금 울림. 첫 문장은 0.5초밖에 늦지 않았지만 건너뜁니다
    expect(played('cue')).toBe(2)
    await advanceSeconds(5)
    expect(texts()).toHaveLength(6)
    await advanceSeconds(2) // 84초 남짓: 둘째 문장부터는 제때 읽어요
    expect(texts()[6]).toBe(CUE_GUIDE_LINES[1])
  })

  it('신호가 울릴 때 말하고 있었다면 말을 끊어요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    await start(user)
    await advanceSeconds(36)
    await advance(500) // 다섯째 문장을 읽는 중
    expect(spoken()[4].end).toBe('speaking')
    // 화면이 가려진 적 없이 시계만 건너뛴 것처럼 만들어, 문장을 읽는 도중에 신호 시각(120초)이 오게 합니다.
    await act(async () => {
      vi.setSystemTime(Date.now() + 84_000)
    })
    await advance(300)
    expect(played('cue')).toBe(2)
    expect(spoken()[4].end).toBe('cancelled')
    expect(texts()).toHaveLength(5)
  })

  it('앱이 가려진 동안에는 안내 문장을 읽지 않아요 (신호는 지금까지처럼 울려요)', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    await start(user)
    await advanceSeconds(3)
    expect(texts()).toHaveLength(1)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(spoken()[0].end).toBe('cancelled')
    await advanceSeconds(120) // 123초: 그사이 문장 다섯 개와 120초의 신호가 지나감
    expect(texts()).toHaveLength(1)
    expect(played('cue')).toBe(2)
    visibility.mockRestore()
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await advanceSeconds(10)
    expect(texts()).toHaveLength(1)
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
  })

  it('그만하기는 말을 멈춰요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training')
    await start(user)
    await advance(2_500)
    expect(spoken()[0].end).toBe('speaking')
    await user.click(screen.getByTestId('cue-stop'))
    expect(spoken()[0].end).toBe('cancelled')
    await advanceSeconds(60)
    expect(texts()).toHaveLength(1)
  })

  it('말하기에 실패해도 훈련은 그대로 이어지고, 두 번 실패한 뒤로는 시도하지 않아요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training', 'fail')
    await start(user)
    await advanceSeconds(10)
    expect(texts()).toHaveLength(2)
    expect(screen.getByTestId('voice-hint')).toHaveTextContent('음성이 나오지 않아')
    await advanceSeconds(340)
    expect(texts()).toHaveLength(2)
    expect(played('cue')).toBe(5)
    expect(screen.getByTestId('cue-complete')).toBeInTheDocument()
  })

  it('끝났다는 소식을 보내지 않는 엔진이어도 신호는 제때 울리고, 신호가 울릴 때는 말을 끊어 둬요', async () => {
    const user = fakeUser()
    await open('/practice/cue-training', 'hang')
    await start(user)
    const t = buildCueTimeline('short')
    let cues = 1
    for (let s = 0; s < 350; s++) {
      await advance(1000)
      if (played('cue') > cues) {
        cues = played('cue')
        expect(spoken().every((r) => r.end !== 'speaking')).toBe(true)
      }
    }
    expect(played('cue')).toBe(t.cueTimes.length)
    expect(screen.getByTestId('cue-complete')).toBeInTheDocument()
    expect(spoken().every((r) => r.end !== 'speaking')).toBe(true)
  })

  it.each([
    ['no-korean', '한국어 음성을 찾지 못해'],
    [null, '이 환경에서는 음성 안내를 쓸 수 없어'],
  ])('음성을 쓸 수 없으면(%s) 까닭을 알려 주고, 훈련은 지금까지와 똑같아요', async (mode, hint) => {
    const user = fakeUser()
    await open('/practice/cue-training', mode)
    expect(screen.getByTestId('voice-hint')).toHaveTextContent(hint)
    expect(screen.queryByTestId('voice-toggle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('cue-voice-note')).not.toBeInTheDocument()
    await start(user)
    await advanceSeconds(80)
    expect(texts()).toHaveLength(0)
    expect(played('cue')).toBe(1)
  })
})

/* ------------------------------ MILD ------------------------------ */

describe('MILD 음성 안내', () => {
  /** 화면 글자와 읽는 문장을 비교할 수 있게 문장부호와 공백을 뺍니다. */
  const plain = (text: string): string => text.replace(/[\s.,?!“”‘’'"]/g, '')

  it('단계에 들어설 때마다 화면에 있는 안내 문장을 읽어요', async () => {
    const user = fakeUser()
    await open('/practice/mild?from=wbtb')
    for (let step = 0; step < 5; step++) {
      if (step > 0) await tap(user, 'mild-next')
      await advance(500)
      const line = mildVoiceLine(step, 'wbtb', MILD_PHRASE)
      expect(texts()[step]).toBe(line)
      // 읽는 문장은 모두 화면에 보이는 글이에요.
      const shown = plain(screen.getByTestId('mild-screen').textContent ?? '')
      for (const sentence of line.split(/(?<=[.?])\s+/)) expect(shown).toContain(plain(sentence))
    }
    await tap(user, 'mild-done')
    expect(spoken()[4].end).toBe('cancelled')
    expect(texts()).toHaveLength(5)
  })

  it('켜지 않았다면 아무 말도 하지 않아요', async () => {
    const user = fakeUser()
    localStorage.setItem(MODE_KEY, 'korean')
    renderAt('/practice/mild')
    await act(async () => {})
    expect(screen.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    await advance(1_000)
    await tap(user, 'mild-next')
    await advance(1_000)
    expect(texts()).toHaveLength(0)
  })

  it('연달아 넘기면 마지막 단계만 읽고, 문구를 고치는 동안에는 조용해요', async () => {
    const user = fakeUser()
    await open('/practice/mild')
    await tap(user, 'mild-next') // 450ms 뒤에 누름: 첫 단계는 읽기 시작한 뒤
    await advance(360)
    await user.click(screen.getByTestId('mild-next')) // 400ms 가 지나기 전에 다음으로
    expect(texts()).toHaveLength(1)
    expect(spoken()[0].end).toBe('cancelled')
    await advance(500)
    expect(texts()).toHaveLength(2)
    expect(texts()[1]).toContain(MILD_PHRASE)

    await user.click(screen.getByRole('button', { name: '문구 바꾸기' }))
    expect(spoken()[1].end).toBe('cancelled')
    await user.type(screen.getByLabelText('나만의 다짐'), '꿈속에서 나는 깨어 있어')
    await advance(2_000)
    expect(texts()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: '저장' }))
    await advance(500)
    expect(texts()[2]).toBe('이 문장을 마음속으로 천천히, 진심을 담아 되뇌어 보세요. 꿈속에서 나는 깨어 있어')

    // 되뇌었어요 버튼은 말을 끊지 않아요.
    await user.click(screen.getByTestId('mild-rep'))
    expect(spoken()[2].end).toBe('speaking')
  })

  it('앱을 떠났다가 돌아오면 읽던 문장을 이어 읽지도, 다시 읽지도 않아요', async () => {
    fakeUser()
    await open('/practice/mild')
    await advance(1_000)
    expect(spoken()[0].end).toBe('speaking')
    await resumeAfter(120_000)
    expect(spoken()[0].end).toBe('cancelled')
    await advance(5_000)
    expect(texts()).toHaveLength(1)
  })

  it('헤더의 스위치를 끄면 바로 조용해지고, 다시 켜면 지금 단계의 안내를 읽어요', async () => {
    const user = fakeUser()
    await open('/practice/mild')
    await advance(500)
    expect(spoken()[0].end).toBe('speaking')
    await user.click(screen.getByTestId('voice-toggle'))
    expect(getState().settings.voiceGuide).toBe(false)
    expect(spoken()[0].end).toBe('cancelled')
    await tap(user, 'mild-next')
    await advance(1000)
    expect(texts()).toHaveLength(1)
    await user.click(screen.getByTestId('voice-toggle'))
    await advance(500)
    expect(texts()).toEqual([mildVoiceLine(0, 'none', MILD_PHRASE), mildVoiceLine(1, 'none', MILD_PHRASE)])
  })

  it('화면을 떠나면 말을 멈춰요', async () => {
    fakeUser()
    const view = await open('/practice/mild')
    await advance(500)
    expect(spoken()[0].end).toBe('speaking')
    view.unmount()
    expect(spoken()[0].end).toBe('cancelled')
  })

  it('StrictMode 에서도 한 단계에 한 번만 읽어요', async () => {
    const user = fakeUser()
    await open('/practice/mild', 'korean', true)
    await advance(500)
    expect(texts()).toHaveLength(1)
    await tap(user, 'mild-next')
    await advance(500)
    expect(texts()).toHaveLength(2)
    // 첫 단계의 문장은 다음 단계로 넘어가며 끊었고, 지금은 둘째 단계의 문장만 읽고 있어요.
    expect(spoken().map((r) => r.end)).toEqual(['cancelled', 'speaking'])
  })

  it('말하기에 두 번 실패하면 그 뒤 단계에서는 시도하지 않고, 화면으로 안내한다고 알려요', async () => {
    const user = fakeUser()
    await open('/practice/mild', 'fail')
    await advance(500)
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    await tap(user, 'mild-next')
    await advance(500)
    await tap(user, 'mild-next')
    await advance(500)
    await tap(user, 'mild-next')
    await advance(500)
    expect(texts()).toHaveLength(2)
    expect(screen.getByTestId('mild-step-imagine')).toBeInTheDocument()
    expect(screen.getByTestId('voice-hint')).toHaveTextContent('음성이 나오지 않아')
  })

  it('끝났다는 소식을 보내지 않는 엔진이면 두 단계 뒤에 물러나고, 스위치를 껐다 켜면 다시 시도해요', async () => {
    const user = fakeUser()
    await open('/practice/mild', 'hang')
    await advanceSeconds(30) // 첫 단계: 기다리다 엔진을 멈추고 실패로 봄
    expect(spoken()).toMatchObject([{ end: 'cancelled' }])
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    await tap(user, 'mild-next')
    await advanceSeconds(30) // 둘째 단계도 마찬가지
    expect(spoken()).toMatchObject([{ end: 'cancelled' }, { end: 'cancelled' }])
    expect(screen.getByTestId('voice-hint')).toHaveTextContent('음성이 나오지 않아')
    await tap(user, 'mild-next')
    await advanceSeconds(5)
    expect(texts()).toHaveLength(2)

    await user.click(screen.getByTestId('voice-toggle'))
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    localStorage.setItem(MODE_KEY, 'korean')
    await user.click(screen.getByTestId('voice-toggle'))
    await advance(500)
    expect(spoken()[2]).toMatchObject({ text: mildVoiceLine(2, 'none', MILD_PHRASE), end: 'speaking' })
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
  })

  it.each([
    ['no-korean', '한국어 음성을 찾지 못해'],
    [null, '이 환경에서는 음성 안내를 쓸 수 없어'],
  ])('음성을 쓸 수 없으면(%s) 첫 단계에서 까닭을 알려 주고 조용히 진행해요', async (mode, hint) => {
    const user = fakeUser()
    await open('/practice/mild', mode)
    expect(screen.getByTestId('voice-hint')).toHaveTextContent(hint)
    expect(screen.queryByTestId('voice-toggle')).not.toBeInTheDocument()
    await tap(user, 'mild-next')
    await advance(1_000)
    expect(screen.queryByTestId('voice-hint')).not.toBeInTheDocument()
    expect(texts()).toHaveLength(0)
  })
})
