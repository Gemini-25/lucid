/**
 * 음성 안내(TTS). 눈을 감고 하는 세션의 안내 문장을 한국어로 읽어 줍니다.
 *  - 안드로이드: LucidNativePlugin 의 tts* (휴대폰에 설치된 TTS 엔진). 안드로이드 WebView 에는 speechSynthesis 가 없습니다.
 *  - 브라우저(개발·테스트): 소리는 내지 않고, localStorage 'lucid.test.speech' 로 고르는 가짜 엔진만 있습니다.
 *      'korean' | 'no-korean' | 'fail' | 'hang' | 'late' (값이 없으면 "쓸 수 없는 환경")
 *      hang: 읽기 시작하지도, 끝났다고 알리지도 않는 엔진 · late: 조금 늦게 읽기 시작하고, 끝났다는 소식도 늦게 보내는 엔진
 *      가짜 엔진이 읽은 문장은 window.__lucidSpeech 에 남습니다. (notifications.ts 의 lucid.test.notifPermission 과 같은 방식)
 * 모든 함수는 예외를 던지지 않습니다. 읽지 못했으면('failed') 부른 쪽이 지금까지의 안내(틱·진동·글자)로 이어 가야 합니다.
 */
import { isNative, LucidNative } from './platform'

export interface TtsStatus {
  /** TTS 엔진에 연결됨 */
  available: boolean
  /** 기기 안에 설치된 한국어 음성으로 바로 읽을 수 있음 */
  korean: boolean
}

/** done: 끝까지 읽음 · cancelled: 우리 쪽에서 끊음(새 문장, 멈춤, 앱이 가려짐) · failed: 읽지 못했거나 읽다가 끊김 */
export type SpeakOutcome = 'done' | 'cancelled' | 'failed'

/** 가짜 엔진이 남기는 기록 */
export interface SpeechRecord {
  text: string
  /** 엔진에 넘긴 시각 (Date.now()). 'late' 엔진은 이보다 조금 늦게 읽기 시작해요. */
  at: number
  end: 'speaking' | SpeakOutcome
}

type FakeMode = 'korean' | 'no-korean' | 'fail' | 'hang' | 'late'
type TtsWindow = Window & { __lucidSpeech?: SpeechRecord[]; __lucidSpeechSettingsOpened?: number }

const FAKE_KEY = 'lucid.test.speech'
const RECORD_MAX = 200
const NONE: TtsStatus = { available: false, korean: false }
/** 'late' 가짜 엔진이 읽기 시작하기까지 걸리는 시간(ms) */
export const FAKE_LATE_START_MS = 1_000
/** 'late' 가짜 엔진이 다 읽은 뒤 끝났다는 소식을 보내기까지 더 걸리는 시간(ms) */
export const FAKE_LATE_REPORT_MS = 2_000

/** 네이티브가 알려 주는 "끝까지 읽지 못한 까닭" 중, 우리 쪽에서 끊은 것. 나머지는 모두 실패로 봅니다. */
const CANCEL_REASONS: ReadonlySet<string> = new Set(['superseded', 'stopped', 'background', 'destroyed'])

/** 안드로이드에서 마지막으로 확인한 상태 */
let lastNativeStatus: TtsStatus | null = null
/** 가짜 엔진이 지금 읽고 있는 문장을 끊는 함수 */
let cancelFake: (() => void) | null = null
/** 안드로이드: 읽기 시작했다는 소식('ttsStart')을 기다리는 speak() 들 (토큰 → onStart) */
const startWaiters = new Map<string, () => void>()
let startListenerAdded = false
let tokenSeq = 0

/** 부른 쪽의 콜백이 예외를 던져도 여기서 멈추지 않게 합니다. */
function callQuietly(cb: (() => void) | undefined): void {
  try {
    cb?.()
  } catch {
    // 무시
  }
}

/**
 * 한 문장을 읽는 데 걸릴 시간의 어림값(ms). 실제 엔진에서 잰 값이 아니라 어림해 둔 값이에요.
 * 한글 한 음절 250ms, 그 밖의 글자·숫자 120ms, 문장 중간의 쉼마다 350ms, 시작 지연 300ms.
 */
export function estimateSpeechMs(text: string): number {
  const hangul = (text.match(/[가-힣]/g) ?? []).length
  const other = (text.match(/[\p{L}\p{N}]/gu) ?? []).length - hangul
  const breaks = (text.replace(/[\s.?!…]+$/, '').match(/[,.?!…]/g) ?? []).length
  return hangul * 250 + other * 120 + breaks * 350 + 300
}

/* ------------------------------ 가짜 엔진 (브라우저) ------------------------------ */

function fakeMode(): FakeMode | null {
  try {
    const v = window.localStorage.getItem(FAKE_KEY)
    if (v === 'korean' || v === 'no-korean' || v === 'fail' || v === 'hang' || v === 'late') return v
  } catch {
    // 무시
  }
  return null
}

function fakeStatus(): TtsStatus {
  const mode = fakeMode()
  return mode === null ? NONE : { available: true, korean: mode !== 'no-korean' }
}

