import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconAlarm, IconBell, IconBook, IconEye, IconSound } from '../../components/icons'
import { Badge, Button, Card, Screen, Stepper, ToggleRow, toast } from '../../components/ui'
import { SAFETY_NOTES, TECHNIQUES, type TechniqueId } from '../../content/techniques'
import { formatHHMM, isHHMM } from '../../lib/dates'
import { requestNotificationPermission } from '../../lib/notifications'
import { actions, useStore } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { LIMITS } from '../../lib/types'
import './onboarding.css'

type NotifPermission = Awaited<ReturnType<typeof requestNotificationPermission>>

const STEP_TITLES = ['환영', '루시드가 돕는 방법', '시작하기 전에', '알림 설정', '준비 완료'] as const
const STEP_COUNT = STEP_TITLES.length
const LAST_STEP = STEP_COUNT - 1
const SAFETY_STEP = 2
/**
 * 단계가 바뀐 직후 이 시간(ms) 동안은 '이전'과 '시작하기'가 눌리지 않습니다.
 * '다음'을 연달아 두 번 탭했을 때, 두 번째 탭이 같은 자리에 새로 나타난 버튼을 눌러
 * 첫 단계로 되돌아가거나 마지막 안내를 보기도 전에 온보딩이 끝나 버리는 일을 막습니다.
 */
const TAP_GUARD_MS = 400

/** 알림을 지금 상태에 맞게 다시 예약합니다. 실패해도 화면 이동을 막지 않습니다. */
function resyncQuietly(): void {
  try {
    void Promise.resolve(resyncAll()).catch(() => {})
  } catch {
    // 무시
  }
}

/** 가이드 내용에서 기법의 한 줄 소개를 읽습니다. 내용이 없으면 fallback */
function taglineOf(id: TechniqueId, fallback: string): string {
  const found = Array.isArray(TECHNIQUES) ? TECHNIQUES.find((t) => t && t.id === id) : undefined
  const text = typeof found?.tagline === 'string' ? found.tagline.trim() : ''
  return text || fallback
}

function safetyNotes(): string[] {
  if (!Array.isArray(SAFETY_NOTES)) return []
  return SAFETY_NOTES.filter((note): note is string => typeof note === 'string' && note.trim().length > 0)
}

/* ------------------------------ 단계별 내용 ------------------------------ */

function StepWelcome() {
  return (
    <div className="fill-center">
      <div className="onboarding-moon" aria-hidden="true">
        🌙
      </div>
      <div className="stack-sm">
        <h1 className="display">루시드</h1>
        <p className="h2 gold">꿈속에서 깨어나는 연습</p>
      </div>
      <div className="stack-sm muted">
        <p>자각몽(루시드 드림)은 꿈을 꾸는 도중에 &lsquo;지금 꿈을 꾸고 있구나&rsquo; 하고 알아차리는 꿈이에요.</p>
        <p>루시드는 꿈 일기와 짧은 훈련으로 그 순간을 더 자주 만날 수 있게 도와드려요.</p>
      </div>
    </div>
  )
}

function HowRow({ icon, title, lines }: { icon: ReactNode; title: string; lines: string[] }) {
  return (
    <li className="list-item">
      <span className="list-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="grow onboarding-row-text">
        <span className="h3">{title}</span>
        {lines.map((line, i) => (
          <span key={i} className="small muted">
            {line}
          </span>
        ))}
      </span>
    </li>
  )
}

function StepHow() {
  return (
    <>
      <div className="stack-sm">
        <h2 className="display">이렇게 도와드려요</h2>
        <p className="muted">네 가지 방법을 매일의 작은 습관으로 만들어 드려요.</p>
      </div>
      <ul className="list onboarding-list" data-testid="onboarding-how-list">
        <HowRow
          icon={<IconBook />}
          title="꿈 일기"
          lines={[taglineOf('journal', '아침마다 꿈을 적으며 꿈을 기억하는 힘을 길러요')]}
        />
        <HowRow
          icon={<IconEye />}
          title="현실 확인"
          lines={[taglineOf('reality-check', '낮 동안 틈틈이 지금이 꿈인지 확인하는 습관을 들여요')]}
        />
        <HowRow
          icon={<IconAlarm />}
          title="MILD + WBTB"
          lines={[
            taglineOf('mild', '잠들기 전에 꿈을 알아차리겠다는 다짐을 되새겨요'),
            taglineOf('wbtb', '새벽에 잠깐 깼다가 다시 잠들어요'),
          ]}
        />
        <HowRow
          icon={<IconSound />}
          title="소리 신호"
          lines={[taglineOf('cue', '자는 동안 작은 소리로 꿈속의 나에게 신호를 보내요')]}
        />
      </ul>
      <p className="small gold center">연구에서 다뤄진 방법만, 근거 수준과 함께 담았어요</p>
    </>
  )
}

