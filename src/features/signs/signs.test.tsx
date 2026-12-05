import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, type InitialEntry } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ToastHost } from '../../components/ui'
import { addDays, formatRelativeDate, toDateKey } from '../../lib/dates'
import { defaultData } from '../../lib/sanitize'
import { __resetSignFinderForTests } from '../../lib/signFinder'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { MY_SIGNS_MAX, type DreamEntry, type Settings } from '../../lib/types'
import { HomeScreen } from '../home/HomeScreen'
import { DreamDetailScreen } from '../journal/DreamDetailScreen'
import { returnByHistoryState, returnsByHistory } from '../journal/journal-utils'
import { SignFinderCard } from './SignFinderCard'
import { SignFinderScreen } from './SignFinderScreen'

// 홈 화면이 알림을 다시 예약하지 않게 합니다. (이 파일은 꿈 신호 카드만 확인해요)
vi.mock('../../lib/sync', () => ({
  resyncAll: vi.fn(() => Promise.resolve()),
}))

/** 찾기 화면이 예시로 꿈을 열 때 넘기는 state (꿈 달력과 함께 쓰는 '기록을 되돌려 돌아가기' 표시) */
const FROM_SIGNS_STATE = returnByHistoryState('/more/signs')

/** 2026년 12월 4일 금요일 오전 8:30 */
const NOW = new Date(2026, 11, 4, 8, 30, 0)

/** i 가 클수록 오래된 꿈 (하루에 한 편, 이틀 전부터) */
function dateOf(i: number): string {
  return toDateKey(addDays(NOW, -(i + 1)))
}

function dream(i: number, content: string, title = ''): DreamEntry {
  const at = NOW.getTime() - (i + 1) * 86_400_000
  return {
    id: `d${i}`,
    date: dateOf(i),
    createdAt: at,
    updatedAt: at,
    title,
    content,
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
  }
}

/** 엘리베이터(4편: d1 d2 d3 d6), 학교(3편: d1 d2 d4), 바다(3편: d3 d5 d7)가 되풀이되는 일기 */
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

/** 거울(3편)이 되풀이되는 꿈 세 편. RECURRING 뒤에 붙이면 후보가 네 개가 됩니다. */
const MIRRORS: readonly string[] = ['거울을 보니 얼굴이 달랐다.', '거울이 깨져 있었다.', '거울에 낯선 방이 비쳤다.']

/** 되풀이되는 낱말이 하나도 없는 일기 */
const SCATTERED: readonly string[] = [
  '하늘을 날았다.',
  '숲길을 걸었다.',
  '기차를 놓쳤다.',
  '피아노를 쳤다.',
  '눈이 내렸다.',
  '동굴에 들어갔다.',
]

function journal(contents: readonly string[]): DreamEntry[] {
  return contents.map((content, index) => dream(index + 1, content))
}

function seed(dreams: DreamEntry[], settings: Partial<Settings> = {}): void {
  const base = defaultData()
  __resetStoreForTests({ ...base, dreams, settings: { ...base.settings, onboarded: true, ...settings } })
}

function LocationProbe() {
  const location = useLocation()
  return (
    <div data-testid="location" data-state={JSON.stringify(location.state)}>
      {location.pathname}
    </div>
  )
}

