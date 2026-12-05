/**
 * 소리 신호 훈련 (잠들기 전 TLR 훈련, Konkoly 외 2024 의 절차를 따름).
 * 신호 소리를 "지금 깨어 있는지 알아차리는 마음가짐"과 짝지어 두면,
 * 같은 소리가 새벽 REM 구간에 조용히 울릴 때 꿈속에서 그 마음가짐을 떠올리기 쉬워집니다.
 * 밤에 울리는 신호는 수면 세션의 알림이 맡고(sync.ts), 이 화면은 훈련과 세션 시작만 합니다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconBell, IconPlay, IconSound } from '../../components/icons'
import { Badge, Button, Card, ProgressBar, Screen, Segmented, ToggleRow, toast, useNow } from '../../components/ui'
import { playCue, stopAllSounds } from '../../lib/audio'
import { formatClock } from '../../lib/dates'
import { getNotificationPermission, requestNotificationPermission, sendTestNotification } from '../../lib/notifications'
import { actions, getState, useStore } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { CUE_VOLUME_LABEL, type CueVolume } from '../../lib/types'
import { CompletionView, VoiceHint, VoiceToggle } from './parts'
import { useArmed, useClose, useKeepAwake, usePracticeFrom } from './shared'
import {
  CUE_GUIDE_LINES,
  CUE_PAUSE_TEXT,
  buildCueTimeline,
  cueMomentAt,
  type CueMode,
  type CueTimeline,
} from './timelines'
import { useVoiceGuide, type VoiceGuide } from './useVoiceGuide'
import { CUE_GUARD_MS, VOICE_FRESH_MS, cueVoiceAt } from './voiceScript'
import './practice.css'

type View = 'intro' | 'run' | 'done'

const VOLUMES: readonly CueVolume[] = ['soft', 'medium', 'loud']
const VOLUME_OPTIONS: ReadonlyArray<{ value: CueVolume; label: string }> = VOLUMES.map((v) => ({
  value: v,
  label: CUE_VOLUME_LABEL[v],
}))

const MODE_OPTIONS: ReadonlyArray<{ value: CueMode; label: string }> = [
  { value: 'full', label: '전체 훈련 (약 20분)' },
  { value: 'short', label: '짧은 훈련 (약 6분)' },
]

/** 신호가 울린 직후 "신호" 표시를 보여 주는 시간 */
const CUE_FLAG_MS = 3_000

/** 알림 권한을 확인하고, 없으면 요청합니다. 방금 허용받았다면 밀려 있던 알림 예약을 다시 맞춥니다. */
async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const before = await getNotificationPermission()
    if (before === 'granted') return true
    const after = await requestNotificationPermission()
    if (after !== 'granted') return false
    void resyncAll()
    return true
  } catch {
    return false
  }
}

/* ------------------------------ 진행 화면 ------------------------------ */

