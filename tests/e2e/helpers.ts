import type { Page } from '@playwright/test'

/** 저장소 키 (src/lib/store.ts 의 KEYS 와 같아야 합니다). Preferences 웹 구현은 'CapacitorStorage.' 접두사를 붙입니다. */
export const STORAGE_PREFIX = 'CapacitorStorage.'

export interface SeedData {
  settings?: Record<string, unknown>
  dreams?: unknown[]
  practice?: unknown[]
  sessions?: unknown[]
  activeSession?: unknown
}

/** 페이지가 열리기 전에 localStorage 를 채웁니다. 기본은 온보딩 완료 상태. */
export async function seed(page: Page, data: SeedData = {}): Promise<void> {
  const payload = {
    'lucid.settings.v1': { onboarded: true, ...(data.settings ?? {}) },
    'lucid.dreams.v1': data.dreams ?? [],
    'lucid.practice.v1': data.practice ?? [],
    'lucid.sessions.v1': data.sessions ?? [],
    'lucid.active.v1': data.activeSession ?? null,
  }
  await page.addInitScript(
    ([prefix, entries]) => {
      // 같은 테스트 안에서 새로고침해도 다시 덮어쓰지 않도록 한 번만 실행
      if (window.sessionStorage.getItem('__seeded')) return
      window.sessionStorage.setItem('__seeded', '1')
      for (const [k, v] of Object.entries(entries as Record<string, unknown>)) {
        window.localStorage.setItem(`${prefix}${k}`, JSON.stringify(v))
      }
    },
    [STORAGE_PREFIX, payload] as const,
  )
}

/** 브라우저 가짜 알림 백엔드에 예약된 알림 목록 */
export async function pendingNotifications(
  page: Page,
): Promise<Array<{ id: number; at: number; kind: string; channelId: string; title: string }>> {
  return page.evaluate(() => {
    const w = window as unknown as { __lucidNotifications?: unknown[] }
    return (w.__lucidNotifications ?? []) as Array<{
      id: number
      at: number
      kind: string
      channelId: string
      title: string
    }>
  })
}

/** 저장된 슬라이스 읽기 */
export async function readStored<T = unknown>(page: Page, key: string): Promise<T | null> {
  return page.evaluate(
    ([prefix, k]) => {
      const raw = window.localStorage.getItem(`${prefix}${k}`)
      return raw ? JSON.parse(raw) : null
    },
    [STORAGE_PREFIX, key] as const,
  )
}

/** 콘솔 오류/페이지 오류 수집기 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
  })
  return errors
}

/**
 * 큰 글씨(루트 글자 크기 21px). 초기화 스크립트는 문서 요소가 생기기 전에 실행되므로,
 * 문서 요소가 생길 때까지 기다렸다가 적용합니다.
 */
export async function useLargeFont(page: Page, px = 21): Promise<void> {
  await page.addInitScript((size) => {
    const apply = (): boolean => {
      const root = document.documentElement
      if (!root) return false
      root.style.fontSize = `${size}px`
      return true
    }
    if (apply()) return
    const observer = new MutationObserver(() => {
      if (apply()) observer.disconnect()
    })
    observer.observe(document, { childList: true })
  }, px)
}
