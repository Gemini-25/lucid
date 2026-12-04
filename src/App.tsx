import { App as CapApp } from '@capacitor/app'
import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { IconBook, IconHome, IconMoon, IconMore, IconTarget } from './components/icons'
import { Button, ToastHost } from './components/ui'
import { HomeScreen } from './features/home/HomeScreen'
import { DreamDetailScreen, DreamEditorScreen, JournalScreen } from './features/journal/JournalScreen'
import { GuideDetailScreen, GuideScreen, MoreScreen, SettingsScreen, StatsScreen } from './features/more/MoreScreen'
import { OnboardingScreen } from './features/onboarding/OnboardingScreen'
import {
  CueTrainingScreen,
  MildScreen,
  PracticeScreen,
  RealityCheckScreen,
  SsildScreen,
} from './features/practice/PracticeScreen'
import { MorningScreen, SleepActiveScreen, SleepScreen, WbtbScreen } from './features/sleep/SleepScreen'
import { playCue, playSound } from './lib/audio'
import { onNotificationAction, onNotificationReceived, type NotifKind } from './lib/notifications'
import { isNative, minimizeApp } from './lib/platform'
import { getState, useStore } from './lib/store'

const TABS = [
  { to: '/', label: '홈', icon: IconHome },
  { to: '/journal', label: '일기', icon: IconBook },
  { to: '/practice', label: '훈련', icon: IconTarget },
  { to: '/sleep', label: '수면', icon: IconMoon },
  { to: '/more', label: '더보기', icon: IconMore },
] as const

const TAB_PATHS: readonly string[] = TABS.map((t) => t.to)

