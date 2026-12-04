/**
 * 훈련 화면들이 함께 쓰는 훅과 완료 처리.
 * (컴포넌트가 아닌 것만 둡니다. 화면 조각은 parts.tsx 에 있어요.)
 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams, type NavigateFunction } from 'react-router-dom'
import { MILD_PHRASE } from '../../content/techniques'
import { hapticSuccess, setKeepAwake } from '../../lib/platform'
import { actions, getState } from '../../lib/store'

/** 이 화면에 어떻게 들어왔는지 (?from=...) */
export type PracticeFrom = 'wbtb' | 'sleep' | 'reminder' | null

export function usePracticeFrom(): PracticeFrom {
  const [params] = useSearchParams()
  const v = params.get('from')
  return v === 'wbtb' || v === 'sleep' || v === 'reminder' ? v : null
}

/** active 인 동안 화면이 꺼지지 않게 하고, 끝나거나 화면을 떠나면 원래대로 돌립니다. */
export function useKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active) return
    void setKeepAwake(true)
    return () => {
      void setKeepAwake(false)
    }
  }, [active])
}

/** 이전 화면으로 닫기. 돌아갈 화면이 없으면 홈으로 갑니다. */
export function useClose(): () => void {
  const navigate = useNavigate()
  return useCallback(() => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/', { replace: true })
  }, [navigate])
}

/**
 * key 가 바뀐 직후 잠깐(delayMs) 동안 false 를 돌려줍니다.
 * 같은 자리에 있는 버튼을 실수로 두 번 눌러 단계를 건너뛰거나 바로 완료해 버리는 일을 막아요.
 */
export function useArmed(key: string | number, delayMs = 350): boolean {
  const [armedKey, setArmedKey] = useState<string | number | null>(null)
  useEffect(() => {
    const id = window.setTimeout(() => setArmedKey(key), delayMs)
    return () => window.clearTimeout(id)
  }, [key, delayMs])
  return armedKey === key
}

/**
 * key 가 바뀐 뒤 timeoutMs 동안 아무 변화가 없으면 true 를 돌려줍니다.
 * 하다 만 화면을 그대로 두고 잠들어도 화면이 밤새 켜져 있지 않도록, 화면 꺼짐 방지를 푸는 데 써요.
 */
export function useIdle(key: string | number, timeoutMs: number): boolean {
  const [state, setState] = useState<{ key: string | number; idle: boolean }>({ key, idle: false })
  // key 가 바뀌면(예전에 머물렀던 값으로 돌아온 경우도 포함) 바로 "움직임 있음"으로 되돌립니다.
  if (state.key !== key) setState({ key, idle: false })
  useEffect(() => {
    const id = window.setTimeout(() => setState({ key, idle: true }), timeoutMs)
    return () => window.clearTimeout(id)
  }, [key, timeoutMs])
  return state.key === key && state.idle
}

/** 사용자가 정한 다짐 문구. 비어 있으면 기본 문구 */
export function intentionPhrase(custom: string | undefined): string {
  const mine = typeof custom === 'string' ? custom.trim() : ''
  return mine || MILD_PHRASE
}

/** 기록에 남길 시간(초). 화면을 켜 둔 채 자리를 비운 경우를 대비해 상한을 둡니다. */
export function elapsedSeconds(startedAt: number, maxSec: number): number {
  const sec = Math.round((Date.now() - startedAt) / 1000)
  if (!Number.isFinite(sec)) return 0
  return Math.min(maxSec, Math.max(0, sec))
}

/**
 * MILD / SSILD 세션 완료 처리.
 *  - 훈련 기록을 남기고, 진행 중인 수면 세션이 있으면 사용한 기법에 추가합니다.
 *  - WBTB 알람으로 깨서 온 경우에는 다시 잠자리에 든 것으로 기록하고 수면 화면으로 돌아갑니다.
 * 수면 화면으로 이동했으면 'navigated', 완료 안내를 보여 줘야 하면 'stay' 를 돌려줍니다.
 */
export function completeNightPractice(
  type: 'mild' | 'ssild',
  durationSec: number,
  from: PracticeFrom,
  navigate: NavigateFunction,
): 'navigated' | 'stay' {
  recordNightPractice(type, durationSec, from)
  void hapticSuccess()
  return leaveNightPractice(from, navigate)
}

/**
 * 완료 처리 중 '기록' 부분만 합니다. (화면 이동 없음)
 * SSILD 처럼 끝나면 그대로 잠드는 훈련은, 완료 버튼을 누르지 않아도 기록이 남고
 * 다시 잠든 것으로 처리되도록 주기가 끝나는 순간에 이것만 먼저 부릅니다.
 */
export function recordNightPractice(type: 'mild' | 'ssild', durationSec: number, from: PracticeFrom): void {
  actions.logPractice(type, durationSec)
  const hasSession = getState().activeSession !== null
  if (hasSession) actions.addSessionTechnique(type)
  if (from === 'wbtb' && hasSession) actions.markBackToSleep()
}

/** 완료 처리 중 '화면 이동' 부분만 합니다. WBTB 로 깨서 온 경우에는 수면 화면으로 돌아갑니다. */
export function leaveNightPractice(from: PracticeFrom, navigate: NavigateFunction): 'navigated' | 'stay' {
  if (from === 'wbtb' && getState().activeSession !== null) {
    navigate('/sleep/active', { replace: true })
    return 'navigated'
  }
  return 'stay'
}
