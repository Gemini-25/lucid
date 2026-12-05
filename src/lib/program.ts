/**
 * 2주 훈련 프로그램 계산 (순수 함수).
 * 무엇을 하는 프로그램인지(과제 문구)는 content/program.ts, 화면은 features/program 에 있습니다.
 */
import { daysBetween } from './dates'
import { PROGRAM_DAYS, type ProgramState } from './types'

/** upcoming: 아직 시작 전(내일부터 등) · active: 1~14일차 · finished: 14일이 지나 결과를 볼 차례 */
export type ProgramPhase = 'upcoming' | 'active' | 'finished'

/** 프로그램의 며칠째인지 (1일차 = 1). 시작 전이면 0 이하, 끝난 뒤면 PROGRAM_DAYS 보다 큽니다. */
export function programDayNumber(program: ProgramState, today: string): number {
  return daysBetween(program.startDate, today) + 1
}

export function programPhase(program: ProgramState, today: string): ProgramPhase {
  const day = programDayNumber(program, today)
  if (day < 1) return 'upcoming'
  return day > PROGRAM_DAYS ? 'finished' : 'active'
}
