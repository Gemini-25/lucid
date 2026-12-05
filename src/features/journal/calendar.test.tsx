/**
 * 꿈 달력 (/journal/calendar) 화면 테스트. (MemoryRouter)
 * 실제 브라우저 기록(history)에서의 이동 순서는 calendar.hash.test.tsx 에서 확인합니다.
 */
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import type { DreamInput } from '../../lib/types'
import { DRAFT_KEY } from './draft'
import { CalendarScreen, DreamDetailScreen, DreamEditorScreen, JournalScreen } from './JournalScreen'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

function renderApp(initialEntries: string[], strict = false) {
  const tree: ReactNode = (
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route path="/" element={<div data-testid="home-screen" />} />
        <Route path="/journal" element={<JournalScreen />} />
        <Route path="/journal/calendar" element={<CalendarScreen />} />
        <Route path="/journal/new" element={<DreamEditorScreen />} />
        <Route path="/journal/:id" element={<DreamDetailScreen />} />
        <Route path="/journal/:id/edit" element={<DreamEditorScreen />} />
      </Routes>
      <ToastHost />
      <LocationProbe />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

let clock = 0

/** 적은 순서가 분명하도록 한 편마다 시계를 1분씩 앞으로 돌려서 추가합니다. */
function seedDream(patch: Partial<DreamInput>) {
  const now = Date.now()
  clock += 60_000
  vi.setSystemTime(now - 3_600_000 + clock)
  const dream = actions.addDream({
    date: '2026-12-05',
    title: '',
    content: '꿈 내용',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
    ...patch,
  })
  vi.setSystemTime(now)
  if (!dream) throw new Error('seed failed')
  return dream
}

/** 12월 5일(오늘) 두 편(하나는 자각몽), 12월 2일, 11월 30일, 6월 10일에 한 편씩 */
function seedJournal() {
  const june = seedDream({ date: '2026-06-10', title: '유월의 꿈' })
  const november = seedDream({ date: '2026-11-30', title: '기차역' })
  const second = seedDream({ date: '2026-12-02', title: '학교 복도' })
  const first = seedDream({ date: '2026-12-05', title: '먼저 적은 꿈' })
  const lucid = seedDream({ date: '2026-12-05', title: '나중에 적은 꿈', lucid: true })
  return { june, november, second, first, lucid }
}

function path(): string {
  return screen.getByTestId('location').textContent ?? ''
}

/** 브라우저처럼 돌아갈 기록(history)이 있는 상황 (jsdom 의 MemoryRouter 에서는 window.history 가 늘 한 칸이에요) */
function withHistory(): void {
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
}

function days(): HTMLButtonElement[] {
  return screen.getAllByTestId<HTMLButtonElement>('calendar-day')
}

function day(date: string): HTMLButtonElement {
  const found = days().find((el) => el.getAttribute('data-date') === date)
  if (!found) throw new Error(`${date} 은 지금 보이는 달에 없어요`)
  return found
}

function pressed(): Array<string | null> {
  return days()
    .filter((el) => el.getAttribute('aria-pressed') === 'true')
    .map((el) => el.getAttribute('data-date'))
}

function month(): string {
  return screen.getByTestId('calendar-month').textContent ?? ''
}

function cardTitles(): string[] {
  return screen.queryAllByTestId('dream-card').map((card) => card.querySelector('.journal-card-title')?.textContent ?? '')
}

function rows(): number {
  return within(screen.getByTestId('calendar-grid')).getAllByRole('row').length - 1
}

function nextDay(): void {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  clock = 0
  // 2026년 12월 5일 토요일 아침
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 5, 9, 0, 0))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('꿈 달력: 처음 열었을 때', () => {
  it('이번 달을 보여 주고 오늘이 골라져 있어요', () => {
    seedJournal()
    renderApp(['/journal/calendar'])

    expect(screen.getByTestId('calendar-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '꿈 달력' })).toBeInTheDocument()
    expect(month()).toBe('2026년 12월')
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('꿈 3편 · 자각몽 1회 · 기록한 날 2일')

    const grid = screen.getByRole('table', { name: '2026년 12월 달력' })
    expect(grid).toBe(screen.getByTestId('calendar-grid'))
    const heads = within(grid).getAllByRole('columnheader')
    expect(heads.map((th) => th.textContent)).toEqual(['일', '월', '화', '수', '목', '금', '토'])
    expect(heads.map((th) => th.getAttribute('abbr'))).toEqual([
      '일요일',
      '월요일',
      '화요일',
      '수요일',
      '목요일',
      '금요일',
      '토요일',
    ])
    // 12월 1일은 화요일: 첫 줄의 일·월 칸은 비어 있어요
    expect(rows()).toBe(5)
    const firstRow = within(grid).getAllByRole('row')[1]
    expect(within(firstRow).getAllByRole('cell')).toHaveLength(7)
    expect(within(firstRow).getAllByRole('button')).toHaveLength(5)
    expect(days().map((el) => el.getAttribute('data-date'))).toEqual(
      Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`),
    )

    const today = day('2026-12-05')
    expect(today).toHaveAttribute('aria-current', 'date')
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(pressed()).toEqual(['2026-12-05'])
    expect(days().filter((el) => el.hasAttribute('aria-current'))).toEqual([today])
    expect(within(today).getByTestId('calendar-day-count')).toHaveTextContent('2')
    expect(within(today).getByTestId('calendar-day-lucid')).toBeInTheDocument()
    const other = day('2026-12-02')
    expect(within(other).getByTestId('calendar-day-count')).toHaveTextContent('1')
    expect(within(other).queryByTestId('calendar-day-lucid')).not.toBeInTheDocument()
    expect(within(day('2026-12-04')).queryByTestId('calendar-day-count')).not.toBeInTheDocument()
    expect(screen.getByTestId('calendar-legend')).toHaveTextContent(
      '숫자는 그날 기록한 꿈의 수, 금색 점은 자각몽을 꾼 날이에요.',
    )
  })

  it('날짜 버튼의 이름이 날짜, 요일, 오늘인지, 기록한 편수를 말해 줘요', () => {
    seedJournal()
    renderApp(['/journal/calendar'])
    expect(day('2026-12-05')).toHaveAccessibleName('12월 5일 토요일, 오늘, 꿈 2편, 자각몽 1회')
    expect(day('2026-12-04')).toHaveAccessibleName('12월 4일 금요일, 기록 없음')
    expect(day('2026-12-02')).toHaveAccessibleName('12월 2일 수요일, 꿈 1편')
    expect(day('2026-12-01')).toHaveAccessibleName('12월 1일 화요일, 기록 없음')
    expect(day('2026-12-06')).toHaveAccessibleName('12월 6일 일요일')
    expect(screen.getByRole('button', { name: '12월 5일 토요일, 오늘, 꿈 2편, 자각몽 1회' })).toBe(day('2026-12-05'))
  })

  it('오늘보다 뒤의 날은 누를 수 없어요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])
    const disabled = days().filter((el) => el.disabled)
    expect(disabled).toHaveLength(26)
    expect(disabled[0]).toHaveAttribute('data-date', '2026-12-06')
    expect(days().filter((el) => !el.disabled).map((el) => el.getAttribute('data-date'))).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    await user.click(day('2026-12-06'))
    expect(pressed()).toEqual(['2026-12-05'])
  })

  it('기록이 하나도 없으면 이번 달만 보여 주고, 오늘 꿈을 기록하라고 권해요', () => {
    renderApp(['/journal/calendar'])
    expect(month()).toBe('2026년 12월')
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('이 달에는 기록한 꿈이 없어요.')
    expect(screen.getByTestId('calendar-prev')).toBeDisabled()
    expect(screen.getByTestId('calendar-next')).toBeDisabled()
    expect(pressed()).toEqual(['2026-12-05'])
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('오늘 · 12월 5일 (토)')
    expect(screen.getByTestId('calendar-day-title')).not.toHaveTextContent('편')
    expect(screen.getByTestId('calendar-day-empty')).toHaveTextContent('오늘은 아직 기록한 꿈이 없어요.')
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('오늘 꿈 기록하기')
    expect(screen.queryByTestId('calendar-day-count')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dream-card')).not.toBeInTheDocument()
  })

  it('네 줄짜리 달과 여섯 줄짜리 달도 빠짐없이 그려요', () => {
    // 2026년 2월: 1일이 일요일이고 28일까지
    vi.setSystemTime(new Date(2026, 1, 15, 9, 0, 0))
    const first = renderApp(['/journal/calendar'])
    expect(month()).toBe('2026년 2월')
    expect(rows()).toBe(4)
    expect(days()).toHaveLength(28)
    expect(within(screen.getByTestId('calendar-grid')).getAllByRole('cell')).toHaveLength(28)
    expect(day('2026-02-01')).toHaveAccessibleName('2월 1일 일요일, 기록 없음')
    expect(day('2026-02-28')).toHaveAccessibleName('2월 28일 토요일')
    first.unmount()

    // 2026년 8월: 1일이 토요일이고 31일까지
    vi.setSystemTime(new Date(2026, 7, 15, 9, 0, 0))
    renderApp(['/journal/calendar'])
    expect(month()).toBe('2026년 8월')
    expect(rows()).toBe(6)
    expect(days()).toHaveLength(31)
    expect(within(screen.getByTestId('calendar-grid')).getAllByRole('cell')).toHaveLength(42)
    expect(day('2026-08-01')).toHaveAccessibleName('8월 1일 토요일, 기록 없음')
    expect(day('2026-08-31')).toHaveAccessibleName('8월 31일 월요일')
  })

  it('StrictMode 에서도 경고 없이 열리고, 날짜를 고를 수 있어요', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error')
    seedJournal()
    renderApp(['/journal/calendar'], true)
    expect(pressed()).toEqual(['2026-12-05'])
    await user.click(day('2026-12-02'))
    expect(pressed()).toEqual(['2026-12-02'])
    expect(cardTitles()).toEqual(['학교 복도'])
    await user.click(screen.getByTestId('calendar-prev'))
    expect(month()).toBe('2026년 11월')
    expect(errors).not.toHaveBeenCalled()
  })

  it("하드웨어 뒤로 가기가 찾는 머리줄의 버튼은 '뒤로' 하나뿐이에요 (달 이동 버튼은 머리줄 밖)", () => {
    seedJournal()
    renderApp(['/journal/calendar'])
    const inHeader = document.querySelectorAll('.screen-header .icon-btn')
    expect(inHeader).toHaveLength(1)
    expect(inHeader[0]).toHaveAttribute('aria-label', '뒤로')
    expect(screen.getByTestId('calendar-prev').closest('.screen-header')).toBeNull()
    expect(screen.getByTestId('calendar-next').closest('.screen-header')).toBeNull()
    expect(screen.getByRole('button', { name: '이전 달' })).toBe(screen.getByTestId('calendar-prev'))
    expect(screen.getByRole('button', { name: '다음 달' })).toBe(screen.getByTestId('calendar-next'))
  })
})

describe('꿈 달력: 날짜 고르기', () => {
  it('고른 날의 꿈만, 나중에 적은 것부터 보여 줘요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])

    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('오늘 · 12월 5일 (토) · 꿈 2편')
    expect(cardTitles()).toEqual(['나중에 적은 꿈', '먼저 적은 꿈'])
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('이날 꿈 더 기록하기')
    expect(screen.queryByTestId('calendar-day-empty')).not.toBeInTheDocument()

    await user.click(day('2026-12-02'))
    expect(pressed()).toEqual(['2026-12-02'])
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('12월 2일 (수) · 꿈 1편')
    expect(screen.getByTestId('calendar-day-title')).not.toHaveTextContent('오늘')
    expect(cardTitles()).toEqual(['학교 복도'])

    await user.click(day('2026-12-04'))
    expect(pressed()).toEqual(['2026-12-04'])
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('12월 4일 (금)')
    expect(screen.getByTestId('calendar-day-empty')).toHaveTextContent('이날 기록한 꿈이 없어요.')
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('이날 꿈 기록하기')
    expect(cardTitles()).toEqual([])
    // 오늘 표시는 그대로예요
    expect(day('2026-12-05')).toHaveAttribute('aria-current', 'date')
    expect(day('2026-12-05')).toHaveAttribute('aria-pressed', 'false')
  })

  it('달을 옮기면 고른 날짜가 풀리고, 이번 달로 돌아오면 오늘이 다시 골라져요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])
    await user.click(day('2026-12-02'))

    await user.click(screen.getByTestId('calendar-prev'))
    expect(month()).toBe('2026년 11월')
    expect(screen.getByRole('table', { name: '2026년 11월 달력' })).toBeInTheDocument()
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('꿈 1편 · 자각몽 0회 · 기록한 날 1일')
    expect(pressed()).toEqual([])
    expect(screen.getByTestId('calendar-day-hint')).toHaveTextContent('날짜를 누르면 그날 기록한 꿈을 볼 수 있어요.')
    expect(screen.queryByTestId('calendar-add')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dream-card')).not.toBeInTheDocument()
    // 지난달은 모든 날을 누를 수 있고, 오늘 표시는 없어요
    expect(days()).toHaveLength(30)
    expect(days().some((el) => el.disabled)).toBe(false)
    expect(days().some((el) => el.hasAttribute('aria-current'))).toBe(false)

    await user.click(day('2026-11-30'))
    expect(pressed()).toEqual(['2026-11-30'])
    expect(cardTitles()).toEqual(['기차역'])

    await user.click(screen.getByTestId('calendar-next'))
    expect(month()).toBe('2026년 12월')
    expect(pressed()).toEqual(['2026-12-05'])
    expect(cardTitles()).toEqual(['나중에 적은 꿈', '먼저 적은 꿈'])
  })

  it('가장 오래된 기록이 있는 달부터 이번 달까지만 오갈 수 있어요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])
    const prev = screen.getByTestId('calendar-prev')
    const next = screen.getByTestId('calendar-next')
    expect(next).toBeDisabled()
    expect(prev).toBeEnabled()

    const seen: string[] = []
    for (let i = 0; i < 6; i++) {
      await user.click(prev)
      seen.push(month())
    }
    expect(seen).toEqual(['2026년 11월', '2026년 10월', '2026년 9월', '2026년 8월', '2026년 7월', '2026년 6월'])
    expect(prev).toBeDisabled()
    expect(next).toBeEnabled()
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('꿈 1편 · 자각몽 0회 · 기록한 날 1일')
    await user.click(prev)
    expect(month()).toBe('2026년 6월')

    await user.click(next)
    expect(month()).toBe('2026년 7월')
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('이 달에는 기록한 꿈이 없어요.')
    expect(screen.queryByTestId('calendar-day-count')).not.toBeInTheDocument()
  })

  it('오늘보다 뒤 날짜로 적힌 기록(시간대를 옮긴 경우 등)도 찾아가 볼 수 있어요', async () => {
    const user = userEvent.setup()
    seedJournal()
    seedDream({ date: '2027-01-10', title: '내년의 꿈' })
    seedDream({ date: '2026-12-20', title: '이달 뒤쪽의 꿈' })
    renderApp(['/journal/calendar'])

    // 이번 달: 오늘 뒤의 날이라도 기록이 있으면 누를 수 있어요. 다만 그 날짜로 새로 기록할 수는 없어요.
    expect(day('2026-12-20')).toBeEnabled()
    expect(day('2026-12-20')).toHaveAccessibleName('12월 20일 일요일, 꿈 1편')
    expect(day('2026-12-19')).toBeDisabled()
    await user.click(day('2026-12-20'))
    expect(cardTitles()).toEqual(['이달 뒤쪽의 꿈'])
    expect(screen.queryByTestId('calendar-add')).not.toBeInTheDocument()

    const next = screen.getByTestId('calendar-next')
    expect(next).toBeEnabled()
    await user.click(next)
    expect(month()).toBe('2027년 1월')
    expect(next).toBeDisabled()
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('꿈 1편 · 자각몽 0회 · 기록한 날 1일')
    expect(days().filter((el) => !el.disabled).map((el) => el.getAttribute('data-date'))).toEqual(['2027-01-10'])
    await user.click(day('2027-01-10'))
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('2027년 1월 10일 (일) · 꿈 1편')
    expect(cardTitles()).toEqual(['내년의 꿈'])
    expect(screen.queryByTestId('calendar-add')).not.toBeInTheDocument()
  })
})

describe('꿈 달력: 자정을 넘길 때', () => {
  it("화면을 켜 둔 채 날짜가 바뀌면 '오늘' 표시와 누를 수 있는 날이 따라 바뀌고, 고른 날짜는 그대로예요", () => {
    vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 0))
    seedJournal()
    renderApp(['/journal/calendar'])
    expect(day('2026-12-05')).toHaveAttribute('aria-current', 'date')
    expect(day('2026-12-06')).toBeDisabled()
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('오늘 · 12월 5일 (토) · 꿈 2편')

    vi.setSystemTime(new Date(2026, 11, 6, 0, 1, 0))
    nextDay()
    expect(day('2026-12-06')).toHaveAttribute('aria-current', 'date')
    expect(day('2026-12-06')).toBeEnabled()
    expect(day('2026-12-06')).toHaveAccessibleName('12월 6일 일요일, 오늘, 기록 없음')
    expect(day('2026-12-07')).toBeDisabled()
    expect(day('2026-12-05')).not.toHaveAttribute('aria-current')
    expect(day('2026-12-05')).toHaveAccessibleName('12월 5일 토요일, 꿈 2편, 자각몽 1회')
    expect(pressed()).toEqual(['2026-12-05'])
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('12월 5일 (토) · 꿈 2편')
    expect(screen.getByTestId('calendar-day-title')).not.toHaveTextContent('오늘')
    expect(month()).toBe('2026년 12월')
  })

  it('해가 바뀌어도 보던 달은 그대로 두고, 새 달로 넘어갈 수 있게 돼요', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 0))
    seedDream({ date: '2026-12-31', title: '한 해의 마지막 꿈' })
    renderApp(['/journal/calendar'])
    expect(month()).toBe('2026년 12월')
    expect(screen.getByTestId('calendar-next')).toBeDisabled()
    expect(pressed()).toEqual(['2026-12-31'])

    vi.setSystemTime(new Date(2027, 0, 1, 0, 1, 0))
    nextDay()
    expect(month()).toBe('2026년 12월')
    expect(pressed()).toEqual(['2026-12-31'])
    expect(days().some((el) => el.hasAttribute('aria-current'))).toBe(false)
    expect(days().some((el) => el.disabled)).toBe(false)
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('2026년 12월 31일 (목) · 꿈 1편')
    const next = screen.getByTestId('calendar-next')
    expect(next).toBeEnabled()

    await user.click(next)
    expect(month()).toBe('2027년 1월')
    expect(next).toBeDisabled()
    expect(pressed()).toEqual(['2027-01-01'])
    expect(day('2027-01-01')).toHaveAttribute('aria-current', 'date')
    expect(day('2027-01-01')).toHaveAccessibleName('1월 1일 금요일, 오늘, 기록 없음')
    expect(day('2027-01-02')).toBeDisabled()
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('오늘 꿈 기록하기')
  })
})

describe('꿈 달력: 다른 화면과 오가기', () => {
  it('꿈 일기의 달력 버튼으로 열고, 뒤로 가면 보던 목록(검색어)으로 돌아와요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal'])
    await user.type(screen.getByTestId('journal-search'), '기차')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)

    const open = screen.getByRole('button', { name: '꿈 달력' })
    expect(open).toBe(screen.getByTestId('journal-calendar'))
    await user.click(open)
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal/calendar')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
    expect(screen.getByTestId('journal-search')).toHaveValue('기차')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
  })

  it('기록이 없는 꿈 일기에서도 달력을 열 수 있어요', async () => {
    const user = userEvent.setup()
    renderApp(['/journal'])
    expect(screen.getByTestId('journal-empty')).toBeInTheDocument()
    await user.click(screen.getByTestId('journal-calendar'))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('오늘 꿈 기록하기')
  })

  it('주소로 바로 열어서 돌아갈 곳이 없으면, 뒤로는 꿈 일기로 가요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
  })

  it('꿈을 열어 보고 뒤로 오면, 보던 달과 고른 날짜가 그대로예요', async () => {
    const user = userEvent.setup()
    withHistory()
    const { november } = seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    await user.click(screen.getByTestId('dream-card'))

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${november.id}`)
    expect(screen.getByTestId('detail-title')).toHaveTextContent('기차역')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal/calendar')
    expect(month()).toBe('2026년 11월')
    expect(pressed()).toEqual(['2026-11-30'])
    expect(cardTitles()).toEqual(['기차역'])

    // 달력의 뒤로는 그 앞의 화면(꿈 일기)으로
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
  })

  it('달력에서 연 꿈을 고치고 저장한 뒤 뒤로 가도 달력으로 돌아와요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(day('2026-12-02'))
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-edit'))
    await user.type(await screen.findByTestId('editor-title'), ' 끝')
    await user.click(screen.getByTestId('editor-save'))

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(screen.getByTestId('detail-title')).toHaveTextContent('학교 복도 끝')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(month()).toBe('2026년 12월')
    expect(pressed()).toEqual(['2026-12-02'])
    expect(cardTitles()).toEqual(['학교 복도 끝'])
  })

  it('달력에서 연 꿈을 지우면 달력으로 돌아오고, 그날은 빈 날이 돼요', async () => {
    const user = userEvent.setup()
    withHistory()
    const { november } = seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))

    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(getState().dreams.some((d) => d.id === november.id)).toBe(false)
    expect(month()).toBe('2026년 11월')
    expect(pressed()).toEqual(['2026-11-30'])
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('이 달에는 기록한 꿈이 없어요.')
    expect(screen.getByTestId('calendar-day-empty')).toHaveTextContent('이날 기록한 꿈이 없어요.')
    expect(day('2026-11-30')).toHaveAccessibleName('11월 30일 월요일, 기록 없음')
  })

  it('가장 오래된 달의 마지막 꿈을 지우고 돌아오면, 갈 수 있는 가장 이른 달로 바로잡아요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    const prev = screen.getByTestId('calendar-prev')
    for (let i = 0; i < 6; i++) await user.click(prev)
    expect(month()).toBe('2026년 6월')
    await user.click(day('2026-06-10'))
    await user.click(screen.getByTestId('dream-card'))
    await user.click(await screen.findByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))

    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(month()).toBe('2026년 11월')
    expect(screen.getByTestId('calendar-prev')).toBeDisabled()
    expect(pressed()).toEqual([])
    expect(screen.getByTestId('calendar-day-hint')).toBeInTheDocument()
  })

  it('달력을 나갔다가 새로 들어오면 이번 달, 오늘에서 다시 시작해요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal'])
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    await user.click(screen.getByTestId('calendar-prev'))
    await user.click(day('2026-11-30'))
    expect(month()).toBe('2026년 11월')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await screen.findByTestId('journal-screen')
    await user.click(screen.getByTestId('journal-calendar'))
    await screen.findByTestId('calendar-screen')
    expect(month()).toBe('2026년 12월')
    expect(pressed()).toEqual(['2026-12-05'])
  })

  it('돌아갈 기록이 없는 채로 꿈을 열어도, 뒤로는 달력으로 가요', async () => {
    const user = userEvent.setup()
    seedJournal()
    renderApp(['/journal/calendar'])
    await user.click(day('2026-12-02'))
    await user.click(screen.getByTestId('dream-card'))
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal/calendar')
  })
})

