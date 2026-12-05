import { expect, test, type Locator, type Page } from '@playwright/test'
import { collectErrors, readStored, seed } from './helpers'

/**
 * 꿈 달력(/journal/calendar)과 통계의 '최근 26주 기록', '자주 나오는 낱말'.
 * 날짜가 정해져 있어야 하는 화면이라 브라우저의 시계를 2026년 12월 5일 토요일 아침(서울)에 고정합니다.
 * (타이머는 그대로 흐르므로 버튼의 짧은 잠금이나 토스트는 평소처럼 동작해요.)
 */
const NOW = new Date('2026-12-05T09:00:00+09:00')

interface StoredDream {
  id: string
  date: string
  title: string
  content: string
}

const at = (iso: string): number => new Date(iso).getTime()

const dream = (id: string, date: string, title: string, content: string, lucid = false, hour = '08') => {
  const time = at(`${date}T${hour}:00:00+09:00`)
  return {
    id,
    date,
    createdAt: time,
    updatedAt: time,
    title,
    content,
    lucid,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
  }
}

/** 12월 5일(오늘) 두 편(하나는 자각몽), 12월 2일, 11월 30일, 6월 10일에 한 편씩. 최신순 */
const DREAMS = [
  dream('c5b', '2026-12-05', '바다 위를 날았다', '바다를 내려다봤다. 손가락이 여섯 개였다.', true, '08'),
  dream('c5a', '2026-12-05', '학교 복도', '학교에서 시험을 봤다.', false, '07'),
  dream('c2', '2026-12-02', '기차역', '바다로 가는 기차를 탔다.'),
  dream('n30', '2026-11-30', '등대', '바다에 등대가 있었다. 학교에서 친구를 만났다.'),
  dream('j10', '2026-06-10', '유월의 꿈', '기차가 떠났다. 한참을 걸었다.'),
]

/** 시계를 고정하고 기록을 채운 뒤 화면을 엽니다. (시계는 seed() 와 page.goto() 보다 먼저 고정해야 해요) */
async function open(page: Page, route: string, dreams: unknown[] = DREAMS): Promise<void> {
  await page.clock.setFixedTime(NOW)
  await seed(page, { dreams })
  await page.goto(`/#${route}`)
}

function day(page: Page, date: string): Locator {
  return page.locator(`[data-testid="calendar-day"][data-date="${date}"]`)
}

async function back(page: Page): Promise<void> {
  await page.getByRole('button', { name: '뒤로' }).click()
}

