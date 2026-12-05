import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportJson, importBackup, parseBackup } from './backup'
import { todayKey } from './dates'
import { PRACTICE_MAX, sanitizeData, sanitizeDream, sanitizeSettings } from './sanitize'
import { MINUTE } from './schedule'
import { __resetStoreForTests, actions, flushStore, getState, initStore } from './store'
import {
  DEFAULT_PLAN,
  DEFAULT_SETTINGS,
  IGNORED_SIGNS_MAX,
  MY_SIGNS_MAX,
  SEEN_SIGN_CANDIDATES_MAX,
  type DreamInput,
} from './types'

const input: DreamInput = {
  date: todayKey(),
  title: '하늘을 나는 꿈',
  content: '학교 운동장에서 날아올랐다',
  lucid: true,
  vividness: 4,
  mood: 'joy',
  tags: ['비행'],
  dreamSigns: ['학교'],
  techniques: ['mild'],
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
})

describe('sanitize', () => {
  it('쓰레기 값이 들어와도 기본값으로 복구한다', () => {
    for (const raw of [undefined, null, 42, 'x', [], { settings: 'no', dreams: 'no', activeSession: 3 }]) {
      const d = sanitizeData(raw)
      expect(d.settings).toEqual(DEFAULT_SETTINGS)
      expect(d.dreams).toEqual([])
      expect(d.activeSession).toBeNull()
    }
  })


  it('알림 시간대는 끝이 시작보다 1시간 이상 뒤일 때만 받아들인다', () => {
    const ok = sanitizeSettings({ rcStart: '10:00', rcEnd: '11:00' })
    expect([ok.rcStart, ok.rcEnd]).toEqual(['10:00', '11:00'])
    for (const [rcStart, rcEnd] of [
      ['22:00', '08:00'],
      ['10:00', '10:30'],
      ['12:00', '12:00'],
    ]) {
      const s = sanitizeSettings({ rcStart, rcEnd })
      expect([s.rcStart, s.rcEnd]).toEqual([DEFAULT_SETTINGS.rcStart, DEFAULT_SETTINGS.rcEnd])
    }
  })
  it('범위를 벗어난 설정을 잘라낸다', () => {
    const s = sanitizeSettings({ rcPerDay: 999, rcStart: '25:00', plan: { wbtbAfterMinutes: 1, cueCount: -4, cueVolume: 'max' } })
    expect(s.rcPerDay).toBe(15)
    expect(s.rcStart).toBe(DEFAULT_SETTINGS.rcStart)
    expect(s.plan.wbtbAfterMinutes).toBe(180)
    expect(s.plan.cueCount).toBe(1)
    expect(s.plan.cueVolume).toBe(DEFAULT_PLAN.cueVolume)
  })

  it('내용 없는 꿈과 잘못된 날짜를 처리한다', () => {
    expect(sanitizeDream({ id: 'a', title: ' ', content: '  ' })).toBeNull()
    expect(sanitizeDream({ title: 'x' })).toBeNull()
    const d = sanitizeDream({ id: 'a', title: 'x', date: '2026-02-31', vividness: 9, mood: 'weird', tags: [' a ', 'a', 3] })!
    expect(d.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(d.date).not.toBe('2026-02-31')
    expect(d.vividness).toBe(5)
    expect(d.mood).toBe('neutral')
    expect(d.tags).toEqual(['a'])
  })

  it('중복 ID 를 제거하고, 끝난 세션은 진행 중으로 두지 않는다', () => {
    const d = sanitizeData({
      dreams: [
        { id: 'a', title: '1' },
        { id: 'a', title: '2' },
      ],
      activeSession: { id: 's', startedAt: 1000, endedAt: 2000 },
    })
    expect(d.dreams).toHaveLength(1)
    expect(d.activeSession).toBeNull()
  })
})

describe('보관 한도와 저장 순서', () => {
  it('훈련 기록이 한도를 넘으면 오래된 것부터 버리고 최신 기록을 남긴다', () => {
    const practice = Array.from({ length: PRACTICE_MAX + 3 }, (_, i) => ({
      id: `p${i}`,
      at: 1_700_000_000_000 + i * 1000,
      type: 'reality-check',
      durationSec: 30,
    }))
    const data = sanitizeData({ practice })
    expect(data.practice).toHaveLength(PRACTICE_MAX)
    expect(data.practice[0].id).toBe('p3')
    expect(data.practice[data.practice.length - 1].id).toBe(`p${PRACTICE_MAX + 2}`)
  })

  it('같은 세션이 진행 중과 기록 양쪽에 있으면 끝난 것으로 본다', () => {
    const base = sanitizeData({}).settings.plan
    const session = {
      id: 's1',
      startedAt: 1_700_000_000_000,
      endedAt: null,
      plan: base,
      wbtbAt: null,
      wbtbWokeAt: null,
      backToSleepAt: null,
      cueTimes: [],
      techniques: [],
    }
    const data = sanitizeData({
      activeSession: session,
      sessions: [{ ...session, endedAt: 1_700_000_000_000 + 8 * 3_600_000 }],
    })
    expect(data.sessions).toHaveLength(1)
    expect(data.activeSession).toBeNull()
  })

  it('세션을 끝내면 기록을 먼저, 진행 중 표시를 나중에 저장한다', async () => {
    __resetStoreForTests()
    await initStore()
    actions.startSession()
    await flushStore()
    const order: string[] = []
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
      order.push(key)
    })
    try {
      actions.endSession()
      await flushStore()
    } finally {
      spy.mockRestore()
    }
    expect(order).toEqual(['CapacitorStorage.lucid.sessions.v1', 'CapacitorStorage.lucid.active.v1'])
  })
})

