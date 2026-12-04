import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Modal, TagInput, __setConfirmArmMsForTests, toastLifetimeMs } from './ui'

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

function TagHarness({ initial = [], max = 20, suggestions }: { initial?: string[]; max?: number; suggestions?: string[] }) {
  const [value, setValue] = useState<string[]>(initial)
  return (
    <>
      <TagInput label="태그" value={value} onChange={setValue} max={max} suggestions={suggestions} />
      <output data-testid="tags">{value.join('|')}</output>
      <button type="button">다른 곳</button>
    </>
  )
}

describe('TagInput', () => {
  const tags = (): string => screen.getByTestId('tags').textContent ?? ''
  const input = (): HTMLInputElement => screen.getByLabelText('태그')

  it("적어 놓고 '추가' 를 누르지 않아도, 입력 칸을 떠나면 태그로 들어간다", () => {
    render(<TagHarness />)
    input().focus()
    fireEvent.change(input(), { target: { value: '  학교 ' } })
    expect(tags()).toBe('')
    act(() => screen.getByRole('button', { name: '다른 곳' }).focus())
    expect(tags()).toBe('학교')
    expect(input().value).toBe('')
  })

  it('앱이 뒤로 가면서 포커스를 잃은 경우에는 쓰던 글을 그대로 둔다', () => {
    render(<TagHarness />)
    input().focus()
    fireEvent.change(input(), { target: { value: '학' } })
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    fireEvent.blur(input())
    hasFocus.mockRestore()
    expect(tags()).toBe('')
    expect(input().value).toBe('학')
  })

  it('가득 차면 입력을 막고 이유를 알려 주며, 하나를 지우면 다시 넣을 수 있다', () => {
    render(<TagHarness initial={['하나', '둘']} max={2} suggestions={['셋']} />)
    expect(input()).toBeDisabled()
    expect(screen.getByRole('button', { name: '추가' })).toBeDisabled()
    expect(screen.getByTestId('tag-input-full')).toHaveTextContent('최대 2개까지 넣을 수 있어요')
    // 눌러도 아무 일도 일어나지 않는 추천 칩은 보여 주지 않습니다.
    expect(screen.queryByRole('button', { name: '+ 셋' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '둘 삭제' }))
    expect(screen.queryByTestId('tag-input-full')).toBeNull()
    expect(input()).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '+ 셋' }))
    expect(tags()).toBe('하나|셋')
  })

  it('마지막 한 자리를 채운 글은 지워지고, 넘친 글은 남는다', () => {
    render(<TagHarness initial={['하나']} max={2} />)
    fireEvent.change(input(), { target: { value: '둘' } })
    fireEvent.click(screen.getByRole('button', { name: '추가' }))
    expect(tags()).toBe('하나|둘')
    expect(input().value).toBe('')
    expect(input()).toBeDisabled()
  })

  it('가득 차서 입력 칸에 남은 글은, 하나를 지워 자리가 나면 그 자리에 들어간다', () => {
    render(<TagHarness initial={['하나']} max={2} suggestions={['추천']} />)
    fireEvent.change(input(), { target: { value: '쓰던 글' } })
    // 추천 칩이 마지막 자리를 채우면 입력 칸이 잠기고, 쓰던 글은 그대로 남아요
    fireEvent.click(screen.getByRole('button', { name: '+ 추천' }))
    expect(tags()).toBe('하나|추천')
    expect(input()).toBeDisabled()
    expect(input().value).toBe('쓰던 글')

    fireEvent.click(screen.getByRole('button', { name: '추천 삭제' }))
    expect(tags()).toBe('하나|쓰던 글')
    expect(input().value).toBe('')
  })

  it('이미 있는 태그를 다시 적으면 중복 없이 입력 칸만 비운다', () => {
    render(<TagHarness initial={['학교']} />)
    fireEvent.change(input(), { target: { value: '학교' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(tags()).toBe('학교')
    expect(input().value).toBe('')
  })
})

describe('toastLifetimeMs', () => {
  it('짧은 안내는 금방, 긴 안내는 더 오래 (최대 7초) 보여 준다', () => {
    expect(toastLifetimeMs('저장했어요')).toBe(2350)
    const long = '알림이 꺼져 있어 오늘 밤 알람과 신호가 울리지 않아요. 휴대폰 설정에서 알림을 허용해 주세요.'
    expect(toastLifetimeMs(long)).toBeGreaterThan(5000)
    expect(toastLifetimeMs('가'.repeat(500))).toBe(7000)
  })
})
