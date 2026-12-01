import type { BookResponse, BookSearchParams, BookSummaryResponse, ShelfRef } from '@/types/book'
import type { PageResponse } from '@/types/scan/api'
import type { MockBook, MockData } from './types'

// 도서 검색·상세 응답을 Mock 데이터에서 만든다(Backend BookService.search, get). 도서 원장에 없는 서지 값(저자, 출판사,
// ISBN, 발행연도 등)은 도서 ID로 정한 시험용 값이다. 입력 검증은 store.ts가 한다.

const RECORDED_AT = '2025-01-01T00:00:00'

export function bibliographyOf(book: MockBook) {
  return {
    isbn: `979${String(book.id).padStart(10, '0')}`,
    author: `시험 저자 ${(book.id % 20) + 1}`,
    publisher: `시험 출판사 ${(book.id % 7) + 1}`,
    publishedYear: 2000 + (book.id % 25),
  }
}

function shelfRef(data: MockData, shelfId: number | null): ShelfRef | null {
  const shelf = data.shelves.find((s) => s.id === shelfId)
  return shelf ? { id: shelf.id, shelfCode: shelf.shelfCode } : null
}

function summaryOf(data: MockData, book: MockBook): BookSummaryResponse {
  return {
    id: book.id,
    registrationNo: book.registrationNo,
    ...bibliographyOf(book),
    title: book.title,
    callNumberRaw: book.callNumber,
    lifecycleStatus: book.lifecycleStatus,
    loanStatus: book.loanStatus,
    currentShelf: shelfRef(data, book.currentShelfId),
  }
}

export function buildBook(data: MockData, book: MockBook): BookResponse {
  const [classificationNo, bookSymbol = ''] = book.callNumber.split(' ')
  return {
    ...summaryOf(data, book),
    edition: null,
    classificationNo,
    bookSymbol,
    copyNumber: book.copyNumber,
    expectedShelf: shelfRef(data, book.expectedShelfId),
    lastLoanDate: null,
    totalLoanCount: 0,
    bookWidthCm: book.widthCm,
    importedAt: RECORDED_AT,
    createdAt: RECORDED_AT,
    updatedAt: RECORDED_AT,
  }
}

/** 조건에 맞는 도서 한 페이지. 서명 → ID 순이다. */
export function buildBookSearch(
  data: MockData,
  { keyword, lifecycleStatus, loanStatus, shelfId, classificationNo }: BookSearchParams,
  { page, size }: { page: number; size: number },
): PageResponse<BookSummaryResponse> {
  const needle = keyword?.trim().toLowerCase()
  const prefix = classificationNo?.trim()
  const matched = data.books
    .filter((book) => {
      if (lifecycleStatus !== undefined && book.lifecycleStatus !== lifecycleStatus) return false
      if (loanStatus !== undefined && book.loanStatus !== loanStatus) return false
      if (shelfId !== undefined && book.currentShelfId !== shelfId) return false
      if (prefix && !book.callNumber.split(' ')[0].startsWith(prefix)) return false
      if (!needle) return true
      const { author, publisher, isbn } = bibliographyOf(book)
      return [book.title, author, publisher, isbn, book.registrationNo, book.callNumber].some((value) =>
        value.toLowerCase().includes(needle),
      )
    })
    .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id - b.id))
  return {
    content: matched.slice(page * size, page * size + size).map((book) => summaryOf(data, book)),
    page,
    size,
    totalElements: matched.length,
    totalPages: Math.ceil(matched.length / size),
  }
}
