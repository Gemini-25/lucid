/**
 * 눈 감고 듣는 음성 안내.
 * 쓸 수 없는 환경이거나 말하기에 실패하면 조용히 물러나고, 화면들은 지금까지의 신호(틱·진동·글자)로 이어 갑니다.
 * 문장은 줄을 세우지 않습니다. 새 문장은 말하던 문장을 끊고, 한 번에 한 문장만 말해요.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onAppResume } from '../../lib/platform'
import { useStore } from '../../lib/store'
import {
  estimateSpeechMs,
  peekTtsStatus,
  speak,
  stopSpeaking,
  ttsStatus,
  type SpeakOutcome,
  type TtsStatus,
} from '../../lib/tts'

/** checking: 확인 중 · ready: 한국어 음성 있음 · no-korean: 엔진은 있지만 한국어 음성이 없음 · unsupported: 쓸 수 없는 환경 */
export type VoiceDevice = 'checking' | 'ready' | 'no-korean' | 'unsupported'
/** off: 설정이 꺼져 있음 · failed: 연달아 실패해서 이 화면에서는 더 말하지 않음 */
export type VoiceState = 'off' | VoiceDevice | 'failed'
/**
 * done: 끝까지 말함 · cut: 우리가 끊음 · off: 음성 안내를 쓰지 않음
 * failed: 말하지 못했거나 중간에 끊김 (앱이 가려져 있어서 말하지 않은 것도 포함). 부른 쪽은 지금까지의 신호로 이어 가면 됩니다.
 */
export type SayResult = 'done' | 'cut' | 'failed' | 'off'

export interface VoiceGuide {
  state: VoiceState
  /** 지금 음성으로 안내하고 있는지 (설정이 켜져 있고, 한국어 음성이 있고, 실패로 물러나지 않았을 때) */
  active: boolean
  /** 한국어 음성이 있어서 켜고 끌 수 있는지 */
  usable: boolean
  /** 말하던 것을 끊고 이 문장을 말합니다. delayMs 를 주면 그만큼 기다렸다가 말해요. */
  say: (text: string, opts?: { delayMs?: number }) => Promise<SayResult>
  /** 말하던 것과 말하려고 기다리던 것을 모두 멈춥니다. */
  stop: () => void
}

/** 연달아 이만큼 실패하면 이 화면에서는 더 말하지 않습니다 (설정을 껐다 켜면 다시 시도해요) */
const MAX_STRIKES = 2
/** 어림한 시간의 1.5배에 이만큼을 더 기다려도 끝나지 않으면, 엔진을 멈추고 실패로 봅니다 */
const WATCHDOG_EXTRA_MS = 4_000
/** 문장을 끊을 때, 어림한 시간보다 이만큼(긴 문장은 어림값의 절반) 넘게 끝났다는 소식이 없었다면 실패로 셉니다 */
const OVERDUE_MIN_MS = 1_500

/** 앱이 화면에서 가려져 있는지 (홈 버튼, 다른 앱, 화면 꺼짐) */
function appHidden(): boolean {
  return document.visibilityState === 'hidden'
}

function toDevice(status: TtsStatus | null): VoiceDevice {
  if (status === null) return 'checking'
  if (!status.available) return 'unsupported'
  return status.korean ? 'ready' : 'no-korean'
}

/** 이 기기에서 한국어 음성을 쓸 수 있는지. 휴대폰의 음성 설정에 다녀왔을 수 있으니 앱으로 돌아올 때마다 다시 확인합니다. */
export function useVoiceDevice(): VoiceDevice {
  const [device, setDevice] = useState<VoiceDevice>(() => toDevice(peekTtsStatus()))
  useEffect(() => {
    let cancelled = false
    let seq = 0
    const load = (): void => {
      const mine = ++seq
      void ttsStatus().then((status) => {
        if (!cancelled && mine === seq) setDevice(toDevice(status))
      })
    }
    load()
    const off = onAppResume(load)
    return () => {
      cancelled = true
      off()
    }
  }, [])
  return device
}

interface Line {
  /** 엔진에 넘긴 시각. 아직 기다리는 중이면 null */
  startedAt: number | null
  /** 넘긴 뒤 이만큼 지나도록 끝났다는 소식이 없으면 "늦은" 것 */
  overdueMs: number
  /** 기다리는 중에는 시작 타이머, 말하는 중에는 감시 타이머 */
  timer: number
  resolve: (result: SayResult) => void
}

