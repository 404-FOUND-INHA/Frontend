import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { ConditionReportCreateRequest, ConditionReportResponse } from '@/types/conditionReport'
import { request } from './client'
import { simulateLatency, type SendCheck } from './scanSessions'
import { withSendCheck } from './sendCheck'

// 도서 오손 기록 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다.

const reportsUrl = (bookId: number) => `/api/books/${bookId}/condition-reports`

/** GET /api/books/{bookId}/condition-reports (최신순, 페이지 없음) */
export async function getConditionReports(bookId: number): Promise<ConditionReportResponse[]> {
  if (apiMode() === 'http') return request<ConditionReportResponse[]>({ method: 'GET', url: reportsUrl(bookId) })
  await simulateLatency()
  return getScanStore().getConditionReports(bookId)
}

/**
 * POST /api/books/{bookId}/condition-reports. 같은 요청을 다시 보내면 기록이 하나 더 생기므로, 결과를 알 수 없으면
 * 다시 보내지 않고 목록으로 확인한다. beforeSend는 http 모드에서만 쓴다.
 */
export async function createConditionReport(
  bookId: number,
  body: ConditionReportCreateRequest,
  beforeSend?: SendCheck,
): Promise<ConditionReportResponse> {
  if (apiMode() === 'http') {
    const url = reportsUrl(bookId)
    return request<ConditionReportResponse>({ method: 'POST', url, data: body, ...withSendCheck(beforeSend) })
  }
  await simulateLatency()
  return getScanStore().createConditionReport(bookId, body)
}
