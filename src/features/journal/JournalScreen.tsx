import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { IconPlus } from '../../components/icons'
import { Badge, Button, Card, Chip, EmptyState, Screen, Segmented, Stars } from '../../components/ui'
import { formatRelativeDate } from '../../lib/dates'
import { getState, useStore } from '../../lib/store'
import { recallView, rememberView } from '../../lib/viewMemory'
import { MOOD_EMOJI, MOOD_LABEL, type DreamEntry } from '../../lib/types'
import {
  FROM_LIST_STATE,
  cardSnippet,
  cardTitle,
  dreamPath,
  matchesTerms,
  searchTerms,
  shouldRestoreList,
} from './journal-utils'
import './journal.css'

export { DreamDetailScreen } from './DreamDetailScreen'
export { DreamEditorScreen } from './DreamEditorScreen'

type ListFilter = 'all' | 'lucid'

const FILTER_OPTIONS: ReadonlyArray<{ value: ListFilter; label: string }> = [
  { value: 'all', label: '전체' },
  { value: 'lucid', label: '자각몽' },
]

/** 한 번에 그리는 카드 수 (기록이 아주 많아도 화면이 버벅이지 않도록) */
const PAGE_SIZE = 50

/** 꿈 하나를 열어 보고 '뒤로' 돌아왔을 때 되살릴 목록 상태 */
interface ListMemory {
  /** 이 목록이 놓여 있던 기록(history) 항목 */
  key: string
  query: string
  filter: ListFilter
  limit: number
  scrollTop: number
}
const LIST_MEMORY = 'journal-list'

function DreamCard({ dream, onOpen }: { dream: DreamEntry; onOpen: (id: string) => void }) {
  const snippet = cardSnippet(dream)
  const tags = dream.tags.slice(0, 3)
  return (
    <Card testId="dream-card" onClick={() => onOpen(dream.id)}>
      <span className="row-between journal-card-top">
        <span className="small muted">{formatRelativeDate(dream.date)}</span>
        <span className="journal-meta">
          {dream.lucid ? <Badge variant="gold">자각몽</Badge> : null}
          <span className="journal-mood" role="img" aria-label={`기분 ${MOOD_LABEL[dream.mood] ?? ''}`}>
            {MOOD_EMOJI[dream.mood] ?? ''}
          </span>
          <Stars value={dream.vividness} />
        </span>
      </span>
      <span className="h3 journal-card-title">{cardTitle(dream)}</span>
      {snippet ? <span className="small muted journal-snippet">{snippet}</span> : null}
      {tags.length > 0 ? (
        <span className="row-wrap">
          {tags.map((tag) => (
            <Chip key={tag}>#{tag}</Chip>
          ))}
        </span>
      ) : null}
    </Card>
  )
}