test('꿈 달력: 일기에서 열고, 꿈을 열어 본 뒤 돌아와도 보던 날짜와 목록의 검색이 그대로', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal')
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await page.getByTestId('journal-search').fill('학교')
  await expect(page.getByTestId('dream-card')).toHaveCount(2)

  await page.getByTestId('journal-calendar').click()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page).toHaveURL(/#\/journal\/calendar$/)
  await expect(page.locator('.tabbar')).toHaveCount(0)
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(page.getByTestId('calendar-summary')).toHaveText('꿈 3편 · 자각몽 1회 · 기록한 날 2일')
  await expect(page.getByTestId('calendar-day')).toHaveCount(31)

  // 오늘이 골라져 있고, 그날의 꿈이 나중에 적은 것부터 보여요 (목록의 검색과는 상관없어요)
  const today = day(page, '2026-12-05')
  await expect(today).toHaveAttribute('aria-pressed', 'true')
  await expect(today).toHaveAttribute('aria-current', 'date')
  await expect(today).toHaveAttribute('aria-label', '12월 5일 토요일, 오늘, 꿈 2편, 자각몽 1회')
  await expect(today.getByTestId('calendar-day-count')).toHaveText('2')
  await expect(today.getByTestId('calendar-day-lucid')).toHaveCount(1)
  await expect(page.getByTestId('calendar-day-title')).toHaveText('오늘 · 12월 5일 (토) · 꿈 2편')
  await expect(page.getByTestId('dream-card')).toHaveCount(2)
  await expect(page.getByTestId('dream-card').first()).toContainText('바다 위를 날았다')
  await expect(page.getByTestId('calendar-add')).toHaveText('이날 꿈 더 기록하기')

  // 다른 날을 골라 꿈을 열어 보고 돌아오기
  await day(page, '2026-12-02').click()
  await expect(day(page, '2026-12-02')).toHaveAttribute('aria-pressed', 'true')
  await expect(today).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('calendar-day-title')).toHaveText('12월 2일 (수) · 꿈 1편')
  await expect(page.getByTestId('dream-card')).toHaveCount(1)
  await page.getByTestId('dream-card').click()
  await expect(page.getByTestId('dream-detail')).toContainText('기차역')
  await expect(page).toHaveURL(/#\/journal\/c2$/)

  await back(page)
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-02')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('dream-card')).toHaveCount(1)

  // 브라우저(하드웨어) 뒤로 가기로 다녀와도 같아요
  await page.getByTestId('dream-card').click()
  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(day(page, '2026-12-02')).toHaveAttribute('aria-pressed', 'true')

  // 달력의 뒤로 → 검색하던 목록
  await back(page)
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page).toHaveURL(/#\/journal$/)
  await expect(page.getByTestId('journal-search')).toHaveValue('학교')
  await expect(page.getByTestId('dream-card')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('꿈 달력: 지난달로 옮겨 꿈을 열어 보고 돌아오면 그 달, 그 날짜 그대로이고, 새로 들어오면 이번 달이다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal')
  await page.getByTestId('journal-calendar').click()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()

  await page.getByTestId('calendar-prev').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 11월')
  await expect(page.getByTestId('calendar-summary')).toHaveText('꿈 1편 · 자각몽 0회 · 기록한 날 1일')
  await expect(page.getByTestId('calendar-day')).toHaveCount(30)
  // 달을 옮기면 고른 날짜가 풀려요
  await expect(page.locator('[data-testid="calendar-day"][aria-pressed="true"]')).toHaveCount(0)
  await expect(page.getByTestId('calendar-day-hint')).toBeVisible()

  await day(page, '2026-11-30').click()
  await expect(day(page, '2026-11-30')).toHaveAttribute('aria-pressed', 'true')
  await expect(day(page, '2026-11-30')).toHaveAttribute('aria-label', '11월 30일 월요일, 꿈 1편')
  await page.getByTestId('dream-card').click()
  await expect(page.getByTestId('dream-detail')).toContainText('등대')

  await back(page)
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 11월')
  await expect(day(page, '2026-11-30')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('dream-card')).toHaveCount(1)

  // 이번 달로 돌아오면 오늘이 다시 골라져요
  await page.getByTestId('calendar-next').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-05')).toHaveAttribute('aria-pressed', 'true')

  // 나갔다가 새로 들어오면 예전에 보던 달이 아니라 이번 달, 오늘에서 시작해요
  await page.getByTestId('calendar-prev').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 11월')
  await back(page)
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await page.getByTestId('journal-calendar').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-05')).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

test('꿈 달력: 가장 오래된 기록의 달부터 이번 달까지만 오가고, 오늘보다 뒤의 날은 누를 수 없다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal/calendar')
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(page.getByTestId('calendar-next')).toBeDisabled()
  await expect(page.getByTestId('calendar-prev')).toBeEnabled()

  await expect(day(page, '2026-12-04')).toBeEnabled()
  await expect(day(page, '2026-12-04')).toHaveAttribute('aria-label', '12월 4일 금요일, 기록 없음')
  await expect(day(page, '2026-12-06')).toBeDisabled()
  await expect(day(page, '2026-12-06')).toHaveAttribute('aria-label', '12월 6일 일요일')
  await expect(day(page, '2026-12-31')).toBeDisabled()
  await expect(page.locator('[data-testid="calendar-day"]:disabled')).toHaveCount(26)

  const months = ['2026년 11월', '2026년 10월', '2026년 9월', '2026년 8월', '2026년 7월', '2026년 6월']
  for (const name of months) {
    await page.getByTestId('calendar-prev').click()
    await expect(page.getByTestId('calendar-month')).toHaveText(name)
  }
  await expect(page.getByTestId('calendar-prev')).toBeDisabled()
  await expect(page.getByTestId('calendar-next')).toBeEnabled()
  await expect(page.getByTestId('calendar-summary')).toHaveText('꿈 1편 · 자각몽 0회 · 기록한 날 1일')
  await expect(page.locator('[data-testid="calendar-day"]:disabled')).toHaveCount(0)

  await page.getByTestId('calendar-next').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 7월')
  await expect(page.getByTestId('calendar-summary')).toHaveText('이 달에는 기록한 꿈이 없어요.')
  await expect(page.getByTestId('calendar-day-count')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('꿈 달력: 빈 날을 골라 그 날짜로 꿈을 기록하고, 저장한 뒤 뒤로 가면 달력에 보인다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal')
  await page.getByTestId('journal-calendar').click()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()

  await day(page, '2026-12-01').click()
  await expect(page.getByTestId('calendar-day-title')).toHaveText('12월 1일 (화)')
  await expect(page.getByTestId('calendar-day-empty')).toHaveText('이날 기록한 꿈이 없어요.')
  await expect(page.getByTestId('calendar-add')).toHaveText('이날 꿈 기록하기')

  // 열어만 보고 나오면 묻지 않고 달력으로 돌아와요
  await page.getByTestId('calendar-add').click()
  await expect(page.getByTestId('dream-editor')).toBeVisible()
  await expect(page.getByTestId('editor-date')).toHaveValue('2026-12-01')
  await back(page)
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
  await expect(day(page, '2026-12-01')).toHaveAttribute('aria-pressed', 'true')

  // 이번에는 적어서 저장
  await page.getByTestId('calendar-add').click()
  await expect(page.getByTestId('editor-date')).toHaveValue('2026-12-01')
  await expect(page.getByTestId('editor-draft-notice')).toHaveCount(0)
  await page.getByTestId('editor-title').fill('화요일의 꿈')
  await page.getByTestId('editor-content').fill('숲속을 걸었다.')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('dream-detail')).toContainText('화요일의 꿈')

  await expect
    .poll(async () => (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))?.length)
    .toBe(DREAMS.length + 1)
  const stored = (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))!
  expect(stored.find((d) => d.title === '화요일의 꿈')?.date).toBe('2026-12-01')

  await back(page)
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-01')).toHaveAttribute('aria-pressed', 'true')
  await expect(day(page, '2026-12-01')).toHaveAttribute('aria-label', '12월 1일 화요일, 꿈 1편')
  await expect(day(page, '2026-12-01').getByTestId('calendar-day-count')).toHaveText('1')
  await expect(page.getByTestId('calendar-summary')).toHaveText('꿈 4편 · 자각몽 1회 · 기록한 날 3일')
  await expect(page.getByTestId('dream-card')).toHaveCount(1)
  await expect(page.getByTestId('dream-card')).toContainText('화요일의 꿈')
  await expect(page.getByTestId('calendar-add')).toHaveText('이날 꿈 더 기록하기')

  // 한 번 더 뒤로 가면 목록 (같은 화면이 맴돌지 않아요)
  await back(page)
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('dream-card')).toHaveCount(DREAMS.length + 1)
  expect(errors).toEqual([])
})

