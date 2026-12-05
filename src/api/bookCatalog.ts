import { apiMode } from '@/config/env'
import { mockCatalog, mockInspections, mockStatistics } from '@/mocks/bookCatalog'
import type { BookCatalog, CatalogFilter, CatalogStatistics, Inspection } from '@/types/bookCatalog'
import type { PageResponse } from '@/types/scan/api'
import { request } from './client'

export async function getCatalogStatistics(signal: AbortSignal): Promise<CatalogStatistics> {
  if (apiMode() === 'http') return request({ url: '/api/books/statistics', signal })
  return mockStatistics()
}

export async function getCatalog(filter: CatalogFilter, signal: AbortSignal): Promise<BookCatalog> {
  if (apiMode() === 'http') return request({ url: '/api/books/catalog', params: filter, signal })
  return mockCatalog(filter)
}

export async function getInspections(bookId: number, page: number, signal: AbortSignal): Promise<PageResponse<Inspection>> {
  if (apiMode() === 'http') return request({ url: `/api/books/${bookId}/inspections`, params: { page }, signal })
  return mockInspections(bookId, page)
}
