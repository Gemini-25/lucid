import { useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '../../components/ui'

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
  onClose: () => void
  /** true 면 지금 화면을 기록에 남기지 않고 이동합니다 (전체 화면 흐름에서 사용) */
  replace?: boolean
}) {
  const navigate = useNavigate()
  return (
    <ConfirmDialog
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