describe('꿈 달력: 고른 날의 꿈 기록하기', () => {
  it('빈 날을 골라 기록하면 그 날짜로 시작하고, 아무것도 쓰지 않고 나오면 묻지도 남기지도 않아요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(day('2026-12-04'))
    await user.click(screen.getByTestId('calendar-add'))

    expect(await screen.findByTestId('dream-editor')).toBeInTheDocument()
    expect(path()).toBe('/journal/new')
    expect(screen.getByTestId('editor-date')).toHaveValue('2026-12-04')
    expect(screen.getByTestId('editor-date')).toHaveAttribute('max', '2026-12-05')
    expect(screen.queryByTestId('editor-draft-notice')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(pressed()).toEqual(['2026-12-04'])
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    expect(getState().dreams).toHaveLength(5)
  })

  it('기록을 저장한 뒤 뒤로 가면 달력으로 돌아오고, 그날에 새 꿈이 보여요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(day('2026-12-01'))
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('이날 꿈 기록하기')
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-01')
    await user.type(screen.getByTestId('editor-title'), '화요일의 꿈')
    await user.click(screen.getByTestId('editor-save'))

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    const saved = getState().dreams.find((d) => d.title === '화요일의 꿈')
    expect(saved?.date).toBe('2026-12-01')
    expect(path()).toBe(`/journal/${saved?.id}`)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal/calendar')
    expect(month()).toBe('2026년 12월')
    expect(pressed()).toEqual(['2026-12-01'])
    expect(cardTitles()).toEqual(['화요일의 꿈'])
    expect(day('2026-12-01')).toHaveAccessibleName('12월 1일 화요일, 꿈 1편')
    expect(screen.getByTestId('calendar-summary')).toHaveTextContent('꿈 4편 · 자각몽 1회 · 기록한 날 3일')
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('이날 꿈 더 기록하기')
  })

  it('쓰다가 버리면 달력으로 돌아오고, 기록도 임시 저장도 남지 않아요', async () => {
    const user = userEvent.setup()
    withHistory()
    seedJournal()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(day('2026-12-03'))
    await user.click(screen.getByTestId('calendar-add'))
    await user.type(await screen.findByTestId('editor-content'), '쓰다 만 꿈')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))

    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(pressed()).toEqual(['2026-12-03'])
    expect(getState().dreams).toHaveLength(5)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("자정을 막 넘겨 화면이 아직 어제를 '오늘' 로 보여 주는 동안에도, '오늘 꿈 기록하기' 는 진짜 오늘 날짜로 열려요", async () => {
    const user = userEvent.setup()
    withHistory()
    vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 40))
    renderApp(['/journal', '/journal/calendar'])
    expect(day('2026-12-05')).toHaveAttribute('aria-current', 'date')

    // 화면은 1분마다 날짜를 다시 확인해요. 그 사이에 자정이 지난 상황
    vi.setSystemTime(new Date(2026, 11, 6, 0, 0, 20))
    expect(screen.getByTestId('calendar-add')).toHaveTextContent('오늘 꿈 기록하기')
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-06')
    expect(screen.getByTestId('editor-date')).toHaveAttribute('max', '2026-12-06')

    // 지난 날을 고른 경우에는 고른 날짜 그대로예요
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await screen.findByTestId('calendar-screen')
    await user.click(day('2026-12-03'))
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-03')
  })

  it('오늘을 골라 기록하면 오늘 날짜로 시작해요', async () => {
    const user = userEvent.setup()
    withHistory()
    renderApp(['/journal', '/journal/calendar'])
    await user.click(screen.getByTestId('calendar-add'))
    expect(await screen.findByTestId('editor-date')).toHaveValue('2026-12-05')
    await user.type(screen.getByTestId('editor-content'), '오늘 아침의 꿈')
    await user.click(screen.getByTestId('editor-save'))
    await screen.findByTestId('dream-detail')
    expect(getState().dreams[0].date).toBe('2026-12-05')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(screen.getByTestId('calendar-day-title')).toHaveTextContent('오늘 · 12월 5일 (토) · 꿈 1편')
  })
})
