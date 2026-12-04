/**
 * 네이티브(안드로이드) 기능 래퍼. 브라우저에서도 예외 없이 동작합니다.
 */
import { App } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { getState } from './store'

export const isNative: boolean = Capacitor.isNativePlatform()

/** android/app/src/main/java/com/lucid/dreamapp/LucidNativePlugin.java 에 구현된 로컬 플러그인 */
interface LucidNativePlugin {
  keepAwake(): Promise<void>
  allowSleep(): Promise<void>
}
const LucidNative = registerPlugin<LucidNativePlugin>('LucidNative')

/** 화면 꺼짐 방지 켜기/끄기 (안내 세션 진행 중에 사용) */
export async function setKeepAwake(on: boolean): Promise<void> {
  try {
    if (!isNative) return
    if (on) await LucidNative.keepAwake()
    else await LucidNative.allowSleep()
  } catch {
    // 지원하지 않는 환경에서는 무시
  }
}

function hapticsOn(): boolean {
  return getState().settings.haptics
}

/** 가벼운 탭 진동 */
export async function hapticTap(): Promise<void> {
  if (!hapticsOn()) return
  try {
    await Haptics.impact({ style: ImpactStyle.Light })
  } catch {
    // 무시
  }
}

/** 성공 진동 */
export async function hapticSuccess(): Promise<void> {
  if (!hapticsOn()) return
  try {
    await Haptics.notification({ type: NotificationType.Success })
  } catch {
    // 무시
  }
}

/** 지정한 시간(ms)만큼 진동 (눈 감고 하는 세션의 단계 전환 신호) */
export async function hapticBuzz(durationMs = 200): Promise<void> {
  if (!hapticsOn()) return
  try {
    await Haptics.vibrate({ duration: durationMs })
  } catch {
    // 무시
  }
}

/** 앱이 다시 화면에 나타날 때 호출될 콜백 등록. 해제 함수를 반환합니다. */
export function onAppResume(cb: () => void): () => void {
  let removed = false
  let removeNative: (() => void) | null = null
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') cb()
  }
  document.addEventListener('visibilitychange', onVisible)
  if (isNative) {
    App.addListener('resume', cb)
      .then((handle) => {
        if (removed) void handle.remove()
        else removeNative = () => void handle.remove()
      })
      .catch(() => {})
  }
  return () => {
    removed = true
    document.removeEventListener('visibilitychange', onVisible)
    removeNative?.()
  }
}

/** 앱을 백그라운드로 보내기 (홈 화면에서 뒤로 가기) */
export async function minimizeApp(): Promise<void> {
  try {
    if (isNative) await App.minimizeApp()
  } catch {
    // 무시
  }
}
