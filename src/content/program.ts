/**
 * 2주 훈련 프로그램의 문구.
 *
 * - 프로그램은 앱에 이미 있는 기능(꿈 일기, 현실 확인, MILD, WBTB)을 하루 할 일로 묶어 줄 뿐이에요.
 *   새 기법도, 새 알림도 더하지 않아요.
 * - 연구에 관한 문장은 content/techniques.ts 에 이미 있는 문장을 그대로 옮기거나 가깝게 풀어 쓴 것만 넣어요.
 *   새 수치를 더하지 않고, 이 프로그램 자체가 연구로 확인됐다고 말하지 않아요.
 * - 결과를 약속하지 않아요. 요약은 내 기록의 숫자만 보여 주고, 무엇 때문인지는 말하지 않아요.
 */
import type { ProgramGoalId, ProgramProgress, ProgramTaskId, ProgramWeek, ProgramWeekSummary } from '../lib/program'
import { SAFETY_NOTES } from './techniques'

export const PROGRAM_NAME = '2주 훈련 프로그램'
const PROGRAM_SHORT_NAME = '2주 프로그램'

/* ------------------------------ 소개 ------------------------------ */

export const PROGRAM_INTRO = {
  lead: '무엇부터 할지 모르겠다면, 2주 동안 하루씩 따라 해 보세요.',
  what: [
    '꿈 일기, 현실 확인, MILD처럼 앱에 이미 있는 것들을 하루 할 일로 묶어 둔 계획이에요. 새로운 기법이나 알림이 더해지지는 않아요.',
    '완료 표시는 내 기록을 보고 저절로 채워져요. 꿈을 기록하고 훈련을 하면 그날 할 일이 체크돼요.',
  ],
  /** 하루가 바뀌는 시각 안내 */
  dayRule:
    '프로그램의 하루는 새벽 4시에 바뀌어요. 자정을 넘겨 잠들기 전에 한 훈련도 그날 몫으로 세어져요. 수면 모드를 켜 둔 채 자다 깨서 한 MILD는 새벽 4시가 지나도 그 밤의 몫이에요.',
} as const

export const PROGRAM_WEEKS: Record<ProgramWeek, { label: string; title: string; description: string }> = {
  1: {
    label: '1주차',
    title: '기록과 관찰',
    description: '밤에는 평소처럼 자고, 아침마다 꿈을 적으면서 낮에는 현실 확인을 해요.',
  },
  2: {
    label: '2주차',
    title: '기법 더하기',
    description: '꿈 일기와 현실 확인은 그대로 이어 가고, 잠들기 전에 MILD를 더해요.',
  },
}

/** 소개의 주차별 개요에서 쓰는 작은 제목 */
export const PROGRAM_OUTLINE_LABEL = {
  daily: '매일',
  goals: '이번 주 목표',
  optionalGoals: '선택 목표',
} as const

/**
 * techniques.ts 의 '자주 묻는 질문' 에 있는 문장을 그대로 옮긴 것이에요.
 * (그 파일의 문장이 바뀌면 program.test.ts 가 알려 줍니다)
 */
export const PROGRAM_STUDY_QUOTE =
  '호주 연구에서는 현실 확인, WBTB, MILD를 함께 일주일 연습한 사람의 53%가 그 주에 한 번 이상 자각몽을 꿨어요(연습 전 주에는 28%).'

/** 왜 이런 순서인지, 그리고 이 프로그램이 연구와 어떻게 다른지 */
export const PROGRAM_EVIDENCE = {
  title: '왜 이 순서인가요',
  paragraphs: [
    '가이드에 나오는 호주 연구는 기법을 연습하기 전 한 주와 연습한 한 주를 견줘 봤어요. 이 프로그램도 두 주로 나눠, 첫 주에는 꿈을 기록하며 살펴보고 둘째 주에 MILD를 더해요.',
    PROGRAM_STUDY_QUOTE,
    '다만 연구의 방식 그대로는 아니에요. 현실 확인은 첫 주부터 하고, MILD의 효과를 확인한 대규모 연구 두 편은 모두 WBTB와 함께 진행됐는데 여기서는 잠을 덜 끊도록 WBTB를 여유 있는 이틀 밤의 선택 목표로만 두었어요. 그래서 이 프로그램 자체가 연구로 확인된 것은 아니에요.',
  ],
  /** 결과에 대한 솔직한 안내 (소개와 진행 화면에서 함께 씁니다) */
  honest: '결과는 사람마다 달라요. 2주를 다 채워도 자각몽을 꾸지 못할 수 있어요.',
} as const

