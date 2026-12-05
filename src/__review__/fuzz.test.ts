import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, fromDateKey, toDateKey } from '../lib/dates'
import { buildProgramView, programDayStart, programToday, PROGRAM_DAILY_TASKS } from '../lib/program'
import { sanitizeData } from '../lib/sanitize'

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ZONES = [
  'Asia/Seoul',
  'America/New_York',
  'Africa/Cairo',
  'America/Santiago',
  'Australia/Lord_Howe',
  'Pacific/Apia',
  'Asia/Kathmandu',
  'America/St_Johns',
  'Europe/London',
  'America/Havana',
  'Antarctica/Troll',
  'Pacific/Chatham',
  'America/Asuncion',
  'Asia/Beirut',
  'Africa/Casablanca',
  'Asia/Gaza',
  'America/Nuuk',
  'Pacific/Kiritimati',
  'UTC',
]

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)]
}

function randomRaw(r: () => number, base: number) {
  const DAY = 86_400_000
  const around = () => {
    const k = r()
    if (k < 0.05) return r() * 4e12
    if (k < 0.08) return [NaN, -5, 0, 8.64e15, 1e20, '12', null][Math.floor(r() * 7)]
    // 경계 근처
    const d = new Date(base + Math.floor((r() * 40 - 12) * DAY))
    if (r() < 0.4) {
      const hh = pick(r, [0, 1, 2, 3, 4, 5, 12, 23])
      d.setHours(hh, pick(r, [0, 0, 30, 59]), pick(r, [0, 59]), pick(r, [0, 999]))
    }
    return d.getTime()
  }
  const key = () => {
    const k = r()
    if (k < 0.05) return pick(r, ['', '2026-02-30', '내일', 5, null, '0001-01-01', '9999-12-31', '2026-13-01'])
    return toDateKey(base + Math.floor((r() * 40 - 12) * DAY))
  }
  const nDreams = Math.floor(r() * 30)
  const nPractice = Math.floor(r() * 80)
  const nSessions = Math.floor(r() * 12)
  const session = (i: number) => {
    const startedAt = around()
    return {
      id: r() < 0.1 ? 's-dup' : `s-${i}`,
      startedAt,
      endedAt: r() < 0.8 ? (typeof startedAt === 'number' ? startedAt + r() * 9 * 3_600_000 : around()) : null,
      plan: {},
      wbtbAt: r() < 0.5 ? around() : null,
      cueTimes: [],
      wbtbWokeAt: r() < 0.5 ? around() : null,
      backToSleepAt: null,
      techniques: ['wbtb'],
    }
  }
  const startKind = r()
  const program =
    startKind < 0.03
      ? null
      : {
          startDate: startKind < 0.08 ? pick(r, ['9999-12-25', '1000-01-01', '2020-02-29', '2031-03-01']) : key(),
          manualDone: r() < 0.5 ? ['w1-read-mild', 'x', 3, ''] : r() < 0.5 ? [] : 'nope',
        }
  return {
    settings: {
      onboarded: true,
      rcPerDay: pick(r, [1, 3, 8, 15, 0, -1, NaN, 99, '8', 2.5]),
      mySigns: Array.from({ length: Math.floor(r() * 6) }, (_, i) => `신호${i}`),
      program,
    },
    dreams: Array.from({ length: nDreams }, (_, i) => ({
      id: `d-${i}`,
      date: key(),
      createdAt: around(),
      title: 't',
      content: 'c',
      lucid: r() < 0.3,
    })),
    practice: Array.from({ length: nPractice }, (_, i) => ({
      id: `p-${i}`,
      at: around(),
      type: pick(r, ['reality-check', 'reality-check', 'mild', 'ssild', 'cue-training', 'bogus']),
      durationSec: 10,
    })),
    sessions: Array.from({ length: nSessions }, (_, i) => session(i)),
    activeSession: r() < 0.4 ? { ...session(r() < 0.3 ? 0 : 99), endedAt: r() < 0.9 ? null : 5 } : null,
  }
}

