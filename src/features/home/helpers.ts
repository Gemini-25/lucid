/** 홈 화면에서 쓰는 순수 함수 모음 (화면과 분리해 두어 따로 테스트합니다). */
import { STABILIZATION_TIPS, TECHNIQUES } from '../../content/techniques'
import { formatDuration } from '../../lib/dates'
import type { DreamEntry, PracticeLog, SleepPlan } from '../../lib/types'

/** 시간대별 인사말 (05~11 아침, 11~17 오후, 17~21 저녁, 그 밖은 밤) */
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 11) return '좋은 아침이에요'
  if (hour >= 11 && hour < 17) return '좋은 오후예요'
  if (hour >= 17 && hour < 21) return '좋은 저녁이에요'
  return '편안한 밤 되세요'
}

/** 오늘 밤 계획 한 줄 요약. 예: '5시간 뒤 WBTB 알람 · 6시간 뒤부터 소리 신호 4회' */
export function planSummary(plan: SleepPlan): string {
  const parts: string[] = []
  if (plan.wbtbEnabled) parts.push(`${formatDuration(plan.wbtbAfterMinutes)} 뒤 WBTB 알람`)
  if (plan.cueEnabled) parts.push(`${formatDuration(plan.cueStartAfterMinutes)} 뒤부터 소리 신호 ${plan.cueCount}회`)
  return parts.length > 0 ? parts.join(' · ') : '알람 없이 꿈 일기만'
}

export interface DailyTip {
  text: string
  /** 팁의 출처 (기법 이름 등) */
  source: string
}

function cleanStrings(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const s = item.trim()
    if (s) out.push(s)
  }
  return out
}

/** 모든 기법의 팁 + 자각몽 안정화 팁을 한 목록으로 모읍니다. 내용이 비어 있어도 안전합니다. */
export function collectTips(): DailyTip[] {
  const out: DailyTip[] = []
  if (Array.isArray(TECHNIQUES)) {
    for (const t of TECHNIQUES) {
      if (!t) continue
      const source = (t.shortName || t.name || '').trim() || '오늘의 팁'
      for (const text of cleanStrings(t.tips)) out.push({ text, source })
    }
  }
  for (const text of cleanStrings(STABILIZATION_TIPS)) out.push({ text, source: '자각몽 안정화' })
  return out
}

/** 1월 1일 = 1 인 연중 날짜 번호 (서머타임의 영향을 받지 않도록 UTC 로 계산) */
export function dayOfYear(d: Date): number {
  const n = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000)
  return Number.isFinite(n) ? n : 0
}

/** 날짜마다 하나씩 돌아가며 고르는 오늘의 팁. 팁이 하나도 없으면 null */
export function pickDailyTip(day: Date, tips: DailyTip[] = collectTips()): DailyTip | null {
  if (tips.length === 0) return null
  const index = ((dayOfYear(day) % tips.length) + tips.length) % tips.length
  return tips[index] ?? null
}

/** 꿈 목록에 보여 줄 제목: 제목이 없으면 내용의 첫 줄 */
export function dreamHeadline(dream: Pick<DreamEntry, 'title' | 'content'>): string {
  const title = (dream.title ?? '').trim()
  if (title) return title
  const firstLine = (dream.content ?? '')
    .slice(0, 2000)
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!firstLine) return '제목 없는 꿈'
  const chars = Array.from(firstLine)
  return chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : firstLine
}

/** 최신 날짜 → 최근 작성 순으로 정렬해 앞에서 limit 개 (원본 배열은 건드리지 않습니다) */
export function recentDreams(dreams: readonly DreamEntry[], limit = 3): DreamEntry[] {
  return [...dreams]
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
    .slice(0, Math.max(0, limit))
}

/** [dayStart, dayEnd) 사이에 잠들기 전 훈련(MILD, SSILD, 소리 신호 훈련) 기록이 있는지 */
export function hasBedtimePractice(practice: readonly PracticeLog[], dayStart: number, dayEnd: number): boolean {
  return practice.some(
    (p) =>
      (p.type === 'mild' || p.type === 'ssild' || p.type === 'cue-training') && p.at >= dayStart && p.at < dayEnd,
  )
}