/* ------------------------------ 안전 안내 ------------------------------ */

/** 안전 안내(SAFETY_NOTES)에서 해당 낱말이 든 줄을 그대로 가져옵니다. 문구를 여기서 다시 쓰지 않기 위함이에요. */
function safetyNotes(keyword: string): string[] {
  return SAFETY_NOTES.filter((note) => note.includes(keyword)).slice(0, 1)
}

/** 프로그램을 시작하기 전에 보여 주는 안전 안내 (가이드의 안전 안내 중 이 프로그램과 바로 닿는 줄) */
export const PROGRAM_SAFETY_TITLE = '시작하기 전에'
export const PROGRAM_SAFETY: readonly string[] = [
  ...safetyNotes('전문가와 상의'),
  ...safetyNotes('전체 수면 시간'),
  ...safetyNotes('바로 멈추고'),
]
export const PROGRAM_SAFETY_MORE = '안전 안내 전체 보기'

/** WBTB 목표 옆에 늘 함께 보여 주는 안내: 가이드의 안전 안내 문장 그대로 */
export const PROGRAM_WBTB_SAFETY: string = safetyNotes('WBTB는 잠을 끊는')[0] ?? ''

/** WBTB 목표가 어떻게 세어지는지 */
export const PROGRAM_WBTB_HOW = '수면 탭에서 WBTB 알람을 켜고 자요. 알람으로 깨서 앱을 열면 그 밤이 저절로 세어져요.'

/* ------------------------------ 매일 할 일 ------------------------------ */

export const TASK_TITLE: Record<ProgramTaskId, string> = {
  journal: '꿈 일기 쓰기',
  rc: '현실 확인',
  mild: '잠들기 전 MILD',
}

/** 할 일 한 줄 설명. 횟수를 세는 과제는 'n/목표회' 를 함께 보여 줍니다. */
export function taskDetail(id: ProgramTaskId, done: boolean, progress: ProgramProgress | null): string {
  if (id === 'journal') return done ? '오늘 아침의 꿈을 기록했어요' : '눈을 뜨면 바로 적어요. 장면 하나만 적어도 괜찮아요'
  if (id === 'rc') {
    const count = progress ? `${progress.current}/${progress.target}회` : ''
    if (done) return count ? `${count} · 오늘 목표를 채웠어요` : '오늘 목표를 채웠어요'
    return count || '틈틈이, 지금이 꿈은 아닌지 물어봐요'
  }
  return done ? '오늘 MILD를 마쳤어요' : '잠자리에 누워 다짐을 되뇌어요'
}

/* ------------------------------ 주간 목표 ------------------------------ */

export const GOAL_TITLE: Record<ProgramGoalId, string> = {
  'w1-signs': '내 꿈 신호 3개 정하기',
  'w1-read-mild': 'MILD 가이드 읽기',
  'w1-try-mild': 'MILD 한 번 연습해 보기',
  'w2-wbtb': 'WBTB를 이틀 밤 해 보기',
}

/** 목표 한 줄 설명 */
export function goalDetail(id: ProgramGoalId, done: boolean, progress: ProgramProgress | null): string {
  const count = progress ? `${progress.current}/${progress.target}` : ''
  switch (id) {
    case 'w1-signs':
      return done ? '내 꿈 신호를 정했어요' : `${count}개 · 일기에 자주 나오는 것에서 골라요`
    case 'w1-read-mild':
      return done ? '읽었어요' : '2주차에 더할 기법이에요. 읽은 뒤에 체크해 주세요'
    case 'w1-try-mild':
      return done ? 'MILD를 연습해 봤어요' : '2주차가 오기 전에 한 번 따라 해 봐요'
    case 'w2-wbtb':
      return done ? `${count}밤 · 이틀 밤을 해 봤어요` : `${count}밤 · 선택 목표예요. 건너뛰어도 괜찮아요`
  }
}

/** 직접 체크하는 목표의 체크 상자 이름 (화면 낭독기용) */
export function goalCheckLabel(id: ProgramGoalId): string {
  return `${GOAL_TITLE[id]} 완료로 표시`
}

