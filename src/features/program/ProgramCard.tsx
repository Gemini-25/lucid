import { useNavigate } from 'react-router-dom'
import { IconChevron } from '../../components/icons'
import { Button, Card } from '../../components/ui'
import { PROGRAM_TEXT, PROGRAM_WEEKS, homeTitleText, homeUpcomingText, summaryLine } from '../../content/program'
import { PROGRAM_HOME_RESULT_DAYS } from '../../lib/program'
import { ProgramTaskList } from './ProgramTaskList'
import { useProgramView } from './shared'
import './program.css'

/**
 * 홈 화면 카드: 프로그램이 진행 중(또는 막 끝남)일 때 오늘 할 일을 보여 줍니다. 그 밖에는 아무것도 그리지 않아요.
 * 진행 중에는 홈이 '오늘의 루틴' 을 숨기므로, 이 카드의 할 일 줄이 그 자리를 대신합니다.
 */
export function ProgramCard() {
  const { view } = useProgramView()
  const navigate = useNavigate()
  if (!view) return null
  const open = (): void => {
    void navigate('/practice/program')
  }

  if (view.phase === 'upcoming') {
    return (
      <Card tight onClick={open} testId="home-program-upcoming">
        <span className="row">
          <span className="grow small">{homeUpcomingText(view.daysUntilStart, view.startsToday)}</span>
          <IconChevron className="program-chevron" />
        </span>
      </Card>
    )
  }

  if (view.phase === 'finished') {
    // 마친 지 오래됐으면 홈에서는 내립니다. (훈련 탭의 카드로는 계속 결과를 볼 수 있어요)
    if (view.daysSinceEnd > PROGRAM_HOME_RESULT_DAYS) return null
    return (
      <Card tight testId="home-program-finished">
        <div className="row-between">
          <div className="grow">
            <div className="h3">{PROGRAM_TEXT.homeFinished}</div>
            <div className="small muted" data-testid="home-program-summary">
              {summaryLine(view.weeks)}
            </div>
          </div>
          <Button variant="secondary" className="program-nowrap" onClick={open} data-testid="home-program-result">
            {PROGRAM_TEXT.homeResult}
          </Button>
        </div>
      </Card>
    )
  }

  const week = PROGRAM_WEEKS[view.week]
  return (
    <Card testId="home-program">
      <div className="row-between">
        <div className="grow">
          <div className="small muted">
            {week.label} · {week.title}
          </div>
          <div className="h2" data-testid="home-program-title">
            {homeTitleText(view.day)}
          </div>
        </div>
        <span className="h3 program-nowrap" data-testid="home-program-count">
          {view.tasksDone}/{view.tasksTotal}
        </span>
      </div>
      <ProgramTaskList tasks={view.tasks} />
      <Button variant="secondary" block onClick={open} data-testid="home-program-open">
        {PROGRAM_TEXT.homeOpen}
      </Button>
    </Card>
  )
}
