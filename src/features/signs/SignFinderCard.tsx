import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconSearch } from '../../components/icons'
import { Button, Card } from '../../components/ui'
import { findSignCandidates } from '../../lib/signFinder'
import { useStore } from '../../lib/store'
import './signs.css'

/** 카드에 이름을 적어 보여 줄 낱말 수 */
const WORDS_SHOWN = 3

const NOTHING: readonly string[] = []

/**
 * 홈 화면 카드: 아직 보지 않은 꿈 신호 후보가 있을 때만 보입니다.
 * 찾기 화면(/more/signs)을 한 번 열어 보면 그 후보들은 '본 것' 이 되어 카드가 사라져요.
 */
export function SignFinderCard() {
  const { dreams, settings } = useStore()
  const navigate = useNavigate()
  const { mySigns, ignoredSigns, seenSignCandidates } = settings

  // 계산은 signFinder 가 기억해 두므로, 같은 일기로 다시 그릴 때는 거의 비용이 들지 않습니다.
  const fresh = useMemo(() => {
    const { candidates } = findSignCandidates(dreams, { mySigns, ignored: ignoredSigns })
    if (candidates.length === 0) return NOTHING
    const seen = new Set(seenSignCandidates)
    const stems = candidates.map((c) => c.stem).filter((stem) => !seen.has(stem))
    return stems.length === 0 ? NOTHING : stems
  }, [dreams, mySigns, ignoredSigns, seenSignCandidates])

  if (fresh.length === 0) return null

  const rest = fresh.length - Math.min(fresh.length, WORDS_SHOWN)
  const words = fresh.slice(0, WORDS_SHOWN).join(', ')

  return (
    <Card testId="home-sign-finder">
      <div className="signs-home">
        <span className="signs-home-icon" aria-hidden="true">
          <IconSearch />
        </span>
        <div className="signs-home-text">
          <h2 className="h3">일기에서 되풀이되는 낱말을 찾았어요</h2>
          <p className="small muted" data-testid="home-sign-finder-words">
            {rest > 0 ? `${words} 외 ${rest}개` : words}
          </p>
        </div>
      </div>
      <div className="signs-home-actions">
        <Button size="sm" variant="secondary" onClick={() => navigate('/more/signs')} data-testid="home-sign-finder-open">
          살펴보기
        </Button>
      </div>
    </Card>
  )
}
