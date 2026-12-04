/**
 * 새 꿈 기록의 임시 저장. 앱이 갑자기 닫히거나 다른 화면으로 넘어가도
 * 쓰던 내용이 사라지지 않도록 localStorage 에 보관합니다.
 */
import { useCallback, useEffect, useRef } from 'react'
import {
  CONTENT_MAX,
  SIGNS_MAX,
  SIGN_MAX_LEN,
  TITLE_MAX,
  cleanLabels,
  effectiveDate,
  formsEqual,
  isMood,
  normalizeTags,
  orderTechniques,
  type DreamForm,
} from './journal-utils'

export const DRAFT_KEY = 'lucid.draft.v1'
export const DRAFT_DEBOUNCE_MS = 400

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * 저장된 임시 기록을 읽습니다. 없거나 형식이 깨졌으면 null.
 * 항목별로 타입을 확인하고, 맞지 않는 항목은 기본값(defaults)으로 채웁니다.
 */
export function readDraft(defaults: DreamForm): DreamForm | null {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(DRAFT_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const vividness =
    typeof parsed.vividness === 'number' && Number.isFinite(parsed.vividness)
      ? Math.min(5, Math.max(1, Math.round(parsed.vividness)))
      : defaults.vividness
  return {
    date: effectiveDate(parsed.date, defaults.date),
    title: typeof parsed.title === 'string' ? parsed.title.slice(0, TITLE_MAX) : defaults.title,
    content: typeof parsed.content === 'string' ? parsed.content.slice(0, CONTENT_MAX) : defaults.content,
    lucid: typeof parsed.lucid === 'boolean' ? parsed.lucid : defaults.lucid,
    vividness,
    mood: isMood(parsed.mood) ? parsed.mood : defaults.mood,
    tags: isList(parsed.tags) ? normalizeTags(parsed.tags.filter((t): t is string => typeof t === 'string')) : defaults.tags,
    dreamSigns: isList(parsed.dreamSigns) ? cleanLabels(parsed.dreamSigns, SIGN_MAX_LEN, SIGNS_MAX) : defaults.dreamSigns,
    techniques: isList(parsed.techniques) ? orderTechniques(parsed.techniques) : defaults.techniques,
  }
}

function isList(v: unknown): v is unknown[] {
  return Array.isArray(v)
}

export function writeDraft(form: DreamForm): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...form, savedAt: Date.now() }))
  } catch {
    // 저장 공간이 없거나 막혀 있으면 임시 저장만 건너뜁니다.
  }
}

export function clearDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY)
  } catch {
    // 무시
  }
}

/**
 * 폼이 바뀔 때마다 잠시 뒤(디바운스) 임시 저장하고, 화면을 떠나거나 앱이 가려질 때 즉시 저장합니다.
 * 폼이 기본값(defaults)과 같으면 남길 것이 없으므로 임시 저장을 지웁니다.
 * 반환된 함수를 호출하면 임시 저장을 지우고 더 이상 쓰지 않습니다 (저장/버리기 후).
 */
export function useDraftAutosave(enabled: boolean, form: DreamForm, defaults: DreamForm): () => void {
  const stoppedRef = useRef(false)
  const formRef = useRef(form)
  const defaultsRef = useRef(defaults)

  useEffect(() => {
    // 중단한 뒤에도 화면에 남아 계속 쓰는 경우(이동이 이루어지지 않았을 때)에는 다시 임시 저장합니다.
    if (formRef.current !== form) stoppedRef.current = false
    formRef.current = form
    defaultsRef.current = defaults
  }, [form, defaults])

  const persist = useCallback((value: DreamForm) => {
    if (stoppedRef.current) return
    if (formsEqual(value, defaultsRef.current)) clearDraft()
    else writeDraft(value)
  }, [])

  useEffect(() => {
    if (!enabled) return
    const timer = window.setTimeout(() => persist(form), DRAFT_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [enabled, form, persist])

  useEffect(() => {
    if (!enabled) return
    const flush = (): void => persist(formRef.current)
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [enabled, persist])

  return useCallback(() => {
    if (!enabled) return
    stoppedRef.current = true
    clearDraft()
  }, [enabled])
}
