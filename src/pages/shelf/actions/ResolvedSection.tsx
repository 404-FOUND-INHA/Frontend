import type { ShelfBook, ShelfResolution } from '../detail/shelfDetailModel'
import { BOOK_STATUS_LABEL } from '../detail/shelfDetailText'
import { reviewDateText } from '../review/reviewView'
import { ReviewAccessNotice, ReviewRecord } from '../review/ReviewParts'
import type { ReviewAccessState } from '../review/useReviewAccess'
import { ActionRows } from './ActionSheet'
import { MISPLACED_CHOICE } from './misplaced/misplacedActionApi'

// 조치를 마친 도서의 카드에 보이는 조치 기록. 받은 값만 보여 주며, 검토 기록이 있으면 검토 중 회차에서 수정·취소한다.

export const MOVED_MOCK_TEXT = '임시 조치 기록(Mock)입니다. 실제 도서 위치는 바뀌지 않았습니다.'

interface ResolvedSectionProps {
  book: ShelfBook & { resolution: ShelfResolution }
  access: ReviewAccessState
  onReopenReview: (confirmCancel: boolean) => void
}

export default function ResolvedSection({ book, access, onReopenReview }: ResolvedSectionProps) {
  const { observation, review, resolution } = book
  const { moved } = resolution
  const originalStatus = observation.analysisStatus === 'MISPLACED' ? 'MISPLACED' : 'REVIEW_REQUIRED'
  const original = BOOK_STATUS_LABEL[originalStatus]
  const by = moved ? moved.decidedByName : (review?.reviewerName ?? '확인 불가')
  const at = moved?.savedAt ?? review?.reviewedAt
  const memo = moved ? moved.memo : review?.comment

  return (
    <>
      <section className="action-box" aria-label="조치 기록">
        <div className="action-box-head">
          <h4>조치 기록</h4>
        </div>
        <ActionRows
          rows={[
            {
              label: '기존 상태',
              value: moved && originalStatus === 'REVIEW_REQUIRED' ? `${original} (식별 결과 오배치)` : original,
            },
            { label: '조치 결과', value: moved ? MISPLACED_CHOICE.label : '도서 식별 확정 (정상)' },
            ...(moved ? [{ label: '정상 배치 서가', value: `${moved.expectedShelfCode} 서가` }] : []),
            { label: '조치자', value: by },
            { label: '조치 일시', value: at ? reviewDateText(at) : '확인 불가' },
            { label: '조치 메모', value: memo ?? '없음' },
          ]}
        />
        {moved && <p className="review-hint">{MOVED_MOCK_TEXT}</p>}
      </section>
      {review && (
        <>
          {/* 식별 확정만으로 끝난 도서는 검토 기록이 위의 조치 기록과 같다. */}
          {moved && (
            <details className="action-details">
              <summary>사서 검토 기록</summary>
              <ReviewRecord review={review} />
            </details>
          )}
          {access.access !== 'closed' && (
            <>
              <ReviewAccessNotice state={access} />
              {access.access === 'editable' && (
                <div className="action-buttons">
                  <button type="button" className="scan-dialog-btn review-btn--outline" onClick={() => onReopenReview(false)}>
                    검토 수정
                  </button>
                  <button type="button" className="scan-dialog-btn scan-dialog-btn--cancel" onClick={() => onReopenReview(true)}>
                    검토 취소
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
