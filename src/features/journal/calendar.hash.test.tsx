/**
 * 꿈 달력을 실제 앱과 같은 HashRouter 로 확인하는 테스트.
 * 브라우저 기록(history)을 실제로 쌓고 되돌리면서, 화면을 오간 뒤에 기록이 제자리로 돌아오는지
 * (같은 화면이 두 번 쌓이거나 뒤로 가기가 맴돌지 않는지) 확인합니다.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { handleHardwareBack } from '../../lib/hardwareBack'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import type { DreamInput } from '../../lib/types'
import { StatsScreen } from '../more/StatsScreen'
import { DRAFT_KEY } from './draft'
import { CalendarScreen, DreamDetailScreen, DreamEditorScreen, JournalScreen } from './JournalScreen'

const TABS = ['/', '/journal', '/more'] as const

function LocationProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-testid="location">{location.pathname}</output>
      {/* 아침 알림을 누른 것과 같은 동작: 이미 기록 화면이면 같은 주소로 state 없이 바꿔치기해요 (App.tsx 의 open) */}
      <button type="button" data-testid="probe-morning" onClick={() => navigate('/journal/new', { replace: true })}>
        알림
      </button>
    </>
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
          <Route path="/journal/calendar" element={<CalendarScreen />} />
          <Route path="/journal/new" element={<DreamEditorScreen />} />
          <Route path="/journal/:id" element={<DreamDetailScreen />} />
          <Route path="/journal/:id/edit" element={<DreamEditorScreen />} />
          <Route path="/more/stats" element={<StatsScreen />} />
        </Routes>
        <ToastHost />
        <LocationProbe />
      </HashRouter>
    </StrictMode>,
  )
}

