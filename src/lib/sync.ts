/**
 * 상태 변화를 감지해서 알림 예약을 자동으로 맞춥니다.
 * 화면에서는 store 의 actions 만 호출하면 되고, 알림을 직접 예약할 필요가 없습니다.
 */
import { getNotificationPermission, syncDailyReminders, syncSleepSession, type NotifPermission } from './notifications'
import { onAppResume } from './platform'
import { actions, getState, subscribe } from './store'
import type { Settings, SleepSession } from './types'

function dailyKey(s: Settings): string {
  return [s.onboarded, s.rcEnabled, s.rcPerDay, s.rcStart, s.rcEnd, s.morningEnabled, s.morningTime].join('|')
}

function sessionKey(s: SleepSession | null): string {
  if (!s) return 'none'
  return [s.id, s.endedAt, s.wbtbAt, s.wbtbWokeAt, s.plan.cueVolume, s.cueTimes.join(',')].join('|')
}

/** 모든 알림을 지금 상태에 맞게 다시 예약합니다. (권한을 방금 허용받았을 때 등) */
export async function resyncAll(): Promise<void> {
  try {
    // 단계마다 그 순간의 상태를 읽습니다. (앞 단계를 기다리는 사이에 세션이 끝났다면,
    // 예전 세션의 알람을 다시 예약해 '유령 알람' 이 남는 일을 막기 위함)
    await syncDailyReminders(getState().settings)
    await syncSleepSession(getState().activeSession)
  } catch (e) {
    console.warn('[sync] 재예약 실패', e)
  }
}

/** 앱 시작 시 한 번 호출. 해제 함수를 반환합니다. */
export function startSync(): () => void {
  let prevDaily = dailyKey(getState().settings)
  let prevSession = sessionKey(getState().activeSession)
  let dailyTimer: number | null = null
  let lastDailySync = 0

  const runDaily = (): void => {
    lastDailySync = Date.now()
    void syncDailyReminders(getState().settings).catch((e) => console.warn('[sync] daily', e))
  }
  const runSession = (): void => {
    void syncSleepSession(getState().activeSession).catch((e) => console.warn('[sync] session', e))
  }

  runDaily()
  runSession()

  // 시스템 설정에서 알림을 허용하고 돌아온 경우를 알아채기 위해 마지막 권한 상태를 기억합니다.
  let lastPermission: NotifPermission | null = null
  void getNotificationPermission()
    .then((p) => {
      lastPermission = p
    })
    .catch(() => {})

  const unsubscribe = subscribe(() => {
    const st = getState()
    const d = dailyKey(st.settings)
    if (d !== prevDaily) {
      prevDaily = d
      if (dailyTimer !== null) window.clearTimeout(dailyTimer)
      dailyTimer = window.setTimeout(() => {
        dailyTimer = null
        runDaily()
      }, 400)
    }
    const s = sessionKey(st.activeSession)
    if (s !== prevSession) {
      prevSession = s
      runSession()
    }
  })

  // 앱으로 돌아올 때 2주 치 예약 창을 다시 채웁니다 (10분에 한 번까지만).
  const offResume = onAppResume(() => {
    // 앱을 끄지 않고 하루 넘게 둔 경우에도 끝내지 않은 지난밤 세션을 정리합니다.
    actions.expireStaleSession()
    void getNotificationPermission()
      .catch(() => lastPermission)
      .then((p) => {
        const justGranted = p === 'granted' && lastPermission !== null && lastPermission !== 'granted'
        lastPermission = p
        if (justGranted) {
          // 권한이 막 허용됐다면 그동안 예약하지 못한 알림을 전부 다시 잡습니다.
          runDaily()
          runSession()
        } else if (Date.now() - lastDailySync > 10 * 60_000) {
          runDaily()
        }
      })
  })

  return () => {
    unsubscribe()
    offResume()
    if (dailyTimer !== null) window.clearTimeout(dailyTimer)
  }
}
