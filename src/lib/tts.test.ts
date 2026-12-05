import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FAKE_LATE_REPORT_MS,
  FAKE_LATE_START_MS,
  estimateSpeechMs,
  openTtsSettings,
  peekTtsStatus,
  speak,
  stopSpeaking,
  ttsStatus,
  type SpeakOutcome,
  type SpeechRecord,
} from './tts'

type TtsWindow = Window & { __lucidSpeech?: SpeechRecord[]; __lucidSpeechSettingsOpened?: number }

const MODE_KEY = 'lucid.test.speech'
const LINE = '감은 눈 뒤의 어둠을 그저 바라보세요.'

function records(): SpeechRecord[] {
  return (window as TtsWindow).__lucidSpeech ?? []
}

/** 약속이 어떻게 끝났는지(아직이면 null) 지켜봅니다. */
function watch(p: Promise<SpeakOutcome>): { outcome: SpeakOutcome | null } {
  const box: { outcome: SpeakOutcome | null } = { outcome: null }
  void p.then((o) => {
    box.outcome = o
  })
  return box
}

beforeEach(() => {
  localStorage.clear()
  ;(window as TtsWindow).__lucidSpeech = []
  ;(window as TtsWindow).__lucidSpeechSettingsOpened = 0
})

afterEach(() => {
  stopSpeaking()
  vi.useRealTimers()
})

describe('estimateSpeechMs', () => {
  it('한글 음절 수와 문장 중간의 쉼으로 어림해요', () => {
    expect(estimateSpeechMs('시각')).toBe(2 * 250 + 300)
    // 끝의 마침표는 쉼으로 세지 않아요.
    expect(estimateSpeechMs('시각.')).toBe(estimateSpeechMs('시각'))
    expect(estimateSpeechMs('느린 주기. 시각.')).toBe(6 * 250 + 350 + 300)
    expect(estimateSpeechMs('')).toBe(300)
  })

  it('한글이 아닌 글자와 숫자도 시간에 넣어요 (직접 적은 다짐 문구)', () => {
    expect(estimateSpeechMs('I am dreaming')).toBe(11 * 120 + 300)
    expect(estimateSpeechMs('꿈 2번')).toBe(2 * 250 + 120 + 300)
  })
})

