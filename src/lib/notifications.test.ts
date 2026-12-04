import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHANNEL,
  __simulateNotificationAction,
  getPendingSummary,
  isReplayedTap,
  onNotificationAction,
  sendTestNotification,
  syncDailyReminders,
  syncSleepSession,
} from './notifications'
import { ID, MINUTE, buildSleepSchedule } from './schedule'
import { DEFAULT_PLAN, DEFAULT_SETTINGS as BASE_SETTINGS, type Settings, type SleepSession } from './types'

/** 온보딩을 마친 기본 설정 */
const DEFAULT_SETTINGS: Settings = { ...BASE_SETTINGS, onboarded: true }

interface Fake {
  id: number
  at: number
  kind: string
  channelId: string
  exact: boolean
}
function pending(): Fake[] {
  return ((window as unknown as { __lucidNotifications?: Fake[] }).__lucidNotifications ?? []) as Fake[]
}

function session(startedAt: number, patch: Partial<SleepSession> = {}): SleepSession {
  const s = buildSleepSchedule(startedAt, DEFAULT_PLAN)
  return {
    id: 's1',
    startedAt,
    endedAt: null,
    plan: DEFAULT_PLAN,
    wbtbAt: s.wbtbAt,
    cueTimes: s.cueTimes,
    wbtbWokeAt: null,
    backToSleepAt: null,
    techniques: [],
    ...patch,
  }
}

beforeEach(async () => {
  localStorage.clear()
  await syncSleepSession(null)
  await syncDailyReminders({ ...DEFAULT_SETTINGS, rcEnabled: false, morningEnabled: false })
})

describe('알림 예약 (브라우저 백엔드)', () => {
  it('현실 확인 + 아침 알림을 예약하고, 다시 예약해도 중복되지 않는다', async () => {
    const now = new Date(2026, 11, 4, 12, 0)
    await syncDailyReminders(DEFAULT_SETTINGS, now)
    const first = pending().filter((n) => n.kind === 'rc' || n.kind === 'morning')
    const rcCount = first.filter((n) => n.kind === 'rc').length
    expect(rcCount).toBeGreaterThan(40)
    expect(first.filter((n) => n.kind === 'morning')).toHaveLength(14)
    expect(first.every((n) => !n.exact)).toBe(true)
    expect(first.find((n) => n.kind === 'rc')!.channelId).toBe(CHANNEL.rc)
    await syncDailyReminders(DEFAULT_SETTINGS, now)
    expect(pending().filter((n) => n.kind === 'rc')).toHaveLength(rcCount)
    const summary = await getPendingSummary()
    expect(summary.rc).toBe(rcCount)
    expect(summary.morning).toBe(14)
  })

  it('온보딩 전에는 예약하지 않는다', async () => {
    await syncDailyReminders(BASE_SETTINGS)
    expect(pending()).toHaveLength(0)
  })

  it('끄면 모두 취소된다', async () => {
    await syncDailyReminders(DEFAULT_SETTINGS)
    await syncDailyReminders({ ...DEFAULT_SETTINGS, rcEnabled: false, morningEnabled: false })
    expect(pending()).toHaveLength(0)
  })

  it('권한이 없으면 예약하지 않는다', async () => {
    localStorage.setItem('lucid.test.notifPermission', 'denied')
    await syncDailyReminders(DEFAULT_SETTINGS)
    expect(pending()).toHaveLength(0)
    expect(await syncSleepSession(session(Date.now()))).toBe(false)
    expect(await sendTestNotification('rc')).toBe(false)
  })

  it('수면 세션: WBTB 3회 + 신호를 정확 알람으로 예약', async () => {
    const start = Date.now()
    expect(await syncSleepSession(session(start))).toBe(true)
    const list = pending()
    const wbtb = list.filter((n) => n.kind === 'wbtb')
    const cue = list.filter((n) => n.kind === 'cue')
    expect(wbtb.map((n) => n.id)).toEqual([ID.wbtbBase, ID.wbtbBase + 1, ID.wbtbBase + 2])
    expect(wbtb[0].at).toBe(start + 300 * MINUTE)
    expect(wbtb.every((n) => n.exact && n.channelId === CHANNEL.wbtb)).toBe(true)
    expect(cue).toHaveLength(DEFAULT_PLAN.cueCount)
    expect(cue.every((n) => n.exact && n.channelId === CHANNEL.cue_soft)).toBe(true)
  })

  it('WBTB 로 깬 뒤에는 남은 알람을 울리지 않고, 종료하면 모두 취소', async () => {
    const start = Date.now()
    await syncSleepSession(session(start, { wbtbWokeAt: start + 301 * MINUTE }))
    expect(pending().filter((n) => n.kind === 'wbtb')).toHaveLength(0)
    expect(pending().filter((n) => n.kind === 'cue').length).toBeGreaterThan(0)
    await syncSleepSession(null)
    expect(pending()).toHaveLength(0)
  })

  it('이미 지난 시각은 예약하지 않는다', async () => {
    const start = Date.now() - 400 * MINUTE
    await syncSleepSession(session(start))
    const list = pending()
    expect(list.filter((n) => n.kind === 'wbtb')).toHaveLength(0)
    expect(list.every((n) => n.at > Date.now())).toBe(true)
  })

  it('신호 크기에 맞는 채널을 쓴다', async () => {
    await syncSleepSession(session(Date.now(), { plan: { ...DEFAULT_PLAN, cueVolume: 'loud' } }))
    expect(pending().filter((n) => n.kind === 'cue').every((n) => n.channelId === CHANNEL.cue_loud)).toBe(true)
  })

  it('같은 알림 탭이 다시 전달되면(화면 재생성) 한 번만 처리한다', () => {
    expect(isReplayedTap(1001, 1_700_000_000_000)).toBe(false)
    expect(isReplayedTap(1001, 1_700_000_000_000)).toBe(true)
    // 같은 ID 라도 예약 시각이 다르면 새 알림
    expect(isReplayedTap(1001, 1_700_086_400_000)).toBe(false)
    expect(isReplayedTap(3000, 1_700_086_400_000)).toBe(false)
    // 시각을 모르면 걸러 내지 않는다
    expect(isReplayedTap(3000, null)).toBe(false)
    expect(isReplayedTap(3000, null)).toBe(false)
  })

  it('알림 탭 이벤트: 리스너 등록 전 이벤트도 전달된다', () => {
    __simulateNotificationAction('wbtb', ID.wbtbBase)
    const got: string[] = []
    const off = onNotificationAction((kind) => got.push(kind))
    expect(got).toEqual(['wbtb'])
    __simulateNotificationAction('rc', ID.rcBase)
    expect(got).toEqual(['wbtb', 'rc'])
    off()
    __simulateNotificationAction('morning', ID.morningBase)
    expect(got).toEqual(['wbtb', 'rc'])
    onNotificationAction(() => {})()
  })
})
