import { X } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  invalid: boolean
  onApply: () => void
  onReset: () => void
  onClose: () => void
}

/** 도서 목록과 폐기 확정 목록에서 사용하는 상세 필터 패널 */
export default function BookFilterDialog({ children, invalid, onApply, onReset, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog className="book-filters" ref={dialog} aria-labelledby="filter-title" onCancel={onClose}>
      <form onSubmit={(event) => {
        event.preventDefault()
        if (!invalid) onApply()
      }}>
        <header>
          <h2 id="filter-title">상세 필터</h2>
          <button type="button" aria-label="닫기" onClick={onClose}><X size={21} aria-hidden /></button>
        </header>
        {children}
        <footer>
          <button type="button" onClick={onReset}>초기화</button>
          <button type="submit" disabled={invalid}>적용</button>
        </footer>
      </form>
    </dialog>
  )
}
