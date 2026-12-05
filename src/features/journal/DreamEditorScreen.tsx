import { useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  Button,
  Card,
  Chip,
  ConfirmDialog,
  EmptyState,
  Field,
  Screen,
  Stars,
  TagInput,
  ToggleRow,
  toast,
} from '../../components/ui'
import { formatDate, formatRelativeDate, todayKey } from '../../lib/dates'
import { hapticSuccess } from '../../lib/platform'
import { actions, useStore } from '../../lib/store'
import {
  MOODS,
  MOOD_EMOJI,
  MOOD_LABEL,
  TECHNIQUE_KEYS,
  TECHNIQUE_LABEL,
  type AppData,
  type DreamEntry,
  type TechniqueKey,
} from '../../lib/types'
import { clearDraft, readDraft, useDraftAutosave } from './draft'
import {
  CONTENT_MAX,
  SIGNS_MAX,
  TAGS_MAX,
  TITLE_MAX,
  cameFromDetail,
  shouldReturnAfterSave,
  dreamPath,
  effectiveDate,
  formFromDream,
  formsEqual,
  isDefaultDate,
  mergeSigns,
  newDreamDefaults,
  normalizeTags,
  orderTechniques,
  requestedDate,
  returnStateAfterSave,
  signSuggestions,
  tagSuggestions,
  toDreamInput,
  type DreamForm,
} from './journal-utils'
import './journal.css'

interface EditorBoot {
  /** 아무것도 쓰지 않은 상태의 값 (새 기록의 기본값 또는 저장된 기록) */
  baseline: DreamForm
  /** 화면을 열 때 폼에 채울 값 (임시 저장을 불러왔다면 그 내용) */
  initial: DreamForm
  /** 임시 저장을 불러왔는지 */
  restored: boolean
  /** 불러온 임시 저장의 날짜를, 달력에서 고른 날짜로 바꿔서 보여 주는지 */
  redated: boolean
}

/**
 * wanted: 새 기록의 날짜로 넘어온 값 (새 기록에만 쓰고, 없으면 오늘)
 *  - 쓰다 만 기록이 없으면 그 날짜의 빈 폼으로 시작합니다. 이 상태가 '아무것도 쓰지 않은' 기준이라
 *    그대로 나가도 묻지 않고, 임시 저장도 남기지 않아요.
 *  - 꿈 달력에서 고른 날짜면, 쓰다 만 기록의 글은 그대로 두고 날짜만 고른 날로 맞춘 뒤, 그렇게 했다고 화면에 알립니다.
 *  - wantedIsDefault(홈·프로그램이 자정 ~ 새벽 4시에 넘기는 앱의 '오늘' 처럼, 사용자가 고르지 않은 기본 날짜)면
 *    빈 폼에만 그 날짜를 쓰고, 쓰다 만 기록은 날짜를 넘기지 않았을 때처럼 제 날짜 그대로 불러옵니다.
 */
function bootEditor(
  dream: DreamEntry | null,
  data: Pick<AppData, 'sessions' | 'activeSession'>,
  wanted: string | null,
  wantedIsDefault = false,
): EditorBoot {
  if (dream) {
    const form = formFromDream(dream)
    return { baseline: form, initial: form, restored: false, redated: false }
  }
  const defaults = newDreamDefaults(data)
  const baseline = wanted === null ? defaults : { ...defaults, date: wanted }
  // readDraft 는 기본값의 날짜를 '오늘' 로 보고 그보다 뒤 날짜를 버리므로, 고른 날짜가 아니라 오늘 날짜의 기본값을 넘깁니다.
  const draft = readDraft(defaults)
  // 빈 폼(baseline)과 같은 임시 저장은 불러올 글이 없으니 빈 폼으로 시작합니다.
  if (draft && !formsEqual(draft, defaults) && !formsEqual(draft, baseline)) {
    const picked = wantedIsDefault ? null : wanted
    if (picked === null || draft.date === picked) return { baseline, initial: draft, restored: true, redated: false }
    const moved = { ...draft, date: picked }
    // 날짜만 다르게 남아 있던 임시 저장이라면 불러올 글이 없으니 빈 폼으로 시작합니다.
    if (!formsEqual(moved, baseline)) return { baseline, initial: moved, restored: true, redated: true }
  }
  return { baseline, initial: baseline, restored: false, redated: false }
}

