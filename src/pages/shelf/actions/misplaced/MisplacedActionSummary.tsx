import { useQuery } from '@tanstack/react-query'
import type { ShelfBook } from '../../detail/shelfDetailModel'
import { reviewDateText } from '../../review/reviewView'
import { ActionRows } from '../ActionSheet'
import { MISPLACED_CHOICE } from './misplacedActionApi'
import { misplacedActionQueryOptions } from './useMisplacedAction'

/** 검토 중이 아닌 회차의 도서 카드에 보이는 저장한 오배치 조치(읽기 전용). 기록이 없으면 보이지 않는다. */
export default function MisplacedActionSummary({ sessionId, book }: { sessionId: number; book: ShelfBook }) {
  const target = {
    sessionId,
    observationId: book.observationId,
    bookId: book.book?.bookId ?? book.observationId,
    reviewId: book.review?.reviewId ?? null,
  }
  const record = useQuery(misplacedActionQueryOptions(target)).data
  if (book.status !== 'MISPLACED' || !record) return null
  return (
    <section className="action-box" aria-label="오배치 조치 기록">
      <div className="action-box-head">
        <h4>오배치 조치 기록 (임시)</h4>
      </div>
      <ActionRows
        rows={[
          { label: '조치 결과', value: MISPLACED_CHOICE.label },
          { label: '저장 일시', value: reviewDateText(record.savedAt) },
          { label: '메모', value: record.memo ?? '없음' },
        ]}
      />
    </section>
  )
}
