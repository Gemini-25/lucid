import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { IconChevron } from '../../components/icons'
import { Button, Card, EmptyState, Screen, SectionTitle, toast } from '../../components/ui'
import { formatRelativeDate } from '../../lib/dates'
import {
  SIGN_FINDER_MIN_DREAMS,
  findSignCandidates,
  type SignCandidate,
  type SignExample,
  type SignFinderResult,
} from '../../lib/signFinder'
import { actions, useStore } from '../../lib/store'
import { MY_SIGNS_MAX } from '../../lib/types'
import { recallView, rememberView } from '../../lib/viewMemory'
import { dreamPath, returnByHistoryState } from '../journal/journal-utils'
import './signs.css'

/** 후보 카드 한 장에 보여 줄 예시 수 */
const EXAMPLES_SHOWN = 2

const SCREEN_SELECTOR = '[data-testid="sign-finder-screen"]'

/** 예시로 꿈을 열어 보고 '뒤로' 돌아왔을 때 되살릴 화면 상태 */
interface FinderMemory {
  /** 이 화면이 놓여 있던 기록(history) 항목 */
  key: string
  scrollTop: number
  ignoredOpen: boolean
  /** 눌러서 꿈을 연 예시 (돌아오면 그 버튼에 초점을 돌려줍니다) */
  opened: { stem: string; dreamId: string } | null
}
const FINDER_MEMORY = 'sign-finder'

/**
 * 누른 버튼이 들어 있던 카드·줄이 사라진 뒤 초점을 옮길 곳.
 * (그대로 두면 초점이 문서 맨 처음으로 떨어져, 화면 읽기·키보드 사용자가 처음부터 다시 내려와야 해요)
 */
type FocusAfter = { kind: 'card'; index: number } | { kind: 'restore'; index: number; stem: string }

/** 그 낱말의 후보 카드 */
function candidateCard(root: HTMLElement, stem: string): HTMLElement | null {
  for (const card of root.querySelectorAll<HTMLElement>('[data-testid="sign-finder-candidate"]')) {
    if (card.getAttribute('data-stem') === stem) return card
  }
  return null
}

/** 받침에 맞는 목적격 조사를 붙입니다. 한글로 끝나지 않으면 조사 없이 돌려줘요. */
function withObjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1)
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return `'${word}'`
  return `'${word}'${(code - 0xac00) % 28 === 0 ? '를' : '을'}`
}

/** 발췌 안에서 찾은 낱말만 굵게 보여 줍니다. (같은 글자가 든 다른 낱말이 앞에 있어도 센 자리를 굵게) */
function Excerpt({ text, stem, hitAt }: { text: string; stem: string; hitAt: number }) {
  const at = Number.isInteger(hitAt) && text.startsWith(stem, hitAt) ? hitAt : text.indexOf(stem)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <strong className="signs-hit">{stem}</strong>
      {text.slice(at + stem.length)}
    </>
  )
}

function CandidateCard({
  candidate,
  onAdd,
  onIgnore,
  onOpen,
}: {
  candidate: SignCandidate
  onAdd: (stem: string) => void
  onIgnore: (stem: string) => void
  onOpen: (stem: string, example: SignExample) => void
}) {
  const { stem } = candidate
  return (
    <li data-testid="sign-finder-candidate" data-stem={stem}>
      <Card>
        <div className="signs-head">
          {/* 앞 카드가 사라지면 초점을 받는 자리라서 tabIndex={-1} 을 둡니다. */}
          <h2 className="signs-word" data-testid="sign-finder-word" tabIndex={-1}>
            {stem}
          </h2>
          <span className="small muted" data-testid="sign-finder-count">
            꿈 {candidate.count}편에 나왔어요
          </span>
        </div>
        <div className="signs-examples">
          {candidate.examples.slice(0, EXAMPLES_SHOWN).map((example) => (
            <button
              key={example.dreamId}
              type="button"
              className="signs-example"
              data-testid="sign-finder-example"
              data-dream-id={example.dreamId}
              onClick={() => onOpen(stem, example)}
            >
              <span className="signs-example-text">
                <span className="tiny faint">{formatRelativeDate(example.date)}</span>
                <span className="signs-excerpt">
                  <Excerpt text={example.text} stem={stem} hitAt={example.at} />
                </span>
              </span>
              <IconChevron />
            </button>
          ))}
        </div>
        <div className="signs-actions">
          <Button
            size="sm"
            aria-label={`'${stem}' 내 꿈 신호에 추가`}
            data-testid="sign-finder-add"
            onClick={() => onAdd(stem)}
          >
            내 꿈 신호에 추가
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`'${stem}' 관심 없음`}
            data-testid="sign-finder-ignore"
            onClick={() => onIgnore(stem)}
          >
            관심 없음
          </Button>
        </div>
      </Card>
    </li>
  )
}

