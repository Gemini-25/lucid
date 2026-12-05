/**
 * 현실 확인: 30초쯤 걸리는 3단계 안내 (질문 → 확인 → 다짐).
 * 낮에 진지하게 의심해 보는 습관이 꿈속에서도 같은 물음을 떠올리게 해 줍니다.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { IconCheck, IconEye, IconHand } from '../../components/icons'
import { Button, Card, ProgressBar, Screen, SectionTitle } from '../../components/ui'
import { REALITY_CHECKS } from '../../content/techniques'
import { activityDayKey } from '../../lib/dates'
import { hapticSuccess, onAppResume } from '../../lib/platform'
import { realityChecksOn } from '../../lib/stats'
import { actions, getState, useStore } from '../../lib/store'
import { CompletionView, StepIndicator } from './parts'
import {
  elapsedSeconds,
  intentionPhrase,
  useArmed,
  useClose,
  useIdle,
  useKeepAwake,
  usePracticeFrom,
} from './shared'
import './practice.css'

const STEP_TITLES = ['질문', '확인', '다짐'] as const

const PROMPTS: readonly string[] = [
  '주위를 둘러보세요 - 이상한 점은 없나요?',
  '여기에 어떻게 왔는지 떠올려 보세요',
  '조금 전 무엇을 하고 있었나요?',
]

/** 이만큼 아무 변화가 없으면 화면이 꺼져도 되게 둡니다 */
const KEEP_AWAKE_IDLE_MS = 3 * 60_000
/** 완료 화면을 이만큼 넘게 띄워 둔 채 앱을 떠났다가 돌아오면 새 현실 확인으로 시작합니다 */
const DONE_STALE_MS = 60_000
/** 진행하다가 이만큼 넘게 지난 뒤에 앱으로 돌아오면 처음 질문부터 다시 시작합니다 */
const FLOW_STALE_MS = 10 * 60_000

/** 지금까지 기록한 현실 확인 횟수 (확인 방법을 돌아가며 보여 주는 데 씁니다) */
function loggedRealityChecks(): number {
  let n = 0
  for (const p of getState().practice) if (p.type === 'reality-check') n++
  return n
}

/**
 * 현실 확인 알림은 하루에도 여러 번 이 화면을 엽니다. 지난번의 완료 화면이 그대로 남아 있으면
 * 알림을 눌러도 새 현실 확인을 할 수 없으므로, 아래 두 경우에는 처음 질문부터 새로 시작합니다.
 *  - 이 주소로 새로 들어왔을 때 (기록 항목이 바뀌면 location.key 가 달라져요)
 *  - 화면을 켜 둔 채 앱을 떠났다가 한참 뒤에 돌아왔을 때
 */
export function RealityCheckScreen() {
  const location = useLocation()
  const [round, setRound] = useState(0)
  const restart = useCallback(() => setRound((n) => n + 1), [])
  return <RealityCheckFlow key={`${location.key}:${round}`} onRestart={restart} />
}

