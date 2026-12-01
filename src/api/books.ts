import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { BookResponse, BookSearchParams, BookSummaryResponse } from '@/types/book'
import type { PageResponse } from '@/types/scan/api'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 도서 조회 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다: http 모드면 Backend를, mock 모드면 Mock 저장소를
// 쓰고, 반환 타입은 실제 API의 data와 같으며, 실패해도 Mock으로 대체하지 않는다.

/** GET /api/books */
export async function searchBooks(params: BookSearchParams = {}): Promise<PageResponse<BookSummaryResponse>> {
  if (apiMode() === 'http') {
    return request<PageResponse<BookSummaryResponse>>({ method: 'GET', url: '/api/books', params })
  }
  await simulateLatency()
  return getScanStore().searchBooks(params)
}

/** GET /api/books/{bookId} */
export async function getBook(bookId: number): Promise<BookResponse> {
  if (apiMode() === 'http') return request<BookResponse>({ method: 'GET', url: `/api/books/${bookId}` })
  await simulateLatency()
  return getScanStore().getBook(bookId)
}