test('꿈 달력: 달력에서 연 꿈을 지우면 달력으로 돌아오고, 그날은 빈 날이 된다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal/calendar')
  await day(page, '2026-12-02').click()
  await page.getByTestId('dream-card').click()
  await expect(page.getByTestId('dream-detail')).toContainText('기차역')
  await page.getByTestId('detail-delete').click()
  await page.getByTestId('confirm-dialog').getByRole('button', { name: '삭제' }).click()

  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(day(page, '2026-12-02')).toHaveAttribute('aria-pressed', 'true')
  await expect(day(page, '2026-12-02')).toHaveAttribute('aria-label', '12월 2일 수요일, 기록 없음')
  await expect(page.getByTestId('calendar-day-empty')).toBeVisible()
  await expect(page.getByTestId('calendar-summary')).toHaveText('꿈 2편 · 자각몽 1회 · 기록한 날 1일')
  await expect
    .poll(async () => (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))?.some((d) => d.id === 'c2'))
    .toBe(false)
  expect(errors).toEqual([])
})

test('꿈 달력: 화면을 켜 둔 채 자정이 지나면 오늘 표시와 누를 수 있는 날이 따라 바뀐다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/journal/calendar')
  await expect(day(page, '2026-12-05')).toHaveAttribute('aria-current', 'date')
  await expect(day(page, '2026-12-06')).toBeDisabled()

  await page.clock.setFixedTime(new Date('2026-12-06T00:01:00+09:00'))
  // 앱으로 돌아왔을 때처럼 화면에 다시 보이게 됐다고 알립니다.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  await expect(day(page, '2026-12-06')).toHaveAttribute('aria-current', 'date')
  await expect(day(page, '2026-12-06')).toBeEnabled()
  await expect(day(page, '2026-12-06')).toHaveAttribute('aria-label', '12월 6일 일요일, 오늘, 기록 없음')
  await expect(day(page, '2026-12-07')).toBeDisabled()
  // 보던 달과 고른 날짜는 그대로예요
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-05')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('calendar-day-title')).toHaveText('12월 5일 (토) · 꿈 2편')
  expect(errors).toEqual([])
})

