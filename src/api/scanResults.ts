import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { PageResponse } from '@/types/scan/api'
import type {
  DisposalCandidateListParams,
  EvaluationDetailResponse,
  EvaluationListResponse,
  ShelfCandidatesResponse,
} from '@/types/scan/evaluation'
import type {
  MissingCandidateListParams,
  MissingCandidateResponse,
  MissingCandidateReviewRequest,
} from '@/types/scan/missingCandidate'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

// 최종 점검 결과(소재불명 후보와 확인 저장, 폐기 검토 후보, 평가 근거 상세) 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다: http 모드면
// Backend를, mock 모드면 Mock 저장소를 쓰고, 반환 타입은 실제 API의 data와 같으며, 실패해도 Mock으로 대체하지 않는다.

/** GET /api/scan-sessions/{sessionId}/missing-candidates */
export async function getMissingCandidates(
  sessionId: number,
  params: MissingCandidateListParams = {},
): Promise<PageResponse<MissingCandidateResponse>> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/missing-candidates`
    return request<PageResponse<MissingCandidateResponse>>({ method: 'GET', url, params })
  }
  await simulateLatency()
  return getScanStore().getMissingCandidates(sessionId, params)
}

/** GET /api/scan-sessions/{sessionId}/disposal-candidates */
export async function getDisposalCandidates(
  sessionId: number,
  params: DisposalCandidateListParams = {},
): Promise<EvaluationListResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/disposal-candidates`
    return request<EvaluationListResponse>({ method: 'GET', url, params })
  }
  await simulateLatency()
  return getScanStore().getDisposalCandidates(sessionId, params)
}

/** GET /api/scan-sessions/{sessionId}/disposal-candidates/by-shelf (화면에서 쓰지 않는 shelfId 파라미터는 두지 않았다) */
export async function getDisposalCandidatesByShelf(sessionId: number): Promise<ShelfCandidatesResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/disposal-candidates/by-shelf`
    return request<ShelfCandidatesResponse>({ method: 'GET', url })
  }
  await simulateLatency()
  return getScanStore().getDisposalCandidatesByShelf(sessionId)
}

/** GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation */
export async function getEvaluationDetail(sessionId: number, bookId: number): Promise<EvaluationDetailResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/books/${bookId}/evaluation`
    return request<EvaluationDetailResponse>({ method: 'GET', url })
  }
  await simulateLatency()
  return getScanStore().getEvaluationDetail(sessionId, bookId)
}

/** PUT /api/missing-candidates/{candidateId}/review. beforeSend는 http 모드에서만 쓴다. */
export async function recordMissingCandidate(
  candidateId: number,
  body: MissingCandidateReviewRequest,
  beforeSend?: SendCheck,
): Promise<MissingCandidateResponse> {
  if (apiMode() === 'http') {
    const url = `/api/missing-candidates/${candidateId}/review`
    return request<MissingCandidateResponse>({ method: 'PUT', url, data: body, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getScanStore().recordMissingCandidate(candidateId, body)
}
