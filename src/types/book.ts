// 도서 검색·상세 API(GET /api/books, /api/books/{bookId})의 DTO 타입.
// 필드명, nullable 여부는 Backend의 BookSummaryResponse, BookResponse를 따른다.
import type { BookLifecycleStatus } from './scan/analysis'

/** 대출 상태 */
export type LoanStatus = 'AVAILABLE' | 'ON_LOAN' | 'RESERVED' | 'LOST'

export interface BookShelf {
  id: number
  shelfCode: string
}

export interface BookCreateRequest {
  registrationNo: string
  title: string
  callNumberRaw: string
  classificationNo: string
  bookSymbol: string
  author?: string
  publisher?: string
  isbn?: string
  publishedYear?: number
  expectedShelfId?: number
  currentShelfId?: number
}

export interface BookSummary {
  id: number
  title: string
  author: string | null
  publisher: string | null
  publishedYear: number | null
  isbn: string | null
  registrationNo: string
  callNumberRaw: string | null
  currentShelf: BookShelf | null
  lifecycleStatus: BookLifecycleStatus
  loanStatus: LoanStatus
}

export interface BookDetail extends BookSummary {
  expectedShelf: BookShelf | null
  edition: string | null
  classificationNo: string
  bookSymbol: string
  copyNumber: string | null
  /** 'YYYY-MM-DD' */
  lastLoanDate: string | null
  totalLoanCount: number
  bookWidthCm: number | null
  importedAt: string | null
  createdAt: string
  updatedAt: string
}
