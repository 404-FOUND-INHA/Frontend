import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { BookDetail, BookSummary } from '@/types/book'
import type { PageResponse } from '@/types/scan/api'
import { request } from './client'

export async function searchBooks(keyword: string, page: number, signal?: AbortSignal): Promise<PageResponse<BookSummary>> {
  const params = { keyword: keyword.trim(), page, size: 20 }
  if (apiMode() === 'http') return request({ url: '/api/books', params, signal })
  return getScanStore().searchBooks(params.keyword, page, params.size)
}

export async function getBook(id: number, signal?: AbortSignal): Promise<BookDetail> {
  if (apiMode() === 'http') return request({ url: `/api/books/${id}`, signal })
  return getScanStore().getBook(id)
}