test('통계: 최근 26주 기록을 문장과 칸으로 보여 주고, 달력에서 보기로 달력을 연다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/more/stats')
  await expect(page.getByTestId('stats-screen')).toBeVisible()

  const card = page.getByTestId('stats-heatmap')
  await expect(card.getByRole('heading', { name: '최근 26주 기록' })).toBeVisible()
  await expect(page.getByTestId('stats-heatmap-summary')).toHaveText(
    '6월 7일부터 오늘까지 182일 가운데 4일에 꿈을 기록했어요. 자각몽을 꾼 날은 1일이에요.',
  )
  const cells = page.getByTestId('stats-heatmap-cell')
  await expect(cells).toHaveCount(182)
  await expect(cells.first()).toHaveAttribute('data-date', '2026-06-07')
  await expect(cells.last()).toHaveAttribute('data-date', '2026-12-05')
  const cell = (date: string): Locator => page.locator(`[data-testid="stats-heatmap-cell"][data-date="${date}"]`)
  await expect(cell('2026-12-05')).toHaveAttribute('data-level', '2')
  await expect(cell('2026-12-05')).toHaveAttribute('data-lucid', 'true')
  await expect(cell('2026-12-02')).toHaveAttribute('data-level', '1')
  await expect(cell('2026-12-04')).toHaveAttribute('data-level', '0')
  await expect(cell('2026-06-10')).toHaveAttribute('data-level', '1')
  await expect(page.locator('[data-testid="stats-heatmap-cell"][data-lucid]')).toHaveCount(1)
  await expect(page.locator('[data-testid="stats-heatmap-cell"][data-future]')).toHaveCount(0)

  // 칸은 정사각형으로 그려지고(오래된 WebView 에서도 되는 방식), 화면 낭독기에는 읽히지 않아요
  const box = await cell('2026-12-05').boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeGreaterThan(5)
  expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1)
  await expect(page.locator('[aria-hidden="true"] [data-testid="stats-heatmap-cell"]')).toHaveCount(182)
  await expect(card.getByRole('button')).toHaveCount(1)
  // 히트맵은 그림(role="img")으로 내놓지 않아요. 숫자는 위 문장이 전합니다.
  await expect(card.getByRole('img')).toHaveCount(0)

  await page.getByTestId('stats-heatmap-open').click()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await expect(page.getByTestId('calendar-month')).toHaveText('2026년 12월')
  await expect(day(page, '2026-12-05')).toHaveAttribute('aria-pressed', 'true')

  // 달력에서 꿈을 열어 보고 뒤로, 뒤로 가면 통계
  await page.getByTestId('dream-card').first().click()
  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await back(page)
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await back(page)
  await expect(page.getByTestId('stats-screen')).toBeVisible()
  await expect(page).toHaveURL(/#\/more\/stats$/)
  expect(errors).toEqual([])
})

