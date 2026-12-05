/**
 * 2주 훈련 프로그램 (/practice/program) — 소개·시작, 오늘 할 일, 14일 진행 상황, 마친 뒤 요약.
 * 프로그램은 앱에 이미 있는 기능을 하루 할 일로 묶어 보여 줄 뿐이고, 완료 여부는 기존 기록에서 계산합니다 (lib/program.ts).
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, ConfirmDialog, ProgressBar, Screen, SectionTitle, toast } from '../../components/ui'
import {
  PROGRAM_EVIDENCE,
  PROGRAM_INTRO,
  PROGRAM_NAME,
  PROGRAM_SAFETY,
  PROGRAM_SAFETY_MORE,
  PROGRAM_SAFETY_TITLE,
  PROGRAM_TEXT,
  PROGRAM_WBTB_HOW,
  PROGRAM_WBTB_SAFETY,
  PROGRAM_WEEKS,
  dayOfTotalText,
  upcomingTitle,
} from '../../content/program'
import { formatDate } from '../../lib/dates'
import type { ProgramPhase, ProgramView } from '../../lib/program'
import { actions } from '../../lib/store'
import { PROGRAM_DAYS } from '../../lib/types'
import { ProgramTaskList } from './ProgramTaskList'
import { ProgramDayGrid, ProgramGoalList, ProgramOutline, ProgramStartOptions, ProgramSummary } from './parts'
import { useArmed, useProgramView } from './shared'
import './program.css'

/**
 * 단계마다 바뀌는 화면이 함께 받는 값.
 * headingRef: 화면의 주 제목(tabIndex -1). 누른 버튼이 사라지며 단계가 바뀌면 여기로 초점을 옮겨요.
 * onAction: 단계를 바꾸는 버튼(시작·취소·그만두기)을 누를 때, 그 일을 하기 바로 전에 부릅니다.
 */
interface StageProps {
  headingRef: RefObject<HTMLHeadingElement | null>
  onAction: () => void
}

