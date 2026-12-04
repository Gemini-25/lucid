import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconMoon, IconSound } from '../../components/icons'
import { Badge, Button, Card, ConfirmDialog, Screen, toast, useNow } from '../../components/ui'
import { playCue } from '../../lib/audio'
import { formatTime } from '../../lib/dates'
import {
  getExactAlarmPermission,
  openExactAlarmSettings,
  requestNotificationPermission,
} from '../../lib/notifications'
import { hapticTap } from '../../lib/platform'
import { actions, useStore } from '../../lib/store'
import type { SleepSession } from '../../lib/types'
import { EndSessionDialog } from './EndSessionDialog'
import { EventList, PlanEditor } from './PlanEditor'
import { resyncQuietly, useAlarmPermission } from './permission'
import { ALARMS_BLOCKED_TEXT, buildEvents, elapsedText, getNextEvent, nextEventText } from './shared'
import './sleep.css'

export { MorningScreen } from './MorningScreen'
export { SleepActiveScreen } from './SleepActiveScreen'
export { WbtbScreen } from './WbtbScreen'

/** 무엇을 시작하려는지: 바로 수면 모드 / 소리 신호 훈련을 먼저 */
type StartIntent = 'sleep' | 'train'

/** 진행 중인 세션 요약 (수면 탭) */
function ActiveSummary({ session, now }: { session: SleepSession; now: number }) {
  const events = buildEvents(session.wbtbWokeAt === null ? session.wbtbAt : null, session.cueTimes)
  const permission = useAlarmPermission()
  // 앞으로 울릴 알람이 있는데 알림이 꺼져 있으면, 울린다고 안내하는 대신 사실대로 알려 줍니다.
  const upcoming = getNextEvent(session, now) !== null
  const alarmsBlocked = upcoming && permission !== null && permission !== 'granted'
  const alarmNote = !upcoming
    ? ''
    : alarmsBlocked
      ? `${ALARMS_BLOCKED_TEXT} `
      : '알람은 화면이 꺼져 있거나 앱을 닫아도 울려요. '
  return (
    <>
      <Card variant="highlight" testId="sleep-active-card">
        <div className="row-between">
          <div className="h2">수면 모드 진행 중</div>
          <Badge>
            <IconMoon width={14} height={14} />
            진행 중
          </Badge>
        </div>
        <div className="row-between">
          <span className="muted">시작</span>
          <span className="sleep-info-value">{formatTime(session.startedAt)}</span>
        </div>
        <div className="row-between">
          <span className="muted">지난 시간</span>
          <span className="sleep-info-value" data-testid="sleep-elapsed">
            {elapsedText(session.startedAt, now)}
          </span>
        </div>
        <div className="row-between">
          <span className="muted">다음 알람</span>
          <span className="sleep-info-value" data-testid="sleep-next">
            {nextEventText(session, now)}
          </span>
        </div>
      </Card>

      {events.length > 0 ? (
        <Card testId="sleep-session-timeline">
          <div className="h3">오늘 밤 알람</div>
          <EventList events={events} now={now} />
        </Card>
      ) : null}

      <p className="small muted" data-testid="sleep-alarm-note">
        {alarmNote}오늘 밤 계획은 세션을 끝낸 뒤에 바꿀 수 있어요.
      </p>
    </>
  )
}

