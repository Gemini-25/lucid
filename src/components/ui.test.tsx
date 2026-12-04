import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Modal, __setConfirmArmMsForTests } from './ui'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  __setConfirmArmMsForTests(0)
})

describe('ConfirmDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    __setConfirmArmMsForTests(350)
  })

  it('창이 뜬 직후에는 확인 버튼이 눌리지 않고, 잠시 뒤에 눌린다', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog open title="지울까요?" confirmLabel="삭제" danger onConfirm={onConfirm} onCancel={onCancel} />)
    const confirm = screen.getByRole('button', { name: '삭제' })
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    expect(onConfirm).not.toHaveBeenCalled()
    // 취소는 바로 눌립니다.
    expect(screen.getByRole('button', { name: '취소' })).toBeEnabled()

    act(() => {
      vi.advanceTimersByTime(349)
    })
    expect(confirm).toBeDisabled()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('다시 열면 잠금도 다시 걸린다', () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button onClick={() => setOpen(true)}>열기</button>
          <ConfirmDialog open={open} title="확인" onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />
        </>
      )
    }
    render(<Harness />)
    act(() => {
      vi.advanceTimersByTime(350)
    })
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(screen.queryByTestId('confirm-dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '열기' }))
    expect(screen.getByRole('button', { name: '확인' })).toBeDisabled()
  })
})

describe('Modal', () => {
  it('onClose 가 매번 새 함수여도 입력 중인 포커스를 빼앗지 않는다', () => {
    function Harness() {
      const [text, setText] = useState('')
      return (
        <Modal open onClose={() => {}} title="입력">
          <input aria-label="문구" value={text} onChange={(e) => setText(e.target.value)} />
        </Modal>
      )
    }
    render(<Harness />)
    const input = screen.getByLabelText('문구')
    input.focus()
    fireEvent.change(input, { target: { value: '가' } })
    fireEvent.change(input, { target: { value: '가나' } })
    expect(document.activeElement).toBe(input)
  })

  it('Esc 를 누르면 가장 최근의 onClose 가 불린다', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = render(
      <Modal open onClose={first}>
        <p>내용</p>
      </Modal>,
    )
    rerender(
      <Modal open onClose={second}>
        <p>내용</p>
      </Modal>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })
})
