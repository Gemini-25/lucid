import type { CSSProperties } from 'react'
import { fromDateKey } from '../../lib/dates'
import type { WeekStat } from '../../lib/stats'

/** 막대가 가장 클 때의 높이(px) */
const PLOT_PX = 96
/** 쌓인 구간 사이의 틈(px) */
const GAP_PX = 2

function weekLabel(weekStart: string): string {
  const d = fromDateKey(weekStart)
  if (Number.isNaN(d.getTime())) return '-'
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function count(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

interface BarGeometry {
  /** 자각몽이 아닌 꿈 구간 높이 */
  restPx: number
  /** 자각몽 구간 높이 */
  lucidPx: number
}

/** 한 주의 막대 높이를 계산합니다. 전체 높이는 가장 많은 주 대비 비율입니다. */
function barGeometry(total: number, lucid: number, max: number): BarGeometry {
  if (total <= 0 || max <= 0) return { restPx: 0, lucidPx: 0 }
  const l = Math.min(lucid, total)
  let totalPx = Math.max(6, Math.round((total / max) * PLOT_PX))
  if (l <= 0) return { restPx: totalPx, lucidPx: 0 }
  if (l >= total) return { restPx: 0, lucidPx: totalPx }
  // 두 구간이 모두 보이도록 최소 높이를 확보합니다.
  totalPx = Math.max(totalPx, 10)
  const usable = totalPx - GAP_PX
  const lucidPx = Math.min(usable - 3, Math.max(3, Math.round((l / total) * usable)))
  return { restPx: usable - lucidPx, lucidPx }
}

function summarize(weeks: Array<{ label: string; total: number; lucid: number }>): string {
  const total = weeks.reduce((a, w) => a + w.total, 0)
  const lucid = weeks.reduce((a, w) => a + w.lucid, 0)
  if (total === 0) return `최근 ${weeks.length}주 동안 기록한 꿈이 없어요.`
  const parts = weeks.filter((w) => w.total > 0).map((w) => `${w.label} 주 ${w.total}개(자각몽 ${w.lucid}개)`)
  return `최근 ${weeks.length}주 동안 꿈 ${total}개를 기록했고, 그중 자각몽은 ${lucid}개예요. 주별 기록: ${parts.join(', ')}.`
}

/** 주별 꿈 기록 막대 차트 (전체 높이 = 그 주의 꿈, 아래쪽 금색 = 자각몽) */
export function WeeklyChart({ weekly }: { weekly: WeekStat[] }) {
  const weeks = weekly.map((w) => {
    const total = count(w.total)
    return { key: w.weekStart, label: weekLabel(w.weekStart), total, lucid: Math.min(count(w.lucid), total) }
  })
  if (weeks.length === 0) return null
  const max = weeks.reduce((m, w) => Math.max(m, w.total), 0)
  const cols = { '--more-chart-cols': weeks.length } as CSSProperties
  return (
    <div className="more-chart" data-testid="stats-weekly-chart">
      <div role="img" aria-label={summarize(weeks)} className="stack-sm">
        <div className="more-chart-plot" style={cols}>
          {weeks.map((w) => {
            const g = barGeometry(w.total, w.lucid, max)
            return (
              <div key={w.key} className="more-chart-col">
                {w.total > 0 ? (
                  <>
                    <span className="more-chart-value">{w.total}</span>
                    <div className="more-chart-bar">
                      {g.restPx > 0 ? <div className="more-chart-seg" style={{ height: g.restPx }} /> : null}
                      {g.lucidPx > 0 ? (
                        <div className="more-chart-seg more-chart-seg-lucid" style={{ height: g.lucidPx }} />
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            )
          })}
          {max === 0 ? <div className="more-chart-empty">이 기간에 기록한 꿈이 없어요</div> : null}
        </div>
        <div className="more-chart-labels" style={cols}>
          {weeks.map((w, i) => {
            const fromNow = weeks.length - 1 - i
            // 좁은 화면이나 큰 글씨에서도 날짜가 서로 겹치지 않도록, 이번 주부터 한 주 건너 하나씩만 적습니다.
            return (
              <span
                key={w.key}
                className={fromNow === 0 ? 'more-chart-label more-chart-label-now' : 'more-chart-label'}
                data-testid="stats-week-label"
              >
                {fromNow % 2 === 0 ? w.label : null}
              </span>
            )
          })}
        </div>
      </div>
      <div className="row-between">
        <div className="more-chart-legend">
          <span className="more-chart-legend-item">
            <span className="more-chart-swatch" aria-hidden="true" />
            전체
          </span>
          <span className="more-chart-legend-item">
            <span className="more-chart-swatch more-chart-swatch-lucid" aria-hidden="true" />
            자각몽
          </span>
        </div>
        <span className="tiny faint">날짜는 그 주의 월요일이에요</span>
      </div>
    </div>
  )
}