function RealityCheckFlow({ onRestart }: { onRestart: () => void }) {
  const { settings, practice } = useStore()
  const from = usePracticeFrom()
  const close = useClose()
  /** 0~2: 진행 단계, 3: 완료 */
  const [step, setStep] = useState(0)
  const [startedAt] = useState(() => Date.now())
  const [methodIndex, setMethodIndex] = useState(loggedRealityChecks)
  const loggedRef = useRef(false)
  /** 완료한 시각 (아직이면 null) */
  const doneAtRef = useRef<number | null>(null)
  /** 완료한 순간이 속한 하루: 완료 화면의 '오늘' 횟수를 이 날로 셉니다. (아직이면 null) */
  const [doneDay, setDoneDay] = useState<string | null>(null)
  const armed = useArmed(step)
  // 하다 만 채로 내려놓아도 화면이 계속 켜져 있지 않게, 한동안 아무 변화가 없으면 화면 꺼짐 방지를 풉니다.
  const idle = useIdle(`${step}:${methodIndex}`, KEEP_AWAKE_IDLE_MS)
  useKeepAwake(step < 3 && !idle)

  useEffect(
    () =>
      onAppResume(() => {
        const doneAt = doneAtRef.current
        const idleMs = Date.now() - (doneAt ?? startedAt)
        if (idleMs >= (doneAt !== null ? DONE_STALE_MS : FLOW_STALE_MS)) onRestart()
      }),
    [startedAt, onRestart],
  )

  const methodCount = REALITY_CHECKS.length
  const method = methodCount > 0 ? REALITY_CHECKS[((methodIndex % methodCount) + methodCount) % methodCount] : undefined
  const phrase = intentionPhrase(settings.mildPhrase)

  const finish = (): void => {
    if (loggedRef.current) return
    loggedRef.current = true
    const doneAt = Date.now()
    doneAtRef.current = doneAt
    actions.logPractice('reality-check', elapsedSeconds(startedAt, 600), method?.id)
    void hapticSuccess()
    setDoneDay(activityDayKey(doneAt))
    setStep(3)
  }

  if (step >= 3) {
    const target = Math.max(1, settings.rcPerDay)
    // 새벽 4시에 바뀌는 하루로 셉니다. (홈, 훈련 탭, 2주 프로그램과 같은 '오늘')
    const today = realityChecksOn(practice, doneDay ?? activityDayKey(startedAt))
    const reached = today >= target
    return (
      <Screen
        title="현실 확인"
        back
        noTabBar
        testId="rc-screen"
        footer={
          // 완료 버튼과 같은 자리에 나타나므로, 연달아 눌러도 완료 안내를 건너뛰지 않게 잠깐 잠가 둡니다.
          <Button block size="lg" className="practice-hold" disabled={!armed} onClick={close} data-testid="rc-close">
            닫기
          </Button>
        }
      >
        <CompletionView
          testId="rc-complete"
          title="현실 확인 완료"
          description="방금처럼 진지하게 물어보는 습관이 꿈속까지 이어져요."
        >
          <Card className="practice-wide">
            <div className="row-between">
              <span className="h3">오늘 현실 확인</span>
              <span className="h2" data-testid="rc-today-count">
                {today} / {target}
              </span>
            </div>
            <ProgressBar value={today / target} gold={reached} label="오늘 현실 확인 진행" />
            <div className="small muted">
              {reached ? '오늘 목표를 채웠어요. 잘하고 있어요.' : `목표까지 ${target - today}번 남았어요.`}
            </div>
          </Card>
        </CompletionView>
      </Screen>
    )
  }

  const footer =
    step === 0 ? (
      <Button
        block
        size="lg"
        className="practice-hold"
        disabled={!armed}
        onClick={() => setStep(1)}
        data-testid="rc-next"
      >
        다음
      </Button>
    ) : step === 1 ? (
      <Button
        block
        size="lg"
        className="practice-hold"
        disabled={!armed}
        onClick={() => setStep(2)}
        data-testid="rc-next"
      >
        확인했어요
      </Button>
    ) : (
      <Button
        block
        size="lg"
        variant="gold"
        className="practice-hold"
        disabled={!armed}
        icon={<IconCheck />}
        onClick={finish}
        data-testid="rc-done"
      >
        완료
      </Button>
    )

  return (
    <Screen
      title="현실 확인"
      // 첫 단계에서는 화면을 나가고, 그 뒤로는 이전 단계로 돌아갑니다. (기기의 뒤로 가기도 똑같이 동작해요)
      back={step > 0 ? () => setStep((s) => Math.max(0, s - 1)) : true}
      noTabBar
      testId="rc-screen"
      footer={footer}
    >
      <StepIndicator current={step} total={STEP_TITLES.length} title={STEP_TITLES[step]} />

      {step === 0 && (
        <div className="stack-lg fade-in" data-testid="rc-step-question">
          <div className="practice-hero">
            <div className="practice-hero-mark pulse" aria-hidden="true">
              <IconEye />
            </div>
            <h2 className="display">지금, 꿈꾸고 있나요?</h2>
            {from === 'reminder' ? (
              <p className="small muted">알림을 보고 멈춰 선 것, 그게 바로 연습이에요.</p>
            ) : null}
          </div>
          <Card>
            <ul className="bullets">
              {PROMPTS.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Card>
          <p className="small muted center">
            버릇처럼 넘기지 말고 정말로 의심해 보세요. 진심으로 던진 물음이어야 꿈속에서도 떠올라요.
          </p>
        </div>
      )}

      {step === 1 && (
        <div className="stack-lg fade-in" data-testid="rc-step-check">
          <div className="practice-hero">
            <div className="practice-hero-mark" aria-hidden="true">
              <IconHand />
            </div>
            <p className="muted">이제 직접 확인해 보세요.</p>
          </div>
          {method ? (
            <Card variant="highlight" testId="rc-method">
              <SectionTitle>확인 방법</SectionTitle>
              <h2 className="display" data-testid="rc-method-name">
                {method.name}
              </h2>
              <p>{method.how}</p>
              <p className="gold small">꿈이라면: {method.dreamResult}</p>
            </Card>
          ) : (
            <Card variant="highlight" testId="rc-method">
              <SectionTitle>확인 방법</SectionTitle>
              <p>주위의 글자나 시계를 한 번 보고, 눈을 돌렸다가 다시 보세요.</p>
              <p className="gold small">꿈이라면: 볼 때마다 내용이 달라져 있어요.</p>
            </Card>
          )}
          {methodCount > 1 ? (
            <Button variant="secondary" onClick={() => setMethodIndex((i) => i + 1)} data-testid="rc-other">
              다른 방법
            </Button>
          ) : null}
          <p className="small muted center">결과를 미리 정해 두지 말고, 무슨 일이 일어나는지 끝까지 지켜보세요.</p>
        </div>
      )}

      {step === 2 && (
        <div className="stack-lg fade-in" data-testid="rc-step-intention">
          <div className="practice-hero">
            <div className="practice-hero-mark practice-gold" aria-hidden="true">
              <IconCheck />
            </div>
            <h2 className="display">지금은 깨어 있어요.</h2>
            <p className="muted">하지만 꿈속에서도 똑같이 생생하게 느껴질 거예요. 마음속으로 다짐해 보세요.</p>
          </div>
          <div className="quote practice-quote-lg" data-testid="rc-phrase">
            {phrase}
          </div>
        </div>
      )}
    </Screen>
  )
}
