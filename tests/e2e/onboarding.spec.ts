import { expect, test } from '@playwright/test'
import { collectErrors, pendingNotifications, readStored } from './helpers'

test('첫 실행: 온보딩을 마치면 홈으로 가고 알림이 예약된다', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/')
  await expect(page.getByTestId('onboarding-screen')).toBeVisible()
  expect(page.url()).toContain('#/onboarding')

  await page.getByTestId('onboarding-next').click() // 환영 → 원리
  await page.getByTestId('onboarding-next').click() // 원리 → 안전 안내
  await expect(page.getByTestId('onboarding-next')).toBeDisabled()
  await page.getByTestId('onboarding-ack').click()
  await page.getByTestId('onboarding-next').click() // 안전 → 알림
  await page.getByTestId('onboarding-allow').click()
  await page.getByTestId('onboarding-next').click() // 알림 → 준비
  await page.getByTestId('onboarding-start').click()

  await expect(page.getByTestId('home-screen')).toBeVisible()
  await expect(page.locator('.tabbar')).toBeVisible()

  await expect
    .poll(async () => (await readStored<{ onboarded: boolean }>(page, 'lucid.settings.v1'))?.onboarded)
    .toBe(true)
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'rc').length).toBeGreaterThan(20)
  const pending = await pendingNotifications(page)
  expect(pending.filter((n) => n.kind === 'morning')).toHaveLength(14)
  expect(pending.every((n) => n.at > Date.now())).toBe(true)

  // 새로 고침해도 온보딩으로 돌아가지 않는다
  await page.reload()
  await expect(page.getByTestId('home-screen')).toBeVisible()
  expect(errors).toEqual([])
})

test('온보딩 전에는 어떤 주소로 들어와도 온보딩으로 보낸다', async ({ page }) => {
  await page.goto('/#/sleep/active')
  await expect(page.getByTestId('onboarding-screen')).toBeVisible()
  await page.goto('/#/journal/unknown-id')
  await expect(page.getByTestId('onboarding-screen')).toBeVisible()
})
