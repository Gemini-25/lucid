import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import { DREAM_SIGN_CATEGORIES } from '../../content/techniques'
import { addDays, formatDate, toDateKey, todayKey } from '../../lib/dates'
import { hapticSuccess } from '../../lib/platform'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { DEFAULT_PLAN, type DreamEntry, type DreamInput, type SleepSession, type TechniqueKey } from '../../lib/types'
import { DRAFT_KEY, readDraft } from './draft'
import { DreamDetailScreen, DreamEditorScreen, JournalScreen } from './JournalScreen'
import {
  SIGN_MAX_LEN,
  cardSnippet,
  cardTitle,
  defaultTechniques,
  dreamEditPath,
  dreamPath,
  effectiveDate,
  matchesTerms,
  mergeSigns,
  newDreamDefaults,
  normalizeTags,
  searchTerms,
  signSuggestions,
} from './journal-utils'

vi.mock('../../lib/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/platform')>()
  return { ...actual, hapticSuccess: vi.fn() }
})

const HOUR = 3_600_000

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

/** 알림을 눌렀을 때처럼 화면 밖에서 일어나는 이동을 흉내 냅니다. */
function OutsideNav() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate('/journal/new')}>
      알림으로 새 기록 열기
    </button>
  )
}

function renderApp(initialEntries: string[], initialIndex?: number, strict = false) {
  const tree: ReactNode = (
    <MemoryRouter initialEntries={initialEntries} initialIndex={initialIndex}>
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
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

function dreamInput(patch: Partial<DreamInput> = {}): DreamInput {
  return {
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
  }
}

function seedDream(patch: Partial<DreamInput>) {
  const dream = actions.addDream(dreamInput(patch))
  if (!dream) throw new Error('seed failed')
  return dream
}

function session(endedAt: number | null, techniques: TechniqueKey[]): SleepSession {
  const startedAt = (endedAt ?? Date.now()) - 7 * HOUR
  return {
    id: `s-${startedAt}`,
    startedAt,
    endedAt,
    plan: DEFAULT_PLAN,
    wbtbAt: null,
    cueTimes: [],
    wbtbWokeAt: null,
    backToSleepAt: null,
    techniques,
  }
}

function path(): string {
  return screen.getByTestId('location').textContent ?? ''
}

function readStoredDraft(): Record<string, unknown> | null {
  const raw = localStorage.getItem(DRAFT_KEY)
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : null
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  vi.mocked(hapticSuccess).mockClear()
})

afterEach(() => {
  cleanup()
})

describe('JournalScreen (목록)', () => {
  it('기록이 없으면 안내와 첫 기록 버튼을 보여 준다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal'])

    expect(screen.getByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '꿈 일기' })).toBeInTheDocument()
    const empty = screen.getByTestId('journal-empty')
    expect(within(empty).getByText('아직 기록한 꿈이 없어요')).toBeInTheDocument()
    expect(within(empty).getByText(/가만히 누운 채로/)).toBeInTheDocument()
    expect(screen.queryByTestId('dream-card')).not.toBeInTheDocument()
    expect(screen.queryByTestId('journal-search')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '첫 꿈 기록하기' }))
    expect(await screen.findByTestId('dream-editor')).toBeInTheDocument()
    expect(path()).toBe('/journal/new')
  })

  it('추가 버튼을 누르면 새 기록 화면으로 간다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal'])

    await user.click(screen.getByRole('button', { name: '꿈 기록하기' }))
    expect(await screen.findByRole('heading', { name: '꿈 기록' })).toBeInTheDocument()
    expect(path()).toBe('/journal/new')
  })

  it('카드에 날짜, 제목, 내용, 자각몽 표시, 태그를 보여 주고 누르면 상세로 간다', async () => {
    const user = userEvent.setup()
    const yesterday = toDateKey(addDays(new Date(), -1))
    seedDream({
      date: yesterday,
      title: '',
      content: '\n  바닷속을 걸었다\n물고기가 말을 걸었다',
      tags: ['바다', '물고기', '대화', '넷째'],
    })
    const lucid = seedDream({ title: '하늘을 난 꿈', content: '구름 위를 날았다', lucid: true, vividness: 5, mood: 'joy' })
    renderApp(['/journal'])

    const cards = screen.getAllByTestId('dream-card')
    expect(cards).toHaveLength(2)
    // 최신 날짜가 먼저
    const first = within(cards[0])
    expect(first.getByText('오늘')).toBeInTheDocument()
    expect(first.getByText('하늘을 난 꿈')).toBeInTheDocument()
    expect(first.getByText('구름 위를 날았다')).toBeInTheDocument()
    expect(first.getByText('자각몽')).toBeInTheDocument()
    expect(first.getByRole('img', { name: '선명도 5/5' })).toBeInTheDocument()
    expect(first.getByRole('img', { name: '기분 즐거움' })).toBeInTheDocument()

    const second = within(cards[1])
    expect(second.getByText('어제')).toBeInTheDocument()
    // 제목이 없으면 내용의 첫 줄이 제목 자리에, 나머지가 미리보기에
    expect(second.getByText('바닷속을 걸었다')).toBeInTheDocument()
    expect(second.getByText('물고기가 말을 걸었다')).toBeInTheDocument()
    expect(second.queryByText('자각몽')).not.toBeInTheDocument()
    expect(second.getByText('#바다')).toBeInTheDocument()
    expect(second.getByText('#대화')).toBeInTheDocument()
    expect(second.queryByText('#넷째')).not.toBeInTheDocument()

    expect(screen.getByTestId('journal-summary')).toHaveTextContent('총 2개 · 자각몽 1개')

    await user.click(cards[0])
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${lucid.id}`)
  })

  it('검색어와 자각몽 필터로 목록을 좁힌다', async () => {
    const user = userEvent.setup()
    seedDream({ title: 'Flying over the SEA', content: '끝없이 날았다', lucid: true })
    seedDream({ title: '시험', content: '교실에서 시험을 봤다', tags: ['학교'] })
    seedDream({ title: '옛집', content: '어릴 적 살던 집', dreamSigns: ['돌아가신 할머니'] })
    renderApp(['/journal'])

    expect(screen.getAllByTestId('dream-card')).toHaveLength(3)
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('총 3개 · 자각몽 1개')
    const search = screen.getByTestId('journal-search')
    expect(search).toHaveAttribute('type', 'search')
    expect(search).toHaveAttribute('placeholder', '제목, 내용, 태그 검색')

    // 대소문자 구분 없이 제목 검색
    await user.type(search, 'sea')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('Flying over the SEA')).toBeInTheDocument()
    expect(screen.getByTestId('journal-summary')).toHaveTextContent('검색 결과 1개')

    // 내용 검색
    await user.clear(search)
    await user.type(search, '교실')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('시험')).toBeInTheDocument()

    // 태그 검색
    await user.clear(search)
    await user.type(search, '학교')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('시험')).toBeInTheDocument()

    // 꿈 신호 검색
    await user.clear(search)
    await user.type(search, '할머니')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('옛집')).toBeInTheDocument()

    // 결과 없음
    await user.clear(search)
    await user.type(search, '없는낱말')
    expect(screen.queryByTestId('dream-card')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('journal-no-results')).getByText('검색 결과가 없어요')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '검색어 지우기' }))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(3)

    // 자각몽만 보기
    const filter = screen.getByRole('group', { name: '꿈 종류' })
    await user.click(within(filter).getByRole('button', { name: '자각몽' }))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('Flying over the SEA')).toBeInTheDocument()

    // 필터와 검색어를 함께
    await user.type(search, '시험')
    expect(screen.queryByTestId('dream-card')).not.toBeInTheDocument()
    await user.clear(search)
    await user.click(within(filter).getByRole('button', { name: '전체' }))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(3)
  })

  it('자각몽 기록이 없을 때 자각몽 필터는 안내를 보여 준다', async () => {
    const user = userEvent.setup()
    seedDream({ content: '평범한 꿈' })
    renderApp(['/journal'])

    await user.click(within(screen.getByRole('group', { name: '꿈 종류' })).getByRole('button', { name: '자각몽' }))
    expect(screen.getByText('아직 기록한 자각몽이 없어요')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '전체 보기' }))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
  })

  it('검색 키(Enter)를 누르면 입력 칸에서 포커스가 빠져 키보드가 내려간다', async () => {
    const user = userEvent.setup()
    seedDream({ title: '바다', content: '파도' })
    seedDream({ title: '산', content: '바람' })
    renderApp(['/journal'])

    const search = screen.getByTestId('journal-search')
    await user.type(search, '바다')
    expect(search).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(search).not.toHaveFocus()
    // 검색어와 결과는 그대로
    expect(search).toHaveValue('바다')
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
  })

  it("id 에 '/', '?', '#', '%' 가 들어 있는 기록(가져온 백업)도 상세와 수정 화면이 열린다", async () => {
    const user = userEvent.setup()
    const odd = (id: string, title: string, createdAt: number): DreamEntry => ({
      ...dreamInput({ title, content: `${title} 내용` }),
      id,
      createdAt,
      updatedAt: createdAt,
    })
    const dreams = [odd('a/b', '빗금', 4), odd('q?x#y', '물음표', 3), odd('100%', '퍼센트', 2), odd('한 글', '한글', 1)]
    __resetStoreForTests({ ...getState(), dreams })

    for (const dream of dreams) {
      const view = renderApp(['/journal'])
      await user.click(screen.getByText(dream.title))
      const detail = await screen.findByTestId('dream-detail')
      expect(screen.queryByTestId('journal-not-found')).not.toBeInTheDocument()
      expect(within(detail).getByTestId('detail-title')).toHaveTextContent(dream.title)

      await user.click(screen.getByTestId('detail-edit'))
      expect(await screen.findByTestId('editor-title')).toHaveValue(dream.title)
      await user.type(screen.getByTestId('editor-title'), '!')
      await user.click(screen.getByTestId('editor-save'))
      expect(within(await screen.findByTestId('dream-detail')).getByTestId('detail-title')).toHaveTextContent(
        `${dream.title}!`,
      )
      expect(getState().dreams.find((d) => d.id === dream.id)?.title).toBe(`${dream.title}!`)
      view.unmount()
    }
  })

  it('기록이 많으면 나눠서 보여 준다', async () => {
    const user = userEvent.setup()
    for (let i = 0; i < 55; i++) seedDream({ content: `꿈 ${i}` })
    renderApp(['/journal'])

    expect(screen.getAllByTestId('dream-card')).toHaveLength(50)
    await user.click(screen.getByRole('button', { name: /더 보기/ }))
    expect(screen.getAllByTestId('dream-card')).toHaveLength(55)
    expect(screen.queryByRole('button', { name: /더 보기/ })).not.toBeInTheDocument()
  })
})

describe('DreamEditorScreen (새 기록)', () => {
  it('내용을 쓰고 자각몽을 켜서 저장하면 기록이 생기고 상세 화면으로 간다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal', '/journal/new'], 1)

    expect(screen.getByTestId('dream-editor')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '꿈 기록' })).toBeInTheDocument()
    const save = screen.getByTestId('editor-save')
    expect(save).toBeDisabled()
    expect(screen.getByTestId('editor-date')).toHaveValue(todayKey())
    expect(screen.getByTestId('editor-date')).toHaveAttribute('max', todayKey())
    const content = screen.getByTestId('editor-content')
    expect(content).toHaveFocus()

    await user.type(content, '하늘을 날다가 꿈이라는 걸 알았다')
    expect(save).toBeEnabled()
    const lucid = screen.getByTestId('editor-lucid')
    expect(lucid).toHaveAttribute('aria-checked', 'false')
    await user.click(lucid)
    expect(lucid).toHaveAttribute('aria-checked', 'true')
    await user.click(save)

    const dreams = getState().dreams
    expect(dreams).toHaveLength(1)
    expect(dreams[0]).toMatchObject({
      date: todayKey(),
      title: '',
      content: '하늘을 날다가 꿈이라는 걸 알았다',
      lucid: true,
      vividness: 3,
      mood: 'neutral',
      tags: [],
      dreamSigns: [],
      techniques: [],
    })

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${dreams[0].id}`)
    expect(screen.getByTestId('detail-content')).toHaveTextContent('하늘을 날다가 꿈이라는 걸 알았다')
    expect(screen.getByText('축하해요! 자각몽을 기록했어요')).toBeInTheDocument()
    expect(hapticSuccess).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    // 상세에서 뒤로 가면 목록으로
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
  })

  it('제목, 선명도, 기분, 꿈 신호, 태그, 기법을 함께 저장하고 내 꿈 신호에 합친다', async () => {
    const user = userEvent.setup()
    actions.updateSettings({ mySigns: ['낯선 교실'] })
    renderApp(['/journal/new'])

    await user.type(screen.getByTestId('editor-title'), '  시험 보는 꿈 ')
    await user.type(screen.getByTestId('editor-content'), '답안지가 자꾸 바뀌었다')
    await user.click(screen.getByRole('button', { name: '선명도 4점' }))
    const moods = screen.getByTestId('editor-moods')
    await user.click(within(moods).getByRole('button', { name: '불안' }))
    expect(within(moods).getByRole('button', { name: '불안' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(moods).getByRole('button', { name: '보통' })).toHaveAttribute('aria-pressed', 'false')

    const signs = screen.getByTestId('editor-signs')
    // 내 꿈 신호가 추천으로 나온다
    await user.click(within(signs).getByRole('button', { name: '+ 낯선 교실' }))
    await user.type(within(signs).getByRole('textbox', { name: '꿈 신호' }), '글자가 바뀐다{Enter}')
    expect(within(signs).getByRole('button', { name: '글자가 바뀐다 삭제' })).toBeInTheDocument()

    const tags = screen.getByTestId('editor-tags')
    await user.type(within(tags).getByRole('textbox', { name: '태그' }), '#학교, 시험')
    await user.click(within(tags).getByRole('button', { name: '추가' }))
    expect(within(tags).getByRole('button', { name: '학교 삭제' })).toBeInTheDocument()
    expect(within(tags).getByRole('button', { name: '시험 삭제' })).toBeInTheDocument()

    const techniques = screen.getByTestId('editor-techniques')
    await user.click(within(techniques).getByRole('button', { name: 'WBTB' }))
    await user.click(within(techniques).getByRole('button', { name: 'MILD' }))
    await user.click(within(techniques).getByRole('button', { name: '현실 확인' }))
    await user.click(within(techniques).getByRole('button', { name: '현실 확인' }))

    await user.click(screen.getByTestId('editor-save'))

    const dreams = getState().dreams
    expect(dreams).toHaveLength(1)
    expect(dreams[0]).toMatchObject({
      title: '시험 보는 꿈',
      content: '답안지가 자꾸 바뀌었다',
      lucid: false,
      vividness: 4,
      mood: 'anxious',
      dreamSigns: ['낯선 교실', '글자가 바뀐다'],
      tags: ['학교', '시험'],
      techniques: ['mild', 'wbtb'],
    })
    expect(getState().settings.mySigns).toEqual(['낯선 교실', '글자가 바뀐다'])
    expect(await screen.findByText('꿈을 기록했어요')).toBeInTheDocument()
    expect(hapticSuccess).not.toHaveBeenCalled()

    const detail = await screen.findByTestId('dream-detail')
    expect(within(detail).getByTestId('detail-title')).toHaveTextContent('시험 보는 꿈')
    expect(within(screen.getByTestId('detail-signs')).getByText('글자가 바뀐다')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-tags')).getByText('#학교')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-techniques')).getByText('MILD')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-techniques')).getByText('WBTB')).toBeInTheDocument()
  })

  it('저장 버튼을 연달아 눌러도 한 번만 기록한다', async () => {
    renderApp(['/journal/new'])
    fireEvent.change(screen.getByTestId('editor-content'), { target: { value: '한 번만 저장될 꿈' } })
    fireEvent.change(
      within(screen.getByTestId('editor-signs')).getByRole('textbox', { name: '꿈 신호' }),
      { target: { value: '두 번 눌림' } },
    )
    fireEvent.click(within(screen.getByTestId('editor-signs')).getByRole('button', { name: '추가' }))

    const save = screen.getByTestId<HTMLButtonElement>('editor-save')
    // 화면이 다시 그려지기 전에 같은 버튼이 두 번 눌린 경우
    act(() => {
      save.click()
      save.click()
    })

    expect(getState().dreams).toHaveLength(1)
    expect(getState().settings.mySigns).toEqual(['두 번 눌림'])
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(screen.getAllByText('꿈을 기록했어요')).toHaveLength(1)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('제목과 내용이 모두 비어 있으면 저장할 수 없다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal/new'])

    const save = screen.getByTestId('editor-save')
    await user.type(screen.getByTestId('editor-content'), '   ')
    await user.click(screen.getByTestId('editor-lucid'))
    expect(save).toBeDisabled()
    await user.type(screen.getByTestId('editor-title'), '제목만')
    expect(save).toBeEnabled()
    await user.click(save)
    expect(getState().dreams).toHaveLength(1)
    expect(getState().dreams[0].title).toBe('제목만')
  })

  it('날짜를 지우면 오늘로 돌아가고, 고른 날짜로 저장한다', async () => {
    const user = userEvent.setup()
    const twoDaysAgo = toDateKey(addDays(new Date(), -2))
    renderApp(['/journal/new'])

    const date = screen.getByTestId('editor-date')
    fireEvent.change(date, { target: { value: twoDaysAgo } })
    expect(date).toHaveValue(twoDaysAgo)
    fireEvent.change(date, { target: { value: '' } })
    expect(date).toHaveValue(todayKey())
    fireEvent.change(date, { target: { value: twoDaysAgo } })

    await user.type(screen.getByTestId('editor-content'), '그저께 꾼 꿈')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams[0].date).toBe(twoDaysAgo)
    expect(await screen.findByRole('heading', { name: formatDate(twoDaysAgo, true) })).toBeInTheDocument()
  })

  it('미래 날짜는 오늘로 바로잡는다', async () => {
    const user = userEvent.setup()
    const tomorrow = toDateKey(addDays(new Date(), 1))
    renderApp(['/journal/new'])

    const date = screen.getByTestId('editor-date')
    fireEvent.change(date, { target: { value: tomorrow } })
    fireEvent.blur(date)
    expect(date).toHaveValue(todayKey())

    fireEvent.change(date, { target: { value: tomorrow } })
    await user.type(screen.getByTestId('editor-content'), '내일의 꿈')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams[0].date).toBe(todayKey())
  })

  it('방금 끝난 수면 세션의 기법을 기본으로 고른다', async () => {
    const user = userEvent.setup()
    __resetStoreForTests({
      ...getState(),
      sessions: [session(Date.now() - 40 * HOUR, ['ssild']), session(Date.now() - HOUR, ['wbtb', 'cue'])],
    })
    renderApp(['/journal/new'])

    const techniques = screen.getByTestId('editor-techniques')
    expect(within(techniques).getByRole('button', { name: 'WBTB' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(techniques).getByRole('button', { name: '소리 신호' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(techniques).getByRole('button', { name: 'SSILD' })).toHaveAttribute('aria-pressed', 'false')

    await user.type(screen.getByTestId('editor-content'), '알람 뒤에 꾼 꿈')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams[0].techniques).toEqual(['wbtb', 'cue'])
  })

  it('안내 콘텐츠의 꿈 신호 예시를 추천으로 보여 준다', () => {
    renderApp(['/journal/new'])
    const example = DREAM_SIGN_CATEGORIES.flatMap((c) => c.examples).find(
      (e) => e.trim() !== '' && e.trim().length <= SIGN_MAX_LEN,
    )
    if (example === undefined) return
    const signs = screen.getByTestId('editor-signs')
    expect(within(signs).getByRole('button', { name: `+ ${example.trim()}` })).toBeInTheDocument()
  })
})

describe('DreamEditorScreen (임시 저장)', () => {
  it('쓰던 내용을 잠시 뒤 임시 저장하고, 다시 열면 불러온다', async () => {
    const user = userEvent.setup()
    const first = renderApp(['/journal/new'])

    expect(screen.queryByTestId('editor-draft-notice')).not.toBeInTheDocument()
    await user.type(screen.getByTestId('editor-title'), '쓰다 만 꿈')
    await user.type(screen.getByTestId('editor-content'), '숲속을 걷고 있었다')
    await user.click(screen.getByTestId('editor-lucid'))
    await user.click(within(screen.getByTestId('editor-moods')).getByRole('button', { name: '평온' }))

    // 화면을 떠나지 않아도 잠시 뒤 저장된다 (디바운스)
    await waitFor(() => expect(readStoredDraft()).toMatchObject({ content: '숲속을 걷고 있었다', mood: 'calm' }), {
      timeout: 3000,
    })
    first.unmount()

    renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-title')).toHaveValue('쓰다 만 꿈')
    expect(screen.getByTestId('editor-content')).toHaveValue('숲속을 걷고 있었다')
    expect(screen.getByTestId('editor-lucid')).toHaveAttribute('aria-checked', 'true')
    expect(within(screen.getByTestId('editor-moods')).getByRole('button', { name: '평온' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByTestId('editor-draft-notice')).toBeInTheDocument()
    expect(screen.getByTestId('editor-save')).toBeEnabled()
    expect(getState().dreams).toHaveLength(0)
  })

  it('화면을 바로 떠나도 쓰던 내용을 남긴다', async () => {
    const user = userEvent.setup()
    const first = renderApp(['/journal/new'])
    await user.type(screen.getByTestId('editor-content'), '금방 사라질 뻔한 꿈')
    first.unmount()

    expect(readStoredDraft()).toMatchObject({ content: '금방 사라질 뻔한 꿈' })
    renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-content')).toHaveValue('금방 사라질 뻔한 꿈')
  })

  it('아무것도 쓰지 않았으면 임시 저장을 남기지 않는다', () => {
    const first = renderApp(['/journal/new'])
    first.unmount()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('불러온 임시 저장을 저장하면 기록이 되고 임시 저장은 지워진다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ title: '', content: '불러온 꿈', lucid: true, vividness: 5 }))
    renderApp(['/journal/new'])

    expect(screen.getByTestId('editor-content')).toHaveValue('불러온 꿈')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams).toHaveLength(1)
    expect(getState().dreams[0]).toMatchObject({ content: '불러온 꿈', lucid: true, vividness: 5, mood: 'neutral' })
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    // 저장 뒤 화면이 바뀌어도 임시 저장이 다시 생기지 않는다
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('깨진 임시 저장은 무시한다', () => {
    localStorage.setItem(DRAFT_KEY, '{"content": "깨진')
    const first = renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-content')).toHaveValue('')
    expect(screen.queryByTestId('editor-draft-notice')).not.toBeInTheDocument()
    first.unmount()

    localStorage.setItem(DRAFT_KEY, JSON.stringify(['배열']))
    const second = renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-content')).toHaveValue('')
    second.unmount()

    // 타입이 맞지 않는 항목은 기본값으로
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ content: 42, title: '제목은 멀쩡', date: 'nope', mood: 'angry', vividness: 99, tags: 'x', lucid: 'yes' }),
    )
    renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-title')).toHaveValue('제목은 멀쩡')
    expect(screen.getByTestId('editor-content')).toHaveValue('')
    expect(screen.getByTestId('editor-date')).toHaveValue(todayKey())
    expect(screen.getByTestId('editor-lucid')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: '선명도 5점' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByTestId('editor-moods')).getByRole('button', { name: '보통' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('오늘 것이 아닌 임시 저장을 불러오면 그 날짜를 알려 준다', () => {
    const yesterday = toDateKey(addDays(new Date(), -1))
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ date: yesterday, content: '어제 쓰다 만 꿈' }))
    const first = renderApp(['/journal/new'])
    expect(screen.getByTestId('editor-date')).toHaveValue(yesterday)
    expect(screen.getByTestId('editor-draft-notice')).toHaveTextContent('어제 날짜로 쓰다 만 기록을 불러왔어요.')
    first.unmount()

    localStorage.setItem(DRAFT_KEY, JSON.stringify({ date: todayKey(), content: '오늘 쓰다 만 꿈' }))
    renderApp(['/journal/new'])
    const notice = screen.getByTestId('editor-draft-notice')
    expect(notice).toHaveTextContent('쓰다 만 기록을 불러왔어요.')
    expect(notice).not.toHaveTextContent('날짜로')
  })

  it('불러온 내용을 버리고 새로 쓸 수 있다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ content: '예전에 쓰던 꿈' }))
    renderApp(['/journal/new'])

    await user.click(screen.getByTestId('editor-draft-reset'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))
    expect(screen.getByTestId('editor-content')).toHaveValue('')
    expect(screen.queryByTestId('editor-draft-notice')).not.toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    expect(screen.getByTestId('dream-editor')).toBeInTheDocument()
    expect(screen.getByTestId('editor-save')).toBeDisabled()

    // 비운 뒤에는 묻지 않고 나간다
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('불러온 내용을 건드리지 않고 나가면 임시 저장은 그대로 남는다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ content: '나중에 이어 쓸 꿈' }))
    const first = renderApp(['/journal', '/journal/new'], 1)

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(readStoredDraft()).toMatchObject({ content: '나중에 이어 쓸 꿈' })
    first.unmount()

    // 이어 쓰다가 버리면 임시 저장도 지워진다
    renderApp(['/journal', '/journal/new'], 1)
    await user.type(screen.getByTestId('editor-content'), ' 이어서')
    expect(screen.getByTestId('editor-content')).toHaveValue('나중에 이어 쓸 꿈 이어서')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('수정 화면은 임시 저장을 쓰지도 불러오지도 않는다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({ title: '원래 제목', content: '원래 내용' })
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ content: '새 기록의 임시 저장' }))
    const view = renderApp([`/journal/${dream.id}/edit`])

    expect(screen.getByTestId('editor-content')).toHaveValue('원래 내용')
    await user.type(screen.getByTestId('editor-content'), ' 추가')
    view.unmount()
    expect(readStoredDraft()).toMatchObject({ content: '새 기록의 임시 저장' })
  })
})

describe('DreamEditorScreen (나가기)', () => {
  it('바뀐 내용이 있으면 버릴지 묻고, 취소하면 계속 쓴다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal', '/journal/new'], 1)

    await user.type(screen.getByTestId('editor-content'), '쓰는 중')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    const dialog = screen.getByTestId('confirm-dialog')
    expect(within(dialog).getByText('작성 중인 내용을 버릴까요?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('editor-content')).toHaveValue('쓰는 중')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
    expect(getState().dreams).toHaveLength(0)
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it('바뀐 내용이 없으면 바로 나간다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal', '/journal/new'], 1)

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
  })
})

