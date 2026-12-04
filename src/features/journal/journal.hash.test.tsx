/**
 * 실제 앱과 같은 HashRouter 로 확인하는 테스트.
 * 브라우저 기록(history)에서는 '뒤로 가기'가 조금 뒤에 반영되므로(popstate),
 * MemoryRouter 테스트로는 드러나지 않는 순서 문제를 여기서 확인합니다.
 * (이 파일의 테스트는 window.history 를 실제로 쌓기 때문에 journal.test.tsx 와 분리했습니다.)
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { todayKey } from '../../lib/dates'
import { handleHardwareBack } from '../../lib/hardwareBack'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import type { DreamInput } from '../../lib/types'
import { DRAFT_KEY } from './draft'
import { DreamDetailScreen, DreamEditorScreen, JournalScreen } from './JournalScreen'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

/** 알림을 눌렀을 때처럼 화면 밖에서 일어나는 이동 (App.tsx 의 navigate('/journal/new')) */
function OutsideNav() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate('/journal/new')}>
      알림으로 새 기록 열기
    </button>
  )
}

function renderHashApp(start: string) {
  window.location.hash = `#${start}`
  return render(
    <StrictMode>
      <HashRouter>
        <Routes>
          <Route path="/" element={<div data-testid="home-screen" />} />
          <Route path="/journal" element={<JournalScreen />} />
          <Route path="/journal/new" element={<DreamEditorScreen />} />
          <Route path="/journal/:id" element={<DreamDetailScreen />} />
          <Route path="/journal/:id/edit" element={<DreamEditorScreen />} />
        </Routes>
        <ToastHost />
        <LocationProbe />
        <OutsideNav />
      </HashRouter>
    </StrictMode>,
  )
}

function seedDream(patch: Partial<DreamInput>) {
  const dream = actions.addDream({
    date: todayKey(),
    title: '',
    content: '',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
    ...patch,
  })
  if (!dream) throw new Error('seed failed')
  return dream
}

function path(): string {
  return screen.getByTestId('location').textContent ?? ''
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
})

afterEach(() => {
  cleanup()
})