function renderApp(entries: InitialEntry[], { index, strict = false }: { index?: number; strict?: boolean } = {}) {
  const tree: ReactNode = (
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Routes>
        <Route
          path="/"
          element={
            <div data-testid="home-stub">
              <SignFinderCard />
            </div>
          }
        />
        <Route path="/more/signs" element={<SignFinderScreen />} />
        <Route path="/journal/:id" element={<DreamDetailScreen />} />
        <Route path="*" element={<div data-testid="other-route" />} />
      </Routes>
      <LocationProbe />
      <ToastHost />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

function pathname(): string {
  return screen.getByTestId('location').textContent ?? ''
}

/** 화면에 보이는 후보 낱말 (보이는 순서대로) */
function shownStems(): string[] {
  return screen.queryAllByTestId('sign-finder-candidate').map((el) => el.getAttribute('data-stem') ?? '')
}

function candidate(stem: string): HTMLElement {
  const found = screen.getAllByTestId('sign-finder-candidate').find((el) => el.getAttribute('data-stem') === stem)
  if (!found) throw new Error(`후보 '${stem}' 이(가) 화면에 없어요`)
  return found
}

/** 실제 앱처럼 앞서 본 화면이 있는 상태로 만듭니다. (MemoryRouter 는 history.length 를 바꾸지 않아요) */
function withHistory(): void {
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  localStorage.clear()
  __resetSignFinderForTests()
  seed([])
  consoleError = vi.spyOn(console, 'error')
  // 날짜만 고정합니다 (setTimeout 등은 실제 타이머 그대로).
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  // React 경고(act, key, 잘못된 DOM 중첩 등)나 화면 오류가 없어야 합니다.
  expect(consoleError).not.toHaveBeenCalled()
})

describe('꿈 신호 찾기 화면: 꿈이 모자랄 때', () => {
  it('지금 몇 편인지, 몇 편이 더 필요한지 알려 줘요', () => {
    seed(journal(RECURRING).slice(0, 2))
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '꿈 신호 찾기' })).toBeInTheDocument()
    const intro = screen.getByTestId('sign-finder-intro')
    expect(intro).toHaveTextContent('꿈 신호가 될 수 있어요')
    expect(intro).toHaveTextContent('MILD를 할 때 그대로 쓸 수 있어요')
    // 앱이 낱말을 기계적으로 셀 뿐이라는 점을 숨기지 않아요
    expect(intro).toHaveTextContent('낱말을 기계적으로 셀 뿐이라 뜻 없는 낱말이 섞일 수 있어요')
    expect(intro).toHaveTextContent("'관심 없음'으로 넘겨 주세요")
    // 찾지 못하는 낱말도 있다는 점을 미리 알려 줘요 (결과가 비어도 '되풀이되는 게 없다' 로 읽히지 않게)
    expect(intro).toHaveTextContent('조사 없이 적은 낱말이나 한 글자 낱말(집, 강)은 찾지 못할 수 있어요.')

    const empty = screen.getByTestId('sign-finder-not-enough')
    expect(empty).toHaveTextContent('꿈이 5편은 있어야 해요')
    expect(empty).toHaveTextContent('지금 2편이니 3편만 더 적어 주세요')
    expect(screen.queryByTestId('sign-finder-list')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sign-finder-none')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sign-finder-my-count')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sign-finder-ignored')).not.toBeInTheDocument()
    expect(getState().settings.seenSignCandidates).toEqual([])
  })

  it('꿈이 한 편도 없으면 그렇게 말해 줘요', () => {
    renderApp(['/more/signs'])
    const empty = screen.getByTestId('sign-finder-not-enough')
    expect(empty).toHaveTextContent('아직 적어 둔 꿈이 없어요')
    expect(empty).toHaveTextContent('꿈이 5편 모이면')
  })

  it('글이 없는 꿈은 세지 않아요', () => {
    // 4편은 글이 있고 2편은 비어 있어요 → 아직 4편
    seed([...journal(RECURRING).slice(0, 4), dream(20, ''), dream(21, '   ')])
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-not-enough')).toHaveTextContent('지금 4편이니 1편만 더 적어 주세요')
  })

  it('꿈 기록하기를 누르면 새 꿈 쓰기로 가요', async () => {
    const user = userEvent.setup()
    renderApp(['/more/signs'])
    await user.click(screen.getByTestId('sign-finder-write'))
    expect(pathname()).toBe('/journal/new')
  })

  it('직접 적어 두기를 누르면 설정으로 가요', async () => {
    const user = userEvent.setup()
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-manual')).toHaveTextContent('직접 적어 두기')
    await user.click(screen.getByTestId('sign-finder-manual'))
    expect(pathname()).toBe('/more/settings')
  })

  it('전에 넘긴 낱말은 꿈이 모자라도 되돌릴 수 있어요', async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING).slice(0, 2), { ignoredSigns: ['계단'] })
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-not-enough')).toBeInTheDocument()
    await user.click(screen.getByTestId('sign-finder-ignored-toggle'))
    await user.click(screen.getByTestId('sign-finder-restore'))
    expect(getState().settings.ignoredSigns).toEqual([])
    expect(screen.queryByTestId('sign-finder-ignored')).not.toBeInTheDocument()
    // 눌렀던 줄이 사라졌으니 초점은 안내 글로 옮겨요 (문서 맨 위로 떨어지지 않게)
    expect(document.activeElement).toBe(screen.getByTestId('sign-finder-not-enough'))
  })
})

