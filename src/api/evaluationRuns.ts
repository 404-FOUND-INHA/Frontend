import { apiMode } from '@/config/env'
import { getDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { getScanStore } from '@/mocks/scan/store'
import type { EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

// 회차 가치평가의 상태 조회와 재시도. 평가는 회차 확정 뒤 Backend가 자동으로 시작하므로 시작 API는 없다.
// http 모드에서는 Mock의 진행 상태를 쓰지 않는다.

/** GET /api/scan-sessions/{sessionId}/evaluation-status (로그인 사용자). 조회만 한다. */
export async function getEvaluationStatus(sessionId: number): Promise<EvaluationStatusResponse> {
  if (apiMode() === 'http') {
    return request<EvaluationStatusResponse>({ method: 'GET', url: `/api/scan-sessions/${sessionId}/evaluation-status` })
  }
  await simulateLatency()
  return getScanStore().getEvaluationStatus(sessionId)
}

/**
 * POST /api/scan-sessions/{sessionId}/evaluations/retry (사서 전용, body 없음, 202).
 * 실패·일부 실패한 평가를 다시 실행하거나 자동 평가 이전에 확정한 회차를 처음 평가한다. 응답은 평가 상태다.
 */
export async function retryEvaluation(sessionId: number, beforeSend?: SendCheck): Promise<EvaluationStatusResponse> {
  if (apiMode() === 'http') {
    const url = `/api/scan-sessions/${sessionId}/evaluations/retry`
    return request<EvaluationStatusResponse>({ method: 'POST', url, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getScanStore().retryEvaluation(sessionId, getDisposalDecisionStore().hasDecisionFor(sessionId))
}
