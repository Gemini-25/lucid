/**
 * 꿈 신호 찾기를 실제 앱과 같은 HashRouter 로 확인하는 테스트.
 * 브라우저 기록(history)을 실제로 쌓고 되돌리면서, 예시로 연 꿈에서 돌아왔을 때 보던 자리가 남아 있는지 확인합니다.
 * (이 파일의 테스트는 window.history 를 실제로 쌓기 때문에 signs.test.tsx 와 분리했습니다.)
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { defaultData } from '../../lib/sanitize'
import { __resetSignFinderForTests } from '../../lib/signFinder'
import { __resetStoreForTests, actions } from '../../lib/store'
import type { DreamEntry } from '../../lib/types'
import { DreamDetailScreen } from '../journal/DreamDetailScreen'
import { SignFinderScreen } from './SignFinderScreen'

/** 엘리베이터(4편), 학교(3편), 바다(3편)가 되풀이되는 꿈 8편 (앞에 있을수록 최근) */
const RECURRING: readonly string[] = [
  '엘리베이터를 탔는데 갑자기 옆으로 움직였다. 학교 복도가 보였다.',
  '학교에 늦어서 뛰었다. 엘리베이터가 멈추지 않았다.',
  '엘리베이터에서 내리니 바다가 보였다.',
  '학교를 헤매다가 옛 교실을 찾았다.',
  '바다에서 수영을 했다. 물이 따뜻했다.',
  '엘리베이터 버튼이 전부 사라졌다.',
  '바다를 건너는 다리 위를 걸었다.',
  '하늘을 날았다.',
]