function CueRun({
  timeline,
  volume,
  voice,
  startSessionWhenUnguided,
  onSessionSkipped,
  onFinished,
  onStop,
}: {
  timeline: CueTimeline
  volume: CueVolume
  voice: VoiceGuide
  startSessionWhenUnguided: boolean
  /** 시작하려던 수면 세션을 시작하지 않고 넘어갔을 때 */
  onSessionSkipped: () => void
  onFinished: (durationSec: number) => void
  onStop: () => void
}) {
  const now = useNow(250)
  const [startedAt] = useState(() => Date.now())
  /** 이미 울린 마지막 신호 번호 */
  const cueFiredRef = useRef(-1)
  const sessionCheckedRef = useRef(false)
  const finishedRef = useRef(false)
  const stopCueRef = useRef<(() => void) | null>(null)
  /** 실제로 신호를 울린 시각 (목소리가 신호와 겹치지 않게 하는 데 씁니다) */
  const cuePlayedAtRef = useRef(0)
  /** 이미 읽었거나, 늦어서 건너뛴 마지막 안내 문장 */
  const spokenRef = useRef<string | null>(null)
  const armed = useArmed('run', 400)
  useKeepAwake(true)

  const elapsed = Math.max(0, now - startedAt)
  const moment = cueMomentAt(timeline, elapsed)
  const { finished, guided, lastCueIndex } = moment

  // 화면을 떠나면 울리던 신호를 멈춥니다. (개발 모드의 이펙트 재실행에서도 첫 신호가 한 번만 들리도록 되돌려 둡니다)
  useEffect(() => {
    return () => {
      stopCueRef.current?.()
      stopCueRef.current = null
      cueFiredRef.current = -1
      spokenRef.current = null
    }
  }, [])

  // 신호는 번호마다 정확히 한 번. 앱이 백그라운드에 있는 동안 놓친 신호는 다시 울리지 않고 가장 최근 것만 울립니다.
  useEffect(() => {
    if (finished) return
    if (lastCueIndex < 0 || lastCueIndex <= cueFiredRef.current) return
    cueFiredRef.current = lastCueIndex
    // 신호는 꿈속에서 다시 듣게 될 소리예요. 어떤 경우에도 목소리가 신호를 덮지 않게, 말하던 것을 먼저 끊습니다.
    voice.stop()
    cuePlayedAtRef.current = Date.now()
    stopCueRef.current?.()
    stopCueRef.current = playCue(volume)
  }, [lastCueIndex, finished, volume, voice])

  // 안내 문장은 문장마다 한 번만, 제때일 때만 읽습니다. 앱을 떠났다가 돌아와 이미 늦은 문장이나,
  // 방금 신호가 울린 직후의 문장은 건너뜁니다. (신호만 울리는 구간에서는 첫 문장 말고는 아무 말도 하지 않아요)
  useEffect(() => {
    if (finished) return
    const next = cueVoiceAt(timeline, elapsed)
    if (next === null || next.key === spokenRef.current) return
    spokenRef.current = next.key
    if (elapsed - next.startMs > VOICE_FRESH_MS) return
    if (Date.now() - cuePlayedAtRef.current < CUE_GUARD_MS) return
    void voice.say(next.text)
  }, [timeline, elapsed, finished, voice])

  // 신호만 울리는 구간이 시작되면 (원할 때만) 오늘 밤 수면 세션을 시작합니다. 알람 예약은 sync.ts 가 맡아요.
  useEffect(() => {
    if (guided || sessionCheckedRef.current) return
    sessionCheckedRef.current = true
    if (!startSessionWhenUnguided || getState().activeSession) return
    // 앱을 떠나 있다가 훈련이 다 끝난 뒤에야 돌아왔다면(예: 다음 날 아침), 그제야 수면 세션을 시작하면
    // 알람이 엉뚱한 시각에 잡힙니다. 이럴 때는 시작하지 않고 완료 화면에서 알려 줍니다.
    if (finished) {
      onSessionSkipped()
      return
    }
    actions.startSession()
  }, [guided, finished, startSessionWhenUnguided, onSessionSkipped])

  useEffect(() => {
    if (!finished || finishedRef.current) return
    finishedRef.current = true
    onFinished(Math.round(timeline.totalMs / 1000))
  }, [finished, onFinished, timeline])

  if (!guided) {
    return (
      <Screen
        noTabBar
        testId="cue-screen"
        className="practice-dim"
        footer={
          <Button
            block
            variant="ghost"
            className="practice-hold"
            disabled={!armed}
            onClick={onStop}
            data-testid="cue-stop"
          >
            그만하기
          </Button>
        }
      >
        <div className="fill-center faint" style={{ background: '#000' }} data-testid="cue-dim">
          <p className="practice-dim-text">
            이제 눈을 감으세요. 신호가 들릴 때마다 같은 연습을 하세요. 그대로 잠들어도 괜찮아요.
          </p>
          <p className="practice-dim-text small" data-testid="cue-remaining">
            남은 신호 {moment.cuesRemaining}번
          </p>
        </div>
      </Screen>
    )
  }

  const line =
    moment.lineIndex !== null && moment.lineIndex < CUE_GUIDE_LINES.length
      ? CUE_GUIDE_LINES[moment.lineIndex]
      : CUE_PAUSE_TEXT
  const ringing = moment.sinceCueMs !== null && moment.sinceCueMs < CUE_FLAG_MS
  const remainingSec = Math.ceil((timeline.totalMs - elapsed) / 1000)

  return (
    <Screen
      title="소리 신호 훈련"
      // 진행 중에 뒤로 가면 훈련을 멈추고 처음 화면으로 돌아갑니다.
      back={onStop}
      noTabBar
      testId="cue-screen"
      footer={
        <Button
          block
          variant="secondary"
          className="practice-hold"
          disabled={!armed}
          onClick={onStop}
          data-testid="cue-stop"
        >
          그만하기
        </Button>
      }
    >
      <div className="fill-center" data-testid="cue-guided">
        <Badge>
          안내 {moment.block + 1} / {timeline.guidedBlocks}
        </Badge>
        <span className={ringing ? 'practice-cue-flag' : 'practice-cue-flag practice-quiet'} aria-hidden={!ringing}>
          <IconSound />
          신호가 울렸어요
        </span>
        <div aria-live="polite">
          <p
            key={`${moment.block}-${moment.lineIndex ?? 'pause'}`}
            className={moment.lineIndex === null ? 'practice-guide-line muted fade-in' : 'practice-guide-line fade-in'}
            data-testid="cue-line"
          >
            {line}
          </p>
        </div>
        <div className="practice-wide stack-sm">
          <ProgressBar value={timeline.totalMs > 0 ? elapsed / timeline.totalMs : 1} label="훈련 진행" />
          <p className="tiny faint center">남은 시간 {formatClock(remainingSec)}</p>
        </div>
        {startSessionWhenUnguided ? (
          <p className="tiny faint">안내가 끝나고 신호만 울리기 시작하면 수면 세션이 시작돼요.</p>
        ) : null}
        {voice.state === 'failed' ? <VoiceHint voice={voice} center /> : null}
      </div>
    </Screen>
  )
}

