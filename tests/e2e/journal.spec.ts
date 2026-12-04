import { expect, test } from '@playwright/test'
import { collectErrors, readStored, seed } from './helpers'

interface StoredDream {
  id: string
  title: string
  content: string
  lucid: boolean
}

test('꿈 일기: 작성 → 상세 → 수정 → 검색 → 삭제, 새로 고침 후에도 유지', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/journal')
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('dream-card')).toHaveCount(0)

  // 작성
  await page.getByTestId('journal-add').click()
  await expect(page.getByTestId('dream-editor')).toBeVisible()
  await expect(page.getByTestId('editor-save')).toBeDisabled()
  await page.getByTestId('editor-title').fill('하늘을 나는 꿈')
  await page.getByTestId('editor-content').fill('학교 운동장에서 천천히 떠올랐다.\n손가락이 여섯 개였다.')
  await page.getByTestId('editor-lucid').click()
  await page.getByTestId('editor-save').click()

  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await expect(page.getByTestId('dream-detail')).toContainText('하늘을 나는 꿈')
  await expect(page.getByTestId('dream-detail')).toContainText('손가락이 여섯 개였다.')
  await expect(page.getByTestId('dream-detail')).toContainText('자각몽')

  await expect.poll(async () => (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))?.length).toBe(1)
  const stored = (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))!
  expect(stored[0].lucid).toBe(true)

  // 새로 고침 후에도 유지
  await page.reload()
  await expect(page.getByTestId('dream-detail')).toContainText('하늘을 나는 꿈')

  // 수정
  await page.getByTestId('detail-edit').click()
  await expect(page.getByTestId('dream-editor')).toBeVisible()
  await expect(page.getByTestId('editor-title')).toHaveValue('하늘을 나는 꿈')
  await page.getByTestId('editor-title').fill('운동장 비행')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('dream-detail')).toContainText('운동장 비행')

  // 두 번째 꿈
  await page.goto('/#/journal/new')
  await page.getByTestId('editor-content').fill('바닷가를 걸었다')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('dream-detail')).toContainText('바닷가를 걸었다')

  // 목록 + 검색
  await page.goto('/#/journal')
  await expect(page.getByTestId('dream-card')).toHaveCount(2)
  await page.getByTestId('journal-search').fill('운동장')
  await expect(page.getByTestId('dream-card')).toHaveCount(1)
  await page.getByTestId('journal-search').fill('없는검색어')
  await expect(page.getByTestId('dream-card')).toHaveCount(0)
  await page.getByTestId('journal-search').fill('')
  await expect(page.getByTestId('dream-card')).toHaveCount(2)

  // 삭제
  await page.getByTestId('dream-card').filter({ hasText: '운동장 비행' }).click()
  await page.getByTestId('detail-delete').click()
  await page.getByTestId('confirm-dialog').getByRole('button', { name: '삭제' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('dream-card')).toHaveCount(1)
  await expect.poll(async () => (await readStored<StoredDream[]>(page, 'lucid.dreams.v1'))?.length).toBe(1)
  expect(errors).toEqual([])
})

test('꿈 일기: 작성 중이던 내용은 앱을 다시 열어도 남아 있다', async ({ page }) => {
  await seed(page)
  await page.goto('/#/journal/new')
  await page.getByTestId('editor-content').fill('사라지면 안 되는 꿈 내용')
  await page.waitForTimeout(700)
  await page.reload()
  await expect(page.getByTestId('editor-content')).toHaveValue('사라지면 안 되는 꿈 내용')
})

test('꿈 일기: 없는 기록 주소는 안내 화면을 보여 준다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/journal/does-not-exist')
  await expect(page.getByText('찾을 수 없어요')).toBeVisible()
  await page.goto('/#/journal/does-not-exist/edit')
  await expect(page.getByText('찾을 수 없어요')).toBeVisible()
  expect(errors).toEqual([])
})