describe('꿈 신호 찾기 화면: 후보가 없을 때', () => {
  it('되풀이되는 낱말이 없으면 차분하게 알려 줘요', () => {
    seed(journal(SCATTERED))
    renderApp(['/more/signs'])
    const none = screen.getByTestId('sign-finder-none')
    expect(none).toHaveAttribute('data-handled', 'false')
    expect(none).toHaveTextContent('아직 되풀이되는 낱말을 찾지 못했어요')
    expect(none).toHaveTextContent('최근 꿈 6편을 살펴봤지만')
    expect(screen.queryByTestId('sign-finder-not-enough')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sign-finder-list')).not.toBeInTheDocument()
    expect(screen.getByTestId('sign-finder-my-count')).toHaveTextContent(`내 꿈 신호 0/${MY_SIGNS_MAX}개`)
    expect(getState().settings.seenSignCandidates).toEqual([])
  })

  it('찾은 낱말을 모두 넣었거나 넘겼다면 그렇게 말해 줘요', () => {
    seed(journal(RECURRING), { mySigns: ['멈추지 않는 엘리베이터', '학교'], ignoredSigns: ['바다'] })
    renderApp(['/more/signs'])
    const none = screen.getByTestId('sign-finder-none')
    expect(none).toHaveAttribute('data-handled', 'true')
    expect(none).toHaveTextContent('새로 찾은 낱말이 없어요')
    expect(none).toHaveTextContent("찾은 낱말은 모두 내 꿈 신호에 들어 있거나 '관심 없음'으로 넘겼어요.")
    expect(screen.getByTestId('sign-finder-my-count')).toHaveTextContent('내 꿈 신호 2/30개')
    expect(screen.getByTestId('sign-finder-ignored-toggle')).toHaveTextContent('관심 없음으로 넘긴 낱말 1개')
  })

  it('모두 내 꿈 신호에 들어 있을 때와 모두 넘겼을 때를 나눠 말해요', () => {
    seed(journal(RECURRING), { mySigns: ['엘리베이터', '학교', '바다'] })
    const first = renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-none')).toHaveTextContent('찾은 낱말은 모두 이미 내 꿈 신호에 들어 있어요.')
    first.unmount()

    seed(journal(RECURRING), { ignoredSigns: ['엘리베이터', '학교', '바다'] })
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-none')).toHaveTextContent("찾은 낱말은 모두 '관심 없음'으로 넘겼어요.")
  })
})

describe('꿈 신호 찾기 화면: 후보 목록', () => {
  it('많이 나온 낱말부터 편수와 예시를 보여 줘요', () => {
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    expect(screen.queryByTestId('sign-finder-not-enough')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sign-finder-none')).not.toBeInTheDocument()
    expect(screen.getByTestId('sign-finder-list')).toBeInTheDocument()
    // 편수가 같으면 더 최근에 나온 낱말이 먼저예요 (학교: d1, 바다: d3)
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])

    const card = within(candidate('엘리베이터'))
    expect(card.getByTestId('sign-finder-word')).toHaveTextContent(/^엘리베이터$/)
    expect(card.getByTestId('sign-finder-count')).toHaveTextContent(/^꿈 4편에 나왔어요$/)
    // 4편에 나왔어도 예시는 가장 최근 두 편만 보여 줘요
    const examples = card.getAllByTestId('sign-finder-example')
    expect(examples).toHaveLength(2)
    expect(examples[0]).toHaveTextContent(formatRelativeDate(dateOf(1)))
    expect(examples[0]).toHaveTextContent('엘리베이터를 탔는데 갑자기 옆으로 움직였다.')
    expect(examples[1]).toHaveTextContent(formatRelativeDate(dateOf(2)))
    expect(examples[1]).toHaveTextContent('엘리베이터가 멈추지 않았다.')
    // 찾은 낱말만 굵게 표시해요
    expect(examples[0].querySelector('.signs-hit')).toHaveTextContent(/^엘리베이터$/)

    expect(within(candidate('학교')).getByTestId('sign-finder-count')).toHaveTextContent('꿈 3편에 나왔어요')
    expect(within(candidate('바다')).getByTestId('sign-finder-count')).toHaveTextContent('꿈 3편에 나왔어요')
    expect(card.getByRole('button', { name: "'엘리베이터' 내 꿈 신호에 추가" })).toHaveTextContent('내 꿈 신호에 추가')
    expect(card.getByRole('button', { name: "'엘리베이터' 관심 없음" })).toHaveTextContent('관심 없음')
    expect(screen.getByTestId('sign-finder-my-count')).toHaveTextContent('내 꿈 신호 0/30개')
    expect(screen.queryByTestId('sign-finder-ignored')).not.toBeInTheDocument()
  })

  it('추가하면 내 꿈 신호에 들어가고 카드가 사라져요', async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    await user.click(within(candidate('엘리베이터')).getByTestId('sign-finder-add'))

    expect(getState().settings.mySigns).toEqual(['엘리베이터'])
    expect(shownStems()).toEqual(['학교', '바다'])
    expect(screen.getByRole('status')).toHaveTextContent("'엘리베이터'를 내 꿈 신호에 추가했어요")
    expect(screen.getByTestId('sign-finder-my-count')).toHaveTextContent('내 꿈 신호 1/30개')
    // 넘긴 것이 아니므로 '관심 없음' 목록에는 들어가지 않아요
    expect(getState().settings.ignoredSigns).toEqual([])

    await user.click(within(candidate('학교')).getByTestId('sign-finder-add'))
    await user.click(within(candidate('바다')).getByTestId('sign-finder-add'))
    expect(getState().settings.mySigns).toEqual(['엘리베이터', '학교', '바다'])
    expect(screen.getByTestId('sign-finder-none')).toHaveTextContent('찾은 낱말은 모두 이미 내 꿈 신호에 들어 있어요.')
  })

  it('내 꿈 신호가 가득 차 있으면 넣지 않고 설정을 안내해요', async () => {
    const user = userEvent.setup()
    const full = Array.from({ length: MY_SIGNS_MAX }, (_, i) => `신호 ${i + 1}`)
    seed(journal(RECURRING), { mySigns: full })
    renderApp(['/more/signs'])
    expect(screen.getByTestId('sign-finder-my-count')).toHaveTextContent('내 꿈 신호 30/30개')

    await user.click(within(candidate('엘리베이터')).getByTestId('sign-finder-add'))
    expect(getState().settings.mySigns).toEqual(full)
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])
    // 카드가 그대로 있으니 초점도 누른 버튼에 그대로 있어요
    expect(document.activeElement).toBe(within(candidate('엘리베이터')).getByTestId('sign-finder-add'))
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('내 꿈 신호는 최대 30개까지 넣을 수 있어요.')
    expect(status).toHaveTextContent('설정에서 하나를 지우고 다시 추가해 주세요.')
    expect(status).not.toHaveTextContent('추가했어요')

    await user.click(screen.getByTestId('sign-finder-settings'))
    expect(pathname()).toBe('/more/settings')
  })

  it('관심 없음으로 넘기면 사라지고, 접힌 목록에서 되돌릴 수 있어요', async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    await user.click(within(candidate('학교')).getByTestId('sign-finder-ignore'))

    expect(getState().settings.ignoredSigns).toEqual(['학교'])
    expect(getState().settings.mySigns).toEqual([])
    expect(shownStems()).toEqual(['엘리베이터', '바다'])
    expect(screen.getByRole('status')).toHaveTextContent("'학교'를 넘겼어요. 아래에서 되돌릴 수 있어요.")

    // 넘긴 낱말은 접힌 채로 아래에 모여요
    const toggle = screen.getByTestId('sign-finder-ignored-toggle')
    expect(toggle).toHaveTextContent('관심 없음으로 넘긴 낱말 1개')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('sign-finder-ignored-list')).not.toBeInTheDocument()

    await user.click(within(candidate('바다')).getByTestId('sign-finder-ignore'))
    expect(toggle).toHaveTextContent('관심 없음으로 넘긴 낱말 2개')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', screen.getByTestId('sign-finder-ignored-list').id)
    // 방금 넘긴 낱말이 위에 와요
    const items = screen.getAllByTestId('sign-finder-ignored-item')
    expect(items.map((el) => el.getAttribute('data-stem'))).toEqual(['바다', '학교'])

    await user.click(within(items[1]).getByRole('button', { name: "'학교' 되돌리기" }))
    expect(getState().settings.ignoredSigns).toEqual(['바다'])
    expect(shownStems()).toEqual(['엘리베이터', '학교'])
    expect(screen.getByRole('status')).toHaveTextContent("'학교'를 되돌렸어요")
    expect(toggle).toHaveTextContent('관심 없음으로 넘긴 낱말 1개')

    await user.click(screen.getByTestId('sign-finder-restore'))
    expect(getState().settings.ignoredSigns).toEqual([])
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])
    expect(screen.queryByTestId('sign-finder-ignored')).not.toBeInTheDocument()

    // 다시 접을 수도 있어요
    await user.click(within(candidate('바다')).getByTestId('sign-finder-ignore'))
    const again = screen.getByTestId('sign-finder-ignored-toggle')
    expect(again).toHaveAttribute('aria-expanded', 'true')
    await user.click(again)
    expect(again).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('sign-finder-ignored-list')).not.toBeInTheDocument()
  })

  it('예시에서는 센 낱말을 굵게 보여 줘요 (앞에 같은 글자가 든 다른 낱말이 있어도)', () => {
    seed(
      journal([
        '초등학교 때 다니던 학교에 다시 갔다.',
        '학교가 물에 잠겨 있었다.',
        '학교를 헤매다가 옛 교실을 찾았다.',
        '누군가를 기다리고 있었는데 다리가 무너졌다.',
        '다리를 건넜다.',
        '다리에서 떨어졌다.',
      ]),
    )
    renderApp(['/more/signs'])
    const hit = (stem: string): Element | null =>
      within(candidate(stem)).getAllByTestId('sign-finder-example')[0].querySelector('.signs-hit')
    const school = hit('학교')
    expect(school).toHaveTextContent(/^학교$/)
    expect(school?.previousSibling?.textContent).toBe('초등학교 때 다니던 ')
    const bridge = hit('다리')
    expect(bridge).toHaveTextContent(/^다리$/)
    expect(bridge?.previousSibling?.textContent).toBe('누군가를 기다리고 있었는데 ')
  })

  it("내 꿈 신호의 '할아버지' 가 찾은 '아버지' 를 가리지 않아요", () => {
    const dreams = journal([
      '아버지가 운전을 하고 있었다.',
      '아버지를 따라 시장에 갔다.',
      '아버지와 낚시를 했다.',
      ...SCATTERED.slice(0, 3),
    ])
    seed(dreams, { mySigns: ['돌아가신 할아버지'] })
    // 홈 카드도 알려 주고
    renderApp(['/'])
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^아버지$/)
    cleanup()
    // 찾기 화면도 '이미 내 꿈 신호에 들어 있어요' 라고 하지 않아요
    renderApp(['/more/signs'])
    expect(shownStems()).toEqual(['아버지'])
    expect(screen.queryByTestId('sign-finder-none')).not.toBeInTheDocument()
  })

  it('헤더의 뒤로 버튼은 왔던 화면으로 돌아가요', async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/more/settings', '/more/signs'], { index: 1 })
    expect(screen.getByTestId('sign-finder-screen')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(pathname()).toBe('/more/settings'))
  })
})

