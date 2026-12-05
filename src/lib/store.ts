/**
 * 앱 전체 상태 저장소. 기기 내 저장(@capacitor/preferences)에만 보관합니다.
 *  - 읽기: useStore() 훅 또는 getState()
 *  - 쓰기: actions.* (즉시 반영 + 자동 저장)
 * 알림 예약은 sync.ts 가 상태 변화를 감지해서 자동으로 처리하므로
 * 화면에서는 actions 만 호출하면 됩니다.
 */
import { Preferences } from '@capacitor/preferences'
import { useSyncExternalStore } from 'react'
import { newId } from './id'
import {
  PRACTICE_MAX,
  SESSIONS_MAX,
  defaultData,
  sanitizeData,
  sanitizeDream,
  sanitizePlan,
  sanitizeSettings,
} from './sanitize'
import { programToday } from './program'
import { MINUTE, buildSleepSchedule } from './schedule'
import { IGNORED_SIGNS_MAX, MY_SIGNS_MAX, SEEN_SIGN_CANDIDATES_MAX, SIGN_MAX_LEN } from './types'
import { clearViewMemory } from './viewMemory'
import type {
  AppData,
  DreamEntry,
  DreamInput,
  PracticeLog,
  PracticeType,
  Settings,
  SleepPlan,
  SleepSession,
  TechniqueKey,
} from './types'

type Slice = 'settings' | 'dreams' | 'practice' | 'sessions' | 'activeSession'

const KEYS: Record<Slice, string> = {
  settings: 'lucid.settings.v1',
  dreams: 'lucid.dreams.v1',
  practice: 'lucid.practice.v1',
  sessions: 'lucid.sessions.v1',
  activeSession: 'lucid.active.v1',
}
const ALL_SLICES = Object.keys(KEYS) as Slice[]

let state: AppData = defaultData()
let initialized = false
const listeners = new Set<() => void>()
const dirty = new Set<Slice>()
let writeChain: Promise<void> = Promise.resolve()

function emit(): void {
  for (const l of [...listeners]) {
    try {
      l()
    } catch (e) {
      console.error('[store] listener error', e)
    }
  }
}

async function flushDirty(): Promise<void> {
  // 정해진 순서(수면 기록 → 진행 중 세션)로, 사이에 기다리지 않고 연달아 보냅니다.
  // 세션을 끝내는 도중에 앱이 꺼져도 그날 밤 기록이 사라지지 않게 하기 위함입니다.
  const todo = ALL_SLICES.filter((s) => dirty.has(s))
  dirty.clear()
  await Promise.all(
    todo.map(async (slice) => {
      try {
        await Preferences.set({ key: KEYS[slice], value: JSON.stringify(state[slice]) })
      } catch (e) {
        console.error('[store] 저장 실패', slice, e)
      }
    }),
  )
}

function commit(next: AppData, slices: Slice[]): void {
  state = next
  for (const s of slices) dirty.add(s)
  writeChain = writeChain.then(flushDirty)
  emit()
}

async function readSlice(slice: Slice): Promise<unknown> {
  try {
    const { value } = await Preferences.get({ key: KEYS[slice] })
    if (value === null || value === undefined || value === '') return undefined
    return JSON.parse(value)
  } catch (e) {
    console.error('[store] 읽기 실패', slice, e)
    return undefined
  }
}

/** 앱 시작 시 한 번 호출해서 저장된 데이터를 불러옵니다. */
export async function initStore(): Promise<void> {
  if (initialized) return
  const raw: Record<string, unknown> = {}
  for (const slice of ALL_SLICES) raw[slice] = await readSlice(slice)
  state = sanitizeData(raw)
  initialized = true
  emit()
}

/** 대기 중인 저장이 끝날 때까지 기다립니다. */
export function flushStore(): Promise<void> {
  return writeChain
}

