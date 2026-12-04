import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { initNotifications } from './lib/notifications'
import { actions, flushStore, initStore } from './lib/store'
import { startSync } from './lib/sync'
import './styles/app.css'

window.addEventListener('unhandledrejection', (e) => {
  console.warn('[app] 처리되지 않은 Promise 오류', e.reason)
})

async function boot(): Promise<void> {
  try {
    await initStore()
    actions.expireStaleSession()
  } catch (e) {
    console.error('[app] 데이터를 불러오지 못했어요. 기본값으로 시작합니다.', e)
  }
  try {
    await initNotifications()
  } catch (e) {
    console.warn('[app] 알림 초기화 실패', e)
  }

  const rootEl = document.getElementById('root')
  if (!rootEl) return
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

  try {
    startSync()
  } catch (e) {
    console.warn('[app] 알림 동기화 시작 실패', e)
  }

  // 앱이 백그라운드로 갈 때 남은 저장을 마무리합니다.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushStore()
  })
}

void boot()
