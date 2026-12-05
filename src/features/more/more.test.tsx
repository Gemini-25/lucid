import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastHost } from '../../components/ui'
import {
  DREAM_SIGN_CATEGORIES,
  FAQ,
  MILD_PHRASE,
  SAFETY_NOTES,
  STABILIZATION_TIPS,
  TECHNIQUES,
  type TechniqueGuide,
} from '../../content/techniques'
import * as backup from '../../lib/backup'
import { addDays, toDateKey } from '../../lib/dates'
import * as notifications from '../../lib/notifications'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import type { DreamInput } from '../../lib/types'
import { GuideDetailScreen, GuideScreen, MoreScreen, SettingsScreen, StatsScreen } from './MoreScreen'

const PERMISSION_KEY = 'lucid.test.notifPermission'

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/more" element={<MoreScreen />} />
        <Route path="/more/stats" element={<StatsScreen />} />
        <Route path="/more/settings" element={<SettingsScreen />} />
        <Route path="/more/guide" element={<GuideScreen />} />
        <Route path="/more/guide/:id" element={<GuideDetailScreen />} />
        <Route path="*" element={<div data-testid="other-route" />} />
      </Routes>
      <LocationProbe />
      <ToastHost />
    </MemoryRouter>,
  )
}

function daysAgo(n: number): string {
  return toDateKey(addDays(new Date(), -n))
}

function addDream(patch: Partial<DreamInput> = {}) {
  const dream = actions.addDream({
    date: daysAgo(0),
    title: '꿈',
    content: '꿈 내용',
    lucid: false,
    vividness: 3,
    mood: 'neutral',
    tags: [],
    dreamSigns: [],
    techniques: [],
    ...patch,
  })
  if (!dream) throw new Error('꿈을 추가하지 못했어요')
  return dream
}

function pathname(): string {
  return screen.getByTestId('location').textContent ?? ''
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  actions.updateSettings({ onboarded: true })
})

afterEach(async () => {
  cleanup()
  // 가짜 알림 백엔드에 남은 예약을 지워 다음 테스트에 영향을 주지 않게 합니다.
  __resetStoreForTests()
  actions.updateSettings({ rcEnabled: false, morningEnabled: false })
  await resyncAll()
})

describe('MoreScreen', () => {
  it('메뉴 세 줄과 안내 카드를 보여 줘요', () => {
    renderAt('/more')
    expect(screen.getByTestId('more-screen')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '더보기' })).toBeInTheDocument()
    expect(screen.getByTestId('more-stats')).toHaveTextContent('통계')
    expect(screen.getByTestId('more-guide')).toHaveTextContent('기법 가이드')
    expect(screen.getByTestId('more-settings')).toHaveTextContent('설정')
    expect(screen.getByText('내 기록은 이 기기에만 저장돼요')).toBeInTheDocument()
    expect(screen.getByText('루시드 1.1.0')).toBeInTheDocument()
    // 탭 화면에는 뒤로 가기 버튼이 없어요
    expect(screen.queryByRole('button', { name: '뒤로' })).not.toBeInTheDocument()
  })

  it.each([
    ['more-stats', 'stats-screen', '/more/stats'],
    ['more-guide', 'guide-screen', '/more/guide'],
    ['more-settings', 'settings-screen', '/more/settings'],
  ])('%s 줄을 누르면 해당 화면으로 가요', async (rowId, screenId, path) => {
    const user = userEvent.setup()
    renderAt('/more')
    await user.click(screen.getByTestId(rowId))
    expect(await screen.findByTestId(screenId)).toBeInTheDocument()
    expect(pathname()).toBe(path)
  })
})

