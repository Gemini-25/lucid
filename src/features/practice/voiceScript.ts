/**
 * 음성 안내가 읽는 문장과, 언제 읽을지에 대한 규칙. (화면이 아닌 것만 둡니다)
 * 읽는 문장은 모두 화면에 이미 보이는 안내 문장이거나 그 일부예요. 새로운 주장이나 약속은 넣지 않습니다.
 * 여기의 시간 값은 문장 길이를 어림해서(lib/tts.ts 의 estimateSpeechMs) 잡은 것이고, 실제 기기에서 잰 값이 아니에요.
 */
import {
  CUE_GUIDE_LINES,
  CUE_LINE_MS,
  CUE_PAUSE_TEXT,
  SENSE_HINT,
  SENSE_LABEL,
  type CueTimeline,
  type SsildPhase,
} from './timelines'

/** 제때보다 이만큼 넘게 늦었으면(앱을 떠났다가 돌아온 경우) 그 문장은 읽지 않습니다 */
export const VOICE_FRESH_MS = 1_500
/** SSILD: 단계 중간에 돌아왔을 때, 단계가 이만큼은 남아 있어야 감각 이름을 말합니다 */
export const SSILD_LABEL_ROOM_MS = 3_000
/** 단계가 바뀐 뒤 이만큼 기다렸다가 읽습니다 (연달아 넘기면 마지막 단계만 읽도록) */
export const STEP_VOICE_DELAY_MS = 400
/** 종소리(3.2초)가 끝난 뒤에 마무리 문장을 읽습니다 */
export const BELL_CLEAR_MS = 3_600
/** 안내 블록의 첫 문장은 신호(0.8초)가 끝나고 여유를 둔 뒤에 읽습니다 */
export const CUE_VOICE_AFTER_CUE_MS = 2_000
/** 실제로 신호를 울린 지 이만큼 안 됐으면 읽지 않습니다 (신호와 목소리가 겹치지 않게) */
export const CUE_GUARD_MS = 1_200
/** '그대로 머물러 보세요' 는 마지막 안내 문장이 끝날 여유를 두고 읽습니다 */
export const CUE_PAUSE_VOICE_DELAY_MS = 3_000

/* ------------------------------ SSILD ------------------------------ */

/** 빠른 주기와 느린 주기 2번째부터는 감각 이름만, 느린 주기 첫 바퀴에서는 안내 문장까지 읽습니다. */
export function ssildVoiceLine(phase: SsildPhase): string {
  const label = SENSE_LABEL[phase.sense]
  if (phase.kind === 'quick' || phase.cycle > 1) return label
  const lead = phase.sense === 'sight' ? '느린 주기. ' : ''
  return `${lead}${label}. ${SENSE_HINT[phase.sense]}.`
}

/**
 * 지금 이 단계에서 읽을 문장. 아무 말도 하지 않는 편이 나으면 null.
 * 앱을 떠났다가 단계 중간에 돌아왔다면 감각 이름만 말하고, 곧 다음 단계로 넘어간다면 말하지 않습니다.
 */
export function ssildVoiceAt(phase: SsildPhase, elapsedMs: number): string | null {
  if (elapsedMs - phase.startMs <= VOICE_FRESH_MS) return ssildVoiceLine(phase)
  return phase.endMs - elapsedMs >= SSILD_LABEL_ROOM_MS ? SENSE_LABEL[phase.sense] : null
}

export const SSILD_FINISH_VOICE =
  '주기를 모두 마쳤어요. 이제 가장 편한 자세로 돌아누워 그대로 잠드세요. 더는 아무것도 하지 않아도 돼요.'

/* ------------------------------ 소리 신호 훈련 ------------------------------ */

export const CUE_UNGUIDED_VOICE =
  '이제 눈을 감으세요. 신호가 들릴 때마다 같은 연습을 하세요. 그대로 잠들어도 괜찮아요.'

export interface VoiceLine {
  key: string
  text: string
  /** 이 문장을 읽기 시작할 시각 (시작 기준 ms) */
  startMs: number
}

/** 흐른 시간에 맞는, 가장 최근에 읽기 시작했어야 하는 문장. 없으면 null */
export function cueVoiceAt(timeline: CueTimeline, elapsedMs: number): VoiceLine | null {
  const e = Math.max(0, elapsedMs)
  if (e >= timeline.totalMs) return null
  // 신호만 울리는 구간: 처음에 한 번만 안내하고, 그 뒤로는 아무 말도 하지 않습니다.
  if (e >= timeline.unguidedStartMs) {
    return { key: 'unguided', text: CUE_UNGUIDED_VOICE, startMs: timeline.unguidedStartMs }
  }
  const block = Math.min(timeline.guidedBlocks - 1, Math.floor(e / timeline.blockMs))
  const base = block * timeline.blockMs
  const pauseAt = base + CUE_GUIDE_LINES.length * CUE_LINE_MS + CUE_PAUSE_VOICE_DELAY_MS
  if (e >= pauseAt) return { key: `${block}-pause`, text: `${CUE_PAUSE_TEXT}.`, startMs: pauseAt }
  const line = Math.min(CUE_GUIDE_LINES.length - 1, Math.floor((e - base) / CUE_LINE_MS))
  const startMs = base + line * CUE_LINE_MS + (line === 0 ? CUE_VOICE_AFTER_CUE_MS : 0)
  if (e < startMs) return null
  return { key: `${block}-${line}`, text: CUE_GUIDE_LINES[line], startMs }
}

/* ------------------------------ MILD ------------------------------ */

export type MildRecallVariant = 'wbtb' | 'dream' | 'none'

/** 단계에 들어설 때 읽는 문장 (화면의 안내 문장에서 버튼·화면 이야기를 뺀 것) */
export function mildVoiceLine(step: number, variant: MildRecallVariant, phrase: string): string {
  switch (step) {
    case 0:
      if (variant === 'wbtb') {
        return '방금 꾼 꿈을 최대한 자세히 떠올려 보세요. 어디에 있었고, 누가 있었고, 무슨 일이 일어났나요?'
      }
      return variant === 'dream'
        ? '최근에 꾼 꿈을 떠올려 보세요. 눈을 감고 그 장면을 처음부터 다시 따라가 보세요.'
        : '최근에 꾼 꿈을 하나 떠올려 보세요. 그 장면을 처음부터 다시 따라가 보세요.'
    case 1:
      return '꿈 신호를 찾아보세요. 떠올린 꿈에서, 현실이라면 이상했을 것을 찾아보세요.'
    case 2:
      return `이 문장을 마음속으로 천천히, 진심을 담아 되뇌어 보세요. ${phrase}`
    case 3:
      return '눈을 감고, 아까 떠올린 꿈속에 다시 들어가 있다고 상상해 보세요. 이번에는 꿈 신호를 알아차려요. 그리고 그 순간, 이렇게 깨닫는 거예요. 아, 지금 꿈이구나. 다짐과 이 장면을 번갈아 가며 몇 번 더 반복해 보세요.'
    case 4:
      return '이 다짐이 잠들기 전 마지막 생각이 되게 하세요. 다른 생각이 끼어들면 애쓰지 말고, 부드럽게 다짐으로 돌아오면 돼요.'
    default:
      return ''
  }
}
