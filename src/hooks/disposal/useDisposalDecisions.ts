import { queryOptions, useQuery } from '@tanstack/react-query'
import { getDisposalDecisions, getShelfStatus } from '@/api/disposalDecisions'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { uniqueBy } from '@/hooks/scan/uniqueBy'
import { MAX_PAGE_SIZE, fetchAllPages } from '@/hooks/scan/fetchAllPages'
import type { DisposalDecision, DisposalDecisionListParams } from '@/types/disposal/decision'

/** 생략한 조건을 기본값으로 채워 같은 요청이 같은 캐시를 쓴다. */
export function normalizeDecisionParams({ decision, zone, page = 0, size = 20 }: DisposalDecisionListParams = {}) {
  return { decision, zone: zone?.trim() || undefined, page, size }
}

export const disposalKeys = {
  /** 모든 조건의 조치 조회 (무효화용). 조치를 저장하는 기능이 생기면 이 접두사를 무효화한다. */
  allDecisions: () => ['disposal', 'decisions'] as const,
  shelfStatus: (sessionId: number) => ['disposal', 'decisions', 'shelfStatus', sessionId] as const,
  /** 종합 평가 하나의 현재 조치. 조치 목록의 접두사 아래에 두어 조치 목록과 함께 무효화된다. */
  decisionOf: (evaluationId: number) => ['disposal', 'decisions', 'of', evaluationId] as const,
  /** 모든 회차의 도서 평가 상세를 가리키는 접두사 (무효화용) */
  allEvaluations: () => ['disposal', 'evaluation'] as const,
  sessionEvaluations: (sessionId: number) => ['disposal', 'evaluation', sessionId] as const,
  /** 회차의 도서 하나의 평가 상세 */
  bookEvaluation: (sessionId: number, bookId: number) => ['disposal', 'evaluation', sessionId, bookId] as const,
  saveDecision: () => ['disposal', 'saveDecision'] as const,
  /** 조건에 맞는 조치 전부. 조치 목록의 접두사 아래에 두어 저장하면 함께 다시 조회한다. */
  allOf: (decision: DisposalDecision | undefined, zone?: string) =>
    ['disposal', 'decisions', 'all', { decision, zone: zone?.trim() || undefined }] as const,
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

export const shelfStatusQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: disposalKeys.shelfStatus(sessionId),
    queryFn: ({ signal }) => getShelfStatus(sessionId, signal),
    enabled: isRequestableId(sessionId),
  })

export const allDisposalDecisionsQueryOptions = (decision?: DisposalDecision, zone?: string) =>
  queryOptions({
    queryKey: disposalKeys.allOf(decision, zone),
    queryFn: async ({ queryKey: [, , , filter] }) => {
      const { content, totalElements } = await fetchAllPages((page) =>
        getDisposalDecisions({ ...filter, page, size: MAX_PAGE_SIZE }),
      )
      // 페이지를 받는 사이 조치가 추가되면 페이지 경계가 밀려 같은 조치가 두 번 올 수 있다.
      return { total: totalElements, items: uniqueBy(content, (item) => item.decisionId) }
    },
  })

/**
 * 조건에 맞는 조치 전부(최근 조치 순). Backend 목록에 검색 조건이 없어 화면에서 거르기 위해 모두 받는다.
 * zone을 생략하면 모든 자료실이다.
 */
export function useAllDisposalDecisions(decision?: DisposalDecision, zone?: string) {
  return useQuery(allDisposalDecisionsQueryOptions(decision, zone))
}
