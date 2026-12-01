import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { ReviewListParams, ReviewListResponse, ReviewRequest, ReviewResult } from '@/types/scan/review'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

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

const reviewUrl = (sessionId: number, observationId: number) =>
  `/api/scan-sessions/${sessionId}/observations/${observationId}/review`

/** PUT .../observations/{observationId}/review (사서 전용). 이미 검토한 관측이면 덮어쓴다. beforeSend는 http 모드에서만 쓴다. */
export async function saveScanReview(
  sessionId: number,
  observationId: number,
  body: ReviewRequest,
  beforeSend?: SendCheck,
): Promise<ReviewResult> {
  if (apiMode() === 'http') {
    const url = reviewUrl(sessionId, observationId)
    return request<ReviewResult>({ method: 'PUT', url, data: body, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getScanStore().saveReview(sessionId, observationId, body)
}

/** DELETE .../observations/{observationId}/review (사서 전용). 미검토 상태로 되돌린다. 성공 응답에는 data가 없다. */
export async function deleteScanReview(sessionId: number, observationId: number, beforeSend?: SendCheck): Promise<void> {
  if (apiMode() === 'http') {
    const url = reviewUrl(sessionId, observationId)
    return request<void>({ method: 'DELETE', url, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  getScanStore().deleteReview(sessionId, observationId)
}
