import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconDownload, IconTrash, IconUpload } from '../../components/icons'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Screen,
  SectionTitle,
  Stepper,
  TagInput,
  ToggleRow,
  toast,
} from '../../components/ui'
import { MILD_PHRASE } from '../../content/techniques'
import { importBackup, parseBackup, shareBackup, type BackupCounts } from '../../lib/backup'
import { daysBetween, formatDate, formatTime, isHHMM, minutesOfDay, toDateKey, todayKey } from '../../lib/dates'
import {
  getExactAlarmPermission,
  getNotificationPermission,
  getPendingSummary,
  openExactAlarmSettings,
  requestNotificationPermission,
  sendTestNotification,
  type NotifPermission,
  type PendingSummary,
} from '../../lib/notifications'
import { onAppResume } from '../../lib/platform'
import { RC_DAYS_AHEAD } from '../../lib/schedule'
import { actions, useStore } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { openTtsSettings, speak, stopSpeaking } from '../../lib/tts'
import { LIMITS, MY_SIGNS_MAX, type CueVolume, type Settings } from '../../lib/types'
import { useVoiceDevice, type VoiceDevice } from '../practice/useVoiceGuide'
import './more.css'

type ExactPermission = 'granted' | 'denied'

/** 현실 확인 알림 구간의 최소 길이(분) */
const MIN_RC_WINDOW_MINUTES = 60
const MAX_IMPORT_BYTES = 50 * 1024 * 1024
const NEED_PERMISSION_MESSAGE = '먼저 알림을 허용해 주세요'

/* ------------------------------ 공통 ------------------------------ */

function useMountedRef(): RefObject<boolean> {
  const ref = useRef(true)
  useEffect(() => {
    ref.current = true
    return () => {
      ref.current = false
    }
  }, [])
  return ref
}

function Section({ title, testId, children }: { title: string; testId?: string; children: ReactNode }) {
  return (
    <section className="stack-sm" data-testid={testId}>
      <SectionTitle>{title}</SectionTitle>
      <Card>{children}</Card>
    </section>
  )
}

/** 몇 초 뒤 울리는 테스트 알림을 보내고 결과를 토스트로 알려 줍니다. */
async function runTestNotification(kind: 'rc' | 'wbtb' | 'cue', successMessage: string, volume?: CueVolume): Promise<void> {
  try {
    const ok = await sendTestNotification(kind, volume)
    toast(ok ? successMessage : NEED_PERMISSION_MESSAGE)
  } catch {
    toast('알림을 보내지 못했어요. 잠시 뒤에 다시 해 주세요.')
  }
}

/* ------------------------------ 권한 상태 ------------------------------ */

interface PermissionState {
  notif: NotifPermission | null
  exact: ExactPermission | null
}

/**
 * 알림/정확한 알람 권한을 읽어 옵니다. 앱으로 돌아올 때마다 다시 확인하고,
 * 권한이 새로 허용된 것을 알아차리면 알림을 다시 예약합니다.
 */
function usePermissions(): { perm: PermissionState; reload: () => void; syncTick: number } {
  const [perm, setPerm] = useState<PermissionState>({ notif: null, exact: null })
  const [version, setVersion] = useState(0)
  const [syncTick, setSyncTick] = useState(0)
  const prev = useRef<PermissionState>({ notif: null, exact: null })

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      const result = await Promise.all([getNotificationPermission(), getExactAlarmPermission()]).catch(() => null)
      if (result === null || cancelled) return
      const [notif, exact] = result
      const before = prev.current
      const gained =
        (before.notif !== null && before.notif !== 'granted' && notif === 'granted') ||
        (before.exact === 'denied' && exact === 'granted')
      prev.current = { notif, exact }
      setPerm({ notif, exact })
      if (gained) {
        await resyncAll()
        if (!cancelled) setSyncTick((t) => t + 1)
      }
    }
    void load()
    const off = onAppResume(() => void load())
    return () => {
      cancelled = true
      off()
    }
  }, [version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { perm, reload, syncTick }
}

/* ------------------------------ 1. 현실 확인 알림 ------------------------------ */

