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