describe('브라우저의 가짜 엔진', () => {
  it('값이 없으면 쓸 수 없는 환경이에요: 읽지 못하고, 기록도 남기지 않아요', async () => {
    expect(peekTtsStatus()).toEqual({ available: false, korean: false })
    expect(await ttsStatus()).toEqual({ available: false, korean: false })
    expect(await speak(LINE)).toBe('failed')
    expect(records()).toHaveLength(0)
    expect(await openTtsSettings()).toBe(false)
    expect((window as TtsWindow).__lucidSpeechSettingsOpened).toBe(0)
    expect(() => stopSpeaking()).not.toThrow()
  })

  it('알 수 없는 값은 없는 것으로 봐요', async () => {
    localStorage.setItem(MODE_KEY, 'english')
    expect(await ttsStatus()).toEqual({ available: false, korean: false })
  })

  it('no-korean: 엔진은 있지만 한국어 음성이 없어요. 음성 설정은 열 수 있어요', async () => {
    localStorage.setItem(MODE_KEY, 'no-korean')
    expect(peekTtsStatus()).toEqual({ available: true, korean: false })
    expect(await ttsStatus()).toEqual({ available: true, korean: false })
    expect(await speak(LINE)).toBe('failed')
    expect(records()).toHaveLength(0)
    expect(await openTtsSettings()).toBe(true)
    expect((window as TtsWindow).__lucidSpeechSettingsOpened).toBe(1)
  })

  it('korean: 어림한 시간만큼 걸려서 끝까지 읽고, { text, at, end } 를 남겨요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'korean')
    expect(await ttsStatus()).toEqual({ available: true, korean: true })
    const startedAt = Date.now()
    const result = watch(speak(LINE))
    expect(records()).toEqual([{ text: LINE, at: startedAt, end: 'speaking' }])
    await vi.advanceTimersByTimeAsync(estimateSpeechMs(LINE) - 1)
    expect(result.outcome).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(result.outcome).toBe('done')
    expect(records()).toEqual([{ text: LINE, at: startedAt, end: 'done' }])
  })

  it('새 문장은 읽던 문장을 끊어요 (줄을 세우지 않아요)', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'korean')
    const first = watch(speak(LINE))
    await vi.advanceTimersByTimeAsync(500)
    const second = watch(speak('시각'))
    await vi.advanceTimersByTimeAsync(0)
    expect(first.outcome).toBe('cancelled')
    expect(second.outcome).toBeNull()
    expect(records().map((r) => r.end)).toEqual(['cancelled', 'speaking'])
    expect(records()[1].at - records()[0].at).toBe(500)
    await vi.advanceTimersByTimeAsync(estimateSpeechMs('시각'))
    expect(second.outcome).toBe('done')
    // 끊긴 문장이 나중에 '끝까지 읽음'으로 바뀌지 않아요.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(records().map((r) => r.end)).toEqual(['cancelled', 'done'])
  })

  it('stopSpeaking 은 읽던 문장을 끊고, 읽는 것이 없으면 아무 일도 하지 않아요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'korean')
    stopSpeaking()
    const result = watch(speak(LINE))
    stopSpeaking()
    stopSpeaking()
    await vi.advanceTimersByTimeAsync(0)
    expect(result.outcome).toBe('cancelled')
    expect(records()).toHaveLength(1)
    expect(records()[0].end).toBe('cancelled')
  })

  it('fail: 곧바로 읽지 못한 것으로 끝나요', async () => {
    localStorage.setItem(MODE_KEY, 'fail')
    expect(await ttsStatus()).toEqual({ available: true, korean: true })
    expect(await speak(LINE)).toBe('failed')
    expect(records()).toHaveLength(1)
    expect(records()[0]).toMatchObject({ text: LINE, end: 'failed' })
  })

  it('hang: 끝났다는 소식이 끝내 오지 않아요. 끊어 주면 그때 끝나요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'hang')
    expect(await ttsStatus()).toEqual({ available: true, korean: true })
    const result = watch(speak(LINE))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(result.outcome).toBeNull()
    expect(records()[0].end).toBe('speaking')
    stopSpeaking()
    await vi.advanceTimersByTimeAsync(0)
    expect(result.outcome).toBe('cancelled')
    expect(records()[0].end).toBe('cancelled')
  })

  it('korean: 읽기 시작하면 onStart 를 한 번 불러요. hang·fail 은 시작하지 않아요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'korean')
    const onStart = vi.fn()
    const result = watch(speak(LINE, { onStart }))
    expect(onStart).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(estimateSpeechMs(LINE))
    expect(result.outcome).toBe('done')
    expect(onStart).toHaveBeenCalledTimes(1)

    for (const mode of ['hang', 'fail', 'no-korean']) {
      localStorage.setItem(MODE_KEY, mode)
      const never = vi.fn()
      void speak(LINE, { onStart: never })
      await vi.advanceTimersByTimeAsync(600_000)
      stopSpeaking()
      await vi.advanceTimersByTimeAsync(0)
      expect(never).not.toHaveBeenCalled()
    }
  })

  it('late: 조금 늦게 읽기 시작하고, 다 읽은 뒤에도 끝났다는 소식은 한참 늦게 와요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'late')
    expect(await ttsStatus()).toEqual({ available: true, korean: true })
    const startedAt = Date.now()
    const onStart = vi.fn()
    const result = watch(speak('시각', { onStart }))
    expect(records()).toEqual([{ text: '시각', at: startedAt, end: 'speaking' }])
    await vi.advanceTimersByTimeAsync(FAKE_LATE_START_MS - 1)
    expect(onStart).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onStart).toHaveBeenCalledTimes(1)
    const doneAt = FAKE_LATE_START_MS + estimateSpeechMs('시각') + FAKE_LATE_REPORT_MS
    // SSILD 의 빠른 주기(3초)보다 늦게 끝났다고 알려 오는 엔진이에요.
    expect(doneAt).toBeGreaterThan(3_000)
    await vi.advanceTimersByTimeAsync(doneAt - FAKE_LATE_START_MS - 1)
    expect(result.outcome).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(result.outcome).toBe('done')
    expect(records()[0].end).toBe('done')
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('late: 읽기 시작하기 전에 끊으면 onStart 를 부르지 않아요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'late')
    const onStart = vi.fn()
    const result = watch(speak(LINE, { onStart }))
    await vi.advanceTimersByTimeAsync(FAKE_LATE_START_MS - 1)
    stopSpeaking()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(result.outcome).toBe('cancelled')
    expect(onStart).not.toHaveBeenCalled()
    expect(records()[0].end).toBe('cancelled')
  })

  it('onStart 가 예외를 던져도 읽기는 그대로 끝나요', async () => {
    vi.useFakeTimers()
    localStorage.setItem(MODE_KEY, 'korean')
    const result = watch(
      speak('시각', {
        onStart: () => {
          throw new Error('boom')
        },
      }),
    )
    await vi.advanceTimersByTimeAsync(estimateSpeechMs('시각'))
    expect(result.outcome).toBe('done')
  })

  it('빈 문장은 읽지 않아요', async () => {
    localStorage.setItem(MODE_KEY, 'korean')
    expect(await speak('')).toBe('failed')
    expect(await speak('   ')).toBe('failed')
    expect(records()).toHaveLength(0)
  })

  it('기록은 가장 최근 200개만 남겨요', async () => {
    localStorage.setItem(MODE_KEY, 'fail')
    for (let i = 0; i < 205; i++) await speak(`문장 ${i}`)
    expect(records()).toHaveLength(200)
    expect(records()[0].text).toBe('문장 5')
  })
})

