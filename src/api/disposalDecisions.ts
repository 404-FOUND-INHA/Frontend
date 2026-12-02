import { apiMode } from '@/config/env'
import { getDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { getMockEvaluationDetail } from '@/mocks/disposal/evaluationDetail'
import { SEED_LIBRARIAN } from '@/mocks/scan/seedReview'
import { getScanStore } from '@/mocks/scan/store'
import type {
  DisposalDecisionListParams,
  DisposalDecisionPage,
  DisposalDecisionRequest,
  DisposalDecisionResponse,
} from '@/types/disposal/decision'
import type { EvaluationDetailResponse } from '@/types/evaluation/detail'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

// 폐기 조치 데이터 접근 계층. http 모드면 Backend를, mock 모드면 Mock 저장소를 쓴다.

/** GET /api/disposal-decisions */
export async function getDisposalDecisions(params: DisposalDecisionListParams = {}): Promise<DisposalDecisionPage> {
  if (apiMode() === 'http') return request({ method: 'GET', url: '/api/disposal-decisions', params })
  await simulateLatency()
  return getDisposalDecisionStore().list(getScanStore().snapshot(), params)
}

/** 한 번에 받는 조치 수(Backend 최대값) */
const FIND_PAGE_SIZE = 100

/**
 * 종합 평가 하나의 현재 조치. 조치가 없으면 null이다.
 * Backend에 평가별 조회가 없어 회차 자료실의 조치 목록(최근 조치 순)을 끝까지 넘기며 찾는다.
 */
export async function findDisposalDecision(evaluationId: number, zone?: string): Promise<DisposalDecisionResponse | null> {
  for (let page = 0; ; page += 1) {
    const result = await getDisposalDecisions({ zone, page, size: FIND_PAGE_SIZE })
    const found = result.content.find((d) => d.evaluationId === evaluationId)
    if (found) return found
    if (page + 1 >= result.totalPages || result.content.length === 0) return null
  }
}

/** Mock의 저장 시각(타임존 없는 지금 시각) */
function localNow(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** PUT /api/evaluations/{evaluationId}/disposal-decision (사서). 다시 저장하면 바뀐다. */
export async function saveDisposalDecision(
  evaluationId: number,
  body: DisposalDecisionRequest,
  /** http 모드에서만 쓴다. */
  beforeSend?: SendCheck,
): Promise<DisposalDecisionResponse> {
  if (apiMode() === 'http') {
    const url = `/api/evaluations/${evaluationId}/disposal-decision`
    return request({ method: 'PUT', url, data: body, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getDisposalDecisionStore().decide(getScanStore().snapshot(), evaluationId, body, SEED_LIBRARIAN.id, localNow())
}

/** GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation: 도서 평가 상세(종합 결과·선정 근거·평가축별 결과) */
export async function getBookEvaluation(sessionId: number, bookId: number): Promise<EvaluationDetailResponse> {
  if (apiMode() === 'http') {
    return request({ method: 'GET', url: `/api/scan-sessions/${sessionId}/books/${bookId}/evaluation` })
  }
  await simulateLatency()
  return getMockEvaluationDetail(getScanStore().snapshot(), sessionId, bookId)
}
