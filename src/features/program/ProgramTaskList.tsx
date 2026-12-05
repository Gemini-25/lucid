/** 오늘 할 일 목록. 프로그램 화면과 홈 카드가 같은 줄을 씁니다. */
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconBook, IconCheck, IconChevron, IconEye, IconSparkle } from '../../components/icons'
import { Badge } from '../../components/ui'
import { PROGRAM_TEXT } from '../../content/program'
import type { ProgramTaskId, ProgramTaskView } from '../../lib/program'
import './program.css'

const TASK_ICON: Record<ProgramTaskId, ReactNode> = {
  journal: <IconBook />,
  rc: <IconEye />,
  mild: <IconSparkle />,
}

/**
 * 누르면 해당 화면이 열리는 한 줄. 홈의 '오늘의 루틴' 줄과 같은 모양이에요.
 * `.list.program-list` 안에 넣어 씁니다.
 */
export function ProgramRow({
  icon,
  title,
  detail,
  done,
  badge,
  onClick,
  testId,
}: {
  icon: ReactNode
  title: string
  /** 제목 아래 한 줄 설명 (생략하면 제목만) */
  detail?: string
  done: boolean
  /** 아직 마치지 않았을 때 오른쪽에 보여 줄 표시 (예: '선택') */
  badge?: ReactNode
  onClick: () => void
  testId: string
}) {
  return (
    <button type="button" className="list-item" onClick={onClick} data-testid={testId} data-done={done ? 'true' : 'false'}>
      <span className={done ? 'list-icon program-done' : 'list-icon'}>{done ? <IconCheck /> : icon}</span>
      <span className="grow program-row-text">
        <span className="h3">{title}</span>
        {detail ? <span className="small muted">{detail}</span> : null}
      </span>
      {done ? <Badge variant="success">{PROGRAM_TEXT.doneBadge}</Badge> : badge}
      <IconChevron className="chevron" />
    </button>
  )
}

export function ProgramTaskList({ tasks }: { tasks: readonly ProgramTaskView[] }) {
  const navigate = useNavigate()
  return (
    <div className="list program-list" data-testid="program-tasks">
      {tasks.map((task) => (
        <ProgramRow
          key={task.id}
          icon={TASK_ICON[task.id]}
          title={task.title}
          detail={task.detail}
          done={task.done}
          onClick={() => navigate(task.route)}
          testId={`program-task-${task.id}`}
        />
      ))}
    </div>
  )
}
