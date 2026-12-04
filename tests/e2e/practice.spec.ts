import { expect, test } from '@playwright/test'
import { collectErrors, readStored, seed } from './helpers'

interface StoredPractice {
  type: string
  durationSec: number
}

test('현실 확인: 3단계를 마치면 훈련 기록이 남는다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/practice')
  await expect(page.getByTestId('practice-screen')).toBeVisible()
  await page.getByTestId('practice-rc').click()
  await expect(page.getByTestId('rc-screen')).toBeVisible()
  await page.getByTestId('rc-next').click()
  await page.getByTestId('rc-next').click()
  await page.getByTestId('rc-done').click()
  await expect
    .poll(async () => (await readStored<StoredPractice[]>(page, 'lucid.practice.v1'))?.map((p) => p.type))
    .toEqual(['reality-check'])
  await page.goto('/#/')
  await expect(page.getByTestId('home-rc-today')).toContainText('1')
  expect(errors).toEqual([])
})

test('MILD: 끝까지 진행하면 기록되고 다짐 횟수가 올라간다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/practice/mild')
  await expect(page.getByTestId('mild-screen')).toBeVisible()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-next').click()
  for (let i = 0; i < 3; i++) await page.getByTestId('mild-rep').click()
  await expect(page.getByTestId('mild-screen')).toContainText('3번')
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-done').click()
  await expect
    .poll(async () => (await readStored<StoredPractice[]>(page, 'lucid.practice.v1'))?.map((p) => p.type))
    .toEqual(['mild'])
  expect(errors).toEqual([])
})

test('SSILD: 가짜 시계로 끝까지 진행하면 기록된다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.clock.install({ time: new Date('2026-12-04T23:00:00+09:00') })
  await page.goto('/#/practice/ssild')
  await expect(page.getByTestId('ssild-screen')).toBeVisible()
  await page.getByTestId('ssild-start').click()
  await expect(page.getByTestId('ssild-phase')).toBeVisible()
  // 빠른 주기 4회(36초) + 느린 주기 4회 × 3감각 × 20초(240초) = 276초
  for (let i = 0; i < 30; i++) await page.clock.runFor(10_000)
  await expect(page.getByTestId('ssild-done')).toBeVisible()
  await page.getByTestId('ssild-done').click()
  await expect
    .poll(async () => (await readStored<StoredPractice[]>(page, 'lucid.practice.v1'))?.map((p) => p.type))
    .toEqual(['ssild'])
  const sounds = await page.evaluate(() => (window as unknown as { __lucidSounds?: string[] }).__lucidSounds ?? [])
  expect(sounds.filter((s) => s === 'tick').length).toBeGreaterThan(10)
  expect(sounds).toContain('bell')
  expect(errors).toEqual([])
})

test('소리 신호 훈련(짧은 훈련): 신호가 울리고, 끝나면 기록과 수면 세션이 생긴다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, {
    practice: [{ id: 'p0', at: Date.now() - 86_400_000, type: 'cue-training', durationSec: 360 }],
  })
  await page.clock.install({ time: new Date('2026-12-04T23:00:00+09:00') })
  await page.goto('/#/practice/cue-training?from=sleep')
  await expect(page.getByTestId('cue-screen')).toBeVisible()
  await page.getByTestId('cue-play').click()
  await page.getByTestId('cue-start').click()
  for (let i = 0; i < 45; i++) await page.clock.runFor(10_000)
  // 세션이 시작되어 수면 모드 화면으로 이동
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  const practice = (await readStored<StoredPractice[]>(page, 'lucid.practice.v1'))!
  expect(practice.map((p) => p.type)).toEqual(['cue-training', 'cue-training'])
  const active = await readStored<{ techniques: string[] }>(page, 'lucid.active.v1')
  expect(active?.techniques).toContain('cue')
  const sounds = await page.evaluate(() => (window as unknown as { __lucidSounds?: string[] }).__lucidSounds ?? [])
  expect(sounds.filter((s) => s === 'cue').length).toBeGreaterThanOrEqual(5)
  expect(errors).toEqual([])
})
