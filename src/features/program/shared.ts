/**
 * 프로그램 화면과 카드(홈, 훈련 탭)가 함께 쓰는 훅.
 * (컴포넌트가 아닌 것만 둡니다. 화면 조각은 parts.tsx 에 있어요.)
 */
import { useEffect, useMemo, useState } from 'react'
import { useNow } from '../../components/ui'
import { buildProgramView, type ProgramView } from '../../lib/program'
import { useStore } from '../../lib/store'
import type { AppData } from '../../lib/types'

/**
 * 지금의 프로그램 상태. 프로그램이 없으면 view 는 null 이에요.
 * 1분마다(그리고 앱으로 돌아올 때) 다시 계산하므로, 화면을 켜 둔 채 새벽 4시를 넘기면 다음 날로 넘어갑니다.
 */
export function useProgramView(): { view: ProgramView | null; now: number; data: AppData } {
  const data = useStore()
  const now = useNow(60_000)
  const view = useMemo(() => buildProgramView(data, now), [data, now])
  return { view, now, data }
}

/** 화면이 바뀐 뒤 버튼이 눌리기 시작할 때까지의 시간 (두 번 누르기의 간격보다 조금 길게) */
export const ARM_DELAY_MS = 400

/**
 * 화면이 뜬 직후 잠깐(delayMs) 동안 false 를 돌려줍니다.
 * 방금 누른 버튼과 같은 자리에 새 버튼이 나타났을 때, 실수로 두 번 누른 손가락이
 * 새 버튼까지 눌러 버리는 일(시작하자마자 취소, 결과를 보기도 전에 다시 시작 등)을 막아요.
 */
export function useArmed(delayMs: number = ARM_DELAY_MS): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setArmed(true), delayMs)
    return () => window.clearTimeout(id)
  }, [delayMs])
  return armed
}
