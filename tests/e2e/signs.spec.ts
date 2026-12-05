import { expect, test, type Locator, type Page } from '@playwright/test'
import { collectErrors, readStored, seed, useLargeFont } from './helpers'

interface StoredSettings {
  mySigns: string[]
  ignoredSigns: string[]
  seenSignCandidates: string[]
}

const SETTINGS_KEY = 'lucid.settings.v1'

/** 엘리베이터(4편), 학교(3편), 바다(3편)가 되풀이되는 꿈 8편. 앞에 있을수록 최근 꿈입니다. */
const CONTENTS = [
  '엘리베이터를 탔는데 갑자기 옆으로 움직였다. 학교 복도가 보였다.',
  '학교에 늦어서 뛰었다. 엘리베이터가 멈추지 않았다.',
  '엘리베이터에서 내리니 바다가 보였다.',
  '학교를 헤매다가 옛 교실을 찾았다.',
  '바다에서 수영을 했다. 물이 따뜻했다.',
  '엘리베이터 버튼이 전부 사라졌다.',
  '바다를 건너는 다리 위를 걸었다.',
  '하늘을 날았다.',
]

const dream = (content: string, index: number) => {
  const date = `2026-11-${String(28 - index).padStart(2, '0')}`
  const at = new Date(`${date}T08:00:00+09:00`).getTime()
  return {
    id: `d${index + 1}`,
    date,
    createdAt: at,
    updatedAt: at,
    title: '',
    content,
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
  }
}

const DREAMS = CONTENTS.map(dream)

function candidate(page: Page, stem: string): Locator {
  return page.locator(`[data-testid="sign-finder-candidate"][data-stem="${stem}"]`)
}

function headerBack(page: Page): Locator {
  return page.getByRole('button', { name: '뒤로', exact: true })
}

test('꿈 신호 찾기: 홈 카드 → 추가·관심 없음 → 저장되고 홈 카드가 사라진다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { dreams: DREAMS })
  await page.goto('/#/')
  await expect(page.getByTestId('home-screen')).toBeVisible()

  // 홈: 아직 보지 않은 후보가 있으면 카드가 보인다
  await expect(page.getByTestId('home-sign-finder')).toBeVisible()
  await expect(page.getByTestId('home-sign-finder')).toContainText('일기에서 되풀이되는 낱말을 찾았어요')
  await expect(page.getByTestId('home-sign-finder-words')).toHaveText('엘리베이터, 학교, 바다')
  // 살펴보기 버튼은 손가락으로 누르기 쉬운 크기(44px 이상)예요
  const openBox = await page.getByTestId('home-sign-finder-open').boundingBox()
  expect(openBox).not.toBeNull()
  expect(openBox!.height).toBeGreaterThanOrEqual(44)

  // 찾기 화면: 후보 세 개, 많이 나온 순서
  await page.getByTestId('home-sign-finder-open').click()
  await expect(page.getByTestId('sign-finder-screen')).toBeVisible()
  await expect(page.getByTestId('sign-finder-candidate')).toHaveCount(3)
  await expect(page.getByTestId('sign-finder-word')).toHaveText(['엘리베이터', '학교', '바다'])
  await expect(candidate(page, '엘리베이터').getByTestId('sign-finder-count')).toHaveText('꿈 4편에 나왔어요')
  await expect(candidate(page, '엘리베이터').getByTestId('sign-finder-example')).toHaveCount(2)
  await expect(page.getByTestId('sign-finder-my-count')).toHaveText('내 꿈 신호 0/30개')

  // 화면을 연 것만으로 후보를 '본 것' 으로 저장한다
  await expect
    .poll(async () => (await readStored<StoredSettings>(page, SETTINGS_KEY))?.seenSignCandidates)
    .toEqual(['엘리베이터', '학교', '바다'])

  // 예시를 누르면 그 꿈이 열리고, 뒤로 가면 찾기 화면으로 돌아온다
  await candidate(page, '바다').getByTestId('sign-finder-example').first().click()
  await expect(page.getByTestId('dream-detail')).toBeVisible()
  await expect(page.getByTestId('dream-detail')).toContainText('엘리베이터에서 내리니 바다가 보였다.')
  await headerBack(page).click()
  await expect(page.getByTestId('sign-finder-screen')).toBeVisible()
  await expect(page.getByTestId('sign-finder-candidate')).toHaveCount(3)

  // 하나는 내 꿈 신호에 추가
  await candidate(page, '엘리베이터').getByTestId('sign-finder-add').click()
  await expect(candidate(page, '엘리베이터')).toHaveCount(0)
  await expect(page.locator('.toast').last()).toContainText("'엘리베이터'를 내 꿈 신호에 추가했어요")
  await expect(page.getByTestId('sign-finder-my-count')).toHaveText('내 꿈 신호 1/30개')

  // 하나는 관심 없음으로 넘기기
  await candidate(page, '학교').getByTestId('sign-finder-ignore').click()
  await expect(candidate(page, '학교')).toHaveCount(0)
  await expect(page.getByTestId('sign-finder-word')).toHaveText(['바다'])
  await expect(page.getByTestId('sign-finder-ignored-toggle')).toContainText('관심 없음으로 넘긴 낱말 1개')
  await expect(page.getByTestId('sign-finder-ignored-list')).toHaveCount(0)
  await page.getByTestId('sign-finder-ignored-toggle').click()
  await expect(page.getByTestId('sign-finder-ignored-item')).toHaveCount(1)
  await expect(page.getByTestId('sign-finder-ignored-item')).toContainText('학교')

  // 저장된 설정 확인
  await expect
    .poll(async () => {
      const stored = await readStored<StoredSettings>(page, SETTINGS_KEY)
      return { mySigns: stored?.mySigns, ignoredSigns: stored?.ignoredSigns }
    })
    .toEqual({ mySigns: ['엘리베이터'], ignoredSigns: ['학교'] })
  const stored = (await readStored<StoredSettings>(page, SETTINGS_KEY))!
  expect(stored.seenSignCandidates).toEqual(['엘리베이터', '학교', '바다'])

  // 홈으로 돌아가면 카드가 없고, 새로 고침해도 그대로다
  await headerBack(page).click()
  await expect(page.getByTestId('home-screen')).toBeVisible()
  await expect(page.getByTestId('home-sign-finder')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('home-screen')).toBeVisible()
  await expect(page.getByTestId('home-sign-finder')).toHaveCount(0)

  // 추가한 낱말은 설정의 내 꿈 신호에 들어 있다
  await page.goto('/#/more/settings')
  await expect(page.getByTestId('settings-signs')).toContainText('엘리베이터')

  // 넘긴 낱말은 다시 열어도 후보에 없고, 되돌리면 다시 나온다
  await page.getByTestId('settings-find-signs').click()
  await expect(page.getByTestId('sign-finder-screen')).toBeVisible()
  await expect(page.getByTestId('sign-finder-word')).toHaveText(['바다'])
  await page.getByTestId('sign-finder-ignored-toggle').click()
  await page.getByTestId('sign-finder-restore').click()
  await expect(page.getByTestId('sign-finder-word')).toHaveText(['학교', '바다'])
  await expect(page.getByTestId('sign-finder-ignored')).toHaveCount(0)
  await expect
    .poll(async () => (await readStored<StoredSettings>(page, SETTINGS_KEY))?.ignoredSigns)
    .toEqual([])

  // 설정에서 들어왔으니 뒤로 가면 설정이다
  await headerBack(page).click()
  await expect(page.getByTestId('settings-screen')).toBeVisible()
  expect(errors).toEqual([])
})