describe('꿈 신호 찾기 화면: 누른 뒤의 초점', () => {
  /** 그 후보 카드의 낱말 제목 */
  function word(stem: string): HTMLElement {
    return within(candidate(stem)).getByTestId('sign-finder-word')
  }

  it('추가·관심 없음으로 카드가 사라지면 그 자리에 온 낱말로, 마지막 카드였다면 앞 낱말로 초점을 옮겨요', async () => {
    const user = userEvent.setup()
    seed(journal([...RECURRING, ...MIRRORS]))
    renderApp(['/more/signs'])
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다', '거울'])

    await user.click(within(candidate('학교')).getByTestId('sign-finder-ignore'))
    expect(document.activeElement).toBe(word('바다'))
    await user.click(within(candidate('거울')).getByTestId('sign-finder-add'))
    expect(document.activeElement).toBe(word('바다'))
    await user.click(within(candidate('엘리베이터')).getByTestId('sign-finder-add'))
    expect(document.activeElement).toBe(word('바다'))
    expect(word('바다')).toHaveAttribute('tabindex', '-1')

    // 남은 낱말이 없으면 안내 글로 가요
    await user.click(within(candidate('바다')).getByTestId('sign-finder-ignore'))
    expect(document.activeElement).toBe(screen.getByTestId('sign-finder-none'))
  })

  it('되돌리면 다음 줄의 버튼으로, 마지막 줄이었다면 접기 버튼으로, 목록이 사라지면 되돌린 낱말로 초점을 옮겨요', async () => {
    const user = userEvent.setup()
    // 넘긴 낱말은 최근에 넘긴 것부터 보여요: 학교, 바다, 계단
    seed(journal(RECURRING), { ignoredSigns: ['계단', '바다', '학교'] })
    renderApp(['/more/signs'])
    await user.click(screen.getByTestId('sign-finder-ignored-toggle'))
    const restoreOf = (stem: string): HTMLElement =>
      within(
        screen.getAllByTestId('sign-finder-ignored-item').find((el) => el.getAttribute('data-stem') === stem) ??
          document.body,
      ).getByTestId('sign-finder-restore')

    await user.click(restoreOf('바다'))
    expect(document.activeElement).toBe(restoreOf('계단'))
    await user.click(restoreOf('계단'))
    expect(document.activeElement).toBe(screen.getByTestId('sign-finder-ignored-toggle'))
    await user.click(restoreOf('학교'))
    expect(screen.queryByTestId('sign-finder-ignored')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(word('학교'))
  })
})

describe('꿈 신호 찾기 화면: 본 후보 기억하기', () => {
  it('화면을 열면 보여 준 후보를 본 것으로 기억해요', () => {
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    expect(getState().settings.seenSignCandidates).toEqual(['엘리베이터', '학교', '바다'])
  })

  it('StrictMode 에서도 한 번씩만 기억해요', () => {
    seed(journal(RECURRING))
    renderApp(['/more/signs'], { strict: true })
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])
    expect(getState().settings.seenSignCandidates).toEqual(['엘리베이터', '학교', '바다'])
  })

  it('이미 본 후보뿐이면 설정을 다시 쓰지 않아요', () => {
    seed(journal(RECURRING), { seenSignCandidates: ['바다', '학교', '엘리베이터'] })
    const before = getState().settings
    renderApp(['/more/signs'])
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])
    expect(getState().settings).toBe(before)
  })

  it('화면을 보는 동안 후보가 늘어나면 새 후보도 기억해요', () => {
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    act(() => {
      for (const content of MIRRORS) {
        actions.addDream({
          date: dateOf(0),
          title: '',
          content,
          lucid: false,
          vividness: 3,
          mood: 'neutral',
          tags: [],
          dreamSigns: [],
          techniques: [],
        })
      }
    })
    expect(shownStems()).toEqual(['엘리베이터', '거울', '학교', '바다'])
    // 지금 보이는 낱말을 보이는 차례대로 맨 뒤(가장 최근)로 옮겨 적어요. (목록이 넘칠 때 살아 있는 낱말이 먼저 지워지지 않게)
    expect(getState().settings.seenSignCandidates).toEqual(['엘리베이터', '거울', '학교', '바다'])
  })

  it("추가하거나 넘긴 낱말도 본 것으로 남아 있어요 (되돌려도 홈에 다시 뜨지 않게)", async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    await user.click(within(candidate('학교')).getByTestId('sign-finder-ignore'))
    await user.click(within(candidate('바다')).getByTestId('sign-finder-add'))
    expect(getState().settings.seenSignCandidates).toEqual(['엘리베이터', '학교', '바다'])
  })

  it("받침이 있는 낱말에는 '을' 을 붙여 말해요", async () => {
    const user = userEvent.setup()
    seed(journal([...RECURRING, ...MIRRORS]))
    renderApp(['/more/signs'])
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다', '거울'])
    await user.click(within(candidate('거울')).getByTestId('sign-finder-add'))
    expect(getState().settings.mySigns).toEqual(['거울'])
    expect(screen.getByRole('status')).toHaveTextContent("'거울'을 내 꿈 신호에 추가했어요")
  })
})

