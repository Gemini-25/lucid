/**
 * 네이티브(안드로이드) 기능 래퍼. 브라우저에서도 예외 없이 동작합니다.
 */
import { App } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { getState } from './store'

export const isNative: boolean = Capacitor.isNativePlatform()

/** android/app/src/main/java/com/lucid/dreamapp/LucidNativePlugin.java 에 구현된 로컬 플러그인 */
export interface LucidNativePlugin {
  keepAwake(): Promise<void>
  allowSleep(): Promise<void>
  /** available: TTS 엔진에 연결됨 · korean: 기기 안에 설치된 한국어 음성으로 바로 읽을 수 있음 */
  ttsStatus(): Promise<{ available: boolean; korean: boolean }>
  /**
   * 끝까지 읽었을 때만 completed=true. 아니면 reason 에 까닭이 담깁니다 (lib/tts.ts 참고).
   * token 을 주면, 엔진이 이 문장을 읽기 시작할 때 'ttsStart' 이벤트로 그 token 을 돌려줍니다.
   */
  ttsSpeak(options: { text: string; token?: string }): Promise<{ completed: boolean; reason?: string }>
  ttsStop(): Promise<void>
  ttsOpenSettings(): Promise<{ opened: boolean }>
  /** ttsStart: ttsSpeak 에 넘긴 token 의 문장을 엔진이 읽기 시작함 (UtteranceProgressListener.onStart) */
  addListener(
    eventName: 'ttsStart',
    listener: (event: { token?: string } | undefined) => void,
  ): Promise<PluginListenerHandle>
}
/** registerPlugin 은 이름마다 한 번만 부를 수 있어서, 음성 안내(lib/tts.ts)도 이 객체를 가져다 씁니다. */
export const LucidNative = registerPlugin<LucidNativePlugin>('LucidNative')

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
