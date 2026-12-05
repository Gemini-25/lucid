/**
 * 음성 안내(TTS). 눈을 감고 하는 세션의 안내 문장을 한국어로 읽어 줍니다.
 *  - 안드로이드: LucidNativePlugin 의 tts* (휴대폰에 설치된 TTS 엔진). 안드로이드 WebView 에는 speechSynthesis 가 없습니다.
 *  - 브라우저(개발·테스트): 소리는 내지 않고, localStorage 'lucid.test.speech' 로 고르는 가짜 엔진만 있습니다.
 *      'korean' | 'no-korean' | 'fail' | 'hang' (값이 없으면 "쓸 수 없는 환경")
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
  /** 읽기 시작한 시각 (Date.now()) */
  at: number
  end: 'speaking' | SpeakOutcome
}

type FakeMode = 'korean' | 'no-korean' | 'fail' | 'hang'
type TtsWindow = Window & { __lucidSpeech?: SpeechRecord[]; __lucidSpeechSettingsOpened?: number }

const FAKE_KEY = 'lucid.test.speech'
const RECORD_MAX = 200
const NONE: TtsStatus = { available: false, korean: false }

/** 네이티브가 알려 주는 "끝까지 읽지 못한 까닭" 중, 우리 쪽에서 끊은 것. 나머지는 모두 실패로 봅니다. */
const CANCEL_REASONS: ReadonlySet<string> = new Set(['superseded', 'stopped', 'background', 'destroyed'])

/** 안드로이드에서 마지막으로 확인한 상태 */
let lastNativeStatus: TtsStatus | null = null
/** 가짜 엔진이 지금 읽고 있는 문장을 끊는 함수 */
let cancelFake: (() => void) | null = null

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
    if (v === 'korean' || v === 'no-korean' || v === 'fail' || v === 'hang') return v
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

function speakFake(text: string): Promise<SpeakOutcome> {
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
    let timer: number | null = null
    const settle = (outcome: SpeakOutcome): void => {
      if (rec.end !== 'speaking') return
      rec.end = outcome
      if (timer !== null) window.clearTimeout(timer)
      if (cancelFake === cancel) cancelFake = null
      resolve(outcome)
    }
    const cancel = (): void => settle('cancelled')
    cancelFake = cancel
    // 'hang' 은 끝났다는 소식을 끝내 보내지 않는 엔진을 흉내 냅니다.
    if (mode !== 'hang') timer = window.setTimeout(() => settle('done'), estimateSpeechMs(text))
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

/** 한 문장을 읽고, 어떻게 끝났는지 알려 줍니다. 먼저 읽던 문장은 끊깁니다(그 호출은 'cancelled'). */
export async function speak(text: string): Promise<SpeakOutcome> {
  try {
    if (!text.trim()) return 'failed'
    if (!isNative) return await speakFake(text)
    const r = await LucidNative.ttsSpeak({ text })
    if (r?.completed === true) return 'done'
    return typeof r?.reason === 'string' && CANCEL_REASONS.has(r.reason) ? 'cancelled' : 'failed'
  } catch {
    return 'failed'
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