describe('안드로이드 (네이티브 플러그인)', () => {
  type StartListener = (event: { token?: unknown } | undefined) => void

  interface NativeMock {
    ttsStatus: ReturnType<typeof vi.fn>
    ttsSpeak: ReturnType<typeof vi.fn>
    ttsStop: ReturnType<typeof vi.fn>
    ttsOpenSettings: ReturnType<typeof vi.fn>
    addListener: ReturnType<typeof vi.fn>
    /** 플러그인이 notifyListeners('ttsStart', data) 를 보낸 것처럼 */
    emitStart: (data: { token?: unknown } | undefined) => void
  }

  function nativeMock(): NativeMock {
    const listeners: StartListener[] = []
    return {
      ttsStatus: vi.fn(async () => ({ available: true, korean: true })),
      ttsSpeak: vi.fn(async () => ({ completed: true })),
      ttsStop: vi.fn(async () => {}),
      ttsOpenSettings: vi.fn(async () => ({ opened: true })),
      addListener: vi.fn(async (event: string, cb: StartListener) => {
        if (event === 'ttsStart') listeners.push(cb)
        return { remove: vi.fn(async () => {}) }
      }),
      emitStart: (data) => {
        for (const cb of listeners) cb(data)
      },
    }
  }

  /** ttsSpeak 를 직접 끝낼 수 있게 매달아 둡니다. */
  function holdSpeak(native: NativeMock): Array<{ token?: string; answer: (r: unknown) => void }> {
    const calls: Array<{ token?: string; answer: (r: unknown) => void }> = []
    native.ttsSpeak.mockImplementation(
      (options: { text: string; token?: string }) =>
        new Promise((resolve) => {
          calls.push({ token: options.token, answer: resolve })
        }),
    )
    return calls
  }

  /** isNative=true 인 것처럼 꾸민 tts 모듈을 새로 불러옵니다. */
  async function loadNative(native: NativeMock): Promise<typeof import('./tts')> {
    vi.resetModules()
    vi.doMock('./platform', () => ({ isNative: true, LucidNative: native }))
    return import('./tts')
  }

  afterEach(() => {
    vi.doUnmock('./platform')
    vi.resetModules()
  })

  it('끝까지 읽었을 때만 done 이에요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(await tts.speak(LINE)).toBe('done')
    expect(native.ttsSpeak).toHaveBeenCalledWith({ text: LINE })
  })

  it('onStart 를 주면 토큰을 함께 넘기고, 그 토큰으로 읽기 시작했다는 소식(ttsStart)이 오면 한 번 불러요', async () => {
    const native = nativeMock()
    const calls = holdSpeak(native)
    const tts = await loadNative(native)
    const first = vi.fn()
    const second = vi.fn()
    const a = tts.speak('시각', { onStart: first })
    await Promise.resolve()
    expect(native.addListener).toHaveBeenCalledWith('ttsStart', expect.any(Function))
    expect(native.ttsSpeak).toHaveBeenLastCalledWith({ text: '시각', token: expect.any(String) })
    const tokenA = calls[0].token
    const b = tts.speak('청각', { onStart: second })
    await Promise.resolve()
    const tokenB = calls[1].token
    expect(tokenB).not.toBe(tokenA)
    // 리스너는 한 번만 붙여요.
    expect(native.addListener).toHaveBeenCalledTimes(1)

    native.emitStart({ token: tokenB })
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
    native.emitStart({ token: tokenB }) // 같은 소식이 또 와도 한 번만
    native.emitStart({ token: 'other' })
    native.emitStart({ token: 7 })
    native.emitStart(undefined)
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()

    calls[0].answer({ completed: false, reason: 'superseded' })
    expect(await a).toBe('cancelled')
    // 끝난 요청의 토큰으로 늦게 온 소식은 무시해요.
    native.emitStart({ token: tokenA })
    expect(first).not.toHaveBeenCalled()
    calls[1].answer({ completed: true })
    expect(await b).toBe('done')
  })

  it('onStart 를 주지 않으면 토큰도 리스너도 쓰지 않아요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(await tts.speak(LINE)).toBe('done')
    expect(native.ttsSpeak).toHaveBeenCalledWith({ text: LINE })
    expect(native.addListener).not.toHaveBeenCalled()
  })

  it('리스너를 붙이지 못해도(예전 APK) 읽기는 지금까지처럼 해요', async () => {
    const native = nativeMock()
    native.addListener.mockRejectedValue(new Error('not implemented'))
    const tts = await loadNative(native)
    expect(await tts.speak(LINE, { onStart: () => {} })).toBe('done')
    native.addListener.mockImplementation(() => {
      throw new Error('bridge')
    })
    const again = await loadNative(native)
    expect(await again.speak(LINE, { onStart: () => {} })).toBe('done')
  })

  it.each(['superseded', 'stopped', 'background', 'destroyed'])(
    '우리 쪽에서 끊은 것(%s)은 cancelled 예요',
    async (reason) => {
      const native = nativeMock()
      native.ttsSpeak.mockResolvedValue({ completed: false, reason })
      const tts = await loadNative(native)
      expect(await tts.speak(LINE)).toBe('cancelled')
    },
  )

  it.each(['no-engine', 'no-korean', 'engine', 'timeout', 'invalid', 'interrupted', 'error', 'error:-5', '처음 보는 까닭'])(
    '읽지 못한 것(%s)은 failed 예요',
    async (reason) => {
      const native = nativeMock()
      native.ttsSpeak.mockResolvedValue({ completed: false, reason })
      const tts = await loadNative(native)
      expect(await tts.speak(LINE)).toBe('failed')
    },
  )

  it('까닭이 없거나 대답이 이상해도 failed 예요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    native.ttsSpeak.mockResolvedValue({ completed: false })
    expect(await tts.speak(LINE)).toBe('failed')
    native.ttsSpeak.mockResolvedValue(undefined)
    expect(await tts.speak(LINE)).toBe('failed')
    native.ttsSpeak.mockResolvedValue({ completed: 'yes', reason: 7 })
    expect(await tts.speak(LINE)).toBe('failed')
  })

  it('네이티브 호출이 거절되면(예전 APK 에는 이 메서드가 없어요) failed 예요', async () => {
    const native = nativeMock()
    native.ttsSpeak.mockRejectedValue(new Error('"LucidNative.ttsSpeak()" is not implemented on android'))
    const tts = await loadNative(native)
    expect(await tts.speak(LINE)).toBe('failed')
    native.ttsSpeak.mockImplementation(() => {
      throw new Error('bridge')
    })
    expect(await tts.speak(LINE)).toBe('failed')
  })

  it('빈 문장은 네이티브에 넘기지 않아요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(await tts.speak('  ')).toBe('failed')
    expect(native.ttsSpeak).not.toHaveBeenCalled()
  })

  it('가짜 엔진 설정이 남아 있어도 안드로이드에서는 쓰지 않아요', async () => {
    localStorage.setItem(MODE_KEY, 'fail')
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(await tts.speak(LINE)).toBe('done')
    expect(await tts.ttsStatus()).toEqual({ available: true, korean: true })
    expect(records()).toHaveLength(0)
  })

  it('상태: 확인하기 전에는 알 수 없고(null), 확인한 뒤에는 마지막 값을 바로 알 수 있어요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(tts.peekTtsStatus()).toBeNull()
    expect(await tts.ttsStatus()).toEqual({ available: true, korean: true })
    expect(tts.peekTtsStatus()).toEqual({ available: true, korean: true })
    native.ttsStatus.mockResolvedValue({ available: true, korean: false })
    expect(await tts.ttsStatus()).toEqual({ available: true, korean: false })
    expect(tts.peekTtsStatus()).toEqual({ available: true, korean: false })
  })

  it('상태: 엔진이 없으면 한국어 음성도 없는 것으로 보고, 호출이 거절되면 쓸 수 없는 것으로 봐요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    native.ttsStatus.mockResolvedValue({ available: false, korean: true })
    expect(await tts.ttsStatus()).toEqual({ available: false, korean: false })
    native.ttsStatus.mockResolvedValue({ available: 1, korean: 'yes' })
    expect(await tts.ttsStatus()).toEqual({ available: false, korean: false })
    native.ttsStatus.mockRejectedValue(new Error('not implemented'))
    expect(await tts.ttsStatus()).toEqual({ available: false, korean: false })
    expect(tts.peekTtsStatus()).toEqual({ available: false, korean: false })
  })

  it('stopSpeaking 은 ttsStop 을 부르고, 그 호출이 실패해도 예외를 내지 않아요', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    tts.stopSpeaking()
    expect(native.ttsStop).toHaveBeenCalledTimes(1)
    native.ttsStop.mockRejectedValue(new Error('not implemented'))
    expect(() => tts.stopSpeaking()).not.toThrow()
    native.ttsStop.mockImplementation(() => {
      throw new Error('bridge')
    })
    expect(() => tts.stopSpeaking()).not.toThrow()
    await Promise.resolve()
  })

  it('음성 설정 열기: 열렸을 때만 true', async () => {
    const native = nativeMock()
    const tts = await loadNative(native)
    expect(await tts.openTtsSettings()).toBe(true)
    native.ttsOpenSettings.mockResolvedValue({ opened: false })
    expect(await tts.openTtsSettings()).toBe(false)
    native.ttsOpenSettings.mockRejectedValue(new Error('not implemented'))
    expect(await tts.openTtsSettings()).toBe(false)
    expect((window as TtsWindow).__lucidSpeechSettingsOpened).toBe(0)
  })
})
