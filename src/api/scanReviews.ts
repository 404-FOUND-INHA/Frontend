import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { ReviewListParams, ReviewListResponse } from '@/types/scan/review'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 사서 검토 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다: http 모드면 Backend를, mock 모드면 Mock 저장소를
// 쓰고, 반환 타입은 실제 API의 data와 같으며, 실패해도 Mock으로 대체하지 않는다.

/** GET /api/scan-sessions/{sessionId}/reviews */
export async function getScanReviews(sessionId: number, params: ReviewListParams = {}): Promise<ReviewListResponse> {
  if (apiMode() === 'http') {
    return request<ReviewListResponse>({ method: 'GET', url: `/api/scan-sessions/${sessionId}/reviews`, params })
  }
  await simulateLatency()
  return getScanStore().getReviews(sessionId, params)
}
