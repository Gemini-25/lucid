/** 프로그램 화면이 쓰는 화면 조각: 주차별 개요, 시작 버튼, 목표 목록, 14일 칸, 요약 */
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconAlarm, IconBook, IconCheck, IconChevron, IconSearch, IconSparkle } from '../../components/icons'
import { Badge, Button, Card, SectionTitle, toast } from '../../components/ui'
import {
  GOAL_TITLE,
  PROGRAM_OUTLINE_LABEL,
  PROGRAM_TEXT,
  PROGRAM_WBTB_SAFETY,
  PROGRAM_WEEKS,
  TASK_TITLE,
  dayCellLabel,
  dayMarkText,
  goalCheckLabel,
  startDatesText,
  weekDreamsRangeText,
  weekDreamsText,
  weekEffortText,
  type ProgramDayMark,
} from '../../content/program'
import { formatDate } from '../../lib/dates'
import {
  PROGRAM_DAILY_TASKS,
  PROGRAM_OPTIONAL_GOALS,
  PROGRAM_WEEK_DAYS,
  PROGRAM_WEEK_GOALS,
  programStartOptions,
  type ProgramDayCell,
  type ProgramGoalId,
  type ProgramGoalView,
  type ProgramWeek,
  type ProgramWeekSummary,
} from '../../lib/program'
import { actions } from '../../lib/store'
import { ProgramRow } from './ProgramTaskList'
import { useArmed } from './shared'
import './program.css'

const WEEKS: readonly ProgramWeek[] = [1, 2]

/* ------------------------------ 주차별 개요 ------------------------------ */

/** 두 주 동안 무엇을 하는지 (시작 전 소개에서 보여 줍니다) */
export function ProgramOutline() {
  return (
    <section className="stack-sm" data-testid="program-outline">
      <SectionTitle as="h2">{PROGRAM_TEXT.outlineTitle}</SectionTitle>
      {WEEKS.map((week) => {
        const copy = PROGRAM_WEEKS[week]
        const goals = PROGRAM_WEEK_GOALS[week]
        const optional = goals.every((id) => PROGRAM_OPTIONAL_GOALS.includes(id))
        const hasWbtb = goals.includes('w2-wbtb')
        return (
          <Card key={week} testId={`program-outline-${week}`}>
            {/* '2주 동안 하는 일' 아래의 카드 제목이라 h3. 주차 표시도 제목에 넣어 '1주차 기록과 관찰' 로 읽혀요. (빈칸은 flex 라 보이지 않아요) */}
            <h3 className="row">
              <Badge>{copy.label}</Badge> <span className="h3">{copy.title}</span>
            </h3>
            <p className="small muted">{copy.description}</p>
            <div className="stack-sm">
              <div className="tiny faint">{PROGRAM_OUTLINE_LABEL.daily}</div>
              <ul className="bullets">
                {PROGRAM_DAILY_TASKS[week].map((id) => (
                  <li key={id}>{TASK_TITLE[id]}</li>
                ))}
              </ul>
            </div>
            <div className="stack-sm">
              <div className="tiny faint">{optional ? PROGRAM_OUTLINE_LABEL.optionalGoals : PROGRAM_OUTLINE_LABEL.goals}</div>
              <ul className="bullets">
                {goals.map((id) => (
                  <li key={id}>{GOAL_TITLE[id]}</li>
                ))}
              </ul>
              {hasWbtb && PROGRAM_WBTB_SAFETY ? <p className="small muted">{PROGRAM_WBTB_SAFETY}</p> : null}
            </div>
          </Card>
        )
      })}
    </section>
  )
}

/* ------------------------------ 시작 버튼 ------------------------------ */

/**
 * '오늘부터 시작' / '내일부터 시작'. 저녁 6시부터 새벽 4시 전까지는 내일부터 시작하기를 먼저 권합니다.
 * Screen 의 footer 나 카드 안에 그대로 넣어 씁니다.
 * onStart 는 시작하기 바로 전에 부릅니다. (누른 버튼이 사라지므로 새 화면의 제목으로 초점을 옮기라는 표시)
 */
