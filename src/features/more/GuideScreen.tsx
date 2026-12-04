import type { ReactNode, SVGProps } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  IconAlarm,
  IconBook,
  IconChevron,
  IconEye,
  IconHand,
  IconInfo,
  IconSound,
  IconSparkle,
} from '../../components/icons'
import { Badge, Button, Card, Chip, EmptyState, Screen, SectionTitle } from '../../components/ui'
import {
  DREAM_SIGN_CATEGORIES,
  FAQ,
  SAFETY_NOTES,
  STABILIZATION_TIPS,
  TECHNIQUES,
  type Citation,
  type EvidenceLevel,
} from '../../content/techniques'
import './more.css'

type IconComponent = (props: SVGProps<SVGSVGElement>) => ReactNode

const EVIDENCE: Record<string, { label: string; variant: 'success' | 'primary' | 'neutral' } | undefined> = {
  strong: { label: '근거 강함', variant: 'success' },
  moderate: { label: '근거 보통', variant: 'primary' },
  limited: { label: '근거 제한적', variant: 'neutral' },
}

const TECHNIQUE_ICON: Record<string, IconComponent | undefined> = {
  journal: IconBook,
  'reality-check': IconHand,
  mild: IconSparkle,
  wbtb: IconAlarm,
  ssild: IconEye,
  cue: IconSound,
}

const TECHNIQUE_CTA: Record<string, { label: string; to: string } | undefined> = {
  journal: { label: '꿈 기록하기', to: '/journal/new' },
  'reality-check': { label: '현실 확인 해보기', to: '/practice/reality-check' },
  mild: { label: 'MILD 연습하기', to: '/practice/mild' },
  wbtb: { label: '오늘 밤 계획 보기', to: '/sleep' },
  ssild: { label: 'SSILD 연습하기', to: '/practice/ssild' },
  cue: { label: '소리 신호 훈련하기', to: '/practice/cue-training' },
}

function EvidenceBadge({ level }: { level: EvidenceLevel }) {
  const e = EVIDENCE[level] ?? { label: '근거 제한적', variant: 'neutral' as const }
  return <Badge variant={e.variant}>{e.label}</Badge>
}

function BulletList({ items }: { items: readonly string[] }) {
  return (
    <ul className="bullets">
      {items.map((text, i) => (
        <li key={i}>{text}</li>
      ))}
    </ul>
  )
}