describe('fuzz buildProgramView', () => {
  for (const zone of ZONES) {
    it(`invariants in ${zone}`, () => {
      const original = env.TZ
      env.TZ = zone
      try {
        const r = rng(zone.length * 7919 + 13)
        let views = 0
        let active = 0
        for (let n = 0; n < 1500; n++) {
          // 기준 시각: 2026~2028 사이의 아무 때 (서머타임이 바뀌는 날이 여럿 걸리게)
          const base = new Date(2026, 0, 1).getTime() + Math.floor(r() * 3 * 365 * 86_400_000)
          const data = sanitizeData(randomRaw(r, base))
          const nowD = new Date(base + Math.floor((r() * 44 - 14) * 86_400_000))
          if (r() < 0.5) nowD.setHours(pick(r, [0, 3, 3, 4, 4, 5, 12, 23]), pick(r, [0, 59]), pick(r, [0, 59]), pick(r, [0, 999]))
          const now = nowD.getTime()
          let view: ReturnType<typeof buildProgramView>
          try {
            view = buildProgramView(data, now)
          } catch (e) {
            throw new Error(`threw for ${zone} now=${now} start=${data.settings.program?.startDate}: ${String(e)}`)
          }
          if (!data.settings.program) {
            expect(view).toBeNull()
            continue
          }
          expect(view).not.toBeNull()
          if (!view) continue
          views++
          const ctx = `${zone} now=${new Date(now).toString()} start=${data.settings.program.startDate}`
          expect(buildProgramView(data, now), ctx).toEqual(view)
          expect(view.day, ctx).toBeGreaterThanOrEqual(1)
          expect(view.day, ctx).toBeLessThanOrEqual(14)
          expect(view.week, ctx).toBe(view.day <= 7 ? 1 : 2)
          expect(view.days, ctx).toHaveLength(14)
          expect(view.startDate, ctx).toBe(data.settings.program.startDate)
          expect(view.today, ctx).toBe(programToday(now))
          const todays = view.days.filter((c) => c.state === 'today')
          expect(todays.length, ctx).toBe(view.phase === 'active' ? 1 : 0)
          const order = view.days.map((c) => (c.state === 'past' ? 0 : c.state === 'today' ? 1 : 2))
          expect([...order].sort((a, b) => a - b), ctx).toEqual(order)
          for (let i = 0; i < 14; i++) {
            const c = view.days[i]
            expect(c.day).toBe(i + 1)
            expect(c.tasksTotal).toBe(PROGRAM_DAILY_TASKS[c.week].length)
            expect(c.tasksDone, ctx).toBeGreaterThanOrEqual(0)
            expect(c.tasksDone, ctx).toBeLessThanOrEqual(c.tasksTotal)
            if (c.state === 'future') expect(c.tasksDone).toBe(0)
            if (i > 0) {
              expect(daysBetween(view.days[i - 1].date, c.date), ctx).toBe(1)
              expect(programDayStart(c.date), ctx).toBeGreaterThan(programDayStart(view.days[i - 1].date))
            }
            expect(toDateKey(addDays(fromDateKey(view.startDate), i)), ctx).toBe(c.date)
          }
          expect(view.endDate).toBe(view.days[13].date)
          expect(view.tasksDone).toBeLessThanOrEqual(view.tasksTotal)
          expect(view.tasks.length).toBe(view.tasksTotal)
          if (view.phase === 'active') {
            active++
            expect(todays[0].date, ctx).toBe(view.today)
            expect(todays[0].day, ctx).toBe(view.day)
            expect(todays[0].tasksDone, ctx).toBe(view.tasksDone)
            expect(view.daysUntilStart).toBe(0)
            expect(view.daysSinceEnd).toBe(0)
            // 독립 계산: 오늘 한 현실 확인 = programToday(log.at) 가 오늘인 것
            const rc = view.tasks.find((t) => t.id === 'rc')
            const expectRc = data.practice.filter((p) => p.type === 'reality-check' && programToday(p.at) === view.today).length
            expect(rc?.progress?.current, ctx).toBe(expectRc)
            const mild = view.tasks.find((t) => t.id === 'mild')
            if (mild) {
              expect(mild.done, ctx).toBe(data.practice.some((p) => p.type === 'mild' && programToday(p.at) === view.today))
            }
            const journal = view.tasks.find((t) => t.id === 'journal')
            expect(journal?.done, ctx).toBe(data.dreams.some((d) => d.date === view.today))
          } else {
            expect(view.tasks).toEqual([])
            if (view.phase === 'upcoming') expect(view.daysUntilStart, ctx).toBeGreaterThanOrEqual(1)
            else expect(view.daysSinceEnd, ctx).toBeGreaterThanOrEqual(1)
          }
          for (const g of view.goals) {
            if (g.progress) {
              expect(g.progress.current).toBeGreaterThanOrEqual(0)
              expect(g.progress.current).toBeLessThanOrEqual(g.progress.target)
              expect(g.done).toBe(g.progress.current >= g.progress.target)
            }
            expect(g.detail.trim()).not.toBe('')
          }
          const sumDone = view.days.reduce((t, c) => t + c.tasksDone, 0)
          expect(view.weeks[0].tasksDone + view.weeks[1].tasksDone, ctx).toBe(sumDone)
          for (const w of view.weeks) {
            expect(w.lucidDreams).toBeLessThanOrEqual(w.dreams)
            expect(w.journalDays).toBeLessThanOrEqual(Math.min(7, w.dreams))
            expect(w.tasksDone).toBeLessThanOrEqual(w.tasksTotal)
          }
          expect(view.weeks[0].tasksTotal).toBe(14)
          expect(view.weeks[1].tasksTotal).toBe(21)
        }
        expect(views).toBeGreaterThan(1000)
        expect(active).toBeGreaterThan(200)
      } finally {
        if (original === undefined) delete env.TZ
        else env.TZ = original
      }
    })
  }
})