function rcWindowError(start: string, end: string): string | null {
  if (!isHHMM(start) || !isHHMM(end)) return '시작 시각과 종료 시각을 모두 입력해 주세요.'
  if (minutesOfDay(end) - minutesOfDay(start) < MIN_RC_WINDOW_MINUTES) {
    return '종료 시각은 시작 시각보다 1시간 이상 늦어야 해요.'
  }
  return null
}

function describePending(summary: PendingSummary): string {
  if (summary.rc <= 0) return '예약된 알림이 없어요'
  const at = summary.nextRcAt
  if (at === null) return `예약 ${summary.rc}개`
  const dayDiff = daysBetween(todayKey(), toDateKey(at))
  const day = dayDiff <= 0 ? '' : dayDiff === 1 ? '내일 ' : `${formatDate(at)} `
  return `다음 알림 ${day}${formatTime(at)} · 예약 ${summary.rc}개`
}

/**
 * 예약된 알림 요약. key 가 바뀌면 바로 한 번, 예약이 끝났을 약 1초 뒤에 한 번 더 읽습니다.
 * 앱으로 돌아왔을 때도 다시 읽어서, 그사이 이미 울린 알림을 "다음 알림"으로 보여 주지 않게 합니다.
 */
function usePendingSummary(key: string): PendingSummary | null {
  // settled: 예약이 끝났을 시점(약 1초 뒤)에 다시 읽은 값인지
  const [state, setState] = useState<{ key: string; summary: PendingSummary; settled: boolean } | null>(null)
  useEffect(() => {
    let cancelled = false
    let timer: number | null = null
    const load = (settled: boolean): void => {
      getPendingSummary()
        .then((summary) => {
          if (!cancelled) setState({ key, summary, settled })
        })
        .catch(() => {})
    }
    const refresh = (): void => {
      load(false)
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        load(true)
      }, 1000)
    }
    refresh()
    const off = onAppResume(refresh)
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
      off()
    }
  }, [key])
  if (state === null) return null
  // 알림을 막 켠 직후에는 아직 예약 전이라 0개로 읽힙니다. "없음"은 다시 확인한 값일 때만 믿고,
  // 그 전에는 확인 중으로 보여 줍니다. (그러지 않으면 켜자마자 "예약된 알림이 없어요"가 잠깐 보여요)
  if (state.summary.rc <= 0 && !(state.settled && state.key === key)) return null
  return state.summary
}