function TabBar() {
  return (
    <nav className="tabbar" aria-label="주 메뉴">
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end replace className={({ isActive }) => (isActive ? 'active' : undefined)}>
          <Icon />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

/** 알림 탭/수신에 따른 화면 이동과 하드웨어 뒤로 가기 처리 */
function useAppEvents(): void {
  const navigate = useNavigate()

  useEffect(() => {
    // 이미 그 화면에 있으면 같은 화면을 기록에 또 쌓지 않고 교체합니다. (뒤로 가기가 헛도는 것을 막음)
    // 교체도 새 이동이므로, 현실 확인처럼 '다시 시작' 해야 하는 화면은 처음부터 다시 열립니다.
    const open = (path: string): void => {
      const current = window.location.hash.replace(/^#/, '') || '/'
      const samePage = current.split('?')[0] === path.split('?')[0]
      navigate(path, { replace: samePage })
    }
    const go = (kind: NotifKind): void => {
      const st = getState()
      if (!st.settings.onboarded) return
      if (kind === 'rc') open('/practice/reality-check?from=reminder')
      else if (kind === 'morning') open('/journal/new')
      else if (kind === 'wbtb') open(st.activeSession ? '/sleep/wbtb' : '/sleep')
      else if (kind === 'cue') open(st.activeSession ? '/sleep/active' : '/')
      // 'refill'(알림이 곧 끝난다는 안내)은 앱이 열리는 것만으로 다시 예약되므로 홈을 보여 줍니다.
      else if (kind === 'refill') open('/')
    }
    const offAction = onNotificationAction(go)
    const offReceived = onNotificationReceived((kind) => {
      const st = getState()
      // 브라우저(개발/테스트)에서는 시스템 알림음이 없으므로 직접 재생합니다.
      if (!isNative) {
        if (kind === 'rc' || kind === 'morning') playSound('rc')
        else if (kind === 'wbtb') playSound('wbtb')
        else if (kind === 'cue') playCue(st.activeSession?.plan.cueVolume ?? st.settings.plan.cueVolume)
      }
      // 수면 모드를 켜 둔 채 WBTB 알람이 울리면 바로 안내 화면으로
      if (kind === 'wbtb' && st.activeSession && st.activeSession.wbtbWokeAt === null) open('/sleep/wbtb')
    })
    return () => {
      offAction()
      offReceived()
    }
  }, [navigate])

  useEffect(() => {
    if (!isNative) return
    let remove: (() => void) | null = null
    let cancelled = false
    CapApp.addListener('backButton', () => {
      // 1) 열려 있는 모달 닫기
      if (document.querySelector('.modal-backdrop')) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        return
      }
      const path = window.location.hash.replace(/^#/, '').split('?')[0] || '/'
      // 2) 탭 화면: 홈이 아니면 홈으로, 홈이면 앱을 내려놓기
      if (TAB_PATHS.includes(path) || path === '/onboarding') {
        if (path === '/' || path === '/onboarding') void minimizeApp()
        else navigate('/', { replace: true })
        return
      }
      // 3) 그 밖의 화면: 화면 왼쪽 위의 뒤로 버튼과 똑같이 동작하게 합니다.
      //    (꿈 수정 화면의 "작성 중인 내용을 버릴까요?" 확인처럼 화면마다 다른 동작을 그대로 살립니다)
      const backButton = document.querySelector<HTMLButtonElement>('.screen-header .icon-btn[aria-label="뒤로"]')
      if (backButton) {
        backButton.click()
        return
      }
      if (window.history.length > 1) navigate(-1)
      else navigate('/', { replace: true })
    })
      .then((handle) => {
        if (cancelled) void handle.remove()
        else remove = () => void handle.remove()
      })
      .catch(() => {})
    return () => {
      cancelled = true
      remove?.()
    }
  }, [navigate])
}

function Shell() {
  const { settings } = useStore()
  const location = useLocation()
  useAppEvents()

  if (!settings.onboarded && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />
  }
  if (settings.onboarded && location.pathname === '/onboarding') {
    return <Navigate to="/" replace />
  }

  const showTabs = TAB_PATHS.includes(location.pathname)
  const dim = location.pathname === '/sleep/active'
  return (
    <div className={dim ? 'app dim-screen' : 'app'}>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/journal" element={<JournalScreen />} />
        <Route path="/journal/new" element={<DreamEditorScreen />} />
        <Route path="/journal/:id" element={<DreamDetailScreen />} />
        <Route path="/journal/:id/edit" element={<DreamEditorScreen />} />
        <Route path="/practice" element={<PracticeScreen />} />
        <Route path="/practice/reality-check" element={<RealityCheckScreen />} />
        <Route path="/practice/mild" element={<MildScreen />} />
        <Route path="/practice/ssild" element={<SsildScreen />} />
        <Route path="/practice/cue-training" element={<CueTrainingScreen />} />
        <Route path="/sleep" element={<SleepScreen />} />
        <Route path="/sleep/active" element={<SleepActiveScreen />} />
        <Route path="/sleep/wbtb" element={<WbtbScreen />} />
        <Route path="/sleep/morning" element={<MorningScreen />} />
        <Route path="/more" element={<MoreScreen />} />
        <Route path="/more/stats" element={<StatsScreen />} />
        <Route path="/more/settings" element={<SettingsScreen />} />
        <Route path="/more/guide" element={<GuideScreen />} />
        <Route path="/more/guide/:id" element={<GuideDetailScreen />} />
        <Route path="/onboarding" element={<OnboardingScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {showTabs ? <TabBar /> : null}
      <ToastHost />
    </div>
  )
}

interface BoundaryState {
  error: Error | null
}

/** 예기치 못한 오류가 나도 흰 화면 대신 복구 버튼을 보여 줍니다. */
class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[app] 화면 오류', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="app">
        <div className="screen no-tabbar">
          <main className="screen-body no-header">
            <div className="fill-center" data-testid="error-screen">
              <div style={{ fontSize: '2.6rem' }} aria-hidden="true">
                🌙
              </div>
              <div className="h2">문제가 생겼어요</div>
              <p className="muted small">기록한 데이터는 안전해요. 아래 버튼으로 다시 시작해 주세요.</p>
              <Button
                onClick={() => {
                  window.location.hash = '#/'
                  window.location.reload()
                }}
              >
                다시 시작
              </Button>
            </div>
          </main>
        </div>
      </div>
    )
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Shell />
      </HashRouter>
    </ErrorBoundary>
  )
}