export function ProgramStartOptions({ now, onStart }: { now: number; onStart?: () => void }) {
  // 다른 버튼이 있던 자리에 나타나는 일이 많아, 뜬 직후에는 잠깐 잠가 둡니다.
  const armed = useArmed()
  const { today, tomorrow, preferTomorrow } = programStartOptions(now)

  const todayButton = (
    <Button
      key="today"
      block
      size={preferTomorrow ? 'md' : 'lg'}
      variant={preferTomorrow ? 'secondary' : 'primary'}
      className="program-hold"
      disabled={!armed}
      onClick={() => {
        onStart?.()
        actions.startProgram(today)
        toast(PROGRAM_TEXT.startedToday)
      }}
      data-testid="program-start-today"
    >
      {PROGRAM_TEXT.startToday}
    </Button>
  )
  const tomorrowButton = (
    <Button
      key="tomorrow"
      block
      size={preferTomorrow ? 'lg' : 'md'}
      variant={preferTomorrow ? 'primary' : 'secondary'}
      className="program-hold"
      disabled={!armed}
      onClick={() => {
        onStart?.()
        actions.startProgram(tomorrow)
      }}
      data-testid="program-start-tomorrow"
    >
      {PROGRAM_TEXT.startTomorrow}
    </Button>
  )

  return (
    <>
      {preferTomorrow ? (
        <p className="small muted center" data-testid="program-start-hint">
          {PROGRAM_TEXT.lateHint}
        </p>
      ) : null}
      {preferTomorrow ? [tomorrowButton, todayButton] : [todayButton, tomorrowButton]}
      <p className="tiny faint center" data-testid="program-start-dates">
        {startDatesText(formatDate(today), formatDate(tomorrow))}
      </p>
    </>
  )
}

/* ------------------------------ 목표 목록 ------------------------------ */

const GOAL_ICON: Record<ProgramGoalId, ReactNode> = {
  'w1-signs': <IconSearch />,
  'w1-read-mild': <IconBook />,
  'w1-try-mild': <IconSparkle />,
  'w2-wbtb': <IconAlarm />,
}

/**
 * 주간 목표 목록. 기록으로 알 수 있는 목표는 줄 전체가 버튼이고,
 * 직접 체크하는 목표는 체크 상자와 '열기' 버튼이 나란히 있어요.
 * compact 는 지난 주 목표를 설명 없이 작게 보여 줄 때 씁니다.
 */
export function ProgramGoalList({
  goals,
  compact = false,
  testId,
}: {
  goals: readonly ProgramGoalView[]
  compact?: boolean
  testId: string
}) {
  const navigate = useNavigate()
  return (
    <div className={compact ? 'list program-list program-compact' : 'list program-list'} data-testid={testId}>
      {goals.map((goal) => {
        const rowId = `program-goal-${goal.id}`
        if (goal.manual) {
          return (
            <div key={goal.id} className="list-item" data-testid={rowId} data-done={goal.done ? 'true' : 'false'}>
              <label className="program-check">
                <input
                  type="checkbox"
                  checked={goal.done}
                  aria-label={goalCheckLabel(goal.id)}
                  onChange={(e) => actions.setProgramTaskDone(goal.id, e.target.checked)}
                  data-testid={`${rowId}-check`}
                />
                <IconCheck />
              </label>
              <button
                type="button"
                className="program-goal-open"
                onClick={() => navigate(goal.route)}
                data-testid={`${rowId}-open`}
              >
                <span className="grow program-row-text">
                  <span className="h3">{goal.title}</span>
                  {compact ? null : <span className="small muted">{goal.detail}</span>}
                </span>
                {goal.done ? <Badge variant="success">{PROGRAM_TEXT.doneBadge}</Badge> : null}
                <IconChevron className="chevron" />
              </button>
            </div>
          )
        }
        // 설명을 뺀 작은 줄에서는 '1/3' 같은 진행 수치를 오른쪽에 대신 보여 줍니다.
        const badge = goal.optional ? (
          <Badge variant="neutral">{PROGRAM_TEXT.optionalBadge}</Badge>
        ) : compact && goal.progress ? (
          <Badge variant="neutral">
            {goal.progress.current}/{goal.progress.target}
          </Badge>
        ) : undefined
        return (
          <ProgramRow
            key={goal.id}
            icon={GOAL_ICON[goal.id]}
            title={goal.title}
            detail={compact ? undefined : goal.detail}
            done={goal.done}
            badge={badge}
            onClick={() => navigate(goal.route)}
            testId={rowId}
          />
        )
      })}
    </div>
  )
}