function seedDreams(count: number): unknown[] {
  const base = new Date(2026, 10, 1, 7, 0, 0).getTime()
  return Array.from({ length: count }, (_, i) => {
    const at = base - i * 86_400_000
    const d = new Date(at)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return {
      id: `seed-${i}`,
      date,
      createdAt: at,
      updatedAt: at,
      title: i % 10 === 0 ? `바다 꿈 ${i}` : `꿈 ${i}`,
      content: '내용',
      lucid: false,
      vividness: 3,
      mood: 'neutral',
      tags: [],
      dreamSigns: [],
      techniques: [],
    }
  })
}

test('꿈 일기: 꿈을 열어 보고 돌아오면 검색어와 보던 위치가 그대로다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { dreams: seedDreams(40) })
  await page.goto('/#/journal')
  await expect(page.getByTestId('dream-card')).toHaveCount(40)

  // 검색 결과에서 하나를 열었다가 돌아오기
  await page.getByTestId('journal-search').fill('바다')
  await expect(page.getByTestId('dream-card')).toHaveCount(4)
  await page.getByTestId('dream-card').nth(2).click()
  await expect(page.getByTestId('dream-detail')).toContainText('바다 꿈 20')
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('journal-search')).toHaveValue('바다')
  await expect(page.getByTestId('dream-card')).toHaveCount(4)

  // 긴 목록을 내려 보다가 하나를 열었다가 돌아오기
  await page.getByTestId('journal-search').fill('')
  await expect(page.getByTestId('dream-card')).toHaveCount(40)
  const body = page.locator('[data-testid="journal-screen"] .screen-body')
  await page.getByTestId('dream-card').nth(30).scrollIntoViewIfNeeded()
  const scrolled = await body.evaluate((el) => el.scrollTop)
  expect(scrolled).toBeGreaterThan(500)
  await page.getByTestId('dream-card').nth(30).click()
  await expect(page.getByTestId('dream-detail')).toContainText('꿈 30')
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect.poll(async () => Math.abs((await body.evaluate((el) => el.scrollTop)) - scrolled)).toBeLessThan(4)

  // 탭을 다시 눌러 들어오면 처음 상태
  await page.getByRole('link', { name: '홈' }).click()
  await page.getByRole('link', { name: '일기' }).click()
  await expect(page.getByTestId('journal-search')).toHaveValue('')
  expect(await body.evaluate((el) => el.scrollTop)).toBe(0)
  expect(errors).toEqual([])
})

test("꿈 일기: 꿈 신호와 태그를 적고 '추가' 를 누르지 않은 채 저장해도 사라지지 않는다", async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/journal/new')
  await page.getByTestId('editor-content').fill('복도에서 시계 숫자가 계속 바뀌었다.')
  await page.getByTestId('editor-signs').getByRole('textbox').fill('숫자가 바뀜')
  await page.getByTestId('editor-tags').getByRole('textbox').fill('학교')
  await page.getByTestId('editor-save').click()

  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await expect(page.getByTestId('dream-detail')).toContainText('숫자가 바뀜')
  await expect(page.getByTestId('dream-detail')).toContainText('학교')
  await expect
    .poll(async () => (await readStored<Array<{ tags: string[]; dreamSigns: string[] }>>(page, 'lucid.dreams.v1'))?.[0])
    .toMatchObject({ tags: ['학교'], dreamSigns: ['숫자가 바뀜'] })
  expect(errors).toEqual([])
})

