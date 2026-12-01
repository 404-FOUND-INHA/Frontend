import type { MisplacedActionRecord } from './misplacedActionApi'

// 오배치 조치 기록이 지금의 관측에 해당하는지 판단한다(순수 함수).

/**
 * 이 관측의 지금 오배치(확정 도서와 검토)에 대한 조치 기록. 사서가 다른 도서로 바꾸거나 검토를 취소하면 해당하지
 * 않는다. reviewId는 자동 판정이면 null이다.
 */
export function findMovedRecord(
  records: readonly MisplacedActionRecord[],
  target: { observationId: number; bookId: number | undefined; reviewId: number | null },
): MisplacedActionRecord | null {
  return (
    records.find(
      (record) =>
        record.observationId === target.observationId &&
        record.bookId === target.bookId &&
        record.reviewId === target.reviewId,
    ) ?? null
  )
}
