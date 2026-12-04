import { expect, test } from '@playwright/test'
import { collectErrors, pendingNotifications, readStored, seed } from './helpers'

interface StoredSession {
  id: string
  startedAt: number
  endedAt: number | null
  wbtbAt: number | null
  wbtbWokeAt: number | null
  backToSleepAt: number | null
  cueTimes: number[]
  techniques: string[]
}

const HOUR = 3_600_000

test('하룻밤 전체 흐름: 수면 시작 → WBTB 알람 → MILD → 다시 잠 → 소리 신호 → 아침 기록', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  const bedtime = new Date('2026-12-04T23:00:00+09:00').getTime()
  await page.clock.install({ time: bedtime })
  await page.goto('/#/sleep')
  await expect(page.getByTestId('sleep-screen')).toBeVisible()
  await expect(page.getByTestId('sleep-timeline')).toContainText('WBTB')
  await expect(page.getByTestId('sleep-timeline')).toContainText('오전 4:00')

  // 수면 시작 → 알람 예약
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  await expect(page.getByTestId('sleep-clock')).toBeVisible()
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'wbtb').length).toBe(3)
  const pending = await pendingNotifications(page)
  const wbtb = pending.filter((n) => n.kind === 'wbtb')
  const cues = pending.filter((n) => n.kind === 'cue')
  expect(Math.abs(wbtb[0].at - (bedtime + 5 * HOUR))).toBeLessThan(60_000)
  expect(wbtb[1].at - wbtb[0].at).toBe(5 * 60_000)
  expect(cues).toHaveLength(4)
  expect(Math.abs(cues[0].at - (bedtime + 6 * HOUR))).toBeLessThan(60_000)

  // 5시간 뒤: WBTB 알람이 울리고 안내 화면으로 이동
  await page.clock.fastForward(5 * HOUR + 30_000)
  await expect(page.getByTestId('wbtb-screen')).toBeVisible()
  const sounds1 = await page.evaluate(() => (window as unknown as { __lucidSounds?: string[] }).__lucidSounds ?? [])
  expect(sounds1).toContain('wbtb')
  await expect.poll(async () => (await readStored<StoredSession>(page, 'lucid.active.v1'))?.wbtbWokeAt ?? null).not.toBeNull()
  // 깼다고 기록되면 남은 WBTB 알람은 취소
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'wbtb').length).toBe(0)

  // MILD 를 하고 다시 잠자리에
  await page.getByTestId('wbtb-mild').click()
  await expect(page.getByTestId('mild-screen')).toBeVisible()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-rep').click()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-next').click()
  await page.getByTestId('mild-done').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  const active = (await readStored<StoredSession>(page, 'lucid.active.v1'))!
  expect(active.backToSleepAt).not.toBeNull()
  expect(active.techniques).toEqual(expect.arrayContaining(['wbtb', 'cue', 'mild']))

  // 1시간 반 뒤: 소리 신호가 울린다
  await page.clock.fastForward(1.5 * HOUR)
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __lucidSounds?: string[] }).__lucidSounds ?? []))
    .toContain('cue')

  // 아침: 세션 종료 → 알람 모두 취소 → 꿈 기록으로
  await page.clock.fastForward(2 * HOUR)
  await page.getByTestId('sleep-end').click()
  await page.getByTestId('confirm-dialog').getByRole('button').last().click()
  await expect(page.getByTestId('morning-screen')).toBeVisible()
  await expect.poll(async () => readStored(page, 'lucid.active.v1')).toBeNull()
  const sessions = (await readStored<StoredSession[]>(page, 'lucid.sessions.v1'))!
  expect(sessions).toHaveLength(1)
  expect(sessions[0].endedAt! - sessions[0].startedAt).toBeGreaterThan(8 * HOUR)
  await expect
    .poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'wbtb' || n.kind === 'cue').length)
    .toBe(0)

  await page.getByTestId('morning-record').click()
  await expect(page.getByTestId('dream-editor')).toBeVisible()
  await page.getByTestId('editor-content').fill('꿈속에서 꿈인 걸 알아차렸다')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('dream-detail')).toBeVisible()
  const dreams = (await readStored<Array<{ techniques: string[] }>>(page, 'lucid.dreams.v1'))!
  // 어젯밤 사용한 기법이 자동으로 채워진다
  expect(dreams[0].techniques).toEqual(expect.arrayContaining(['wbtb', 'mild']))
  expect(errors).toEqual([])
})

