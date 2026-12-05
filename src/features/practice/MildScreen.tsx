/**
 * MILD (기억 유도법) 안내: 꿈 떠올리기 → 꿈 신호 찾기 → 다짐 반복 → 장면 그리기 → 마무리.
 * 잠들기 직전이나 WBTB 알람으로 깬 직후에 합니다.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCheck, IconEdit } from '../../components/icons'
import { Button, Card, Chip, Field, Modal, ProgressBar, Screen, SectionTitle, toast } from '../../components/ui'
import { DREAM_SIGN_CATEGORIES, MILD_PHRASE } from '../../content/techniques'
import { formatRelativeDate } from '../../lib/dates'
import { hapticTap } from '../../lib/platform'
import { actions, useStore } from '../../lib/store'
import type { DreamEntry } from '../../lib/types'
import { CompletionView, NightDoneFooter, StepIndicator, VoiceHint, VoiceToggle } from './parts'
import {
  completeNightPractice,
  elapsedSeconds,
  intentionPhrase,
  useArmed,
  useIdle,
  useKeepAwake,
  usePracticeFrom,
} from './shared'
import { useVoiceGuide } from './useVoiceGuide'
import { STEP_VOICE_DELAY_MS, mildVoiceLine, type MildRecallVariant } from './voiceScript'
import './practice.css'

const STEP_TITLES = ['꿈 떠올리기', '꿈 신호 찾기', '다짐 반복', '장면 그리기', '마무리'] as const
const LAST_STEP = STEP_TITLES.length - 1
/** 다짐 반복의 부드러운 목표 횟수 (넘어가는 것을 막지는 않아요) */
const REP_TARGET = 15
const PHRASE_MAX = 120
/** 이만큼 아무 변화가 없으면 화면이 꺼져도 되게 둡니다 (장면 그리기는 눈을 감고 몇 분쯤 해요) */
const KEEP_AWAKE_IDLE_MS = 10 * 60_000

function latestDream(dreams: readonly DreamEntry[]): DreamEntry | null {
  let best: DreamEntry | null = null
  for (const d of dreams) {
    if (!best || d.date > best.date || (d.date === best.date && d.createdAt > best.createdAt)) best = d
  }
  return best
}

function snippet(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat
}

