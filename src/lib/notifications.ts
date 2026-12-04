/**
 * 로컬 알림 예약. 안드로이드에서는 @capacitor/local-notifications (AlarmManager),
 * 브라우저(개발/테스트)에서는 메모리 안의 가짜 백엔드를 사용합니다.
 *
 * 화면에서는 보통 이 파일을 직접 쓸 필요가 없습니다. sync.ts 가 상태 변화를 보고
 * 알아서 예약/취소합니다. 화면에서 쓰는 것은 권한 확인/요청과 테스트 알림 정도입니다.
 */
import { Capacitor } from '@capacitor/core'
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import {
  ID,
  MINUTE,
  allCueIds,
  allMorningIds,
  allRealityCheckIds,
  allWbtbIds,
  buildMorningSchedule,
  buildRealityCheckSchedule,
  buildRefillNotice,
  buildSleepSchedule,
} from './schedule'
import type { CueVolume, Settings, SleepSession } from './types'

export type NotifKind = 'rc' | 'morning' | 'wbtb' | 'cue' | 'test' | 'refill'
export type NotifPermission = 'granted' | 'denied' | 'prompt'

/** 채널 ID. android/app/src/main/java/com/lucid/dreamapp/NotificationChannels.java 와 반드시 같아야 합니다. */
export const CHANNEL = {
  rc: 'lucid_rc_v1',
  morning: 'lucid_morning_v1',
  wbtb: 'lucid_wbtb_v1',
  cue_soft: 'lucid_cue_soft_v1',
  cue_medium: 'lucid_cue_medium_v1',
  cue_loud: 'lucid_cue_loud_v1',
} as const

export function cueChannel(volume: CueVolume): string {
  return volume === 'loud' ? CHANNEL.cue_loud : volume === 'medium' ? CHANNEL.cue_medium : CHANNEL.cue_soft
}

const RC_MESSAGES: ReadonlyArray<{ title: string; body: string }> = [
  { title: '지금, 꿈일까요?', body: '코를 막고 숨을 들이쉬어 보세요. 숨이 쉬어진다면 꿈이에요.' },
  { title: '현실 확인 시간이에요', body: '손가락을 천천히 세어 보세요. 개수가 이상하면 꿈이에요.' },
  { title: '잠깐, 주위를 둘러보세요', body: '어떻게 여기까지 왔는지 떠올려 보세요. 기억이 끊겨 있다면 꿈일 수 있어요.' },
  { title: '지금 꿈꾸고 있나요?', body: '글자를 읽고, 시선을 돌렸다가 다시 읽어 보세요. 글자가 바뀌면 꿈이에요.' },
  { title: '현실 확인', body: '손가락으로 반대쪽 손바닥을 눌러 보세요. 통과한다면 꿈이에요.' },
  { title: '깨어 있나요, 꿈속인가요?', body: '진지하게 스스로에게 물어보세요. 다음에 꿈을 꾸면 알아차릴 거예요.' },
]

interface Planned {
  id: number
  at: Date
  kind: NotifKind
  title: string
  body: string
  channelId: string
  /** 정확한 시각에 울려야 하는지. (아니면 시스템이 최대 1시간까지 늦출 수 있습니다) */
  exact: boolean
}

interface PendingInfo {
  id: number
  at: number | null
  kind: NotifKind | null
}

interface Backend {
  checkPermission(): Promise<NotifPermission>
  requestPermission(): Promise<NotifPermission>
  schedule(items: Planned[]): Promise<boolean>
  cancel(ids: number[]): Promise<void>
  /** 이미 울려서 알림창에 남아 있는 알림을 지웁니다. */
  clearDelivered(ids: number[]): Promise<void>
  pending(): Promise<PendingInfo[]>
}

type ActionListener = (kind: NotifKind, id: number) => void
const actionListeners = new Set<ActionListener>()
const receivedListeners = new Set<ActionListener>()
/** 리스너가 등록되기 전에 도착한 탭 이벤트(앱이 알림으로 실행된 경우)를 보관 */
let bufferedAction: { kind: NotifKind; id: number } | null = null

function kindFromId(id: number): NotifKind | null {
  if (id === ID.refill) return 'refill'
  if (id >= ID.rcBase && id < ID.morningBase) return 'rc'
  if (id >= ID.morningBase && id < ID.wbtbBase) return 'morning'
  if (id >= ID.wbtbBase && id < ID.cueBase) return 'wbtb'
  if (id >= ID.cueBase && id < ID.test) return 'cue'
  if (id >= ID.test && id < ID.test + 10) return 'test'
  return null
}

