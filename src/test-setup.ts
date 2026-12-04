import '@testing-library/jest-dom/vitest'
import { __setConfirmArmMsForTests } from './components/ui'

// 확인 창의 '두 번 누르기 방지' 잠금은 화면 테스트에서는 끕니다. (잠금 자체는 ui.test.tsx 와 E2E 에서 확인)
__setConfirmArmMsForTests(0)