describe('StatsScreen', () => {
  it('기록이 없으면 빈 상태를 보여 줘요', async () => {
    const user = userEvent.setup()
    renderAt('/more/stats')
    expect(screen.getByTestId('stats-screen')).toBeInTheDocument()
    expect(screen.getByTestId('stats-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('stats-summary')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '첫 꿈 기록하기' }))
    expect(pathname()).toBe('/journal/new')
  })

  it('기록한 꿈으로 숫자와 비율을 계산해요', () => {
    addDream({
      date: daysAgo(0),
      lucid: true,
      vividness: 5,
      dreamSigns: ['물', '비행'],
      tags: ['바다'],
      techniques: ['mild', 'wbtb'],
    })
    addDream({ date: daysAgo(1), vividness: 3, dreamSigns: ['물'], techniques: ['mild'] })
    addDream({ date: daysAgo(2), vividness: 2 })
    addDream({ date: daysAgo(10), vividness: 4 })
    actions.logPractice('reality-check', 20)
    actions.logPractice('reality-check', 20)
    actions.logPractice('mild', 300)

    renderAt('/more/stats')
    expect(screen.queryByTestId('stats-empty')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('stat-total')).getByText('4')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-lucid')).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-rate')).getByText('25%')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-streak')).getByText('3일')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-best-streak')).getByText('3일')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-vividness')).getByText('3.5')).toBeInTheDocument()

    const chart = screen.getByRole('img')
    expect(chart.getAttribute('aria-label')).toContain('최근 8주 동안 꿈 4편을 기록했고, 그중 자각몽은 1회예요.')
    expect(chart.getAttribute('aria-label')).toContain('(자각몽 1회)')
    const legend = screen.getByTestId('stats-weekly-chart')
    expect(legend).toHaveTextContent('전체')
    expect(legend).toHaveTextContent('자각몽')
    // 날짜는 이번 주부터 한 주 건너 하나씩만 적어요 (큰 글씨에서도 서로 겹치지 않게)
    const labels = screen.getAllByTestId('stats-week-label').map((el) => el.textContent)
    expect(labels).toHaveLength(8)
    expect(labels.map((t) => t !== '')).toEqual([false, true, false, true, false, true, false, true])
    const monday = addDays(new Date(), -((new Date().getDay() + 6) % 7))
    expect(labels[7]).toBe(`${monday.getMonth() + 1}/${monday.getDate()}`)

    const signs = screen.getByTestId('stats-signs')
    expect(signs).toHaveTextContent('물')
    expect(signs).toHaveTextContent('2번')
    expect(screen.getByTestId('stats-tags')).toHaveTextContent('바다 · 1')

    expect(screen.getByTestId('stats-technique-mild')).toHaveTextContent('자각몽 1 / 기록 2')
    expect(screen.getByTestId('stats-technique-wbtb')).toHaveTextContent('자각몽 1 / 기록 1')
    expect(screen.queryByTestId('stats-technique-ssild')).not.toBeInTheDocument()

    expect(screen.getByTestId('stats-practice-reality-check')).toHaveTextContent('2회')
    expect(screen.getByTestId('stats-practice-mild')).toHaveTextContent('1회')
    expect(screen.getByTestId('stats-practice-ssild')).toHaveTextContent('0회')
    expect(screen.getByTestId('stats-rc-today')).toHaveTextContent('2회')
    expect(screen.getByTestId('stats-rc-avg')).toHaveTextContent('0.3회')
    expect(screen.getByTestId('stats-lucid-dates')).toHaveTextContent('첫 자각몽')
  })

  it("'오늘 현실 확인' 은 홈과 같이 새벽 4시에 하루가 바뀌어요", () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 4, 23, 30, 0))
      actions.logPractice('reality-check', 20)
      // 자정을 넘긴 새벽 1시에도 전날 밤의 현실 확인이 '오늘' 몫이에요
      vi.setSystemTime(new Date(2026, 11, 5, 1, 0, 0))
      actions.logPractice('reality-check', 20)
      renderAt('/more/stats')
      expect(screen.getByTestId('stats-rc-today')).toHaveTextContent('2회')

      // 새벽 4시가 지나면 새 하루예요
      vi.setSystemTime(new Date(2026, 11, 5, 4, 0, 0))
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(screen.getByTestId('stats-rc-today')).toHaveTextContent('0회')
    } finally {
      vi.useRealTimers()
    }
  })

  it('화면을 켜 둔 채 날짜가 바뀌면 오늘 기준으로 다시 계산해요', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 4, 22, 0, 0))
      addDream({ date: '2026-12-04' })
      actions.logPractice('reality-check', 20)
      renderAt('/more/stats')
      expect(screen.getByTestId('stats-rc-today')).toHaveTextContent('1회')
      expect(within(screen.getByTestId('stat-streak')).getByText('1일')).toBeInTheDocument()

      // 이틀 뒤 아침에 앱으로 돌아온 상황
      vi.setSystemTime(new Date(2026, 11, 6, 8, 0, 0))
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(screen.getByTestId('stats-rc-today')).toHaveTextContent('0회')
      expect(within(screen.getByTestId('stat-streak')).getByText('0일')).toBeInTheDocument()
      expect(within(screen.getByTestId('stat-best-streak')).getByText('1일')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('훈련 기록만 있어도 화면이 깨지지 않아요', () => {
    actions.logPractice('ssild', 600)
    renderAt('/more/stats')
    expect(screen.queryByTestId('stats-empty')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('stat-total')).getByText('0')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-rate')).getByText('0%')).toBeInTheDocument()
    expect(within(screen.getByTestId('stat-vividness')).getByText('-')).toBeInTheDocument()
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('기록한 꿈이 없어요')
    expect(screen.getByTestId('stats-weekly-chart')).toHaveTextContent('이 기간에 기록한 꿈이 없어요')
    expect(screen.queryByTestId('stats-lucid-dates')).not.toBeInTheDocument()
    expect(screen.getByTestId('stats-practice-ssild')).toHaveTextContent('1회')
  })
})

