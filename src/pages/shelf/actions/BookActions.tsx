import type { ShelfBook } from '../detail/shelfDetailModel'
import ReviewActionSection from '../review/ReviewActionSection'
import type { ReviewAccessState } from '../review/useReviewAccess'
import LocationGuide from './LocationGuide'
import InvalidDecisionNotice from './misplaced/InvalidDecisionNotice'
import ResolvedSection from './ResolvedSection'
import type { ShelfLocation } from './useExpectedShelf'
import './actions.css'

// 도서 카드 아래의 영역을 조합한다. 기능마다 구역 컴포넌트를 따로 두고 여기서는 나열만 한다.
// 검토 중 회차의 조치 전 검토 필요·오배치 도서는 이 카드 대신 조치 시트(ReviewSheet, MisplacedSheet)를 쓴다.
// 폐기 검토 후보 조치(detail/DisposalReview)는 확정한 회차의 같은 카드에서 이 영역 아래에 이어진다.

interface BookActionsProps {
  book: ShelfBook
  observedShelfCode: string
  /** 오배치 도서의 정상 배치 서가. 오배치가 아니면 null */
  location: ShelfLocation | null
  access: ReviewAccessState
  onReopenReview: (confirmCancel: boolean) => void
}

export default function BookActions({ book, observedShelfCode, location, access, onReopenReview }: BookActionsProps) {
  const { resolution } = book
  return (
    <>
      {location && <LocationGuide observedShelfCode={observedShelfCode} location={location} />}
      {resolution ? (
        <ResolvedSection book={{ ...book, resolution }} access={access} onReopenReview={onReopenReview} />
      ) : (
        <>
          <ReviewActionSection book={book} />
          {book.invalidDecision && <InvalidDecisionNotice decision={book.invalidDecision} />}
        </>
      )}
    </>
  )
}
