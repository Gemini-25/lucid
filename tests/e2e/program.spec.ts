import { expect, test, type Page } from '@playwright/test'
import { collectErrors, readStored, seed } from './helpers'

interface StoredSettings {
  program: { startDate: string; manualDone: string[]; rcTargets: Array<{ from: string; target: number }> } | null
}

/** 설정의 현실 확인 하루 횟수 기본값 (src/lib/types.ts 의 DEFAULT_SETTINGS.rcPerDay) */
const DEFAULT_RC_PER_DAY = 8

const HOUR = 3_600_000

interface ProgramClock {
  /** 이 테스트의 '지금' (실제 현재 시각에 고정) */
  now: number
  /** 프로그램 기준 오늘의 날짜 키 (새벽 4시에 하루가 바뀝니다) */
  today: string
  /** 프로그램 기준 오늘이 시작된 시각 (가장 가까운 지난 새벽 4시) */
  dayStart: number
}

/**
 * 실제 현재 시각을 기준으로 날짜를 만듭니다.
 *  - 앱과 같은 방식으로(브라우저의 시간대에서, 새벽 4시 전이면 전날) '오늘' 을 구해요.
 *  - 테스트 도중에 새벽 4시를 넘겨 날짜가 어긋나지 않도록, 브라우저의 시각을 그 순간에 고정합니다.
 *    (타이머는 그대로 흐르므로 버튼의 짧은 잠금이나 토스트는 평소처럼 동작해요.)
 * seed() 와 page.goto() 보다 먼저 불러야 합니다.
 */
async function fixProgramClock(page: Page): Promise<ProgramClock> {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  const local = await page.evaluate((at) => {
    const d = new Date(at)
    if (d.getHours() < 4) d.setDate(d.getDate() - 1)
    d.setHours(4, 0, 0, 0)
    const pad = (n: number) => String(n).padStart(2, '0')
    return { today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, dayStart: d.getTime() }
  }, now)
  return { now, ...local }
}