/** 프로그램이 없을 때: 소개와 시작 버튼 */
function IntroView({ now, headingRef, onAction }: { now: number } & StageProps) {
  return (
    <Screen
      title={PROGRAM_NAME}
      back
      noTabBar
      testId="program-screen"
      footer={<ProgramStartOptions now={now} onStart={onAction} />}
    >
      <div className="stack-sm" data-testid="program-intro">
        <h2 className="h2" ref={headingRef} tabIndex={-1}>
          {PROGRAM_INTRO.lead}
        </h2>
        {PROGRAM_INTRO.what.map((text) => (
          <p key={text} className="muted">
            {text}
          </p>
        ))}
      </div>

      <ProgramOutline />

      <Card testId="program-evidence">
        <h2 className="h3">{PROGRAM_EVIDENCE.title}</h2>
        {PROGRAM_EVIDENCE.paragraphs.map((text) => (
          <p key={text} className="small muted">
            {text}
          </p>
        ))}
        <p className="small" data-testid="program-honest">
          {PROGRAM_EVIDENCE.honest}
        </p>
      </Card>

      {PROGRAM_SAFETY.length > 0 ? (
        <Card variant="gold" testId="program-safety">
          <h2 className="h3">{PROGRAM_SAFETY_TITLE}</h2>
          <ul className="bullets">
            {PROGRAM_SAFETY.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <Link to="/more/guide" className="program-link" data-testid="program-safety-more">
            {PROGRAM_SAFETY_MORE}
          </Link>
        </Card>
      ) : null}

      <p className="tiny faint">{PROGRAM_INTRO.dayRule}</p>
    </Screen>
  )
}

/** 시작 날짜가 아직 오지 않았을 때 (내일부터 시작) */
function UpcomingView({ view, headingRef, onAction }: { view: ProgramView } & StageProps) {
  // 방금 누른 '내일부터 시작' 과 같은 자리에 버튼이 나타나므로 잠깐 잠가 둡니다.
  const armed = useArmed()
  return (
    <Screen
      title={PROGRAM_NAME}
      back
      noTabBar
      testId="program-screen"
      footer={
        <>
          {/* 시작 날짜의 자정 ~ 새벽 4시에는 '오늘' 이 아직 전날이라, 바꾸면 1일차가 어제로 당겨집니다. 몇 시간 뒤면 시작하니 두지 않아요. */}
          {view.startsToday ? null : (
            <Button
              block
              size="lg"
              className="program-hold"
              disabled={!armed}
              onClick={() => {
                onAction()
                actions.startProgram(view.today)
                toast(PROGRAM_TEXT.startedToday)
              }}
              data-testid="program-start-now"
            >
              {PROGRAM_TEXT.startNow}
            </Button>
          )}
          <Button
            block
            variant="ghost"
            className="program-hold"
            disabled={!armed}
            onClick={() => {
              onAction()
              actions.endProgram()
              toast(PROGRAM_TEXT.cancelled)
            }}
            data-testid="program-cancel"
          >
            {PROGRAM_TEXT.cancelStart}
          </Button>
        </>
      }
    >
      <Card variant="highlight" testId="program-upcoming">
        <h2 className="h2" ref={headingRef} tabIndex={-1}>
          {upcomingTitle(view.daysUntilStart, view.startsToday)}
        </h2>
        <div className="row-between">
          <span className="muted">{PROGRAM_TEXT.firstDay}</span>
          <span data-testid="program-start-date">{formatDate(view.startDate)}</span>
        </div>
        <p className="small muted">{PROGRAM_TEXT.upcomingBody}</p>
      </Card>

      <ProgramOutline />

      <p className="small muted" data-testid="program-honest">
        {PROGRAM_EVIDENCE.honest}
      </p>
      <p className="tiny faint">{PROGRAM_INTRO.dayRule}</p>
    </Screen>
  )
}

/** 1~14일차: 오늘 할 일, 이번 주 목표, 14일 진행 */
function ActiveView({
  view,
  rcEnabled,
  headingRef,
  onAction,
}: { view: ProgramView; rcEnabled: boolean } & StageProps) {
  const navigate = useNavigate()
  const [confirmQuit, setConfirmQuit] = useState(false)
  // 시작 버튼이 있던 자리에 할 일 줄이 나타나므로, 뜬 직후에는 잠깐 누르지 못하게 둡니다.
  const armed = useArmed()
  const week = PROGRAM_WEEKS[view.week]
  const weekGoals = view.goals.filter((goal) => goal.week === view.week)
  const pastGoals = view.goals.filter((goal) => goal.week < view.week)
  const hasWbtbGoal = weekGoals.some((goal) => goal.id === 'w2-wbtb')

  return (
    <Screen
      title={PROGRAM_NAME}
      back
      noTabBar
      testId="program-screen"
      bodyClassName={armed ? undefined : 'program-hold'}
    >
      <Card variant="highlight" testId="program-active">
        <div className="row-between">
          <h2 className="h2" ref={headingRef} tabIndex={-1} data-testid="program-day">
            {dayOfTotalText(view.day, PROGRAM_DAYS)}
          </h2>
          <Badge>{week.label}</Badge>
        </div>
        <ProgressBar value={view.day / PROGRAM_DAYS} label={PROGRAM_TEXT.progressLabel} />
        <div>
          <div className="h3" data-testid="program-week-title">
            {week.title}
          </div>
          <div className="small muted">{week.description}</div>
        </div>
        <div className="tiny faint" data-testid="program-dates">
          {formatDate(view.startDate)} ~ {formatDate(view.endDate)}
        </div>
      </Card>

      <section className="stack-sm">
        <SectionTitle
          as="h2"
          right={
            <span data-testid="program-today-count">
              {view.tasksDone}/{view.tasksTotal}
            </span>
          }
        >
          {PROGRAM_TEXT.todayTitle}
        </SectionTitle>
        <ProgramTaskList tasks={view.tasks} />
      </section>

      {rcEnabled ? null : (
        <Card tight testId="program-rc-off">
          <div className="h3">{PROGRAM_TEXT.rcOffTitle}</div>
          <p className="small muted">{PROGRAM_TEXT.rcOffBody}</p>
          <Button variant="secondary" size="sm" onClick={() => navigate('/more/settings')} data-testid="program-open-settings">
            {PROGRAM_TEXT.rcOffAction}
          </Button>
        </Card>
      )}

      <section className="stack-sm">
        <SectionTitle as="h2">{PROGRAM_TEXT.goalsTitle}</SectionTitle>
        <ProgramGoalList goals={weekGoals} testId="program-goals" />
        {hasWbtbGoal ? (
          <Card variant="gold" tight testId="program-wbtb-note">
            {PROGRAM_WBTB_SAFETY ? <p className="small">{PROGRAM_WBTB_SAFETY}</p> : null}
            <p className="small muted">{PROGRAM_WBTB_HOW}</p>
          </Card>
        ) : null}
      </section>

      {pastGoals.length > 0 ? (
        <section className="stack-sm">
          <SectionTitle as="h2">{PROGRAM_TEXT.pastGoalsTitle}</SectionTitle>
          <ProgramGoalList goals={pastGoals} compact testId="program-past-goals" />
        </section>
      ) : null}

      <section className="stack-sm">
        <SectionTitle as="h2">{PROGRAM_TEXT.gridTitle}</SectionTitle>
        <Card>
          <ProgramDayGrid days={view.days} />
          <p className="tiny faint">
            {PROGRAM_TEXT.gridHint} {PROGRAM_INTRO.dayRule}
          </p>
        </Card>
      </section>

      <p className="small muted" data-testid="program-honest">
        {PROGRAM_EVIDENCE.honest}
      </p>

      <Button variant="ghost" block onClick={() => setConfirmQuit(true)} data-testid="program-quit">
        {PROGRAM_TEXT.quit}
      </Button>

      <ConfirmDialog
        open={confirmQuit}
        title={PROGRAM_TEXT.quitTitle}
        message={PROGRAM_TEXT.quitMessage}
        confirmLabel={PROGRAM_TEXT.quitConfirm}
        cancelLabel={PROGRAM_TEXT.quitCancel}
        danger
        onConfirm={() => {
          setConfirmQuit(false)
          onAction()
          actions.endProgram()
          toast(PROGRAM_TEXT.quitDone)
        }}
        onCancel={() => setConfirmQuit(false)}
      />
    </Screen>
  )
}

/** 14일이 지난 뒤: 두 주의 요약, 다시 시작하기, 닫기 */
function FinishedView({
  view,
  now,
  onClose,
  headingRef,
  onAction,
}: { view: ProgramView; now: number; onClose: () => void } & StageProps) {
  const [restarting, setRestarting] = useState(false)
  const armed = useArmed()
  const restartHeading = useRef<HTMLHeadingElement>(null)
  // '다시 시작하기' 를 누르면 그 버튼이 시작 버튼 두 개로 바뀌므로, 카드 제목으로 초점을 옮겨 이어서 읽게 합니다.
  useEffect(() => {
    if (restarting) restartHeading.current?.focus({ preventScroll: true })
  }, [restarting])
  return (
    <Screen
      title={PROGRAM_NAME}
      back
      noTabBar
      testId="program-screen"
      footer={
        <>
          <p className="tiny faint center">{PROGRAM_TEXT.closeHint}</p>
          <Button block size="lg" className="program-hold" disabled={!armed} onClick={onClose} data-testid="program-close">
            {PROGRAM_TEXT.close}
          </Button>
        </>
      }
    >
      <Card variant="highlight" testId="program-finished">
        <h2 className="h2" ref={headingRef} tabIndex={-1}>
          {PROGRAM_TEXT.finishedTitle}
        </h2>
        <div className="small muted" data-testid="program-dates">
          {formatDate(view.startDate)} ~ {formatDate(view.endDate)}
        </div>
      </Card>

      <section className="stack-sm">
        <SectionTitle as="h2">{PROGRAM_TEXT.summaryTitle}</SectionTitle>
        <ProgramSummary weeks={view.weeks} />
      </section>

      <section className="stack-sm">
        <SectionTitle as="h2">{PROGRAM_TEXT.gridTitle}</SectionTitle>
        <Card>
          <ProgramDayGrid days={view.days} />
        </Card>
      </section>

      <p className="muted" data-testid="program-closing">
        {PROGRAM_TEXT.closing}
      </p>

      <Card testId="program-restart-card">
        <h2 className="h3" ref={restartHeading} tabIndex={-1}>
          {PROGRAM_TEXT.restartTitle}
        </h2>
        <p className="small muted">{PROGRAM_TEXT.restartBody}</p>
        {restarting ? (
          <ProgramStartOptions now={now} onStart={onAction} />
        ) : (
          <Button variant="secondary" block onClick={() => setRestarting(true)} data-testid="program-restart">
            {PROGRAM_TEXT.restart}
          </Button>
        )}
      </Card>
    </Screen>
  )
}

/** '닫기' 뒤에 화면이 바뀌기를 기다리는 시간. 보통은 한두 프레임 안에 바뀝니다. */
const LEAVE_FALLBACK_MS = 400

export function ProgramScreen() {
  const { view, now, data } = useProgramView()
  const navigate = useNavigate()
  const location = useLocation()

  // 시작·취소·그만두기로 단계가 바뀌면 누른 버튼이 사라져 초점이 <body> 로 떨어집니다.
  // 그때는 새 화면의 주 제목으로 초점을 옮겨, 화면 낭독기가 바뀐 화면을 처음부터 읽게 합니다.
  // (화면에 들어올 때나, 새벽 4시가 지나 저절로 단계가 바뀔 때는 옮기지 않아요)
  const stage: ProgramPhase | 'intro' = view ? view.phase : 'intro'
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusAfterAction = useRef(false)
  const onAction = (): void => {
    focusAfterAction.current = true
  }
  useEffect(() => {
    if (!focusAfterAction.current) return
    focusAfterAction.current = false
    headingRef.current?.focus({ preventScroll: true })
  }, [stage])

  // '닫기' 를 누른 뒤 이전 화면으로 돌아가는 사이에 소개 화면이 잠깐 비치지 않게 합니다.
  // 어느 기록(history) 항목에서 닫았는지를 적어 두므로, 다른 항목으로 이 화면에 다시 들어오면 평소처럼 보여요.
  const [leftAt, setLeftAt] = useState<string | null>(null)
  const leaving = leftAt === location.key
  useEffect(() => {
    if (!leaving) return
    // 돌아갈 화면이 없어 이 화면에 그대로 남았다면(드문 경우) 빈 화면에 머물지 않고 소개를 보여 줍니다.
    const id = window.setTimeout(() => setLeftAt(null), LEAVE_FALLBACK_MS)
    return () => window.clearTimeout(id)
  }, [leaving])

  if (leaving) {
    return (
      <Screen title={PROGRAM_NAME} back noTabBar testId="program-screen">
        <div />
      </Screen>
    )
  }
  // 단계마다 다른 컴포넌트라서, 단계가 바뀌면(시작·취소·그만두기) 화면이 새로 만들어지고 스크롤도 맨 위로 돌아갑니다.
  const stageProps: StageProps = { headingRef, onAction }
  if (!view) return <IntroView now={now} {...stageProps} />
  if (view.phase === 'upcoming') return <UpcomingView view={view} {...stageProps} />
  if (view.phase === 'finished') {
    const close = (): void => {
      setLeftAt(location.key)
      actions.endProgram()
      if (window.history.length > 1) navigate(-1)
      else navigate('/practice', { replace: true })
    }
    return <FinishedView view={view} now={now} onClose={close} {...stageProps} />
  }
  return <ActiveView view={view} rcEnabled={data.settings.rcEnabled} {...stageProps} />
}