describe('꿈 일기 (HashRouter)', () => {
  it('목록 → 상세 → 수정 → 저장하면 상세로 돌아오고, 돌아오는 사이 저장을 또 눌러도 한 번만 반영한다', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error')
    const dream = seedDream({ title: '원래', content: '내용' })
    renderHashApp('/journal')

    await user.click(await screen.findByTestId('dream-card'))
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByTestId('detail-edit'))
    await user.type(await screen.findByTestId('editor-title'), ' 고침')
    fireEvent.click(screen.getByTestId('editor-save'))
    expect(getState().dreams[0].title).toBe('원래 고침')

    // 브라우저의 뒤로 가기는 조금 뒤에 반영되므로 수정 화면이 잠깐 남아 있습니다.
    // 그동안 저장이나 뒤로를 또 눌러도 다시 저장하거나 확인 창을 띄우면 안 됩니다.
    const update = vi.spyOn(actions, 'updateDream')
    fireEvent.click(screen.getByTestId('editor-save'))
    fireEvent.click(screen.getByRole('button', { name: '뒤로' }))
    expect(update).not.toHaveBeenCalled()
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()

    const detail = await screen.findByTestId('dream-detail')
    await waitFor(() => expect(path()).toBe(`/journal/${dream.id}`))
    expect(within(detail).getByTestId('detail-title')).toHaveTextContent('원래 고침')
    expect(getState().dreams).toHaveLength(1)
    expect(getState().dreams[0].title).toBe('원래 고침')
    expect(update).not.toHaveBeenCalled()
    expect(screen.getAllByText('수정했어요')).toHaveLength(1)

    // 상세의 뒤로 → 목록
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
    expect(errors).not.toHaveBeenCalled()
  })

  it('검색해서 꿈을 열어 보고 돌아오면 검색어와 필터가 그대로 남아 있다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '바다 수영', content: '파도가 높았다', lucid: true })
    seedDream({ title: '바다 낚시', content: '배를 탔다' })
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')

    await user.type(await screen.findByTestId('journal-search'), '바다')
    const lucidFilter = (): HTMLElement =>
      within(screen.getByRole('group', { name: '꿈 종류' })).getByRole('button', { name: '자각몽' })
    await user.click(lucidFilter())
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)

    await user.click(screen.getByTestId('dream-card'))
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByRole('button', { name: '뒤로' }))

    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('바다')
    expect(lucidFilter()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('검색 결과 1개')
  })

  it('목록 밖에서 쓴 새 꿈의 상세에서 돌아오면, 예전 검색어를 되살리지 않아 새 꿈이 보인다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '바다 수영', content: '파도가 높았다' })
    renderHashApp('/journal')
    await user.type(await screen.findByTestId('journal-search'), '바다')

    // 알림을 눌러 새 기록 화면으로 (목록에서 연 것이 아님)
    await user.click(screen.getByRole('button', { name: '알림으로 새 기록 열기' }))
    await user.type(await screen.findByTestId('editor-content'), '숲속을 걸었다')
    await user.click(screen.getByTestId('editor-save'))
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByRole('button', { name: '뒤로' }))

    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
  })

  it('검색 결과의 마지막 꿈을 지운 뒤 첫 꿈을 다시 써도, 보이지 않는 검색어가 남아 새 꿈을 가리지 않는다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '바다 수영', content: '파도가 높았다' })
    renderHashApp('/journal')
    await user.type(await screen.findByTestId('journal-search'), '바다')
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))
    expect(await screen.findByTestId('journal-empty')).toBeInTheDocument()

    // 쓰다가 버리고 돌아와도, 저장하고 돌아와도 검색어는 남아 있지 않아요
    await user.click(screen.getByRole('button', { name: '첫 꿈 기록하기' }))
    await user.type(await screen.findByTestId('editor-content'), '숲속을 걸었다')
    await user.click(screen.getByTestId('editor-save'))
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
  })

  it('수정 화면에서 태그를 적다 만 채 하드웨어 뒤로를 누르면, 닫히지 않고 버릴지 묻는다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({ title: '원래', content: '내용' })
    renderHashApp(`/journal/${dream.id}/edit`)
    const tagBox = within(await screen.findByTestId('editor-tags')).getByRole('textbox')
    await user.type(tagBox, '학교')
    expect(tagBox).toHaveFocus()

    const navigate = vi.fn()
    act(() => handleHardwareBack(navigate, ['/', '/journal']))

    // 적어 둔 글이 태그로 들어가 '바뀐 내용 있음' 이 된 다음에 뒤로가 눌려야 합니다.
    expect(await screen.findByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByTestId('dream-editor')).toBeInTheDocument()
    expect(within(screen.getByTestId('editor-tags')).getByRole('button', { name: '학교 삭제' })).toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()
    expect(getState().dreams[0].tags).toEqual([])
  })

  it('새 기록을 쓰다 버리면 이전 화면으로 돌아가고 임시 저장도 남지 않는다', async () => {
    const user = userEvent.setup()
    renderHashApp('/journal')

    await user.click(await screen.findByTestId('journal-add'))
    await user.type(await screen.findByTestId('editor-content'), '버릴 꿈')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))

    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
    expect(getState().dreams).toHaveLength(0)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    // 다시 열면 빈 폼
    await user.click(screen.getByTestId('journal-add'))
    expect(await screen.findByTestId('editor-content')).toHaveValue('')
    expect(screen.queryByTestId('editor-draft-notice')).not.toBeInTheDocument()
  })

  it('새 기록 화면이 기록에 두 번 쌓여 있어도, 버린 내용이 다시 보이지 않는다', async () => {
    const user = userEvent.setup()
    renderHashApp('/journal')

    await user.click(await screen.findByTestId('journal-add'))
    await user.type(await screen.findByTestId('editor-content'), '쓰는 중')
    // 쓰는 중에 아침 알림을 눌러 같은 화면이 한 번 더 쌓인 상황
    await user.click(screen.getByRole('button', { name: '알림으로 새 기록 열기' }))
    await waitFor(() => expect(window.location.hash).toBe('#/journal/new'))
    expect(screen.getByTestId('editor-content')).toHaveValue('쓰는 중')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))

    // 한 칸 뒤도 같은 새 기록 화면이지만, 버린 내용은 남아 있지 않아야 합니다.
    await waitFor(() => expect(screen.getByTestId('editor-content')).toHaveValue(''))
    expect(screen.getByTestId('editor-save')).toBeDisabled()
    await waitFor(() => expect(localStorage.getItem(DRAFT_KEY)).toBeNull())

    // 이제는 묻지 않고 목록으로 나갑니다.
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    expect(getState().dreams).toHaveLength(0)
  })

  it('새 기록을 저장하면 상세가 열리고, 뒤로 가면 목록에 새 기록이 보인다', async () => {
    const user = userEvent.setup()
    renderHashApp('/journal')

    await user.click(await screen.findByTestId('journal-add'))
    await user.type(await screen.findByTestId('editor-content'), '저장할 꿈')
    await user.click(screen.getByTestId('editor-save'))

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    const saved = getState().dreams
    expect(saved).toHaveLength(1)
    expect(path()).toBe(`/journal/${saved[0].id}`)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    // 화면을 떠난 뒤에도 임시 저장이 되살아나지 않습니다.
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })
})
