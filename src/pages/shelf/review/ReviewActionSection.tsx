import type { ShelfBook } from '../detail/shelfDetailModel'
import { ReviewRecord } from './ReviewParts'
import './review.css'

/**
 * 검토 중이 아닌 회차의 도서 카드에 보이는 사서 검토 기록(읽기 전용). 검토 중 회차의 등록·수정·취소는 조치
 * 시트(ReviewSheet)에서 한다.
 */
export default function ReviewActionSection({ book }: { book: ShelfBook }) {
  const { observation, review, status, actionUnknown } = book
  if (actionUnknown) return <p className="review-hint">오배치 조치 결과를 확인하지 못했습니다.</p>
  if (observation.analysisStatus !== 'REVIEW_REQUIRED') return null
  if (status === 'UNCONFIRMED') return <p className="review-hint">검토 결과를 확인하지 못했습니다.</p>
  if (!review) return null
  return (
    <div className="review-section">
      <ReviewRecord review={review} />
    </div>
  )
}
