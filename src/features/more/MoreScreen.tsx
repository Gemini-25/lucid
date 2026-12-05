import { Link } from 'react-router-dom'
import { IconBook, IconChart, IconChevron, IconSearch, IconSettings, IconShield } from '../../components/icons'
import { Card, Screen } from '../../components/ui'
import './more.css'

export { GuideDetailScreen, GuideScreen } from './GuideScreen'
export { SettingsScreen } from './SettingsScreen'
export { StatsScreen } from './StatsScreen'

const APP_VERSION = '1.1.0'

const ROWS = [
  {
    to: '/more/stats',
    testId: 'more-stats',
    title: '통계',
    description: '꿈 기록과 자각몽, 훈련 흐름을 한눈에 봐요',
    Icon: IconChart,
  },
  {
    to: '/more/signs',
    testId: 'more-signs',
    title: '꿈 신호 찾기',
    description: '일기에 되풀이되는 낱말을 찾아 꿈 신호 후보로 보여 줘요',
    Icon: IconSearch,
  },
  {
    to: '/more/guide',
    testId: 'more-guide',
    title: '기법 가이드',
    description: '연구로 확인된 자각몽 유도 방법을 알아봐요',
    Icon: IconBook,
  },
  {
    to: '/more/settings',
    testId: 'more-settings',
    title: '설정',
    description: '알림, 알람 테스트, 백업을 관리해요',
    Icon: IconSettings,
  },
] as const

export function MoreScreen() {
  return (
    <Screen title="더보기" testId="more-screen">
      <nav className="list" aria-label="더보기 메뉴">
        {ROWS.map(({ to, testId, title, description, Icon }) => (
          <Link key={to} to={to} className="list-item" data-testid={testId}>
            <span className="list-icon">
              <Icon />
            </span>
            <span className="grow">
              <span className="h3" style={{ display: 'block' }}>
                {title}
              </span>
              <span className="small muted" style={{ display: 'block' }}>
                {description}
              </span>
            </span>
            <IconChevron className="chevron" />
          </Link>
        ))}
      </nav>

      <Card testId="more-privacy">
        <div className="row">
          <IconShield style={{ flex: 'none', color: 'var(--primary)' }} />
          <h2 className="h3 grow">내 기록은 이 기기에만 저장돼요</h2>
        </div>
        <p className="small muted">
          루시드는 계정도 서버도 없어요. 꿈 일기와 훈련 기록은 이 휴대폰 밖으로 나가지 않아요. 대신 앱을 지우거나
          기기를 바꾸면 기록도 함께 사라지니, 설정에서 가끔 백업 파일을 만들어 두는 걸 추천해요.
        </p>
      </Card>

      <p className="tiny faint center">루시드 {APP_VERSION}</p>
    </Screen>
  )
}
