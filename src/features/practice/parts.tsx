/** 훈련 화면들이 함께 쓰는 작은 화면 조각 */
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCheck, IconVoice } from '../../components/icons'
import { Button } from '../../components/ui'
import { actions } from '../../lib/store'
import { useArmed, type PracticeFrom } from './shared'
import type { VoiceGuide } from './useVoiceGuide'

/**
 * 헤더 오른쪽의 음성 안내 켜기/끄기. 설정 화면의 스위치와 같은 값을 바꿉니다.
 * 한국어 음성이 있는 기기에서만 보여요. 소리 신호의 스피커 아이콘과 헷갈리지 않게 말하는 사람 아이콘을 쓰고,
 * 꺼져 있을 때는 빗금 없이 흐리게만 보여요. (빗금 친 스피커는 "신호 소리 꺼짐"으로 읽히니까요)
 */
export function VoiceToggle({ voice }: { voice: VoiceGuide }) {
  if (!voice.usable) return null
  const on = voice.state !== 'off'
  return (
    <button
      type="button"
      className={on ? 'icon-btn practice-voice practice-voice-on' : 'icon-btn practice-voice'}
      aria-label="음성 안내"
      aria-pressed={on}
      data-testid="voice-toggle"
      onClick={() => actions.updateSettings({ voiceGuide: !on })}
    >
      <IconVoice />
    </button>
  )
}

/** 음성 안내를 켜 두었는데 지금은 쓸 수 없을 때만 보이는 한 줄 */
export function VoiceHint({ voice, center }: { voice: VoiceGuide; center?: boolean }) {
  const text =
    voice.state === 'no-korean'
      ? '이 휴대폰에서 한국어 음성을 찾지 못해, 음성 없이 평소처럼 안내해요. 설정의 ‘음성 안내’에서 확인할 수 있어요.'
      : voice.state === 'unsupported'
        ? '이 환경에서는 음성 안내를 쓸 수 없어, 음성 없이 평소처럼 안내해요.'
        : voice.state === 'failed'
          ? '음성이 나오지 않아, 음성 없이 평소처럼 안내하고 있어요.'
          : null
  if (text === null) return null
  return (
    <p className={center ? 'tiny muted center' : 'tiny muted'} data-testid="voice-hint">
      {text}
    </p>
  )
}

/** 단계 표시: 점 + "2 / 5 · 단계 이름" */
export function StepIndicator({ current, total, title }: { current: number; total: number; title?: string }) {
  const count = Math.max(1, Math.floor(total))
  const index = Math.min(count - 1, Math.max(0, Math.floor(current)))
  return (
    <div className="stack-sm center" data-testid="practice-steps">
      <div className="practice-dots" role="img" aria-label={`${count}단계 중 ${index + 1}단계`}>
        {Array.from({ length: count }, (_, i) => (
          <span
            key={i}
            className={i === index ? 'practice-dot-on' : i < index ? 'practice-dot-done' : undefined}
          />
        ))}
      </div>
      <div className="tiny faint">
        {index + 1} / {count}
        {title ? ` · ${title}` : ''}
      </div>
    </div>
  )
}

/** 세션을 마친 뒤 보여 주는 짧은 완료 안내 */
export function CompletionView({
  title,
  description,
  children,
  testId,
}: {
  title: string
  description?: ReactNode
  children?: ReactNode
  testId?: string
}) {
  return (
    <div className="fill-center fade-in" data-testid={testId}>
      <div className="practice-hero-mark practice-success" aria-hidden="true">
        <IconCheck />
      </div>
      <h2 className="display">{title}</h2>
      {description ? <div className="muted">{description}</div> : null}
      {children}
    </div>
  )
}

/** MILD / SSILD 를 마친 뒤의 이동 버튼: 훈련 탭으로, 그리고 상황에 따라 수면 화면으로 */
export function NightDoneFooter({
  from,
  hasSession,
  backTestId,
}: {
  from: PracticeFrom
  hasSession: boolean
  backTestId: string
}) {
  const navigate = useNavigate()
  // 완료 버튼과 같은 자리에 나타나므로, 연달아 눌러도 완료 안내를 건너뛰지 않게 잠깐 잠가 둡니다.
  const armed = useArmed('done')
  return (
    <>
      <Button
        block
        size="lg"
        className="practice-hold"
        disabled={!armed}
        onClick={() => navigate('/practice', { replace: true })}
        data-testid={backTestId}
      >
        훈련으로 돌아가기
      </Button>
      {hasSession ? (
        <Button
          block
          variant="ghost"
          className="practice-hold"
          disabled={!armed}
          onClick={() => navigate('/sleep/active', { replace: true })}
        >
          수면 화면으로 가기
        </Button>
      ) : from === 'sleep' ? (
        <Button
          block
          variant="ghost"
          className="practice-hold"
          disabled={!armed}
          onClick={() => navigate('/sleep', { replace: true })}
        >
          수면 탭으로 돌아가기
        </Button>
      ) : null}
    </>
  )
}