describe('SettingsScreen', () => {
  it('스위치와 횟수 조절이 저장소에 반영돼요', async () => {
    const user = userEvent.setup()
    renderAt('/more/settings')
    expect(screen.getByTestId('settings-screen')).toBeInTheDocument()

    const count = screen.getByTestId('settings-rc-count')
    await user.click(within(count).getByRole('button', { name: '하루 횟수 늘리기' }))
    expect(getState().settings.rcPerDay).toBe(9)
    await user.click(within(count).getByRole('button', { name: '하루 횟수 줄이기' }))
    await user.click(within(count).getByRole('button', { name: '하루 횟수 줄이기' }))
    expect(getState().settings.rcPerDay).toBe(7)
    expect(count).toHaveTextContent('7번')

    await user.click(screen.getByTestId('settings-rc-toggle'))
    expect(getState().settings.rcEnabled).toBe(false)
    expect(screen.queryByTestId('settings-rc-count')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-rc-start')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('settings-rc-toggle'))
    expect(getState().settings.rcEnabled).toBe(true)
    expect(screen.getByTestId('settings-rc-count')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('settings-morning-time'), { target: { value: '06:45' } })
    expect(getState().settings.morningTime).toBe('06:45')
    await user.click(screen.getByTestId('settings-morning-toggle'))
    expect(getState().settings.morningEnabled).toBe(false)
    expect(screen.queryByTestId('settings-morning-time')).not.toBeInTheDocument()

    expect(getState().settings.haptics).toBe(true)
    await user.click(screen.getByTestId('settings-haptics-toggle'))
    expect(getState().settings.haptics).toBe(false)
    expect(screen.getByTestId('settings-haptics-toggle')).toHaveAttribute('aria-checked', 'false')
  })

  it('알림 구간이 1시간보다 짧으면 저장하지 않고 안내해요', () => {
    renderAt('/more/settings')
    const start = screen.getByTestId<HTMLInputElement>('settings-rc-start')
    const end = screen.getByTestId<HTMLInputElement>('settings-rc-end')
    expect(start.value).toBe('09:00')
    expect(end.value).toBe('21:00')
    expect(screen.queryByTestId('settings-rc-error')).not.toBeInTheDocument()

    // 종료가 시작보다 30분 뒤: 거절
    fireEvent.change(end, { target: { value: '09:30' } })
    expect(screen.getByTestId('settings-rc-error')).toHaveTextContent('1시간 이상')
    expect(end.value).toBe('09:30')
    expect(getState().settings.rcEnd).toBe('21:00')
    expect(getState().settings.rcStart).toBe('09:00')

    // 종료가 시작보다 이른 경우도 거절
    fireEvent.change(end, { target: { value: '08:00' } })
    expect(screen.getByTestId('settings-rc-error')).toBeInTheDocument()
    expect(getState().settings.rcEnd).toBe('21:00')

    // 비워도 거절
    fireEvent.change(end, { target: { value: '' } })
    expect(screen.getByTestId('settings-rc-error')).toHaveTextContent('모두 입력')
    expect(getState().settings.rcEnd).toBe('21:00')

    // 올바른 구간은 저장
    fireEvent.change(end, { target: { value: '10:00' } })
    expect(screen.queryByTestId('settings-rc-error')).not.toBeInTheDocument()
    expect(getState().settings.rcEnd).toBe('10:00')
    expect(getState().settings.rcStart).toBe('09:00')

    // 시작을 늦춰 구간이 짧아지면 거절, 다시 넓히면 둘 다 저장
    fireEvent.change(start, { target: { value: '09:30' } })
    expect(screen.getByTestId('settings-rc-error')).toBeInTheDocument()
    expect(getState().settings.rcStart).toBe('09:00')
    fireEvent.change(end, { target: { value: '12:00' } })
    expect(screen.queryByTestId('settings-rc-error')).not.toBeInTheDocument()
    expect(getState().settings.rcStart).toBe('09:30')
    expect(getState().settings.rcEnd).toBe('12:00')
  })

  it('아침 알림 시각을 비우면 이전 값을 유지해요', () => {
    renderAt('/more/settings')
    const time = screen.getByTestId<HTMLInputElement>('settings-morning-time')
    fireEvent.change(time, { target: { value: '' } })
    expect(screen.getByTestId('settings-morning-error')).toBeInTheDocument()
    expect(getState().settings.morningTime).toBe('07:30')
    fireEvent.change(time, { target: { value: '08:10' } })
    expect(screen.queryByTestId('settings-morning-error')).not.toBeInTheDocument()
    expect(getState().settings.morningTime).toBe('08:10')
  })

  it('예약된 현실 확인 알림을 요약해서 보여 줘요', async () => {
    await resyncAll()
    renderAt('/more/settings')
    await waitFor(() => expect(screen.getByTestId('settings-rc-pending')).toHaveTextContent(/다음 알림 .+ · 예약 \d+개/))
  })

  it('앱으로 돌아오면 예약된 알림을 다시 읽어요', async () => {
    renderAt('/more/settings')
    const line = screen.getByTestId('settings-rc-pending')
    // 처음 화면을 열 때의 1초 뒤 재확인이 끝난 다음, 설정은 그대로인데 예약만 바뀐 상황을 만들어요
    await waitFor(() => expect(line).toHaveTextContent('예약된 알림이 없어요'), { timeout: 3000 })
    await resyncAll()
    expect(line).toHaveTextContent('예약된 알림이 없어요')

    expect(document.visibilityState).toBe('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(line).toHaveTextContent(/다음 알림 .+ · 예약 \d+개/))
  })

  it('예약이 없으면 다시 확인한 뒤에 없다고 알려 줘요', async () => {
    renderAt('/more/settings')
    const line = screen.getByTestId('settings-rc-pending')
    // 처음 읽은 0개는 아직 예약 전일 수 있어서 바로 "없어요"라고 하지 않아요
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(line).toHaveTextContent('예약된 알림을 확인하고 있어요')
    await waitFor(() => expect(line).toHaveTextContent('예약된 알림이 없어요'), { timeout: 3000 })
  })

  it('알림을 다시 켜면 "없어요"를 거치지 않고 새 예약을 보여 줘요', async () => {
    // 앱에서는 sync 가 설정 변화를 보고 예약해요. 테스트에서는 같은 일을 직접 흉내 내요.
    actions.updateSettings({ rcEnabled: false })
    const user = userEvent.setup()
    renderAt('/more/settings')
    expect(screen.queryByTestId('settings-rc-pending')).not.toBeInTheDocument()
    // 꺼진 상태에서 읽은 "0개"가 확정될 때까지 기다려요
    await new Promise((resolve) => setTimeout(resolve, 1200))

    await user.click(screen.getByTestId('settings-rc-toggle'))
    const line = screen.getByTestId('settings-rc-pending')
    expect(line).toHaveTextContent('예약된 알림을 확인하고 있어요')
    const seen: string[] = []
    const observer = new MutationObserver(() => seen.push(line.textContent ?? ''))
    observer.observe(line, { childList: true, characterData: true, subtree: true })
    try {
      await new Promise((resolve) => setTimeout(resolve, 400))
      await resyncAll()
      await waitFor(() => expect(line).toHaveTextContent(/다음 알림 .+ · 예약 \d+개/), { timeout: 3000 })
    } finally {
      observer.disconnect()
    }
    expect(seen.some((text) => text.includes('없어요'))).toBe(false)
  })

  it('알림 권한이 꺼져 있으면 허용 버튼을 보여 주고, 허용하면 알림을 예약해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    const user = userEvent.setup()
    renderAt('/more/settings')
    const row = screen.getByTestId('settings-notif-permission')
    await waitFor(() => expect(row).toHaveTextContent('꺼짐'))
    await waitFor(() => expect(screen.getByTestId('settings-exact-permission')).toHaveTextContent('허용됨'))
    expect(screen.queryByTestId('settings-allow-exact')).not.toBeInTheDocument()

    await user.click(await screen.findByTestId('settings-allow-notif'))
    await waitFor(() => expect(row).toHaveTextContent('허용됨'))
    expect(screen.queryByTestId('settings-allow-notif')).not.toBeInTheDocument()
    // 권한을 받은 뒤 알림이 다시 예약돼요
    await waitFor(() => expect(screen.getByTestId('settings-rc-pending')).toHaveTextContent(/예약 \d+개/), {
      timeout: 3000,
    })
  })

  it('권한을 묻는 사이 화면을 떠나도, 허용되면 알림을 예약해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'prompt')
    let answer: (result: 'granted') => void = () => {}
    const request = vi
      .spyOn(notifications, 'requestNotificationPermission')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const user = userEvent.setup()
    const view = renderAt('/more/settings')
    await user.click(await screen.findByTestId('settings-allow-notif'))
    expect(request).toHaveBeenCalledTimes(1)
    // 응답을 기다리는 동안에는 버튼을 다시 누를 수 없어요
    expect(screen.getByTestId('settings-allow-notif')).toBeDisabled()
    expect((await notifications.getPendingSummary()).rc).toBe(0)

    view.unmount()
    localStorage.setItem(PERMISSION_KEY, 'granted')
    answer('granted')
    await waitFor(async () => expect((await notifications.getPendingSummary()).rc).toBeGreaterThan(0))
  })

  it('알람 테스트 결과를 토스트로 알려 줘요', async () => {
    const user = userEvent.setup()
    renderAt('/more/settings')
    await user.click(screen.getByTestId('settings-test-wbtb'))
    expect(await screen.findByText('5초 뒤에 WBTB 알람이 울려요')).toBeInTheDocument()
    await user.click(screen.getByTestId('settings-test-cue'))
    expect(await screen.findByText('5초 뒤에 소리 신호가 울려요')).toBeInTheDocument()
    await user.click(screen.getByTestId('settings-rc-test'))
    expect(await screen.findByText('5초 뒤에 테스트 알림이 와요')).toBeInTheDocument()
  })

  it('알림 권한이 없으면 테스트 대신 허용하라고 안내해요', async () => {
    localStorage.setItem(PERMISSION_KEY, 'denied')
    const user = userEvent.setup()
    renderAt('/more/settings')
    await user.click(screen.getByTestId('settings-test-wbtb'))
    expect(await screen.findByText('먼저 알림을 허용해 주세요')).toBeInTheDocument()
  })

  it('MILD 다짐 문구는 포커스가 빠질 때 저장해요', async () => {
    const user = userEvent.setup()
    renderAt('/more/settings')
    const input = screen.getByTestId<HTMLInputElement>('settings-mild-phrase')
    expect(input).toHaveAttribute('placeholder', MILD_PHRASE)
    expect(input).toHaveAttribute('maxlength', '120')
    await user.type(input, '  오늘 밤 나는 꿈을 알아차린다 ')
    expect(getState().settings.mildPhrase).toBe('')
    await user.tab()
    expect(getState().settings.mildPhrase).toBe('오늘 밤 나는 꿈을 알아차린다')
    expect(input.value).toBe('오늘 밤 나는 꿈을 알아차린다')

    await user.clear(input)
    await user.tab()
    expect(getState().settings.mildPhrase).toBe('')
  })

  it('입력 중에 화면을 떠나도 다짐 문구를 저장해요', async () => {
    const user = userEvent.setup()
    const view = renderAt('/more/settings')
    await user.type(screen.getByTestId('settings-mild-phrase'), '꿈이면 알아차린다')
    view.unmount()
    expect(getState().settings.mildPhrase).toBe('꿈이면 알아차린다')
  })

  it('내 꿈 신호를 추가하고 지울 수 있어요', async () => {
    const user = userEvent.setup()
    renderAt('/more/settings')
    const section = screen.getByTestId('settings-signs')
    await user.type(within(section).getByLabelText('내 꿈 신호'), '옛날 학교')
    await user.click(within(section).getByRole('button', { name: '추가' }))
    expect(getState().settings.mySigns).toEqual(['옛날 학교'])
    await user.click(within(section).getByRole('button', { name: '옛날 학교 삭제' }))
    expect(getState().settings.mySigns).toEqual([])
  })

  it.each([
    ['shared', '백업 파일을 만들었어요'],
    ['downloaded', '백업 파일을 내려받았어요'],
    ['failed', '백업에 실패했어요'],
  ] as const)('백업 내보내기 결과(%s)를 알려 줘요', async (result, message) => {
    const spy = vi.spyOn(backup, 'shareBackup').mockResolvedValue(result)
    const user = userEvent.setup()
    renderAt('/more/settings')
    await user.click(screen.getByTestId('settings-export'))
    expect(spy).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByTestId('settings-export')).toBeEnabled()
  })

  it('올바른 백업 파일은 확인을 받은 뒤 데이터를 교체해요', async () => {
    addDream({ title: '바다 위를 나는 꿈', lucid: true })
    addDream({ title: '시험 보는 꿈', date: daysAgo(1) })
    actions.logPractice('reality-check', 15)
    actions.updateSettings({ rcPerDay: 5, mildPhrase: '백업된 문구' })
    const text = backup.exportJson()

    __resetStoreForTests()
    actions.updateSettings({ onboarded: true })
    addDream({ title: '지워질 꿈' })
    expect(getState().dreams).toHaveLength(1)

    const user = userEvent.setup()
    renderAt('/more/settings')
    const input = screen.getByTestId<HTMLInputElement>('settings-import')
    // 파일 앱에 따라 .json 의 MIME 형식이 달라 회색으로 막힐 수 있으므로 형식 제한을 두지 않습니다.
    expect(input).not.toHaveAttribute('accept')
    await user.upload(input, new File([text], 'lucid-backup.json', { type: 'application/json' }))

    const dialog = await screen.findByTestId('confirm-dialog')
    expect(dialog).toHaveTextContent('백업을 가져올까요?')
    expect(within(dialog).getByTestId('settings-import-counts')).toHaveTextContent(/꿈 2편, 훈련 1회, 수면 0\s*회/)
    // 확인 전에는 아무것도 바뀌지 않아요
    expect(getState().dreams).toHaveLength(1)
    expect(input.value).toBe('')

    await user.click(within(dialog).getByRole('button', { name: '가져오기' }))
    expect(await screen.findByText('가져왔어요')).toBeInTheDocument()
    expect(getState().dreams.map((d) => d.title).sort()).toEqual(['바다 위를 나는 꿈', '시험 보는 꿈'])
    expect(getState().practice).toHaveLength(1)
    expect(getState().settings.rcPerDay).toBe(5)
    expect(getState().settings.onboarded).toBe(true)
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    // 화면의 입력값도 가져온 설정으로 바뀌어요
    expect(screen.getByTestId<HTMLInputElement>('settings-mild-phrase').value).toBe('백업된 문구')
    expect(screen.getByTestId('settings-rc-count')).toHaveTextContent('5번')
  })

  it('가져오기를 취소하면 데이터를 그대로 둬요', async () => {
    addDream({ title: '백업에 든 꿈' })
    const text = backup.exportJson()
    __resetStoreForTests()
    actions.updateSettings({ onboarded: true })

    const user = userEvent.setup()
    renderAt('/more/settings')
    await user.upload(screen.getByTestId('settings-import'), new File([text], 'b.json', { type: 'application/json' }))
    const dialog = await screen.findByTestId('confirm-dialog')
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(getState().dreams).toHaveLength(0)
  })

  it.each([
    ['깨진 파일', '이건 JSON 이 아니에요', '파일을 읽을 수 없어요'],
    ['다른 형식의 JSON', JSON.stringify({ hello: 'world' }), '루시드 백업 파일 형식이 아니에요'],
  ])('잘못된 백업(%s)은 오류를 알려 주고 데이터를 건드리지 않아요', async (_name, content, message) => {
    addDream({ title: '남아 있어야 하는 꿈' })
    const user = userEvent.setup()
    renderAt('/more/settings')
    await user.upload(
      screen.getByTestId('settings-import'),
      new File([content], 'wrong.json', { type: 'application/json' }),
    )
    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument()
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(getState().dreams).toHaveLength(1)
  })

  it('데이터 초기화는 확인을 받은 뒤 모두 지워요', async () => {
    addDream({ title: '지워질 꿈' })
    actions.logPractice('mild', 120)
    actions.updateSettings({ rcPerDay: 12 })
    const user = userEvent.setup()
    renderAt('/more/settings')

    await user.click(screen.getByTestId('settings-reset'))
    const dialog = await screen.findByTestId('confirm-dialog')
    // 취소하면 그대로
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(getState().dreams).toHaveLength(1)

    await user.click(screen.getByTestId('settings-reset'))
    await user.click(within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: '모두 삭제' }))
    expect(getState().dreams).toHaveLength(0)
    expect(getState().practice).toHaveLength(0)
    expect(getState().settings.onboarded).toBe(false)
    expect(getState().settings.rcPerDay).toBe(8)
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
  })
})

