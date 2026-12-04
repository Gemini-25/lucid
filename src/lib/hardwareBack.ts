/**
 * 안드로이드 하드웨어(제스처) 뒤로 가기 처리.
 * 화면에 보이는 버튼을 그대로 눌러 주는 방식이라, 화면마다 다른 '뒤로' 동작이 똑같이 적용됩니다.
 */
import { flushSync } from 'react-dom'
import type { NavigateFunction } from 'react-router-dom'
import { minimizeApp } from './platform'

/** 지금 주소의 경로 (HashRouter 기준, 쿼리 제외) */
function currentPath(): string {
  return window.location.hash.replace(/^#/, '').split('?')[0] || '/'
}

export function handleHardwareBack(navigate: NavigateFunction, tabPaths: readonly string[]): void {
  // 1) 열려 있는 모달 닫기
  if (document.querySelector('.modal-backdrop')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    return
  }
  const path = currentPath()
  // 2) 첫 설정: '이전' 버튼이 있으면 한 단계 앞으로, 없으면(첫 단계) 앱을 내려놓기
  if (path === '/onboarding') {
    const prev = document.querySelector<HTMLButtonElement>('[data-testid="onboarding-prev"]')
    if (!prev) void minimizeApp()
    else if (!prev.disabled) prev.click()
    // 버튼이 잠깐 잠겨 있는 동안(단계가 막 바뀐 직후)의 입력은 흘려보냅니다.
    return
  }
  // 3) 탭 화면: 홈이 아니면 홈으로, 홈이면 앱을 내려놓기
  if (tabPaths.includes(path)) {
    if (path === '/') void minimizeApp()
    else navigate('/', { replace: true })
    return
  }
  // 4) 그 밖의 화면: 화면 왼쪽 위의 뒤로 버튼과 똑같이 동작하게 합니다.
  //    (꿈 수정 화면의 "작성 중인 내용을 버릴까요?" 확인처럼 화면마다 다른 동작을 그대로 살립니다)
  const headerBack = (): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>('.screen-header .icon-btn[aria-label="뒤로"]')
  if (headerBack()) {
    // 입력 칸에 쓰다 만 글(태그 등)이 먼저 반영되도록 포커스를 뗍니다.
    // 그 변화가 화면에 반영된 다음에 눌러야 "작성 중인 내용을 버릴까요?" 확인이 제대로 뜹니다.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused !== document.body) flushSync(() => focused.blur())
    headerBack()?.click()
    return
  }
  if (window.history.length > 1) navigate(-1)
  else navigate('/', { replace: true })
}