/* ------------------------------ 화면 문구 ------------------------------ */

export const PROGRAM_TEXT = {
  /** 마친 할 일·목표 옆의 표시 */
  doneBadge: '완료',
  /** 선택 목표 옆의 표시 */
  optionalBadge: '선택',
  /** 진행 막대의 이름 (화면 낭독기용) */
  progressLabel: '프로그램 진행',
  /** 시작 전 안내에서 시작 날짜 앞에 적는 말 */
  firstDay: '1일차',

  outlineTitle: '2주 동안 하는 일',
  todayTitle: '오늘 할 일',
  goalsTitle: '이번 주 목표',
  pastGoalsTitle: '1주차 목표',
  gridTitle: '14일 진행',
  gridHint: '빠진 날이 있어도 괜찮아요. 오늘 할 일만 보면 돼요.',
  summaryTitle: '내 2주 기록',
  /** 요약의 꿈 수·꿈을 기록한 날과 마친 할 일을 어느 날로 세는지 */
  summaryDreamsNote:
    '꿈 수와 꿈을 기록한 날은 그 주의 밤을 보내고 맞은 아침의 날짜로 세요. 그래서 마지막 밤 다음 날 아침의 꿈도 2주차에 들어가요. 마친 할 일은 주차 옆에 적힌 그 주의 날짜로 세요.',
  /** 요약 아래에 붙이는 말: 숫자의 뜻을 부풀리지 않기 위함 */
  summaryNote: '두 주의 내 기록을 나란히 둔 것이에요. 숫자가 다른 까닭이 프로그램 때문인지는 알 수 없어요.',

  startToday: '오늘부터 시작',
  startTomorrow: '내일부터 시작',
  /** 저녁 6시 ~ 새벽 4시에 내일부터 시작하기를 먼저 권하는 까닭 */
  lateHint: '오늘은 얼마 남지 않았어요. 내일부터 시작하면 1일차를 아침부터 채울 수 있어요.',
  startedToday: '프로그램을 시작했어요. 오늘 할 일부터 해 보세요',

  upcomingBody: '시작하는 날 아침, 눈을 뜨면 꿈부터 적어 보세요. 그날부터 오늘 할 일이 여기에 보여요.',
  startNow: '오늘부터로 바꾸기',
  cancelStart: '시작 취소',
  cancelled: '시작을 취소했어요',

  rcOffTitle: '현실 확인 알림이 꺼져 있어요',
  rcOffBody: '알림 없이 생각날 때 직접 해도 괜찮아요. 알림을 받고 싶다면 설정에서 켤 수 있어요.',
  rcOffAction: '설정 열기',

  quit: '프로그램 그만두기',
  quitTitle: '프로그램을 그만둘까요?',
  quitMessage: '프로그램의 진행 표시만 사라져요. 꿈 일기와 훈련 기록은 그대로 남아요.',
  quitConfirm: '그만두기',
  quitCancel: '계속하기',
  quitDone: '프로그램을 그만뒀어요. 기록은 그대로 남아 있어요',

  finishedTitle: '2주를 마쳤어요',
  closing:
    '2주가 지났어요. 자각몽을 꿨든 아니든 괜찮아요. 결과는 사람마다 달라요. 잘 맞았던 것만 골라 평소처럼 이어 가도 좋고, 쉬었다가 다시 해 봐도 좋아요.',
  restartTitle: '한 번 더 해 볼까요?',
  restartBody: '다시 시작하면 1일차부터 새로 세요. 이 결과 화면은 사라지지만 꿈 일기와 훈련 기록은 그대로 남아요.',
  restart: '다시 시작하기',
  closeHint: '닫으면 이 결과 화면이 사라져요. 꿈 일기와 훈련 기록은 그대로 남아요.',
  close: '닫기',

  homeOpen: '전체 보기',
  homeFinished: '2주 프로그램을 마쳤어요',
  homeResult: '결과 보기',

  entryIntro: PROGRAM_INTRO.lead,
  entryContinue: '이어서 하기',
  entryFinished: '2주를 마쳤어요. 내 기록을 확인해 보세요',
  entryResult: '결과 보기',
} as const

/** 시작 버튼 아래에 적는 날짜: '오늘 12월 4일 (금) · 내일 12월 5일 (토)' */
export function startDatesText(todayText: string, tomorrowText: string): string {
  return `오늘 ${todayText} · 내일 ${tomorrowText}`
}