function RealityCheckSection({
  settings,
  notif,
  syncTick,
}: {
  settings: Settings
  notif: NotifPermission | null
  syncTick: number
}) {
  // 저장할 수 없는 값을 입력하는 동안만 화면에 따로 들고 있습니다. (null = 저장된 값 표시)
  const [startDraft, setStartDraft] = useState<string | null>(null)
  const [endDraft, setEndDraft] = useState<string | null>(null)
  const startId = useId()
  const endId = useId()
  const errorId = useId()

  const start = startDraft ?? settings.rcStart
  const end = endDraft ?? settings.rcEnd
  const error = rcWindowError(start, end)
  const unsaved = startDraft !== null || endDraft !== null

  const summary = usePendingSummary(
    [settings.rcEnabled, settings.rcPerDay, settings.rcStart, settings.rcEnd, notif, syncTick].join('|'),
  )

  const onTime = (which: 'start' | 'end', value: string): void => {
    const nextStart = which === 'start' ? value : start
    const nextEnd = which === 'end' ? value : end
    if (rcWindowError(nextStart, nextEnd) === null) {
      actions.updateSettings({ rcStart: nextStart, rcEnd: nextEnd })
      setStartDraft(null)
      setEndDraft(null)
    } else if (which === 'start') {
      setStartDraft(value)
    } else {
      setEndDraft(value)
    }
  }

  return (
    <Section title="현실 확인 알림" testId="settings-rc">
      <ToggleRow
        title="현실 확인 알림 받기"
        description="낮 동안 불규칙한 시각에 지금 꿈인지 확인해 보라고 알려 드려요"
        checked={settings.rcEnabled}
        onChange={(rcEnabled) => actions.updateSettings({ rcEnabled })}
        testId="settings-rc-toggle"
      />
      {settings.rcEnabled ? (
        <>
          <div className="row-between">
            <span className="field-label">하루 횟수</span>
            <Stepper
              value={settings.rcPerDay}
              onChange={(rcPerDay) => actions.updateSettings({ rcPerDay })}
              min={LIMITS.rcPerDay.min}
              max={LIMITS.rcPerDay.max}
              format={(v) => `${v}번`}
              label="하루 횟수"
              testId="settings-rc-count"
            />
          </div>
          <div className="more-time-grid">
            <Field label="시작" htmlFor={startId}>
              <input
                id={startId}
                type="time"
                className="input"
                value={start}
                aria-invalid={error !== null}
                aria-describedby={error !== null ? errorId : undefined}
                data-testid="settings-rc-start"
                onChange={(e) => onTime('start', e.target.value)}
              />
            </Field>
            <Field label="종료" htmlFor={endId}>
              <input
                id={endId}
                type="time"
                className="input"
                value={end}
                aria-invalid={error !== null}
                aria-describedby={error !== null ? errorId : undefined}
                data-testid="settings-rc-end"
                onChange={(e) => onTime('end', e.target.value)}
              />
            </Field>
          </div>
          {error !== null ? (
            <p id={errorId} className="small more-danger-text" role="alert" data-testid="settings-rc-error">
              {error}
              {unsaved ? ' 지금 입력한 시각은 아직 저장되지 않았어요.' : ''}
            </p>
          ) : null}
          <p className="small muted" data-testid="settings-rc-pending">
            {summary === null ? '예약된 알림을 확인하고 있어요' : describePending(summary)}
          </p>
          {notif !== null && notif !== 'granted' ? (
            <p className="small more-danger-text">알림 권한이 꺼져 있어서 알림이 오지 않아요. 아래에서 허용해 주세요.</p>
          ) : null}
          <p className="tiny faint">
            알림은 {RC_DAYS_AHEAD}일 치를 미리 예약해 두고, 앱을 열 때마다 새로 채워요.
          </p>
          <Button
            variant="secondary"
            data-testid="settings-rc-test"
            onClick={() => void runTestNotification('rc', '5초 뒤에 테스트 알림이 와요')}
          >
            테스트 알림 보내기
          </Button>
        </>
      ) : null}
    </Section>
  )
}

/* ------------------------------ 2. 아침 꿈 일기 알림 ------------------------------ */

function MorningSection({ settings }: { settings: Settings }) {
  const [draft, setDraft] = useState<string | null>(null)
  const timeId = useId()
  const errorId = useId()
  const value = draft ?? settings.morningTime
  const invalid = !isHHMM(value)

  const onTime = (next: string): void => {
    if (isHHMM(next)) {
      actions.updateSettings({ morningTime: next })
      setDraft(null)
    } else {
      setDraft(next)
    }
  }

  return (
    <Section title="아침 꿈 일기 알림" testId="settings-morning">
      <ToggleRow
        title="아침 알림 받기"
        description="일어나자마자 꿈을 적을 수 있게 알려 드려요"
        checked={settings.morningEnabled}
        onChange={(morningEnabled) => actions.updateSettings({ morningEnabled })}
        testId="settings-morning-toggle"
      />
      {settings.morningEnabled ? (
        <>
          <div className="row-between">
            <label className="field-label" htmlFor={timeId}>
              알림 시각
            </label>
            <input
              id={timeId}
              type="time"
              className="input"
              value={value}
              aria-invalid={invalid}
              aria-describedby={invalid ? errorId : undefined}
              data-testid="settings-morning-time"
              onChange={(e) => onTime(e.target.value)}
            />
          </div>
          {invalid ? (
            <p id={errorId} className="small more-danger-text" role="alert" data-testid="settings-morning-error">
              알림 시각을 입력해 주세요. 지금은 이전 시각으로 저장돼 있어요.
            </p>
          ) : null}
        </>
      ) : null}
    </Section>
  )
}

