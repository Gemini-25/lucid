/**
 * 훈련 탭. 낮 동안 하는 현실 확인과 잠들기 전에 하는 세션(MILD, SSILD, 소리 신호 훈련)으로 들어가는 입구예요.
 * 각 세션 화면은 같은 폴더의 파일에 있고, App.tsx 가 이 파일에서 이름으로 가져갑니다.
 */
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconBook, IconChevron, IconEye, IconHand, IconSound, IconSparkle } from '../../components/icons'
import { Badge, Card, ProgressBar, Screen, SectionTitle, useNow } from '../../components/ui'
import { TECHNIQUES, type EvidenceLevel, type TechniqueId } from '../../content/techniques'
import { activityDayKey, formatRelativeDate } from '../../lib/dates'
import { realityChecksOn } from '../../lib/stats'
import { useStore } from '../../lib/store'
import { PRACTICE_LABEL, type PracticeLog, type PracticeType } from '../../lib/types'
import { ProgramEntryCard } from '../program/ProgramEntryCard'
import './practice.css'

export { CueTrainingScreen } from './CueTrainingScreen'
export { MildScreen } from './MildScreen'
export { RealityCheckScreen } from './RealityCheckScreen'
export { SsildScreen } from './SsildScreen'

interface PracticeItem {
  type: PracticeType
  techniqueId: TechniqueId
  to: string
  testId: string
  /** 언제 하면 좋은지 */
  when: string
  icon: ReactNode
}

const ITEMS: readonly PracticeItem[] = [
  {
    type: 'reality-check',
    techniqueId: 'reality-check',
    to: '/practice/reality-check',
    testId: 'practice-rc',
    when: '낮 동안',
    icon: <IconHand />,
  },
  {
    type: 'mild',
    techniqueId: 'mild',
    to: '/practice/mild',
    testId: 'practice-mild',
    when: '잠들기 직전 또는 WBTB 후',
    icon: <IconSparkle />,
  },
  {
    type: 'ssild',
    techniqueId: 'ssild',
    to: '/practice/ssild',
    testId: 'practice-ssild',
    when: 'WBTB 후',
    icon: <IconEye />,
  },
  {
    type: 'cue-training',
    techniqueId: 'cue',
    to: '/practice/cue-training',
    testId: 'practice-cue',
    when: '잠들기 직전',
    icon: <IconSound />,
  },
]

const EVIDENCE: Record<EvidenceLevel, { label: string; variant: 'success' | 'primary' | 'neutral' }> = {
  strong: { label: '근거 강함', variant: 'success' },
  moderate: { label: '근거 보통', variant: 'primary' },
  limited: { label: '근거 제한적', variant: 'neutral' },
}

interface Usage {
  count: number
  lastAt: number | null
}

function usageByType(practice: readonly PracticeLog[]): Record<PracticeType, Usage> {
  const out: Record<PracticeType, Usage> = {
    'reality-check': { count: 0, lastAt: null },
    mild: { count: 0, lastAt: null },
    ssild: { count: 0, lastAt: null },
    'cue-training': { count: 0, lastAt: null },
  }
  for (const log of practice) {
    const u = out[log.type]
    if (!u) continue
    u.count++
    if (u.lastAt === null || log.at > u.lastAt) u.lastAt = log.at
  }
  return out
}

/** '총 3번 · 마지막 오늘'. 오늘·어제는 위의 '오늘 현실 확인' 과 같은 하루(새벽 4시에 바뀜)로 셉니다. */
function usageText(u: Usage, today: string): string {
  if (u.count <= 0 || u.lastAt === null) return '아직 안 해봤어요'
  return `총 ${u.count}번 · 마지막 ${formatRelativeDate(activityDayKey(u.lastAt), today)}`
}

export function PracticeScreen() {
  const { settings, practice } = useStore()
  const navigate = useNavigate()
  // 새벽 4시를 넘기면 "오늘" 횟수가 새로 계산되도록 가끔 갱신합니다. (홈, 2주 프로그램과 같은 하루)
  const now = useNow(60_000)

  const target = Math.max(1, settings.rcPerDay)
  const day = activityDayKey(now)
  const today = realityChecksOn(practice, day)
  const reached = today >= target
  const usage = usageByType(practice)

  return (
    <Screen title="훈련" testId="practice-screen">
      <p className="muted">낮에는 현실을 의심하는 습관을, 잠들기 전에는 꿈을 알아차리겠다는 다짐을 길러요.</p>

      <Card variant={reached ? 'gold' : 'highlight'} testId="practice-today">
        <div className="row-between">
          <span className="h3">오늘 현실 확인</span>
          <span className="h2" data-testid="practice-today-count">
            {today} / {target}
          </span>
        </div>
        <ProgressBar value={today / target} gold={reached} label="오늘 현실 확인 진행" />
        <div className="small muted">
          {reached
            ? '오늘 목표를 채웠어요. 생각날 때마다 더 해도 좋아요.'
            : today === 0
              ? '하루 중 틈틈이, 지금이 꿈은 아닌지 진지하게 물어보세요.'
              : `목표까지 ${target - today}번 남았어요.`}
        </div>
      </Card>

      <ProgramEntryCard />

      <SectionTitle>훈련 고르기</SectionTitle>

      {ITEMS.map((item) => {
        const guide = TECHNIQUES.find((t) => t.id === item.techniqueId)
        const evidence = guide ? EVIDENCE[guide.evidence] : undefined
        const tagline = guide?.tagline
        return (
          <Card key={item.type} onClick={() => navigate(item.to)} testId={item.testId}>
            <div className="row">
              <span className="practice-icon" aria-hidden="true">
                {item.icon}
              </span>
              <div className="grow stack-sm">
                <div className="practice-card-title">
                  <span className="h2">{PRACTICE_LABEL[item.type]}</span>
                  {evidence ? <Badge variant={evidence.variant}>{evidence.label}</Badge> : null}
                </div>
                {tagline ? <div className="small muted">{tagline}</div> : null}
              </div>
              <IconChevron className="practice-chevron" />
            </div>
            <div className="practice-card-meta">
              <span>하기 좋은 때 · {item.when}</span>
              <span data-testid={`${item.testId}-usage`}>{usageText(usage[item.type], day)}</span>
            </div>
          </Card>
        )
      })}

      <div className="list">
        <Link to="/more/guide" className="list-item" data-testid="practice-guide">
          <span className="list-icon" aria-hidden="true">
            <IconBook />
          </span>
          <span className="grow h3">기법 가이드 보기</span>
          <IconChevron className="chevron" />
        </Link>
      </div>
    </Screen>
  )
}
