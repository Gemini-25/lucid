import { expect, test, type Page } from '@playwright/test'
import { collectErrors, readStored, seed } from './helpers'

/**
 * 눈 감고 듣는 음성 안내.
 * 브라우저에는 소리를 내지 않는 가짜 음성 엔진만 있습니다 (src/lib/tts.ts).
 * localStorage 'lucid.test.speech' 로 기기 상태를 고르고, 읽은 문장은 window.__lucidSpeech 에 남아요.
 * 실제 휴대폰의 목소리·읽는 속도는 여기서 확인하지 못합니다.
 */

interface Spoken {
  text: string
  at: number
  end: string
}

type SpeechMode = 'korean' | 'no-korean' | 'fail' | 'hang'

async function withSpeech(page: Page, mode: SpeechMode): Promise<void> {
  await page.addInitScript((m) => {
    // 같은 테스트 안에서 값을 바꾼 뒤 새로고침해도 다시 덮어쓰지 않도록 한 번만 실행
    if (window.sessionStorage.getItem('__speechSeeded')) return
    window.sessionStorage.setItem('__speechSeeded', '1')
    window.localStorage.setItem('lucid.test.speech', m)
  }, mode)
}

async function spoken(page: Page): Promise<Spoken[]> {
  return page.evaluate(() => (window as unknown as { __lucidSpeech?: Spoken[] }).__lucidSpeech ?? [])
}

async function sounds(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __lucidSounds?: string[] }).__lucidSounds ?? [])
}

async function runSeconds(page: Page, seconds: number): Promise<void> {
  for (let i = 0; i < seconds; i++) await page.clock.runFor(1_000)
}

const NIGHT = new Date('2026-12-04T23:00:00+09:00')

test('음성 안내 SSILD: 틱 대신 감각 이름을 말하고, 종소리 뒤에 마무리 문장을 읽는다', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = collectErrors(page)
  await seed(page, { settings: { voiceGuide: true } })
  await withSpeech(page, 'korean')
  await page.clock.install({ time: NIGHT })
  await page.goto('/#/practice/ssild')
  await expect(page.getByTestId('ssild-voice-note')).toBeVisible()
  await expect(page.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('ssild-start').click()
  await expect(page.getByTestId('ssild-phase')).toBeVisible()
  await runSeconds(page, 280)
  await expect(page.getByTestId('ssild-done')).toBeVisible()
  await runSeconds(page, 16)

  const lines = await spoken(page)
  expect(lines.slice(0, 4).map((l) => l.text)).toEqual(['시각', '청각', '촉각', '시각'])
  expect(lines[12].text).toContain('감은 눈 뒤의 어둠을 그저 바라보세요')
  expect(lines).toHaveLength(25)
  expect(lines[24].text).toContain('주기를 모두 마쳤어요')
  expect(lines.every((l) => l.end === 'done')).toBe(true)
  const played = await sounds(page)
  expect(played.filter((s) => s === 'tick')).toHaveLength(0)
  expect(played.filter((s) => s === 'bell')).toHaveLength(1)
  await expect
    .poll(async () => (await readStored<Array<{ type: string }>>(page, 'lucid.practice.v1'))?.map((p) => p.type))
    .toEqual(['ssild'])
  expect(errors).toEqual([])
})

test('음성 안내 소리 신호 훈련: 안내 문장을 읽고, 신호만 울리는 구간에서는 한 번만 말한다', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = collectErrors(page)
  await seed(page, {
    settings: { voiceGuide: true },
    practice: [{ id: 'p0', at: Date.now() - 86_400_000, type: 'cue-training', durationSec: 360 }],
  })
  await withSpeech(page, 'korean')
  await page.clock.install({ time: NIGHT })
  await page.goto('/#/practice/cue-training')
  await expect(page.getByTestId('cue-voice-note')).toBeVisible()
  await page.getByTestId('cue-start').click()
  await expect(page.getByTestId('cue-guided')).toBeVisible()
  const startedAt = await page.evaluate(() => Date.now())
  await runSeconds(page, 345)
  await expect(page.getByTestId('cue-complete')).toBeVisible()

  const lines = await spoken(page)
  expect(lines).toHaveLength(7)
  expect(lines[0].text).toBe('신호를 알아차리는 순간, 자각이 깨어나요.')
  expect(lines[6].text).toContain('이제 눈을 감으세요')
  expect(lines.every((l) => l.end === 'done')).toBe(true)
  // 첫 문장은 신호가 끝난 뒤(2초 뒤)에 시작하고, 마지막 문장은 첫 '신호만' 신호(120초)보다 30초 넘게 먼저 시작해요.
  expect(lines[0].at - startedAt).toBeGreaterThanOrEqual(1_900)
  expect(lines[6].at - startedAt).toBeLessThan(80_000)
  expect((await sounds(page)).filter((s) => s === 'cue')).toHaveLength(5)
  expect(errors).toEqual([])
})