/* ------------------------------ 화면 ------------------------------ */

export function CueTrainingScreen() {
  const { settings, activeSession } = useStore()
  const from = usePracticeFrom()
  const navigate = useNavigate()
  const close = useClose()
  const [view, setView] = useState<View>('intro')
  const [mode, setMode] = useState<CueMode>(() =>
    getState().practice.some((p) => p.type === 'cue-training') ? 'short' : 'full',
  )
  const [autoSession, setAutoSession] = useState(from === 'sleep')
  const [timeline, setTimeline] = useState<CueTimeline | null>(null)
  const [runKey, setRunKey] = useState(0)
  const [sessionSkipped, setSessionSkipped] = useState(false)
  /** 진행 중에 그만둔 횟수 */
  const [stops, setStops] = useState(0)
  // 그만하기 자리에 훈련 시작 버튼이 다시 나타나므로, 연달아 눌러도 곧바로 다시 시작되지 않게 잠깐 잠가 둡니다.
  const restartArmed = useArmed(stops)
  const canStart = stops === 0 || restartArmed
  const previewStopRef = useRef<(() => void) | null>(null)
  const mountedRef = useRef(true)
  const voice = useVoiceGuide()
  /** 알림 권한을 확인하는 동안 버튼이 다시 눌리지 않게 합니다 */
  const busyRef = useRef(false)
  const loggedRef = useRef(false)

  // 수면 세션이 이미 시작됐다면 오늘 밤 실제로 울릴 크기(세션에 복사된 계획)를 기준으로 삼습니다.
  const volume = activeSession ? activeSession.plan.cueVolume : settings.plan.cueVolume
  const hasSession = activeSession !== null

  const changeVolume = (next: CueVolume): void => {
    actions.updatePlan({ cueVolume: next })
    // 훈련에서 들은 소리와 밤에 울리는 소리가 같아야 하므로, 진행 중인 세션의 신호 크기도 함께 맞춥니다.
    // (알림은 sync.ts 가 알아서 다시 예약해요)
    const session = getState().activeSession
    if (session && session.plan.cueVolume !== next) {
      actions.updateActiveSession({ plan: { ...session.plan, cueVolume: next } })
    }
  }

  // 화면을 떠날 때 울리던 소리를 모두 멈춥니다.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopAllSounds()
    }
  }, [])

  const preview = (): void => {
    previewStopRef.current?.()
    previewStopRef.current = playCue(volume)
  }

  const sendTest = async (): Promise<void> => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      if (!(await ensureNotificationPermission())) {
        toast('알림이 허용되지 않았어요. 휴대폰 설정에서 알림을 허용해 주세요.')
        return
      }
      const st = getState()
      const ok = await sendTestNotification('cue', st.activeSession?.plan.cueVolume ?? st.settings.plan.cueVolume)
      toast(ok ? '5초 뒤에 알림이 울려요' : '알림을 예약하지 못했어요. 잠시 뒤에 다시 시도해 주세요.')
    } catch {
      toast('알림을 보내지 못했어요. 잠시 뒤에 다시 시도해 주세요.')
    } finally {
      busyRef.current = false
    }
  }

  const beginRun = (): void => {
    previewStopRef.current?.()
    previewStopRef.current = null
    loggedRef.current = false
    setSessionSkipped(false)
    setTimeline(buildCueTimeline(mode))
    setRunKey((k) => k + 1)
    setView('run')
  }

  const start = (): void => {
    if (busyRef.current) return
    if (!autoSession || hasSession) {
      beginRun()
      return
    }
    // 훈련 중에 수면 세션을 시작할 거라면, 밤 알람이 울릴 수 있는지 먼저 확인합니다.
    busyRef.current = true
    void ensureNotificationPermission()
      .then((granted) => {
        if (!granted) toast('알림이 꺼져 있어 오늘 밤 알람과 신호가 울리지 않아요. 휴대폰 설정에서 알림을 허용해 주세요.')
      })
      .finally(() => {
        busyRef.current = false
        if (mountedRef.current) beginRun()
      })
  }

  const handleFinished = useCallback(
    (durationSec: number) => {
      if (loggedRef.current) return
      loggedRef.current = true
      voice.stop()
      actions.logPractice('cue-training', durationSec)
      if (getState().activeSession) {
        actions.addSessionTechnique('cue')
        navigate('/sleep/active', { replace: true })
      } else {
        setView('done')
      }
    },
    [navigate, voice],
  )

  const handleStop = useCallback(() => {
    voice.stop()
    setStops((n) => n + 1)
    setView('intro')
  }, [voice])
  const handleSessionSkipped = useCallback(() => setSessionSkipped(true), [])

  if (view === 'run' && timeline) {
    return (
      <CueRun
        key={runKey}
        timeline={timeline}
        volume={volume}
        voice={voice}
        startSessionWhenUnguided={autoSession && !hasSession}
        onSessionSkipped={handleSessionSkipped}
        onFinished={handleFinished}
        onStop={handleStop}
      />
    )
  }

  if (view === 'done') {
    return (
      <Screen
        title="소리 신호 훈련"
        back
        noTabBar
        testId="cue-screen"
        footer={
          <>
            <Button block size="lg" onClick={close} data-testid="cue-done">
              닫기
            </Button>
            <Button block variant="secondary" onClick={() => navigate('/sleep', { replace: true })} data-testid="cue-plan">
              수면 계획 보기
            </Button>
          </>
        }
      >
        <CompletionView
          testId="cue-complete"
          title="훈련을 마쳤어요"
          description="이제 이 소리는 ‘지금 꿈인지 알아차리자’는 신호예요."
        >
          <Card className="practice-wide">
            <p className="small">
              수면 계획에서 소리 신호를 켜 두면, 꿈을 많이 꾸는 새벽 시간에 방금 들은 것과 같은 소리가 조용히 울려요.
              꿈속에서 그 소리가 들리면 방금 연습한 것처럼 알아차려 보세요.
            </p>
            <p className="small muted" data-testid="cue-plan-status">
              {settings.plan.cueEnabled
                ? '지금 수면 계획의 소리 신호는 켜져 있어요.'
                : '지금 수면 계획의 소리 신호는 꺼져 있어요. 수면 계획에서 켤 수 있어요.'}
            </p>
            {sessionSkipped ? (
              <p className="small gold" data-testid="cue-session-skipped">
                앱을 떠나 있는 동안 훈련 시간이 지나서 수면 세션은 시작하지 않았어요. 수면 탭에서 시작할 수 있어요.
              </p>
            ) : null}
          </Card>
        </CompletionView>
      </Screen>
    )
  }

  return (
    <Screen
      title="소리 신호 훈련"
      back
      right={voice.usable ? <VoiceToggle voice={voice} /> : undefined}
      noTabBar
      testId="cue-screen"
      footer={
        <Button
          block
          size="lg"
          className="practice-hold"
          disabled={!canStart}
          icon={<IconPlay />}
          onClick={start}
          data-testid="cue-start"
        >
          훈련 시작
        </Button>
      }
    >
      <ul className="bullets">
        <li>신호 소리와 ‘지금 깨어 있는지 살펴보는 마음가짐’을 짝지어 두는 훈련이에요.</li>
        <li>잠들기 직전에 신호를 들으면서 생각과 몸, 호흡을 알아차리는 연습을 해요.</li>
        <li>같은 소리가 새벽에 조용히 울리면, 꿈속에서 그 마음가짐을 떠올리는 데 도움이 돼요.</li>
      </ul>

      <Card testId="cue-volume" className="practice-touch">
        <div className="field">
          <span className="field-label">신호 크기</span>
          <Segmented
            value={volume}
            onChange={changeVolume}
            options={VOLUME_OPTIONS}
            label="신호 크기"
          />
          <span className="hint">
            또렷이 들리지만 잠을 깨우지는 않을 크기로 고르세요. 실제 크기는 휴대폰의 알람 음량을 따라가요.
          </span>
        </div>
        <div className="stack-sm">
          <Button variant="secondary" icon={<IconSound />} onClick={preview} data-testid="cue-play">
            신호 들어보기
          </Button>
          <Button variant="ghost" icon={<IconBell />} onClick={() => void sendTest()} data-testid="cue-test-notification">
            실제 알림으로 들어보기
          </Button>
          <span className="tiny faint center">
            지금 들어보는 소리와 훈련 중의 신호는 미디어 음량을 따라가요.
          </span>
        </div>
      </Card>

      <Card testId="cue-mode" className="practice-touch">
        <div className="field">
          <span className="field-label">훈련 길이</span>
          <Segmented value={mode} onChange={setMode} options={MODE_OPTIONS} label="훈련 길이" />
          <span className="hint">
            {mode === 'full'
              ? '안내와 함께 신호를 네 번 연습한 뒤, 신호만 들으며 이어 가요. 처음이라면 전체 훈련을 권해요.'
              : '안내와 함께 한 번 연습한 뒤, 신호만 들으며 짧게 이어 가요.'}
          </span>
        </div>
      </Card>

      {hasSession ? (
        <Card tight testId="cue-session-note">
          <p className="small muted">수면 세션이 진행 중이에요. 훈련이 끝나면 수면 화면으로 돌아가요.</p>
        </Card>
      ) : (
        <Card>
          <ToggleRow
            title="훈련 중에 수면 세션 시작"
            description="신호만 울리는 구간이 시작되면 오늘 밤 알람을 예약해요. 그대로 잠들어도 돼요."
            checked={autoSession}
            onChange={setAutoSession}
            testId="cue-session-toggle"
          />
        </Card>
      )}

      <p className="tiny faint center">편하게 누워서, 소리가 잘 들리는 곳에 휴대폰을 두고 시작하세요.</p>
      {voice.active ? (
        <p className="tiny faint center" data-testid="cue-voice-note">
          안내 문장은 음성으로도 읽어 드려요. 신호만 울리는 구간에서는 시작할 때 한 번만 말해요.
        </p>
      ) : null}
      <VoiceHint voice={voice} center />
    </Screen>
  )
}
