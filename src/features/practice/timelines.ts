/**
 * 시간 기반 세션(SSILD, 소리 신호 훈련)의 진행표.
 * 진행표는 시작할 때 한 번 만들고, 화면은 "시작한 뒤 흐른 시간"만으로 현재 단계를 계산합니다.
 * (틱을 세지 않으므로 앱이 잠깐 백그라운드에 있었어도 어긋나지 않아요.)
 */

/* ------------------------------ SSILD ------------------------------ */

export type Sense = 'sight' | 'sound' | 'touch'

export const SENSES: readonly Sense[] = ['sight', 'sound', 'touch']

export const SENSE_LABEL: Record<Sense, string> = {
  sight: '시각',
  sound: '청각',
  touch: '촉각',
}

export const SENSE_HINT: Record<Sense, string> = {
  sight: '감은 눈 뒤의 어둠을 그저 바라보세요',
  sound: '들리는 소리, 혹은 고요함에 귀를 기울이세요',
  touch: '몸에 닿는 감각, 무게, 온기를 느껴 보세요',
}

/** 빠른 주기: 4번, 감각마다 3초 (연구에서 쓴 안내는 감각마다 2~3초) */
export const SSILD_QUICK_CYCLES = 4
export const SSILD_QUICK_SECONDS = 3

export interface SsildPhase {
  kind: 'quick' | 'slow'
  /** 1부터 시작하는 주기 번호 */
  cycle: number
  /** 같은 종류의 주기 전체 횟수 */
  cycleCount: number
  sense: Sense
  /** 단계 전환 신호로 울릴 틱 횟수 (시각 1, 청각 2, 촉각 3) */
  ticks: number
  startMs: number
  endMs: number
}

export interface SsildTimeline {
  phases: SsildPhase[]
  totalMs: number
}

function clampInt(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback
  return Math.min(max, Math.max(min, Math.round(v)))
}

export function buildSsildTimeline(slowCycles: number, slowSeconds: number): SsildTimeline {
  const cycles = clampInt(slowCycles, 1, 12, 4)
  const seconds = clampInt(slowSeconds, 5, 120, 20)
  const phases: SsildPhase[] = []
  let t = 0
  const add = (kind: SsildPhase['kind'], count: number, sec: number): void => {
    for (let c = 1; c <= count; c++) {
      SENSES.forEach((sense, i) => {
        const endMs = t + sec * 1000
        phases.push({ kind, cycle: c, cycleCount: count, sense, ticks: i + 1, startMs: t, endMs })
        t = endMs
      })
    }
  }
  add('quick', SSILD_QUICK_CYCLES, SSILD_QUICK_SECONDS)
  add('slow', cycles, seconds)
  return { phases, totalMs: t }
}

/** 흐른 시간에 해당하는 단계 번호. 모두 끝났으면 phases.length */
export function ssildPhaseIndexAt(timeline: SsildTimeline, elapsedMs: number): number {
  const e = Math.max(0, elapsedMs)
  for (let i = 0; i < timeline.phases.length; i++) {
    if (e < timeline.phases[i].endMs) return i
  }
  return timeline.phases.length
}

/* ------------------------------ 소리 신호 훈련 ------------------------------ */

export type CueMode = 'full' | 'short'

/** 안내가 있는 신호 한 번: 신호 → 아래 문장을 9초씩 → 30초 동안 조용히 머물기 */
export const CUE_GUIDE_LINES: readonly string[] = [
  '신호를 알아차리는 순간, 자각이 깨어나요.',
  '생각에 주의를 기울여 보세요. 마음이 어디를 떠돌고 있었나요?',
  '이제 몸과 감각, 감정을 살펴보세요.',
  '호흡을 지켜보세요.',
  '깨어 있는 의식으로, 지금 이 경험이 평소와 어떻게 다른지 살펴보세요.',
]
export const CUE_PAUSE_TEXT = '그대로 머물러 보세요'
export const CUE_LINE_MS = 9_000
export const CUE_PAUSE_MS = 30_000
/** 마지막 신호 뒤에 연습할 시간 */
export const CUE_TAIL_MS = 30_000

/** 안내 없이 신호만 울리는 구간: 각 신호 앞의 간격(초) */
export const CUE_GAPS_FULL: readonly number[] = [45, 70, 55, 65, 70, 80, 65, 60, 75, 75, 90, 120]
export const CUE_GAPS_SHORT: readonly number[] = [45, 70, 55, 65]
export const CUE_GUIDED_BLOCKS: Record<CueMode, number> = { full: 4, short: 1 }

export interface CueTimeline {
  mode: CueMode
  /** 모든 신호 시각(시작 기준 ms). 앞의 guidedBlocks 개는 안내가 있는 신호 */
  cueTimes: number[]
  guidedBlocks: number
  /** 안내 블록 하나의 길이 */
  blockMs: number
  /** 신호만 울리는 구간이 시작되는 시각 */
  unguidedStartMs: number
  totalMs: number
}

export function buildCueTimeline(mode: CueMode): CueTimeline {
  const guidedBlocks = CUE_GUIDED_BLOCKS[mode]
  const gaps = mode === 'full' ? CUE_GAPS_FULL : CUE_GAPS_SHORT
  const blockMs = CUE_GUIDE_LINES.length * CUE_LINE_MS + CUE_PAUSE_MS
  const cueTimes: number[] = []
  for (let b = 0; b < guidedBlocks; b++) cueTimes.push(b * blockMs)
  const unguidedStartMs = guidedBlocks * blockMs
  let t = unguidedStartMs
  for (const gap of gaps) {
    t += gap * 1000
    cueTimes.push(t)
  }
  return { mode, cueTimes, guidedBlocks, blockMs, unguidedStartMs, totalMs: t + CUE_TAIL_MS }
}

export interface CueMoment {
  finished: boolean
  /** 안내가 있는 구간인지 */
  guided: boolean
  /** 안내 블록 번호 (0부터) */
  block: number
  /** 지금 보여 줄 안내 문장 번호. 조용히 머무는 시간이면 null */
  lineIndex: number | null
  /** 지금까지 울렸어야 하는 마지막 신호 번호 (없으면 -1) */
  lastCueIndex: number
  /** 마지막으로 울린 신호 뒤로 흐른 시간. 아직 신호가 없으면 null */
  sinceCueMs: number | null
  /** 앞으로 남은 신호 수 */
  cuesRemaining: number
}

export function cueMomentAt(timeline: CueTimeline, elapsedMs: number): CueMoment {
  const e = Math.max(0, elapsedMs)
  let lastCueIndex = -1
  for (let i = 0; i < timeline.cueTimes.length; i++) {
    if (timeline.cueTimes[i] <= e) lastCueIndex = i
    else break
  }
  const guided = e < timeline.unguidedStartMs
  let block = 0
  let lineIndex: number | null = null
  if (guided && timeline.blockMs > 0 && timeline.guidedBlocks > 0) {
    block = Math.min(timeline.guidedBlocks - 1, Math.floor(e / timeline.blockMs))
    const line = Math.floor((e - block * timeline.blockMs) / CUE_LINE_MS)
    lineIndex = line < CUE_GUIDE_LINES.length ? line : null
  }
  return {
    finished: e >= timeline.totalMs,
    guided,
    block,
    lineIndex,
    lastCueIndex,
    sinceCueMs: lastCueIndex >= 0 ? e - timeline.cueTimes[lastCueIndex] : null,
    cuesRemaining: Math.max(0, timeline.cueTimes.length - 1 - lastCueIndex),
  }
}
