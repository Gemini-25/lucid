import { useNavigate } from 'react-router-dom'
import { IconChevron } from '../../components/icons'
import { Card } from '../../components/ui'
import { PROGRAM_NAME, PROGRAM_TEXT, entryActiveText, upcomingTitle } from '../../content/program'
import type { ProgramView } from '../../lib/program'
import { useProgramView } from './shared'
import './program.css'

/** 프로그램 상태에 맞는 한 줄 설명과 오른쪽에 적는 말 */
function entryCopy(view: ProgramView | null): { status: string; cta: string | null } {
  if (!view) return { status: PROGRAM_TEXT.entryIntro, cta: null }
  if (view.phase === 'upcoming') return { status: upcomingTitle(view.daysUntilStart, view.startsToday), cta: null }
  if (view.phase === 'finished') return { status: PROGRAM_TEXT.entryFinished, cta: PROGRAM_TEXT.entryResult }
  return {
    status: entryActiveText(view.day, view.tasksDone, view.tasksTotal),
    cta: PROGRAM_TEXT.entryContinue,
  }
}

/** 훈련 탭 카드: 프로그램을 시작하거나 이어서 하는 입구. 항상 보입니다. */
export function ProgramEntryCard() {
  const { view } = useProgramView()
  const navigate = useNavigate()
  const { status, cta } = entryCopy(view)
  return (
    <Card tight onClick={() => void navigate('/practice/program')} testId="practice-program">
      <span className="row" data-phase={view?.phase ?? 'none'} data-testid="practice-program-row">
        <span className="grow program-row-text">
          <span className="h3">{PROGRAM_NAME}</span>
          <span className="small muted" data-testid="practice-program-status">
            {status}
          </span>
        </span>
        {cta ? (
          <span className="program-entry-cta" data-testid="practice-program-cta">
            {cta}
          </span>
        ) : null}
        <IconChevron className="program-chevron" />
      </span>
    </Card>
  )
}
