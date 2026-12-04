import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportJson, importBackup, parseBackup } from './backup'
import { todayKey } from './dates'
import { PRACTICE_MAX, sanitizeData, sanitizeDream, sanitizeSettings } from './sanitize'
import { MINUTE } from './schedule'
import { __resetStoreForTests, actions, flushStore, getState, initStore } from './store'
import { DEFAULT_PLAN, DEFAULT_SETTINGS, type DreamInput } from './types'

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
