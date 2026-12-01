// 도서 검색·상세 API(GET /api/books, /api/books/{bookId})의 DTO 타입.
// 필드명, 타입, nullable 여부는 Backend 코드(origin/main 0cd1628)의 BookSummaryResponse, BookResponse를 따른다.
import type { BookLifecycleStatus } from './scan/analysis'

/** 대출 상태 */
export type LoanStatus = 'AVAILABLE' | 'ON_LOAN' | 'RESERVED' | 'LOST'

export interface ShelfRef {
  id: number
  shelfCode: string
}

export interface BookSummaryResponse {
  id: number
  registrationNo: string
  isbn: string | null
  title: string
  author: string | null
  publisher: string | null
  publishedYear: number | null
  callNumberRaw: string
  lifecycleStatus: BookLifecycleStatus
  loanStatus: LoanStatus
  currentShelf: ShelfRef | null
}

export interface BookResponse extends BookSummaryResponse {
  edition: string | null
  classificationNo: string
  bookSymbol: string
  copyNumber: string | null
  expectedShelf: ShelfRef | null
  /** 'YYYY-MM-DD' */
  lastLoanDate: string | null
  totalLoanCount: number
  bookWidthCm: number | null
  importedAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * 검색 조건. keyword는 서명·저자·출판사·ISBN·등록번호·청구기호 중 하나라도 포함하면 일치(대소문자 무시)하고,
 * classificationNo는 앞부분 일치, shelfId는 현재 서가다. 정렬은 서명 → ID, page는 0부터, size는 기본 20(최대 100)이다.
 */
export interface BookSearchParams {
  keyword?: string
  lifecycleStatus?: BookLifecycleStatus
  loanStatus?: LoanStatus
  shelfId?: number
  classificationNo?: string
  page?: number
  size?: number
}
