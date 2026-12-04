/**
 * 앱 안에서 재생하는 소리. public/sounds 의 WAV 파일을 사용합니다.
 * (루시드 신호는 밤에 울리는 알림음과 같은 소리라, 훈련 때 들은 소리가 그대로 꿈속 신호가 됩니다.)
 * 모든 함수는 예외를 던지지 않습니다.
 */
import type { CueVolume } from './types'

export type SoundName = 'rc' | 'wbtb' | 'cue' | 'tick' | 'bell'

const FILES: Record<SoundName, string> = {
  rc: 'lucid_rc.wav',
  wbtb: 'lucid_wbtb.wav',
  cue: 'cue.wav',
  tick: 'tick.wav',
  bell: 'bell.wav',
}

export function soundUrl(name: SoundName): string {
  return `${import.meta.env.BASE_URL}sounds/${FILES[name]}`
}

/** 신호 크기 단계별 상대 음량 (밤에 울리는 알림음과 같은 비율) */
export function cueGain(volume: CueVolume): number {
  return volume === 'loud' ? 1 : volume === 'medium' ? 0.33 : 0.12
}

const active = new Set<HTMLAudioElement>()

/** 테스트에서 재생 기록을 확인할 수 있게 남깁니다. */
function record(name: SoundName): void {
  try {
    const w = window as unknown as { __lucidSounds?: string[] }
    if (!w.__lucidSounds) w.__lucidSounds = []
    w.__lucidSounds.push(name)
    if (w.__lucidSounds.length > 200) w.__lucidSounds.shift()
  } catch {
    // 무시
  }
}

export interface PlayOptions {
  /** 0~1 (기본 1) */
  volume?: number
  loop?: boolean
}

/** 소리를 재생하고, 멈추는 함수를 반환합니다. */
export function playSound(name: SoundName, opts: PlayOptions = {}): () => void {
  record(name)
  let el: HTMLAudioElement | null = null
  try {
    el = new Audio(soundUrl(name))
    el.volume = Math.min(1, Math.max(0, opts.volume ?? 1))
    el.loop = opts.loop ?? false
    const current = el
    active.add(current)
    current.addEventListener('ended', () => active.delete(current))
    current.addEventListener('error', () => active.delete(current))
    const p = current.play()
    if (p && typeof p.catch === 'function') p.catch(() => active.delete(current))
  } catch {
    if (el) active.delete(el)
    return () => {}
  }
  const target = el
  return () => {
    try {
      target.pause()
      target.currentTime = 0
    } catch {
      // 무시
    }
    active.delete(target)
  }
}

/** 틱 소리를 count 번 재생합니다 (SSILD 단계 구분 등). 취소 함수를 반환합니다. */
export function playTicks(count: number, gapMs = 320): () => void {
  const timers: number[] = []
  const stops: Array<() => void> = []
  const n = Math.max(1, Math.min(5, Math.floor(count)))
  for (let i = 0; i < n; i++) {
    timers.push(
      window.setTimeout(() => {
        stops.push(playSound('tick'))
      }, i * gapMs),
    )
  }
  return () => {
    timers.forEach((t) => window.clearTimeout(t))
    stops.forEach((s) => s())
  }
}

export function stopAllSounds(): void {
  for (const el of [...active]) {
    try {
      el.pause()
      el.currentTime = 0
    } catch {
      // 무시
    }
  }
  active.clear()
}

/** 루시드 신호(세 번의 상승 비프)를 지정한 크기로 1회 재생합니다. */
export function playCue(volume: CueVolume): () => void {
  return playSound('cue', { volume: cueGain(volume) })
}
