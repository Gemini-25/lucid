/**
 * SSILD (감각 유도법): 눈을 감고 시각 → 청각 → 촉각 순서로 주의를 옮기는 주기를 반복합니다.
 * 진행은 시작 시각과 멈춰 있던 시간만으로 계산하므로 앱이 잠깐 백그라운드에 있었어도 어긋나지 않아요.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCheck, IconMoon, IconPause, IconPlay } from '../../components/icons'
import { Badge, Button, Card, ProgressRing, Screen, Segmented, useNow } from '../../components/ui'
import { playSound, playTicks, stopAllSounds } from '../../lib/audio'
import { formatClock } from '../../lib/dates'
import { hapticBuzz, hapticSuccess } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { CompletionView, NightDoneFooter, VoiceHint, VoiceToggle } from './parts'
import { leaveNightPractice, recordNightPractice, useArmed, useIdle, useKeepAwake, usePracticeFrom } from './shared'
import {
  SENSE_HINT,
  SENSE_LABEL,
  SSILD_QUICK_CYCLES,
  SSILD_QUICK_SECONDS,
  buildSsildTimeline,
  ssildPhaseIndexAt,
  type SsildTimeline,
} from './timelines'
import { useVoiceGuide, type VoiceGuide } from './useVoiceGuide'
import { BELL_CLEAR_MS, SSILD_FINISH_VOICE, ssildVoiceAt } from './voiceScript'
import './practice.css'

type View = 'intro' | 'run' | 'finish' | 'done'
type CycleOption = '4' | '5' | '6'
type SecondsOption = '20' | '30'

const CYCLE_OPTIONS: ReadonlyArray<{ value: CycleOption; label: string }> = [
  { value: '4', label: '4회' },
  { value: '5', label: '5회' },
  { value: '6', label: '6회' },
]
const SECONDS_OPTIONS: ReadonlyArray<{ value: SecondsOption; label: string }> = [
  { value: '20', label: '20초' },
  { value: '30', label: '30초' },
]

/** 끝난 시각에서 이만큼 넘게 지나서야 알아차렸다면(앱을 떠났다가 돌아온 경우) 종소리를 울리지 않습니다 */
const LATE_FINISH_MS = 60_000
/** 일시정지한 채 이만큼 지나면 화면이 꺼져도 되게 둡니다 */
const PAUSE_IDLE_MS = 5 * 60_000

/* ------------------------------ 진행 화면 ------------------------------ */