describe('StrictMode', () => {
  it.each(['/more', '/more/stats', '/more/settings', '/more/guide', '/more/guide/mild', '/more/guide/unknown'])(
    '%s 화면은 효과가 두 번 실행돼도 오류 없이 그려져요',
    async (path) => {
      addDream({ lucid: true, dreamSigns: ['물'], techniques: ['mild'] })
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      const view = render(
        <StrictMode>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/more" element={<MoreScreen />} />
              <Route path="/more/stats" element={<StatsScreen />} />
              <Route path="/more/settings" element={<SettingsScreen />} />
              <Route path="/more/guide" element={<GuideScreen />} />
              <Route path="/more/guide/:id" element={<GuideDetailScreen />} />
            </Routes>
          </MemoryRouter>
        </StrictMode>,
      )
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
      if (path === '/more/settings') {
        await waitFor(() => expect(screen.getByTestId('settings-notif-permission')).toHaveTextContent('허용됨'))
        await waitFor(() => expect(screen.getByTestId('settings-rc-pending')).not.toHaveTextContent('확인하고 있어요'), {
          timeout: 3000,
        })
      }
      view.unmount()
      expect(errors).not.toHaveBeenCalled()
      // 화면을 그렸다 지우는 것만으로는 데이터가 바뀌지 않아요
      expect(getState().dreams).toHaveLength(1)
      expect(getState().settings.mildPhrase).toBe('')
    },
  )
})