test('음성 안내 MILD: 단계에 들어설 때 안내를 읽고, 헤더의 스위치로 끄면 조용해지며 설정에 저장된다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { settings: { voiceGuide: true } })
  await withSpeech(page, 'korean')
  await page.clock.install({ time: NIGHT })
  await page.goto('/#/practice/mild')
  await expect(page.getByTestId('mild-step-recall')).toBeVisible()
  await page.clock.runFor(1_000)
  await expect.poll(async () => (await spoken(page)).map((l) => l.end)).toEqual(['speaking'])
  await page.getByTestId('mild-next').click()
  await page.clock.runFor(1_000)
  const lines = await spoken(page)
  expect(lines.map((l) => l.end)).toEqual(['cancelled', 'speaking'])
  expect(lines[1].text).toContain('꿈 신호를 찾아보세요')

  await page.getByTestId('voice-toggle').click()
  await expect(page.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'false')
  expect((await spoken(page)).map((l) => l.end)).toEqual(['cancelled', 'cancelled'])
  await expect
    .poll(async () => (await readStored<{ voiceGuide?: boolean }>(page, 'lucid.settings.v1'))?.voiceGuide)
    .toBe(false)
  await page.clock.runFor(1_000)
  await page.getByTestId('mild-next').click()
  await page.clock.runFor(2_000)
  expect(await spoken(page)).toHaveLength(2)
  expect(errors).toEqual([])
})

test('음성 안내를 쓸 수 없는 환경에서는 지금까지와 똑같이 틱으로 안내한다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { settings: { voiceGuide: true } })
  await page.clock.install({ time: NIGHT })
  await page.goto('/#/practice/ssild')
  await expect(page.getByTestId('voice-hint')).toBeVisible()
  await expect(page.getByTestId('voice-toggle')).toHaveCount(0)
  await page.getByTestId('ssild-start').click()
  for (let i = 0; i < 30; i++) await page.clock.runFor(10_000)
  await expect(page.getByTestId('ssild-done')).toBeVisible()
  expect(await spoken(page)).toHaveLength(0)
  expect((await sounds(page)).filter((s) => s === 'tick').length).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

test('음성 안내는 기본으로 꺼져 있다: 한국어 음성이 있어도 켜기 전에는 말하지 않는다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await withSpeech(page, 'korean')
  await page.clock.install({ time: NIGHT })
  await page.goto('/#/practice/ssild')
  await expect(page.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('ssild-voice-note')).toHaveCount(0)
  await expect(page.getByTestId('voice-hint')).toHaveCount(0)
  await page.getByTestId('ssild-start').click()
  await runSeconds(page, 12)
  expect(await spoken(page)).toHaveLength(0)
  expect((await sounds(page)).filter((s) => s === 'tick').length).toBeGreaterThanOrEqual(6)
  expect(errors).toEqual([])
})

test('설정: 음성 안내를 켜면 저장되고, 들어 보기가 문장을 읽는다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page)
  await withSpeech(page, 'korean')
  await page.goto('/#/more/settings')
  await expect(page.getByTestId('settings-voice-toggle')).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('settings-voice-toggle').tap()
  await expect
    .poll(async () => (await readStored<{ voiceGuide?: boolean }>(page, 'lucid.settings.v1'))?.voiceGuide)
    .toBe(true)
  await page.getByTestId('settings-voice-test').tap()
  await expect.poll(async () => (await spoken(page)).length).toBe(1)
  await expect(page.getByTestId('settings-voice-test')).toHaveText('멈추기')
  await page.getByTestId('settings-voice-test').tap()
  await expect(page.getByTestId('settings-voice-test')).toHaveText('들어 보기')
  expect((await spoken(page))[0].end).toBe('cancelled')

  // 새로 열어도 켜진 채로 남아 있어요.
  await page.reload()
  await expect(page.getByTestId('settings-voice-toggle')).toHaveAttribute('aria-checked', 'true')
  expect(errors).toEqual([])
})

test('설정: 한국어 음성이 없으면 까닭을 알려 주고, 음성 설정에 다녀오면 다시 확인한다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { settings: { voiceGuide: true } })
  await withSpeech(page, 'no-korean')
  await page.goto('/#/more/settings')
  await expect(page.getByTestId('settings-voice-status')).toContainText('한국어 음성을 찾지 못했어요')
  await expect(page.getByTestId('settings-voice-test')).toHaveCount(0)
  await page.getByTestId('settings-voice-open').tap()
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __lucidSpeechSettingsOpened?: number }).__lucidSpeechSettingsOpened),
    )
    .toBe(1)
  // 휴대폰 설정에서 한국어 음성을 내려받고 돌아온 것처럼
  await page.evaluate(() => {
    window.localStorage.setItem('lucid.test.speech', 'korean')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByTestId('settings-voice-test')).toBeVisible()
  await expect(page.getByTestId('settings-voice-open')).toHaveCount(0)
  await expect(page.getByTestId('settings-voice-status')).toContainText('이 휴대폰의 한국어 음성으로 읽어 드려요')
  expect(errors).toEqual([])
})
