import { CLOSED_STATUSES } from '../shelfMapModel'
import type { ShelfMapStatus } from '../shelfMapText'
import type { DetailFocus } from '../shelfPaths'
import type { ShelfDetailModel } from './shelfDetailModel'
import type { BrowseTarget } from './shelfLayout'

// 다른 화면에서 도서를 고르고 서가 상세에 들어왔을 때 열 대상(순수 함수). 서가에 자리를 확인할 수 있으면 그 자리를
// 고르고, 없으면 위치를 만들지 않고 그 도서의 카드만 연다.

export type FocusResult =
  /** 서가에서 고른다. */
  | { kind: 'select'; target: BrowseTarget }
  /** 서가에 자리가 없어 그 도서의 카드만 연다. */
  | { kind: 'candidate'; candidateId: number }
  | { kind: 'disposalBook'; bookId: number }
  | { kind: 'notFound' }

export const FOCUS_NOT_FOUND_TEXT = '선택한 도서를 이 서가에서 찾을 수 없습니다.'

type ShelfModel = Extract<ShelfDetailModel, { kind: 'shelf' }>

/** 판단에 필요한 조회가 끝나지 않았거나 실패해 아직 정할 수 없으면 null */
export function resolveFocus(
  { books, expected, missing, disposal, observationStatus }: ShelfModel,
  status: ShelfMapStatus,
  focus: DetailFocus,
): FocusResult | null {
  if (observationStatus === 'loading' || status.reviews === 'loading') return null
  if (focus.kind === 'observation') {
    if (books === null) return null
    return books.some((book) => book.observationId === focus.observationId)
      ? { kind: 'select', target: { kind: 'book', id: focus.observationId } }
      : { kind: 'notFound' }
  }
  if (focus.kind === 'missing') {
    if (missing === null) return null
    const candidate = missing.find((c) => c.candidateId === focus.candidateId)
    if (!candidate) return { kind: 'notFound' }
    return !CLOSED_STATUSES.has(candidate.status) &&
      expected.some((position) => position.candidate.candidateId === focus.candidateId)
      ? { kind: 'select', target: { kind: 'expected', id: focus.candidateId } }
      : { kind: 'candidate', candidateId: focus.candidateId }
  }
  if (status.disposal === 'loading' || status.evaluation === 'loading' || disposal === null) return null
  const observed = books?.find((book) => book.disposalCandidate === true && book.book?.bookId === focus.bookId)
  if (observed) return { kind: 'select', target: { kind: 'book', id: observed.observationId } }
  return disposal.assigned.some((book) => book.bookId === focus.bookId)
    ? { kind: 'disposalBook', bookId: focus.bookId }
    : { kind: 'notFound' }
}