describe('GuideScreen', () => {
  it('내용 파일의 모든 기법과 안내를 보여 줘요', () => {
    renderAt('/more/guide')
    const guide = screen.getByTestId('guide-screen')
    expect(guide).toHaveTextContent('연구에서 다뤄진 방법을 근거 수준과 함께 정리했어요.')
    expect(TECHNIQUES.length).toBeGreaterThan(0)
    expect(guide.querySelectorAll('[data-testid^="guide-item-"]')).toHaveLength(TECHNIQUES.length)
    for (const t of TECHNIQUES) {
      const row = screen.getByTestId(`guide-item-${t.id}`)
      expect(row.textContent).toContain(t.name)
      expect(row.textContent).toContain(t.tagline)
      expect(row.textContent).toMatch(/근거 (강함|보통|제한적)/)
    }

    const safety = screen.getByTestId('guide-safety')
    expect(within(safety).getAllByRole('listitem')).toHaveLength(SAFETY_NOTES.length)
    for (const note of SAFETY_NOTES) expect(safety.textContent).toContain(note)

    const tips = screen.getByTestId('guide-stabilize')
    for (const tip of STABILIZATION_TIPS) expect(tips.textContent).toContain(tip)

    for (const c of DREAM_SIGN_CATEGORIES) {
      const block = screen.getByTestId(`guide-sign-${c.id}`)
      expect(block.textContent).toContain(c.name)
      for (const ex of c.examples) expect(block.textContent).toContain(ex)
    }

    const faq = screen.getByTestId('guide-faq')
    expect(faq.querySelectorAll('details')).toHaveLength(FAQ.length)
    for (const item of FAQ) {
      expect(faq.textContent).toContain(item.q)
      expect(faq.textContent).toContain(item.a)
    }
    expect(screen.getByTestId('guide-combo')).toHaveTextContent('WBTB')
  })

  it('기법을 누르면 상세 화면으로 가요', async () => {
    const first = TECHNIQUES[0]
    if (!first) throw new Error('기법이 없어요')
    const user = userEvent.setup()
    renderAt('/more/guide')
    await user.click(screen.getByTestId(`guide-item-${first.id}`))
    expect(await screen.findByTestId('guide-detail')).toBeInTheDocument()
    expect(pathname()).toBe(`/more/guide/${first.id}`)
  })
})