/* ------------------------------ 3. 알림 권한 ------------------------------ */

function PermissionBadge({ granted }: { granted: boolean | null }) {
  if (granted === null) return <Badge variant="neutral">확인 중</Badge>
  return granted ? <Badge variant="success">허용됨</Badge> : <Badge variant="neutral">꺼짐</Badge>
}

function PermissionSection({ perm, reload }: { perm: PermissionState; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const mounted = useMountedRef()

  const allowNotifications = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    const result = await requestNotificationPermission().catch((): NotifPermission => 'denied')
    if (result === 'granted') toast('알림을 허용했어요')
    else toast('휴대폰 설정의 앱 > 루시드 > 알림에서 허용해 주세요')
    if (!mounted.current) {
      // 그사이 화면을 떠났다면 권한을 다시 읽어 줄 곳이 없으니 여기서 바로 예약합니다.
      if (result === 'granted') void resyncAll()
      return
    }
    // 화면이 남아 있으면 권한을 다시 읽어 오는 과정(usePermissions)에서 알림을 새로 예약합니다.
    setBusy(false)
    reload()
  }

  const allowExactAlarms = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await openExactAlarmSettings()
    } catch {
      // 설정 화면을 열지 못해도 아래에서 상태를 다시 확인합니다.
    }
    if (!mounted.current) return
    setBusy(false)
    reload()
  }

  return (
    <Section title="알림 권한" testId="settings-permission">
      <div className="row-between" data-testid="settings-notif-permission">
        <span className="h3">알림</span>
        <PermissionBadge granted={perm.notif === null ? null : perm.notif === 'granted'} />
      </div>
      {perm.notif !== null && perm.notif !== 'granted' ? (
        <>
          <p className="small muted">알림을 허용해야 현실 확인 알림과 밤 알람이 울려요.</p>
          <Button data-testid="settings-allow-notif" disabled={busy} onClick={() => void allowNotifications()}>
            알림 허용
          </Button>
        </>
      ) : null}
      <hr className="divider" />
      <div className="row-between" data-testid="settings-exact-permission">
        <span className="h3">정확한 알람</span>
        <PermissionBadge granted={perm.exact === null ? null : perm.exact === 'granted'} />
      </div>
      {perm.exact === 'denied' ? (
        <>
          <p className="small muted">WBTB 알람과 소리 신호가 정해진 시각에 울리려면 필요해요.</p>
          <Button
            variant="secondary"
            data-testid="settings-allow-exact"
            disabled={busy}
            onClick={() => void allowExactAlarms()}
          >
            정확한 알람 허용
          </Button>
        </>
      ) : null}
      <p className="tiny faint">
        알람이 울리지 않는다면 휴대폰 설정에서 루시드를 배터리 최적화 대상에서 빼 주세요.
      </p>
      <p className="tiny faint">
        스마트워치를 차고 잔다면 워치 앱(Galaxy Wearable 등)의 ‘워치 착용 중 휴대전화 알림 음소거’를 꺼 주세요. 켜져
        있으면 휴대폰에서 알람 소리가 나지 않아요.
      </p>
    </Section>
  )
}

/* ------------------------------ 4. 알람 테스트 ------------------------------ */

function AlarmTestSection({ cueVolume }: { cueVolume: CueVolume }) {
  return (
    <Section title="알람 테스트" testId="settings-alarm-test">
      <p className="small muted">
        자기 전에 소리 크기를 미리 확인해 보세요. 누르고 5초 뒤에 울려요. 스마트워치를 차고 잔다면 워치를 찬 채로 해
        보세요.
      </p>
      <Button
        variant="secondary"
        data-testid="settings-test-wbtb"
        onClick={() => void runTestNotification('wbtb', '5초 뒤에 WBTB 알람이 울려요')}
      >
        WBTB 알람 테스트 (5초 뒤)
      </Button>
      <Button
        variant="secondary"
        data-testid="settings-test-cue"
        onClick={() => void runTestNotification('cue', '5초 뒤에 소리 신호가 울려요', cueVolume)}
      >
        소리 신호 테스트 (5초 뒤)
      </Button>
    </Section>
  )
}

