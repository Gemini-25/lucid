import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleHardwareBack } from './hardwareBack'
import { minimizeApp } from './platform'

vi.mock('./platform', () => ({ minimizeApp: vi.fn(() => Promise.resolve()) }))

const TABS = ['/', '/journal', '/practice', '/sleep', '/more']

function go(hash: string): void {
  window.location.hash = hash
}

function button(html: string): HTMLButtonElement {
  document.body.innerHTML = html
  const el = document.querySelector('button')
  if (!el) throw new Error('no button')
  return el
}

beforeEach(() => {
  document.body.innerHTML = ''
  vi.mocked(minimizeApp).mockClear()
})

afterEach(() => {
  document.body.innerHTML = ''
  go('#/')
})

describe('handleHardwareBack', () => {
  it('열려 있는 창이 있으면 그것만 닫는다', () => {
    go('#/journal/abc')
    document.body.innerHTML =
      '<div class="modal-backdrop"></div><header class="screen-header"><button class="icon-btn" aria-label="뒤로"></button></header>'
    const back = document.querySelector('button')!
    const onBack = vi.fn()
    back.addEventListener('click', onBack)
    const onEscape = vi.fn()
    const listener = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onEscape()
    }
    document.addEventListener('keydown', listener)
    const navigate = vi.fn()
    handleHardwareBack(navigate, TABS)
    document.removeEventListener('keydown', listener)
    expect(onEscape).toHaveBeenCalledTimes(1)
    expect(onBack).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('첫 설정 1단계(이전 버튼 없음)에서는 앱을 내려놓는다', () => {
    go('#/onboarding')
    const navigate = vi.fn()
    handleHardwareBack(navigate, TABS)
    expect(minimizeApp).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('첫 설정 2단계부터는 이전 버튼을 누른 것처럼 한 단계 돌아간다', () => {
    go('#/onboarding')
    const prev = button('<button data-testid="onboarding-prev">이전</button>')
    const onPrev = vi.fn()
    prev.addEventListener('click', onPrev)
    handleHardwareBack(vi.fn(), TABS)
    expect(onPrev).toHaveBeenCalledTimes(1)
    expect(minimizeApp).not.toHaveBeenCalled()
  })

  it('이전 버튼이 잠겨 있는 동안에는 아무것도 하지 않는다 (앱이 내려가지 않는다)', () => {
    go('#/onboarding')
    const prev = button('<button data-testid="onboarding-prev" disabled>이전</button>')
    const onPrev = vi.fn()
    prev.addEventListener('click', onPrev)
    handleHardwareBack(vi.fn(), TABS)
    expect(onPrev).not.toHaveBeenCalled()
    expect(minimizeApp).not.toHaveBeenCalled()
  })

  it('홈에서는 앱을 내려놓고, 다른 탭에서는 홈으로 간다', () => {
    const navigate = vi.fn()
    go('#/')
    handleHardwareBack(navigate, TABS)
    expect(minimizeApp).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()

    go('#/sleep')
    handleHardwareBack(navigate, TABS)
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
    expect(minimizeApp).toHaveBeenCalledTimes(1)
  })

  it('그 밖의 화면에서는 쓰던 입력 칸의 포커스를 뗀 다음 화면의 뒤로 버튼을 누른다', () => {
    go('#/journal/new?x=1')
    document.body.innerHTML =
      '<header class="screen-header"><button class="icon-btn" aria-label="뒤로"></button></header><input id="tag" />'
    const order: string[] = []
    const input = document.querySelector<HTMLInputElement>('#tag')!
    input.addEventListener('blur', () => order.push('blur'))
    document.querySelector('button')!.addEventListener('click', () => order.push('back'))
    input.focus()
    const navigate = vi.fn()
    handleHardwareBack(navigate, TABS)
    expect(order).toEqual(['blur', 'back'])
    expect(navigate).not.toHaveBeenCalled()
  })

  it('뒤로 버튼이 없는 화면에서는 기록을 한 칸 되돌린다', () => {
    go('#/practice/mild')
    const navigate = vi.fn()
    handleHardwareBack(navigate, TABS)
    expect(navigate).toHaveBeenCalledTimes(1)
  })
})