export function SleepScreen() {
  const { activeSession, settings } = useStore()
  const plan = settings.plan
  const navigate = useNavigate()
  const now = useNow(30000)

  const [busy, setBusy] = useState(false)
  /** 알림 권한 안내 창. 값은 '그래도 시작'을 골랐을 때 이어서 할 일 */
  const [permissionDialog, setPermissionDialog] = useState<StartIntent | null>(null)
  const [endDialog, setEndDialog] = useState(false)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const stopCueRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopCueRef.current?.()
      stopCueRef.current = null
    }
  }, [])

  const hasAlarms = plan.wbtbEnabled || plan.cueEnabled
  const closeEndDialog = useCallback(() => setEndDialog(false), [])
  const closePermissionDialog = useCallback(() => setPermissionDialog(null), [])

  const previewCue = useCallback(() => {
    stopCueRef.current?.()
    stopCueRef.current = playCue(plan.cueVolume)
  }, [plan.cueVolume])

  /**
   * 수면 시작(또는 소리 신호 훈련으로 이동). 훈련 화면은 안내가 끝나면 스스로 수면 세션을 시작하므로,
   * 어느 쪽이든 잠들기 전에 여기서 알람이 울릴 수 있는 상태인지 먼저 확인합니다.
   * skipPermission 이 true 면 알림 권한 없이 그대로 진행합니다
   * (권한 안내 창에서 '그래도 시작'을 고른 경우).
   */
  const startSleep = useCallback(
    async (intent: StartIntent, skipPermission: boolean): Promise<void> => {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(true)
      try {
        let granted = false
        if (!skipPermission) {
          const perm = await requestNotificationPermission().catch(() => 'denied' as const)
          if (!mountedRef.current) return
          granted = perm === 'granted'
          if (hasAlarms && !granted) {
            setPermissionDialog(intent)
            return
          }
        }
        // 정확한 시각에 울리려면 '알람 및 리마인더' 권한이 필요합니다 (안드로이드 12 이상).
        if (hasAlarms && granted) {
          const exact = await getExactAlarmPermission().catch(() => 'granted' as const)
          if (!mountedRef.current) return
          if (exact === 'denied') {
            toast("알람이 제때 울리도록 '알람 및 리마인더'를 허용해 주세요.")
            await openExactAlarmSettings().catch(() => 'denied' as const)
            if (!mountedRef.current) return
          }
        }
        stopCueRef.current?.()
        stopCueRef.current = null
        if (intent === 'train') {
          // 방금 알림을 허용받았을 수 있으니, 밀려 있던 알림 예약을 맞춰 둡니다.
          if (granted) resyncQuietly()
          navigate('/practice/cue-training?from=sleep')
          return
        }
        actions.startSession()
        resyncQuietly()
        void hapticTap()
        navigate('/sleep/active')
      } catch (e) {
        console.warn('[sleep] 수면 시작 실패', e)
        if (mountedRef.current) toast('수면 모드를 시작하지 못했어요. 다시 시도해 주세요.')
      } finally {
        busyRef.current = false
        if (mountedRef.current) setBusy(false)
      }
    },
    [hasAlarms, navigate],
  )

  if (activeSession) {
    return (
      <Screen
        title="수면"
        testId="sleep-screen"
        footer={
          <>
            <Button size="lg" block data-testid="sleep-open-active" onClick={() => navigate('/sleep/active')}>
              수면 모드 열기
            </Button>
            <Button variant="secondary" block data-testid="sleep-end" onClick={() => setEndDialog(true)}>
              아침 기상 · 세션 종료
            </Button>
          </>
        }
      >
        <ActiveSummary session={activeSession} now={now} />
        <EndSessionDialog open={endDialog} onClose={closeEndDialog} />
      </Screen>
    )
  }

  return (
    <Screen
      title="수면"
      testId="sleep-screen"
      footer={
        <>
          {plan.cueEnabled ? (
            <Button
              variant="secondary"
              block
              icon={<IconSound />}
              disabled={busy}
              data-testid="sleep-train-start"
              onClick={() => void startSleep('train', false)}
            >
              신호 훈련 후 시작
            </Button>
          ) : null}
          <Button
            size="lg"
            block
            icon={<IconMoon />}
            disabled={busy}
            data-testid="sleep-start"
            onClick={() => void startSleep('sleep', false)}
          >
            지금 수면 시작
          </Button>
        </>
      }
    >
      <p className="muted small">
        오늘 밤 계획을 정하고 잠자리에 들기 직전에 시작해 주세요. 바꾼 내용은 바로 저장돼요.
      </p>
      <PlanEditor plan={plan} now={now} onPreviewCue={previewCue} />
      <ConfirmDialog
        open={permissionDialog !== null}
        title="알림이 허용되지 않았어요"
        message="알림 권한이 없으면 WBTB 알람과 소리 신호가 울리지 않아요. 휴대폰 설정에서 루시드의 알림을 허용한 뒤 다시 시작하거나, 알람 없이 꿈 일기만 기록하며 잘 수 있어요."
        confirmLabel="그래도 시작"
        onCancel={closePermissionDialog}
        onConfirm={() => {
          const intent = permissionDialog
          setPermissionDialog(null)
          if (intent !== null) void startSleep(intent, true)
        }}
      />
    </Screen>
  )
}
