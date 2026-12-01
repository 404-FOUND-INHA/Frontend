import type { ShelfBook } from '../detail/shelfDetailModel'
import ReviewActionSection from '../review/ReviewActionSection'
import LocationGuide from './LocationGuide'
import MisplacedActionSummary from './misplaced/MisplacedActionSummary'
import type { ShelfLocation } from './useExpectedShelf'
import './actions.css'

// 도서 카드 아래의 영역을 조합한다. 기능마다 구역 컴포넌트를 따로 두고 여기서는 나열만 한다.
// 검토 중 회차의 검토 필요·오배치 도서는 이 카드 대신 조치 시트(ReviewSheet, MisplacedSheet)를 쓴다.
// 폐기 검토 후보 조치(다른 담당)는 자기 구역 컴포넌트를 만들어 아래에 한 줄로 더한다.

interface BookActionsProps {
  sessionId: number
  book: ShelfBook
  observedShelfCode: string
  /** 오배치 도서의 정상 배치 서가. 오배치가 아니면 null */
  location: ShelfLocation | null
}

export default function BookActions({ sessionId, book, observedShelfCode, location }: BookActionsProps) {
  return (
    <>
      {location && <LocationGuide observedShelfCode={observedShelfCode} location={location} />}
      <MisplacedActionSummary sessionId={sessionId} book={book} />
      <ReviewActionSection book={book} />
    </>
  )
}