test('꿈 일기: 목록 밖에서 연 꿈이나 새로 쓴 꿈에서 돌아오면 목록은 처음 상태로 열린다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { dreams: seedDreams(40) })
  await page.goto('/#/journal')
  await expect(page.getByTestId('dream-card')).toHaveCount(40)
  const body = page.locator('[data-testid="journal-screen"] .screen-body')

  // 목록을 내려 보고 검색까지 해 둔 채 홈으로 나갑니다.
  await page.getByTestId('dream-card').nth(30).scrollIntoViewIfNeeded()
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(500)
  await page.getByTestId('journal-search').fill('바다')
  await expect(page.getByTestId('dream-card')).toHaveCount(4)
  await page.getByRole('link', { name: '홈' }).click()

  // 홈의 최근 꿈을 열었다가 뒤로: 예전 검색어가 다시 걸려 있으면 안 됩니다.
  await page.getByTestId('home-recent-dream').first().click()
  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await expect(page.getByTestId('journal-search')).toHaveValue('')
  await expect(page.getByTestId('dream-card')).toHaveCount(40)

  // 다시 내려 본 뒤 홈에서 새 꿈을 기록하고 돌아오면: 맨 위에 방금 쓴 꿈이 보여야 합니다.
  await page.getByTestId('dream-card').nth(30).scrollIntoViewIfNeeded()
  await page.getByRole('link', { name: '홈' }).click()
  await page.getByTestId('home-add-dream').first().click()
  await page.getByTestId('editor-content').fill('방금 꾼 꿈')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('dream-detail')).toContainText('방금 꾼 꿈')
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  expect(await body.evaluate((el) => el.scrollTop)).toBe(0)
  await expect(page.getByTestId('dream-card').first()).toContainText('방금 꾼 꿈')
  await expect(page.getByTestId('dream-card').first()).toBeInViewport()
  expect(errors).toEqual([])
})

test('꿈 일기: 태그를 적다가 아래의 다른 버튼을 눌러도 그 버튼이 눌리고 태그도 들어간다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/journal/new')
  await page.getByTestId('editor-content').fill('긴 복도를 걸었다.')
  // 첫 태그가 들어가면 칩 한 줄이 새로 생겨 아래가 밀립니다. 그래도 누르던 버튼은 눌려야 해요.
  await page.getByTestId('editor-tags').getByRole('textbox').fill('학교')
  const mild = page.getByTestId('editor-techniques').getByRole('button', { name: 'MILD' })
  await mild.tap()
  await expect(page.getByTestId('editor-tags').getByRole('button', { name: '학교 삭제' })).toBeVisible()
  await expect(mild).toHaveAttribute('aria-pressed', 'true')

  // 꿈 신호를 적다가 바로 아래 태그 칩을 지울 때도 마찬가지
  await page.getByTestId('editor-signs').getByRole('textbox').fill('숫자가 바뀜')
  await page.getByTestId('editor-tags').getByRole('button', { name: '학교 삭제' }).tap()
  await expect(page.getByTestId('editor-signs').getByRole('button', { name: '숫자가 바뀜 삭제' })).toBeVisible()
  await expect(page.getByTestId('editor-tags').getByRole('button', { name: '학교 삭제' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('꿈 일기: 키보드가 올라온 좁은 화면에서도, 꿈 신호를 적다가 아래 태그 칩을 누르면 그 칩이 눌린다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  // 키보드가 올라와 화면 높이가 줄어든 상태. 꿈 신호 입력 칸의 윗부분이 화면 밖으로 밀려나 있게 됩니다.
  await page.setViewportSize({ width: 412, height: 500 })
  await page.goto('/#/journal/new')
  await page.getByTestId('editor-content').fill('긴 복도를 걸었다.')
  const tags = page.getByTestId('editor-tags')
  const signs = page.getByTestId('editor-signs')
  await tags.getByRole('textbox').fill('학교')
  await tags.getByRole('button', { name: '추가' }).tap()
  await expect(tags.getByRole('button', { name: '학교 삭제' })).toBeVisible()

  await signs.getByRole('textbox').fill('숫자가 바뀜')
  await tags.getByRole('button', { name: '학교 삭제' }).tap()
  await expect(signs.getByRole('button', { name: '숫자가 바뀜 삭제' })).toBeVisible()
  await expect(tags.getByRole('button', { name: '학교 삭제' })).toHaveCount(0)

  // 같은 높이에서 태그를 적다가 바로 아래 기법 칩을 눌러도 눌려야 해요
  await tags.getByRole('textbox').fill('바다')
  const mild = page.getByTestId('editor-techniques').getByRole('button', { name: 'MILD' })
  await mild.tap()
  await expect(tags.getByRole('button', { name: '바다 삭제' })).toBeVisible()
  await expect(mild).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})
