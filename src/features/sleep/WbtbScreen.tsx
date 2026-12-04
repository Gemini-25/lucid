import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button, Card, ProgressRing, Screen, useNow } from '../../components/ui'
import { formatClock, formatDuration } from '../../lib/dates'
import { hapticSuccess } from '../../lib/platform'
import { MINUTE } from '../../lib/schedule'
import { actions, getState, useStore } from '../../lib/store'
import type { SleepSession } from '../../lib/types'
import { EndSessionDialog } from './EndSessionDialog'
import { NOTE_NAV } from './shared'
import { useArmed } from './useArmed'

/** 다시 잠든 지 이만큼 지난 뒤에 또 깨면, 깨어 있는 시간을 처음부터 다시 잽니다. */
const REWAKE_GAP_MS = 20 * MINUTE

const GUIDE: readonly string[] = [
  '불을 약하게 켜고 몸을 일으켜 앉으세요',
  '방금 꾼 꿈을 떠올리고 짧게 메모하세요',
  '화면은 오래 보지 마세요',
]

/** 깼음을 기록합니다. 이미 기록돼 있으면 처음 깬 시각을 유지하므로 여러 번 불러도 안전합니다. */
function markAwake(sessionId: string): void {
  const current = getState().activeSession
  if (!current || current.id !== sessionId) return
  const t = Date.now()
  const sleptAgain =
    current.wbtbWokeAt !== null && current.backToSleepAt !== null && t - current.backToSleepAt >= REWAKE_GAP_MS
  if (sleptAgain) actions.updateActiveSession({ wbtbWokeAt: t, backToSleepAt: null })
  else actions.markWbtbWoke(t)
}

function WbtbContent({ session }: { session: SleepSession }) {
  const navigate = useNavigate()
  const now = useNow(1000)
  const [endDialog, setEndDialog] = useState(false)
  // 이 화면은 1초마다 다시 그려지므로, 창에 넘기는 함수는 고정해 둡니다.
  const closeEndDialog = useCallback(() => setEndDialog(false), [])
  // 직전 화면에서 누른 버튼과 같은 자리라, 들어온 직후에는 아래 버튼을 잠깐 막아 둡니다.
  const armed = useArmed()
  const sessionId = session.id

  // 화면을 실제로 보고 있을 때만 "깼어요" 로 기록합니다.
  // 화면이 꺼진 채 알람 때문에 이 화면이 열린 경우(아직 자고 있을 수 있음)에는
  // 남은 WBTB 알람이 계속 울리도록 기다렸다가, 화면이 켜지는 순간 기록합니다.
  useEffect(() => {
    let done = false
    const stop = (): void => {
      document.removeEventListener('visibilitychange', tryMark)
      document.removeEventListener('pointerdown', mark, true)
      document.removeEventListener('keydown', mark, true)
    }
    const mark = (): void => {
      if (done) return
      done = true
      stop()
      markAwake(sessionId)
    }
    const tryMark = (): void => {
      if (document.visibilityState !== 'hidden') mark()
    }
    document.addEventListener('visibilitychange', tryMark)
    // 화면을 직접 만졌다면 깨어 있는 것이 분명해요. 화면 상태를 잘못 알려 주는 기기에서도
    // 남은 알람이 계속 울리지 않도록, 첫 터치에서는 화면 상태와 상관없이 기록합니다.
    document.addEventListener('pointerdown', mark, true)
    document.addEventListener('keydown', mark, true)
    tryMark()
    return () => {
      done = true
      stop()
    }
  }, [sessionId])

  const targetMinutes = Math.max(1, session.plan.wbtbAwakeMinutes)
  const targetSeconds = targetMinutes * 60
  const wokeAt = session.wbtbWokeAt
  const awakeSeconds = wokeAt === null ? 0 : Math.max(0, Math.floor((now - wokeAt) / 1000))
  const reached = wokeAt !== null && awakeSeconds >= targetSeconds
  const remainingMinutes = Math.max(1, Math.ceil((targetSeconds - awakeSeconds) / 60))

  // 화면을 보고 있지 않아도 알 수 있게, 목표 시간에 닿는 순간 한 번만 진동으로 알려 줍니다.
  const reachedRef = useRef(reached)
  useEffect(() => {
    if (reached && !reachedRef.current) void hapticSuccess()
    reachedRef.current = reached
  }, [reached])

  const backToSleep = (): void => {
    actions.markBackToSleep()
    navigate('/sleep/active', { replace: true })
  }

  return (
    <Screen
      title="WBTB"
      back="/sleep/active"
      noTabBar
      testId="wbtb-screen"
      footer={
        <>
          <Button
            size="lg"
            block
            disabled={!armed}
            data-testid="wbtb-mild"
            onClick={() => navigate('/practice/mild?from=wbtb')}
          >
            MILD 하고 자기
          </Button>
          <div className="grid-2 sleep-wbtb-choices">
            <Button
              variant="secondary"
              disabled={!armed}
              data-testid="wbtb-ssild"
              onClick={() => navigate('/practice/ssild?from=wbtb')}
            >
              SSILD 하고 자기
            </Button>
            <Button variant="ghost" disabled={!armed} data-testid="wbtb-back-to-sleep" onClick={backToSleep}>
              그냥 다시 자기
            </Button>
          </div>
        </>
      }
    >
      <div className="stack-sm">
        <h2 className="display">잠깐 깨어 있어요</h2>
        <p className="muted">완전히 잠이 깨지 않을 만큼만, 편안하게 깨어 있다가 다시 잠자리에 들어요.</p>
      </div>

      <div className="sleep-ring-wrap">
        <ProgressRing progress={awakeSeconds / targetSeconds} size={200} color={reached ? 'var(--gold)' : undefined}>
          <div className="sleep-ring-time" data-testid="wbtb-awake-time">
            {formatClock(awakeSeconds)}
          </div>
          <div className="small muted">목표 {formatDuration(targetMinutes)}</div>
        </ProgressRing>
        <p className={reached ? 'h3 gold' : 'small muted'} data-testid="wbtb-status">
          {reached ? '이제 다시 잠자리에 들 시간이에요' : `${formatDuration(remainingMinutes)}쯤 더 깨어 있어요`}
        </p>
      </div>

      <Card>
        <div className="h3">깨어 있는 동안</div>
        <ul className="bullets">
          {GUIDE.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <Button variant="secondary" block data-testid="wbtb-note" onClick={() => navigate('/journal/new', NOTE_NAV)}>
          꿈 메모하기
        </Button>
      </Card>

      <p className="small muted">
        어떻게 다시 잘지 아래에서 골라 주세요. 다시 잠들기 직전에 하는 MILD 가 지금까지 연구로 가장 잘 뒷받침된
        조합이에요.
      </p>

      <Button variant="ghost" block data-testid="wbtb-end" onClick={() => setEndDialog(true)}>
        벌써 아침이라면 · 세션 종료
      </Button>

      <EndSessionDialog open={endDialog} onClose={closeEndDialog} replace />
    </Screen>
  )
}

export function WbtbScreen() {
  const { activeSession } = useStore()
  if (!activeSession) return <Navigate to="/sleep" replace />
  return <WbtbContent session={activeSession} />
}