function seedJournal(): void {
  const base = defaultData()
  const day = 86_400_000
  const now = new Date(2026, 11, 5, 9, 0, 0).getTime()
  const dreams: DreamEntry[] = RECURRING.map((content, i) => {
    const at = now - (i + 1) * day
    const d = new Date(at)
    return {
      id: `d${i + 1}`,
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      createdAt: at,
      updatedAt: at,
      title: '',
      content,
      lucid: false,
      vividness: 3,
      mood: 'neutral',
      tags: [],
      dreamSigns: [],
      techniques: [],
    }
  })
  __resetStoreForTests({ ...base, dreams, settings: { ...base.settings, onboarded: true, ignoredSigns: ['교실'] } })
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

/** 더보기 메뉴 대신: 찾기 화면을 기록에 새로 쌓아 엽니다. */
function MoreStub() {
  const navigate = useNavigate()
  return (
    <button type="button" data-testid="more-signs" onClick={() => navigate('/more/signs')}>
      꿈 신호 찾기
    </button>
  )
}

function renderHashApp(start: string) {
  window.location.hash = `#${start}`
  return render(
    <StrictMode>
      <HashRouter>
        <Routes>
          <Route path="/more" element={<MoreStub />} />
          <Route path="/more/signs" element={<SignFinderScreen />} />
          <Route path="/journal/:id" element={<DreamDetailScreen />} />
        </Routes>
        <ToastHost />
        <LocationProbe />
      </HashRouter>
    </StrictMode>,
  )
}

function path(): string {
  return screen.getByTestId('location').textContent ?? ''
}

function body(): HTMLElement {
  const el = screen.getByTestId('sign-finder-screen').querySelector<HTMLElement>('.screen-body')
  if (!el) throw new Error('찾기 화면의 본문이 없어요')
  return el
}

function toggle(): HTMLElement {
  return screen.getByTestId('sign-finder-ignored-toggle')
}

/** 그 낱말의 후보 카드 */
function card(stem: string): HTMLElement {
  const el = screen.getAllByTestId('sign-finder-candidate').find((c) => c.getAttribute('data-stem') === stem)
  if (!el) throw new Error(`'${stem}' 카드가 없어요`)
  return el
}

/** 찾기 화면을 900px 내려 보고, 넘긴 낱말 목록을 펼친 뒤 '바다' 의 첫 예시를 엽니다. */
async function scrollOpenAndVisit(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  const before = body()
  before.scrollTop = 900
  fireEvent.scroll(before)
  await user.click(toggle())
  expect(toggle()).toHaveAttribute('aria-expanded', 'true')
  const sea = screen.getAllByTestId('sign-finder-candidate').find((el) => el.getAttribute('data-stem') === '바다')
  if (!sea) throw new Error("'바다' 카드가 없어요")
  await user.click(within(sea).getAllByTestId('sign-finder-example')[0])
  expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
  return before
}

beforeEach(() => {
  localStorage.clear()
  __resetSignFinderForTests()
  seedJournal()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 5, 9, 0, 0))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('꿈 신호 찾기 (HashRouter)', () => {
  it('예시로 연 꿈에서 뒤로 돌아오면 보던 자리와 펼쳐 둔 넘긴 낱말 목록이 그대로예요', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error')
    renderHashApp('/more')
    await user.click(screen.getByTestId('more-signs'))
    expect(await screen.findByTestId('sign-finder-screen')).toBeInTheDocument()

    const before = await scrollOpenAndVisit(user)
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('sign-finder-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/more/signs'))

    // 화면은 새로 그려졌지만(본문이 새 요소) 보던 자리와 펼친 목록을 되살려요
    expect(body()).not.toBe(before)
    expect(body().scrollTop).toBe(900)
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('sign-finder-ignored-list')).toBeInTheDocument()
    // 눌렀던 예시 버튼에 초점이 돌아와서, 다음 Tab 이 첫 카드로 되돌아가지 않아요
    const examples = within(card('바다')).getAllByTestId('sign-finder-example')
    expect(document.activeElement).toBe(examples[0])
    // 초점을 옮기면서 되살린 자리가 움직이지 않도록 preventScroll 로 옮겨요 (jsdom 은 초점으로 스크롤하지 않아서 직접 확인해요)
    const restoreCall = focusSpy.mock.contexts.findIndex((el) => el === examples[0])
    expect(restoreCall).toBeGreaterThanOrEqual(0)
    expect(focusSpy.mock.calls[restoreCall][0]).toEqual({ preventScroll: true })
    focusSpy.mockRestore()
    await user.tab()
    expect(document.activeElement).toBe(examples[1])
    expect(errors).not.toHaveBeenCalled()
  })

  it('눌렀던 예시가 사라졌으면 그 낱말 카드의 제목에 초점을 둬요', async () => {
    const user = userEvent.setup()
    renderHashApp('/more')
    await user.click(screen.getByTestId('more-signs'))
    await screen.findByTestId('sign-finder-screen')
    await scrollOpenAndVisit(user)
    // 연 꿈(바다의 첫 예시)에서 '바다' 를 지우고, 다른 꿈에 '바다' 를 적어 카드는 남게 합니다.
    act(() => {
      actions.updateDream('d3', { content: '엘리베이터에서 내렸다.' })
      actions.updateDream('d8', { content: '바다에서 하늘을 날았다.' })
    })
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(path()).toBe('/more/signs'))
    expect(within(card('바다')).getByTestId('sign-finder-count')).toHaveTextContent('꿈 3편에 나왔어요')
    expect(document.activeElement).toBe(within(card('바다')).getByTestId('sign-finder-word'))
  })

  it('찾기 화면을 나갔다가 새로 열면 맨 위에서, 목록을 접은 채로 시작해요', async () => {
    const user = userEvent.setup()
    renderHashApp('/more')
    await user.click(screen.getByTestId('more-signs'))
    await screen.findByTestId('sign-finder-screen')
    await scrollOpenAndVisit(user)
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(path()).toBe('/more/signs'))
    expect(body().scrollTop).toBe(900)

    // 찾기 화면의 뒤로 → 더보기, 그리고 다시 들어오기 (기록에 새로 쌓인 화면)
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(path()).toBe('/more'))
    await user.click(await screen.findByTestId('more-signs'))
    expect(await screen.findByTestId('sign-finder-screen')).toBeInTheDocument()
    expect(body().scrollTop).toBe(0)
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('sign-finder-ignored-list')).not.toBeInTheDocument()
    // 새로 들어온 화면에서는 지난번 예시로 초점을 옮기지 않아요
    expect(screen.getByTestId('sign-finder-screen').contains(document.activeElement)).toBe(false)
  })
})