/** 꿈 일기 목록 (탭 화면, /journal) */
export function JournalScreen() {
  const { dreams } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const navigationType = useNavigationType()
  // 탭을 눌러 새로 들어오면 처음 상태로, 목록에서 꿈을 열어 보거나 쓰다가 돌아오면 보던 그대로 보여 줍니다.
  //  - 목록에서 연 상세의 '뒤로'·삭제: 목록으로 바꿔 넣으면서 restoreList 표시를 남깁니다.
  //  - 새 기록을 쓰다 닫은 경우: 기록(history)을 한 칸 되돌려 같은 항목으로 돌아옵니다.
  //  (새 꿈을 저장했거나 홈·아침 화면에서 들어온 경우에는 맨 위부터 보여 줘야 새 기록이 보입니다)
  const [restored] = useState<ListMemory | null>(() => {
    const saved = recallView<ListMemory>(LIST_MEMORY)
    if (saved === undefined || getState().dreams.length === 0) return null
    const cameBack = shouldRestoreList(location.state) || (navigationType === 'POP' && saved.key === location.key)
    return cameBack ? saved : null
  })
  const [query, setQuery] = useState(restored?.query ?? '')
  const [filter, setFilter] = useState<ListFilter>(restored?.filter ?? 'all')
  const [limit, setLimit] = useState(restored?.limit ?? PAGE_SIZE)
  const scrollTopRef = useRef(restored?.scrollTop ?? 0)

  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>('[data-testid="journal-screen"] .screen-body')
    if (!body) return
    if (scrollTopRef.current > 0) body.scrollTop = scrollTopRef.current
    const onScroll = (): void => {
      scrollTopRef.current = body.scrollTop
    }
    body.addEventListener('scroll', onScroll, { passive: true })
    return () => body.removeEventListener('scroll', onScroll)
  }, [])

  const hasDreams = dreams.length > 0
  useEffect(() => {
    const key = location.key
    // 화면을 떠나는 순간의 상태를 남깁니다. (스크롤 위치는 떠날 때의 값이 필요해서 정리 단계에서 저장)
    return () => {
      // 기록이 하나도 없으면 검색 칸이 보이지 않으므로, 보이지 않는 검색어·필터는 남기지 않습니다.
      rememberView<ListMemory>(
        LIST_MEMORY,
        hasDreams
          ? { key, query, filter, limit, scrollTop: scrollTopRef.current }
          : { key, query: '', filter: 'all', limit: PAGE_SIZE, scrollTop: 0 },
      )
    }
  }, [location.key, query, filter, limit, hasDreams])

  const lucidCount = useMemo(() => dreams.reduce((n, d) => (d.lucid ? n + 1 : n), 0), [dreams])

  const results = useMemo(() => {
    const terms = searchTerms(query)
    return dreams.filter((d) => (filter === 'all' || d.lucid) && matchesTerms(d, terms))
  }, [dreams, query, filter])

  const searching = query.trim() !== ''
  const visible = results.slice(0, limit)
  const remaining = results.length - visible.length

  const openDream = (id: string): void => {
    navigate(dreamPath(id), { state: FROM_LIST_STATE })
  }
  const addDream = (): void => {
    navigate('/journal/new')
  }

  return (
    <Screen title="꿈 일기" testId="journal-screen">
      {dreams.length === 0 ? (
        <div className="stack" data-testid="journal-empty">
          <EmptyState
            emoji="📖"
            title="아직 기록한 꿈이 없어요"
            description="꿈을 적는 습관은 꿈을 더 잘 기억하게 해 주고, 자각몽 연습의 바탕이 돼요."
            action={<Button onClick={addDream}>첫 꿈 기록하기</Button>}
          />
          <Card tight>
            <span className="small muted">
              <span aria-hidden="true">💡 </span>
              잠에서 깨면 몸을 움직이기 전에 가만히 누운 채로 꿈을 먼저 떠올려 보세요. 움직이기 시작하면 꿈이 금방
              흐려져요.
            </span>
          </Card>
        </div>
      ) : (
        <>
          <input
            type="search"
            className="input"
            data-testid="journal-search"
            aria-label="꿈 검색"
            placeholder="제목, 내용, 태그 검색"
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PAGE_SIZE)
            }}
            onKeyDown={(e) => {
              // 키보드의 검색 키를 누르면 키보드를 내려 결과를 볼 수 있게 합니다.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
            }}
          />
          <div className="journal-filter">
            <Segmented
              label="꿈 종류"
              value={filter}
              options={FILTER_OPTIONS}
              onChange={(next) => {
                setFilter(next)
                setLimit(PAGE_SIZE)
              }}
            />
          </div>
          <p className="small muted" data-testid="journal-summary">
            총 {dreams.length}개 · 자각몽 {lucidCount}개{searching ? ` · 검색 결과 ${results.length}개` : ''}
          </p>

          {results.length === 0 ? (
            <div data-testid="journal-no-results">
              {searching ? (
                <EmptyState
                  emoji="🔍"
                  title="검색 결과가 없어요"
                  description="다른 낱말로 찾아보거나 검색어를 지워 보세요."
                  action={
                    <Button variant="secondary" onClick={() => setQuery('')}>
                      검색어 지우기
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  emoji="✨"
                  title="아직 기록한 자각몽이 없어요"
                  description="꿈속에서 꿈이라는 걸 알아차렸다면, 기록할 때 ‘자각몽이었어요’를 켜 주세요."
                  action={
                    <Button variant="secondary" onClick={() => setFilter('all')}>
                      전체 보기
                    </Button>
                  }
                />
              )}
            </div>
          ) : (
            <div className="stack" data-testid="journal-list">
              {visible.map((dream) => (
                <DreamCard key={dream.id} dream={dream} onOpen={openDream} />
              ))}
              {remaining > 0 ? (
                <Button variant="secondary" block onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                  더 보기 ({remaining}개 남음)
                </Button>
              ) : null}
            </div>
          )}
        </>
      )}

      <div className="journal-fab-space" aria-hidden="true" />
      <button type="button" className="fab" aria-label="꿈 기록하기" data-testid="journal-add" onClick={addDream}>
        <IconPlus />
      </button>
    </Screen>
  )
}
