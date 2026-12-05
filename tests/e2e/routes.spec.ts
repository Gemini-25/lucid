import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { collectErrors, seed, type SeedData } from './helpers'

/**
 * 모든 화면을 빈 데이터 / 채워진 데이터로 열어 보고
 * 오류 화면·콘솔 오류·가로 넘침이 없는지 확인합니다.
 * SHOTS=<폴더> 를 주면 화면별 스크린샷도 남깁니다.
 */
const SHOTS = process.env.SHOTS

const now = Date.now()
const DAY = 86_400_000
function key(offsetDays: number): string {
  const d = new Date(now - offsetDays * DAY)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const plan = {
  wbtbEnabled: true,
  wbtbAfterMinutes: 300,
  wbtbAwakeMinutes: 10,
  cueEnabled: true,
  cueStartAfterMinutes: 360,
  cueIntervalMinutes: 30,
  cueCount: 4,
  cueVolume: 'soft',
}

const full: SeedData = {
  settings: { mySigns: ['학교', '물', '돌아가신 할머니'], mildPhrase: '' },
  dreams: Array.from({ length: 14 }, (_, i) => ({
    id: `d${i}`,
    date: key(i * 2),
    createdAt: now - i * 2 * DAY,
    updatedAt: now - i * 2 * DAY,
    title: i % 3 === 0 ? '' : `꿈 제목 ${i} — 아주 길어질 수도 있는 제목입니다 정말로 길게`,
    content:
      '학교 복도를 걷고 있었는데 창밖으로 바다가 보였다. 시계를 봤더니 숫자가 계속 바뀌어서 이상하다고 느꼈다.\n\n그 순간 꿈이라는 걸 알았다.',
    lucid: i % 4 === 0,
    vividness: (i % 5) + 1,
    mood: ['joy', 'calm', 'neutral', 'anxious', 'fear', 'sad'][i % 6],
    tags: ['비행', '학교', '바다', '가족'].slice(0, (i % 4) + 1),
    dreamSigns: ['학교', '숫자가 바뀜', '물'].slice(0, (i % 3) + 1),
    techniques: i % 4 === 0 ? ['mild', 'wbtb', 'journal'] : ['journal'],
  })),
  practice: [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `rc${i}`, at: now - i * 3_600_000, type: 'reality-check', durationSec: 25 })),
    { id: 'm1', at: now - DAY, type: 'mild', durationSec: 300 },
    { id: 's1', at: now - 2 * DAY, type: 'ssild', durationSec: 290 },
    { id: 'c1', at: now - 3 * DAY, type: 'cue-training', durationSec: 1200 },
  ],
  sessions: [
    {
      id: 'ses1',
      startedAt: now - 9 * 3_600_000,
      endedAt: now - 1 * 3_600_000,
      plan,
      wbtbAt: now - 4 * 3_600_000,
      cueTimes: [],
      wbtbWokeAt: now - 4 * 3_600_000,
      backToSleepAt: now - 3.8 * 3_600_000,
      techniques: ['wbtb', 'mild', 'cue'],
    },
  ],
}

const active = {
  id: 'act1',
  startedAt: now - 5.2 * 3_600_000,
  endedAt: null,
  plan,
  wbtbAt: now - 0.2 * 3_600_000,
  cueTimes: [now + 0.8 * 3_600_000, now + 1.3 * 3_600_000],
  wbtbWokeAt: null,
  backToSleepAt: null,
  techniques: ['wbtb', 'cue'],
}

const ROUTES = [
  '/',
  '/journal',
  '/journal/new',
  '/journal/d0',
  '/journal/d1',
  '/journal/d0/edit',
  '/journal/missing',
  '/practice',
  '/practice/reality-check',
  '/practice/mild',
  '/practice/ssild',
  '/practice/cue-training',
  '/practice/program',
  '/sleep',
  '/sleep/morning',
  '/more',
  '/more/stats',
  '/more/settings',
  '/more/signs',
  '/more/guide',
  '/more/guide/journal',
  '/more/guide/reality-check',
  '/more/guide/mild',
  '/more/guide/wbtb',
  '/more/guide/ssild',
  '/more/guide/cue',
  '/more/guide/missing',
  '/nowhere',
]

const ACTIVE_ROUTES = ['/', '/sleep', '/sleep/active', '/sleep/wbtb', '/practice/mild?from=wbtb', '/practice/ssild?from=wbtb', '/practice/cue-training']

async function check(page: import('@playwright/test').Page, route: string, label: string): Promise<void> {
  await page.goto(`/#${route}`)
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.screen').first()).toBeVisible()
  await expect(page.getByTestId('error-screen')).toHaveCount(0)
  // 가로 스크롤이 생기면 레이아웃이 깨진 것
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${route} 가로 넘침`).toBeLessThanOrEqual(1)
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true })
    const name = `${label}${route.replace(/[/?=]/g, '_')}.png`
    await page.screenshot({ path: `${SHOTS}/${name}`, fullPage: false })
  }
}

test('모든 화면: 채워진 데이터', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectErrors(page)
  await seed(page, full)
  for (const route of ROUTES) await check(page, route, 'full')
  expect(errors).toEqual([])
})

test('모든 화면: 빈 데이터', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectErrors(page)
  await seed(page)
  for (const route of ROUTES) await check(page, route, 'empty')
  expect(errors).toEqual([])
})

test('모든 화면: 수면 세션 진행 중', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectErrors(page)
  await seed(page, { ...full, activeSession: active })
  for (const route of ACTIVE_ROUTES) await check(page, route, 'active')
  expect(errors).toEqual([])
})

test('작은 화면(320px)과 큰 글씨에서도 넘치지 않는다', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 320, height: 568 })
  await seed(page, full)
  await page.addInitScript(() => {
    document.documentElement.style.fontSize = '21px'
  })
  for (const route of ['/', '/journal', '/journal/d1', '/journal/new', '/practice', '/sleep', '/more/stats', '/more/settings', '/more/guide', '/more/guide/mild']) {
    await check(page, route, 'small')
  }
})

test('탭 이동과 뒤로 가기', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, full)
  await page.goto('/#/')
  const tabs = page.locator('.tabbar a')
  await expect(tabs).toHaveCount(5)
  await tabs.nth(1).click()
  await expect(page.getByTestId('journal-screen')).toBeVisible()
  await tabs.nth(2).click()
  await expect(page.getByTestId('practice-screen')).toBeVisible()
  await tabs.nth(3).click()
  await expect(page.getByTestId('sleep-screen')).toBeVisible()
  await tabs.nth(4).click()
  await expect(page.getByTestId('more-screen')).toBeVisible()
  await page.getByTestId('more-guide').click()
  await expect(page.getByTestId('guide-screen')).toBeVisible()
  await expect(page.locator('.tabbar')).toHaveCount(0)
  await page.getByTestId('guide-item-mild').click()
  await expect(page.getByTestId('guide-detail')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('guide-screen')).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('more-screen')).toBeVisible()
  expect(errors).toEqual([])
})