function resolveKind(id: number, extra: unknown): NotifKind | null {
  const k = (extra as { kind?: unknown } | null | undefined)?.kind
  if (k === 'rc' || k === 'morning' || k === 'wbtb' || k === 'cue' || k === 'test' || k === 'refill') return k
  return kindFromId(id)
}

function emitAction(kind: NotifKind, id: number): void {
  if (actionListeners.size === 0) {
    bufferedAction = { kind, id }
    return
  }
  for (const l of [...actionListeners]) {
    try {
      l(kind, id)
    } catch (e) {
      console.error('[notif] action listener error', e)
    }
  }
}

function emitReceived(kind: NotifKind, id: number): void {
  for (const l of [...receivedListeners]) {
    try {
      l(kind, id)
    } catch (e) {
      console.error('[notif] received listener error', e)
    }
  }
}

/* ------------------------------------------------------------------ */
/* 안드로이드 백엔드                                                    */
/* ------------------------------------------------------------------ */

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function toPermission(v: string | undefined): NotifPermission {
  if (v === 'granted') return 'granted'
  if (v === 'denied') return 'denied'
  return 'prompt'
}

const nativeBackend: Backend = {
  async checkPermission() {
    try {
      const r = await LocalNotifications.checkPermissions()
      return toPermission(r.display)
    } catch {
      return 'denied'
    }
  },
  async requestPermission() {
    try {
      const r = await LocalNotifications.requestPermissions()
      return toPermission(r.display)
    } catch {
      return 'denied'
    }
  },
  async schedule(items) {
    let ok = true
    // 정확한 알람이 꺼져 있는데(안드로이드 12/12L 에서 사용자가 끈 경우) 정확 알람을 요청하면
    // 플러그인이 예약 도중에 시스템 설정 화면을 띄웁니다. 미리 확인해서 일반 알람으로 낮춥니다.
    let exactAllowed = true
    if (items.some((n) => n.exact)) {
      try {
        exactAllowed = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted'
      } catch {
        exactAllowed = false
      }
    }
    for (const group of chunk(items, 25)) {
      const notifications: LocalNotificationSchema[] = group.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        channelId: n.channelId,
        schedule: { at: n.at, allowWhileIdle: true },
        isExactNotification: n.exact && exactAllowed,
        smallIcon: 'ic_stat_lucid',
        iconColor: '#8B7CF6',
        autoCancel: true,
        // 예약 시각은 여기서 다시 읽습니다 (플러그인이 돌려주는 schedule.at 은 자바 날짜 문자열이라 믿을 수 없음)
        extra: { kind: n.kind, at: n.at.getTime() },
      }))
      try {
        await LocalNotifications.schedule({ notifications })
      } catch (e) {
        ok = false
        console.warn('[notif] 예약 실패', e)
      }
    }
    return ok
  },
  async cancel(ids) {
    for (const group of chunk(ids, 100)) {
      try {
        await LocalNotifications.cancel({ notifications: group.map((id) => ({ id })) })
      } catch (e) {
        console.warn('[notif] 취소 실패', e)
      }
    }
  },
  async clearDelivered(ids) {
    if (ids.length === 0) return
    try {
      await LocalNotifications.removeDeliveredNotificationsById({ ids })
    } catch (e) {
      console.warn('[notif] 표시된 알림 지우기 실패', e)
    }
  },
  async pending() {
    try {
      // getPending() 은 이미 울린 알림까지 돌려주므로, 아직 기다리는 것만 고릅니다.
      const r = await LocalNotifications.getAll({ state: 'SCHEDULED' })
      return r.notifications.map((n) => ({ id: n.id, at: plannedTime(n), kind: resolveKind(n.id, n.extra) }))
    } catch {
      return []
    }
  },
}

/** 알림에 담아 둔 예약 시각(ms). 없으면 schedule.at 을 해석해 봅니다. */
function plannedTime(n: { extra?: unknown; schedule?: { at?: unknown } }): number | null {
  const fromExtra = (n.extra as { at?: unknown } | null | undefined)?.at
  if (typeof fromExtra === 'number' && Number.isFinite(fromExtra)) return fromExtra
  const raw = n.schedule?.at
  if (raw instanceof Date || typeof raw === 'string' || typeof raw === 'number') {
    const t = new Date(raw).getTime()
    if (Number.isFinite(t)) return t
  }
  return null
}

/* ------------------------------------------------------------------ */
/* 브라우저(개발/테스트) 백엔드                                          */
/* ------------------------------------------------------------------ */