/* ------------------------------ 14일 칸 ------------------------------ */

function dayMark(cell: ProgramDayCell): ProgramDayMark {
  if (cell.state === 'future') return 'future'
  if (cell.state === 'today') return 'today'
  if (cell.tasksDone >= cell.tasksTotal) return 'done'
  return cell.tasksDone > 0 ? 'partial' : 'none'
}

const LEGEND: readonly ProgramDayMark[] = ['done', 'partial', 'none', 'today']

/** 14일을 일주일씩 두 줄로. 칸마다 일차와 그날 마친 할 일 수를 보여 줍니다. */
export function ProgramDayGrid({ days }: { days: readonly ProgramDayCell[] }) {
  return (
    <div className="stack" data-testid="program-grid">
      {WEEKS.map((week) => (
        <div key={week} className="program-grid-week">
          <span className="tiny faint">{PROGRAM_WEEKS[week].label}</span>
          <ol className="program-grid-row">
            {days
              .filter((cell) => cell.week === week)
              .map((cell) => {
                const mark = dayMark(cell)
                return (
                  <li key={cell.day} className="program-day" data-mark={mark} data-testid={`program-day-${cell.day}`}>
                    <span
                      className="program-day-inner"
                      role="img"
                      aria-label={dayCellLabel(cell.day, formatDate(cell.date), mark, cell.tasksDone, cell.tasksTotal)}
                    >
                      <span className="program-day-number">{cell.day}</span>
                      <span className="program-day-count">
                        {mark === 'future' ? '' : `${cell.tasksDone}/${cell.tasksTotal}`}
                      </span>
                    </span>
                  </li>
                )
              })}
          </ol>
        </div>
      ))}
      {/* 칸마다 읽어 주는 말이 따로 있으므로 범례는 화면 낭독기에서 건너뜁니다. */}
      <div className="program-legend" aria-hidden="true">
        {LEGEND.map((mark) => (
          <span key={mark} className="program-legend-item">
            <span className="program-legend-swatch" data-mark={mark} />
            {dayMarkText(mark)}
          </span>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------ 요약 ------------------------------ */

/** 두 주의 내 기록을 나란히 보여 줍니다. 숫자만 보여 주고 까닭은 말하지 않아요. */
export function ProgramSummary({ weeks }: { weeks: readonly ProgramWeekSummary[] }) {
  return (
    <Card testId="program-summary">
      {weeks.map((summary) => {
        const copy = PROGRAM_WEEKS[summary.week]
        return (
          <div key={summary.week} className="stack-sm" data-testid={`program-summary-week-${summary.week}`}>
            <div className="row">
              <Badge>{copy.label}</Badge>
              <span className="small muted">
                {formatDate(summary.startDate)} ~ {formatDate(summary.endDate)}
              </span>
            </div>
            <div className="h3" data-testid={`program-summary-dreams-${summary.week}`}>
              {weekDreamsText(summary)}
            </div>
            <div className="tiny faint" data-testid={`program-summary-dream-dates-${summary.week}`}>
              {weekDreamsRangeText(formatDate(summary.dreamsFrom), formatDate(summary.dreamsTo))}
            </div>
            <div className="small muted" data-testid={`program-summary-effort-${summary.week}`}>
              {weekEffortText(summary, PROGRAM_WEEK_DAYS)}
            </div>
          </div>
        )
      })}
      <p className="tiny faint">
        {PROGRAM_TEXT.summaryDreamsNote} {PROGRAM_TEXT.summaryNote}
      </p>
    </Card>
  )
}