test('수면 계획: 바꾼 값이 저장되고 예상 시간표에 반영된다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.clock.install({ time: new Date('2026-12-04T23:00:00+09:00') })
  await page.goto('/#/sleep')
  await page.getByTestId('sleep-wbtb-toggle').click()
  await expect(page.getByTestId('sleep-timeline')).not.toContainText('WBTB')
  await page.getByTestId('sleep-cue-toggle').click()
  await expect(page.getByTestId('sleep-timeline')).toContainText('예약할 알람이 없어요')
  await expect
    .poll(async () => (await readStored<{ plan: { wbtbEnabled: boolean; cueEnabled: boolean } }>(page, 'lucid.settings.v1'))?.plan)
    .toMatchObject({ wbtbEnabled: false, cueEnabled: false })

  // 알람 없이 시작해도 세션은 만들어지고 예약은 없다
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  const pending = await pendingNotifications(page)
  expect(pending.filter((n) => n.kind === 'wbtb' || n.kind === 'cue')).toHaveLength(0)
  expect(errors).toEqual([])
})

test('알림 권한이 꺼져 있으면 경고하고, 그래도 시작할 수 있다', async ({ page }) => {
  await seed(page)
  await page.addInitScript(() => window.localStorage.setItem('lucid.test.notifPermission', 'denied'))
  await page.goto('/#/sleep')
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('confirm-dialog')).toBeVisible()
  await page.getByTestId('confirm-dialog').getByRole('button', { name: '그래도 시작' }).click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  expect(await pendingNotifications(page)).toHaveLength(0)
})

test('세션이 없을 때 수면 모드 주소로 들어오면 수면 탭으로 돌려보낸다', async ({ page }) => {
  await seed(page)
  for (const path of ['/#/sleep/active', '/#/sleep/wbtb']) {
    await page.goto(path)
    await expect(page.getByTestId('sleep-screen')).toBeVisible()
  }
  await page.goto('/#/sleep/morning')
  await expect(page.getByTestId('home-screen')).toBeVisible()
})

test('진행 중인 세션은 앱을 다시 열어도 이어지고 알람이 다시 예약된다', async ({ page }) => {
  await seed(page)
  await page.goto('/#/sleep')
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  await expect.poll(async () => readStored(page, 'lucid.active.v1')).not.toBeNull()
  await page.goto('about:blank')
  await page.goto('/#/')
  await expect(page.getByTestId('home-open-sleep')).toBeVisible()
  await expect.poll(async () => (await pendingNotifications(page)).filter((n) => n.kind === 'wbtb').length).toBe(3)
  await page.getByTestId('home-open-sleep').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
})

test('수면 모드에서 꿈을 메모하면 저장 뒤 수면 화면으로 돌아온다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/sleep')
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()

  await page.getByTestId('sleep-note').click()
  await page.getByTestId('editor-content').fill('새벽에 잠깐 깼을 때 적은 꿈')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()

  // 알람 시각 전에 '깼어요' 를 누르면 그 알람이 울리지 않는다고 한 번 확인합니다.
  await page.getByTestId('sleep-woke').click()
  await page.getByTestId('confirm-dialog').getByRole('button').last().click()
  await expect(page.getByTestId('wbtb-screen')).toBeVisible()
  await page.getByTestId('wbtb-note').click()
  await page.getByTestId('editor-content').fill('WBTB 중에 떠올린 장면')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('wbtb-screen')).toBeVisible()

  const dreams = await readStored<{ content: string }[]>(page, 'lucid.dreams.v1')
  expect(dreams?.map((d) => d.content).sort()).toEqual(['WBTB 중에 떠올린 장면', '새벽에 잠깐 깼을 때 적은 꿈'])
  expect(errors).toEqual([])
})

test('WBTB 를 다녀온 뒤에도 수면 모드의 뒤로 가기는 한 번에 수면 탭으로 나간다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await page.goto('/#/sleep')
  await page.getByTestId('sleep-start').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()

  // WBTB 화면의 뒤로 → 수면 모드, 수면 모드의 뒤로 → 수면 탭
  await page.getByTestId('sleep-woke').click()
  await page.getByTestId('confirm-dialog').getByRole('button').last().click()
  await expect(page.getByTestId('wbtb-screen')).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('sleep-screen')).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#/sleep')

  // 다시 들어가 '그냥 다시 자기' 로 돌아온 뒤: 뒤로 한 번이면 나가고, 다시 잠든 기록은 그대로
  await page.getByTestId('sleep-open-active').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  await page.getByTestId('sleep-woke').click()
  await expect(page.getByTestId('wbtb-screen')).toBeVisible()
  await page.getByTestId('wbtb-back-to-sleep').click()
  await expect(page.getByTestId('sleep-active')).toBeVisible()
  await expect
    .poll(async () => (await readStored<StoredSession>(page, 'lucid.active.v1'))?.backToSleepAt ?? null)
    .not.toBeNull()
  const before = await readStored<StoredSession>(page, 'lucid.active.v1')

  await page.getByRole('button', { name: '뒤로' }).click()
  await expect(page.getByTestId('sleep-screen')).toBeVisible()
  await expect(page.getByTestId('wbtb-screen')).toHaveCount(0)
  // 저장이 한 박자 늦게 일어나더라도 달라진 것이 없어야 합니다.
  await page.waitForTimeout(600)
  expect(await readStored<StoredSession>(page, 'lucid.active.v1')).toEqual(before)
  expect(errors).toEqual([])
})
