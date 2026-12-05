/**
 * 통계 화면의 '최근 26주 기록'(히트맵)과 '자주 나오는 낱말' 카드.
 * (통계 화면의 나머지는 more.test.tsx 에서 확인합니다)
 */
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetSignFinderForTests } from '../../lib/signFinder'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import type { DreamInput } from '../../lib/types'
import { CalendarScreen } from '../journal/CalendarScreen'
import { DreamDetailScreen } from '../journal/DreamDetailScreen'
import { JournalScreen } from '../journal/JournalScreen'
import { matchesTerms, searchTerms } from '../journal/journal-utils'
import { StatsScreen } from './StatsScreen'

function LocationProbe() {
  const location = useLocation()
  return (
    <>
      <output data-testid="location">{location.pathname}</output>
      <output data-testid="location-state">{JSON.stringify(location.state)}</output>
    </>
  )
}

function renderStats(strict = false) {
  const tree = (
    <MemoryRouter initialEntries={['/more/stats']}>
      <Routes>
        <Route path="/more/stats" element={<StatsScreen />} />
        <Route path="/journal" element={<JournalScreen />} />
        <Route path="/journal/calendar" element={<CalendarScreen />} />
        <Route path="/journal/:id" element={<DreamDetailScreen />} />
        <Route path="*" element={<div data-testid="other-route" />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

function addDream(patch: Partial<DreamInput> = {}) {
  const dream = actions.addDream({
    date: '2026-12-02',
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
  if (!dream) throw new Error('꿈을 추가하지 못했어요')
  return dream
}

function pathname(): string {
  return screen.getByTestId('location').textContent ?? ''
}

/** 브라우저처럼 돌아갈 기록(history)이 있는 상황 (jsdom 의 MemoryRouter 에서는 window.history 가 늘 한 칸이에요) */
function withHistory(): void {
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
}

function cell(date: string): HTMLElement {
  const found = screen.getAllByTestId('stats-heatmap-cell').find((el) => el.getAttribute('data-date') === date)
  if (!found) throw new Error(`${date} 칸이 없어요`)
  return found
}

function wordButtons(): HTMLElement[] {
  return screen.queryAllByTestId('stats-word')
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  __resetSignFinderForTests()
  actions.updateSettings({ onboarded: true })
  // 2026년 12월 2일 수요일 낮
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 2, 13, 0, 0))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('통계: 최근 26주 기록', () => {
  it('26주 × 7일을 그리고, 하루의 편수와 자각몽, 아직 오지 않은 날을 구분해요', () => {
    addDream({ date: '2026-12-02', lucid: true })
    addDream({ date: '2026-12-01' })
    addDream({ date: '2026-12-01' })
    for (let i = 0; i < 3; i++) addDream({ date: '2026-11-30' })
    for (let i = 0; i < 4; i++) addDream({ date: '2026-11-29' })
    addDream({ date: '2026-06-07' })
    // 기간 밖(하루 전)과 오늘보다 뒤 날짜의 기록은 세지 않아요
    addDream({ date: '2026-06-06', lucid: true })
    addDream({ date: '2026-12-04', lucid: true })
    renderStats()

    const card = screen.getByTestId('stats-heatmap')
    expect(within(card).getByRole('heading', { name: '최근 26주 기록' })).toBeInTheDocument()
    const cells = screen.getAllByTestId('stats-heatmap-cell')
    expect(cells).toHaveLength(26 * 7)
    // 세로 한 줄이 한 주: 일요일에서 시작해 토요일에 끝나요
    expect(cells[0]).toHaveAttribute('data-date', '2026-06-07')
    expect(cells[6]).toHaveAttribute('data-date', '2026-06-13')
    expect(cells[7]).toHaveAttribute('data-date', '2026-06-14')
    expect(cells[181]).toHaveAttribute('data-date', '2026-12-05')
    expect(new Set(cells.map((el) => el.getAttribute('data-date'))).size).toBe(182)

    expect(cell('2026-12-02')).toHaveAttribute('data-level', '1')
    expect(cell('2026-12-02')).toHaveAttribute('data-lucid', 'true')
    expect(cell('2026-12-01')).toHaveAttribute('data-level', '2')
    expect(cell('2026-12-01')).not.toHaveAttribute('data-lucid')
    expect(cell('2026-11-30')).toHaveAttribute('data-level', '3')
    expect(cell('2026-11-29')).toHaveAttribute('data-level', '3')
    expect(cell('2026-11-28')).toHaveAttribute('data-level', '0')
    expect(cell('2026-06-07')).toHaveAttribute('data-level', '1')
    // 이번 주의 남은 날(목·금·토)은 비워 둬요. 그날로 적힌 기록이 있어도 마찬가지예요.
    const future = cells.filter((el) => el.hasAttribute('data-future')).map((el) => el.getAttribute('data-date'))
    expect(future).toEqual(['2026-12-03', '2026-12-04', '2026-12-05'])
    for (const date of future) {
      expect(cell(date as string)).not.toHaveAttribute('data-level')
      expect(cell(date as string)).not.toHaveAttribute('data-lucid')
    }
    expect(cells.filter((el) => el.hasAttribute('data-lucid'))).toHaveLength(1)

    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent(
      '6월 7일부터 오늘까지 179일 가운데 5일에 꿈을 기록했어요. 자각몽을 꾼 날은 1일이에요.',
    )
    const months = screen.getAllByTestId('stats-heatmap-month').map((el) => el.textContent)
    expect(months).toHaveLength(26)
    expect(months.filter((m) => m !== '')).toEqual(['7월', '8월', '9월', '10월', '11월'])
    const legend = screen.getByTestId('stats-heatmap-legend')
    for (const label of ['없음', '1편', '2편', '3편 이상', '자각몽을 꾼 날']) expect(legend).toHaveTextContent(label)
    expect(screen.getByTestId('stats-heatmap-caption')).toHaveTextContent(
      '한 칸이 하루, 세로 한 줄이 한 주(일~토)예요. 맨 오른쪽이 이번 주예요.',
    )
  })

  it('칸과 색 설명은 화면 낭독기에 읽히지 않고, 숫자는 문장이, 날마다의 기록은 버튼 하나가 맡아요', () => {
    addDream({ date: '2026-12-02', lucid: true })
    renderStats()
    const card = screen.getByTestId('stats-heatmap')
    const hidden = screen.getByTestId('stats-heatmap-plot').closest('[aria-hidden="true"]')
    expect(hidden).not.toBeNull()
    expect(hidden).toContainElement(screen.getByTestId('stats-heatmap-legend'))
    expect(hidden?.querySelectorAll('button, a, [tabindex]')).toHaveLength(0)
    expect(hidden).not.toContainElement(screen.getByTestId('stats-heatmap-summary'))
    expect(hidden).not.toContainElement(screen.getByTestId('stats-heatmap-open'))
    expect(within(card).getAllByRole('button')).toHaveLength(1)
    expect(within(card).getByRole('button', { name: '달력에서 보기' })).toBe(screen.getByTestId('stats-heatmap-open'))
    // 그림(role="img")은 여전히 주간 막대 차트 하나뿐이에요
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', expect.stringContaining('최근 8주 동안'))
  })

  it('자각몽을 꾼 날이 없으면 그렇게 말하고, 기간 안에 기록이 없으면 없다고 말해요', () => {
    const dream = addDream({ date: '2026-11-30' })
    addDream({ date: '2026-11-30' })
    const { unmount } = renderStats()
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent(
      '6월 7일부터 오늘까지 179일 가운데 1일에 꿈을 기록했어요. 자각몽을 꾼 날은 아직 없어요.',
    )
    // 화면을 켜 둔 채 기록이 바뀌어도 따라 바뀌어요
    act(() => {
      actions.updateDream(dream.id, { lucid: true })
    })
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent('자각몽을 꾼 날은 1일이에요.')
    expect(cell('2026-11-30')).toHaveAttribute('data-lucid', 'true')
    expect(cell('2026-11-30')).toHaveAttribute('data-level', '2')
    unmount()

    // 기간 밖의 기록뿐일 때
    __resetStoreForTests()
    addDream({ date: '2026-06-06', lucid: true })
    addDream({ date: '2025-12-02' })
    renderStats()
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent('6월 7일부터 오늘까지 기록한 꿈이 없어요.')
    expect(screen.getAllByTestId('stats-heatmap-cell').filter((el) => el.getAttribute('data-level') === '0')).toHaveLength(179)
  })

  it('훈련 기록만 있어도 화면이 깨지지 않아요', () => {
    actions.logPractice('ssild', 600)
    renderStats()
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent('6월 7일부터 오늘까지 기록한 꿈이 없어요.')
    expect(screen.getAllByTestId('stats-heatmap-cell')).toHaveLength(182)
    expect(screen.getByTestId('stats-words-empty')).toBeInTheDocument()
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })

  it('화면을 켜 둔 채 토요일에서 일요일로 넘어가면 한 주씩 밀려요', () => {
    vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 0))
    addDream({ date: '2026-12-05', lucid: true })
    renderStats()
    let cells = screen.getAllByTestId('stats-heatmap-cell')
    expect(cells[0]).toHaveAttribute('data-date', '2026-06-07')
    expect(cells[181]).toHaveAttribute('data-date', '2026-12-05')
    expect(cells.filter((el) => el.hasAttribute('data-future'))).toHaveLength(0)
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent(
      '6월 7일부터 오늘까지 182일 가운데 1일에 꿈을 기록했어요. 자각몽을 꾼 날은 1일이에요.',
    )

    vi.setSystemTime(new Date(2026, 11, 6, 0, 1, 0))
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    cells = screen.getAllByTestId('stats-heatmap-cell')
    expect(cells).toHaveLength(182)
    expect(cells[0]).toHaveAttribute('data-date', '2026-06-14')
    expect(cells[175]).toHaveAttribute('data-date', '2026-12-06')
    expect(cells[175]).toHaveAttribute('data-level', '0')
    expect(cells[181]).toHaveAttribute('data-date', '2026-12-12')
    expect(cells.filter((el) => el.hasAttribute('data-future'))).toHaveLength(6)
    expect(cell('2026-12-05')).toHaveAttribute('data-lucid', 'true')
    expect(screen.getByTestId('stats-heatmap-summary')).toHaveTextContent(
      '6월 14일부터 오늘까지 176일 가운데 1일에 꿈을 기록했어요. 자각몽을 꾼 날은 1일이에요.',
    )
  })

  it("'달력에서 보기' 로 꿈 달력을 열고, 뒤로 가면 통계로 돌아와요", async () => {
    const user = userEvent.setup()
    withHistory()
    addDream({ date: '2026-12-01' })
    renderStats()
    await user.click(screen.getByTestId('stats-heatmap-open'))
    expect(await screen.findByTestId('calendar-screen')).toBeInTheDocument()
    expect(pathname()).toBe('/journal/calendar')
    expect(screen.getByTestId('calendar-month')).toHaveTextContent('2026년 12월')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('stats-screen')).toBeInTheDocument()
    expect(pathname()).toBe('/more/stats')
  })
})

/** 바다 5편, 학교 3편, 기차 2편, 등대 2편, 하늘 1편 */
function seedWords(): void {
  addDream({ date: '2026-11-25', content: '하늘을 날았다.' })
  addDream({ date: '2026-11-26', content: '바다에서 헤엄쳤다. 등대에 올라갔다.' })
  addDream({ date: '2026-11-27', content: '바다를 건넜다. 등대가 보였다.' })
  addDream({ date: '2026-11-28', content: '바다가 넓었다. 학교를 헤맸다. 기차가 떠났다.' })
  addDream({ date: '2026-11-29', content: '바다에 갔다. 학교가 컸다. 기차를 탔다.' })
  addDream({ date: '2026-11-30', title: '바다', content: '바다를 봤다. 학교에 갔다.' })
}

describe('통계: 자주 나오는 낱말', () => {
  it('두 편 이상에 나온 낱말을 가나다순으로, 많이 나올수록 크게 보여 줘요', () => {
    seedWords()
    renderStats()
    const card = screen.getByTestId('stats-words')
    expect(within(card).getByRole('heading', { name: '자주 나오는 낱말' })).toBeInTheDocument()
    expect(within(screen.getByTestId('stats-word-cloud')).getAllByRole('listitem')).toHaveLength(4)
    const words = wordButtons()
    expect(words.map((el) => el.textContent)).toEqual(['기차', '등대', '바다', '학교'])
    expect(words.map((el) => el.getAttribute('data-count'))).toEqual(['2', '2', '5', '3'])
    // 가장 많은 횟수(5)가 가장 적은 횟수(2)의 4배가 안 되니 가장 큰 글자까지 키우지는 않아요
    expect(words.map((el) => el.getAttribute('data-step'))).toEqual(['1', '1', '4', '2'])
    expect(words.map((el) => el.getAttribute('aria-label'))).toEqual([
      '기차, 꿈 2편에 나옴',
      '등대, 꿈 2편에 나옴',
      '바다, 꿈 5편에 나옴',
      '학교, 꿈 3편에 나옴',
    ])
    expect(within(card).getByRole('button', { name: '바다, 꿈 5편에 나옴' })).toBe(words[2])
    // 한 편에만 나온 낱말은 없어요
    expect(card).not.toHaveTextContent('하늘')
    expect(screen.getByTestId('stats-words-caption')).toHaveTextContent(
      '두 편 이상의 꿈에 나온 낱말이에요. 글자가 클수록 더 많은 꿈에 나왔어요. 누르면 그 낱말로 꿈 일기를 찾아요.',
    )
    // 자동으로 골라낸 것이라 틀릴 수 있다는 점을 밝혀요
    expect(screen.getByTestId('stats-words-note')).toHaveTextContent(
      '낱말은 글에서 자동으로 골라낸 것이라, 빠지거나 잘못 나뉜 것이 있을 수 있어요.',
    )
    expect(screen.queryByTestId('stats-words-empty')).not.toBeInTheDocument()
  })

  it('나온 편수가 모두 같으면 가운데 크기로 보여 줘요', () => {
    addDream({ content: '기차를 탔다. 등대가 보였다.' })
    addDream({ content: '기차가 떠났다. 등대에 올라갔다.' })
    renderStats()
    expect(wordButtons().map((el) => [el.textContent, el.getAttribute('data-step')])).toEqual([
      ['기차', '3'],
      ['등대', '3'],
    ])
  })

  it('글이 있는 꿈이 300편을 넘으면, 최근 300편만 센다고 밝혀요', () => {
    for (let i = 0; i < 300; i++) addDream({ content: i % 2 === 0 ? '기차를 탔다.' : '기차가 떠났다.' })
    renderStats()
    // 딱 300편이면 모두 센 것이니 평소 문구 그대로예요
    expect(screen.getByTestId('stats-words-caption')).toHaveTextContent(/^두 편 이상의 꿈에 나온 낱말이에요\./)
    expect(wordButtons().map((el) => el.getAttribute('aria-label'))).toEqual(['기차, 꿈 300편에 나옴'])

    act(() => {
      addDream({ content: '기차가 떠났다.' })
    })
    expect(screen.getByTestId('stats-words-caption')).toHaveTextContent(
      '최근 꿈 300편 가운데 두 편 이상에 나온 낱말이에요. 글자가 클수록 더 많은 꿈에 나왔어요. 누르면 그 낱말로 꿈 일기를 찾아요.',
    )
    expect(wordButtons().map((el) => el.getAttribute('aria-label'))).toEqual(['기차, 최근 300편 중 꿈 300편에 나옴'])
  })

  it('최근 300편에 되풀이되는 낱말이 없으면, 기록을 더 하라는 말 대신 최근 300편 기준이라고 말해요', () => {
    // 한 글자 낱말(글)은 고르지 않으니, 되풀이되는 낱말이 하나도 없어요
    for (let i = 0; i < 301; i++) addDream({ content: '글을 썼다.' })
    renderStats()
    expect(screen.getByTestId('stats-words-empty')).toHaveTextContent('최근 꿈 300편 가운데 두 편 이상에 나온 낱말이 없어요.')
    expect(screen.getByTestId('stats-words-empty')).not.toHaveTextContent('꿈을 더 기록하면')
  })

  it('되풀이되는 낱말이 없으면 안내만 보여 주고, 기록이 늘면 낱말이 나타나요', () => {
    addDream({ content: '기차를 탔다.' })
    renderStats()
    expect(screen.getByTestId('stats-words-empty')).toHaveTextContent(
      '아직 두 편 이상의 꿈에 나온 낱말이 없어요. 꿈을 더 기록하면 되풀이되는 낱말이 여기에 모여요.',
    )
    expect(screen.queryByTestId('stats-word-cloud')).not.toBeInTheDocument()
    expect(screen.queryByTestId('stats-words-note')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('stats-words')).queryAllByRole('button')).toHaveLength(0)

    act(() => {
      addDream({ content: '기차가 떠났다.' })
    })
    expect(wordButtons().map((el) => el.textContent)).toEqual(['기차'])
    expect(screen.queryByTestId('stats-words-empty')).not.toBeInTheDocument()
  })

  it('낱말을 누르면 그 낱말로 검색한 꿈 일기가 열리고, 통계에서 말한 편수만큼은 나와요', async () => {
    const user = userEvent.setup()
    seedWords()
    renderStats()
    await user.click(screen.getByRole('button', { name: '바다, 꿈 5편에 나옴' }))

    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(pathname()).toBe('/journal')
    expect(screen.getByTestId('location-state')).toHaveTextContent('{"search":"바다"}')
    expect(screen.getByTestId('journal-search')).toHaveValue('바다')
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('총 6편 · 자각몽 0회 · 검색 결과 5편')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(5)

    // 꿈 하나를 열어 보고 돌아와도 검색은 그대로예요
    await user.click(screen.getAllByTestId('dream-card')[0])
    await screen.findByTestId('dream-detail')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-search')).toHaveValue('바다')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(5)
  })

  it('목록의 검색은 태그와 꿈 신호도 보므로, 낱말의 편수보다 많이 나올 수는 있어도 적게 나오지는 않아요', async () => {
    const user = userEvent.setup()
    seedWords()
    addDream({ date: '2026-12-01', content: '숲을 걸었다.', tags: ['학교'], dreamSigns: ['기차역'] })
    renderStats()
    const claimed = wordButtons().map((el) => [el.textContent ?? '', Number(el.getAttribute('data-count'))] as const)
    expect(claimed).toEqual([
      ['기차', 2],
      ['등대', 2],
      ['바다', 5],
      ['학교', 3],
    ])
    const { dreams } = getState()
    const listed = (word: string): number => dreams.filter((d) => matchesTerms(d, searchTerms(word))).length
    for (const [word, count] of claimed) expect(listed(word), word).toBeGreaterThanOrEqual(count)
    expect(listed('학교')).toBe(4)
    expect(listed('기차')).toBe(3)

    await user.click(screen.getByRole('button', { name: '학교, 꿈 3편에 나옴' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('검색 결과 4편')
  })

  it('StrictMode 에서도 경고 없이 그려져요', () => {
    const errors = vi.spyOn(console, 'error')
    seedWords()
    addDream({ date: '2026-12-02', content: '바다를 봤다.', lucid: true })
    renderStats(true)
    expect(screen.getAllByTestId('stats-heatmap-cell')).toHaveLength(182)
    expect(wordButtons().map((el) => el.textContent)).toEqual(['기차', '등대', '바다', '학교'])
    expect(errors).not.toHaveBeenCalled()
  })
})
