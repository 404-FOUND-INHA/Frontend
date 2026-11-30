import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { ObservationDetailResponse, ScanAnalysisResponse, ShelfObservationsResponse } from '@/types/scan/analysis'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 자동 분석 결과 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다: http 모드면 Backend를, mock 모드면 Mock
// 저장소를 쓰고, 반환 타입은 실제 API의 data와 같으며, 실패해도 Mock으로 대체하지 않는다.
// 건수 등 모든 값은 응답을 그대로 쓰고 여기서 다시 계산하지 않는다.

/** GET /api/scan-sessions/{sessionId}/analysis */
export async function getScanAnalysis(sessionId: number): Promise<ScanAnalysisResponse> {
  if (apiMode() === 'http') {
    return request<ScanAnalysisResponse>({ method: 'GET', url: `/api/scan-sessions/${sessionId}/analysis` })
  }
  await simulateLatency()
  return getScanStore().getAnalysis(sessionId)
}

/** GET /api/scan-sessions/{sessionId}/shelves/{shelfId}/observations */
export async function getShelfObservations(sessionId: number, shelfId: number): Promise<ShelfObservationsResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/shelves/${shelfId}/observations`
    return request<ShelfObservationsResponse>({ method: 'GET', url })
  }
  await simulateLatency()
  return getScanStore().getShelfObservations(sessionId, shelfId)
}

/** GET /api/scan-sessions/{sessionId}/observations/{observationId} */
export async function getObservationDetail(sessionId: number, observationId: number): Promise<ObservationDetailResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/observations/${observationId}`
    return request<ObservationDetailResponse>({ method: 'GET', url })
  }
  await simulateLatency()
  return getScanStore().getObservation(sessionId, observationId)
}