/* ------------------------------ 5. MILD 다짐 문구 ------------------------------ */

function MildPhraseSection({ saved }: { saved: string }) {
  // 입력 중인 값 (null = 저장된 값 표시). 포커스가 빠질 때 저장합니다.
  const [draft, setDraft] = useState<string | null>(null)
  const draftRef = useRef<string | null>(null)
  const inputId = useId()

  const update = (next: string | null): void => {
    draftRef.current = next
    setDraft(next)
  }

  const commit = (): void => {
    const pending = draftRef.current
    if (pending === null) return
    update(null)
    if (pending.trim() !== saved) actions.updateSettings({ mildPhrase: pending })
  }

  // 포커스가 빠지기 전에 화면을 떠나도(하드웨어 뒤로 가기) 입력한 문구를 잃지 않게 합니다.
  useEffect(() => {
    return () => {
      const pending = draftRef.current
      if (pending === null) return
      draftRef.current = null
      actions.updateSettings({ mildPhrase: pending })
    }
  }, [])

  return (
    <Section title="MILD 다짐 문구" testId="settings-mild">
      <Field label="잠들기 전에 되뇌는 문구" htmlFor={inputId} hint={`비워 두면 기본 문구를 써요: "${MILD_PHRASE}"`}>
        <input
          id={inputId}
          className="input"
          value={draft ?? saved}
          maxLength={120}
          placeholder={MILD_PHRASE}
          enterKeyHint="done"
          autoComplete="off"
          data-testid="settings-mild-phrase"
          onChange={(e) => update(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
      </Field>
    </Section>
  )
}

/* ------------------------------ 음성 안내 (진동 구역 다음에 놓입니다) ------------------------------ */

/** 들어 보기에서 읽는 문장 (둘째 문장은 SSILD 의 시각 안내와 같아요) */
const VOICE_SAMPLE = '음성 안내는 이런 목소리로 들려요. 감은 눈 뒤의 어둠을 그저 바라보세요.'

const VOICE_STATUS_TEXT: Record<VoiceDevice, string> = {
  checking: '음성을 확인하고 있어요',
  ready: '이 휴대폰의 한국어 음성으로 읽어 드려요. 소리 크기는 미디어 음량을 따라가요.',
  'no-korean':
    '이 휴대폰에 설치된 한국어 음성을 찾지 못했어요. 휴대폰의 음성 설정에서 한국어 음성을 내려받고 돌아오면 다시 확인해요. 그때까지 훈련은 지금처럼 소리와 진동, 화면 글자로 안내해요.',
  unsupported: '이 환경에서는 음성 안내를 쓸 수 없어요. 훈련은 지금처럼 소리와 진동, 화면 글자로 안내해요.',
}

function VoiceSection({ enabled }: { enabled: boolean }) {
  const device = useVoiceDevice()
  const [playing, setPlaying] = useState(false)
  const seq = useRef(0)
  /** 지금 들어 보는 중인 요청의 번호 (없으면 null). 멈춘 뒤에 늦게 도착한 결과를 걸러 냅니다. */
  const sample = useRef<number | null>(null)

  const stopSample = useCallback((): void => {
    if (sample.current === null) return
    sample.current = null
    stopSpeaking()
  }, [])

  // 화면을 떠나면 들어 보던 소리를 멈춥니다.
  useEffect(() => stopSample, [stopSample])

  const listen = async (): Promise<void> => {
    if (sample.current !== null) {
      // 멈추기: 엔진의 대답을 기다리지 않고 바로 버튼을 되돌립니다.
      stopSample()
      setPlaying(false)
      return
    }
    const mine = ++seq.current
    sample.current = mine
    setPlaying(true)
    const outcome = await speak(VOICE_SAMPLE)
    if (sample.current !== mine) return
    sample.current = null
    setPlaying(false)
    if (outcome === 'failed') toast('음성을 읽지 못했어요. 휴대폰의 음성 설정을 확인해 주세요.')
  }

  const openSettings = async (): Promise<void> => {
    const opened = await openTtsSettings()
    if (!opened) toast('음성 설정을 열지 못했어요. 휴대폰 설정에서 음성으로 읽어 주기(TTS) 항목을 찾아 주세요.')
  }

  return (
    <Section title="음성 안내" testId="settings-voice">
      <ToggleRow
        title="눈 감고 듣는 음성 안내"
        description="MILD, SSILD, 소리 신호 훈련의 안내 문장을 휴대폰 음성으로 읽어 드려요"
        checked={enabled}
        onChange={(voiceGuide) => actions.updateSettings({ voiceGuide })}
        testId="settings-voice-toggle"
      />
      <p
        className={enabled && device === 'no-korean' ? 'small more-danger-text' : 'small muted'}
        data-testid="settings-voice-status"
      >
        {VOICE_STATUS_TEXT[device]}
      </p>
      {device === 'ready' ? (
        <Button variant="secondary" data-testid="settings-voice-test" onClick={() => void listen()}>
          {playing ? '멈추기' : '들어 보기'}
        </Button>
      ) : null}
      {device === 'no-korean' ? (
        <Button variant="secondary" data-testid="settings-voice-open" onClick={() => void openSettings()}>
          휴대폰 음성 설정 열기
        </Button>
      ) : null}
      {device === 'ready' || device === 'no-korean' ? (
        <p className="tiny faint">
          목소리는 휴대폰에 설치된 음성 엔진에 따라 달라요. 인터넷이 필요한 음성은 쓰지 않아요.
        </p>
      ) : null}
    </Section>
  )
}

/* ------------------------------ 8. 백업 ------------------------------ */

function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsText(file)
  })
}

