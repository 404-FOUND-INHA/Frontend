import { queryOptions, useQueries, useQuery } from '@tanstack/react-query'
import { getDisposalCandidates, getMissingCandidates } from '@/api/scanResults'
import { getScanSessions } from '@/api/scanSessions'
import { fetchAllPages, MAX_PAGE_SIZE } from '@/hooks/scan/fetchAllPages'
import { isRequestableId, scanKeys } from '@/hooks/scan/queryKeys'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'

// 홈 화면 전용 조회. 키는 기존 장서점검 키의 접두사 아래에 두어, 회차 생성·확정 때 기존 무효화 규칙이 그대로 적용된다.
// - 진행 중 회차: 회차 목록 접두사(scanKeys.sessionLists)
// - 소재불명 후보 수: 회차의 소재불명 후보 접두사(scanKeys.sessionMissingCandidates)
// - 폐기 검토 후보 수: 폐기 검토 후보 접두사(scanKeys.allDisposalCandidates)

export const homeKeys = {
  openSessions: () => [...scanKeys.sessionLists(), 'open'] as const,
  missingCount: (sessionId: number) => [...scanKeys.sessionMissingCandidates(sessionId), { view: 'count' }] as const,
  disposalSummary: (sessionId: number) => [...scanKeys.allDisposalCandidates(), sessionId, { view: 'summary' }] as const,
}

/** 진행 중(IN_PROGRESS·REVIEW) 회차 전체. 자료실마다 최대 1개라 양이 적다. */
export const openSessionsQueryOptions = () =>
  queryOptions({
    queryKey: homeKeys.openSessions(),
    queryFn: async () =>
      (await fetchAllPages((page) => getScanSessions({ status: ['IN_PROGRESS', 'REVIEW'], page, size: MAX_PAGE_SIZE })))
        .content,
  })

export function useOpenSessions() {
  return useQuery(openSessionsQueryOptions())
}

/** 회차의 소재불명 후보 수. 목록은 필요 없으므로 한 건만 받아 전체 건수를 읽는다. */
export const missingCountQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: homeKeys.missingCount(sessionId),
    queryFn: async () => (await getMissingCandidates(sessionId, { size: 1 })).totalElements,
    enabled: isRequestableId(sessionId),
  })

/** 회차의 폐기 검토 후보 수(종합 평가 현황). 평가 결과가 없으면 0이다. */
export const disposalCountQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: homeKeys.disposalSummary(sessionId),
    queryFn: async () => (await getDisposalCandidates(sessionId, { size: 1 })).summary.disposalReview,
    enabled: isRequestableId(sessionId),
  })

/**
 * 회차의 상태별 권수에 필요한 조회 세 가지(자동 분석, 소재불명 후보 수, 폐기 검토 후보 수).
 * 후보 수는 확정한 회차만 조회한다(확정 전에는 산출되지 않는다). 조회하지 않을 회차는 NaN을 넘긴다.
 */
export function useSessionStatusQueries(sessionIds: readonly number[], finalized: readonly boolean[]) {
  const analyses = useQueries({ queries: sessionIds.map((id) => scanAnalysisQueryOptions(id)) })
  const missing = useQueries({
    queries: sessionIds.map((id, i) => missingCountQueryOptions(finalized[i] ? id : Number.NaN)),
  })
  const disposal = useQueries({
    queries: sessionIds.map((id, i) => disposalCountQueryOptions(finalized[i] ? id : Number.NaN)),
  })
  return { analyses, missing, disposal }
}
