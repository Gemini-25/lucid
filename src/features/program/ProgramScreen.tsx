import { Screen } from '../../components/ui'

/** 2주 훈련 프로그램 (/practice/program) — 소개·시작, 오늘 할 일, 14일 진행 상황, 마친 뒤 요약 */
export function ProgramScreen() {
  return (
    <Screen title="2주 훈련 프로그램" back="/practice" noTabBar testId="program-screen">
      <div />
    </Screen>
  )
}
