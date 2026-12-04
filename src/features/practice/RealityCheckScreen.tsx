/**
 * 현실 확인: 30초쯤 걸리는 3단계 안내 (질문 → 확인 → 다짐).
 * 낮에 진지하게 의심해 보는 습관이 꿈속에서도 같은 물음을 떠올리게 해 줍니다.
 */
import { useRef, useState } from 'react'
import { IconCheck, IconEye, IconHand } from '../../components/icons'
import { Button, Card, ProgressBar, Screen, SectionTitle } from '../../components/ui'
import { REALITY_CHECKS } from '../../content/techniques'
import { todayKey } from '../../lib/dates'
import { hapticSuccess } from '../../lib/platform'
import { realityChecksOn } from '../../lib/stats'
import { actions, getState, useStore } from '../../lib/store'
import { CompletionView, StepIndicator } from './parts'
import { elapsedSeconds, intentionPhrase, useArmed, useClose, useKeepAwake, usePracticeFrom } from './shared'
import './practice.css'

const STEP_TITLES = ['질문', '확인', '다짐'] as const

const PROMPTS: readonly string[] = [
  '주위를 둘러보세요 - 이상한 점은 없나요?',
  '여기에 어떻게 왔는지 떠올려 보세요',
  '조금 전 무엇을 하고 있었나요?',
]

/** 지금까지 기록한 현실 확인 횟수 (확인 방법을 돌아가며 보여 주는 데 씁니다) */
function loggedRealityChecks(): number {
  let n = 0
  for (const p of getState().practice) if (p.type === 'reality-check') n++
  return n
}

export function RealityCheckScreen() {
  const { settings, practice } = useStore()
  const from = usePracticeFrom()
  const close = useClose()
  /** 0~2: 진행 단계, 3: 완료 */
  const [step, setStep] = useState(0)
  const [startedAt] = useState(() => Date.now())
  const [methodIndex, setMethodIndex] = useState(loggedRealityChecks)
  const loggedRef = useRef(false)
  const armed = useArmed(step)
  useKeepAwake(step < 3)

  const methodCount = REALITY_CHECKS.length
  const method = methodCount > 0 ? REALITY_CHECKS[((methodIndex % methodCount) + methodCount) % methodCount] : undefined
  const phrase = intentionPhrase(settings.mildPhrase)

  const finish = (): void => {
    if (loggedRef.current) return
    loggedRef.current = true
    actions.logPractice('reality-check', elapsedSeconds(startedAt, 600), method?.id)
    void hapticSuccess()
    setStep(3)
  }

  if (step >= 3) {
    const target = Math.max(1, settings.rcPerDay)
    const today = realityChecksOn(practice, todayKey())
    const reached = today >= target
    return (
      <Screen
        title="현실 확인"
        back
        noTabBar
        testId="rc-screen"
        footer={
          <Button block size="lg" onClick={close} data-testid="rc-close">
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
