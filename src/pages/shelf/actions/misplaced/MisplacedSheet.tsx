import { useEffect, useId, useState, type ReactNode } from 'react'
import { STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import { reviewDateText } from '../../review/reviewView'
import { ReviewAccessNotice, ReviewRecord } from '../../review/ReviewParts'
import type { ReviewAccessState } from '../../review/useReviewAccess'
import type { ShelfBook } from '../../detail/shelfDetailModel'
import type { StepProps } from '../../detail/ShelfSheets'
import ActionSheet, { ActionRows, MemoField } from '../ActionSheet'
import type { ShelfLocation } from '../useExpectedShelf'
import {
  MISPLACED_CHOICE,
  type MisplacedActionInput,
  type MisplacedActionRecord,
  type MisplacedActionResult,
} from './misplacedActionApi'
import { useMisplacedAction } from './useMisplacedAction'

export const MISPLACED_MOCK_TEXT =
  '임시 저장(Mock): 도서 위치·점검 결과·확정 조건은 바뀌지 않고, 새로고침하면 사라집니다.'
export const MISPLACED_UNSUPPORTED_TEXT = '오배치 조치 저장은 아직 지원되지 않습니다. Backend API 연동 후 사용할 수 있습니다.'

interface MisplacedSheetProps extends StepProps {
  sessionId: number
  shelfCode: string
  /** 오배치 상태의 관측 도서 */
  book: ShelfBook
  location: ShelfLocation | null
  /** 사서 확정으로 오배치가 된 도서의 검토 권한 */
  access: ReviewAccessState
  notice?: string | null
  onClose: () => void
  onEditReview: () => void
  onCancelReview: () => void
  onPendingChange: (pending: boolean) => void
}

const expectedText = (location: ShelfLocation | null) =>
  location?.state === 'known'
    ? `${location.shelfCode} 서가`
    : location?.state === 'unset'
      ? '미지정'
      : location?.state === 'loading'
        ? '확인 중'
        : '확인 불가'

/** 오배치 도서의 확인과 조치. 자동 판정과 사서 확정의 오배치에 같은 화면을 쓴다. */
export default function MisplacedSheet({
  sessionId,
  shelfCode,
  book,
  location,
  access,
  notice,
  onClose,
  onEditReview,
  onCancelReview,
  onPendingChange,
  ...step
}: MisplacedSheetProps) {
  const { observation, review } = book
  const action = useMisplacedAction({
    sessionId,
    observationId: observation.observationId,
    bookId: book.book?.bookId ?? observation.observationId,
    reviewId: review?.reviewId ?? null,
  })

  useEffect(() => {
    onPendingChange(action.saving)
    return () => onPendingChange(false)
  }, [action.saving, onPendingChange])

  const reason = review ? '사서 식별 결과' : observation.statusReason && STATUS_REASON_LABEL[observation.statusReason]

  return (
    <MisplacedForm
      // 저장한 기록을 받으면 그 값으로 입력을 채운다.
      key={action.record?.savedAt ?? 'new'}
      record={action.record ?? null}
      saving={action.saving}
      failed={action.failed}
      supported={action.supported}
      ready={book.book !== null && (!action.supported || action.record !== undefined)}
      onEdit={action.reset}
      onSave={action.save}
      sheet={{ status: { text: '오배치', tone: 'misplaced' }, notice, onClose, ...step }}
    >
      <div className="action-book">
        <div className="action-book-head">
          <h4>{book.book?.title ?? '도서 정보 확인 불가'}</h4>
          <p>{book.book?.callNumber}</p>
        </div>
        <p>등록번호: {book.book?.registrationNo ?? '확인 불가'}</p>
      </div>

      <section className="action-box" aria-label="배치 정보">
        <div className="action-box-head">
          <h4>배치 정보</h4>
        </div>
        <ActionRows
          rows={[
            { label: '발견 서가', value: `${shelfCode} 서가 · 관측 순서 ${observation.detectedOrder}번째` },
            {
              label: '정상 배치 서가',
              highlight: location?.state === 'known',
              value: (
                <>
                  {expectedText(location)}
                  {location?.state === 'failed' && (
                    <button type="button" className="scan-detail-btn" disabled={location.busy} onClick={location.retry}>
                      다시 시도
                    </button>
                  )}
                </>
              ),
            },
            ...(reason ? [{ label: '판정 사유', value: reason }] : []),
          ]}
        />
      </section>

      {review && (
        <details className="action-details">
          <summary>사서 검토 기록</summary>
          <ReviewRecord review={review} />
          <ReviewAccessNotice state={access} />
          {access.access === 'editable' && (
            <div className="action-buttons">
              <button type="button" className="scan-dialog-btn review-btn--outline" disabled={action.saving} onClick={onEditReview}>
                검토 수정
              </button>
              <button type="button" className="scan-dialog-btn scan-dialog-btn--cancel" disabled={action.saving} onClick={onCancelReview}>
                검토 취소
              </button>
            </div>
          )}
        </details>
      )}
    </MisplacedForm>
  )
}

interface MisplacedFormProps {
  record: MisplacedActionRecord | null
  saving: boolean
  failed: boolean
  supported: boolean
  ready: boolean
  onEdit: () => void
  onSave: (input: MisplacedActionInput) => void
  sheet: Omit<Parameters<typeof ActionSheet>[0], 'children' | 'footer'>
  children: ReactNode
}

function MisplacedForm({ record, saving, failed, supported, ready, onEdit, onSave, sheet, children }: MisplacedFormProps) {
  // 처음에는 아무것도 고르지 않는다. 저장한 기록이 있으면 그 선택과 메모로 시작한다.
  const [result, setResult] = useState<MisplacedActionResult | null>(record?.result ?? null)
  const [memo, setMemo] = useState(record?.memo ?? '')
  const descriptionId = useId()
  // 저장한 뒤에는 고친 것이 있을 때만 다시 저장한다.
  const dirty = result !== (record?.result ?? null) || (memo.trim() || null) !== (record?.memo ?? null)

  return (
    <ActionSheet
      {...sheet}
      footer={
        <>
          {failed && !saving && (
            <p className="review-error" role="alert">
              조치 결과를 저장하지 못했습니다. 다시 시도해 주세요.
            </p>
          )}
          {!supported && (
            <p className="review-hint" role="status">
              {MISPLACED_UNSUPPORTED_TEXT}
            </p>
          )}
          <div className="action-buttons">
            <button
              type="button"
              className="scan-dialog-btn scan-dialog-btn--confirm action-save"
              disabled={!supported || !ready || saving || result === null || !dirty}
              onClick={() => result && onSave({ result, memo: memo.trim() || null })}
            >
              {saving ? '저장 중…' : '조치 완료'}
            </button>
          </div>
        </>
      }
    >
      {children}
      {record && (
        <p className="review-hint">
          저장한 조치: {MISPLACED_CHOICE.label} · {reviewDateText(record.savedAt)}
        </p>
      )}
      <fieldset className="action-choices" disabled={saving}>
        <legend>조치 결과</legend>
        <label>
          <input
            type="radio"
            checked={result === MISPLACED_CHOICE.value}
            aria-describedby={descriptionId}
            onChange={() => {
              onEdit()
              setResult(MISPLACED_CHOICE.value)
            }}
          />
          {MISPLACED_CHOICE.label}
        </label>
        <p id={descriptionId}>{MISPLACED_CHOICE.description}</p>
      </fieldset>
      <MemoField
        value={memo}
        disabled={saving}
        onChange={(next) => {
          onEdit()
          setMemo(next)
        }}
      />
      {supported && <p className="review-hint">{MISPLACED_MOCK_TEXT}</p>}
    </ActionSheet>
  )
}
