import { useBook } from '@/hooks/book/useBooks'
import type { BookDetail } from '@/types/book'
import type { MatchedBook } from '@/types/scan/analysis'
import type { ShelfBook } from '../detail/shelfDetailModel'

// 오배치 도서의 정상 배치 서가. 관측 목록은 자동 매칭 도서의 정보만 담으므로, 사서가 다른 도서로 확정했으면
// 도서 상세를 조회해 채운다. 도서 원장의 현재 값이다.

export type ShelfLocation =
  | { state: 'known'; shelfCode: string }
  | { state: 'unset' }
  | { state: 'loading' }
  | { state: 'failed'; busy: boolean; retry: () => void }

const matchedBookOf = (book: BookDetail): MatchedBook => ({
  bookId: book.id,
  registrationNo: book.registrationNo,
  title: book.title,
  callNumber: book.callNumberRaw ?? '',
  copyNumber: book.copyNumber,
  lifecycleStatus: book.lifecycleStatus,
  expectedShelfId: book.expectedShelf?.id ?? null,
  expectedShelfCode: book.expectedShelf?.shelfCode ?? null,
  bookWidthCm: book.bookWidthCm,
})

const locationOf = (detail: MatchedBook): ShelfLocation =>
  detail.expectedShelfCode ? { state: 'known', shelfCode: detail.expectedShelfCode } : { state: 'unset' }

/** book에는 카드에 보일 도서(정상 배치 정보를 채운 것)를, location에는 오배치 도서의 안내를 담는다. */
export function useExpectedShelf(book: ShelfBook | null): { book: ShelfBook | null; location: ShelfLocation | null } {
  const lookupId = book?.status === 'MISPLACED' && !book.bookDetail ? book.book?.bookId : undefined
  const query = useBook(lookupId ?? Number.NaN)
  if (!book || book.status !== 'MISPLACED') return { book, location: null }
  if (book.bookDetail) return { book, location: locationOf(book.bookDetail) }
  if (query.data) {
    const bookDetail = matchedBookOf(query.data)
    return { book: { ...book, bookDetail }, location: locationOf(bookDetail) }
  }
  if (query.isError || lookupId === undefined) {
    return {
      book,
      location: { state: 'failed', busy: query.isFetching, retry: () => void query.refetch({ cancelRefetch: false }) },
    }
  }
  return { book, location: { state: 'loading' } }
}