function seedDream(patch: Partial<DreamInput>) {
  const dream = actions.addDream({
    date: '2026-12-05',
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

/** 지금 화면이 브라우저 기록의 몇 번째 칸인지 (라우터가 기록 항목마다 적어 두는 번호) */
function idx(): number {
  const state = window.history.state as { idx?: unknown } | null
  return typeof state?.idx === 'number' ? state.idx : -1
}

function day(date: string): HTMLButtonElement {
  const found = screen
    .getAllByTestId<HTMLButtonElement>('calendar-day')
    .find((el) => el.getAttribute('data-date') === date)
  if (!found) throw new Error(`${date} 은 지금 보이는 달에 없어요`)
  return found
}

function pressed(): Array<string | null> {
  return screen
    .getAllByTestId('calendar-day')
    .filter((el) => el.getAttribute('aria-pressed') === 'true')
    .map((el) => el.getAttribute('data-date'))
}

function cardTitles(): string[] {
  return screen.queryAllByTestId('dream-card').map((card) => card.querySelector('.journal-card-title')?.textContent ?? '')
}

async function clickBack(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: '뒤로' }))
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  actions.updateSettings({ onboarded: true })
  // 2026년 12월 5일 토요일 아침 (시계만 고정하고, 타이머는 그대로 둡니다)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 5, 9, 0, 0))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('꿈 달력 (HashRouter)', () => {
  it('목록(검색 중) → 달력 → 꿈 → 수정 → 저장 → 뒤로 세 번이면, 검색이 그대로인 목록으로 돌아온다', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error')
    const dream = seedDream({ title: '바다 수영', content: '파도가 높았다' })
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    seedDream({ date: '2026-11-30', title: '바다 낚시', content: '배를 탔다' })
    renderHashApp('/journal')

    await user.type(await screen.findByTestId('journal-search'), '바다')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
    const listIdx = idx()
    expect(listIdx).toBeGreaterThanOrEqual(0)

    await user.click(screen.getByTestId('journal-calendar'))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal/calendar')
    expect(idx()).toBe(listIdx + 1)
    // 달력은 목록의 검색과 상관없이 그날의 꿈을 모두 보여 줘요
    expect(pressed()).toEqual(['2026-12-05'])
    expect(cardTitles()).toEqual(['학교 복도', '바다 수영'])

    await user.click(screen.getAllByTestId('dream-card')[1])
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${dream.id}`)
    expect(idx()).toBe(listIdx + 2)

    await user.click(screen.getByTestId('detail-edit'))
    await user.type(await screen.findByTestId('editor-title'), ' 고침')
    expect(idx()).toBe(listIdx + 3)
    await user.click(screen.getByTestId('editor-save'))

    // 뒤로 1: (저장하면 수정 화면이 닫히고) 상세
    await waitFor(() => expect(path()).toBe(`/journal/${dream.id}`))
    expect(await screen.findByTestId('detail-title')).toHaveTextContent('바다 수영 고침')
    expect(idx()).toBe(listIdx + 2)

    // 뒤로 2: 달력 (보던 날짜 그대로)
    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/journal/calendar'))
    expect(idx()).toBe(listIdx + 1)
    expect(pressed()).toEqual(['2026-12-05'])
    expect(cardTitles()).toEqual(['학교 복도', '바다 수영 고침'])

    // 뒤로 3: 목록 (검색어 그대로)
    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/journal'))
    expect(idx()).toBe(listIdx)
    expect(screen.getByTestId('journal-search')).toHaveValue('바다')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('검색 결과 2편')
    expect(getState().dreams).toHaveLength(3)
    expect(errors).not.toHaveBeenCalled()
  })

  it('달력에서 날짜를 골라 기록 → 저장 → 뒤로 가면 달력, 한 번 더 뒤로 가면 목록이다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')
    await screen.findByTestId('journal-screen')
    const listIdx = idx()

    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(day('2026-12-01'))
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-01')
    expect(idx()).toBe(listIdx + 2)
    await user.type(screen.getByTestId('editor-content'), '숲속을 걸었다')
    await user.click(screen.getByTestId('editor-save'))

    // 새 기록 화면은 상세로 바뀌어 들어가므로 기록은 늘지 않아요
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(idx()).toBe(listIdx + 2)
    const saved = getState().dreams.find((d) => d.content === '숲속을 걸었다')
    expect(saved?.date).toBe('2026-12-01')
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/journal/calendar'))
    expect(idx()).toBe(listIdx + 1)
    expect(pressed()).toEqual(['2026-12-01'])
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(within(day('2026-12-01')).getByTestId('calendar-day-count')).toHaveTextContent('1')

    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
  })

  it('달력에서 연 기록 화면을 아무것도 쓰지 않고 닫으면 달력으로 돌아오고, 임시 저장은 남지 않는다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal/calendar')
    await screen.findByTestId('calendar-screen')
    const calendarIdx = idx()
    await user.click(day('2026-12-03'))
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-03')

    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(calendarIdx))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(pressed()).toEqual(['2026-12-03'])
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    expect(getState().dreams).toHaveLength(1)
  })

  it('달력에서 연 꿈을 지우면 달력으로 돌아오고, 기록(history)에 지운 꿈의 화면이 남지 않는다', async () => {
    const user = userEvent.setup()
    seedDream({ date: '2026-10-03', title: '시월의 꿈', content: '낙엽이 날렸다' })
    seedDream({ date: '2026-11-30', title: '기차역', content: '기차를 놓쳤다' })
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')
    await screen.findByTestId('journal-screen')
    const listIdx = idx()
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))

    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx + 1))
    expect(screen.getByTestId('calendar-month')).toHaveTextContent('2026년 11월')
    expect(pressed()).toEqual(['2026-11-30'])
    expect(screen.getByTestId('calendar-day-empty')).toBeInTheDocument()
    expect(getState().dreams).toHaveLength(2)

    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
  })

  it('가장 오래된 달의 하나뿐인 꿈을 지우고 돌아오면, 남은 기록의 범위(이번 달)로 바로잡고 오늘을 고른다', async () => {
    const user = userEvent.setup()
    seedDream({ date: '2026-11-30', title: '기차역', content: '기차를 놓쳤다' })
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')
    await user.click(await screen.findByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    const calendarIdx = idx()
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))

    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(calendarIdx))
    expect(screen.getByTestId('calendar-month')).toHaveTextContent('2026년 12월')
    expect(screen.getByTestId('calendar-prev')).toBeDisabled()
    expect(screen.getByTestId('calendar-next')).toBeDisabled()
    expect(pressed()).toEqual(['2026-12-05'])
    expect(cardTitles()).toEqual(['학교 복도'])
  })

  it('달력을 나갔다가 다시 열면(새로 들어오면) 예전에 보던 달이 아니라 이번 달, 오늘에서 시작한다', async () => {
    const user = userEvent.setup()
    seedDream({ date: '2026-11-30', title: '기차역', content: '기차를 놓쳤다' })
    renderHashApp('/journal')
    await user.click(await screen.findByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    expect(screen.getByTestId('calendar-month')).toHaveTextContent('2026년 11월')

    await clickBack(user)
    await screen.findByTestId('journal-screen')
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    expect(screen.getByTestId('calendar-month')).toHaveTextContent('2026년 12월')
    expect(pressed()).toEqual(['2026-12-05'])
  })

  it('하드웨어 뒤로 가기도 화면의 뒤로 버튼과 같은 길로 돌아간다: 꿈 → 달력 → 목록', async () => {
    const user = userEvent.setup()
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')
    await screen.findByTestId('journal-screen')
    const listIdx = idx()
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(screen.getByTestId('dream-card'))
    await screen.findByTestId('dream-detail')
    expect(idx()).toBe(listIdx + 2)

    const navigate = vi.fn()
    act(() => handleHardwareBack(navigate, TABS))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx + 1))
    expect(pressed()).toEqual(['2026-12-05'])

    act(() => handleHardwareBack(navigate, TABS))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx))
    // 여기까지는 화면의 버튼을 눌러 준 것이라, 따로 이동을 시키지 않았어요
    expect(navigate).not.toHaveBeenCalled()
  })

  it("통계의 '달력에서 보기' → 꿈 → 뒤로 → 뒤로 가면 통계로 돌아온다", async () => {
    const user = userEvent.setup()
    const dream = seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/more/stats')
    await screen.findByTestId('stats-screen')
    const statsIdx = idx()

    await user.click(screen.getByTestId('stats-heatmap-open'))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(idx()).toBe(statsIdx + 1)
    await user.click(screen.getByTestId('dream-card'))
    await screen.findByTestId('dream-detail')
    expect(path()).toBe(`/journal/${dream.id}`)

    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(statsIdx + 1))
    await clickBack(user)
    expect(await screen.findByTestId('stats-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(statsIdx))
    expect(path()).toBe('/more/stats')
  })

  it('통계의 낱말 → 검색된 목록 → 달력 → 뒤로 가면, 그 낱말로 검색한 목록 그대로다', async () => {
    const user = userEvent.setup()
    seedDream({ date: '2026-12-01', content: '기차를 탔다.' })
    seedDream({ date: '2026-12-02', content: '기차가 떠났다.' })
    seedDream({ date: '2026-12-03', content: '숲을 걸었다.' })
    renderHashApp('/more/stats')
    await user.click(await screen.findByRole('button', { name: '기차, 꿈 2편에 나옴' }))

    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('기차')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(2)
    const listIdx = idx()

    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx))
    expect(screen.getByTestId('journal-search')).toHaveValue('기차')

    // 검색어를 지우고 달력에 다녀와도, 처음에 받은 낱말이 되살아나지 않아요
    await user.clear(screen.getByTestId('journal-search'))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(3)
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(3)
  })

  it('주소로 바로 연 달력에서 꿈을 열었다 돌아와도, 뒤로 가면 목록으로 나간다 (맴돌지 않는다)', async () => {
    const user = userEvent.setup()
    // 앞선 테스트가 남긴 기록 칸으로 우연히 돌아가지 않도록, 바로 앞 칸을 홈으로 둡니다
    window.location.hash = '#/'
    seedDream({ date: '2026-12-02', title: '숲속', content: '숲을 걸었다' })
    renderHashApp('/journal/calendar')
    await screen.findByTestId('calendar-screen')

    await user.click(day('2026-12-02'))
    await user.click(screen.getByTestId('dream-card'))
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()

    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/journal'))

    // 기록 화면에 다녀온 경우도 같아요
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
  })

  it('주소로 바로 연 달력에서 기록 화면을 열고 닫은 뒤 뒤로 가도 목록으로 나간다', async () => {
    const user = userEvent.setup()
    // 앞선 테스트가 남긴 기록 칸으로 우연히 돌아가지 않도록, 바로 앞 칸을 홈으로 둡니다
    window.location.hash = '#/'
    renderHashApp('/journal/calendar')
    await screen.findByTestId('calendar-screen')
    await user.click(day('2026-12-03'))
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-03')
    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await clickBack(user)
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    await waitFor(() => expect(path()).toBe('/journal'))
  })

  it('달력에서 연 기록 화면에서 아침 알림을 눌러도, 저장 뒤 뒤로 가면 달력으로 돌아온다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '학교 복도', content: '시험을 봤다' })
    renderHashApp('/journal')
    await screen.findByTestId('journal-screen')
    const listIdx = idx()
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(day('2026-12-01'))
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-01')
    await user.type(screen.getByTestId('editor-content'), '숲속을 걸었다')

    await user.click(screen.getByTestId('probe-morning'))
    // 같은 기록 화면이 그대로 있고, 쓰던 내용과 날짜도 그대로예요
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-01')
    expect(screen.getByTestId('editor-content')).toHaveValue('숲속을 걸었다')

    await user.click(screen.getByTestId('editor-save'))
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    await clickBack(user)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    await waitFor(() => expect(idx()).toBe(listIdx + 1))
    expect(pressed()).toEqual(['2026-12-01'])
  })
})
