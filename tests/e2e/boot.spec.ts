import { expect, test } from '@playwright/test'
import { seed } from './helpers'

/**
 * index.html 의 시작 안내. 앱 코드(ES2020)가 실행되지 못하는 상황에서
 * 빈 화면 대신 무엇을 해야 하는지 보여 주는지 확인합니다.
 */
test.describe('아주 오래된 WebView', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Linux; Android 9; SM-G960N Build/PPR1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/74.0.3729.136 Mobile Safari/537.36',
  })

  test('빈 화면 대신 WebView 업데이트 안내를 보여 준다', async ({ page }) => {
    // 그런 WebView 는 앱 코드를 실행하지 못합니다. 스크립트를 막아 그 상황을 흉내 냅니다.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.goto('/')
    const notice = page.getByTestId('boot-error')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('루시드를 열 수 없어요')
    await expect(notice).toContainText('Android 시스템 WebView')
  })
})

test('앱 코드를 불러오지 못하면 잠시 뒤 다시 열어 보라는 안내를 보여 준다', async ({ page }) => {
  await page.route('**/assets/*.js', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByTestId('boot-error')).toHaveCount(0)
  await expect(page.getByTestId('boot-error')).toContainText('앱을 시작하지 못했어요', { timeout: 8000 })
})

test('정상적으로 열리면 시작 안내는 보이지 않는다', async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await expect(page.getByTestId('home-screen')).toBeVisible()
  await page.waitForTimeout(3500)
  await expect(page.getByTestId('boot-error')).toHaveCount(0)
})