describe('GuideDetailScreen', () => {
  const CTA_ROUTES: Record<string, { label: string; to: string }> = {
    journal: { label: '꿈 기록하기', to: '/journal/new' },
    'reality-check': { label: '현실 확인 해보기', to: '/practice/reality-check' },
    mild: { label: 'MILD 연습하기', to: '/practice/mild' },
    wbtb: { label: '오늘 밤 계획 보기', to: '/sleep' },
    ssild: { label: 'SSILD 연습하기', to: '/practice/ssild' },
    cue: { label: '소리 신호 훈련하기', to: '/practice/cue-training' },
  }

  it.each(TECHNIQUES.map((t) => [t.id, t] as const))('%s 기법의 단계와 버튼을 보여 줘요', async (id, technique) => {
    const user = userEvent.setup()
    renderAt(`/more/guide/${id}`)
    const detail = screen.getByTestId('guide-detail')
    expect(screen.queryByTestId('guide-not-found')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(technique.shortName)
    expect(detail.textContent).toContain(technique.name)
    expect(detail.textContent).toContain(technique.tagline)
    expect(screen.getByTestId('guide-evidence').textContent).toContain(technique.evidenceSummary)
    expect(screen.getByTestId('guide-evidence').textContent).toMatch(/근거 (강함|보통|제한적)/)

    const steps = within(screen.getByTestId('guide-steps')).getAllByRole('listitem')
    expect(steps.map((li) => li.textContent)).toEqual(technique.steps)
    expect(screen.getByTestId('guide-steps').querySelector('ol.steps')).not.toBeNull()

    if (technique.cautions.length > 0) {
      const cautions = within(screen.getByTestId('guide-cautions')).getAllByRole('listitem')
      expect(cautions.map((li) => li.textContent)).toEqual(technique.cautions)
    } else {
      expect(screen.queryByTestId('guide-cautions')).not.toBeInTheDocument()
    }

    const citations = screen.queryByTestId('guide-citations')
    for (const c of technique.citations) {
      expect(citations?.textContent).toContain(c.title)
      expect(citations?.textContent).toContain(String(c.year))
    }
    for (const link of citations?.querySelectorAll('a') ?? []) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noreferrer')
      expect(link.getAttribute('href')).toMatch(/^https?:\/\//)
    }

    const expected = CTA_ROUTES[id]
    if (!expected) throw new Error(`알 수 없는 기법: ${id}`)
    const cta = screen.getByTestId('guide-cta')
    expect(cta).toHaveTextContent(expected.label)
    await user.click(cta)
    expect(pathname()).toBe(expected.to)
  })

  it('참고 문헌은 제목 끝의 문장부호, 빈 학술지 이름, 웹 주소가 아닌 링크에도 깔끔하게 보여 줘요', () => {
    const base = TECHNIQUES[0]
    if (!base) throw new Error('기법이 없어요')
    const fixture: TechniqueGuide = {
      ...base,
      id: 'review-fixture' as TechniqueGuide['id'],
      evidence: 'unknown' as TechniqueGuide['evidence'],
      cautions: [],
      citations: [
        { authors: 'Kim, A.', year: 2020, title: 'Is this a dream?', journal: '' },
        { authors: 'Lee, B.', year: 2021, title: 'Linked study', journal: 'Dreaming', url: 'https://example.org/study' },
        { authors: 'Park, C.', year: 2022, title: 'Unsafe link', journal: 'Sleep', url: 'javascript:alert(1)' },
      ],
    }
    TECHNIQUES.push(fixture)
    try {
      renderAt('/more/guide/review-fixture')
      const section = screen.getByTestId('guide-citations')
      const items = within(section).getAllByRole('listitem').map((li) => li.textContent)
      expect(items).toEqual([
        'Kim, A. (2020). Is this a dream?',
        'Lee, B. (2021). Linked study. Dreaming.',
        'Park, C. (2022). Unsafe link. Sleep.',
      ])
      const links = within(section).getAllByRole('link')
      expect(links).toHaveLength(1)
      expect(links[0]).toHaveAttribute('href', 'https://example.org/study')
      expect(links[0]).toHaveAttribute('target', '_blank')
      expect(links[0]).toHaveAttribute('rel', 'noreferrer')
      // 모르는 근거 등급과 연결 화면이 없는 기법도 오류 없이 보여 줘요
      expect(screen.getByTestId('guide-evidence')).toHaveTextContent('근거 제한적')
      expect(screen.queryByTestId('guide-cautions')).not.toBeInTheDocument()
      expect(screen.queryByTestId('guide-cta')).not.toBeInTheDocument()
    } finally {
      TECHNIQUES.splice(TECHNIQUES.indexOf(fixture), 1)
    }
  })

  it('없는 기법이면 안내와 목록으로 가는 버튼을 보여 줘요', async () => {
    const user = userEvent.setup()
    renderAt('/more/guide/no-such-technique')
    expect(screen.getByTestId('guide-detail')).toBeInTheDocument()
    expect(screen.getByTestId('guide-not-found')).toHaveTextContent('찾는 기법이 없어요')
    expect(screen.queryByTestId('guide-cta')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '기법 목록으로' }))
    expect(await screen.findByTestId('guide-screen')).toBeInTheDocument()
    expect(pathname()).toBe('/more/guide')
  })
})