function fakeRecord(text: string): SpeechRecord {
  const rec: SpeechRecord = { text, at: Date.now(), end: 'speaking' }
  try {
    const w = window as TtsWindow
    if (!w.__lucidSpeech) w.__lucidSpeech = []
    w.__lucidSpeech.push(rec)
    if (w.__lucidSpeech.length > RECORD_MAX) w.__lucidSpeech.shift()
  } catch {
    // 무시
  }
  return rec
}

function speakFake(text: string, onStart?: () => void): Promise<SpeakOutcome> {
  // 실제 엔진과 마찬가지로, 새 문장은 읽던 문장을 끊습니다.
  cancelFake?.()
  const mode = fakeMode()
  if (mode === null || mode === 'no-korean') return Promise.resolve('failed')
  const rec = fakeRecord(text)
  if (mode === 'fail') {
    rec.end = 'failed'
    return Promise.resolve('failed')
  }
  return new Promise<SpeakOutcome>((resolve) => {
    const timers: number[] = []
    const settle = (outcome: SpeakOutcome): void => {
      if (rec.end !== 'speaking') return
      rec.end = outcome
      for (const timer of timers) window.clearTimeout(timer)
      if (cancelFake === cancel) cancelFake = null
      resolve(outcome)
    }
    const cancel = (): void => settle('cancelled')
    cancelFake = cancel
    const start = (): void => {
      if (rec.end === 'speaking') callQuietly(onStart)
    }
    const estimate = estimateSpeechMs(text)
    if (mode === 'korean') {
      start()
      timers.push(window.setTimeout(() => settle('done'), estimate))
    } else if (mode === 'late') {
      timers.push(window.setTimeout(start, FAKE_LATE_START_MS))
      timers.push(window.setTimeout(() => settle('done'), FAKE_LATE_START_MS + estimate + FAKE_LATE_REPORT_MS))
    }
    // 'hang' 은 읽기 시작하지도, 끝났다는 소식을 보내지도 않는 엔진을 흉내 냅니다.
  })
}

/* ------------------------------ 공개 함수 ------------------------------ */

/** 기다리지 않고 바로 알 수 있는 상태. 안드로이드에서 아직 한 번도 확인하지 않았다면 null */
export function peekTtsStatus(): TtsStatus | null {
  return isNative ? lastNativeStatus : fakeStatus()
}

/** 음성 안내를 쓸 수 있는지 확인합니다. */
export async function ttsStatus(): Promise<TtsStatus> {
  if (!isNative) return fakeStatus()
  let status = NONE
  try {
    const s = await LucidNative.ttsStatus()
    const available = s?.available === true
    status = { available, korean: available && s.korean === true }
  } catch {
    // 예전 APK(메서드 없음)·브리지 오류: 쓸 수 없는 것으로 봅니다.
  }
  lastNativeStatus = status
  return status
}

/** 안드로이드: 플러그인이 보내는 "읽기 시작했어요" 소식을 한 번만 구독해 둡니다. 예전 APK 에서는 소식이 오지 않을 뿐이에요. */
function listenForStart(): void {
  if (startListenerAdded) return
  startListenerAdded = true
  try {
    Promise.resolve(
      LucidNative.addListener('ttsStart', (event) => {
        const token = event?.token
        if (typeof token !== 'string') return
        const cb = startWaiters.get(token)
        if (cb === undefined) return
        startWaiters.delete(token)
        callQuietly(cb)
      }),
    ).catch(() => {})
  } catch {
    // 브리지 오류: 시작 소식 없이 지금까지처럼 동작합니다.
  }
}

/**
 * 한 문장을 읽고, 어떻게 끝났는지 알려 줍니다. 먼저 읽던 문장은 끊깁니다(그 호출은 'cancelled').
 * onStart: 엔진이 이 문장을 실제로 읽기 시작했다고 알려 오면 한 번 불립니다. (예전 APK 등에서는 불리지 않을 수 있어요)
 */
export async function speak(text: string, opts: { onStart?: () => void } = {}): Promise<SpeakOutcome> {
  let token: string | null = null
  try {
    if (!text.trim()) return 'failed'
    if (!isNative) return await speakFake(text, opts.onStart)
    if (opts.onStart) {
      token = `t${++tokenSeq}`
      startWaiters.set(token, opts.onStart)
      listenForStart()
    }
    const r = await LucidNative.ttsSpeak(token === null ? { text } : { text, token })
    if (r?.completed === true) return 'done'
    return typeof r?.reason === 'string' && CANCEL_REASONS.has(r.reason) ? 'cancelled' : 'failed'
  } catch {
    return 'failed'
  } finally {
    if (token !== null) startWaiters.delete(token)
  }
}

/** 읽던 것을 멈춥니다. (그 문장을 읽던 speak() 는 'cancelled' 로 끝납니다) */
export function stopSpeaking(): void {
  try {
    if (isNative) void LucidNative.ttsStop().catch(() => {})
    else cancelFake?.()
  } catch {
    // 무시
  }
}

/** 휴대폰의 음성(TTS) 설정 화면을 엽니다. 열지 못했으면 false */
export async function openTtsSettings(): Promise<boolean> {
  try {
    if (isNative) return (await LucidNative.ttsOpenSettings())?.opened === true
    if (fakeMode() === null) return false
    const w = window as TtsWindow
    w.__lucidSpeechSettingsOpened = (w.__lucidSpeechSettingsOpened ?? 0) + 1
    return true
  } catch {
    return false
  }
}
