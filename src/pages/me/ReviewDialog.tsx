import { useId, useLayoutEffect, useRef } from 'react'
import { handleDialogCancel, handleDialogClose } from '@/pages/scan/scanReviewView'
import type { LibrarianRequestDecision, UserResponse } from '@/types/auth'
import { DECISION_TEXT } from './meView'

interface ReviewDialogProps {
  user: UserResponse
  decision: LibrarianRequestDecision
  /** 처리 요청 진행 중: 닫기와 버튼을 모두 막는다. */
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** 사서 권한 승인·반려 확인 모달. 열려 있는 동안만 렌더링한다. 브라우저 기본 dialog가 포커스 가두기를 맡는다. */
export default function ReviewDialog({ user, decision, pending, onCancel, onConfirm }: ReviewDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const text = DECISION_TEXT[decision]

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // 화면에서 제거하기 전에 닫아야 포커스가 모달을 열었던 버튼으로 돌아간다.
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="me-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      aria-busy={pending}
      onCancel={(event) => handleDialogCancel(event, pending, onCancel)}
      onClose={(event) => handleDialogClose(event.currentTarget, pending, onCancel)}
    >
      <h2 id={titleId} className="me-dialog-title">
        {text.title}
      </h2>
      <p id={descId} className="me-dialog-desc">
        {text.desc(user.name)}
      </p>
      <p className="me-dialog-who">
        {user.email}
        {user.zone && ` · ${user.zone}`}
      </p>

      <div className="me-dialog-actions">
        <button type="button" className="me-btn me-btn--ghost" disabled={pending} onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className={`me-btn ${decision === 'APPROVE' ? 'me-btn--primary' : 'me-btn--danger'}`}
          disabled={pending}
          onClick={onConfirm}
        >
          {pending ? '처리 중…' : text.confirm}
        </button>
      </div>
    </dialog>
  )
}
