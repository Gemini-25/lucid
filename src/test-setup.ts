import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { __setConfirmArmMsForTests } from './components/ui'
import { clearViewMemory } from './lib/viewMemory'

// 확인 창의 '두 번 누르기 방지' 잠금은 화면 테스트에서는 끕니다. (잠금 자체는 ui.test.tsx 와 E2E 에서 확인)
__setConfirmArmMsForTests(0)

// 화면이 기억해 둔 검색어·스크롤 위치가 다음 테스트로 넘어가지 않게 합니다.
afterEach(() => {
  clearViewMemory()
})
