import { notifyManager, queryOptions, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'
import {
  getHomeAnalysis,
  getHomeDisposalCount,
  getHomeMissingCount,
  getHomeRooms,
  getHomeSessions,
} from '@/api/home'
import { fetchAllPages, MAX_PAGE_SIZE } from '@/hooks/scan/fetchAllPages'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import type { ScanSessionStatus } from '@/types/scan/api'

// 홈 화면 전용 조회. 장서점검 화면과 조회 범위·응답 모양이 달라 캐시가 섞이지 않게 키를 'home' 아래에 둔다.
// 다른 화면에서 회차를 만들거나 확정해도 홈에 돌아오면 다시 불러오도록 staleTime을 0으로 둔다.
// 회차를 생성·삭제하거나 회차의 상태가 바뀌면 장서점검 쪽 갱신이 홈의 회차 목록을 함께 갱신한다. (invalidate.ts)

export const homeKeys = {
  all: () => ['home'] as const,
  rooms: () => ['home', 'rooms'] as const,
  sessions: (status: ScanSessionStatus[]) => ['home', 'sessions', status] as const,
  analysis: (sessionId: number) => ['home', 'analysis', sessionId] as const,
  missingCount: (sessionId: number) => ['home', 'missingCount', sessionId] as const,
  disposalCount: (sessionId: number) => ['home', 'disposalCount', sessionId] as const,
}

const FRESH = { staleTime: 0 } as const

/** 진행 중으로 보는 회차 상태. 조회와 생성·삭제 뒤의 갱신이 같은 키를 쓴다. */
export const OPEN_SESSION_STATUSES: ScanSessionStatus[] = ['IN_PROGRESS', 'REVIEW']
export const COMPLETED_SESSION_STATUSES: ScanSessionStatus[] = ['COMPLETED']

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
  return useQuery(homeSessionsQueryOptions(COMPLETED_SESSION_STATUSES))
}

/** 진행 중(IN_PROGRESS·REVIEW) 회차 전체. 자료실마다 최대 1개라 양이 적다. */
export function useOpenSessions() {
  return useQuery(homeSessionsQueryOptions(OPEN_SESSION_STATUSES))
}

/**
 * 회차 목록이 최신으로 확인되지 않았는가: 회차를 바꾼 뒤 아직 새로 받지 못했거나 마지막 조회가 실패했다.
 * 화면을 다시 열어 새로 받는 중인 것만으로는 true가 아니다.
 * 조회 결과에는 이 값(isInvalidated)이 없어 캐시를 구독해 읽는다.
 */
export function useSessionListInvalidated(status: ScanSessionStatus[]): boolean {
  const queryClient = useQueryClient()
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    [queryClient],
  )
  const read = () => queryClient.getQueryState(homeKeys.sessions(status))?.isInvalidated ?? false
  return useSyncExternalStore(subscribe, read, read)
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