describe('DreamEditorScreen (수정)', () => {
  it('상세에서 수정으로 들어가 고치면 기록이 바뀌고 상세로 돌아온다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({
      title: '원래 제목',
      content: '원래 내용',
      mood: 'joy',
      vividness: 2,
      tags: ['바다'],
      dreamSigns: ['물속에서 숨쉬기'],
      techniques: ['mild'],
    })
    renderApp(['/journal', `/journal/${dream.id}`], 1)

    await user.click(screen.getByTestId('detail-edit'))
    expect(await screen.findByRole('heading', { name: '꿈 수정' })).toBeInTheDocument()
    expect(path()).toBe(`/journal/${dream.id}/edit`)
    const title = screen.getByTestId('editor-title')
    const content = screen.getByTestId('editor-content')
    expect(title).toHaveValue('원래 제목')
    expect(content).toHaveValue('원래 내용')
    expect(content).not.toHaveFocus()
    expect(screen.getByRole('button', { name: '선명도 2점' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByTestId('editor-moods')).getByRole('button', { name: '즐거움' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(screen.getByTestId('editor-techniques')).getByRole('button', { name: 'MILD' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(screen.getByTestId('editor-tags')).getByRole('button', { name: '바다 삭제' })).toBeInTheDocument()

    await user.clear(title)
    await user.type(title, '고친 제목')
    await user.type(content, '에 덧붙임')
    await user.click(screen.getByTestId('editor-lucid'))
    await user.click(within(screen.getByTestId('editor-tags')).getByRole('button', { name: '바다 삭제' }))
    await user.type(within(screen.getByTestId('editor-signs')).getByRole('textbox', { name: '꿈 신호' }), '새 신호{Enter}')
    await user.click(screen.getByTestId('editor-save'))

    const dreams = getState().dreams
    expect(dreams).toHaveLength(1)
    expect(dreams[0]).toMatchObject({
      id: dream.id,
      createdAt: dream.createdAt,
      title: '고친 제목',
      content: '원래 내용에 덧붙임',
      lucid: true,
      mood: 'joy',
      vividness: 2,
      tags: [],
      dreamSigns: ['물속에서 숨쉬기', '새 신호'],
      techniques: ['mild'],
    })
    expect(getState().settings.mySigns).toEqual(['물속에서 숨쉬기', '새 신호'])

    const detail = await screen.findByTestId('dream-detail')
    expect(path()).toBe(`/journal/${dream.id}`)
    expect(within(detail).getByTestId('detail-title')).toHaveTextContent('고친 제목')
    expect(screen.getByText('수정했어요')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    // 상세에서 뒤로 가면 목록으로
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
  })

  it('수정 화면을 바로 열어도 저장하면 상세로 간다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({ content: '원래 내용' })
    renderApp([`/journal/${dream.id}/edit`])

    await user.type(screen.getByTestId('editor-title'), '새 제목')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams[0].title).toBe('새 제목')
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${dream.id}`)
  })

  it('수정 중에 나가려 하면 버릴지 묻고, 버리면 기록은 그대로다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({ title: '그대로', content: '원래 내용' })
    renderApp(['/journal', `/journal/${dream.id}`], 1)

    await user.click(screen.getByTestId('detail-edit'))
    await user.type(await screen.findByTestId('editor-title'), ' 바꿈')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '버리기' }))

    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(path()).toBe(`/journal/${dream.id}`)
    expect(getState().dreams[0].title).toBe('그대로')
    expect(getState().dreams[0].updatedAt).toBe(dream.updatedAt)
  })

  it('없는 기록을 수정하려 하면 안내를 보여 준다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal/does-not-exist/edit'])

    expect(screen.getByTestId('dream-editor')).toBeInTheDocument()
    expect(within(screen.getByTestId('journal-not-found')).getByText('기록을 찾을 수 없어요')).toBeInTheDocument()
    expect(screen.queryByTestId('editor-save')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '꿈 일기로 돌아가기' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
  })
})

describe('DreamEditorScreen (화면 밖에서 일어난 이동)', () => {
  it('수정 중에 새 기록 화면으로 넘어가면 빈 폼으로 시작한다', async () => {
    const user = userEvent.setup()
    const dream = seedDream({ title: '예전 꿈', content: '예전 내용', lucid: true })
    renderApp([`/journal/${dream.id}/edit`])

    expect(screen.getByTestId('editor-title')).toHaveValue('예전 꿈')
    await user.click(screen.getByRole('button', { name: '알림으로 새 기록 열기' }))

    expect(await screen.findByRole('heading', { name: '꿈 기록' })).toBeInTheDocument()
    expect(screen.getByTestId('editor-title')).toHaveValue('')
    expect(screen.getByTestId('editor-content')).toHaveValue('')
    expect(screen.getByTestId('editor-lucid')).toHaveAttribute('aria-checked', 'false')
    expect(getState().dreams[0]).toMatchObject({ title: '예전 꿈', content: '예전 내용' })
  })

  it('새 기록을 쓰는 중에 같은 화면으로 다시 이동해도 쓰던 내용이 남는다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal/new'])

    await user.type(screen.getByTestId('editor-content'), '쓰던 내용')
    await user.click(screen.getByRole('button', { name: '알림으로 새 기록 열기' }))
    expect(screen.getByTestId('editor-content')).toHaveValue('쓰던 내용')
    await user.click(screen.getByTestId('editor-save'))
    expect(getState().dreams).toHaveLength(1)
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
  })
})

describe('DreamDetailScreen (상세)', () => {
  it('기록의 내용을 모두 보여 준다', () => {
    const dream = seedDream({
      title: '',
      content: '첫 줄\n  둘째 줄',
      lucid: true,
      mood: 'fear',
      vividness: 4,
      tags: ['추락'],
      dreamSigns: ['떨어진다'],
      techniques: ['reality-check', 'ssild'],
    })
    renderApp([`/journal/${dream.id}`])

    expect(screen.getByRole('heading', { name: formatDate(dream.date, true) })).toBeInTheDocument()
    expect(screen.getByTestId('detail-title')).toHaveTextContent('제목 없는 꿈')
    const content = screen.getByTestId('detail-content')
    expect(content).toHaveClass('pre-wrap')
    expect(content.textContent).toBe('첫 줄\n  둘째 줄')
    expect(screen.getByText('자각몽')).toBeInTheDocument()
    expect(screen.getByText('무서움')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '선명도 4/5' })).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-signs')).getByText('떨어진다')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-tags')).getByText('#추락')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-techniques')).getByText('현실 확인')).toBeInTheDocument()
    expect(within(screen.getByTestId('detail-techniques')).getByText('SSILD')).toBeInTheDocument()
    expect(screen.getByTestId('detail-times')).toHaveTextContent('에 기록')
    expect(screen.getByRole('button', { name: '수정' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '삭제' })).toBeInTheDocument()
  })

  it('비어 있는 항목은 숨긴다', () => {
    const dream = seedDream({ title: '제목만 있는 꿈' })
    renderApp([`/journal/${dream.id}`])

    expect(screen.getByTestId('detail-title')).toHaveTextContent('제목만 있는 꿈')
    expect(screen.queryByTestId('detail-content')).not.toBeInTheDocument()
    expect(screen.queryByTestId('detail-signs')).not.toBeInTheDocument()
    expect(screen.queryByTestId('detail-tags')).not.toBeInTheDocument()
    expect(screen.queryByTestId('detail-techniques')).not.toBeInTheDocument()
    expect(screen.queryByText('자각몽')).not.toBeInTheDocument()
  })

  it('삭제는 확인을 거친 뒤에만 지운다', async () => {
    const user = userEvent.setup()
    const keep = seedDream({ title: '남는 꿈', content: '남는다' })
    const gone = seedDream({ title: '지울 꿈', content: '지운다' })
    renderApp(['/journal', `/journal/${gone.id}`], 1)

    await user.click(screen.getByTestId('detail-delete'))
    const dialog = screen.getByTestId('confirm-dialog')
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(getState().dreams).toHaveLength(2)

    await user.click(screen.getByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))

    expect(getState().dreams.map((d) => d.id)).toEqual([keep.id])
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
    expect(screen.getByText('삭제했어요')).toBeInTheDocument()
    expect(screen.queryByText('기록을 찾을 수 없어요')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('dream-card')).toHaveLength(1)
    expect(screen.getByText('남는 꿈')).toBeInTheDocument()
  })

  it('없는 기록이면 안내와 돌아가기 버튼을 보여 준다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal/does-not-exist'])

    expect(screen.getByTestId('dream-detail')).toBeInTheDocument()
    expect(within(screen.getByTestId('journal-not-found')).getByText('기록을 찾을 수 없어요')).toBeInTheDocument()
    expect(screen.queryByTestId('detail-edit')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '꿈 일기로 돌아가기' }))
    expect(await screen.findByTestId('journal-screen')).toBeInTheDocument()
    expect(path()).toBe('/journal')
  })
})

describe('StrictMode (효과가 두 번 실행되어도 안전하다)', () => {
  it('새 기록은 한 번만 저장되고 임시 저장도 정리된다', async () => {
    const user = userEvent.setup()
    renderApp(['/journal', '/journal/new'], 1, true)

    await user.type(screen.getByTestId('editor-content'), '엄격 모드의 꿈')
    await user.click(screen.getByTestId('editor-lucid'))
    await user.click(screen.getByTestId('editor-save'))

    expect(getState().dreams).toHaveLength(1)
    expect(await screen.findByTestId('dream-detail')).toBeInTheDocument()
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    expect(hapticSuccess).toHaveBeenCalledTimes(1)

    await user.click(screen.getByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))
    expect(getState().dreams).toHaveLength(0)
    expect(await screen.findByTestId('journal-empty')).toBeInTheDocument()
  })

  it('임시 저장을 불러오고, 화면을 떠나도 그대로 둔다', async () => {
    const user = userEvent.setup()
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ content: '엄격 모드의 임시 저장', lucid: true }))
    const view = renderApp(['/journal/new'], undefined, true)

    expect(screen.getByTestId('editor-content')).toHaveValue('엄격 모드의 임시 저장')
    expect(screen.getByTestId('editor-draft-notice')).toBeInTheDocument()
    await user.type(screen.getByTestId('editor-title'), '제목')
    view.unmount()
    expect(readStoredDraft()).toMatchObject({ title: '제목', content: '엄격 모드의 임시 저장', lucid: true })
  })
})

describe('journal-utils', () => {
  it('cardTitle / cardSnippet', () => {
    expect(cardTitle({ title: ' 제목 ', content: '내용' })).toBe('제목')
    expect(cardTitle({ title: '', content: '\n\n  첫 줄  \n둘째' })).toBe('첫 줄')
    expect(cardTitle({ title: '', content: '   ' })).toBe('제목 없는 꿈')
    const long = '가'.repeat(60)
    expect(cardTitle({ title: '', content: long })).toBe(`${'가'.repeat(40)}…`)

    expect(cardSnippet({ title: '제목', content: '첫 줄\n\n둘째   줄' })).toBe('첫 줄 둘째 줄')
    expect(cardSnippet({ title: '', content: '첫 줄\n둘째 줄' })).toBe('둘째 줄')
    expect(cardSnippet({ title: '', content: '한 줄뿐' })).toBe('')
    expect(cardSnippet({ title: '', content: '' })).toBe('')
    // 첫 줄이 제목에서 잘렸으면 미리보기는 처음부터
    expect(cardSnippet({ title: '', content: long }).startsWith('가'.repeat(41))).toBe(true)
    // 이모지가 중간에서 깨지지 않는다
    expect(cardTitle({ title: '', content: '🌙'.repeat(50) })).toBe(`${'🌙'.repeat(40)}…`)
  })

  it('matchesTerms: 모든 낱말이 들어 있어야 하고 대소문자와 #을 무시한다', () => {
    const dream = seedDream({ title: 'Ocean Trip', content: '고래를 봤다', tags: ['바다'], dreamSigns: ['물속 호흡'] })
    expect(matchesTerms(dream, searchTerms(''))).toBe(true)
    expect(matchesTerms(dream, searchTerms('   '))).toBe(true)
    expect(matchesTerms(dream, searchTerms('OCEAN'))).toBe(true)
    expect(matchesTerms(dream, searchTerms('ocean 고래'))).toBe(true)
    expect(matchesTerms(dream, searchTerms('#바다'))).toBe(true)
    expect(matchesTerms(dream, searchTerms('호흡'))).toBe(true)
    expect(matchesTerms(dream, searchTerms('ocean 사막'))).toBe(false)
  })

  it('normalizeTags: 쉼표로 나누고 #과 중복을 없앤다', () => {
    expect(normalizeTags(['#바다', '바다', ' 학교 , #시험,, ', '##'])).toEqual(['바다', '학교', '시험'])
    expect(normalizeTags(['가'.repeat(25)])).toEqual(['가'.repeat(20)])
    expect(normalizeTags(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(20)
  })

  it('mergeSigns: 중복 없이 합치고 30개를 넘지 않는다', () => {
    expect(mergeSigns(['a'], ['a'])).toBeNull()
    expect(mergeSigns(['a'], [])).toBeNull()
    expect(mergeSigns(['a'], ['b', ' a ', 'b', ''])).toEqual(['a', 'b'])
    const full = Array.from({ length: 30 }, (_, i) => `신호${i}`)
    const merged = mergeSigns(full, ['새 신호'])
    expect(merged).toHaveLength(30)
    expect(merged?.[29]).toBe('새 신호')
    expect(merged).not.toContain('신호0')
  })

  it('defaultTechniques: 최근 세션 → 진행 중인 세션 → 없음', () => {
    const now = Date.now()
    expect(defaultTechniques({ sessions: [], activeSession: null }, now)).toEqual([])
    expect(
      defaultTechniques({ sessions: [session(now - 2 * HOUR, ['cue', 'wbtb'])], activeSession: session(null, ['mild']) }, now),
    ).toEqual(['wbtb', 'cue'])
    expect(
      defaultTechniques({ sessions: [session(now - 19 * HOUR, ['cue'])], activeSession: session(null, ['mild']) }, now),
    ).toEqual(['mild'])
    expect(defaultTechniques({ sessions: [session(now - 19 * HOUR, ['cue'])], activeSession: null }, now)).toEqual([])
    // 순서와 상관없이 가장 늦게 끝난 세션을 고른다
    expect(
      defaultTechniques(
        { sessions: [session(now - HOUR, ['ssild']), session(now - 10 * HOUR, ['mild'])], activeSession: null },
        now,
      ),
    ).toEqual(['ssild'])
  })

  it('effectiveDate: 항상 올바른 날짜 키를 돌려준다', () => {
    const today = todayKey()
    const tomorrow = toDateKey(addDays(new Date(), 1))
    expect(effectiveDate('')).toBe(today)
    expect(effectiveDate(undefined)).toBe(today)
    expect(effectiveDate('2024-02-30')).toBe(today)
    expect(effectiveDate('0002-01-01')).toBe(today)
    expect(effectiveDate(tomorrow)).toBe(today)
    expect(effectiveDate(tomorrow, today, tomorrow)).toBe(tomorrow)
    expect(effectiveDate('2024-02-29')).toBe('2024-02-29')
  })

  it('signSuggestions: 내 꿈 신호가 먼저, 그다음 자주 쓴 신호', () => {
    const a = seedDream({ content: 'a', dreamSigns: ['자주', '가끔'] })
    const b = seedDream({ content: 'b', dreamSigns: ['자주'] })
    const list = signSuggestions(['내 신호'], [a, b])
    expect(list.slice(0, 3)).toEqual(['내 신호', '자주', '가끔'])
    expect(new Set(list).size).toBe(list.length)
    expect(list.every((s) => s.length <= SIGN_MAX_LEN)).toBe(true)
  })

  it('dreamPath / dreamEditPath: id 를 주소에 안전하게 넣는다', () => {
    expect(dreamPath('abc-123')).toBe('/journal/abc-123')
    expect(dreamEditPath('abc-123')).toBe('/journal/abc-123/edit')
    expect(dreamPath('a/b')).toBe('/journal/a%2Fb')
    expect(dreamEditPath('q?x#y')).toBe('/journal/q%3Fx%23y/edit')
    expect(dreamPath('100%')).toBe('/journal/100%25')
  })

  it('readDraft: 없으면 null, 있으면 항목별로 확인한다', () => {
    const defaults = newDreamDefaults({ sessions: [], activeSession: null })
    expect(readDraft(defaults)).toBeNull()
    localStorage.setItem(DRAFT_KEY, 'null')
    expect(readDraft(defaults)).toBeNull()
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        content: '내용',
        techniques: ['wbtb', 'bogus', 'mild'],
        tags: ['#a', 3, 'a', 'b'],
        dreamSigns: [' x ', null],
        vividness: 1.6,
      }),
    )
    expect(readDraft(defaults)).toEqual({
      ...defaults,
      content: '내용',
      techniques: ['mild', 'wbtb'],
      tags: ['a', 'b'],
      dreamSigns: ['x'],
      vividness: 2,
    })
  })
})