export function GuideScreen() {
  return (
    <Screen title="기법 가이드" back noTabBar testId="guide-screen">
      <p className="muted">연구에서 다뤄진 방법을 근거 수준과 함께 정리했어요.</p>

      {TECHNIQUES.length > 0 ? (
        <nav className="list" aria-label="기법 목록">
          {TECHNIQUES.map((t) => {
            const Icon = TECHNIQUE_ICON[t.id] ?? IconInfo
            return (
              <Link key={t.id} to={`/more/guide/${t.id}`} className="list-item" data-testid={`guide-item-${t.id}`}>
                <span className="list-icon">
                  <Icon />
                </span>
                <span className="grow">
                  <span className="more-link-title">
                    <span className="h3">{t.name}</span>
                    <EvidenceBadge level={t.evidence} />
                  </span>
                  <span className="small muted" style={{ display: 'block' }}>
                    {t.tagline}
                  </span>
                </span>
                <IconChevron className="chevron" />
              </Link>
            )
          })}
        </nav>
      ) : (
        <EmptyState emoji="📖" title="가이드를 준비하고 있어요" />
      )}

      <Card testId="guide-combo">
        <h2 className="h3">추천 조합</h2>
        <p className="muted">
          매일 아침 꿈 일기를 쓰고, 낮에는 틈틈이 현실 확인을 해 보세요. 늦잠을 잘 수 있는 날 밤에는 WBTB로 잠깐
          깼다가 MILD를 하면서 다시 잠들고, 원한다면 소리 신호를 함께 써 보세요.
        </p>
      </Card>

      {STABILIZATION_TIPS.length > 0 ? (
        <Card testId="guide-stabilize">
          <h2 className="h3">자각몽을 오래 유지하려면</h2>
          <BulletList items={STABILIZATION_TIPS} />
        </Card>
      ) : null}

      {DREAM_SIGN_CATEGORIES.length > 0 ? (
        <Card testId="guide-signs">
          <h2 className="h3">꿈 신호란?</h2>
          <p className="small muted">
            꿈에서 반복해서 나타나는 이상한 점이에요. 내 꿈 신호를 알아 두면 꿈속에서 "지금 꿈이구나" 하고 알아차리기
            쉬워져요.
          </p>
          {DREAM_SIGN_CATEGORIES.map((c) => (
            <div key={c.id} className="stack-sm" data-testid={`guide-sign-${c.id}`}>
              <div>
                <div className="h3">{c.name}</div>
                <div className="small muted">{c.description}</div>
              </div>
              {c.examples.length > 0 ? (
                <div className="row-wrap">
                  {c.examples.map((ex, i) => (
                    <Chip key={i}>{ex}</Chip>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </Card>
      ) : null}

      {SAFETY_NOTES.length > 0 ? (
        <Card testId="guide-safety">
          <h2 className="h3">안전 안내</h2>
          <BulletList items={SAFETY_NOTES} />
        </Card>
      ) : null}

      {FAQ.length > 0 ? (
        <section className="stack-sm" data-testid="guide-faq">
          <SectionTitle>자주 묻는 질문</SectionTitle>
          <div className="list">
            {FAQ.map((item, i) => (
              <details key={i} className="more-faq">
                <summary>{item.q}</summary>
                <div className="more-faq-body">{item.a}</div>
              </details>
            ))}
          </div>
        </section>
      ) : null}
    </Screen>
  )
}

function isWebUrl(url: string | undefined): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

function CitationItem({ citation }: { citation: Citation }) {
  const titleText = String(citation.title ?? '').trim()
  const journal = String(citation.journal ?? '').trim()
  const title = isWebUrl(citation.url) ? (
    <a href={citation.url} target="_blank" rel="noreferrer">
      {titleText}
    </a>
  ) : (
    titleText
  )
  // 제목이 물음표 등으로 끝나면 마침표를 겹쳐 찍지 않고, 학술지 이름이 비어 있으면 건너뜁니다.
  return (
    <li>
      {citation.authors} ({citation.year}). {title}
      {/[.?!]$/.test(titleText) ? '' : '.'}
      {journal ? (
        <>
          {' '}
          <em>{journal}</em>.
        </>
      ) : null}
    </li>
  )
}

export function GuideDetailScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const technique = TECHNIQUES.find((t) => t.id === id)

  if (!technique) {
    return (
      <Screen title="기법 가이드" back noTabBar testId="guide-detail">
        <div data-testid="guide-not-found">
          <EmptyState
            emoji="🔭"
            title="찾는 기법이 없어요"
            description="주소가 바뀌었거나 없는 기법이에요. 목록에서 다시 골라 주세요."
            action={<Button onClick={() => navigate('/more/guide', { replace: true })}>기법 목록으로</Button>}
          />
        </div>
      </Screen>
    )
  }

  const cta = TECHNIQUE_CTA[technique.id]
  return (
    <Screen
      title={technique.shortName}
      back
      noTabBar
      testId="guide-detail"
      footer={
        cta ? (
          <Button block size="lg" data-testid="guide-cta" onClick={() => navigate(cta.to)}>
            {cta.label}
          </Button>
        ) : undefined
      }
    >
      <div className="stack-sm">
        <h2 className="h2">{technique.name}</h2>
        <p className="muted">{technique.tagline}</p>
      </div>

      <Card testId="guide-evidence">
        <div className="row">
          <h2 className="h3">연구 근거</h2>
          <EvidenceBadge level={technique.evidence} />
        </div>
        <p className="small muted pre-wrap">{technique.evidenceSummary}</p>
      </Card>

      {technique.whenToUse ? (
        <Card testId="guide-when">
          <h2 className="h3">언제 하나요</h2>
          <p className="muted pre-wrap">{technique.whenToUse}</p>
        </Card>
      ) : null}

      {technique.steps.length > 0 ? (
        <Card testId="guide-steps">
          <h2 className="h3">방법</h2>
          <ol className="steps">
            {technique.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </Card>
      ) : null}

      {technique.tips.length > 0 ? (
        <Card testId="guide-tips">
          <h2 className="h3">팁</h2>
          <BulletList items={technique.tips} />
        </Card>
      ) : null}

      {technique.cautions.length > 0 ? (
        <Card variant="gold" testId="guide-cautions">
          <h2 className="h3">주의</h2>
          <BulletList items={technique.cautions} />
        </Card>
      ) : null}

      {technique.citations.length > 0 ? (
        <section className="stack-sm" data-testid="guide-citations">
          <SectionTitle>참고 문헌</SectionTitle>
          <ul className="more-citations">
            {technique.citations.map((c, i) => (
              <CitationItem key={i} citation={c} />
            ))}
          </ul>
        </section>
      ) : null}
    </Screen>
  )
}