describe('홈 화면 카드', () => {
  it('후보가 없으면 아무것도 그리지 않아요', () => {
    renderApp(['/'])
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()
    cleanup()

    // 꿈이 모자랄 때
    seed(journal(RECURRING).slice(0, 4))
    renderApp(['/'])
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()
    cleanup()

    // 꿈은 충분하지만 되풀이되는 낱말이 없을 때
    seed(journal(SCATTERED))
    renderApp(['/'])
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()
  })

  it('아직 보지 않은 후보가 있으면 낱말과 함께 보여 줘요', async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING))
    renderApp(['/'])
    const card = screen.getByTestId('home-sign-finder')
    expect(card).toHaveTextContent('일기에서 되풀이되는 낱말을 찾았어요')
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^엘리베이터, 학교, 바다$/)
    // 홈에서 보기만 해서는 본 것으로 치지 않아요
    expect(getState().settings.seenSignCandidates).toEqual([])

    expect(screen.getByTestId('home-sign-finder-open')).toHaveTextContent('살펴보기')
    await user.click(screen.getByTestId('home-sign-finder-open'))
    expect(pathname()).toBe('/more/signs')
    expect(screen.getByTestId('sign-finder-list')).toBeInTheDocument()
  })

  it('낱말은 세 개까지만 적고 나머지는 개수로 알려 줘요', () => {
    seed(journal([...RECURRING, ...MIRRORS]))
    renderApp(['/'])
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^엘리베이터, 학교, 바다 외 1개$/)
  })

  it('이미 본 후보는 빼고, 모두 봤다면 카드를 숨겨요', () => {
    seed(journal(RECURRING), { seenSignCandidates: ['엘리베이터'] })
    renderApp(['/'])
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^학교, 바다$/)
    cleanup()

    seed(journal(RECURRING), { seenSignCandidates: ['엘리베이터', '학교', '바다'] })
    renderApp(['/'])
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()
  })

  it('내 꿈 신호에 있거나 넘긴 낱말은 알리지 않아요', () => {
    seed(journal(RECURRING), { mySigns: ['엘리베이터'], ignoredSigns: ['학교'] })
    renderApp(['/'])
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^바다$/)
    cleanup()

    seed(journal(RECURRING), { mySigns: ['엘리베이터', '바다'], ignoredSigns: ['학교'] })
    renderApp(['/'])
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()
  })

  it('찾기 화면을 다녀오면 사라지고, 새 후보가 생기면 그 낱말로 다시 나타나요', async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/'])
    await user.click(screen.getByTestId('home-sign-finder-open'))
    expect(screen.getByTestId('sign-finder-screen')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(pathname()).toBe('/'))
    expect(screen.getByTestId('home-stub')).toBeEmptyDOMElement()

    act(() => {
      __resetStoreForTests({ ...getState(), dreams: journal([...RECURRING, ...MIRRORS]) })
    })
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent(/^거울$/)
  })

  it('실제 홈 화면에서는 최근 꿈 바로 위에 놓여요', async () => {
    seed(journal(RECURRING))
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="*" element={<div data-testid="other-route" />} />
        </Routes>
      </MemoryRouter>,
    )
    const card = screen.getByTestId('home-sign-finder')
    const recent = screen.getByTestId('home-recent-dreams')
    expect(card.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('home-sign-finder-words')).toHaveTextContent('엘리베이터, 학교, 바다')
    // 권한 확인 같은 홈 화면의 비동기 작업이 끝날 시간을 줍니다.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(screen.getByTestId('home-sign-finder')).toBeInTheDocument()
  })
})

