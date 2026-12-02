import type { ReactNode } from 'react'
import { Sheet, StepButtons, type StepProps } from '../detail/ShelfSheets'
import { keepEscape } from './keepEscape'
import './actions.css'

// 도서 확인·조치 하단 시트의 공통 틀과 입력. 조치 종류(사서 검토, 오배치 등)마다 내용만 채운다.

export type StatusTone = 'review' | 'normal' | 'misplaced' | 'missing' | 'neutral'

interface ActionSheetProps extends StepProps {
  /** 도서의 점검 상태. 상단에는 이 배지만 둔다. */
  status: { text: string; tone: StatusTone }
  /** 직전 처리 결과의 알림 */
  notice?: string | null
  onClose: () => void
  /** 시트 아래에 붙어 가려지지 않는 영역(저장 버튼) */
  footer?: ReactNode
  children: ReactNode
}

export default function ActionSheet({ status, notice, onClose, footer, children, ...step }: ActionSheetProps) {
  return (
    <Sheet
      label="도서 확인 및 조치"
      className="action-sheet"
      onClose={onClose}
      head={
        <>
          <h3 className="action-title">도서 확인 및 조치</h3>
          <span className={`action-badge action-badge--${status.tone}`}>{status.text}</span>
        </>
      }
      actions={<StepButtons {...step} />}
    >
      <div className="action-body">
        {notice && (
          <p className="review-notice action-notice" role="status">
            {notice}
          </p>
        )}
        {children}
      </div>
      {footer && <div className="action-footer">{footer}</div>}
    </Sheet>
  )
}

const MEMO_MAX_LENGTH = 1000

export function MemoField({
  value,
  disabled,
  maxLength = MEMO_MAX_LENGTH,
  onChange,
}: {
  value: string
  disabled?: boolean
  maxLength?: number
  onChange: (v: string) => void
}) {
  return (
    <label className="action-memo">
      <span>조치 메모 (선택)</span>
      <textarea
        rows={1}
        maxLength={maxLength}
        placeholder="조치 내용을 입력하세요."
        value={value}
        disabled={disabled}
        onKeyDown={keepEscape}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

/** 항목 이름과 값의 목록 */
export function ActionRows({ rows }: { rows: { label: string; value: ReactNode; highlight?: boolean }[] }) {
  return (
    <dl className="action-rows">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd className={row.highlight ? 'action-highlight' : undefined}>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