function BackupSection({ hasActiveSession, onImported }: { hasActiveSession: boolean; onImported: () => void }) {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ text: string; counts: BackupCounts } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const mounted = useMountedRef()

  const onExport = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const result = await shareBackup()
      if (result === 'shared') toast('백업 파일을 만들었어요')
      else if (result === 'downloaded') toast('백업 파일을 내려받았어요')
      else if (result === 'failed') toast('백업에 실패했어요')
    } catch {
      toast('백업에 실패했어요')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const onFileChosen = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = e.currentTarget
    const file = input.files?.[0]
    // 같은 파일을 다시 고를 수 있도록 비워 둡니다.
    input.value = ''
    if (!file) return
    if (file.size > MAX_IMPORT_BYTES) {
      toast('파일이 너무 커요. 루시드 백업 파일(.json)이 맞는지 확인해 주세요.')
      return
    }
    let text: string
    try {
      text = await readFileText(file)
    } catch {
      toast('파일을 읽을 수 없어요. 다시 시도해 주세요.')
      return
    }
    const parsed = parseBackup(text)
    if (!parsed.ok) {
      toast(parsed.error)
      return
    }
    if (mounted.current) setPending({ text, counts: parsed.counts })
  }

  const confirmImport = async (): Promise<void> => {
    const target = pending
    if (!target || busy) return
    setPending(null)
    setBusy(true)
    try {
      const result = await importBackup(target.text)
      if (result.ok) {
        toast('가져왔어요')
        if (mounted.current) onImported()
      } else {
        toast(result.error)
      }
    } catch {
      toast('백업을 가져오지 못했어요')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <Section title="백업" testId="settings-backup">
      <p className="small muted">
        기록은 이 기기에만 저장돼요. 기기를 바꾸거나 앱을 지우기 전에 백업 파일을 만들어 안전한 곳에 보관해 주세요.
      </p>
      <Button
        variant="secondary"
        icon={<IconDownload />}
        data-testid="settings-export"
        disabled={busy}
        onClick={() => void onExport()}
      >
        백업 내보내기
      </Button>
      <Button
        variant="secondary"
        icon={<IconUpload />}
        data-testid="settings-import-button"
        disabled={busy}
        onClick={() => fileRef.current?.click()}
      >
        백업 가져오기
      </Button>
      <input
        ref={fileRef}
        type="file"
        hidden
        tabIndex={-1}
        aria-label="백업 파일 선택"
        data-testid="settings-import"
        onChange={(e) => void onFileChosen(e)}
      />
      <ConfirmDialog
        open={pending !== null}
        title="백업을 가져올까요?"
        message={
          pending ? (
            <div className="stack-sm">
              <p data-testid="settings-import-counts">
                이 백업에는 꿈 {pending.counts.dreams}편, 훈련 {pending.counts.practice}회, 수면 {pending.counts.sessions}
                회가 들어 있어요.
              </p>
              <p>
                가져오면 지금 이 기기에 있는 기록과 설정이 모두 백업 내용으로 바뀌어요.
                {hasActiveSession ? ' 진행 중인 수면 모드도 끝나요.' : ''}
              </p>
            </div>
          ) : undefined
        }
        confirmLabel="가져오기"
        onConfirm={() => void confirmImport()}
        onCancel={() => setPending(null)}
      />
    </Section>
  )
}