export function MildScreen() {
  const { settings, dreams, activeSession } = useStore()
  const from = usePracticeFrom()
  const navigate = useNavigate()
  const inputId = useId()
  const [step, setStep] = useState(0)
  const [done, setDone] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [reps, setReps] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [startedAt] = useState(() => Date.now())
  const finishedRef = useRef(false)
  const armed = useArmed(step)
  // MILD 는 잠자리에서 하므로 하다가 그대로 잠들 수 있어요. 한동안 아무 변화가 없으면 화면이 꺼지게 둡니다.
  const idle = useIdle(`${step}:${reps}:${selected.length}:${editing ? 1 : 0}`, KEEP_AWAKE_IDLE_MS)
  useKeepAwake(!done && !idle)

  const dream = useMemo(() => latestDream(dreams), [dreams])
  const signs = useMemo(() => {
    const out: string[] = []
    for (const s of [...settings.mySigns, ...(dream?.dreamSigns ?? [])]) {
      const t = s.trim()
      if (t && !out.includes(t)) out.push(t)
    }
    return out
  }, [settings.mySigns, dream])
  const chosen = selected.filter((s) => signs.includes(s))
  const phrase = intentionPhrase(settings.mildPhrase)

  // 단계에 들어설 때마다 그 단계의 안내를 읽어 줍니다. 단계를 떠나거나, 문구를 고치거나, 마치면 바로 멈춰요.
  // (되뇐 횟수를 세거나 다짐을 대신 되뇌어 주지는 않습니다. 되뇌는 것은 하는 사람의 몫이에요.)
  const voice = useVoiceGuide()
  const variant: MildRecallVariant = from === 'wbtb' ? 'wbtb' : dream ? 'dream' : 'none'
  useEffect(() => {
    if (done || editing) return
    void voice.say(mildVoiceLine(step, variant, phrase), { delayMs: STEP_VOICE_DELAY_MS })
    return () => voice.stop()
  }, [step, done, editing, variant, phrase, voice])

  const toggleSign = (sign: string): void => {
    setSelected((prev) => (prev.includes(sign) ? prev.filter((s) => s !== sign) : [...prev, sign]))
  }

  const openEditor = (): void => {
    setDraft(settings.mildPhrase)
    setEditing(true)
  }

  // 입력하는 동안 다시 그려져도 같은 함수를 넘기도록 고정해 둡니다.
  const closeEditor = useCallback(() => setEditing(false), [])

  const savePhrase = (value: string): void => {
    const next = value.trim().slice(0, PHRASE_MAX)
    actions.updateSettings({ mildPhrase: next })
    setEditing(false)
    toast(next ? '다짐 문구를 바꿨어요' : '기본 문구로 되돌렸어요')
  }

  const finish = (): void => {
    if (finishedRef.current) return
    finishedRef.current = true
    const result = completeNightPractice('mild', elapsedSeconds(startedAt, 3600), from, navigate)
    if (result === 'stay') setDone(true)
  }

  if (done) {
    return (
      <Screen
        title="MILD"
        back
        noTabBar
        testId="mild-screen"
        footer={<NightDoneFooter from={from} hasSession={activeSession !== null} backTestId="mild-back" />}
      >
        <CompletionView
          testId="mild-complete"
          title="MILD를 마쳤어요"
          description="이제 다짐을 품은 채로 편안히 잠들어 보세요. 다른 생각이 끼어들면 부드럽게 다짐으로 돌아오면 돼요."
        >
          <div className="quote">{phrase}</div>
        </CompletionView>
      </Screen>
    )
  }

  const footer = (
    <div className="practice-footer-row">
      <Button variant="secondary" size="lg" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
        이전
      </Button>
      {step < LAST_STEP ? (
        <Button
          size="lg"
          className="practice-footer-main practice-hold"
          disabled={!armed}
          onClick={() => setStep((s) => Math.min(LAST_STEP, s + 1))}
          data-testid="mild-next"
        >
          다음
        </Button>
      ) : (
        <Button
          size="lg"
          variant="gold"
          className="practice-footer-main practice-hold"
          disabled={!armed}
          icon={<IconCheck />}
          onClick={finish}
          data-testid="mild-done"
        >
          완료
        </Button>
      )}
    </div>
  )

  return (
    <Screen
      title="MILD"
      // 첫 단계에서는 화면을 나가고, 그 뒤로는 이전 단계로 돌아갑니다. (기기의 뒤로 가기도 똑같이 동작해요)
      back={step > 0 ? () => setStep((s) => Math.max(0, s - 1)) : true}
      right={voice.usable ? <VoiceToggle voice={voice} /> : undefined}
      noTabBar
      testId="mild-screen"
      footer={footer}
    >
      <StepIndicator current={step} total={STEP_TITLES.length} title={STEP_TITLES[step]} />
      {step === 0 || voice.state === 'failed' ? <VoiceHint voice={voice} center /> : null}

      {step === 0 && (
        <div className="stack-lg fade-in" data-testid="mild-step-recall">
          {from === 'wbtb' ? (
            <>
              <h2 className="display">방금 꾼 꿈을 최대한 자세히 떠올려 보세요</h2>
              <p className="muted">
                어디에 있었고, 누가 있었고, 무슨 일이 일어났나요? 기억나지 않는다면 최근에 꾼 다른 꿈도 괜찮아요.
              </p>
            </>
          ) : dream ? (
            <>
              <h2 className="display">최근에 꾼 꿈을 떠올려 보세요</h2>
              <p className="muted">가장 최근에 기록한 꿈이에요. 눈을 감고 그 장면을 처음부터 다시 따라가 보세요.</p>
              <Card testId="mild-dream">
                <div className="row-between">
                  <span className="h3 grow">{dream.title || '제목 없는 꿈'}</span>
                  <span className="tiny faint practice-nowrap">{formatRelativeDate(dream.date)}</span>
                </div>
                {dream.content.trim() ? <p className="small muted">{snippet(dream.content)}</p> : null}
              </Card>
            </>
          ) : (
            <>
              <h2 className="display">최근에 꾼 꿈을 하나 떠올려 보세요</h2>
              <p className="muted">
                아직 기록한 꿈이 없어도 괜찮아요. 기억에 남아 있는 꿈이라면 오래된 꿈도 좋아요. 그 장면을 처음부터 다시
                따라가 보세요.
              </p>
            </>
          )}
          <Button variant="secondary" icon={<IconEdit />} onClick={() => navigate('/journal/new')} data-testid="mild-memo">
            꿈 메모하기
          </Button>
        </div>
      )}

      {step === 1 && (
        <div className="stack-lg fade-in" data-testid="mild-step-signs">
          <h2 className="display">꿈 신호를 찾아보세요</h2>
          <p className="muted">
            꿈 신호는 깨어 있을 때라면 이상하게 여겼을, 꿈에서만 일어나는 일이에요. 떠올린 꿈에서 “현실이라면 이상했을
            것”을 찾아보세요.
          </p>
          {signs.length > 0 ? (
            <Card className="practice-touch">
              <SectionTitle>내 꿈 신호</SectionTitle>
              <div className="row-wrap" data-testid="mild-signs">
                {signs.map((s) => (
                  <Chip key={s} selected={selected.includes(s)} onClick={() => toggleSign(s)}>
                    {s}
                  </Chip>
                ))}
              </div>
              <p className="tiny faint">이번에 알아차리고 싶은 신호를 골라 보세요. 고르지 않아도 괜찮아요.</p>
            </Card>
          ) : (
            <Card testId="mild-sign-ideas">
              <SectionTitle>이런 것들이 꿈 신호예요</SectionTitle>
              {DREAM_SIGN_CATEGORIES.length > 0 ? (
                <ul className="bullets">
                  {DREAM_SIGN_CATEGORIES.map((c) => {
                    const example = Array.isArray(c.examples) && c.examples.length > 0 ? c.examples[0] : ''
                    return (
                      <li key={c.id}>
                        <strong>{c.name}</strong>
                        {example ? ` — ${example}` : ''}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="small muted">평소와 다른 장소, 있을 수 없는 일, 낯선 내 모습 같은 것들이에요.</p>
              )}
              <p className="tiny faint">꿈 일기에 꿈 신호를 적어 두면 다음부터 여기에서 고를 수 있어요.</p>
            </Card>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="stack-lg fade-in" data-testid="mild-step-repeat">
          <div className="quote practice-quote-lg" data-testid="mild-phrase">
            {phrase}
          </div>
          <p className="muted center">
            이 문장을 마음속으로 천천히, 진심을 담아 되뇌어 보세요. 한 번 되뇔 때마다 아래 버튼을 눌러요.
          </p>
          <button
            type="button"
            className="practice-rep"
            data-testid="mild-rep"
            onClick={() => {
              setReps((n) => n + 1)
              void hapticTap()
            }}
          >
            <span className="practice-rep-count" data-testid="mild-rep-count">
              {reps}번
            </span>
            <span>되뇌었어요</span>
          </button>
          <div className="stack-sm">
            <ProgressBar value={reps / REP_TARGET} gold={reps >= REP_TARGET} label="다짐 반복 진행" />
            <p className="tiny faint center">
              {reps >= REP_TARGET
                ? '충분히 되뇌었어요. 더 해도 좋고, 다음으로 넘어가도 좋아요.'
                : `보통 ${REP_TARGET}번쯤 되뇌면 충분해요. 횟수보다 진심이 더 중요해요.`}
            </p>
          </div>
          <button type="button" className="practice-link" onClick={openEditor} data-testid="mild-edit-phrase">
            문구 바꾸기
          </button>
        </div>
      )}

      {step === 3 && (
        <div className="stack-lg fade-in" data-testid="mild-step-imagine">
          <h2 className="display">꿈속으로 돌아간 장면을 그려 보세요</h2>
          <p className="muted">눈을 감고, 아까 떠올린 꿈속에 다시 들어가 있다고 상상해 보세요. 이번에는 꿈 신호를 알아차려요.</p>
          {chosen.length > 0 ? (
            <Card>
              <SectionTitle>이번에 알아차릴 꿈 신호</SectionTitle>
              <div className="row-wrap" data-testid="mild-chosen">
                {chosen.map((s) => (
                  <Chip key={s} selected>
                    {s}
                  </Chip>
                ))}
              </div>
            </Card>
          ) : null}
          <p className="muted">그리고 그 순간, 이렇게 깨닫는 거예요.</p>
          <div className="quote practice-quote-lg">아, 지금 꿈이구나</div>
          <p className="small muted center">다짐과 이 장면을 번갈아 가며 몇 번 더 반복해 보세요.</p>
        </div>
      )}

      {step === 4 && (
        <div className="stack-lg fade-in" data-testid="mild-step-finish">
          <h2 className="display">이 다짐이 잠들기 전 마지막 생각이 되게 하세요</h2>
          <div className="quote">{phrase}</div>
          <Card>
            <p className="small muted">
              연구에서는 MILD를 마치고 금방 잠든 사람일수록 자각몽을 꾼 경우가 많았어요. 완료를 누른 뒤에는 화면을
              내려놓고 바로 잠을 청해 보세요.
            </p>
            <p className="small muted">다른 생각이 끼어들면 애쓰지 말고, 부드럽게 다짐으로 돌아오면 돼요.</p>
          </Card>
          {from === 'wbtb' && activeSession ? (
            <p className="tiny faint center">완료를 누르면 수면 화면으로 돌아가요.</p>
          ) : null}
        </div>
      )}

      <Modal open={editing} onClose={closeEditor} title="다짐 문구 바꾸기" testId="mild-phrase-modal">
        <Field label="나만의 다짐" htmlFor={inputId} hint="비워 두고 저장하면 기본 문구를 써요.">
          <input
            id={inputId}
            className="input"
            value={draft}
            maxLength={PHRASE_MAX}
            placeholder={MILD_PHRASE}
            enterKeyHint="done"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                savePhrase(draft)
              }
            }}
            data-testid="mild-phrase-input"
          />
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={closeEditor}>
            취소
          </Button>
          <Button onClick={() => savePhrase(draft)} data-testid="mild-phrase-save">
            저장
          </Button>
        </div>
      </Modal>
    </Screen>
  )
}