test('꿈 신호 찾기: 꿈이 두 편뿐이면 더 적어 달라고 안내하고 홈 카드는 없다', async ({ page }) => {
  const errors = collectErrors(page)
  await seed(page, { dreams: DREAMS.slice(0, 2) })
  await page.goto('/#/')
  await expect(page.getByTestId('home-screen')).toBeVisible()
  await expect(page.getByTestId('home-recent-dream')).toHaveCount(2)
  await expect(page.getByTestId('home-sign-finder')).toHaveCount(0)

  // 더보기 메뉴로 들어간다
  await page.goto('/#/more')
  await page.getByTestId('more-signs').click()
  await expect(page.getByTestId('sign-finder-screen')).toBeVisible()
  await expect(page.getByTestId('sign-finder-not-enough')).toContainText('지금 2편이니 3편만 더 적어 주세요')
  await expect(page.getByTestId('sign-finder-candidate')).toHaveCount(0)
  await expect(page.getByTestId('sign-finder-none')).toHaveCount(0)
  await expect(page.getByTestId('sign-finder-manual')).toHaveText('직접 적어 두기')

  // 아무 후보도 보여 주지 않았으니 '본 것' 도 없다
  const stored = await readStored<StoredSettings>(page, SETTINGS_KEY)
  expect(stored?.seenSignCandidates ?? []).toEqual([])

  await page.getByTestId('sign-finder-write').click()
  await expect(page.getByTestId('dream-editor')).toBeVisible()
  expect(errors).toEqual([])
})

test('꿈 신호 찾기: 작은 화면과 큰 글씨에서도 넘치지 않는다', async ({ page }) => {
  const errors = collectErrors(page)
  await page.setViewportSize({ width: 320, height: 568 })
  await seed(page, { dreams: DREAMS, settings: { ignoredSigns: ['계단'] } })
  await useLargeFont(page)
  await page.goto('/#/more/signs')
  await expect(page.getByTestId('sign-finder-candidate')).toHaveCount(3)
  await page.getByTestId('sign-finder-ignored-toggle').click()
  await expect(page.getByTestId('sign-finder-ignored-item')).toHaveCount(1)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, '가로 넘침').toBeLessThanOrEqual(1)
  // 화면 안쪽은 가로 넘침을 잘라 내므로, 버튼이 화면 밖으로 나가지 않았는지 따로 확인한다
  const cut = await page.evaluate(() => {
    const limit = window.innerWidth + 1
    const buttons = document.querySelectorAll('[data-testid="sign-finder-screen"] button')
    return Array.from(buttons).filter((el) => {
      const box = el.getBoundingClientRect()
      return box.left < -1 || box.right > limit
    }).length
  })
  expect(cut, '화면 밖으로 나간 버튼').toBe(0)
  // 추가·관심 없음·되돌리기·설정에서 보기 버튼은 모두 44px 이상이에요
  const heights = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="sign-finder-screen"] .btn')).map(
      (el) => el.getBoundingClientRect().height,
    ),
  )
  expect(heights.length, '버튼 수').toBeGreaterThanOrEqual(8)
  for (const height of heights) expect(height, '버튼 높이').toBeGreaterThanOrEqual(44)
  expect(errors).toEqual([])
})