/** '3일차 / 14일' */
export function dayOfTotalText(day: number, total: number): string {
  return `${day}일차 / ${total}일`
}

/** 홈 카드의 제목: '2주 프로그램 · 3일차' */
export function homeTitleText(day: number): string {
  return `${PROGRAM_SHORT_NAME} · ${day}일차`
}

/**
 * 시작 전 안내 제목: '내일부터 시작해요' / '3일 뒤에 시작해요'.
 * startsToday(달력으로는 이미 시작 날짜인 자정 ~ 새벽 4시)면 '새벽 4시에 시작해요'.
 */
export function upcomingTitle(daysUntilStart: number, startsToday: boolean): string {
  if (startsToday) return '새벽 4시에 시작해요'
  return daysUntilStart <= 1 ? '내일부터 시작해요' : `${daysUntilStart}일 뒤에 시작해요`
}

/** 홈 화면의 시작 전 한 줄 (startsToday 는 upcomingTitle 과 같아요) */
export function homeUpcomingText(daysUntilStart: number, startsToday: boolean): string {
  if (startsToday) return `새벽 4시에 ${PROGRAM_SHORT_NAME}이 시작돼요`
  return daysUntilStart <= 1
    ? `내일부터 ${PROGRAM_SHORT_NAME}이 시작돼요`
    : `${daysUntilStart}일 뒤에 ${PROGRAM_SHORT_NAME}이 시작돼요`
}

/** 훈련 탭 카드의 진행 중 한 줄: '3일차 진행 중 · 오늘 할 일 1/2' */
export function entryActiveText(day: number, done: number, total: number): string {
  return `${day}일차 진행 중 · 오늘 할 일 ${done}/${total}`
}

/** 한 주의 꿈 기록: '꿈 5편 · 자각몽 0회' */
export function weekDreamsText(summary: Pick<ProgramWeekSummary, 'dreams' | 'lucidDreams'>): string {
  return `꿈 ${summary.dreams}편 · 자각몽 ${summary.lucidDreams}회`
}

/** 한 주의 꿈을 센 아침: '12월 2일 (수) ~ 12월 8일 (화) 아침의 꿈' */
export function weekDreamsRangeText(fromText: string, toText: string): string {
  return `${fromText} ~ ${toText} 아침의 꿈`
}

/** 한 주의 꾸준함: '꿈을 기록한 날 5/7일 · 마친 할 일 9/14개' */
export function weekEffortText(
  summary: Pick<ProgramWeekSummary, 'journalDays' | 'tasksDone' | 'tasksTotal'>,
  weekDays: number,
): string {
  return `꿈을 기록한 날 ${summary.journalDays}/${weekDays}일 · 마친 할 일 ${summary.tasksDone}/${summary.tasksTotal}개`
}

/** 두 주를 한 줄로: '1주차: 꿈 5편 · 자각몽 0회 / 2주차: 꿈 6편 · 자각몽 1회' */
export function summaryLine(weeks: readonly ProgramWeekSummary[]): string {
  return weeks.map((w) => `${PROGRAM_WEEKS[w.week].label}: ${weekDreamsText(w)}`).join(' / ')
}

/** 14일 칸의 상태 */
export type ProgramDayMark = 'done' | 'partial' | 'none' | 'today' | 'future'

const DAY_MARK_TEXT: Record<ProgramDayMark, string> = {
  done: '모두 완료',
  partial: '일부 완료',
  none: '하지 않음',
  today: '오늘',
  future: '아직 오지 않은 날',
}

/** 범례에 쓰는 짧은 이름 */
export function dayMarkText(mark: ProgramDayMark): string {
  return DAY_MARK_TEXT[mark]
}

/** 14일 칸 하나를 읽어 주는 말: '3일차, 12월 3일 (목), 할 일 2개 중 1개 완료' */
export function dayCellLabel(day: number, dateText: string, mark: ProgramDayMark, done: number, total: number): string {
  const head = `${day}일차, ${dateText}`
  if (mark === 'future') return `${head}, ${DAY_MARK_TEXT.future}`
  const count = `할 일 ${total}개 중 ${done}개 완료`
  return mark === 'today' ? `${head}, ${DAY_MARK_TEXT.today}, ${count}` : `${head}, ${count}`
}
