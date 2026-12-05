/**
 * 공용 UI 컴포넌트. 스타일은 styles/app.css 에 있습니다.
 * 화면에서는 이 파일의 컴포넌트와 app.css 의 유틸 클래스만 사용하세요.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { IconBack, IconStar } from './icons'

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/* ------------------------------ Screen ------------------------------ */

export interface ScreenProps {
  /** 헤더 제목. 생략하면 헤더 없이 본문만 표시 */
  title?: string
  /** true: 뒤로 가기(history back), 문자열: 해당 경로로 이동, 함수: 직접 처리 */
  back?: boolean | string | (() => void)
  /** 헤더 오른쪽 액션 */
  right?: ReactNode
  /** 화면 아래 고정 영역 (주요 버튼 등) */
  footer?: ReactNode
  /** 탭바가 없는 전체 화면이면 true (하단 안전 영역 처리) */
  noTabBar?: boolean
  /** 본문 클래스 추가 */
  bodyClassName?: string
  className?: string
  children: ReactNode
  /** 테스트용 식별자 */
  testId?: string
}

/** 화면 한 장의 표준 레이아웃 (헤더 + 스크롤 본문 + 고정 푸터) */
export function Screen({
  title,
  back,
  right,
  footer,
  noTabBar,
  bodyClassName,
  className,
  children,
  testId,
}: ScreenProps) {
  const navigate = useNavigate()
  const onBack = useCallback(() => {
    if (typeof back === 'function') back()
    else if (typeof back === 'string') navigate(back, { replace: true })
    else if (window.history.length > 1) navigate(-1)
    else navigate('/', { replace: true })
  }, [back, navigate])
  const hasHeader = title !== undefined
  return (
    <div className={cx('screen', noTabBar && 'no-tabbar', className)} data-testid={testId}>
      {hasHeader && (
        <header className="screen-header">
          {back ? (
            <button type="button" className="icon-btn" aria-label="뒤로" onClick={onBack}>
              <IconBack />
            </button>
          ) : null}
          <h1>{title}</h1>
          {right ? <div className="header-actions">{right}</div> : null}
        </header>
      )}
      <main className={cx('screen-body', !hasHeader && 'no-header', bodyClassName)}>{children}</main>
      {footer ? <div className="screen-footer">{footer}</div> : null}
    </div>
  )
}

/* ------------------------------ Button ------------------------------ */

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold'
  size?: 'sm' | 'md' | 'lg'
  block?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  icon,
  className,
  children,
  type,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={cx(
        'btn',
        `btn-${variant}`,
        size === 'sm' && 'btn-sm',
        size === 'lg' && 'btn-lg',
        block && 'btn-block',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={cx('icon-btn', className)} aria-label={label} {...rest}>
      {children}
    </button>
  )
}

/* ------------------------------ Card ------------------------------ */

export interface CardProps {
  variant?: 'default' | 'highlight' | 'gold' | 'danger'
  tight?: boolean
  onClick?: () => void
  className?: string
  children: ReactNode
  testId?: string
  ariaLabel?: string
}

/** onClick 을 주면 버튼으로 렌더링됩니다. */
export function Card({ variant = 'default', tight, onClick, className, children, testId, ariaLabel }: CardProps) {
  const cls = cx('card', variant !== 'default' && variant, tight && 'tight', className)
  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} data-testid={testId} aria-label={ariaLabel}>
        {children}
      </button>
    )
  }
  return (
    <div className={cls} data-testid={testId}>
      {children}
    </div>
  )
}

/**
 * 묶음의 작은 제목. as 로 제목 요소(h2 등)를 고르면 화면 낭독기의 제목 이동으로 찾을 수 있어요.
 * 모양은 .section-title 이 정하므로 어느 요소든 같아요. (기본은 제목이 아닌 div)
 */
