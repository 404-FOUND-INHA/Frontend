import { getDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { getScanStore } from '@/mocks/scan/store'
import type { DisposalDecisionListParams, DisposalDecisionPage } from '@/types/disposal/decision'
import { simulateLatency } from './scanSessions'

// 폐기 조치 데이터 접근 계층. scanSessions.ts와 같은 규칙을 따른다. Backend에 아직 없는 Mock 계약이다.

/** GET /api/disposal-decisions */
export async function getDisposalDecisions(params: DisposalDecisionListParams = {}): Promise<DisposalDecisionPage> {
  await simulateLatency()
  return getDisposalDecisionStore().list(getScanStore().snapshot(), params)
}
