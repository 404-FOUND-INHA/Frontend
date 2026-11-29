import { queryOptions, useQuery } from '@tanstack/react-query'
import { getDisposalDecisions } from '@/api/disposalDecisions'
import type { DisposalDecisionListParams } from '@/types/disposal/decision'

/** 생략한 조건을 기본값으로 채워 같은 요청이 같은 캐시를 쓴다. */
export function normalizeDecisionParams({ decision, zone, page = 0, size = 20 }: DisposalDecisionListParams = {}) {
  return { decision, zone: zone?.trim() || undefined, page, size }
}

export const disposalKeys = {
  /** 모든 조건의 조치 조회 (무효화용). 조치를 저장하는 기능이 생기면 이 접두사를 무효화한다. */
  allDecisions: () => ['disposal', 'decisions'] as const,
  decisions: (params?: DisposalDecisionListParams) => ['disposal', 'decisions', normalizeDecisionParams(params)] as const,
}

export const disposalDecisionsQueryOptions = (params?: DisposalDecisionListParams) => {
  const queryKey = disposalKeys.decisions(params)
  return queryOptions({
    queryKey,
    queryFn: ({ queryKey: [, , filter] }) => getDisposalDecisions(filter),
  })
}

/** 폐기 조치 기록 한 페이지(최근 조치 순) */
export function useDisposalDecisions(params?: DisposalDecisionListParams, options: { staleTime?: number } = {}) {
  return useQuery({ ...disposalDecisionsQueryOptions(params), ...options })
}