function StepSafety({ ack, onAck }: { ack: boolean; onAck: (next: boolean) => void }) {
  const notes = safetyNotes()
  return (
    <>
      <div className="stack-sm">
        <h2 className="display">시작하기 전에</h2>
        <p className="muted">편안하게 연습할 수 있도록 아래 안내를 먼저 읽어 주세요.</p>
      </div>
      <Card>
        {notes.length > 0 ? (
          <ul className="bullets" data-testid="onboarding-safety-list">
            {notes.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">무리하지 말고, 피곤한 날에는 푹 자는 것을 먼저 챙겨 주세요.</p>
        )}
      </Card>
      <Card variant="highlight">
        <ToggleRow
          title="안내를 확인했어요"
          description="확인하면 다음으로 넘어갈 수 있어요."
          checked={ack}
          onChange={onAck}
          testId="onboarding-ack"
        />
      </Card>
    </>
  )
}

interface ReminderProps {
  rcEnabled: boolean
  rcPerDay: number
  morningEnabled: boolean
  morningTime: string
  permission: NotifPermission | null
  requesting: boolean
  onRcEnabled: (next: boolean) => void
  onRcPerDay: (next: number) => void
  onMorningEnabled: (next: boolean) => void
  onMorningTime: (next: string) => void
  onAllow: () => void
}

function StepReminders(p: ReminderProps) {
  return (
    <>
      <div className="stack-sm">
        <h2 className="display">알림을 정해 볼까요?</h2>
        <p className="muted">건너뛰어도 괜찮아요. 나중에 설정에서 언제든 바꿀 수 있어요.</p>
      </div>

      <Card>
        <ToggleRow
          title="현실 확인 알림"
          description="낮 동안 가끔, 지금이 꿈인지 확인해 보라고 알려 드려요."
          checked={p.rcEnabled}
          onChange={p.onRcEnabled}
          testId="onboarding-rc-toggle"
        />
        {p.rcEnabled ? (
          <div className="row-between">
            <span className="small muted">하루 횟수</span>
            <Stepper
              value={p.rcPerDay}
              onChange={p.onRcPerDay}
              min={LIMITS.rcPerDay.min}
              max={LIMITS.rcPerDay.max}
              format={(v) => `${v}회`}
              label="하루 횟수"
              testId="onboarding-rc-count"
            />
          </div>
        ) : null}
      </Card>

      <Card>
        <ToggleRow
          title="아침 꿈 일기 알림"
          description="일어나는 시간에 맞춰 꿈을 기록하라고 알려 드려요."
          checked={p.morningEnabled}
          onChange={p.onMorningEnabled}
          testId="onboarding-morning-toggle"
        />
        {p.morningEnabled ? (
          <div className="row-between">
            <label className="small muted" htmlFor="onboarding-morning-time">
              알림 시각
            </label>
            <input
              id="onboarding-morning-time"
              type="time"
              className="input"
              value={p.morningTime}
              onChange={(e) => p.onMorningTime(e.target.value)}
              data-testid="onboarding-morning-time"
            />
          </div>
        ) : null}
      </Card>

      <Card>
        <div className="row">
          <span className="onboarding-icon" aria-hidden="true">
            <IconBell />
          </span>
          <div className="grow">
            <div className="h3">알림 권한</div>
            <div className="small muted">위 알림과 수면 모드의 알람, 소리 신호를 받으려면 알림을 허용해 주세요.</div>
          </div>
        </div>
        <Button variant="secondary" block disabled={p.requesting} onClick={p.onAllow} data-testid="onboarding-allow">
          알림 허용하기
        </Button>
        <div className="row onboarding-result" role="status" data-testid="onboarding-permission-result">
          {p.permission === 'granted' ? (
            <>
              <Badge variant="success">허용됨</Badge>
              <span className="small muted">알림을 보낼 준비가 됐어요. 나중에 설정에서 바꿀 수 있어요.</span>
            </>
          ) : p.permission !== null ? (
            <>
              <Badge variant="neutral">거부됨</Badge>
              <span className="small muted">괜찮아요. 나중에 설정에서 언제든 다시 켤 수 있어요.</span>
            </>
          ) : (
            <span className="small faint">허용하지 않아도 꿈 일기와 훈련은 그대로 쓸 수 있어요.</span>
          )}
        </div>
      </Card>
    </>
  )
}

function StepReady({
  rcEnabled,
  rcPerDay,
  morningEnabled,
  morningTime,
}: Pick<ReminderProps, 'rcEnabled' | 'rcPerDay' | 'morningEnabled' | 'morningTime'>) {
  return (
    <>
      <div className="stack-sm">
        <h2 className="display">준비됐어요</h2>
        <p className="muted">오늘부터 이렇게 해 보세요.</p>
      </div>
      <Card>
        <ol className="steps">
          <li>
            <div className="h3">아침에는 꿈 기록</div>
            <div className="small muted">눈을 뜨면 움직이기 전에 꿈을 떠올리고 바로 적어요.</div>
          </li>
          <li>
            <div className="h3">낮에는 현실 확인</div>
            <div className="small muted">하루에 몇 번, 지금이 꿈인지 진지하게 확인해요.</div>
          </li>
          <li>
            <div className="h3">잠자리에서는 수면 모드</div>
            <div className="small muted">잠들기 직전에 수면 탭에서 오늘 밤을 시작해요.</div>
          </li>
        </ol>
      </Card>
      <Card tight>
        <div className="row-between" data-testid="onboarding-summary-rc">
          <span className="small muted">현실 확인 알림</span>
          <span className="small">{rcEnabled ? `하루 ${rcPerDay}회` : '꺼짐'}</span>
        </div>
        <div className="row-between" data-testid="onboarding-summary-morning">
          <span className="small muted">아침 꿈 일기 알림</span>
          <span className="small">{morningEnabled ? formatHHMM(morningTime) : '꺼짐'}</span>
        </div>
      </Card>
      <p className="small muted center">처음부터 잘되지 않아도 괜찮아요. 꾸준히 하는 것이 가장 큰 힘이 돼요.</p>
    </>
  )
}

/* ------------------------------- 화면 ------------------------------- */

export function OnboardingScreen() {
  const { settings } = useStore()
  const navigate = useNavigate()

  const [step, setStep] = useState(0)
  const [ack, setAck] = useState(false)
  const [rcEnabled, setRcEnabled] = useState(settings.rcEnabled)
  const [rcPerDay, setRcPerDay] = useState(settings.rcPerDay)
  const [morningEnabled, setMorningEnabled] = useState(settings.morningEnabled)
  const [morningTime, setMorningTime] = useState(settings.morningTime)
  const [permission, setPermission] = useState<NotifPermission | null>(null)
  const [requesting, setRequesting] = useState(false)
  /** 화면에 나타난 지 TAP_GUARD_MS 가 지난 단계 */
  const [settledStep, setSettledStep] = useState(step)

  const stepRef = useRef<HTMLDivElement>(null)
  const shownStep = useRef(step)
  const requestInFlight = useRef(false)
  const finished = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // 단계가 바뀌면 맨 위로 스크롤하고, 화면 낭독기가 새 단계를 읽도록 초점을 옮깁니다.
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const el = stepRef.current
    if (!el) return
    const body = el.closest('main')
    if (body) body.scrollTop = 0
    el.focus({ preventScroll: true })
  }, [step])

  // 새 단계가 나타나고 잠시 뒤에야 '이전'과 '시작하기'를 누를 수 있게 합니다 (연달아 두 번 탭 방지).
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledStep(step), TAP_GUARD_MS)
    return () => window.clearTimeout(timer)
  }, [step])

  const settled = settledStep === step
  const canGoNext = step !== SAFETY_STEP || ack

  const goNext = (): void => {
    if (!canGoNext) return
    setStep((s) => Math.min(LAST_STEP, s + 1))
  }

  const goPrev = (): void => {
    if (!settled) return
    setStep((s) => Math.max(0, s - 1))
  }

  const onAllow = async (): Promise<void> => {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setRequesting(true)
    try {
      const result = await requestNotificationPermission()
      if (mounted.current) setPermission(result)
    } catch {
      if (mounted.current) setPermission('denied')
    } finally {
      requestInFlight.current = false
      if (mounted.current) setRequesting(false)
    }
  }

  const finish = (): void => {
    if (!settled || finished.current) return
    finished.current = true
    try {
      actions.updateSettings({ onboarded: true, rcEnabled, rcPerDay, morningEnabled, morningTime })
    } catch {
      finished.current = false
      toast('설정을 저장하지 못했어요. 다시 시도해 주세요.')
      return
    }
    resyncQuietly()
    navigate('/', { replace: true })
  }

  const current = Math.min(LAST_STEP, Math.max(0, step))
  const isLast = current === LAST_STEP

  return (
    <Screen
      noTabBar
      testId="onboarding-screen"
      footer={
        <>
          {isLast ? (
            <Button
              key="start"
              size="lg"
              block
              disabled={!settled}
              className={settled ? undefined : 'onboarding-wait'}
              onClick={finish}
              data-testid="onboarding-start"
            >
              시작하기
            </Button>
          ) : (
            <Button key="next" size="lg" block disabled={!canGoNext} onClick={goNext} data-testid="onboarding-next">
              다음
            </Button>
          )}
          {current > 0 ? (
            <Button
              variant="ghost"
              block
              disabled={!settled}
              className={settled ? undefined : 'onboarding-wait'}
              onClick={goPrev}
              data-testid="onboarding-prev"
            >
              이전
            </Button>
          ) : null}
        </>
      }
    >
      <div
        className="onboarding-dots"
        role="img"
        aria-label={`${STEP_COUNT}단계 중 ${current + 1}단계`}
        data-testid="onboarding-dots"
        data-step={current + 1}
      >
        {STEP_TITLES.map((title, i) => (
          <span
            key={title}
            className={
              i === current
                ? 'onboarding-dot onboarding-dot-on'
                : i < current
                  ? 'onboarding-dot onboarding-dot-done'
                  : 'onboarding-dot'
            }
          />
        ))}
      </div>

      <div
        key={current}
        ref={stepRef}
        className="onboarding-step fade-in"
        role="group"
        aria-label={`${current + 1}단계: ${STEP_TITLES[current] ?? ''}`}
        tabIndex={-1}
        data-testid={`onboarding-step-${current + 1}`}
      >
        {current === 0 ? <StepWelcome /> : null}
        {current === 1 ? <StepHow /> : null}
        {current === 2 ? <StepSafety ack={ack} onAck={setAck} /> : null}
        {current === 3 ? (
          <StepReminders
            rcEnabled={rcEnabled}
            rcPerDay={rcPerDay}
            morningEnabled={morningEnabled}
            morningTime={morningTime}
            permission={permission}
            requesting={requesting}
            onRcEnabled={setRcEnabled}
            onRcPerDay={setRcPerDay}
            onMorningEnabled={setMorningEnabled}
            onMorningTime={(raw) => {
              // 일부 기기는 초까지 붙여서('07:30:00') 돌려주므로 앞의 'HH:MM' 만 사용합니다.
              const v = raw.slice(0, 5)
              if (isHHMM(v)) setMorningTime(v)
            }}
            onAllow={() => void onAllow()}
          />
        ) : null}
        {current === 4 ? (
          <StepReady
            rcEnabled={rcEnabled}
            rcPerDay={rcPerDay}
            morningEnabled={morningEnabled}
            morningTime={morningTime}
          />
        ) : null}
      </div>
    </Screen>
  )
}