describe('store', () => {
  it('꿈 추가/수정/삭제와 최신순 정렬', () => {
    const a = actions.addDream({ ...input, date: '2026-01-01' })!
    const b = actions.addDream({ ...input, date: '2026-03-01', title: '나중' })!
    expect(getState().dreams.map((d) => d.id)).toEqual([b.id, a.id])
    expect(actions.addDream({ ...input, title: ' ', content: '' })).toBeNull()
    const u = actions.updateDream(a.id, { title: '수정', date: '2026-04-01' })!
    expect(u.createdAt).toBe(a.createdAt)
    expect(getState().dreams[0].id).toBe(a.id)
    expect(actions.updateDream('missing', { title: 'x' })).toBeNull()
    actions.deleteDream(a.id)
    actions.deleteDream('missing')
    expect(getState().dreams.map((d) => d.id)).toEqual([b.id])
  })

  it('저장 후 다시 불러와도 유지된다', async () => {
    actions.addDream(input)
    actions.updateSettings({ onboarded: true, rcPerDay: 5 })
    actions.logPractice('reality-check', 12, 'nose')
    await flushStore()
    __resetStoreForTests()
    expect(getState().dreams).toHaveLength(0)
    await initStore()
    expect(getState().dreams).toHaveLength(1)
    expect(getState().dreams[0].title).toBe(input.title)
    expect(getState().settings.onboarded).toBe(true)
    expect(getState().settings.rcPerDay).toBe(5)
    expect(getState().practice).toHaveLength(1)
  })

  it('손상된 저장 데이터로도 시작된다', async () => {
    localStorage.setItem('CapacitorStorage.lucid.dreams.v1', '{not json')
    localStorage.setItem('CapacitorStorage.lucid.settings.v1', '"oops"')
    await initStore()
    expect(getState().dreams).toEqual([])
    expect(getState().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('수면 세션 흐름: 시작 → WBTB 기상 → 다시 잠 → 종료', () => {
    const t0 = new Date(2026, 11, 4, 23, 0).getTime()
    const s = actions.startSession(t0)
    expect(s.wbtbAt).toBe(t0 + 300 * MINUTE)
    expect(s.cueTimes).toHaveLength(DEFAULT_PLAN.cueCount)
    expect(s.techniques).toEqual(['wbtb', 'cue'])
    expect(actions.startSession(t0 + 1000).id).toBe(s.id)

    const woke = t0 + 301 * MINUTE
    actions.markWbtbWoke(woke)
    actions.markWbtbWoke(woke + 5000)
    expect(getState().activeSession!.wbtbWokeAt).toBe(woke)

    actions.addSessionTechnique('mild')
    actions.addSessionTechnique('mild')
    expect(getState().activeSession!.techniques).toEqual(['wbtb', 'cue', 'mild'])

    const back = t0 + 350 * MINUTE
    actions.markBackToSleep(back)
    const active = getState().activeSession!
    expect(active.backToSleepAt).toBe(back)
    expect(active.cueTimes.every((t) => t >= back + 20 * MINUTE)).toBe(true)
    expect(active.cueTimes.length).toBeLessThan(s.cueTimes.length)

    const ended = actions.endSession(t0 + 480 * MINUTE)!
    expect(ended.endedAt).toBe(t0 + 480 * MINUTE)
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions).toHaveLength(1)
    expect(actions.endSession()).toBeNull()
  })

  it('오래 방치된 세션은 자동 정리한다', () => {
    const t0 = Date.now() - 20 * 60 * MINUTE
    actions.startSession(t0)
    expect(actions.expireStaleSession()).toBe(true)
    expect(getState().activeSession).toBeNull()
    expect(getState().sessions[0].endedAt).toBe(t0 + 600 * MINUTE)
    actions.startSession()
    expect(actions.expireStaleSession()).toBe(false)
  })

  it('계획 변경은 범위 안으로 정리된다', () => {
    actions.updatePlan({ cueCount: 100, wbtbEnabled: false })
    expect(getState().settings.plan.cueCount).toBe(12)
    expect(getState().settings.plan.wbtbEnabled).toBe(false)
  })
})

describe('꿈 신호 찾기 · 2주 프로그램 상태', () => {
  it('프로그램 상태는 시작 날짜가 올바를 때만 받아들인다', () => {
    expect(sanitizeSettings({}).program).toBeNull()
    expect(sanitizeSettings({ program: 'x' }).program).toBeNull()
    expect(sanitizeSettings({ program: { startDate: '2026-13-40' } }).program).toBeNull()
    expect(sanitizeSettings({ program: { startDate: '2026-12-01', manualDone: ['a', 'a', 3, ' b '] } }).program).toEqual({
      startDate: '2026-12-01',
      manualDone: ['a', 'b'],
      rcTargets: [],
    })
    // 목표 기록: 날짜순 정렬, 같은 날짜는 나중 것, 범위 밖 값은 잘라 내고 잘못된 항목은 버린다
    expect(
      sanitizeSettings({
        program: {
          startDate: '2026-12-01',
          rcTargets: [
            { from: '2026-12-05', target: 4 },
            { from: '2026-12-01', target: 8 },
            { from: '2026-12-05', target: 99 },
            { from: '어제', target: 3 },
            { from: '2026-12-03', target: 'x' },
          ],
        },
      }).program?.rcTargets,
    ).toEqual([
      { from: '2026-12-01', target: 8 },
      { from: '2026-12-05', target: 15 },
    ])
  })

  it('새 목록 설정은 문자열만 남기고 한도 안으로 자른다', () => {
    const many = Array.from({ length: 1200 }, (_, i) => `낱말${i}`)
    const s = sanitizeSettings({ ignoredSigns: many, seenSignCandidates: many, mySigns: many })
    expect(s.ignoredSigns).toHaveLength(IGNORED_SIGNS_MAX)
    expect(s.seenSignCandidates).toHaveLength(SEEN_SIGN_CANDIDATES_MAX)
    expect(s.mySigns).toHaveLength(MY_SIGNS_MAX)
    expect(sanitizeSettings({ ignoredSigns: 'x', seenSignCandidates: [1, null] })).toMatchObject({
      ignoredSigns: [],
      seenSignCandidates: [],
    })
  })

  it('내 꿈 신호 추가: 중복은 그대로 두고, 가득 차면 거절한다', () => {
    expect(actions.addMySign('  학교  ')).toBe(true)
    expect(actions.addMySign('학교')).toBe(true)
    expect(getState().settings.mySigns).toEqual(['학교'])
    expect(actions.addMySign('   ')).toBe(false)
    for (let i = 0; i < MY_SIGNS_MAX; i += 1) actions.addMySign(`신호${i}`)
    expect(getState().settings.mySigns).toHaveLength(MY_SIGNS_MAX)
    expect(actions.addMySign('하나 더')).toBe(false)
    expect(getState().settings.mySigns).not.toContain('하나 더')
    // 이미 들어 있는 것은 가득 차 있어도 '추가됨' 으로 봅니다.
    expect(actions.addMySign('학교')).toBe(true)
  })

  it('관심 없음과 본 후보는 중복 없이 쌓이고, 넘치면 오래된 것부터 버린다', () => {
    actions.ignoreSign('바다')
    actions.ignoreSign(' 바다 ')
    actions.ignoreSign('')
    expect(getState().settings.ignoredSigns).toEqual(['바다'])
    actions.ignoreSign('학교')
    actions.unignoreSign('학교')
    actions.unignoreSign('없는 낱말')
    expect(getState().settings.ignoredSigns).toEqual(['바다'])
    for (let i = 0; i < IGNORED_SIGNS_MAX; i += 1) actions.ignoreSign(`낱말${i}`)
    const ignored = getState().settings.ignoredSigns
    expect(ignored).toHaveLength(IGNORED_SIGNS_MAX)
    expect(ignored).not.toContain('바다')
    expect(ignored.at(-1)).toBe(`낱말${IGNORED_SIGNS_MAX - 1}`)

    actions.markSignCandidatesSeen(['학교', '학교', ' 엄마 ', ''])
    expect(getState().settings.seenSignCandidates).toEqual(['학교', '엄마'])
    const before = getState().settings
    actions.markSignCandidatesSeen(['엄마', '학교'])
    expect(getState().settings).toBe(before)
  })

  it('프로그램 시작 · 직접 체크 · 그만두기', async () => {
    actions.setProgramTaskDone('read-mild', true)
    expect(getState().settings.program).toBeNull()

    actions.startProgram('2026-12-01')
    expect(getState().settings.program).toEqual({ startDate: '2026-12-01', manualDone: [], rcTargets: [{ from: '2026-12-01', target: DEFAULT_SETTINGS.rcPerDay }] })
    actions.setProgramTaskDone('read-mild', true)
    actions.setProgramTaskDone('read-mild', true)
    expect(getState().settings.program?.manualDone).toEqual(['read-mild'])
    actions.setProgramTaskDone('read-mild', false)
    expect(getState().settings.program?.manualDone).toEqual([])

    // 잘못된 날짜로는 시작되지 않는다
    actions.startProgram('내일')
    expect(getState().settings.program).toBeNull()

    actions.startProgram('2026-12-03')
    actions.setProgramTaskDone('pick-signs', true)
    await flushStore()
    __resetStoreForTests()
    await initStore()
    expect(getState().settings.program).toEqual({
      startDate: '2026-12-03',
      manualDone: ['pick-signs'],
      rcTargets: [{ from: '2026-12-03', target: DEFAULT_SETTINGS.rcPerDay }],
    })

    // 다시 시작하면 체크가 비워진다
    actions.startProgram('2026-12-10')
    expect(getState().settings.program).toEqual({ startDate: '2026-12-10', manualDone: [], rcTargets: [{ from: '2026-12-10', target: DEFAULT_SETTINGS.rcPerDay }] })
    actions.endProgram()
    expect(getState().settings.program).toBeNull()
  })

  it('백업에 프로그램과 꿈 신호 찾기 상태가 함께 담긴다', async () => {
    actions.startProgram('2026-12-01')
    actions.ignoreSign('바다')
    actions.markSignCandidatesSeen(['학교'])
    const json = exportJson()
    __resetStoreForTests()
    localStorage.clear()
    await initStore()
    expect(parseBackup(json).ok).toBe(true)
    expect((await importBackup(json)).ok).toBe(true)
    expect(getState().settings).toMatchObject({
      program: { startDate: '2026-12-01', manualDone: [], rcTargets: [{ from: '2026-12-01', target: DEFAULT_SETTINGS.rcPerDay }] },
      ignoredSigns: ['바다'],
      seenSignCandidates: ['학교'],
    })
  })
})

describe('프로그램 중 현실 확인 목표 변경', () => {
  it('오늘부터 새 목표를 기록하고, 같은 날 다시 바꾸면 덮어쓴다', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 15, 0))
      actions.startProgram('2026-12-01')
      actions.updateSettings({ rcPerDay: 3 })
      actions.updateSettings({ rcPerDay: 4 })
      expect(getState().settings.program?.rcTargets).toEqual([
        { from: '2026-12-01', target: DEFAULT_SETTINGS.rcPerDay },
        { from: '2026-12-03', target: 4 },
      ])
      // 새벽 4시 전에는 아직 전날로 본다
      vi.setSystemTime(new Date(2026, 11, 5, 2, 0))
      actions.updateSettings({ rcPerDay: 6 })
      expect(getState().settings.program?.rcTargets.at(-1)).toEqual({ from: '2026-12-04', target: 6 })
      // 다른 설정만 바꾸면 기록하지 않는다
      actions.updateSettings({ haptics: false })
      expect(getState().settings.program?.rcTargets).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('내일 시작할 프로그램이면 바꾼 목표를 시작일부터 쓴다', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 21, 0))
      actions.startProgram('2026-12-04')
      actions.updateSettings({ rcPerDay: 5 })
      expect(getState().settings.program?.rcTargets).toEqual([{ from: '2026-12-04', target: 5 }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('목표 기록이 없는 프로그램(가져온 백업 등)은 지금까지의 목표를 시작일부터의 기록으로 먼저 남긴다', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 15, 0))
      actions.updateSettings({ rcPerDay: 7 })
      actions.updateSettings({ program: { startDate: '2026-12-01', manualDone: [], rcTargets: [] } })
      actions.updateSettings({ rcPerDay: 3 })
      expect(getState().settings.program?.rcTargets).toEqual([
        { from: '2026-12-01', target: 7 },
        { from: '2026-12-03', target: 3 },
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('프로그램이 없으면 아무것도 기록하지 않는다', () => {
    actions.updateSettings({ rcPerDay: 5 })
    expect(getState().settings.program).toBeNull()
  })
})

describe('꿈 신호 목록 한도', () => {
  it('본 낱말 목록이 가득 차도, 지금 보인 낱말은 버려지지 않는다', () => {
    const fillers = Array.from({ length: SEEN_SIGN_CANDIDATES_MAX - 2 }, (_, i) => `채움${i}`)
    actions.updateSettings({ seenSignCandidates: ['엘리베이터', '학교', ...fillers] })
    actions.markSignCandidatesSeen(['엘리베이터', '학교', '바다'])
    const seen = getState().settings.seenSignCandidates
    expect(seen).toHaveLength(SEEN_SIGN_CANDIDATES_MAX)
    expect(seen.slice(-3)).toEqual(['엘리베이터', '학교', '바다'])
    expect(seen).not.toContain('채움0')
  })

  it('저장된 목록이 한도를 넘으면 최근 것을 남긴다', () => {
    const many = Array.from({ length: IGNORED_SIGNS_MAX + 5 }, (_, i) => `낱말${i}`)
    const s = sanitizeSettings({ ignoredSigns: many })
    expect(s.ignoredSigns[0]).toBe('낱말5')
    expect(s.ignoredSigns.at(-1)).toBe(`낱말${IGNORED_SIGNS_MAX + 4}`)
  })
})

describe('backup', () => {
  it('내보낸 백업을 그대로 가져올 수 있다', async () => {
    actions.addDream(input)
    actions.logPractice('mild', 300)
    actions.startSession()
    actions.endSession()
    const json = exportJson()
    actions.resetAll()
    expect(getState().dreams).toHaveLength(0)
    const r = await importBackup(json)
    expect(r).toEqual({ ok: true, counts: { dreams: 1, practice: 1, sessions: 1 } })
    expect(getState().dreams[0].title).toBe(input.title)
    expect(getState().settings.onboarded).toBe(true)
  })

  it('잘못된 파일을 거부한다', async () => {
    expect(parseBackup('nope').ok).toBe(false)
    expect(parseBackup('[]').ok).toBe(false)
    expect(parseBackup('{"format":"other","data":{}}').ok).toBe(false)
    actions.addDream(input)
    const r = await importBackup('{"hello":1}')
    expect(r.ok).toBe(false)
    expect(getState().dreams).toHaveLength(1)
  })
})
