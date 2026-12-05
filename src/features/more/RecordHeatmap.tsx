import { useMemo, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui'
import { dayStats, heatLevel, heatmapMonthLabels, heatmapSummary, heatmapWeeks } from '../../lib/calendar'
import type { DreamEntry } from '../../lib/types'
import { CALENDAR_PATH } from '../journal/journal-utils'

/** 그리는 주(열)의 수 */
const HEATMAP_WEEKS = 26

/** 일요일이 맨 위인 일곱 줄 가운데 이름을 적는 줄 */
const ROW_LABELS = ['', '월', '', '수', '', '금', ''] as const
const LEGEND = ['없음', '1편', '2편', '3편 이상'] as const

function monthDay(key: string): string {
  return `${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일`
}

/**
 * 최근 26주 기록 히트맵. 한 칸이 하루, 세로 한 줄이 한 주(일요일이 맨 위)이고 맨 오른쪽이 이번 주입니다.
 * 칸은 작아서 누를 수 없어요. 숫자는 위의 문장이 전하고, 날마다의 기록은 '달력에서 보기' 로 엽니다.
 */
export function RecordHeatmap({ dreams, today }: { dreams: readonly DreamEntry[]; today: string }) {
  const navigate = useNavigate()
  const weeks = useMemo(() => heatmapWeeks(today, HEATMAP_WEEKS), [today])
  const stats = useMemo(() => dayStats(dreams), [dreams])
  const labels = useMemo(() => heatmapMonthLabels(weeks), [weeks])
  const sum = useMemo(() => heatmapSummary(weeks, stats, today), [weeks, stats, today])
  const from = monthDay(weeks[0][0])
  const text =
    sum.dreams === 0
      ? `${from}부터 오늘까지 기록한 꿈이 없어요.`
      : `${from}부터 오늘까지 ${sum.totalDays}일 가운데 ${sum.days}일에 꿈을 기록했어요. ${
          sum.lucidDays > 0 ? `자각몽을 꾼 날은 ${sum.lucidDays}일이에요.` : '자각몽을 꾼 날은 아직 없어요.'
        }`
  const cols = { '--more-heat-cols': weeks.length } as CSSProperties
  return (
    <div className="more-heat">
      <h2 className="h3">최근 {weeks.length}주 기록</h2>
      <p className="small muted" data-testid="stats-heatmap-summary">
        {text}
      </p>
      {/*
        182칸과 색 설명은 화면 낭독기에 하나씩 읽히지 않게 숨깁니다. 같은 내용은 위 문장이 숫자로 전하고,
        날마다의 기록은 아래 버튼으로 여는 달력에서 볼 수 있어요.
      */}
      <div className="more-heat-visual" aria-hidden="true">
        <div className="more-heat-plot" style={cols} data-testid="stats-heatmap-plot">
          <div className="more-heat-months">
            {labels.map((label, i) => (
              <span key={weeks[i][0]} className="more-heat-month" data-testid="stats-heatmap-month">
                {label}
              </span>
            ))}
          </div>
          <div className="more-heat-days">
            {ROW_LABELS.map((label, i) => (
              <span key={i}>{label}</span>
            ))}
          </div>
          <div className="more-heat-grid">
            {weeks.map((column) =>
              column.map((key) => {
                const future = key > today
                const stat = future ? undefined : stats.get(key)
                return (
                  <span
                    key={key}
                    className="more-heat-cell"
                    data-testid="stats-heatmap-cell"
                    data-date={key}
                    data-level={future ? undefined : heatLevel(stat?.count ?? 0)}
                    data-lucid={stat !== undefined && stat.lucid > 0 ? 'true' : undefined}
                    data-future={future ? 'true' : undefined}
                  />
                )
              }),
            )}
          </div>
        </div>
        <div className="more-heat-legend" data-testid="stats-heatmap-legend">
          {LEGEND.map((label, level) => (
            <span key={label} className="more-heat-legend-item">
              <span className="more-heat-cell" data-level={level} />
              {label}
            </span>
          ))}
          <span className="more-heat-legend-item">
            <span className="more-heat-cell" data-level={1} data-lucid="true" />
            자각몽을 꾼 날
          </span>
        </div>
        <p className="tiny muted" data-testid="stats-heatmap-caption">
          한 칸이 하루, 세로 한 줄이 한 주(일~토)예요. 맨 오른쪽이 이번 주예요.
        </p>
      </div>
      <Button variant="secondary" block data-testid="stats-heatmap-open" onClick={() => navigate(CALENDAR_PATH)}>
        달력에서 보기
      </Button>
    </div>
  )
}