describe('예시로 연 꿈에서 돌아오기', () => {
  it('returnsByHistory 는 찾기 화면에서 넘긴 state 만 알아봐요', () => {
    expect(returnsByHistory(FROM_SIGNS_STATE)).toBe(true)
    expect(returnsByHistory({ returnByHistory: true, other: 1 })).toBe(true)
    expect(returnsByHistory(null)).toBe(false)
    expect(returnsByHistory(undefined)).toBe(false)
    expect(returnsByHistory('returnByHistory')).toBe(false)
    expect(returnsByHistory({})).toBe(false)
    expect(returnsByHistory({ returnByHistory: 'true' })).toBe(false)
    expect(returnsByHistory({ fromList: true })).toBe(false)
  })

  it('예시를 누르면 그 꿈이 열리고, 뒤로 가면 찾기 화면으로 돌아와요', async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/more', '/more/signs'], { index: 1 })

    // 엘리베이터의 두 번째 예시는 d2 예요
    await user.click(within(candidate('엘리베이터')).getAllByTestId('sign-finder-example')[1])
    expect(pathname()).toBe('/journal/d2')
    expect(screen.getByTestId('location')).toHaveAttribute('data-state', JSON.stringify(FROM_SIGNS_STATE))
    expect(screen.getByTestId('dream-detail')).toHaveTextContent('엘리베이터가 멈추지 않았다.')

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(pathname()).toBe('/more/signs'))
    expect(shownStems()).toEqual(['엘리베이터', '학교', '바다'])

    // 찾기 화면에서 한 번 더 뒤로 가면 원래 왔던 곳이에요 (꿈 화면이 히스토리에 남아 있지 않아요)
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(pathname()).toBe('/more'))
  })

  it('돌아갈 히스토리가 없어도 찾기 화면으로 가요', async () => {
    const user = userEvent.setup()
    seed(journal(RECURRING))
    renderApp([{ pathname: '/journal/d1', state: FROM_SIGNS_STATE }])
    expect(screen.getByTestId('dream-detail')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(pathname()).toBe('/more/signs')
    expect(screen.getByTestId('sign-finder-list')).toBeInTheDocument()
  })

  it('찾기 화면에서 연 꿈을 지우면 찾기 화면으로 돌아와 다시 세요', async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/more/signs'])
    await user.click(within(candidate('엘리베이터')).getAllByTestId('sign-finder-example')[0])
    expect(pathname()).toBe('/journal/d1')

    await user.click(screen.getByTestId('detail-delete'))
    await user.click(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(pathname()).toBe('/more/signs'))
    expect(getState().dreams.map((d) => d.id)).not.toContain('d1')
    // d1 이 사라져 학교는 두 편뿐이라 후보에서 빠지고, 엘리베이터는 세 편이 돼요
    expect(shownStems()).toEqual(['엘리베이터', '바다'])
    expect(within(candidate('엘리베이터')).getByTestId('sign-finder-count')).toHaveTextContent('꿈 3편에 나왔어요')
  })

  it('다른 곳에서 연 꿈은 지금까지처럼 꿈 일기 목록으로 돌아가요', async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/more/signs', '/journal/d1'], { index: 1 })
    expect(screen.getByTestId('location')).toHaveAttribute('data-state', 'null')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(pathname()).toBe('/journal')
  })

  it("찾기 화면에서 열었더라도 '꿈 일기로 돌아가기' 버튼은 꿈 일기로 가요", async () => {
    const user = userEvent.setup()
    withHistory()
    seed(journal(RECURRING))
    renderApp(['/more/signs', { pathname: '/journal/missing', state: FROM_SIGNS_STATE }], { index: 1 })
    expect(screen.getByTestId('journal-not-found')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '꿈 일기로 돌아가기' }))
    expect(pathname()).toBe('/journal')
  })
})