interface WebPending extends Planned {
  timer: number | null
}
const webPending = new Map<number, WebPending>()

function webPermission(): NotifPermission {
  try {
    const v = window.localStorage.getItem('lucid.test.notifPermission')
    if (v === 'denied' || v === 'prompt' || v === 'granted') return v
  } catch {
    // 무시
  }
  return 'granted'
}

function exposeWebState(): void {
  try {
    const w = window as unknown as { __lucidNotifications?: unknown }
    w.__lucidNotifications = [...webPending.values()]
      .map((n) => ({
        id: n.id,
        at: n.at.getTime(),
        kind: n.kind,
        title: n.title,
        body: n.body,
        channelId: n.channelId,
        exact: n.exact,
      }))
      .sort((a, b) => a.at - b.at)
  } catch {
    // 무시
  }
}

const webBackend: Backend = {
  async checkPermission() {
    return webPermission()
  },
  async requestPermission() {
    const p = webPermission()
    if (p === 'prompt') {
      try {
        window.localStorage.setItem('lucid.test.notifPermission', 'granted')
      } catch {
        // 무시
      }
      return 'granted'
    }
    return p
  },
  async schedule(items) {
    if (webPermission() !== 'granted') return false
    for (const n of items) {
      const prev = webPending.get(n.id)
      if (prev?.timer != null) window.clearTimeout(prev.timer)
      const delay = n.at.getTime() - Date.now()
      let timer: number | null = null
      if (delay < 2_000_000_000) {
        timer = window.setTimeout(
          () => {
            webPending.delete(n.id)
            exposeWebState()
            emitReceived(n.kind, n.id)
          },
          Math.max(0, delay),
        )
      }
      webPending.set(n.id, { ...n, timer })
    }
    exposeWebState()
    return true
  },
  async cancel(ids) {
    for (const id of ids) {
      const prev = webPending.get(id)
      if (prev?.timer != null) window.clearTimeout(prev.timer)
      webPending.delete(id)
    }
    exposeWebState()
  },
  async clearDelivered() {
    // 브라우저 백엔드는 알림창이 없습니다.
  },
  async pending() {
    return [...webPending.values()].map((n) => ({ id: n.id, at: n.at.getTime(), kind: n.kind }))
  },
}

const backend: Backend = Capacitor.isNativePlatform() ? nativeBackend : webBackend

/* ------------------------------------------------------------------ */
/* 공개 API                                                            */
/* ------------------------------------------------------------------ */

/** 예약/취소가 서로 섞이지 않도록 한 줄로 세웁니다. */
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

let listenersReady = false

const LAST_TAP_KEY = 'lucid.lastTap.v1'
const TAP_HISTORY_MAX = 200

function readTapHistory(): string[] {
  const raw = window.localStorage.getItem(LAST_TAP_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string')
  } catch {
    // 예전 형식(문자열 하나)이면 아래에서 그대로 한 건으로 봅니다.
  }
  return [raw]
}

/**
 * 이미 처리한 알림 탭이면 true. (같은 ID 라도 예약 시각이 다르면 새 알림)
 * 안드로이드는 액티비티를 다시 만들 때 그 액티비티를 처음 띄운 인텐트를 다시 전달하므로,
 * 한참 전에 누른 알림이 다시 '눌린' 것처럼 들어올 수 있습니다. 최근에 처리한 탭을 기억해 두고 걸러 냅니다.
 */
export function isReplayedTap(id: number, at: number | null): boolean {
  if (at === null) return false
  const key = `${id}|${at}`
  try {
    const history = readTapHistory()
    if (history.includes(key)) return true
    history.push(key)
    window.localStorage.setItem(LAST_TAP_KEY, JSON.stringify(history.slice(-TAP_HISTORY_MAX)))
  } catch {
    // 저장소를 못 쓰면 걸러 내지 않습니다.
  }
  return false
}

/** 앱 시작 시 한 번 호출: 알림 탭/수신 이벤트 연결 */
export async function initNotifications(): Promise<void> {
  if (listenersReady) return
  listenersReady = true
  if (!Capacitor.isNativePlatform()) return
  try {
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const n = action.notification
      if (!n || typeof n.id !== 'number') return
      // 화면이 다시 만들어지면 안드로이드가 같은 탭을 한 번 더 전달할 수 있어서 걸러 냅니다.
      if (isReplayedTap(n.id, plannedTime(n))) return
      const kind = resolveKind(n.id, n.extra)
      if (kind) emitAction(kind, n.id)
    })
    await LocalNotifications.addListener('localNotificationReceived', (n) => {
      const kind = resolveKind(n.id, n.extra)
      if (kind) emitReceived(kind, n.id)
    })
  } catch (e) {
    console.warn('[notif] 리스너 등록 실패', e)
  }
}

