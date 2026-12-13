import { useEffect, useState } from 'react'
import { assertMisplacementSavable } from '@/hooks/scan/misplacementPrecheck'
import { reviewKey } from '@/hooks/scan/reviewPrecheck'
import { useSaveMisplacement } from '@/hooks/scan/useMisplacements'
import { STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import { MISPLACEMENT_MEMO_MAX_LENGTH } from '@/types/scan/misplacement'
import type { ReviewResult } from '@/types/scan/review'
import { ReviewAccessNotice, ReviewRecord } from '../../review/ReviewParts'
import type { ReviewAccessState } from '../../review/useReviewAccess'
import type { ShelfBook } from '../../detail/shelfDetailModel'
import type { StepProps } from '../../detail/ShelfSheets'
import ActionSheet, { ActionRows, MemoField } from '../ActionSheet'
import type { ShelfLocation } from '../useExpectedShelf'
import InvalidDecisionNotice from './InvalidDecisionNotice'
import RelocationChoice from './RelocationChoice'
import {
  MISPLACED_CHOICE,
  MISPLACED_PENDING_TEXT,
  NO_EXPECTED_SHELF_TEXT,
  misplacementFailureText,
} from './misplacedText'

interface MisplacedSheetProps extends StepProps {
  sessionId: number
  shelfId: number
  shelfCode: string
  /** 오배치 상태의 관측 도서. 저장을 마치는 동안에는 이동 완료 기록이 있는 도서다. */
  book: ShelfBook
  location: ShelfLocation | null
  /** 이 시트를 시작할 때의 로그인과 검토 기록. 그사이 바뀌면 보내지 않는다. */
  formSession: string | null
  baseReview: ReviewResult | null
  access: ReviewAccessState
  notice?: string | null
  onClose: () => void
  onReload: () => void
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
  shelfId,
  shelfCode,
  book,
  location,
  formSession,
  baseReview,
  access,
  notice,
  onClose,
  onReload,
  onEditReview,
  onCancelReview,
  onPendingChange,
  ...step
}: MisplacedSheetProps) {
  const { observation, review } = book
  const { observationId } = observation
  const save = useSaveMisplacement(sessionId, observationId, formSession)
  // 처음에는 아무것도 고르지 않는다. 조치를 마치면 시트를 닫고 기록은 도서 카드에서 보여 준다.
  const [chosen, setChosen] = useState(false)
  const [memo, setMemo] = useState('')
  const saving = save.changing || save.isPending

  useEffect(() => {
    onPendingChange(saving)
    return () => onPendingChange(false)
  }, [saving, onPendingChange])

  const moved = book.resolution?.moved
  const reason = review ? '사서 식별 결과' : observation.statusReason && STATUS_REASON_LABEL[observation.statusReason]
  /** 시작한 뒤에 검토 기록이 바뀌었으면 지금의 내용을 확인하고 다시 시작한다. */
  const changed = !saving && reviewKey(review) !== reviewKey(baseReview)
  const editable = access.access === 'editable'
  const blockedText = location?.state === 'unset' || location?.state === 'failed' ? NO_EXPECTED_SHELF_TEXT : null
  const ready = editable && !changed && !moved && book.book !== null && location?.state === 'known'
  const edit = () => {
    if (save.isError) save.reset()
  }
  const submit = () =>
    save.run({ decision: MISPLACED_CHOICE.value, memo: memo.trim() || null }, () =>
      assertMisplacementSavable(sessionId, shelfId, observationId, baseReview),
    )

  return (
    <ActionSheet
      status={moved ? { text: '정상', tone: 'normal' } : { text: '오배치', tone: 'misplaced' }}
      notice={notice}
      onClose={onClose}
      {...step}
      footer={
        <>
          {save.isError && !saving && !moved && (
            <p className="review-error" role="alert">
              {misplacementFailureText(save.error)}
            </p>
          )}
          {changed && (
            <div className="review-hint" role="status">
              <p>검토 결과가 바뀌었습니다.</p>
              <button type="button" className="scan-detail-btn" onClick={onReload}>
                바뀐 내용으로 다시 시작
              </button>
            </div>
          )}
          <ReviewAccessNotice state={access} />
          {blockedText && (
            <p className="review-hint" role="status">
              {blockedText}
            </p>
          )}
          <div className="action-buttons">
            <button
              type="button"
              className="scan-dialog-btn scan-dialog-btn--confirm action-save"
              disabled={!ready || saving || !chosen}
              onClick={submit}
            >
              {saving ? '저장 중…' : '조치 완료'}
            </button>
          </div>
        </>
      }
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
              highlight: location?.state === 'known' || Boolean(moved?.expectedShelf),
              value: moved?.expectedShelf ? (
                `${moved.expectedShelf.shelfCode} 서가`
              ) : (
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
          {editable && (
            <div className="action-buttons">
              <button type="button" className="scan-dialog-btn review-btn--outline" disabled={saving} onClick={onEditReview}>
                검토 수정
              </button>
              <button type="button" className="scan-dialog-btn scan-dialog-btn--cancel" disabled={saving} onClick={onCancelReview}>
                검토 취소
              </button>
            </div>
          )}
        </details>
      )}

      {book.invalidDecision && <InvalidDecisionNotice decision={book.invalidDecision} />}

      <RelocationChoice
        sameShelf={book.bookDetail?.expectedShelfId === shelfId}
        expectedShelfCode={location?.state === 'known' ? location.shelfCode : null}
        checked={chosen}
        disabled={saving || !editable}
        onSelect={() => {
          edit()
          setChosen(true)
        }}
      />
      <MemoField
        value={memo}
        maxLength={MISPLACEMENT_MEMO_MAX_LENGTH}
        disabled={saving || !editable}
        onChange={(next) => {
          edit()
          setMemo(next)
        }}
      />
      <p className="review-hint">{MISPLACED_PENDING_TEXT}</p>
    </ActionSheet>
  )
}
