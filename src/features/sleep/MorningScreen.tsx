import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button, Card, Chip, Screen, toast } from '../../components/ui'
import { formatDate, formatDuration, formatTime } from '../../lib/dates'
import { MINUTE } from '../../lib/schedule'
import { actions, getState, useStore } from '../../lib/store'
import { TECHNIQUE_LABEL, type SleepSession } from '../../lib/types'
import { useArmed } from './useArmed'

/** 이 시간 안에 끝난 세션까지만 "지난밤" 으로 보여 줍니다. */
const RECENT_MS = 18 * 60 * MINUTE

const RECALL_TIPS: readonly string[] = [
  '눈을 감은 채로 마지막 장면부터 거꾸로 되짚어 보세요',
  '장면이 흐릿하면 그때의 기분이나 떠오르는 단어 하나부터 붙잡아요',
  '조각 하나라도 괜찮아요. 적기 시작하면 이어서 떠오르기도 해요',
]

export function MorningScreen() {
  const { activeSession, sessions } = useStore()
  const navigate = useNavigate()
  const [openedAt] = useState(() => Date.now())
  // 이 화면이 종료할 세션의 ID. 종료 뒤에는 기록(sessions)에서 이 ID 로 다시 찾아 보여 줍니다.
  const [endingId] = useState<string | null>(() => getState().activeSession?.id ?? null)
  const handledRef = useRef(false)
  // '세션 종료' 확인 버튼과 같은 자리에 아래 버튼이 나타나므로, 들어온 직후에는 잠깐 막아 둡니다.
  // (두 번 누른 손가락이 요약을 보기도 전에 '기억나지 않아요'를 눌러 버리지 않도록)
  const armed = useArmed()

  // 화면에 들어오면 진행 중인 세션을 한 번만 종료합니다. (남은 알람은 자동으로 취소돼요)
  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true
    if (getState().activeSession) actions.endSession()
  }, [])

  // 방금 끝낸 세션 → (종료 처리 직전의) 진행 중 세션 → 최근에 끝난 마지막 세션 순서로 찾습니다.
  const ended = endingId !== null ? sessions.find((s) => s.id === endingId) : undefined
  const last = sessions.length > 0 ? sessions[sessions.length - 1] : undefined
  const recent = last && last.endedAt !== null && openedAt - last.endedAt <= RECENT_MS ? last : undefined
  const shown: SleepSession | undefined =
    ended ?? (activeSession ? { ...activeSession, endedAt: openedAt } : recent)

  if (!shown) return <Navigate to="/" replace />

  const endedAt = shown.endedAt ?? openedAt
  const sleptMinutes = Math.max(0, (endedAt - shown.startedAt) / MINUTE)

  return (
    <Screen
      noTabBar
      testId="morning-screen"
      footer={
        <>
          <Button
            size="lg"
            block
            disabled={!armed}
            data-testid="morning-record"
            onClick={() => navigate('/journal/new', { replace: true })}
          >
            꿈 기록하기
          </Button>
          <Button
            variant="ghost"
            block
            disabled={!armed}
            data-testid="morning-skip"
            onClick={() => {
              toast('괜찮아요. 꿈 기억은 연습할수록 좋아져요.')
              navigate('/', { replace: true })
            }}
          >
            기억나지 않아요
          </Button>
        </>
      }
    >
      <div className="sleep-morning-hero">
        <div className="sleep-morning-emoji" aria-hidden="true">
          🌅
        </div>
        <h1 className="display">좋은 아침이에요</h1>
        <p className="muted small">{formatDate(endedAt)}</p>
      </div>

      <Card testId="morning-summary">
        <div className="row-between">
          <span className="muted">수면 시간</span>
          <span className="sleep-morning-duration" data-testid="morning-duration">
            {formatDuration(sleptMinutes)}
          </span>
        </div>
        <p className="small faint">
          {formatTime(shown.startedAt)} ~ {formatTime(endedAt)}
        </p>
        <hr className="divider" />
        <div className="small muted">사용한 기법</div>
        {shown.techniques.length > 0 ? (
          <div className="row-wrap" data-testid="morning-techniques">
            {shown.techniques.map((t) => (
              <Chip key={t}>{TECHNIQUE_LABEL[t] ?? t}</Chip>
            ))}
          </div>
        ) : (
          <p className="small faint">이번에는 알람 없이 편하게 잤어요.</p>
        )}
      </Card>

      <Card variant="gold">
        <div className="h2">움직이기 전에, 꿈을 떠올려 보세요</div>
        <ul className="bullets small">
          {RECALL_TIPS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </Card>
    </Screen>
  )
}
