import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { IconMoon } from '../../components/icons'
import { Button, Screen, useNow } from '../../components/ui'
import { formatTime } from '../../lib/dates'
import { useStore } from '../../lib/store'
import type { SleepSession } from '../../lib/types'
import { EndSessionDialog } from './EndSessionDialog'
import { useAlarmPermission } from './permission'
import {
  ALARMS_BLOCKED_TEXT,
  NO_ALARM_LEFT_TEXT,
  elapsedText,
  formatEvent,
  getNextEvent,
  minutesBetween,
} from './shared'

function ActiveContent({ session }: { session: SleepSession }) {
  const navigate = useNavigate()
  const now = useNow(1000)
  const [endDialog, setEndDialog] = useState(false)
  // 알림이 꺼져 있으면 "알람은 그대로 울려요" 라는 안내가 거짓이 되므로 확인해 둡니다.
  // (설정에서 알림을 켜고 돌아오면 다시 확인하고 알람도 다시 예약해요)
  const permission = useAlarmPermission()

  const wbtbDue = session.wbtbAt !== null && session.wbtbWokeAt === null && now >= session.wbtbAt
  const awakeNow = session.wbtbWokeAt !== null && session.backToSleepAt === null
  const prominentWoke = wbtbDue || awakeNow
  const justStarted = minutesBetween(session.startedAt, now) < 1
  const nextEvent = getNextEvent(session, now)
  const alarmsBlocked = nextEvent !== null && permission !== null && permission !== 'granted'

  let hint = '화면을 끄고 주무세요. 알람은 그대로 울려요.'
  // 더 울릴 알람이 없는데 "알람은 그대로 울려요" 라고 하면 바로 위의 안내와 어긋나요.
  if (nextEvent === null) hint = '화면을 끄고 주무세요. 아침에 일어나면 꿈을 기록해요.'
  else if (alarmsBlocked) hint = ALARMS_BLOCKED_TEXT

  return (
    <Screen title="수면 모드" back noTabBar testId="sleep-active" className="sleep-dim">
      <div className="fill-center">
        <IconMoon className="sleep-active-moon" />
        <div className="big-clock" data-testid="sleep-clock">
          {formatTime(now)}
        </div>
        <div className="muted" data-testid="sleep-elapsed">
          {justStarted ? '방금 수면을 시작했어요' : `잠든 지 ${elapsedText(session.startedAt, now)}`}
        </div>
        <div className="muted small" data-testid="sleep-next">
          {nextEvent ? `다음 알람 · ${formatEvent(nextEvent)}` : NO_ALARM_LEFT_TEXT}
        </div>
        <div className="faint small" data-testid="sleep-hint">
          {hint}
        </div>
      </div>

      <div className="sleep-active-actions">
        <Button
          variant={prominentWoke ? 'secondary' : 'ghost'}
          size={prominentWoke ? 'lg' : 'md'}
          block
          data-testid="sleep-woke"
          onClick={() => navigate('/sleep/wbtb')}
        >
          깼어요 · WBTB 시작
        </Button>
        <Button variant="ghost" block data-testid="sleep-note" onClick={() => navigate('/journal/new')}>
          꿈 메모하기
        </Button>
        <Button variant="ghost" block data-testid="sleep-end" onClick={() => setEndDialog(true)}>
          아침 기상 · 세션 종료
        </Button>
      </div>

      <EndSessionDialog open={endDialog} onClose={() => setEndDialog(false)} replace />
    </Screen>
  )
}

export function SleepActiveScreen() {
  const { activeSession } = useStore()
  if (!activeSession) return <Navigate to="/sleep" replace />
  return <ActiveContent session={activeSession} />
}