export function useVoiceGuide(): VoiceGuide {
  const enabled = useStore().settings.voiceGuide
  const device = useVoiceDevice()
  const [failed, setFailed] = useState(false)
  /** failed 와 같은 값. 화면이 다시 그려지기 전에도 바로 알 수 있게 따로 둡니다. */
  const failedRef = useRef(false)
  const strikes = useRef(0)
  /** 지금 말하고 있거나, 말하려고 기다리는 문장 */
  const line = useRef<Line | null>(null)

  const strike = useCallback((): void => {
    strikes.current++
    if (strikes.current < MAX_STRIKES || failedRef.current) return
    failedRef.current = true
    setFailed(true)
  }, [])

  /**
   * 말하던 것을 끊습니다. 끊긴 say() 는 엔진의 대답을 기다리지 않고 바로 'cut' 으로 끝나요.
   * judge: 끝났어야 할 문장이 아직도 끝나지 않았다면(끝났다는 소식을 보내지 않는 엔진) 실패로 셀지
   */
  const cut = useCallback(
    (judge: boolean): void => {
      const cur = line.current
      if (cur === null) return
      line.current = null
      window.clearTimeout(cur.timer)
      if (cur.startedAt !== null) {
        if (judge && Date.now() - cur.startedAt > cur.overdueMs) strike()
        stopSpeaking()
      }
      cur.resolve('cut')
    },
    [strike],
  )

  const stop = useCallback((): void => cut(true), [cut])

  const active = enabled && device === 'ready' && !failed

  const say = useCallback(
    (text: string, opts: { delayMs?: number } = {}): Promise<SayResult> => {
      stop()
      if (!active || !text.trim()) return Promise.resolve<SayResult>('off')
      // 방금 끊은 문장으로 실패 한도를 넘겼다면, 이 문장부터는 말하지 않고 바로 실패로 답합니다.
      if (failedRef.current) return Promise.resolve<SayResult>('failed')
      // 앱이 가려져 있는 동안에는 새로 말을 시작하지 않습니다. (타이머가 얼마 동안 계속 돌 수 있어요)
      // 엔진 탓이 아니므로 실패 횟수에는 넣지 않아요.
      if (appHidden()) return Promise.resolve<SayResult>('failed')
      return new Promise<SayResult>((resolve) => {
        const cur: Line = { startedAt: null, overdueMs: 0, timer: 0, resolve }
        line.current = cur
        const begin = (): void => {
          const estimate = estimateSpeechMs(text)
          cur.startedAt = Date.now()
          cur.overdueMs = estimate + Math.max(OVERDUE_MIN_MS, estimate / 2)
          const finish = (outcome: SpeakOutcome): void => {
            if (line.current !== cur) return // 그사이 우리가 끊었습니다. (이미 'cut' 으로 끝남)
            line.current = null
            window.clearTimeout(cur.timer)
            if (outcome === 'done') {
              strikes.current = 0
              resolve('done')
            } else if (outcome === 'cancelled') {
              // 앱이 가려지는 등 우리 쪽 사정으로 끊긴 것이라 실패로 세지 않습니다.
              resolve('cut')
            } else {
              strike()
              resolve('failed')
            }
          }
          cur.timer = window.setTimeout(() => {
            stopSpeaking()
            finish('failed')
          }, estimate * 1.5 + WATCHDOG_EXTRA_MS)
          speak(text).then(finish, () => finish('failed'))
        }
        const delay = opts.delayMs ?? 0
        if (delay > 0) cur.timer = window.setTimeout(begin, delay)
        else begin()
      })
    },
    [active, stop, strike],
  )

  // 설정을 끄면 실패 기록도 지웁니다. 다시 켜는 것은 "한 번 더 해 보자"는 뜻이니까요.
  if (!enabled && failed) setFailed(false)
  useEffect(() => {
    if (enabled) return
    strikes.current = 0
    failedRef.current = false
  }, [enabled])

  // 스위치를 끄거나 음성을 쓸 수 없게 되면 바로 조용해집니다. (이렇게 끊긴 문장은 실패로 세지 않아요)
  useEffect(() => {
    if (!active) cut(false)
  }, [active, cut])

  // 앱이 가려지면(홈 버튼, 화면 꺼짐) 말을 멈추고, 돌아왔을 때 남아 있는 문장이 있어도 버립니다.
  // 화면을 떠날 때도 마찬가지예요. 이렇게 끊긴 문장은 실패로 세지 않습니다.
  useEffect(() => {
    const quiet = (): void => cut(false)
    document.addEventListener('visibilitychange', quiet)
    return () => {
      document.removeEventListener('visibilitychange', quiet)
      quiet()
    }
  }, [cut])

  const state: VoiceState = !enabled ? 'off' : failed ? 'failed' : device
  return useMemo(
    () => ({ state, active, usable: device === 'ready', say, stop }),
    [state, active, device, say, stop],
  )
}
