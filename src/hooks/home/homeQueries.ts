import { queryOptions, useQueries, useQuery } from '@tanstack/react-query'
import {
  getHomeAnalysis,
  getHomeDisposalCount,
  getHomeMissingCount,
  getHomeReviewSummary,
  getHomeRooms,
  getHomeSessions,
} from '@/api/home'
import { fetchAllPages, MAX_PAGE_SIZE } from '@/hooks/scan/fetchAllPages'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import type { ScanSessionStatus } from '@/types/scan/api'

// 홈 화면 전용 조회. 홈만 실제 Backend에 연결되므로(http 모드) Mock을 쓰는 장서점검 화면과 캐시가 섞이지 않게
// 키를 'home' 아래에 둔다. 다른 화면에서 회차를 만들거나 확정해도 홈에 돌아오면 다시 불러오도록 staleTime을 0으로 둔다.

export const homeKeys = {
  all: () => ['home'] as const,
  rooms: () => ['home', 'rooms'] as const,
  sessions: (status: ScanSessionStatus[]) => ['home', 'sessions', status] as const,
  analysis: (sessionId: number) => ['home', 'analysis', sessionId] as const,
  reviewSummary: (sessionId: number) => ['home', 'reviewSummary', sessionId] as const,
  missingCount: (sessionId: number) => ['home', 'missingCount', sessionId] as const,
  disposalCount: (sessionId: number) => ['home', 'disposalCount', sessionId] as const,
}

const FRESH = { staleTime: 0 } as const

export function useHomeRooms() {
  return useQuery({ queryKey: homeKeys.rooms(), queryFn: getHomeRooms, ...FRESH })
}

/** 해당 상태의 회차 전체(모든 페이지). 자료실·확정일 필터가 API에 없어 화면에서 고른다. */
export const homeSessionsQueryOptions = (status: ScanSessionStatus[]) =>
  queryOptions({
    queryKey: homeKeys.sessions(status),
    queryFn: async () => (await fetchAllPages((page) => getHomeSessions({ status, page, size: MAX_PAGE_SIZE }))).content,
    ...FRESH,
  })

/** 확정한 회차 전체 */
export function useCompletedSessions() {
  return useQuery(homeSessionsQueryOptions(['COMPLETED']))
}

/** 진행 중(IN_PROGRESS·REVIEW) 회차 전체. 자료실마다 최대 1개라 양이 적다. */
export function useOpenSessions() {
  return useQuery(homeSessionsQueryOptions(['IN_PROGRESS', 'REVIEW']))
}

/** 검토 중 회차의 미처리 건수 등. 검토 중이 아니면 NaN을 넘겨 조회하지 않는다. */
export function useReviewSummary(sessionId: number) {
  return useQuery({
    queryKey: homeKeys.reviewSummary(sessionId),
    queryFn: () => getHomeReviewSummary(sessionId),
    enabled: isRequestableId(sessionId),
    ...FRESH,
  })
}

export const analysisQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: homeKeys.analysis(sessionId),
    queryFn: () => getHomeAnalysis(sessionId),
    enabled: isRequestableId(sessionId),
    ...FRESH,
  })

/** 회차의 소재불명 후보 수. 조회하지 않을 회차는 NaN을 넘긴다. */
export const missingCountQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: homeKeys.missingCount(sessionId),
    queryFn: () => getHomeMissingCount(sessionId),
    enabled: isRequestableId(sessionId),
    ...FRESH,
  })

/** 회차의 폐기 검토 후보 수(종합 평가 현황). 평가 결과가 없으면 0이다. 조회하지 않을 회차는 NaN을 넘긴다. */
export const disposalCountQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: homeKeys.disposalCount(sessionId),
    queryFn: () => getHomeDisposalCount(sessionId),
    enabled: isRequestableId(sessionId),
    ...FRESH,
  })

/**
 * 회차의 상태별 권수에 필요한 조회 세 가지(자동 분석, 소재불명 후보 수, 폐기 검토 후보 수).
 * 후보 수는 확정한 회차만 조회한다(확정 전에는 산출되지 않는다).
 */
export function useSessionStatusQueries(sessionIds: readonly number[], finalized: readonly boolean[]) {
  const analyses = useQueries({ queries: sessionIds.map((id) => analysisQueryOptions(id)) })
  const missing = useQueries({
    queries: sessionIds.map((id, i) => missingCountQueryOptions(finalized[i] ? id : Number.NaN)),
  })
  const disposal = useQueries({
    queries: sessionIds.map((id, i) => disposalCountQueryOptions(finalized[i] ? id : Number.NaN)),
  })
  return { analyses, missing, disposal }
}
