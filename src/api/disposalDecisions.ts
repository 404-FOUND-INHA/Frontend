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
import type { ShelfStatusResponse } from '@/types/scan/shelfStatus'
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

export async function getShelfStatus(sessionId: number, signal?: AbortSignal): Promise<ShelfStatusResponse> {
  if (apiMode() === 'http') {
    const data = await request<ShelfStatusResponse>({
      method: 'GET', url: `/api/scan-sessions/${sessionId}/shelf-status`, signal,
    })
    if (data.sessionId !== sessionId) throw new Error('다른 회차의 서가 상태입니다.')
    return data
  }
  await simulateLatency()
  const store = getScanStore()
  const snapshot = store.snapshot()
  const byEvaluation = getDisposalDecisionStore().byEvaluation(snapshot)
  const decisions = snapshot.evaluations.flatMap((e) => {
    const decision = byEvaluation.get(e.id)
    return e.sessionId === sessionId && decision ? [{ bookId: e.bookId, decision }] : []
  })
  const shelves: ShelfStatusResponse['shelves'] = {}
  for (const o of snapshot.observations) {
    if (o.sessionId !== sessionId) continue
    const group = shelves[o.shelfId] ??= { normalBookIds: [], exceptions: [] }
    if (o.analysisStatus === 'NORMAL') group.normalBookIds.push(o.bookId)
    else group.exceptions.push({ observationId: o.id, bookId: o.bookId, analysisStatus: o.analysisStatus })
  }
  return { sessionId, decisions, shelves }
}

/** 단일 평가의 조치와 메모를 조회한다. 저장 전 재확인에도 캐시를 사용하지 않는다. */
export async function findDisposalDecision(evaluationId: number, zone?: string): Promise<DisposalDecisionResponse | null> {
  if (apiMode() === 'http') {
    const { decision } = await request<{ decision: DisposalDecisionResponse | null }>({
      method: 'GET', url: `/api/evaluations/${evaluationId}/disposal-decision`,
    })
    if (decision !== null && decision.evaluationId !== evaluationId) throw new Error('다른 평가의 조치입니다.')
    return decision
  }
  for (let page = 0; ; page += 1) {
    const result = await getDisposalDecisions({ zone, page, size: 100 })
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
