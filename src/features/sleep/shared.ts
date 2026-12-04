/** 수면 화면들이 함께 쓰는 순수 계산 함수 모음 */
import { formatDuration, formatTime } from '../../lib/dates'
import { MINUTE } from '../../lib/schedule'
import type { SleepSession } from '../../lib/types'

export type SleepEventKind = 'wbtb' | 'cue'

export interface SleepEvent {
  at: number
  kind: SleepEventKind
}

export const SLEEP_EVENT_LABEL: Record<SleepEventKind, string> = {
  wbtb: 'WBTB 알람',
  cue: '소리 신호',
}

/**
 * 수면 모드에서 꿈을 메모하러 갈 때 함께 넘기는 라우터 옵션.
 * 꿈 일기 편집 화면이 이 표시를 보면, 저장한 뒤 상세 화면 대신 원래 화면으로 돌아옵니다.
 */
export const NOTE_NAV = { state: { returnAfterSave: true } } as const

export const NO_ALARM_LEFT_TEXT = '남은 알람이 없어요'

export const ALARMS_BLOCKED_TEXT =
  '알림이 꺼져 있어서 알람이 울리지 않아요. 휴대폰 설정에서 루시드의 알림을 허용해 주세요.'

function isTime(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}

/** WBTB 알람과 소리 신호를 시간순으로 한 줄로 세웁니다. */
export function buildEvents(wbtbAt: number | null, cueTimes: readonly number[] | null | undefined): SleepEvent[] {
  const events: SleepEvent[] = []
  if (isTime(wbtbAt)) events.push({ at: wbtbAt, kind: 'wbtb' })
  for (const t of cueTimes ?? []) {
    if (isTime(t)) events.push({ at: t, kind: 'cue' })
  }
  return events.sort((a, b) => a.at - b.at)
}

/**
 * 앞으로 울릴 가장 가까운 알람.
 * WBTB 알람은 아직 깨지 않았고 예정 시각이 남아 있을 때만 포함합니다.
 */
export function getNextEvent(session: SleepSession, now: number): SleepEvent | null {
  const wbtbAt = session.wbtbWokeAt === null ? session.wbtbAt : null
  const upcoming = buildEvents(wbtbAt, session.cueTimes).filter((e) => e.at > now)
  return upcoming.length > 0 ? upcoming[0] : null
}

/** '오전 4:30 · WBTB 알람' */
export function formatEvent(event: SleepEvent): string {
  return `${formatTime(event.at)} · ${SLEEP_EVENT_LABEL[event.kind]}`
}

/** 다음 알람 한 줄 설명. 없으면 '남은 알람이 없어요' */
export function nextEventText(session: SleepSession, now: number): string {
  const next = getNextEvent(session, now)
  return next ? formatEvent(next) : NO_ALARM_LEFT_TEXT
}

/** 두 시각 사이의 분 (음수 없음, 내림) */
export function minutesBetween(from: number, to: number): number {
  const diff = to - from
  if (!Number.isFinite(diff) || diff <= 0) return 0
  return Math.floor(diff / MINUTE)
}

/** 수면 시작부터 지금까지 '2시간 10분' */
export function elapsedText(startedAt: number, now: number): string {
  return formatDuration(minutesBetween(startedAt, now))
}