function SsildRun({
  timeline,
  voice,
  onFinished,
  onStop,
}: {
  timeline: SsildTimeline
  voice: VoiceGuide
  /** onTime: 제시간에 끝났는지 (앱을 떠났다가 한참 뒤에 돌아와서 끝난 것을 알게 됐다면 false) */
  onFinished: (onTime: boolean) => void
  onStop: () => void
}) {
  const now = useNow(250)
  const [startedAt] = useState(() => Date.now())
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [pausedMs, setPausedMs] = useState(0)
  /** 다시 시작한 시각. useNow 값이 조금 늦게 따라와도 시간이 거꾸로 가지 않게 합니다. */
  const [anchor, setAnchor] = useState(startedAt)
  /** 신호를 이미 울린 마지막 단계 번호 */
  const firedRef = useRef(-1)
  const finishedRef = useRef(false)
  const stopTicksRef = useRef<(() => void) | null>(null)
  const armed = useArmed('run', 400)

  const paused = pausedAt !== null
  // 일시정지한 채로 잠들어도 화면이 밤새 켜져 있지 않게 합니다.
  const pausedLong = useIdle(pausedAt ?? 'running', PAUSE_IDLE_MS)
  useKeepAwake(!(paused && pausedLong))

  const clock = pausedAt ?? Math.max(now, anchor)
  const rawElapsed = Math.max(0, clock - startedAt - pausedMs)
  const elapsed = Math.min(timeline.totalMs, rawElapsed)
  const finished = elapsed >= timeline.totalMs
  const onTime = rawElapsed - timeline.totalMs <= LATE_FINISH_MS
  const index = ssildPhaseIndexAt(timeline, elapsed)
  const phase = index < timeline.phases.length ? timeline.phases[index] : undefined

  // 화면을 떠나면 남은 틱 소리를 멈춥니다. (개발 모드의 이펙트 재실행에서도 신호가 한 번만 울리도록 되돌려 둡니다)
  useEffect(() => {
    return () => {
      stopTicksRef.current?.()
      stopTicksRef.current = null
      firedRef.current = -1
    }
  }, [])

  // 단계가 바뀔 때마다 한 번씩: 틱 소리(시각 1, 청각 2, 촉각 3) + 짧은 진동
  // 음성 안내를 쓰는 동안에는 틱 대신 감각 이름을 말하고(둘을 함께 내지 않아요), 말하지 못했으면 그 자리에서 틱으로 돌아갑니다.
  useEffect(() => {
    if (finished || paused || !phase) return
    if (index <= firedRef.current) return
    firedRef.current = index
    stopTicksRef.current?.()
    stopTicksRef.current = null
    const ticks = (): void => {
      // 그사이 다음 단계로 넘어갔거나 화면을 떠났다면 울리지 않습니다.
      if (firedRef.current === index) stopTicksRef.current = playTicks(phase.ticks)
    }
    if (!voice.active) ticks()
    void hapticBuzz(120)
    if (!voice.active) return
    const text = ssildVoiceAt(phase, elapsed)
    if (text === null) return
    void voice.say(text).then((result) => {
      if (result === 'failed') ticks()
    })
  }, [index, phase, finished, paused, elapsed, voice])

  useEffect(() => {
    if (!finished || finishedRef.current) return
    finishedRef.current = true
    stopTicksRef.current?.()
    stopTicksRef.current = null
    onFinished(onTime)
  }, [finished, onTime, onFinished])

  const togglePause = (): void => {
    const t = Date.now()
    if (pausedAt === null) {
      voice.stop()
      setPausedAt(t)
      return
    }
    setPausedMs((ms) => ms + Math.max(0, t - pausedAt))
    setPausedAt(null)
    setAnchor(t)
    // 다시 눈을 감았을 때 어느 감각인지 알 수 있게 한 번 더 알려 줍니다. (아직 알리지 않은 단계는 위의 이펙트가 알려요)
    if (phase && index <= firedRef.current) void voice.say(SENSE_LABEL[phase.sense])
  }

  const remainingSec = Math.ceil((timeline.totalMs - elapsed) / 1000)
  const cycleLabel = phase
    ? `${phase.kind === 'quick' ? '빠른 주기' : '느린 주기'} ${phase.cycle}/${phase.cycleCount}`
    : '마무리'

  return (
    <Screen
      title="SSILD"
      // 진행 중에 뒤로 가면 세션을 멈추고 처음 화면으로 돌아갑니다.
      back={onStop}
      noTabBar
      testId="ssild-screen"
      footer={
        <div className="practice-footer-row">
          <Button
            variant="secondary"
            size="lg"
            className="practice-hold"
            disabled={!armed}
            onClick={onStop}
            data-testid="ssild-stop"
          >
            그만하기
          </Button>
          <Button
            size="lg"
            className="practice-footer-main practice-hold"
            disabled={!armed}
            icon={paused ? <IconPlay /> : <IconPause />}
            onClick={togglePause}
            data-testid="ssild-pause"
          >
            {paused ? '계속' : '일시정지'}
          </Button>
        </div>
      }
    >
      <div className="fill-center" data-testid="ssild-run">
        <Badge variant={phase?.kind === 'slow' ? 'gold' : 'primary'}>
          <span data-testid="ssild-cycle">{cycleLabel}</span>
        </Badge>
        <ProgressRing progress={timeline.totalMs > 0 ? elapsed / timeline.totalMs : 1} size={240}>
          <div className="practice-sense" data-testid="ssild-phase">
            {phase ? SENSE_LABEL[phase.sense] : '끝'}
          </div>
          <div className="small muted" data-testid="ssild-remaining">
            남은 시간 {formatClock(remainingSec)}
          </div>
        </ProgressRing>
        <p className="muted practice-run-hint">{phase ? SENSE_HINT[phase.sense] : ''}</p>
        <p className="small gold" aria-live="polite">
          {paused
            ? '잠시 멈췄어요. 준비되면 계속을 눌러 주세요.'
            : voice.state === 'failed'
              ? '음성이 나오지 않아 소리와 진동으로 안내하고 있어요.'
              : ' '}
        </p>
      </div>
    </Screen>
  )
}

/* ------------------------------ 화면 ------------------------------ */

