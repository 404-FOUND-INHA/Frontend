import { apiMode } from '@/config/env'
import { getDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { getScanStore } from '@/mocks/scan/store'
import type { DisposalDecisionListParams, DisposalDecisionPage } from '@/types/disposal/decision'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 폐기 조치 데이터 접근 계층. http 모드면 Backend를, mock 모드면 Mock 저장소를 쓴다.

/** GET /api/disposal-decisions */
export async function getDisposalDecisions(params: DisposalDecisionListParams = {}): Promise<DisposalDecisionPage> {
  if (apiMode() === 'http') return request({ method: 'GET', url: '/api/disposal-decisions', params })
  await simulateLatency()
  return getDisposalDecisionStore().list(getScanStore().snapshot(), params)
}
