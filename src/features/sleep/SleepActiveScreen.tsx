import { useCallback, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { IconMoon } from '../../components/icons'
import { Button, Screen, useNow } from '../../components/ui'
import { formatTime } from '../../lib/dates'
import { useStore } from '../../lib/store'
import type { SleepSession } from '../../lib/types'
import { ArmedConfirmDialog, EndSessionDialog } from './EndSessionDialog'
import { useAlarmPermission } from './permission'
import { useArmed } from './useArmed'
import {
  ALARMS_BLOCKED_TEXT,
  NOTE_NAV,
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
  const [earlyDialog, setEarlyDialog] = useState(false)
  // 이 화면은 1초마다 다시 그려지므로, 창에 넘기는 함수는 고정해 둡니다. (창이 매번 포커스를 다시 잡지 않도록)
  const closeEndDialog = useCallback(() => setEndDialog(false), [])
  const closeEarlyDialog = useCallback(() => setEarlyDialog(false), [])
  // 알림이 꺼져 있으면 "알람은 그대로 울려요" 라는 안내가 거짓이 되므로 확인해 둡니다.
  // (설정에서 알림을 켜고 돌아오면 다시 확인하고 알람도 다시 예약해요)
  const permission = useAlarmPermission()
  // '지금 수면 시작', '수면 모드 열기' 버튼과 같은 자리에 아래 버튼들이 나타나므로,
  // 들어온 직후에는 잠깐 막아 둡니다. (두 번 누른 손가락이 꿈 메모나 WBTB 를 열어 버리지 않도록)
  const armed = useArmed()

  const wbtbPending = session.wbtbAt !== null && session.wbtbWokeAt === null
  const wbtbDue = wbtbPending && session.wbtbAt !== null && now >= session.wbtbAt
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
    <Screen title="수면 모드" back="/sleep" noTabBar testId="sleep-active" className="sleep-dim">
      <div className="fill-center">
        <IconMoon className="sleep-active-moon" />
        <div className="big-clock" data-testid="sleep-clock">
          {formatTime(now)}
        </div>
        <div className="muted" data-testid="sleep-elapsed">
          {justStarted ? '방금 수면을 시작했어요' : `잠자리에 든 지 ${elapsedText(session.startedAt, now)}`}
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
          disabled={!armed}
          data-testid="sleep-woke"
          onClick={() => {
            // WBTB 화면에 들어가면 깼다고 기록되면서 예약된 WBTB 알람이 꺼져요.
            // 어두운 데서 잘못 눌러 알람을 잃지 않도록, 알람 시각 전이라면 한 번 더 물어봅니다.
            // (화면의 시계가 아니라 지금 시각으로 판단해요)
            const t = Date.now()
            if (wbtbPending && session.wbtbAt !== null && t < session.wbtbAt) setEarlyDialog(true)
            else navigate('/sleep/wbtb')
          }}
        >
          깼어요 · WBTB 시작
        </Button>
        <Button
          variant="ghost"
          block
          disabled={!armed}
          data-testid="sleep-note"
          onClick={() => navigate('/journal/new', NOTE_NAV)}
        >
          꿈 메모하기
        </Button>
        <Button variant="ghost" block disabled={!armed} data-testid="sleep-end" onClick={() => setEndDialog(true)}>
          아침 기상 · 세션 종료
        </Button>
      </div>

      <EndSessionDialog open={endDialog} onClose={closeEndDialog} replace />
      <ArmedConfirmDialog
        open={earlyDialog}
        title="지금 WBTB 를 시작할까요?"
        message={
          session.wbtbAt !== null
            ? `지금 시작하면 ${formatTime(session.wbtbAt)}에 맞춰 둔 WBTB 알람은 울리지 않아요. 잠에서 깼을 때만 시작해 주세요.`
            : '잠에서 깼을 때만 시작해 주세요.'
        }
        confirmLabel="지금 시작"
        onCancel={closeEarlyDialog}
        onConfirm={() => {
          setEarlyDialog(false)
          navigate('/sleep/wbtb')
        }}
      />
    </Screen>
  )
}

export function SleepActiveScreen() {
  const { activeSession } = useStore()
  if (!activeSession) return <Navigate to="/sleep" replace />
  return <ActiveContent session={activeSession} />
}