/** 꿈이 모자랄 때: 몇 편이 더 필요한지 알려 줍니다. */
function notEnoughText(analyzed: number): string {
  if (analyzed <= 0) {
    return `아직 적어 둔 꿈이 없어요. 꿈이 ${SIGN_FINDER_MIN_DREAMS}편 모이면 되풀이되는 낱말을 찾아볼 수 있어요.`
  }
  const need = SIGN_FINDER_MIN_DREAMS - analyzed
  return `되풀이되는 낱말을 찾으려면 꿈이 ${SIGN_FINDER_MIN_DREAMS}편은 있어야 해요. 지금 ${analyzed}편이니 ${need}편만 더 적어 주세요.`
}

/** 후보가 없을 때의 안내. 찾은 낱말을 이미 다 처리한 경우와 아직 못 찾은 경우를 나눠 말합니다. */
function noneText(result: SignFinderResult): { title: string; description: string } {
  const { covered, dismissed, analyzed } = result
  if (covered + dismissed === 0) {
    return {
      title: '아직 되풀이되는 낱말을 찾지 못했어요',
      description: `최근 꿈 ${analyzed}편을 살펴봤지만 여러 편에 되풀이되는 낱말이 눈에 띄지 않았어요. 꿈이 더 쌓이면 다시 찾아볼게요. 떠오르는 꿈 신호가 있다면 설정에서 직접 적어 둘 수도 있어요.`,
    }
  }
  const handled =
    covered > 0 && dismissed > 0
      ? "찾은 낱말은 모두 내 꿈 신호에 들어 있거나 '관심 없음'으로 넘겼어요."
      : covered > 0
        ? '찾은 낱말은 모두 이미 내 꿈 신호에 들어 있어요.'
        : "찾은 낱말은 모두 '관심 없음'으로 넘겼어요."
  return {
    title: '새로 찾은 낱말이 없어요',
    description: `${handled} 꿈이 더 쌓이면 다시 찾아볼게요.`,
  }
}

