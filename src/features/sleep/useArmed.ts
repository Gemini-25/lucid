import { useEffect, useState } from 'react'

/** 화면이 바뀐 뒤 버튼이 눌리기 시작할 때까지의 시간 (두 번 누르기의 간격보다 조금 길게) */
export const ARM_DELAY_MS = 400

/**
 * 화면이나 창이 뜬 직후 잠깐(delayMs) 동안 false 를 돌려줍니다.
 * 방금 누른 버튼과 같은 자리에 새 버튼이 나타났을 때, 실수로 두 번 누른 손가락이
 * 새 버튼까지 눌러 버리는 일(확인 창을 건너뛰어 세션 종료 등)을 막아요.
 */
export function useArmed(delayMs: number = ARM_DELAY_MS): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setArmed(true), delayMs)
    return () => window.clearTimeout(id)
  }, [delayMs])
  return armed
}
