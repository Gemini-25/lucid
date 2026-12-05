import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { IconEdit, IconTrash } from '../../components/icons'
import {
  Badge,
  Button,
  Card,
  Chip,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Screen,
  SectionTitle,
  Stars,
  toast,
} from '../../components/ui'
import { formatDate, formatTime } from '../../lib/dates'
import { actions, useStore } from '../../lib/store'
import { MOOD_EMOJI, MOOD_LABEL, TECHNIQUE_LABEL } from '../../lib/types'
import {
  BACK_TO_LIST,
  FROM_DETAIL_STATE,
  UNTITLED,
  cameFromList,
  dreamEditPath,
  returnFallbackPath,
  returnsByHistory,
} from './journal-utils'
import './journal.css'

function formatStamp(ts: number): string {
  return `${formatDate(ts, true)} ${formatTime(ts)}`
}

/** 꿈 기록 한 편 보기 (/journal/:id) */
export function DreamDetailScreen() {
  const { id } = useParams()
  const { dreams } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** 삭제 직후 목록으로 넘어가는 동안 '찾을 수 없어요' 가 잠깐 보이지 않게 합니다. */
  const [deleted, setDeleted] = useState(false)

  const dream = id === undefined ? undefined : dreams.find((d) => d.id === id)
  /** 목록으로 돌아가기. 목록에서 열어 본 꿈이라면 목록이 보던 검색어와 위치를 되살립니다. */
  const backToList = (): void => {
    navigate('/journal', cameFromList(location.state) ? BACK_TO_LIST : { replace: true })
  }
  /**
   * 뒤로 가기. 꿈 달력이나 '꿈 신호 찾기' 처럼 이 꿈을 연 화면이 기록(history) 한 칸 뒤에 남아 있으면
   * 기록을 되돌려 보던 그 화면으로 돌아가고, 그 밖에는 지금까지처럼 목록으로 갑니다.
   */
  const goBack = (): void => {
    if (!returnsByHistory(location.state)) backToList()
    else if (window.history.length > 1) navigate(-1)
    else navigate(returnFallbackPath(location.state), { replace: true })
  }

  if (!dream) {
    if (deleted) {
      return (
        <Screen title="꿈 일기" back={goBack} noTabBar testId="dream-detail">
          <div />
        </Screen>
      )
    }
    return (
      <Screen title="꿈 일기" back={goBack} noTabBar testId="dream-detail">
        <div data-testid="journal-not-found">
          <EmptyState
            emoji="🌫️"
            title="기록을 찾을 수 없어요"
            description="이미 삭제했거나 주소가 잘못된 것 같아요."
            action={<Button onClick={backToList}>꿈 일기로 돌아가기</Button>}
          />
        </div>
      </Screen>
    )
  }

  const dreamId = dream.id
  const title = dream.title.trim()
  const hasContent = dream.content.trim() !== ''
  const edited = dream.updatedAt - dream.createdAt > 60_000

  const remove = (): void => {
    setConfirmOpen(false)
    setDeleted(true)
    actions.deleteDream(dreamId)
    toast('삭제했어요')
    goBack()
  }

  return (
    <Screen
      title={formatDate(dream.date, true) || '꿈 일기'}
      back={goBack}
      noTabBar
      className="journal-detail"
      testId="dream-detail"
      right={
        <>
          <IconButton
            label="수정"
            data-testid="detail-edit"
            onClick={() => navigate(dreamEditPath(dreamId), { state: FROM_DETAIL_STATE })}
          >
            <IconEdit />
          </IconButton>
          <IconButton label="삭제" data-testid="detail-delete" onClick={() => setConfirmOpen(true)}>
            <IconTrash />
          </IconButton>
        </>
      }
    >
      <div className="stack">
        <h2 className={title ? 'display' : 'display muted'} data-testid="detail-title">
          {title || UNTITLED}
        </h2>
        <div className="row-wrap journal-badges">
          {dream.lucid ? <Badge variant="gold">자각몽</Badge> : null}
          <Badge variant="neutral">
            <span aria-hidden="true">{MOOD_EMOJI[dream.mood]}</span>
            {MOOD_LABEL[dream.mood]}
          </Badge>
          <Stars value={dream.vividness} />
        </div>
      </div>

      {hasContent ? (
        <Card>
          <div className="pre-wrap journal-detail-content" data-testid="detail-content">
            {dream.content}
          </div>
        </Card>
      ) : (
        <p className="muted small">적어 둔 내용이 없어요.</p>
      )}

      {dream.dreamSigns.length > 0 ? (
        <section className="stack-sm" data-testid="detail-signs">
          <SectionTitle>꿈 신호</SectionTitle>
          <div className="row-wrap">
            {dream.dreamSigns.map((sign) => (
              <Chip key={sign} selected>
                {sign}
              </Chip>
            ))}
          </div>
        </section>
      ) : null}

      {dream.tags.length > 0 ? (
        <section className="stack-sm" data-testid="detail-tags">
          <SectionTitle>태그</SectionTitle>
          <div className="row-wrap">
            {dream.tags.map((tag) => (
              <Chip key={tag}>#{tag}</Chip>
            ))}
          </div>
        </section>
      ) : null}

      {dream.techniques.length > 0 ? (
        <section className="stack-sm" data-testid="detail-techniques">
          <SectionTitle>사용한 기법</SectionTitle>
          <div className="row-wrap">
            {dream.techniques.map((key) => (
              <Chip key={key}>{TECHNIQUE_LABEL[key] ?? key}</Chip>
            ))}
          </div>
        </section>
      ) : null}

      <p className="small faint" data-testid="detail-times">
        {formatStamp(dream.createdAt)}에 기록
        {edited ? ` · ${formatStamp(dream.updatedAt)}에 수정` : ''}
      </p>

      <ConfirmDialog
        open={confirmOpen}
        title="이 꿈 기록을 삭제할까요?"
        message="삭제하면 되돌릴 수 없어요."
        confirmLabel="삭제"
        danger
        onConfirm={remove}
        onCancel={() => setConfirmOpen(false)}
      />
    </Screen>
  )
}
