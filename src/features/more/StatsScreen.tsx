import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Chip, EmptyState, ProgressBar, Screen, Stat, useNow } from '../../components/ui'
import { activityDayKey, formatDate, fromDateKey, toDateKey } from '../../lib/dates'
import { countDreamsWithText, findRecurringWords, RECURRING_WORDS_WINDOW } from '../../lib/signFinder'
import { computeStats, realityChecksOn } from '../../lib/stats'
import { useStore } from '../../lib/store'
import { PRACTICE_LABEL, TECHNIQUE_LABEL, type PracticeType } from '../../lib/types'
import { RecordHeatmap } from './RecordHeatmap'
import { WeeklyChart } from './WeeklyChart'
import { WordCloud } from './WordCloud'
import './more.css'

const PRACTICE_TYPES = Object.keys(PRACTICE_LABEL) as PracticeType[]

function oneDecimal(n: number): string {
  return Number.isFinite(n) ? n.toFixed(1) : '0.0'
}

export function StatsScreen() {
  const data = useStore()
  const navigate = useNavigate()
  // 화면을 켜 둔 채 날짜가 바뀌어도(앱을 밤새 띄워 둔 경우) 오늘 기준으로 다시 계산합니다.
  const now = useNow(60_000)
  const today = toDateKey(now)
  const stats = useMemo(() => computeStats(data, fromDateKey(today)), [data, today])
  // '오늘 현실 확인' 은 홈·훈련 탭·2주 프로그램과 같은 하루(새벽 4시에 바뀜)로 셉니다
  const activityDay = activityDayKey(now)
  const rcToday = useMemo(() => realityChecksOn(data.practice, activityDay), [data.practice, activityDay])
  // 두 편 이상의 꿈에 나온 낱말 (같은 일기로 다시 부르면 지난 계산을 그대로 돌려받아요)
  const words = useMemo(() => findRecurringWords(data.dreams, { minCount: 2, limit: 30 }), [data.dreams])
  // 글이 있는 꿈이 살펴보는 수보다 많으면 최근 꿈만 센 것이라, 낱말 구름이 그렇게 밝혀요
  const windowed = useMemo(() => countDreamsWithText(data.dreams) > RECURRING_WORDS_WINDOW, [data.dreams])

  if (data.dreams.length === 0 && data.practice.length === 0) {
    return (
      <Screen title="통계" back noTabBar testId="stats-screen">
        <div data-testid="stats-empty">
          <EmptyState
            emoji="🌙"
            title="아직 모인 기록이 없어요"
            description="꿈을 기록하거나 훈련을 하면 여기에서 흐름을 볼 수 있어요."
            action={<Button onClick={() => navigate('/journal/new')}>첫 꿈 기록하기</Button>}
          />
        </div>
      </Screen>
    )
  }

  const topSignCount = stats.topSigns[0]?.count ?? 0
  const usedTechniques = stats.techniqueStats.filter((t) => t.dreams > 0)
  const firstLucid = stats.firstLucidDate ? formatDate(stats.firstLucidDate, true) : ''
  const lastLucid = stats.lastLucidDate ? formatDate(stats.lastLucidDate, true) : ''

  return (
    <Screen title="통계" back noTabBar testId="stats-screen">
      <div className="grid-3 more-stat-grid" data-testid="stats-summary">
        <div className="more-contents" data-testid="stat-total">
          <Stat value={stats.totalDreams} label="기록한 꿈" />
        </div>
        <div className="more-contents" data-testid="stat-lucid">
          <Stat value={stats.lucidDreams} label="자각몽" gold />
        </div>
        <div className="more-contents" data-testid="stat-rate">
          <Stat value={`${Math.round(stats.lucidRate * 100)}%`} label="자각몽 비율" />
        </div>
        <div className="more-contents" data-testid="stat-streak">
          <Stat value={`${stats.journalStreak}일`} label="연속 기록" />
        </div>
        <div className="more-contents" data-testid="stat-best-streak">
          <Stat value={`${stats.bestJournalStreak}일`} label="최장 연속" />
        </div>
        <div className="more-contents" data-testid="stat-vividness">
          <Stat value={stats.avgVividness === null ? '-' : oneDecimal(stats.avgVividness)} label="평균 선명도" />
        </div>
      </div>

      <Card testId="stats-weekly">
        <h2 className="h3">최근 {stats.weekly.length}주</h2>
        <WeeklyChart weekly={stats.weekly} />
      </Card>

      <Card testId="stats-heatmap">
        <RecordHeatmap dreams={data.dreams} today={today} />
      </Card>

      {firstLucid || lastLucid ? (
        <Card testId="stats-lucid-dates">
          <h2 className="h3">자각몽 기록</h2>
          {firstLucid ? (
            <div className="row-between">
              <span className="muted">첫 자각몽</span>
              <span>{firstLucid}</span>
            </div>
          ) : null}
          {lastLucid ? (
            <div className="row-between">
              <span className="muted">가장 최근 자각몽</span>
              <span>{lastLucid}</span>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card testId="stats-signs">
        <h2 className="h3">자주 나오는 꿈 신호</h2>
        {stats.topSigns.length === 0 ? (
          <p className="small muted">꿈을 기록할 때 꿈 신호를 적어 두면 자주 나오는 순서로 여기에 모여요.</p>
        ) : (
          stats.topSigns.map((s) => (
            <div key={s.label} className="stack-sm">
              <div className="row-between">
                <span>{s.label}</span>
                <span className="small muted more-nowrap">{s.count}번</span>
              </div>
              <ProgressBar value={topSignCount > 0 ? s.count / topSignCount : 0} label={`${s.label} ${s.count}번`} />
            </div>
          ))
        )}
      </Card>

      <Card testId="stats-tags">
        <h2 className="h3">자주 쓰는 태그</h2>
        {stats.topTags.length === 0 ? (
          <p className="small muted">꿈에 태그를 붙이면 자주 쓰는 태그가 여기에 보여요.</p>
        ) : (
          <div className="row-wrap">
            {stats.topTags.map((t) => (
              <Chip key={t.label}>
                {t.label} · {t.count}
              </Chip>
            ))}
          </div>
        )}
      </Card>

      <Card testId="stats-words">
        <h2 className="h3">자주 나오는 낱말</h2>
        <WordCloud words={words} windowed={windowed} />
      </Card>

      <Card testId="stats-techniques">
        <h2 className="h3">기법별 자각몽</h2>
        {usedTechniques.length === 0 ? (
          <p className="small muted">꿈을 기록할 때 그날 밤 쓴 기법을 표시하면 여기에서 비교해 볼 수 있어요.</p>
        ) : (
          <>
            {usedTechniques.map((t) => {
              const label = TECHNIQUE_LABEL[t.key] ?? t.key
              return (
                <div key={t.key} className="stack-sm" data-testid={`stats-technique-${t.key}`}>
                  <div className="row-between">
                    <span>{label}</span>
                    <span className="small muted">
                      자각몽 {t.lucid} / 기록 {t.dreams}
                    </span>
                  </div>
                  <ProgressBar value={t.rate} gold label={`${label} 자각몽 비율 ${Math.round(t.rate * 100)}%`} />
                </div>
              )
            })}
            <p className="tiny faint">
              내 기록을 모은 숫자예요. 그 기법 덕분에 자각몽을 꿨다는 증거는 아니니 참고로만 봐 주세요.
            </p>
          </>
        )}
      </Card>

      <Card testId="stats-practice">
        <h2 className="h3">훈련 횟수</h2>
        {PRACTICE_TYPES.map((type) => (
          <div key={type} className="row-between" data-testid={`stats-practice-${type}`}>
            <span className="muted">{PRACTICE_LABEL[type]}</span>
            <span className="more-nowrap">{stats.practiceCounts[type] ?? 0}회</span>
          </div>
        ))}
        <hr className="divider" />
        <div className="row-between" data-testid="stats-rc-today">
          <span className="muted">오늘 현실 확인</span>
          <span className="more-nowrap">{rcToday}회</span>
        </div>
        <div className="row-between" data-testid="stats-rc-avg">
          <span className="muted">7일 평균 현실 확인</span>
          <span className="more-nowrap">하루 {oneDecimal(stats.rcDailyAvg7)}회</span>
        </div>
        <div className="row-between" data-testid="stats-nights">
          <span className="muted">수면 모드로 잔 밤</span>
          <span className="more-nowrap">{stats.nights}번</span>
        </div>
      </Card>
    </Screen>
  )
}
