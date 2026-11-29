import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { ShelfListParams, ShelfResponse } from '@/types/scan/shelf'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 서가 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다: http 모드면 Backend를, mock 모드면 Mock 저장소를 쓰고,
// 반환 타입은 실제 API의 data와 같으며, 실패해도 Mock으로 대체하지 않는다.

/** GET /api/shelves */
export async function getShelves(params: ShelfListParams = {}): Promise<ShelfResponse[]> {
  if (apiMode() === 'http') return request<ShelfResponse[]>({ method: 'GET', url: '/api/shelves', params })
  await simulateLatency()
  return getScanStore().getShelves(params)
}

/** GET /api/shelves/{shelfId} */
export async function getShelf(shelfId: number): Promise<ShelfResponse> {
  if (apiMode() === 'http') return request<ShelfResponse>({ method: 'GET', url: `/api/shelves/${shelfId}` })
  await simulateLatency()
  return getScanStore().getShelf(shelfId)
}
