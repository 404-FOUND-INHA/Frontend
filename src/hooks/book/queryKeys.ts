import type { BookSearchParams } from '@/types/book'

export const BOOK_SEARCH_PAGE_SIZE = 20

/** 검색 조건. 공백 문자열은 조건이 없는 것으로 보고 앞뒤 공백은 지운다. 페이지 번호는 무한 조회가 정해 키에 넣지 않는다. */
export function normalizeBookSearchParams({
  keyword,
  lifecycleStatus,
  loanStatus,
  shelfId,
  classificationNo,
  size = BOOK_SEARCH_PAGE_SIZE,
}: Omit<BookSearchParams, 'page'> = {}) {
  return {
    keyword: keyword?.trim() || undefined,
    lifecycleStatus,
    loanStatus,
    shelfId,
    classificationNo: classificationNo?.trim() || undefined,
    size,
  }
}

export const bookKeys = {
  /** 도서 원장에 딸린 모든 조회 (무효화용) */
  all: () => ['books'] as const,
  search: (params?: Omit<BookSearchParams, 'page'>) => ['books', 'search', normalizeBookSearchParams(params)] as const,
  detail: (bookId: number) => ['books', 'detail', bookId] as const,
  allConditionReports: () => ['books', 'conditionReports'] as const,
  conditionReports: (bookId: number) => ['books', 'conditionReports', bookId] as const,
  /** 오손 기록 등록 mutation */
  createConditionReport: (bookId: number) => ['books', 'createConditionReport', bookId] as const,
}
