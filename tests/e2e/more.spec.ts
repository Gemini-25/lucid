import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { collectErrors, pendingNotifications, readStored, seed } from './helpers'

const dream = (id: string, date: string, lucid: boolean) => ({
  id,
  date,
  createdAt: new Date(`${date}T08:00:00+09:00`).getTime(),
  updatedAt: new Date(`${date}T08:00:00+09:00`).getTime(),
  title: `꿈 ${id}`,
  content: '내용',
  lucid,
  vividness: 4,
  mood: 'joy',
  tags: ['비행'],
  dreamSigns: ['학교'],
  techniques: lucid ? ['mild', 'wbtb'] : ['journal'],
})

test('설정: 알림을 끄고 켜면 예약이 따라 바뀐다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/more')
  await page.getByTestId('more-settings').click()
  await expect(page.getByTestId('settings-screen')).toBeVisible()
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'rc').length).toBeGreaterThan(20)

  await page.getByTestId('settings-rc-toggle').click()
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'rc').length).toBe(0)
  await page.getByTestId('settings-morning-toggle').click()
  await expect.poll(async () => (await pendingNotifications(page)).length).toBe(0)

  await page.getByTestId('settings-rc-toggle').click()
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'rc').length).toBeGreaterThan(20)
  const settings = await readStored<{ rcEnabled: boolean; morningEnabled: boolean }>(page, 'lucid.settings.v1')
  expect(settings).toMatchObject({ rcEnabled: true, morningEnabled: false })
  expect(errors).toEqual([])
})

test('백업: 내보낸 파일을 초기화 뒤에 다시 가져올 수 있다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { dreams: [dream('a', '2026-12-03', true), dream('b', '2026-12-02', false)] })
  await page.goto('/#/more/settings')

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('settings-export').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^lucid-backup-.*\.json$/)
  const file = await download.path()
  const text = await readFile(file, 'utf8')
  const parsed = JSON.parse(text) as { format: string; data: { dreams: unknown[] } }
  expect(parsed.format).toBe('lucid-backup')
  expect(parsed.data.dreams).toHaveLength(2)

  // 초기화 → 온보딩으로
  await page.getByTestId('settings-reset').click()
  await page.getByTestId('confirm-dialog').getByRole('button', { name: '모두 삭제' }).click()
  await expect(page.getByTestId('onboarding-screen')).toBeVisible()
  await expect.poll(async () => (await readStored<unknown[]>(page, 'lucid.dreams.v1'))?.length).toBe(0)
  await expect.poll(async () => (await pendingNotifications(page)).length).toBe(0)

  // 온보딩을 다시 마치고 가져오기
  await page.getByTestId('onboarding-next').click()
  await page.getByTestId('onboarding-next').click()
  await page.getByTestId('onboarding-ack').click()
  await page.getByTestId('onboarding-next').click()
  await page.getByTestId('onboarding-next').click()
  await page.getByTestId('onboarding-start').click()
  await page.goto('/#/more/settings')
  await page.getByTestId('settings-import').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect(page.getByTestId('confirm-dialog')).toContainText('2')
  await page.getByTestId('confirm-dialog').getByRole('button').last().click()
  await expect.poll(async () => (await readStored<unknown[]>(page, 'lucid.dreams.v1'))?.length).toBe(2)

  // 잘못된 파일은 거부
  await page.getByTestId('settings-import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('not json') })
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
  await expect.poll(async () => (await readStored<unknown[]>(page, 'lucid.dreams.v1'))?.length).toBe(2)
  expect(errors).toEqual([])
})

test('통계와 가이드가 데이터와 함께 열린다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, {
    dreams: [dream('a', '2026-12-03', true), dream('b', '2026-12-02', false), dream('c', '2026-11-20', false)],
    practice: [{ id: 'p1', at: Date.now() - 3600_000, type: 'reality-check', durationSec: 20 }],
  })
  await page.goto('/#/more/stats')
  await expect(page.getByTestId('stats-screen')).toContainText('33%')
  await expect(page.getByTestId('stats-screen')).toContainText('학교')

  await page.goto('/#/more/guide')
  await expect(page.getByTestId('guide-screen')).toBeVisible()
  await expect(page.getByTestId('guide-safety')).toBeVisible()
  for (const id of ['journal', 'reality-check', 'mild', 'wbtb', 'ssild', 'cue']) {
    await page.goto(`/#/more/guide/${id}`)
    await expect(page.getByTestId('guide-detail')).toBeVisible()
    await expect(page.getByTestId('guide-detail').locator('ol.steps li').first()).toBeVisible()
  }
  await page.goto('/#/more/guide/nope')
  await expect(page.getByTestId('guide-detail')).toBeVisible()
  await expect(page.getByTestId('guide-detail').locator('ol.steps')).toHaveCount(0)
  expect(errors).toEqual([])
})

test("설정: 내 꿈 신호를 적다가 '추가' 없이 아래 스위치를 눌러도 신호가 저장되고 스위치도 바뀐다", async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/more/settings')
  const toggle = page.getByTestId('settings-haptics-toggle')
  const before = await toggle.getAttribute('aria-checked')
  await page.getByTestId('settings-signs').getByRole('textbox').fill('옛날 학교')
  await toggle.tap()
  await expect(page.getByTestId('settings-signs').getByRole('button', { name: '옛날 학교 삭제' })).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true')
  await expect
    .poll(async () => (await readStored<{ mySigns?: string[] }>(page, 'lucid.settings.v1'))?.mySigns)
    .toEqual(['옛날 학교'])
  expect(errors).toEqual([])
})
