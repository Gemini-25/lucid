/** 훈련 화면들이 함께 쓰는 작은 화면 조각 */
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCheck } from '../../components/icons'
import { Button } from '../../components/ui'
import { useArmed, type PracticeFrom } from './shared'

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
