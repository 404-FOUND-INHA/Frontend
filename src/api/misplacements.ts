import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { MisplacementDecision, MisplacementDecisionRequest } from '@/types/scan/misplacement'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

// 오배치 조치 데이터 접근 계층. scanReviews.ts와 같은 규칙을 따른다: 실패해도 Mock으로 대체하지 않는다.

const decisionUrl = (sessionId: number, observationId: number) =>
  `/api/scan-sessions/${sessionId}/observations/${observationId}/misplacement-decision`

/** GET /api/scan-sessions/{sessionId}/misplacement-decisions. 무효 기록을 포함해 페이지 없이 전체를 돌려준다. */
export async function getMisplacementDecisions(sessionId: number, shelfId?: number): Promise<MisplacementDecision[]> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/misplacement-decisions`
    return request<MisplacementDecision[]>({ method: 'GET', url, params: { shelfId } })
  }
  await simulateLatency()
  return getScanStore().getMisplacementDecisions(sessionId, shelfId)
}

/** GET .../observations/{observationId}/misplacement-decision. 조치하지 않았으면 null */
export async function getMisplacementDecision(
  sessionId: number,
  observationId: number,
): Promise<MisplacementDecision | null> {
  if (apiMode() === 'http') {
    const url = decisionUrl(sessionId, observationId)
    return (await request<MisplacementDecision | null>({ method: 'GET', url })) ?? null
  }
  await simulateLatency()
  return getScanStore().getMisplacementDecision(sessionId, observationId)
}

/** PUT .../observations/{observationId}/misplacement-decision (사서 전용, REVIEW 회차). beforeSend는 http에서만 쓴다. */
export async function saveMisplacementDecision(
  sessionId: number,
  observationId: number,
  body: MisplacementDecisionRequest,
  beforeSend?: SendCheck,
): Promise<MisplacementDecision> {
  if (apiMode() === 'http') {
    const url = decisionUrl(sessionId, observationId)
    return request<MisplacementDecision>({ method: 'PUT', url, data: body, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getScanStore().saveMisplacementDecision(sessionId, observationId, body)
}
