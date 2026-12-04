/** 알림 권한 확인과 알람 재예약 (수면 화면 공용) */
import { useEffect, useState } from 'react'
import { getNotificationPermission } from '../../lib/notifications'
import { resyncAll } from '../../lib/sync'

export type AlarmPermission = Awaited<ReturnType<typeof getNotificationPermission>>

/** 알림을 지금 상태에 맞게 다시 예약합니다. 실패해도 화면 흐름을 막지 않습니다. */
export function resyncQuietly(): void {
  try {
    void Promise.resolve(resyncAll()).catch(() => {})
  } catch {
    // 무시
  }
}

/**
 * 알림 권한 상태 (확인이 끝나기 전에는 null).
 * 휴대폰 설정에서 알림을 켜고 앱으로 돌아오면 다시 확인하고,
 * 그사이 예약하지 못했던 알람을 다시 예약합니다.
 */
export function useAlarmPermission(): AlarmPermission | null {
  const [permission, setPermission] = useState<AlarmPermission | null>(null)

  useEffect(() => {
    let cancelled = false
    let last: AlarmPermission | null = null
    const check = (): void => {
      if (document.visibilityState === 'hidden') return
      Promise.resolve()
        .then(() => getNotificationPermission())
        .then((p) => {
          if (cancelled || p === last) return
          if (last !== null && last !== 'granted' && p === 'granted') resyncQuietly()
          last = p
          setPermission(p)
        })
        .catch(() => {
          // 확인하지 못하면 경고를 띄우지 않습니다.
        })
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return permission
}