/** 날짜 키를 days 일만큼 옮깁니다 (달력 계산이라 시간대와 상관없어요). */
function shiftKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** 가로 스크롤이 생기면 레이아웃이 깨진 것 (routes.spec.ts 와 같은 확인) */
async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${label} 가로 넘침`).toBeLessThanOrEqual(1)
}

const dream = (id: string, date: string, lucid: boolean, at: number) => ({
  id,
  date,
  createdAt: at,
  updatedAt: at,
  title: `꿈 ${id}`,
  content: '내용',
  lucid,
  vividness: 3,
  mood: 'neutral',
  tags: [],
  dreamSigns: [],
  techniques: ['journal'],
})

const plan = {
  wbtbEnabled: true,
  wbtbAfterMinutes: 300,
  wbtbAwakeMinutes: 10,
  cueEnabled: false,
  cueStartAfterMinutes: 360,
  cueIntervalMinutes: 30,
  cueCount: 4,
  cueVolume: 'soft',
}

test('훈련 탭에서 시작하면 1일차가 되고, 홈에는 오늘의 루틴 대신 프로그램 카드가 나온다', async ({ page }) => {
  const errors = collectErrors(page)
  const { today } = await fixProgramClock(page)
  await seed(page)
  await page.goto('/#/practice')
  await expect(page.getByTestId('practice-screen')).toBeVisible()
  await expect(page.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'none')
  await page.getByTestId('practice-program').click()

  await expect(page.getByTestId('program-screen')).toBeVisible()
  await expect(page.getByTestId('program-intro')).toBeVisible()
  await expect(page.getByTestId('program-outline-1')).toContainText('기록과 관찰')
  await expect(page.getByTestId('program-outline-2')).toContainText('기법 더하기')
  await expect(page.getByTestId('program-safety')).toBeVisible()

  await page.getByTestId('program-start-today').click()
  await expect(page.getByTestId('program-active')).toBeVisible()
  await expect(page.getByTestId('program-day')).toContainText('1일차')
  await expect(page.getByTestId('program-week-title')).toContainText('기록과 관찰')
  await expect(page.getByTestId('program-today-count')).toHaveText('0/2')
  await expect(page.getByTestId('program-day-1')).toHaveAttribute('data-mark', 'today')
  await expect(page.getByTestId('program-day-14')).toHaveAttribute('data-mark', 'future')
  await expect
    .poll(async () => (await readStored<StoredSettings>(page, 'lucid.settings.v1'))?.program)
    .toEqual({ startDate: today, manualDone: [], rcTargets: [{ from: today, target: DEFAULT_RC_PER_DAY }] })

  // 홈: 오늘 할 일 두 가지가 프로그램 카드에 있고, '오늘의 루틴' 은 보이지 않아요.
  await page.goto('/#/')
  await expect(page.getByTestId('home-screen')).toBeVisible()
  const card = page.getByTestId('home-program')
  await expect(card).toBeVisible()
  await expect(page.getByTestId('home-program-title')).toContainText('1일차')
  await expect(card.getByTestId('program-task-journal')).toBeVisible()
  await expect(card.getByTestId('program-task-rc')).toBeVisible()
  await expect(card.getByTestId('program-task-mild')).toHaveCount(0)
  await expect(page.getByTestId('home-routine')).toHaveCount(0)
  await expect(page.getByText('오늘의 루틴')).toHaveCount(0)

  // 새로 고침 뒤에도 프로그램이 이어지고, 카드에서 전체 화면으로 갈 수 있어요.
  await page.reload()
  await expect(page.getByTestId('home-program')).toBeVisible()
  await page.getByTestId('home-program-open').click()
  await expect(page.getByTestId('program-day')).toContainText('1일차')

  await page.goto('/#/practice')
  await expect(page.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'active')
  await expect(page.getByTestId('practice-program-status')).toContainText('1일차 진행 중')
  expect(errors).toEqual([])
})

test('9일차: 저장된 기록에서 MILD 완료와 횟수를 계산해 보여 준다', async ({ page }) => {
  const errors = collectErrors(page)
  const { now, today, dayStart } = await fixProgramClock(page)
  // 오늘(9일차) 안의 시각: 오늘 새벽 4시와 지금 사이
  const todayAt = (step: number) => dayStart + Math.floor(((now - dayStart) * step) / 4)
  await seed(page, {
    settings: {
      program: { startDate: shiftKey(today, -8), manualDone: ['w1-read-mild'] },
      rcPerDay: 3,
      mySigns: ['학교', '물', '시계'],
    },
    dreams: [dream('today', today, false, now)],
    practice: [
      // 새벽 4시 직전의 기록은 어제(8일차)의 것이에요.
      { id: 'rc-yesterday', at: dayStart - 60_000, type: 'reality-check', durationSec: 20 },
      { id: 'rc-1', at: todayAt(1), type: 'reality-check', durationSec: 20 },
      { id: 'rc-2', at: todayAt(2), type: 'reality-check', durationSec: 20 },
      { id: 'mild-1', at: todayAt(3), type: 'mild', durationSec: 300 },
    ],
    sessions: [
      {
        // 어젯밤(8일차 밤) WBTB 로 한 번 깼던 수면. 새벽 3시 반에 끝냈으니 오늘의 MILD 는 9일차 몫이에요.
        id: 'night-8',
        startedAt: dayStart - 6 * HOUR,
        endedAt: dayStart - HOUR / 2,
        plan,
        wbtbAt: dayStart - HOUR,
        cueTimes: [],
        wbtbWokeAt: dayStart - HOUR,
        backToSleepAt: dayStart - HOUR + 600_000,
        techniques: ['wbtb', 'mild'],
      },
    ],
  })
  await page.goto('/#/practice/program')
  await expect(page.getByTestId('program-active')).toBeVisible()
  await expect(page.getByTestId('program-day')).toContainText('9일차')
  await expect(page.getByTestId('program-week-title')).toContainText('기법 더하기')

  // 오늘 할 일: 2주차에는 MILD 가 더해져요.
  await expect(page.getByTestId('program-task-mild')).toBeVisible()
  await expect(page.getByTestId('program-task-mild')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('program-task-journal')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('program-task-rc')).toHaveAttribute('data-done', 'false')
  await expect(page.getByTestId('program-task-rc')).toContainText('2/3회')
  await expect(page.getByTestId('program-today-count')).toHaveText('2/3')

  // 주간 목표
  await expect(page.getByTestId('program-goal-w2-wbtb')).toContainText('1/2밤')
  await expect(page.getByTestId('program-goal-w2-wbtb')).toHaveAttribute('data-done', 'false')
  await expect(page.getByTestId('program-wbtb-note')).toBeVisible()
  const past = page.getByTestId('program-past-goals')
  await expect(past.getByTestId('program-goal-w1-signs')).toHaveAttribute('data-done', 'true')
  await expect(past.getByTestId('program-goal-w1-read-mild-check')).toBeChecked()
  await expect(past.getByTestId('program-goal-w1-try-mild')).toHaveAttribute('data-done', 'true')

  // 14일 칸
  await expect(page.getByTestId('program-day-8')).toHaveAttribute('data-mark', 'none')
  await expect(page.getByTestId('program-day-9')).toHaveAttribute('data-mark', 'today')
  await expect(page.getByTestId('program-day-9')).toContainText('2/3')
  await expect(page.getByTestId('program-day-10')).toHaveAttribute('data-mark', 'future')
  await expectNoOverflow(page, '프로그램 9일차')

  // 할 일 줄을 누르면 해당 화면이 열려요.
  await page.getByTestId('program-task-mild').click()
  await expect(page.getByTestId('mild-screen')).toBeVisible()

  // 홈 카드도 같은 세 가지를 보여 줍니다.
  await page.goto('/#/')
  const card = page.getByTestId('home-program')
  await expect(card).toBeVisible()
  await expect(page.getByTestId('home-program-title')).toContainText('9일차')
  await expect(page.getByTestId('home-program-count')).toHaveText('2/3')
  await expect(card.getByTestId('program-task-mild')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('home-routine')).toHaveCount(0)
  await expectNoOverflow(page, '홈의 프로그램 카드')
  expect(errors).toEqual([])
})

test('마친 프로그램: 두 주의 요약을 보여 주고, 닫으면 프로그램이 정리된다', async ({ page }) => {
  const errors = collectErrors(page)
  const { now, today } = await fixProgramClock(page)
  // 15일 전에 시작했으니 14일차는 그저께 끝났어요.
  const start = shiftKey(today, -15)
  await seed(page, {
    settings: { program: { startDate: start, manualDone: [] } },
    dreams: [
      // 요약의 꿈 수는 그 주의 밤 다음 날 아침의 기록이에요: 1주차는 2~8일차, 2주차는 9~15일차 날짜
      dream('before', shiftKey(start, -1), true, now - 16 * 24 * HOUR), // 시작 전날: 세지 않아요
      dream('w1-a', start, false, now - 15 * 24 * HOUR), // 1일차 아침(첫 밤 전): 꿈 수에도, 꿈을 기록한 날에도 넣지 않아요
      dream('w1-b', shiftKey(start, 3), false, now - 12 * 24 * HOUR), // 4일차: 1주차
      dream('w2-a', shiftKey(start, 7), true, now - 8 * 24 * HOUR), // 8일차 아침(7일차 밤): 1주차
      dream('w2-b', shiftKey(start, 13), false, now - 2 * 24 * HOUR), // 14일차: 2주차
      dream('w2-c', shiftKey(start, 13), true, now - 2 * 24 * HOUR + 1), // 14일차: 2주차
      dream('after', shiftKey(start, 14), true, now - 24 * HOUR), // 15일차 아침(14일차 밤): 2주차
    ],
  })
  await page.goto('/#/practice')
  await expect(page.getByTestId('practice-screen')).toBeVisible()
  await expect(page.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'finished')
  await expect(page.getByTestId('practice-program-cta')).toHaveText('결과 보기')
  await page.getByTestId('practice-program').click()

  await expect(page.getByTestId('program-finished')).toBeVisible()
  await expect(page.getByTestId('program-summary')).toBeVisible()
  await expect(page.getByTestId('program-summary-dreams-1')).toHaveText('꿈 2편 · 자각몽 1회')
  await expect(page.getByTestId('program-summary-dream-dates-1')).toContainText('아침의 꿈')
  await expect(page.getByTestId('program-summary-effort-1')).toContainText('꿈을 기록한 날 2/7일')
  await expect(page.getByTestId('program-summary-dreams-2')).toHaveText('꿈 3편 · 자각몽 2회')
  await expect(page.getByTestId('program-summary-effort-2')).toContainText('꿈을 기록한 날 2/7일')
  await expect(page.getByTestId('program-day-14')).toHaveAttribute('data-mark', 'partial')
  await expect(page.getByTestId('program-tasks')).toHaveCount(0)
  await expectNoOverflow(page, '프로그램 요약')

  // 닫으면 왔던 훈련 탭으로 돌아가고, 프로그램은 '없음' 이 돼요. 꿈 기록은 그대로예요.
  await page.getByTestId('program-close').click()
  await expect(page.getByTestId('practice-screen')).toBeVisible()
  await expect(page.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'none')
  await expect
    .poll(async () => {
      const settings = await readStored<StoredSettings>(page, 'lucid.settings.v1')
      return settings ? settings.program : 'no-settings'
    })
    .toBeNull()
  expect(await readStored<unknown[]>(page, 'lucid.dreams.v1')).toHaveLength(7)

  // 다시 열어도 소개 화면부터예요.
  await page.reload()
  await expect(page.getByTestId('practice-program-row')).toHaveAttribute('data-phase', 'none')
  await page.goto('/#/')
  await expect(page.getByTestId('home-screen')).toBeVisible()
  await expect(page.getByTestId('home-routine')).toBeVisible()
  await expect(page.getByTestId('home-program')).toHaveCount(0)
  await expect(page.getByTestId('home-program-finished')).toHaveCount(0)
  expect(errors).toEqual([])
})