/** 알림을 탭해서 앱에 들어왔을 때 호출됩니다. 해제 함수를 반환합니다. */
export function onNotificationAction(cb: ActionListener): () => void {
  actionListeners.add(cb)
  if (bufferedAction) {
    const b = bufferedAction
    bufferedAction = null
    try {
      cb(b.kind, b.id)
    } catch (e) {
      console.error('[notif] action listener error', e)
    }
  }
  return () => {
    actionListeners.delete(cb)
  }
}

/** 앱이 켜져 있는 동안 알림이 울리면 호출됩니다. 해제 함수를 반환합니다. */
export function onNotificationReceived(cb: ActionListener): () => void {
  receivedListeners.add(cb)
  return () => {
    receivedListeners.delete(cb)
  }
}

export function getNotificationPermission(): Promise<NotifPermission> {
  return backend.checkPermission()
}

/** 권한을 요청합니다. 이미 허용돼 있으면 바로 'granted' */
export async function requestNotificationPermission(): Promise<NotifPermission> {
  const current = await backend.checkPermission()
  if (current === 'granted') return 'granted'
  return backend.requestPermission()
}

/** 정확한 알람 권한 (안드로이드 12+). 브라우저에서는 항상 'granted' */
export async function getExactAlarmPermission(): Promise<'granted' | 'denied'> {
  if (!Capacitor.isNativePlatform()) return 'granted'
  try {
    const r = await LocalNotifications.checkExactNotificationSetting()
    return r.exact_alarm === 'granted' ? 'granted' : 'denied'
  } catch {
    return 'granted'
  }
}

