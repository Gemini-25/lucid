import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Modal } from '../../components/ui'
import { useArmed } from './useArmed'

/** 창이 열릴 때마다 새로 그려지므로, 열린 직후에는 확인 버튼이 잠깐 눌리지 않아요. */
function Actions({
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const armed = useArmed()
  return (
    <div className="modal-actions">
      <Button variant="secondary" onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button disabled={!armed} onClick={onConfirm}>
        {confirmLabel}
      </Button>
    </div>
  )
}

/**
 * 되돌릴 수 없는 일을 묻는 확인 창.
 * 수면 모드 화면에서는 창을 여는 버튼과 확인 버튼이 같은 자리에 놓이기 때문에,
 * 두 번 누르기로 확인까지 넘어가 버리지 않도록 확인 버튼을 잠깐 막아 둡니다.
 */
export function ArmedConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = '취소',
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} testId="confirm-dialog">
      <div className="muted">{message}</div>
      <Actions confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={onConfirm} onCancel={onCancel} />
    </Modal>
  )
}

/**
 * "수면 세션을 끝낼까요?" 확인 창.
 * 확인하면 아침 정리 화면으로 이동하고, 실제 종료는 그 화면이 처리합니다.
 */
export function EndSessionDialog({
  open,
  onClose,
  replace = false,
}: {
  open: boolean
  /** 매번 같은 함수를 넘겨 주세요 (useCallback). 바뀔 때마다 창이 포커스를 다시 잡아요. */
  onClose: () => void
  /** true 면 지금 화면을 기록에 남기지 않고 이동합니다 (전체 화면 흐름에서 사용) */
  replace?: boolean
}) {
  const navigate = useNavigate()
  return (
    <ArmedConfirmDialog
      open={open}
      title="수면 세션을 끝낼까요?"
      message="남은 알람이 모두 꺼지고, 아침 정리 화면으로 넘어가요."
      confirmLabel="세션 종료"
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        navigate('/sleep/morning', { replace })
      }}
    />
  )
}