/** 꿈 기록 작성(/journal/new) · 수정(/journal/:id/edit) 화면 */
export function DreamEditorScreen() {
  const { id } = useParams()
  const { dreams } = useStore()
  const navigate = useNavigate()

  if (id === undefined) return <EditorForm key="new" dream={null} />

  const dream = dreams.find((d) => d.id === id)
  if (!dream) {
    return (
      <Screen title="꿈 수정" back="/journal" noTabBar testId="dream-editor">
        <div data-testid="journal-not-found">
          <EmptyState
            emoji="🌫️"
            title="기록을 찾을 수 없어요"
            description="이미 삭제했거나 주소가 잘못된 것 같아요."
            action={<Button onClick={() => navigate('/journal', { replace: true })}>꿈 일기로 돌아가기</Button>}
          />
        </div>
      </Screen>
    )
  }
  return <EditorForm key={dream.id} dream={dream} />
}

type ConfirmKind = 'leave' | 'reset'

function EditorForm({ dream }: { dream: DreamEntry | null }) {
  const isNew = dream === null
  const dreamId = dream ? dream.id : null
  const { settings, dreams, sessions, activeSession } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  // 들어온 경로는 화면을 열 때 한 번만 읽어 둡니다. 아침 알림을 누르면 같은 주소가 state 없이
  // 바꿔치기(replace)되는데, 그래도 처음 들어온 곳(달력 등)으로 돌아가야 하니까요.
  const [entry] = useState(() => ({
    fromDetail: cameFromDetail(location.state),
    returnAfterSave: shouldReturnAfterSave(location.state),
    afterSaveState: returnStateAfterSave(location.state),
  }))
  const { fromDetail, returnAfterSave } = entry

  const [boot] = useState(() =>
    bootEditor(
      dream,
      { sessions, activeSession },
      isNew ? requestedDate(location.state) : null,
      isDefaultDate(location.state),
    ),
  )
  const [form, setForm] = useState<DreamForm>(boot.initial)
  /** 화면을 연 뒤로 바뀐 내용이 있는지 비교할 기준 */
  const [reference, setReference] = useState<DreamForm>(boot.initial)
  const [restored, setRestored] = useState(boot.restored)
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null)
  /** 저장을 마치고 화면을 떠나는 중이면 true (두 번 저장 방지) */
  const savedRef = useRef(false)
  const contentRef = useRef<HTMLTextAreaElement>(null)

  // 날짜만 맞춰서 보여 주는 임시 저장은, 손대기 전에는 저장해 둔 것(원래 날짜)을 덮어쓰지 않습니다.
  // 열어만 보고 나가면 임시 저장이 그대로 남고, 무엇이든 고치면 그때부터 고른 날짜로 다시 저장해요.
  const untouchedRedated = boot.redated && form === boot.initial
  const stopDraft = useDraftAutosave(isNew && !untouchedRedated, form, boot.baseline)

  const dateId = useId()
  const titleId = useId()
  const contentId = useId()
  const moodLabelId = useId()
  const techLabelId = useId()

  const today = todayKey()
  // 이미 저장된 기록의 날짜가 오늘보다 뒤라면(시간대 이동 등) 그 날짜까지는 그대로 둘 수 있게 합니다.
  const maxDate = boot.baseline.date > today ? boot.baseline.date : today

  const signOptions = useMemo(() => signSuggestions(settings.mySigns, dreams), [settings.mySigns, dreams])
  const tagOptions = useMemo(() => tagSuggestions(dreams), [dreams])

  const patch = (changes: Partial<DreamForm>): void => {
    setForm((prev) => ({ ...prev, ...changes }))
  }

  const dirty = !formsEqual(form, reference)
  const canSave = form.title.trim() !== '' || form.content.trim() !== ''

  const leave = (): void => {
    if (dreamId !== null) {
      if (fromDetail) navigate(-1)
      else navigate(dreamPath(dreamId), { replace: true })
    } else if (window.history.length > 1) navigate(-1)
    else navigate('/journal', { replace: true })
  }

  const handleBack = (): void => {
    if (savedRef.current) return
    if (dirty) setConfirm('leave')
    else leave()
  }

  const rememberSigns = (signs: readonly string[]): void => {
    const merged = mergeSigns(settings.mySigns, signs)
    if (merged) actions.updateSettings({ mySigns: merged })
  }

  const save = (): void => {
    if (savedRef.current || !canSave) return
    const input = toDreamInput(form, effectiveDate(form.date, today, maxDate))

    if (dreamId !== null) {
      const updated = actions.updateDream(dreamId, input)
      if (!updated) {
        toast('저장하지 못했어요. 다시 시도해 주세요')
        return
      }
      savedRef.current = true
      rememberSigns(updated.dreamSigns)
      toast('수정했어요')
      leave()
      return
    }

    const saved = actions.addDream(input)
    if (!saved) {
      toast('저장하지 못했어요. 제목이나 내용을 적어 주세요')
      return
    }
    savedRef.current = true
    stopDraft()
    // 날짜만 맞춘 채 손대지 않고 저장한 경우에는 자동 저장이 꺼져 있었으므로 여기서 직접 지웁니다.
    clearDraft()
    rememberSigns(saved.dreamSigns)
    if (saved.lucid) {
      void hapticSuccess()
      toast('축하해요! 자각몽을 기록했어요')
    } else {
      toast('꿈을 기록했어요')
    }
    // 수면 모드에서 메모하러 온 경우에는 원래 화면으로 돌아갑니다.
    if (returnAfterSave && window.history.length > 1) navigate(-1)
    // 꿈 달력에서 연 새 기록이면, 상세의 '뒤로' 가 달력으로 돌아가도록 표시를 이어 줍니다.
    else navigate(dreamPath(saved.id), { replace: true, state: entry.afterSaveState })
  }

  const onConfirm = (): void => {
    const kind = confirm
    setConfirm(null)
    if (kind === 'reset') {
      clearDraft()
      setForm(boot.baseline)
      setReference(boot.baseline)
      setRestored(false)
      return
    }
    if (kind === 'leave') {
      stopDraft()
      if (isNew) {
        // 같은 화면이 기록에 두 번 쌓여 있으면(작성 중에 알림을 눌러 다시 들어온 경우) 뒤로 가도
        // 이 화면이 그대로 남습니다. 그때 버린 내용이 다시 보이지 않도록 폼도 비웁니다.
        setForm(boot.baseline)
        setReference(boot.baseline)
        setRestored(false)
      }
      leave()
    }
  }

  const toggleTechnique = (key: TechniqueKey): void => {
    setForm((prev) => ({
      ...prev,
      techniques: prev.techniques.includes(key)
        ? prev.techniques.filter((t) => t !== key)
        : orderTechniques([...prev.techniques, key]),
    }))
  }

  return (
    <Screen
      title={isNew ? '꿈 기록' : '꿈 수정'}
      back={handleBack}
      noTabBar
      testId="dream-editor"
      footer={
        <Button block size="lg" data-testid="editor-save" disabled={!canSave} onClick={save}>
          저장
        </Button>
      }
    >
      <div className="stack-lg journal-editor">
        {restored ? (
          <Card tight variant="highlight" testId="editor-draft-notice">
            <div className="row-between">
              <span className="small grow">
                {boot.redated
                  ? `쓰다 만 기록을 불러와서, 날짜를 고른 날(${formatDate(boot.initial.date, boot.initial.date.slice(0, 4) !== today.slice(0, 4))})로 맞췄어요.`
                  : boot.initial.date === today
                    ? '쓰다 만 기록을 불러왔어요.'
                    : `${formatRelativeDate(boot.initial.date)} 날짜로 쓰다 만 기록을 불러왔어요.`}
              </span>
              <Button variant="secondary" data-testid="editor-draft-reset" onClick={() => setConfirm('reset')}>
                새로 쓰기
              </Button>
            </div>
          </Card>
        ) : null}

        <Field label="날짜" htmlFor={dateId} hint="꿈을 꾸고 일어난 날이에요.">
          <input
            id={dateId}
            type="date"
            className="input"
            data-testid="editor-date"
            value={form.date}
            max={maxDate}
            onChange={(e) => patch({ date: e.target.value === '' ? todayKey() : e.target.value })}
            onBlur={() =>
              setForm((prev) => {
                const date = effectiveDate(prev.date, todayKey(), maxDate)
                return date === prev.date ? prev : { ...prev, date }
              })
            }
          />
        </Field>

        <Field label="제목" htmlFor={titleId}>
          <input
            id={titleId}
            type="text"
            className="input"
            data-testid="editor-title"
            value={form.title}
            maxLength={TITLE_MAX}
            placeholder="한 줄 제목 (선택)"
            autoComplete="off"
            enterKeyHint="next"
            onChange={(e) => patch({ title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                contentRef.current?.focus()
              }
            }}
          />
        </Field>

        <Field label="내용" htmlFor={contentId}>
          <textarea
            id={contentId}
            ref={contentRef}
            className="textarea journal-content"
            data-testid="editor-content"
            value={form.content}
            maxLength={CONTENT_MAX}
            placeholder="기억나는 것부터 적어 보세요. 장소, 사람, 감정, 이상했던 점…"
            autoFocus={isNew}
            onChange={(e) => patch({ content: e.target.value })}
          />
        </Field>

        <Card tight variant={form.lucid ? 'gold' : 'default'}>
          <ToggleRow
            title="자각몽이었어요"
            description="꿈속에서 꿈이라는 걸 알아차렸어요"
            checked={form.lucid}
            onChange={(lucid) => patch({ lucid })}
            testId="editor-lucid"
          />
        </Card>

        <div className="field journal-tap">
          <span className="field-label">선명도</span>
          <Stars value={form.vividness} onChange={(vividness) => patch({ vividness })} />
        </div>

        <div className="field journal-tap">
          <span className="field-label" id={moodLabelId}>
            기분
          </span>
          <div className="row-wrap" role="group" aria-labelledby={moodLabelId} data-testid="editor-moods">
            {MOODS.map((mood) => (
              <Chip key={mood} selected={form.mood === mood} onClick={() => patch({ mood })}>
                <span aria-hidden="true">{MOOD_EMOJI[mood]}</span>
                {MOOD_LABEL[mood]}
              </Chip>
            ))}
          </div>
        </div>

        <div className="field journal-tap" data-testid="editor-signs">
          <span className="field-label">꿈 신호</span>
          <TagInput
            label="꿈 신호"
            value={form.dreamSigns}
            onChange={(dreamSigns) => patch({ dreamSigns })}
            suggestions={signOptions}
            placeholder="예: 하늘을 날아요"
            max={SIGNS_MAX}
          />
          {form.dreamSigns.length < SIGNS_MAX ? (
            <span className="hint">
              꿈 신호는 내 꿈에 자주 되풀이되는 이상한 점이에요. 알아 두면 꿈을 알아차리기 쉬워져요.
            </span>
          ) : null}
        </div>

        <div className="field journal-tap" data-testid="editor-tags">
          <span className="field-label">태그</span>
          <TagInput
            label="태그"
            value={form.tags}
            onChange={(tags) => patch({ tags: normalizeTags(tags) })}
            suggestions={tagOptions}
            placeholder="예: 학교, 바다"
            max={TAGS_MAX}
          />
        </div>

        <div className="field journal-tap">
          <span className="field-label" id={techLabelId}>
            사용한 기법
          </span>
          <div className="row-wrap" role="group" aria-labelledby={techLabelId} data-testid="editor-techniques">
            {TECHNIQUE_KEYS.map((key) => (
              <Chip key={key} selected={form.techniques.includes(key)} onClick={() => toggleTechnique(key)}>
                {TECHNIQUE_LABEL[key]}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title="작성 중인 내용을 버릴까요?"
        message={
          confirm === 'reset'
            ? '불러온 내용을 지우고 처음부터 다시 써요.'
            : isNew
              ? '지금까지 적은 내용이 사라져요.'
              : '고친 내용이 저장되지 않아요.'
        }
        confirmLabel="버리기"
        danger
        onConfirm={onConfirm}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  )
}