/* ------------------------------ 9. 데이터 초기화 ------------------------------ */

function ResetSection() {
  const [open, setOpen] = useState(false)
  return (
    <Section title="데이터 초기화" testId="settings-reset-section">
      <p className="small muted">
        꿈 일기, 훈련 기록, 수면 기록과 설정을 모두 지우고 처음 화면으로 돌아가요. 지운 기록은 되돌릴 수 없어요.
      </p>
      <Button variant="danger" icon={<IconTrash />} data-testid="settings-reset" onClick={() => setOpen(true)}>
        모든 기록 지우기
      </Button>
      <ConfirmDialog
        open={open}
        title="모든 기록을 지울까요?"
        message="꿈 일기, 훈련 기록, 수면 기록, 설정이 모두 사라져요. 되돌릴 수 없으니 필요하면 먼저 백업해 주세요."
        confirmLabel="모두 삭제"
        danger
        onConfirm={() => {
          setOpen(false)
          actions.resetAll()
        }}
        onCancel={() => setOpen(false)}
      />
    </Section>
  )
}

/* ------------------------------ 화면 ------------------------------ */

export function SettingsScreen() {
  const { settings, activeSession } = useStore()
  const { perm, reload, syncTick } = usePermissions()
  const navigate = useNavigate()
  // 백업을 가져오면 입력 중이던 임시 값을 버리도록 입력 구역을 새로 만듭니다.
  const [epoch, setEpoch] = useState(0)

  return (
    <Screen title="설정" back noTabBar testId="settings-screen">
      <RealityCheckSection key={`rc-${epoch}`} settings={settings} notif={perm.notif} syncTick={syncTick} />
      <MorningSection key={`morning-${epoch}`} settings={settings} />
      <PermissionSection perm={perm} reload={reload} />
      <AlarmTestSection cueVolume={settings.plan.cueVolume} />
      <MildPhraseSection key={`mild-${epoch}`} saved={settings.mildPhrase} />

      <Section title="내 꿈 신호" testId="settings-signs">
        <p className="small muted">
          꿈에 자주 나오는 사람, 장소, 이상한 상황을 적어 두세요. 미리 알아 두면 꿈속에서 알아차리기 쉬워져요.
        </p>
        <TagInput
          value={settings.mySigns}
          onChange={(mySigns) => actions.updateSettings({ mySigns })}
          max={MY_SIGNS_MAX}
          label="내 꿈 신호"
          placeholder="예: 돌아가신 할머니, 옛날 학교"
        />
        <Button variant="ghost" onClick={() => navigate('/more/signs')} data-testid="settings-find-signs">
          일기에서 꿈 신호 찾아보기
        </Button>
      </Section>

      <Section title="진동" testId="settings-haptics">
        <ToggleRow
          title="진동 사용"
          description="버튼을 누르거나 훈련 단계가 바뀔 때 진동으로 알려 드려요"
          checked={settings.haptics}
          onChange={(haptics) => actions.updateSettings({ haptics })}
          testId="settings-haptics-toggle"
        />
      </Section>

      <VoiceSection enabled={settings.voiceGuide} />

      <BackupSection hasActiveSession={activeSession !== null} onImported={() => setEpoch((n) => n + 1)} />
      <ResetSection />
    </Screen>
  )
}