test('통계: 자주 나오는 낱말을 누르면 그 낱말로 검색한 꿈 일기가 열리고, 꿈을 열었다 돌아와도 유지된다', async ({ page }) => {
  const errors = collectErrors(page)
  await open(page, '/more/stats')
  const words = page.getByTestId('stats-word')
  // 가나다순, 두 편 이상에 나온 낱말만 (한 편에만 나온 '등대' 는 없어요)
  await expect(words).toHaveText(['기차', '바다', '학교'])
  await expect(words.nth(0)).toHaveAttribute('aria-label', '기차, 꿈 2편에 나옴')
  await expect(words.nth(1)).toHaveAttribute('aria-label', '바다, 꿈 3편에 나옴')
  // 3편은 2편보다 한 단계만 커요 (가장 많은 편수가 가장 적은 편수의 4배가 안 되니까요)
  await expect(words.nth(1)).toHaveAttribute('data-step', '2')
  await expect(words.nth(0)).toHaveAttribute('data-step', '1')
  await expect(page.getByTestId('stats-words')).toContainText('낱말은 글에서 자동으로 골라낸 것이라')

  await page.getByRole('button', { name: '바다, 꿈 3편에 나옴' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page).toHaveURL(/#\/journal$/)
  await expect(page.getByTestId('journal-search')).toHaveValue('바다')
  await expect(page.getByTestId('dream-card')).toHaveCount(3)
  await expect(page.getByTestId('journal-summary')).toHaveText('총 5편 · 자각몽 1회 · 검색 결과 3편')

  await page.getByTestId('dream-card').first().click()
  await expect(page.getByTestId('dream-detail')).toContainText('바다 위를 날았다')
  await back(page)
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('journal-search')).toHaveValue('바다')
  await expect(page.getByTestId('dream-card')).toHaveCount(3)

  // 검색어를 지우고 달력에 다녀와도 처음에 받은 낱말이 되살아나지 않아요
  await page.getByTestId('journal-search').fill('')
  await expect(page.getByTestId('dream-card')).toHaveCount(5)
  await page.getByTestId('journal-calendar').click()
  await expect(page.getByTestId('calendar-screen')).toBeVisible()
  await back(page)
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('journal-search')).toHaveValue('')
  await expect(page.getByTestId('dream-card')).toHaveCount(5)
  expect(errors).toEqual([])
})

test('360px 화면에서도 날짜 버튼과 낱말 버튼은 44×44 이상이고 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await open(page, '/journal/calendar')
  await expect(page.getByTestId('calendar-day')).toHaveCount(31)

  const sizes = (selector: string): Promise<Array<{ width: number; height: number }>> =>
    page.evaluate(
      (sel) =>
        Array.from(document.querySelectorAll(sel)).map((el) => {
          const r = el.getBoundingClientRect()
          return { width: r.width, height: r.height }
        }),
      selector,
    )
  const overflow = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

  const days = await sizes('[data-testid="calendar-day"]')
  expect(days).toHaveLength(31)
  for (const box of days) {
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  for (const box of await sizes('[data-testid="calendar-prev"], [data-testid="calendar-next"], [data-testid="calendar-add"]')) {
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  expect(await overflow()).toBeLessThanOrEqual(1)
  // 달력이 화면 본문 밖으로 삐져나오지 않아요
  const table = await page.getByTestId('calendar-grid').boundingBox()
  expect(table).not.toBeNull()
  expect(table!.x).toBeGreaterThanOrEqual(0)
  expect(table!.x + table!.width).toBeLessThanOrEqual(360)

  await page.goto('/#/more/stats')
  await expect(page.getByTestId('stats-word')).toHaveCount(3)
  for (const box of await sizes('[data-testid="stats-word"], [data-testid="stats-heatmap-open"]')) {
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  expect(await overflow()).toBeLessThanOrEqual(1)
})
