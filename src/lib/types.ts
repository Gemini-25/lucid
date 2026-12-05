/** 도메인 타입. 모든 화면과 lib 모듈이 이 파일의 타입만 사용합니다. */

export type TechniqueKey = 'journal' | 'reality-check' | 'mild' | 'wbtb' | 'ssild' | 'cue'

export const TECHNIQUE_KEYS: readonly TechniqueKey[] = [
  'journal',
  'reality-check',
  'mild',
  'wbtb',
  'ssild',
  'cue',
]

export const TECHNIQUE_LABEL: Record<TechniqueKey, string> = {
  journal: '꿈 일기',
  'reality-check': '현실 확인',
  mild: 'MILD',
  wbtb: 'WBTB',
  ssild: 'SSILD',
  cue: '소리 신호',
}

export type Mood = 'joy' | 'calm' | 'neutral' | 'anxious' | 'fear' | 'sad'

export const MOODS: readonly Mood[] = ['joy', 'calm', 'neutral', 'anxious', 'fear', 'sad']

export const MOOD_LABEL: Record<Mood, string> = {
  joy: '즐거움',
  calm: '평온',
  neutral: '보통',
  anxious: '불안',
  fear: '무서움',
  sad: '슬픔',
}

export const MOOD_EMOJI: Record<Mood, string> = {
  joy: '😊',
  calm: '😌',
  neutral: '😐',
  anxious: '😟',
  fear: '😨',
  sad: '😢',
}

/** 꿈 일기 한 편 */
export interface DreamEntry {
  id: string
  /** 꿈을 꾼(기록한) 아침의 로컬 날짜 'YYYY-MM-DD' */
  date: string
  createdAt: number
  updatedAt: number
  title: string
  content: string
  /** 자각몽(루시드 드림) 여부 */
  lucid: boolean
  /** 선명도 1~5 */
  vividness: number
  mood: Mood
  tags: string[]
  /** 꿈 신호(드림 사인) */
  dreamSigns: string[]
  /** 그날 밤 사용한 기법 */
  techniques: TechniqueKey[]
}

/** DreamEntry 생성/수정 입력값 */
export type DreamInput = Omit<DreamEntry, 'id' | 'createdAt' | 'updatedAt'>

export type PracticeType = 'reality-check' | 'mild' | 'ssild' | 'cue-training'

export const PRACTICE_LABEL: Record<PracticeType, string> = {
  'reality-check': '현실 확인',
  mild: 'MILD',
  ssild: 'SSILD',
  'cue-training': '소리 신호 훈련',
}

/** 훈련 기록 (현실 확인 1회, MILD 1세션 등) */
export interface PracticeLog {
  id: string
  at: number
  type: PracticeType
  durationSec: number
  note?: string
}

export type CueVolume = 'soft' | 'medium' | 'loud'

export const CUE_VOLUME_LABEL: Record<CueVolume, string> = {
  soft: '작게',
  medium: '보통',
  loud: '크게',
}

/** 오늘 밤 수면 계획 */
export interface SleepPlan {
  /** WBTB(자다 깨기) 알람 사용 */
  wbtbEnabled: boolean
  /** 잠자리에 든 뒤(수면 시작을 누른 뒤) 몇 분 후 깨울지 (기본 300 = 5시간) */
  wbtbAfterMinutes: number
  /** 깨어 있을 시간(분) */
  wbtbAwakeMinutes: number
  /** REM 구간 소리 신호 사용 */
  cueEnabled: boolean
  /** 잠자리에 든 뒤 몇 분 후 신호를 시작할지 (기본 360 = 6시간) */
  cueStartAfterMinutes: number
  /** 신호 간격(분) */
  cueIntervalMinutes: number
  /** 신호 횟수 */
  cueCount: number
  cueVolume: CueVolume
}

/** 하룻밤 수면 세션 */
export interface SleepSession {
  id: string
  startedAt: number
  endedAt: number | null
  plan: SleepPlan
  /** WBTB 알람 예정 시각 (없으면 null) */
  wbtbAt: number | null
  /** 소리 신호 예정 시각들 */
  cueTimes: number[]
  /** WBTB로 실제 깬 시각 */
  wbtbWokeAt: number | null
  /** 다시 잠자리에 든 시각 */
  backToSleepAt: number | null
  /** 이 밤에 사용한 기법 */
  techniques: TechniqueKey[]
}