/** '알람 및 리마인더' 시스템 설정 화면을 엽니다. */
export async function openExactAlarmSettings(): Promise<'granted' | 'denied'> {
  if (!Capacitor.isNativePlatform()) return 'granted'
  try {
    const r = await LocalNotifications.changeExactNotificationSetting()
    return r.exact_alarm === 'granted' ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

/** 현실 확인 + 아침 일기 알림을 설정에 맞게 다시 예약합니다. (권한이 없으면 취소만) */
export function syncDailyReminders(settings: Settings, now: Date = new Date()): Promise<void> {
  return enqueue(async () => {
    const dailyIds = [...allRealityCheckIds(), ...allMorningIds(), ID.refill]
    await backend.cancel(dailyIds)
    // 알림창에 쌓인 지난 알림을 치웁니다. 안드로이드는 앱 하나가 띄울 수 있는 알림 수(기기에 따라 25~50개)를
    // 넘으면 새 알림을 조용히 버리므로, 쌓아 두면 밤의 알람이나 신호가 울리지 않을 수 있습니다.
    await backend.clearDelivered(dailyIds)
    // 온보딩(안내 확인)을 마치기 전에는 알림을 보내지 않습니다.
    if (!settings.onboarded) return
    if ((await backend.checkPermission()) !== 'granted') return
    const items: Planned[] = []
    for (const p of buildRealityCheckSchedule(now, settings)) {
      const msg = RC_MESSAGES[p.id % RC_MESSAGES.length]
      items.push({
        id: p.id,
        at: p.at,
        kind: 'rc',
        title: msg.title,
        body: msg.body,
        channelId: CHANNEL.rc,
        exact: true,
      })
    }
    for (const p of buildMorningSchedule(now, settings)) {
      items.push({
        id: p.id,
        at: p.at,
        kind: 'morning',
        title: '어젯밤 꿈을 기록해 보세요',
        body: '움직이기 전에 꿈을 떠올리고, 기억나는 것부터 적어 두세요.',
        channelId: CHANNEL.morning,
        // 일어나는 시각에 맞춰야 의미가 있으므로 정확 알람으로 예약합니다.
        exact: true,
      })
    }
    const refill = buildRefillNotice(now, settings)
    if (refill && refill.at.getTime() > now.getTime() + MINUTE) {
      items.push({
        id: refill.id,
        at: refill.at,
        kind: 'refill',
        title: '루시드 알림이 곧 멈춰요',
        body: '앱을 오래 열지 않아 예약해 둔 알림이 내일까지만 남았어요. 한 번 열어 주시면 다시 채워 둘게요.',
        channelId: CHANNEL.morning,
        exact: false,
      })
    }
    if (items.length > 0) await backend.schedule(items)
  })
}

/** 수면 세션의 WBTB 알람과 소리 신호를 예약합니다. session 이 null 이면 모두 취소합니다. */
export function syncSleepSession(session: SleepSession | null, now: number = Date.now()): Promise<boolean> {
  return enqueue(async () => {
    await backend.cancel([...allWbtbIds(), ...allCueIds()])
    if (!session || session.endedAt !== null) {
      // 세션이 끝나면 알림창에 남은 알람/신호 알림도 치웁니다.
      await backend.clearDelivered([...allWbtbIds(), ...allCueIds()])
      return true
    }
    if (session.wbtbWokeAt !== null) await backend.clearDelivered(allWbtbIds())
    // 낮 동안 쌓인 알림을 치워, 밤사이 알람·신호가 알림 개수 한도에 걸리지 않게 합니다.
    await backend.clearDelivered([...allRealityCheckIds(), ...allMorningIds(), ID.refill])
    if ((await backend.checkPermission()) !== 'granted') return false
    const cutoff = now + 5_000
    const items: Planned[] = []
    // WBTB 로 이미 깼다면 알람을 더 울리지 않습니다.
    if (session.wbtbAt !== null && session.wbtbWokeAt === null) {
      const rings = buildSleepSchedule(session.startedAt, session.plan).wbtbRings
      const base = rings.length > 0 ? rings[0] : session.wbtbAt
      const shift = session.wbtbAt - base
      rings.forEach((t, i) => {
        const at = t + shift
        if (at > cutoff) {
          items.push({
            id: ID.wbtbBase + i,
            at: new Date(at),
            kind: 'wbtb',
            title: 'WBTB 시간이에요 — 잠깐 일어나세요',
            body: '방금 꾼 꿈을 떠올리고, 탭해서 MILD 를 시작하세요.',
            channelId: CHANNEL.wbtb,
            exact: true,
          })
        }
      })
    }
    session.cueTimes.forEach((t, i) => {
      if (t > cutoff && i < allCueIds().length) {
        items.push({
          id: ID.cueBase + i,
          at: new Date(t),
          kind: 'cue',
          title: '루시드 신호',
          body: '이 소리가 들리면 — 지금 꿈꾸고 있는지 확인하세요.',
          channelId: cueChannel(session.plan.cueVolume),
          exact: true,
        })
      }
    })
    if (items.length === 0) return true
    return backend.schedule(items)
  })
}

/** 몇 초 뒤에 울리는 테스트 알림. 예약에 성공하면 true */
export function sendTestNotification(
  kind: 'rc' | 'wbtb' | 'cue',
  volume: CueVolume = 'soft',
  delaySeconds = 5,
): Promise<boolean> {
  return enqueue(async () => {
    if ((await backend.checkPermission()) !== 'granted') return false
    const channelId = kind === 'rc' ? CHANNEL.rc : kind === 'wbtb' ? CHANNEL.wbtb : cueChannel(volume)
    const title =
      kind === 'rc' ? '테스트: 현실 확인 알림' : kind === 'wbtb' ? '테스트: WBTB 알람' : '테스트: 루시드 신호'
    const idOffset = kind === 'rc' ? 0 : kind === 'wbtb' ? 1 : 2
    await backend.cancel([ID.test + idOffset])
    return backend.schedule([
      {
        id: ID.test + idOffset,
        at: new Date(Date.now() + Math.max(1, delaySeconds) * 1000),
        kind: 'test',
        title,
        body: '실제 알림은 이렇게 울려요.',
        channelId,
        exact: true,
      },
    ])
  })
}

export interface PendingSummary {
  rc: number
  morning: number
  wbtb: number
  cue: number
  /** 다음 현실 확인 알림 시각 */
  nextRcAt: number | null
}

/** 현재 예약돼 있는 알림 요약 */
export async function getPendingSummary(): Promise<PendingSummary> {
  const list = await enqueue(() => backend.pending())
  const s: PendingSummary = { rc: 0, morning: 0, wbtb: 0, cue: 0, nextRcAt: null }
  const now = Date.now() - MINUTE
  for (const n of list) {
    if (n.kind === 'rc') {
      s.rc++
      if (n.at !== null && n.at > now && (s.nextRcAt === null || n.at < s.nextRcAt)) s.nextRcAt = n.at
    } else if (n.kind === 'morning') s.morning++
    else if (n.kind === 'wbtb') s.wbtb++
    else if (n.kind === 'cue') s.cue++
  }
  return s
}

/** 테스트 전용: 알림 탭을 흉내 냅니다. */
export function __simulateNotificationAction(kind: NotifKind, id = 0): void {
  emitAction(kind, id)
}