export function getState(): AppData {
  return state
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 전체 상태를 구독합니다. 필요한 값은 반환값에서 꺼내 쓰세요. */
export function useStore(): AppData {
  return useSyncExternalStore(subscribe, getState, getState)
}

function sortDreams(dreams: DreamEntry[]): DreamEntry[] {
  // 최신 날짜가 먼저, 같은 날짜면 최근 작성이 먼저
  return [...dreams].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
}

export const actions = {
  updateSettings(patch: Partial<Settings>): void {
    let settings = sanitizeSettings({ ...state.settings, ...patch })
    // 프로그램 중에 현실 확인 하루 목표를 바꾸면, 오늘부터 새 목표를 쓰도록 기록해 둡니다. (지난 날은 그대로)
    const program = settings.program
    if (program && !('program' in patch) && settings.rcPerDay !== state.settings.rcPerDay) {
      const today = programToday(Date.now())
      const from = today > program.startDate ? today : program.startDate
      // 목표 기록이 없는 프로그램(가져온 백업 등)은 지금까지의 목표를 시작 날짜부터의 기록으로 먼저 남겨요
      const history = program.rcTargets.length > 0 ? program.rcTargets : [{ from: program.startDate, target: state.settings.rcPerDay }]
      const rcTargets = [...history.filter((t) => t.from !== from), { from, target: settings.rcPerDay }]
      settings = sanitizeSettings({ ...settings, program: { ...program, rcTargets } })
    }
    commit({ ...state, settings }, ['settings'])
  },

  /** 내 꿈 신호에 하나 추가. 이미 있으면 true(할 일 없음), 가득 찼거나 빈 글이면 false */
  addMySign(sign: string): boolean {
    const label = sign.trim().slice(0, SIGN_MAX_LEN)
    if (!label) return false
    const current = state.settings.mySigns
    if (current.includes(label)) return true
    if (current.length >= MY_SIGNS_MAX) return false
    actions.updateSettings({ mySigns: [...current, label] })
    return true
  },

  /** '꿈 신호 찾기' 후보를 "관심 없음" 으로 넘깁니다. 다시 제안하지 않아요. */
  ignoreSign(stem: string): void {
    const label = stem.trim().slice(0, SIGN_MAX_LEN)
    if (!label || state.settings.ignoredSigns.includes(label)) return
    actions.updateSettings({ ignoredSigns: [...state.settings.ignoredSigns, label].slice(-IGNORED_SIGNS_MAX) })
  },

  /** "관심 없음" 으로 넘긴 후보를 되돌립니다. */
  unignoreSign(stem: string): void {
    const label = stem.trim()
    if (!state.settings.ignoredSigns.includes(label)) return
    actions.updateSettings({ ignoredSigns: state.settings.ignoredSigns.filter((s) => s !== label) })
  },

  /** '꿈 신호 찾기' 화면에서 본 후보를 기억합니다. (홈의 "새로 찾았어요" 안내를 다시 띄우지 않기 위함) */
  markSignCandidatesSeen(stems: readonly string[]): void {
    const seen = state.settings.seenSignCandidates
    const cleaned = stems.map((s) => s.trim().slice(0, SIGN_MAX_LEN)).filter((s) => s !== '')
    const shown = cleaned.filter((s, i) => cleaned.indexOf(s) === i)
    if (!shown.some((s) => !seen.includes(s))) return
    // 지금 화면에 보인 낱말을 맨 뒤(가장 최근)로 옮겨, 목록이 넘칠 때 아직 살아 있는 낱말이 먼저 버려지지 않게 합니다.
    const next = [...seen.filter((s) => !shown.includes(s)), ...shown].slice(-SEEN_SIGN_CANDIDATES_MAX)
    actions.updateSettings({ seenSignCandidates: next })
  },

  /** 2주 훈련 프로그램 시작 (이미 진행 중이면 새로 시작). startDate 는 1일차의 'YYYY-MM-DD' */
  startProgram(startDate: string): void {
    actions.updateSettings({
      program: { startDate, manualDone: [], rcTargets: [{ from: startDate, target: state.settings.rcPerDay }] },
    })
  },

  /** 프로그램 그만두기 / 마친 뒤 닫기 */
  endProgram(): void {
    if (state.settings.program === null) return
    actions.updateSettings({ program: null })
  },

  /** 직접 체크하는 과제의 완료 표시를 켜거나 끕니다. */
  setProgramTaskDone(taskId: string, done: boolean): void {
    const program = state.settings.program
    if (!program) return
    const has = program.manualDone.includes(taskId)
    if (has === done) return
    const manualDone = done ? [...program.manualDone, taskId] : program.manualDone.filter((id) => id !== taskId)
    actions.updateSettings({ program: { ...program, manualDone } })
  },

  updatePlan(patch: Partial<SleepPlan>): void {
    const plan = sanitizePlan({ ...state.settings.plan, ...patch })
    commit({ ...state, settings: { ...state.settings, plan } }, ['settings'])
  },

  /** 꿈 기록 추가. 제목과 내용이 모두 비어 있으면 null */
  addDream(input: DreamInput): DreamEntry | null {
    const now = Date.now()
    const dream = sanitizeDream({ ...input, id: newId(), createdAt: now, updatedAt: now })
    if (!dream) return null
    commit({ ...state, dreams: sortDreams([dream, ...state.dreams]) }, ['dreams'])
    return dream
  },

  updateDream(id: string, patch: Partial<DreamInput>): DreamEntry | null {
    const prev = state.dreams.find((d) => d.id === id)
    if (!prev) return null
    const next = sanitizeDream({ ...prev, ...patch, id, createdAt: prev.createdAt, updatedAt: Date.now() })
    if (!next) return null
    commit({ ...state, dreams: sortDreams(state.dreams.map((d) => (d.id === id ? next : d))) }, ['dreams'])
    return next
  },

  deleteDream(id: string): void {
    if (!state.dreams.some((d) => d.id === id)) return
    commit({ ...state, dreams: state.dreams.filter((d) => d.id !== id) }, ['dreams'])
  },

  logPractice(type: PracticeType, durationSec = 0, note?: string): PracticeLog {
    const log: PracticeLog = { id: newId(), at: Date.now(), type, durationSec: Math.max(0, Math.round(durationSec)) }
    if (note) log.note = note.slice(0, 200)
    commit({ ...state, practice: [...state.practice, log].slice(-PRACTICE_MAX) }, ['practice'])
    return log
  },

  /** 오늘 밤 수면 세션 시작 (현재 설정의 계획을 복사해 알림 시각을 계산) */
  startSession(now: number = Date.now()): SleepSession {
    if (state.activeSession) return state.activeSession
    const plan = sanitizePlan(state.settings.plan)
    const schedule = buildSleepSchedule(now, plan)
    const techniques: TechniqueKey[] = []
    if (plan.wbtbEnabled) techniques.push('wbtb')
    if (plan.cueEnabled) techniques.push('cue')
    const session: SleepSession = {
      id: newId(),
      startedAt: now,
      endedAt: null,
      plan,
      wbtbAt: schedule.wbtbAt,
      cueTimes: schedule.cueTimes,
      wbtbWokeAt: null,
      backToSleepAt: null,
      techniques,
    }
    commit({ ...state, activeSession: session }, ['activeSession'])
    return session
  },

  updateActiveSession(patch: Partial<Omit<SleepSession, 'id' | 'startedAt'>>): void {
    if (!state.activeSession) return
    commit({ ...state, activeSession: { ...state.activeSession, ...patch } }, ['activeSession'])
  },

  /** 진행 중인 세션에 사용한 기법을 추가 (중복 무시) */
  addSessionTechnique(t: TechniqueKey): void {
    const s = state.activeSession
    if (!s || s.techniques.includes(t)) return
    commit({ ...state, activeSession: { ...s, techniques: [...s.techniques, t] } }, ['activeSession'])
  },

  /** WBTB 알람으로 깼음을 기록 (남은 WBTB 알람은 자동 취소됩니다) */
  markWbtbWoke(now: number = Date.now()): void {
    const s = state.activeSession
    if (!s) return
    const techniques: TechniqueKey[] = s.techniques.includes('wbtb') ? s.techniques : [...s.techniques, 'wbtb']
    commit({ ...state, activeSession: { ...s, wbtbWokeAt: s.wbtbWokeAt ?? now, techniques } }, ['activeSession'])
  },

  /** 다시 잠자리에 들었음을 기록. 잠들 시간을 주기 위해 20분 이내의 소리 신호는 건너뜁니다. */
  markBackToSleep(now: number = Date.now()): void {
    const s = state.activeSession
    if (!s) return
    const cueTimes = s.cueTimes.filter((t) => t >= now + 20 * MINUTE)
    commit(
      { ...state, activeSession: { ...s, wbtbWokeAt: s.wbtbWokeAt ?? now, backToSleepAt: now, cueTimes } },
      ['activeSession'],
    )
  },

  /** 16시간 넘게 끝내지 않은 세션은 자동으로 정리합니다. 정리했으면 true */
  expireStaleSession(now: number = Date.now()): boolean {
    const s = state.activeSession
    if (!s || now - s.startedAt < 16 * 60 * MINUTE) return false
    actions.endSession(s.startedAt + 10 * 60 * MINUTE)
    return true
  },

  /** 세션 종료 → 기록으로 이동. 진행 중인 세션이 없으면 null */
  endSession(now: number = Date.now()): SleepSession | null {
    const s = state.activeSession
    if (!s) return null
    const ended: SleepSession = { ...s, endedAt: Math.max(now, s.startedAt) }
    const sessions = [...state.sessions.filter((x) => x.id !== ended.id), ended].slice(-SESSIONS_MAX)
    commit({ ...state, activeSession: null, sessions }, ['sessions', 'activeSession'])
    return ended
  },

  /** 백업 가져오기: 전체 데이터를 교체 */
  replaceAll(data: unknown): void {
    // 예전 데이터를 보던 화면 상태(검색어 등)가 새 데이터에 다시 적용되지 않게 합니다.
    clearViewMemory()
    commit(sanitizeData(data), ALL_SLICES)
  },

  /** 모든 데이터 삭제 (온보딩부터 다시) */
  resetAll(): void {
    // 화면이 따로 보관하는 임시 값(작성 중이던 꿈 초안)도 함께 지웁니다.
    // 처리한 알림 탭 기록(lucid.lastTap.v1)은 남겨 둡니다. 지우면 예전 탭이 다시 처리될 수 있습니다.
    try {
      window.localStorage.removeItem('lucid.draft.v1')
    } catch {
      // 저장소를 쓸 수 없는 환경이면 건너뜁니다.
    }
    clearViewMemory()
    commit(defaultData(), ALL_SLICES)
  },
}

/** 테스트 전용: 메모리 상태 초기화 */
export function __resetStoreForTests(data?: AppData): void {
  state = data ?? defaultData()
  initialized = false
  dirty.clear()
  writeChain = Promise.resolve()
  emit()
}