/** 2주 훈련 프로그램 진행 상태 (과제 내용과 완료 계산은 lib/program.ts) */
export interface ProgramState {
  /** 1일차의 로컬 날짜 'YYYY-MM-DD' */
  startDate: string
  /** 직접 체크하는 과제 중 완료한 것의 id */
  manualDone: string[]
  /**
   * 현실 확인 하루 목표(settings.rcPerDay)가 바뀐 기록. from 은 그 목표가 적용되기 시작한 프로그램 날짜예요.
   * 지난 날은 그날 적용되던 목표로 판단해서, 설정을 바꿔도 이미 채운 날의 완료 표시가 바뀌지 않게 합니다.
   */
  rcTargets: ProgramRcTarget[]
}

export interface ProgramRcTarget {
  from: string
  target: number
}

/** 프로그램 길이(일) */
export const PROGRAM_DAYS = 14

export interface Settings {
  onboarded: boolean
  /** 현실 확인 알림 */
  rcEnabled: boolean
  /** 하루 알림 횟수 */
  rcPerDay: number
  /** 알림 시작 시각 'HH:MM' */
  rcStart: string
  /** 알림 종료 시각 'HH:MM' */
  rcEnd: string
  /** 아침 꿈 일기 알림 */
  morningEnabled: boolean
  morningTime: string
  plan: SleepPlan
  haptics: boolean
  voiceGuide: boolean
  /** 사용자 지정 MILD 암시 문구 ('' 이면 기본 문구) */
  mildPhrase: string
  /** 내가 자주 꾸는 꿈 신호 */
  mySigns: string[]
  /** 진행 중이거나 막 끝난 2주 훈련 프로그램 (없으면 null) */
  program: ProgramState | null
  /** '꿈 신호 찾기' 에서 "관심 없음" 으로 넘긴 후보 (다시 제안하지 않음) */
  ignoredSigns: string[]
  /** '꿈 신호 찾기' 화면에서 이미 본 후보 (홈에서 "새로 찾았어요" 를 다시 띄우지 않기 위함) */
  seenSignCandidates: string[]
}

export interface AppData {
  version: 1
  settings: Settings
  dreams: DreamEntry[]
  practice: PracticeLog[]
  /** 종료된 수면 세션 기록 (최신순 아님, 시작 시각 오름차순) */
  sessions: SleepSession[]
  /** 진행 중인 수면 세션 */
  activeSession: SleepSession | null
}

export const DEFAULT_PLAN: SleepPlan = {
  wbtbEnabled: true,
  wbtbAfterMinutes: 300,
  wbtbAwakeMinutes: 10,
  cueEnabled: true,
  cueStartAfterMinutes: 360,
  cueIntervalMinutes: 30,
  cueCount: 4,
  cueVolume: 'soft',
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  rcEnabled: true,
  rcPerDay: 8,
  rcStart: '09:00',
  rcEnd: '21:00',
  morningEnabled: true,
  morningTime: '07:30',
  plan: DEFAULT_PLAN,
  haptics: true,
  voiceGuide: false,
  mildPhrase: '',
  mySigns: [],
  program: null,
  ignoredSigns: [],
  seenSignCandidates: [],
}

/** 목록 길이 한도 */
export const MY_SIGNS_MAX = 30
export const SIGN_MAX_LEN = 30
export const IGNORED_SIGNS_MAX = 1000
export const SEEN_SIGN_CANDIDATES_MAX = 1000

/** 계획 값 허용 범위 (UI 스테퍼와 sanitize 가 함께 사용) */
export const LIMITS = {
  rcPerDay: { min: 1, max: 15 },
  wbtbAfterMinutes: { min: 180, max: 480, step: 15 },
  wbtbAwakeMinutes: { min: 5, max: 60, step: 5 },
  cueStartAfterMinutes: { min: 180, max: 540, step: 15 },
  cueIntervalMinutes: { min: 10, max: 90, step: 5 },
  cueCount: { min: 1, max: 12 },
} as const