/** 꿈 신호 찾기 (/more/signs) — 일기에 되풀이되는 낱말을 찾아 꿈 신호 후보로 보여 줍니다. */
export function SignFinderScreen() {
  const { dreams, settings } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const navigationType = useNavigationType()
  const { mySigns, ignoredSigns } = settings
  // 기록(history)에서 같은 항목으로 되돌아온 경우(예시로 연 꿈이나 설정에서 '뒤로')에만 보던 자리와 펼친 목록을 되살립니다.
  // 더보기·설정·홈에서 새로 들어오면 언제나 맨 위에서, 목록을 접은 채로 시작해요.
  const [restored] = useState<FinderMemory | null>(() => {
    const saved = recallView<FinderMemory>(FINDER_MEMORY)
    return saved !== undefined && navigationType === 'POP' && saved.key === location.key ? saved : null
  })
  const [ignoredOpen, setIgnoredOpen] = useState(restored?.ignoredOpen ?? false)
  const scrollTopRef = useRef(restored?.scrollTop ?? 0)
  const openedRef = useRef<FinderMemory['opened']>(null)
  const focusAfter = useRef<FocusAfter | null>(null)
  const ignoredListId = useId()

  const result = useMemo(
    () => findSignCandidates(dreams, { mySigns, ignored: ignoredSigns }),
    [dreams, mySigns, ignoredSigns],
  )
  const { candidates } = result

  // 화면에 보여 준 후보는 '본 것' 으로 기억해 둡니다. (홈의 안내 카드를 다시 띄우지 않기 위함)
  // 후보 목록이 실제로 달라졌을 때만 다시 부르도록 낱말을 이어 붙인 글을 기준으로 삼아요.
  const stemsKey = candidates.map((c) => c.stem).join('\n')
  useEffect(() => {
    if (stemsKey !== '') actions.markSignCandidatesSeen(stemsKey.split('\n'))
  }, [stemsKey])

  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>(`${SCREEN_SELECTOR} .screen-body`)
    if (!body) return
    if (scrollTopRef.current > 0) body.scrollTop = scrollTopRef.current
    const onScroll = (): void => {
      scrollTopRef.current = body.scrollTop
    }
    body.addEventListener('scroll', onScroll, { passive: true })
    return () => body.removeEventListener('scroll', onScroll)
  }, [])

  // 예시로 연 꿈에서 돌아왔으면 눌렀던 예시 버튼에 초점을 돌려줍니다. 그대로 두면 초점이 문서 맨 처음에 있어서,
  // 다음 Tab·화면 읽기 이동이 첫 카드로 가며 되살린 스크롤까지 맨 위로 되돌려요.
  // 그 꿈이 바뀌어 예시가 없으면 그 낱말의 카드 제목, 카드도 없으면 목록(안내 글)에 둡니다.
  useLayoutEffect(() => {
    const opened = restored?.opened
    if (!opened) return
    const root = document.querySelector<HTMLElement>(SCREEN_SELECTOR)
    if (!root) return
    const card = candidateCard(root, opened.stem)
    let example: HTMLElement | null = null
    for (const button of card?.querySelectorAll<HTMLElement>('[data-testid="sign-finder-example"]') ?? []) {
      if (button.getAttribute('data-dream-id') === opened.dreamId) {
        example = button
        break
      }
    }
    const target =
      example ??
      card?.querySelector<HTMLElement>('[data-testid="sign-finder-word"]') ??
      root.querySelector<HTMLElement>('[data-signs-main]')
    target?.focus({ preventScroll: true })
  }, [restored])

  useEffect(() => {
    const key = location.key
    // 화면을 떠나는 순간의 상태를 남깁니다. (스크롤 위치는 떠날 때의 값이 필요해서 정리 단계에서 저장)
    return () => {
      rememberView<FinderMemory>(FINDER_MEMORY, {
        key,
        scrollTop: scrollTopRef.current,
        ignoredOpen,
        opened: openedRef.current,
      })
    }
  }, [location.key, ignoredOpen])

  // 추가·관심 없음·되돌리기로 누른 버튼이 사라졌으면, 바뀐 화면에서 이어서 볼 곳으로 초점을 옮깁니다.
  useEffect(() => {
    const target = focusAfter.current
    if (target === null) return
    focusAfter.current = null
    const root = document.querySelector<HTMLElement>(SCREEN_SELECTOR)
    if (!root) return
    const cardWord = (stem: string): HTMLElement | null =>
      candidateCard(root, stem)?.querySelector<HTMLElement>('[data-testid="sign-finder-word"]') ?? null
    // 후보 목록이나 안내 글(꿈이 모자랄 때·찾은 낱말이 없을 때)
    const main = root.querySelector<HTMLElement>('[data-signs-main]')
    let next: HTMLElement | null
    if (target.kind === 'card') {
      const words = root.querySelectorAll<HTMLElement>('[data-testid="sign-finder-word"]')
      next = words.length > 0 ? words[Math.min(target.index, words.length - 1)] : main
    } else {
      next =
        root.querySelectorAll<HTMLElement>('[data-testid="sign-finder-restore"]')[target.index] ??
        root.querySelector<HTMLElement>('[data-testid="sign-finder-ignored-toggle"]') ??
        cardWord(target.stem) ??
        main
    }
    next?.focus()
  }, [stemsKey, ignoredSigns])

  /** 가장 최근에 넘긴 낱말이 위로 오게 보여 줍니다. */
  const ignoredShown = useMemo(() => [...ignoredSigns].reverse(), [ignoredSigns])

  const cardIndex = (stem: string): number => Math.max(0, candidates.findIndex((c) => c.stem === stem))

  const add = (stem: string): void => {
    const index = cardIndex(stem)
    if (actions.addMySign(stem)) {
      focusAfter.current = { kind: 'card', index }
      toast(`${withObjectParticle(stem)} 내 꿈 신호에 추가했어요`)
    } else {
      toast(`내 꿈 신호는 최대 ${MY_SIGNS_MAX}개까지 넣을 수 있어요. 설정에서 하나를 지우고 다시 추가해 주세요.`)
    }
  }

  const ignore = (stem: string): void => {
    focusAfter.current = { kind: 'card', index: cardIndex(stem) }
    actions.ignoreSign(stem)
    toast(`${withObjectParticle(stem)} 넘겼어요. 아래에서 되돌릴 수 있어요.`)
  }

  const restore = (stem: string): void => {
    focusAfter.current = { kind: 'restore', index: Math.max(0, ignoredShown.indexOf(stem)), stem }
    actions.unignoreSign(stem)
    toast(`${withObjectParticle(stem)} 되돌렸어요`)
  }

  const openDream = (stem: string, example: SignExample): void => {
    // 스크롤 이벤트가 아직 오지 않았어도 떠나는 순간의 자리를 남겨 둡니다.
    const body = document.querySelector<HTMLElement>(`${SCREEN_SELECTOR} .screen-body`)
    if (body) scrollTopRef.current = body.scrollTop
    openedRef.current = { stem, dreamId: example.dreamId }
    navigate(dreamPath(example.dreamId), { state: returnByHistoryState('/more/signs') })
  }

  const none = noneText(result)

  return (
    <Screen title="꿈 신호 찾기" back noTabBar testId="sign-finder-screen">
      <div className="signs-intro" data-testid="sign-finder-intro">
        <p className="muted">
          꿈에 자주 나오는 사람, 장소, 상황은 꿈 신호가 될 수 있어요. 미리 알아 두면 꿈속에서 알아차리기 쉬워지고,
          MILD를 할 때 그대로 쓸 수 있어요. 여기서는 내 꿈 일기에서 여러 편에 되풀이되는 낱말을 찾아 보여 드려요.
        </p>
        <p className="small faint">
          앱은 낱말을 기계적으로 셀 뿐이라 뜻 없는 낱말이 섞일 수 있어요. 그런 낱말은 '관심 없음'으로 넘겨 주세요. 조사
          없이 적은 낱말이나 한 글자 낱말(집, 강)은 찾지 못할 수 있어요.
        </p>
      </div>

      {/* data-signs-main: 카드나 넘긴 낱말 줄이 사라져 초점을 옮길 곳이 없을 때 받는 자리 (tabIndex={-1}) */}
      {!result.enough ? (
        <div data-testid="sign-finder-not-enough" data-signs-main tabIndex={-1}>
          <EmptyState
            emoji="📖"
            title="꿈을 조금 더 모아 볼까요?"
            description={notEnoughText(result.analyzed)}
            action={
              <div className="signs-empty-actions">
                <Button onClick={() => navigate('/journal/new')} data-testid="sign-finder-write">
                  꿈 기록하기
                </Button>
                <Button variant="ghost" onClick={() => navigate('/more/settings')} data-testid="sign-finder-manual">
                  직접 적어 두기
                </Button>
              </div>
            }
          />
        </div>
      ) : candidates.length === 0 ? (
        <div
          data-testid="sign-finder-none"
          data-handled={result.covered + result.dismissed > 0 ? 'true' : 'false'}
          data-signs-main
          tabIndex={-1}
        >
          <EmptyState emoji="🔍" title={none.title} description={none.description} />
        </div>
      ) : (
        <section className="stack-sm">
          <SectionTitle>찾은 낱말</SectionTitle>
          <ul className="signs-list" data-testid="sign-finder-list" data-signs-main tabIndex={-1}>
            {candidates.map((candidate) => (
              <CandidateCard
                key={candidate.stem}
                candidate={candidate}
                onAdd={add}
                onIgnore={ignore}
                onOpen={openDream}
              />
            ))}
          </ul>
        </section>
      )}

      {ignoredShown.length > 0 ? (
        <section className="signs-ignored" data-testid="sign-finder-ignored">
          <button
            type="button"
            className="signs-ignored-toggle"
            aria-expanded={ignoredOpen}
            aria-controls={ignoredOpen ? ignoredListId : undefined}
            data-testid="sign-finder-ignored-toggle"
            onClick={() => setIgnoredOpen((open) => !open)}
          >
            <span className="grow">관심 없음으로 넘긴 낱말 {ignoredShown.length}개</span>
            <IconChevron />
          </button>
          {ignoredOpen ? (
            <ul id={ignoredListId} className="signs-ignored-list" data-testid="sign-finder-ignored-list">
              {ignoredShown.map((stem) => (
                <li key={stem} className="signs-ignored-item" data-testid="sign-finder-ignored-item" data-stem={stem}>
                  <span className="grow signs-ignored-word">{stem}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`'${stem}' 되돌리기`}
                    data-testid="sign-finder-restore"
                    onClick={() => restore(stem)}
                  >
                    되돌리기
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {result.enough ? (
        <div className="signs-mine">
          <span className="small muted" data-testid="sign-finder-my-count">
            내 꿈 신호 {mySigns.length}/{MY_SIGNS_MAX}개
          </span>
          <Button size="sm" variant="ghost" onClick={() => navigate('/more/settings')} data-testid="sign-finder-settings">
            설정에서 보기
          </Button>
        </div>
      ) : null}
    </Screen>
  )
}