export function SectionTitle({
  children,
  right,
  as: Tag = 'div',
}: {
  children: ReactNode
  right?: ReactNode
  as?: 'div' | 'h2' | 'h3'
}) {
  return (
    <Tag className="section-title">
      <span>{children}</span>
      {/* 제목 요소일 때 오른쪽 글('0/2' 등)이 제목에 붙어 읽히지 않게 띄어 둡니다. (flex 안의 빈칸이라 화면에는 보이지 않아요) */}
      {Tag !== 'div' && right ? ' ' : null}
      {right}
    </Tag>
  )
}

/* ------------------------------ Form ------------------------------ */

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string
  hint?: string
  children: ReactNode
  htmlFor?: string
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  testId,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  /** 접근성 라벨 (필수) */
  label: string
  disabled?: boolean
  testId?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
    />
  )
}

/** 라벨 + 설명 + 스위치 한 줄 */
export function ToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled,
  testId,
}: {
  title: string
  description?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  testId?: string
}) {
  return (
    <div className="row-between">
      <div className="grow">
        <div className="h3">{title}</div>
        {description ? <div className="small muted">{description}</div> : null}
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} disabled={disabled} testId={testId} />
    </div>
  )
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
  label,
  testId,
}: {
  value: number
  onChange: (next: number) => void
  min: number
  max: number
  step?: number
  /** 값 표시 형식 (예: 분 → '5시간') */
  format?: (v: number) => string
  /** 접근성 라벨 */
  label: string
  testId?: string
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  return (
    <div className="stepper" role="group" aria-label={label} data-testid={testId}>
      <button type="button" aria-label={`${label} 줄이기`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
        −
      </button>
      <span className="stepper-value" aria-live="polite">
        {format ? format(value) : value}
      </span>
      <button type="button" aria-label={`${label} 늘리기`} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
        +
      </button>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (next: T) => void
  options: ReadonlyArray<{ value: T; label: string }>
  /** 접근성 라벨 */
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({
  selected,
  onClick,
  children,
}: {
  selected?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  if (!onClick) return <span className={cx('chip', 'static', selected && 'selected')}>{children}</span>
  return (
    <button type="button" className="chip" aria-pressed={!!selected} onClick={onClick}>
      {children}
    </button>
  )
}

/**
 * 자유 입력 태그 편집기: 추천 목록에서 고르거나 직접 입력해 추가합니다.
 */
export function TagInput({
  value,
  onChange,
  suggestions = [],
  placeholder = '입력 후 추가',
  max = 20,
  label,
}: {
  value: string[]
  onChange: (next: string[]) => void
  suggestions?: string[]
  placeholder?: string
  max?: number
  /** 접근성 라벨 */
  label: string
}) {
  const [text, setText] = useState('')
  const full = value.length >= max
  const wrapRef = useRef<HTMLDivElement>(null)
  /** 입력 칸을 떠나며 태그가 들어갈 때 눌리고 있던 버튼과, 그 직전의 화면상 위치 */
  const pressedRef = useRef<{ el: Element; top: number } | null>(null)

  // 다른 버튼을 누르는 순간 태그가 들어가 화면이 밀리면 그 버튼이 눌리지 않습니다.
  // 누르고 있던 버튼이 실제로 움직인 만큼만 스크롤을 되돌려, 손가락 아래에 그대로 있게 합니다.
  // (브라우저가 스스로 위치를 맞춰 준 경우에는 움직임이 0 이라 아무것도 하지 않아요)
  useLayoutEffect(() => {
    const pressed = pressedRef.current
    if (pressed === null) return
    pressedRef.current = null
    const scroller = pressed.el.closest<HTMLElement>('.screen-body')
    if (!scroller) return
    const moved = pressed.el.getBoundingClientRect().top - pressed.top
    if (moved !== 0) scroller.scrollTop += moved
  })
  /** 넣었거나 넣을 필요가 없으면 true. 가득 차서 못 넣었으면 false (적은 글을 지우지 않도록). */
  const add = (raw: string): boolean => {
    const t = raw.trim().slice(0, 30)
    if (!t || value.includes(t)) return true
    if (full) return false
    onChange([...value, t])
    return true
  }
  const commit = () => {
    if (add(text)) setText('')
  }
  const remove = (tag: string) => {
    const kept = value.filter((v) => v !== tag)
    const pending = text.trim().slice(0, 30)
    // 가득 차서 넣지 못하고 입력 칸에 남아 있던 글은, 자리가 난 김에 함께 넣습니다.
    if (full && pending && !kept.includes(pending)) {
      onChange([...kept, pending])
      setText('')
    } else onChange(kept)
  }
  const rest = full ? [] : suggestions.filter((s) => !value.includes(s))
  return (
    <div className="stack-sm" ref={wrapRef}>
      {value.length > 0 && (
        <div className="row-wrap">
          {value.map((t) => (
            <button
              key={t}
              type="button"
              className="chip selected"
              aria-label={`${t} 삭제`}
              onClick={() => remove(t)}
            >
              {t} ✕
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <input
          className="input grow"
          value={text}
          aria-label={label}
          placeholder={placeholder}
          maxLength={30}
          enterKeyHint="done"
          disabled={full}
          onChange={(e) => setText(e.target.value)}
          // 적어 놓고 '추가' 를 누르지 않은 채 저장하거나 다른 곳을 눌러도 사라지지 않게 합니다.
          // (앱이 뒤로 가면서 포커스를 잃은 경우는 쓰던 글을 그대로 둡니다)
          onBlur={(e) => {
            if (!document.hasFocus()) return
            const next = e.relatedTarget
            // 같은 화면(스크롤 영역) 안의 다른 버튼을 누르는 중이라면 그 위치를 기억해 둡니다.
            // 태그가 실제로 들어가 다시 그려질 때만 기억해야, 다음 번에 엉뚱하게 쓰이지 않아요.
            const sameScroller =
              next instanceof Element && wrapRef.current?.closest('.screen-body')?.contains(next) === true
            if (sameScroller && !full && text.trim() !== '') {
              pressedRef.current = { el: next, top: next.getBoundingClientRect().top }
            }
            commit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              commit()
            }
          }}
        />
        <Button variant="secondary" size="sm" onClick={commit} disabled={full || !text.trim()}>
          추가
        </Button>
      </div>
      {full ? (
        <span className="hint" data-testid="tag-input-full">
          최대 {max}개까지 넣을 수 있어요. 새로 넣으려면 하나를 지워 주세요.
        </span>
      ) : null}
      {rest.length > 0 && (
        <div className="row-wrap">
          {rest.slice(0, 12).map((s) => (
            <button
              key={s}
              type="button"
              className="chip"
              aria-pressed={false}
              // 입력 칸의 포커스를 그대로 둬서, 쓰던 글이 먼저 추가되며 칩 자리가 밀리지 않게 합니다.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s)}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Stars({
  value,
  onChange,
  label = '선명도',
}: {
  value: number
  /** 생략하면 읽기 전용 */
  onChange?: (next: number) => void
  label?: string
}) {
  if (!onChange) {
    return (
      <span className="stars readonly" role="img" aria-label={`${label} ${value}/5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={n <= value ? 'on' : undefined}>
            <IconStar />
          </span>
        ))}
      </span>
    )
  }
  return (
    <div className="stars" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={n <= value ? 'on' : undefined}
          aria-label={`${label} ${n}점`}
          aria-pressed={n === value}
          onClick={() => onChange(n)}
        >
          <IconStar />
        </button>
      ))}
    </div>
  )
}

export function Badge({
  variant = 'primary',
  children,
}: {
  variant?: 'primary' | 'gold' | 'success' | 'neutral'
  children: ReactNode
}) {
  return <span className={cx('badge', variant !== 'primary' && variant)}>{children}</span>
}

export function EmptyState({
  emoji,
  title,
  description,
  action,
}: {
  emoji: string
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="empty-emoji" aria-hidden="true">
        {emoji}
      </div>
      <div className="h2">{title}</div>
      {description ? <div className="small">{description}</div> : null}
      {action}
    </div>
  )
}

export function Stat({ value, label, gold }: { value: ReactNode; label: string; gold?: boolean }) {
  return (
    <div className="stat">
      <span className={cx('stat-value', gold && 'gold')}>{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  )
}

/** 0~1 진행 막대 */
export function ProgressBar({ value, gold, label }: { value: number; gold?: boolean; label?: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)) * 100)
  return (
    <div className="bar-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <div className={cx('bar-fill', gold && 'gold')} style={{ width: `${pct}%` }} />
    </div>
  )
}

/** 원형 진행 링. progress 0~1, 가운데에 children 표시 */
export function ProgressRing({
  progress,
  size = 220,
  stroke = 10,
  color = 'var(--primary)',
  children,
}: {
  progress: number
  size?: number
  stroke?: number
  color?: string
  children?: ReactNode
}) {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: 'stroke-dashoffset 0.4s linear' }}
        />
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  )
}

/* ------------------------------ Modal ------------------------------ */

export function Modal({
  open,
  onClose,
  title,
  children,
  testId,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  testId?: string
}) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  // onClose 가 매 렌더마다 새 함수여도 포커스를 다시 빼앗지 않도록 ref 로 들고 있습니다.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    ref.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return createPortal(
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        data-testid={testId}
      >
        {title ? <h2 id={titleId}>{title}</h2> : null}
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} testId="confirm-dialog">
      {message ? <div className="muted">{message}</div> : null}
      <ConfirmActions
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        danger={danger}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </Modal>
  )
}

/** 확인 창이 뜬 뒤 확인 버튼이 눌리기 시작할 때까지의 시간 (두 번 누르기 간격보다 조금 길게) */
let confirmArmMs = 350

/** 테스트 전용: 확인 버튼 잠금 시간을 바꿉니다. (0 이면 잠그지 않음) */
export function __setConfirmArmMsForTests(ms: number): void {
  confirmArmMs = ms
}

/**
 * 확인 창은 방금 누른 버튼과 같은 자리(화면 아래)에 뜨는 일이 많습니다.
 * 실수로 두 번 누른 손가락이 '삭제' 같은 확인 버튼까지 눌러 버리지 않도록,
 * 창이 뜬 직후 잠깐은 확인 버튼을 막아 둡니다. (창이 열릴 때마다 새로 마운트됩니다)
 */
function ConfirmActions({
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const [armed, setArmed] = useState(() => confirmArmMs <= 0)
  useEffect(() => {
    if (confirmArmMs <= 0) return
    const id = window.setTimeout(() => setArmed(true), confirmArmMs)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <div className="modal-actions">
      <Button variant="secondary" onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button variant={danger ? 'danger' : 'primary'} disabled={!armed} onClick={onConfirm}>
        {confirmLabel}
      </Button>
    </div>
  )
}

/* ------------------------------ Toast ------------------------------ */

type ToastItem = { id: number; text: string }
let toastSeq = 0
const toastSubscribers = new Set<(t: ToastItem) => void>()

/** 화면 아래에 잠깐 표시되는 안내 문구 */
export function toast(text: string): void {
  const item = { id: ++toastSeq, text }
  toastSubscribers.forEach((fn) => fn(item))
}

/** 긴 안내는 읽을 시간이 더 필요하므로 글자 수에 맞춰 더 오래 보여 줍니다. */
export function toastLifetimeMs(text: string): number {
  return Math.min(7000, 2000 + text.length * 70)
}

/** App 에 한 번만 배치합니다. */
export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([])
  useEffect(() => {
    const timers = new Set<number>()
    const onToast = (t: ToastItem) => {
      setItems((prev) => [...prev.slice(-2), t])
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        setItems((prev) => prev.filter((x) => x.id !== t.id))
      }, toastLifetimeMs(t.text))
      timers.add(timer)
    }
    toastSubscribers.add(onToast)
    return () => {
      toastSubscribers.delete(onToast)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [])
  if (items.length === 0) return null
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  )
}

/* ------------------------------ Hooks ------------------------------ */

/**
 * 1초마다 갱신되는 현재 시각(ms). 타이머/시계 화면에서 사용합니다.
 * 화면이 다시 보일 때 즉시 갱신되므로 백그라운드에서 돌아와도 시간이 맞습니다.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const id = window.setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [intervalMs])
  return now
}
