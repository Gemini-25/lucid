/** 백업 내보내기/가져오기 (기기 내 저장만 쓰므로 수동 백업 제공) */
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { toDateKey } from './dates'
import { sanitizeData } from './sanitize'
import { actions, flushStore, getState } from './store'

const FORMAT = 'lucid-backup'

export interface BackupCounts {
  dreams: number
  practice: number
  sessions: number
}

/** 현재 데이터를 JSON 문자열로 만듭니다. */
export function exportJson(): string {
  const st = getState()
  return JSON.stringify(
    {
      format: FORMAT,
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      data: { ...st, activeSession: null },
    },
    null,
    2,
  )
}

export function backupFileName(now: Date = new Date()): string {
  return `lucid-backup-${toDateKey(now)}.json`
}

export type ShareResult = 'shared' | 'downloaded' | 'cancelled' | 'failed'

/** 백업 파일을 만들어 공유(안드로이드) 또는 다운로드(브라우저)합니다. */
export async function shareBackup(): Promise<ShareResult> {
  const json = exportJson()
  const name = backupFileName()
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.writeFile({
        path: name,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      })
      try {
        await Share.share({ title: '루시드 백업', dialogTitle: '백업 파일 저장/공유', files: [res.uri] })
        return 'shared'
      } catch (e) {
        const msg = String((e as { message?: unknown } | null)?.message ?? e).toLowerCase()
        return msg.includes('cancel') ? 'cancelled' : 'failed'
      }
    } catch (e) {
      console.warn('[backup] 내보내기 실패', e)
      return 'failed'
    }
  }
  try {
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    return 'downloaded'
  } catch (e) {
    console.warn('[backup] 다운로드 실패', e)
    return 'failed'
  }
}

export type ImportResult = { ok: true; counts: BackupCounts } | { ok: false; error: string }

/** 백업 JSON 문자열을 검사합니다. (적용하지는 않음) */
export function parseBackup(text: string): { ok: true; data: unknown; counts: BackupCounts } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: '파일을 읽을 수 없어요. 루시드 백업 파일(.json)이 맞는지 확인해 주세요.' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: '루시드 백업 파일 형식이 아니에요.' }
  }
  const obj = parsed as Record<string, unknown>
  if (obj.format !== FORMAT || typeof obj.data !== 'object' || obj.data === null) {
    return { ok: false, error: '루시드 백업 파일 형식이 아니에요.' }
  }
  const clean = sanitizeData(obj.data)
  return {
    ok: true,
    data: clean,
    counts: { dreams: clean.dreams.length, practice: clean.practice.length, sessions: clean.sessions.length },
  }
}

/** 백업을 가져와 현재 데이터를 모두 교체합니다. 온보딩 완료 상태는 유지합니다. */
export async function importBackup(text: string): Promise<ImportResult> {
  const r = parseBackup(text)
  if (!r.ok) return r
  const data = sanitizeData(r.data)
  data.settings.onboarded = true
  actions.replaceAll(data)
  await flushStore()
  return { ok: true, counts: r.counts }
}
