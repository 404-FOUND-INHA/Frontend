import { useId, useLayoutEffect, useRef } from 'react'
import { DELETE_DIALOG_TEXT } from './scanDeleteView'
import { handleDialogCancel, handleDialogClose } from './scanReviewView'
import './scanReview.css'
import './scanDelete.css'

interface ScanDeleteDialogProps {
  sessionName: string
  /** 삭제 요청 진행 중: 닫기와 버튼을 모두 막는다. */
  pending: boolean
  canConfirm: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** 회차 삭제 확인 모달. 열려 있는 동안만 렌더링한다. 확정 모달과 같은 모양과 닫기 규칙을 쓴다. */
export default function ScanDeleteDialog({ sessionName, pending, canConfirm, onCancel, onConfirm }: ScanDeleteDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="scan-dialog"
      aria-labelledby={titleId}
      aria-busy={pending}
      onCancel={(event) => handleDialogCancel(event, pending, onCancel)}
      onClose={(event) => handleDialogClose(event.currentTarget, pending, onCancel)}
    >
      <h2 id={titleId} className="scan-dialog-title">
        {DELETE_DIALOG_TEXT.title}
      </h2>
      <p className="scan-dialog-session">{sessionName}</p>
      <p className="scan-dialog-note">{DELETE_DIALOG_TEXT.body}</p>

      <div className="scan-dialog-actions">
        <button type="button" className="scan-dialog-btn scan-dialog-btn--cancel" disabled={pending} onClick={onCancel}>
          취소
        </button>
        <button type="button" className="scan-dialog-btn scan-dialog-btn--danger" disabled={!canConfirm} onClick={onConfirm}>
          {pending ? '삭제 중…' : '삭제'}
        </button>
      </div>
    </dialog>
  )
}