export function SsildScreen() {
  const { activeSession } = useStore()
  const from = usePracticeFrom()
  const navigate = useNavigate()
  const [cycles, setCycles] = useState<CycleOption>('4')
  const [seconds, setSeconds] = useState<SecondsOption>('20')
  const [view, setView] = useState<View>('intro')
  const [timeline, setTimeline] = useState<SsildTimeline | null>(null)
  const [runKey, setRunKey] = useState(0)
  /** 진행 중에 그만둔 횟수 */
  const [stops, setStops] = useState(0)
  const loggedRef = useRef(false)
  /** 주기가 제시간에 끝나서, 완료를 누르기 전에 이미 기록을 남겼는지 */
  const [autoRecorded, setAutoRecorded] = useState(false)
  const voice = useVoiceGuide()
  /** 마무리 문장을 읽고 있거나 읽으려고 기다리는 중인지 */
  const [finishVoice, setFinishVoice] = useState(false)
  // 진행 화면이 화면 꺼짐 방지를 놓은 뒤에도, 마무리 문장을 다 읽을 때까지는 화면이 꺼져서 말이 끊기지 않게 합니다.
  useKeepAwake(view === 'finish' && finishVoice)
  // 그만하기 자리에 시작 버튼이 다시 나타나므로, 연달아 눌러도 곧바로 다시 시작되지 않게 잠깐 잠가 둡니다.
  const restartArmed = useArmed(stops)
  const canStart = stops === 0 || restartArmed

  // 화면을 떠날 때 울리던 소리를 모두 멈춥니다.
  useEffect(() => {
    return () => stopAllSounds()
  }, [])

  const preview = useMemo(() => buildSsildTimeline(Number(cycles), Number(seconds)), [cycles, seconds])

  const start = (): void => {
    loggedRef.current = false
    setAutoRecorded(false)
    setTimeline(preview)
    setRunKey((k) => k + 1)
    setView('run')
  }

  const handleFinished = useCallback(
    (onTime: boolean) => {
      voice.stop()
      // 앱을 떠났다가 한참 뒤(예: 다음 날 아침)에 돌아왔을 때 뒤늦게 종이 울리지 않게 합니다.
      if (onTime) {
        playSound('bell')
        void hapticBuzz(400)
        // 눈을 뜨지 않고 그대로 잠들 수 있게, 종소리가 끝난 뒤에 화면의 마무리 문장을 읽어 줍니다.
        // say() 는 언제나 끝나므로(다 읽음·실패·감시 타이머·끊김) 화면 꺼짐 방지가 켜진 채로 남지 않아요.
        if (voice.active) {
          setFinishVoice(true)
          void voice.say(SSILD_FINISH_VOICE, { delayMs: BELL_CLEAR_MS }).finally(() => setFinishVoice(false))
        }
        // 안내대로 완료를 누르지 않고 그대로 잠들어도 기록이 남고, 다시 잠든 것으로 처리되게 합니다.
        if (!loggedRef.current && timeline) {
          loggedRef.current = true
          recordNightPractice('ssild', Math.round(timeline.totalMs / 1000), from)
          setAutoRecorded(true)
        }
      }
      setView('finish')
    },
    [timeline, from, voice],
  )

  const handleStop = useCallback(() => {
    voice.stop()
    setStops((n) => n + 1)
    setView('intro')
  }, [voice])

  const complete = (): void => {
    if (!timeline) return
    if (!loggedRef.current) {
      // 제시간에 끝나지 않아(앱을 떠났다가 돌아온 경우) 아직 기록하지 않았다면 지금 기록합니다.
      loggedRef.current = true
      recordNightPractice('ssild', Math.round(timeline.totalMs / 1000), from)
    }
    voice.stop()
    void hapticSuccess()
    if (leaveNightPractice(from, navigate) === 'stay') setView('done')
  }

  if (view === 'run' && timeline) {
    return <SsildRun key={runKey} timeline={timeline} voice={voice} onFinished={handleFinished} onStop={handleStop} />
  }

  if (view === 'finish' && timeline) {
    return (
      <Screen
        title="SSILD"
        back
        noTabBar
        testId="ssild-screen"
        footer={
          <Button
            block
            size="lg"
            variant="gold"
            icon={<IconCheck />}
            onClick={complete}
            data-testid="ssild-done"
          >
            완료
          </Button>
        }
      >
        <div className="fill-center fade-in" data-testid="ssild-finish">
          <div className="practice-hero-mark practice-gold" aria-hidden="true">
            <IconMoon />
          </div>
          <h2 className="display">주기를 모두 마쳤어요</h2>
          <p className="muted">이제 가장 편한 자세로 돌아누워 그대로 잠드세요. 더는 아무것도 하지 않아도 돼요.</p>
          {autoRecorded ? (
            <p className="tiny faint" data-testid="ssild-recorded">
              훈련은 이미 기록했어요. 화면은 그대로 두어도 괜찮아요.
            </p>
          ) : null}
          {from === 'wbtb' && activeSession ? (
            <p className="tiny faint">완료를 누르면 수면 화면으로 돌아가요.</p>
          ) : null}
        </div>
      </Screen>
    )
  }

  if (view === 'done') {
    return (
      <Screen
        title="SSILD"
        back
        noTabBar
        testId="ssild-screen"
        footer={<NightDoneFooter from={from} hasSession={activeSession !== null} backTestId="ssild-back" />}
      >
        <CompletionView
          testId="ssild-complete"
          title="SSILD를 마쳤어요"
          description="이제 아무것도 하지 않아도 돼요. 편안히 잠들어 보세요."
        />
      </Screen>
    )
  }

  const minutes = Math.max(1, Math.round(preview.totalMs / 60_000))

  return (
    <Screen
      title="SSILD"
      back
      right={voice.usable ? <VoiceToggle voice={voice} /> : undefined}
      noTabBar
      testId="ssild-screen"
      footer={
        <Button
          block
          size="lg"
          className="practice-hold"
          disabled={!canStart}
          icon={<IconPlay />}
          onClick={start}
          data-testid="ssild-start"
        >
          시작
        </Button>
      }
    >
      <div className="stack">
        <p>
          눈을 감고 누운 채로 <strong>시각 → 청각 → 촉각</strong> 순서로 주의를 옮겨 가는 연습이에요.
        </p>
        <p className="muted">
          무언가를 보거나 들으려고 애쓰지 않아요. 힘을 빼고, 느껴지는 것을 그저 지켜보기만 하면 돼요.
        </p>
        <p className="small muted">
          {from === 'wbtb'
            ? '밤중에 잠깐 깬 지금이 SSILD를 하기에 잘 맞는 때예요.'
            : '밤중에 잠깐 깼다가(WBTB) 다시 잠들기 전에 하면 가장 잘 맞아요.'}
        </p>
      </div>

      <Card>
        <ol className="steps">
          <li>
            빠른 주기 {SSILD_QUICK_CYCLES}번 — 감각마다 {SSILD_QUICK_SECONDS}초씩 가볍게 훑어요.
          </li>
          <li>
            느린 주기 {cycles}번 — 감각마다 {seconds}초씩 천천히 머물러요.
          </li>
          <li>끝나면 가장 편한 자세로 돌아누워 그대로 잠들어요.</li>
        </ol>
      </Card>

      <Card testId="ssild-settings" className="practice-touch">
        <div className="field">
          <span className="field-label">느린 주기 횟수</span>
          <Segmented value={cycles} onChange={setCycles} options={CYCLE_OPTIONS} label="느린 주기 횟수" />
        </div>
        <div className="field">
          <span className="field-label">감각당 시간</span>
          <Segmented value={seconds} onChange={setSeconds} options={SECONDS_OPTIONS} label="감각당 시간" />
        </div>
        <div className="row-between small">
          <span className="muted">전체 시간</span>
          <span className="h3" data-testid="ssild-total">
            약 {minutes}분
          </span>
        </div>
      </Card>

      <Card variant="gold" tight>
        {voice.active ? (
          <p className="small" data-testid="ssild-voice-note">
            눈을 감고 있어도 알 수 있게 음성과 진동으로 알려 드려요. 감각이 바뀔 때마다 ‘시각’, ‘청각’, ‘촉각’ 하고 말해
            주고, 느린 주기의 첫 바퀴에서는 짧은 안내도 함께 읽어요. 음성이 나오지 않을 때는 틱으로 알려요(1번 시각, 2번
            청각, 3번 촉각). 모두 끝나면 종소리가 울려요.
          </p>
        ) : (
          <p className="small">
            눈을 감고 있어도 알 수 있게 소리와 진동으로 알려 드려요. 틱 1번은 시각, 2번은 청각, 3번은 촉각이에요. 모두
            끝나면 종소리가 울려요.
          </p>
        )}
        <VoiceHint voice={voice} />
        <p className="tiny muted">소리는 미디어 음량을 따라가요. 시작하기 전에 편안한 크기로 맞춰 두세요.</p>
      </Card>
    </Screen>
  )
}
