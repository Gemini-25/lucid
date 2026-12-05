import { Badge, Card, Chip, Stars } from '../../components/ui'
import { formatRelativeDate } from '../../lib/dates'
import { MOOD_EMOJI, MOOD_LABEL, type DreamEntry } from '../../lib/types'
import { cardSnippet, cardTitle } from './journal-utils'

/** 꿈 한 편의 요약 카드 (꿈 일기 목록, 꿈 달력의 그날 목록). 누르면 onOpen 으로 그 꿈의 id 를 넘깁니다. */
export function DreamCard({ dream, onOpen }: { dream: DreamEntry; onOpen: (id: string) => void }) {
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
