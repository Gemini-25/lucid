/**
 * 화면을 잠깐 떠났다가 '뒤로' 돌아왔을 때 되살릴 값(검색어, 스크롤 위치 등)을 기억합니다.
 * 앱이 켜져 있는 동안만 유지하고, 저장소에는 남기지 않아요.
 */
const memory = new Map<string, unknown>()

export function rememberView<T>(name: string, value: T): void {
  memory.set(name, value)
}

export function recallView<T>(name: string): T | undefined {
  return memory.get(name) as T | undefined
}

export function clearViewMemory(): void {
  memory.clear()
}
