import { queryOptions, useQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { isRejected, isSessionNotFound } from '@/api/outcome'
import { getScanSession } from '@/api/scanSessions'
import { apiMode } from '@/config/env'
import type { PageResponse, ScanSessionResponse } from '@/types/scan/api'
import { dropFromSessionLists, invalidateAfterResultReceived } from './invalidate'
import { scanKeys } from './queryKeys'

/** Vision 결과를 기다리는 회차의 상세를 다시 확인하는 간격(ms) */
export const SESSION_POLL_INTERVAL = 5_000

/** 네트워크·서버 오류의 자동 재시도 횟수. 앱 공통 기본값과 같다. */
const SESSION_RETRY = 1

/**
 * 다음 자동 조회까지의 간격. http 모드에서 결과 대기(IN_PROGRESS) 중인 회차만 다시 조회한다.
 * Mock은 화면 밖에서 상태가 바뀌지 않아 조회하지 않는다. 요청이 거절되면(4xx: 회차 없음 등) 멈추고,
 * 네트워크 오류와 서버 오류는 회복될 수 있어 계속 확인한다.
 */
export function sessionPollInterval(session: ScanSessionResponse | undefined, error: unknown): number | false {
  if (apiMode() !== 'http' || session?.status !== 'IN_PROGRESS') return false
  if (isRejected(error)) return false
  return SESSION_POLL_INTERVAL
}

/**
 * 캐시가 이 회차를 결과 대기로 알고 있는가. 상세 캐시가 있으면 그 상태만 본다.
 * 상세가 없을 때만 목록을 보며, 무효화된 목록은 지난 값이므로 제외한다. 그러지 않으면 화면에 없어
 * 다시 불러오지 않은 목록 때문에 같은 전환을 조회할 때마다 처리하게 된다.
 */
function cachedAsWaiting(queryClient: QueryClient, id: number): boolean {
  const detail = queryClient.getQueryData<ScanSessionResponse>(scanKeys.session(id))
  if (detail) return detail.status === 'IN_PROGRESS'
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: scanKeys.sessionLists() })
    .some((query) => {
      const list = query.state.data as Partial<InfiniteData<PageResponse<ScanSessionResponse>>> | undefined
      return (
        !query.state.isInvalidated &&
        list?.pages?.some((page) => page.content.some((item) => item.id === id && item.status === 'IN_PROGRESS'))
      )
    })
}

export const scanSessionQueryOptions = (id: number) =>
  queryOptions({
    queryKey: scanKeys.session(id),
    queryFn: async ({ client }): Promise<ScanSessionResponse> => {
      const session = await getScanSession(id).catch((error: unknown) => {
        // 다른 사용자가 삭제한 회차 등: 받아 둔 목록에 있는 회차처럼 남지 않게 한다.
        if (isSessionNotFound(error)) void dropFromSessionLists(client, id).catch(() => {})
        throw error
      })
      // 결과 대기가 끝난 것을 확인하면 대기 중에 받아 둔 목록·분석 등을 갱신한다.
      if (session.status !== 'IN_PROGRESS' && cachedAsWaiting(client, id)) {
        void invalidateAfterResultReceived(client, id).catch(() => {})
      }
      return session
    },
    // 거절(4xx: 삭제된 회차, 권한 없음 등)은 다시 시도하지 않는다. 401의 토큰 재발급은 공통 클라이언트가 먼저 처리한다.
    retry: (failureCount, error) => !isRejected(error) && failureCount < SESSION_RETRY,
    // 확정 전 회차는 다른 사용자가 삭제할 수 있어, 화면을 열 때마다 서버에 다시 확인한다. (받아 둔 값은 바로 보인다)
    refetchOnMount: (query) => (apiMode() === 'http' && query.state.data?.status !== 'COMPLETED' ? 'always' : true),
    // 화면을 벗어나면 구독과 함께 타이머가 없어지고, 백그라운드 탭에서는 조회하지 않는다.
    refetchInterval: (query) => sessionPollInterval(query.state.data, query.state.error),
    refetchIntervalInBackground: false,
  })

/**
 * 라우트 파라미터가 정수가 아니면(NaN 등) 요청하지 않는다.
 * paused면 자동 조회(화면을 열 때의 조회, 주기 조회 포함)를 하지 않고 받아 둔 값만 보여 준다. 이 회차를 삭제하는 중에
 * 조회가 끼어들지 않게 할 때 쓴다. 풀리면 원래대로 조회한다. 직접 요청하는 조회(refetch)는 막지 않는다.
 */
export function scanSessionObserverOptions(id: number, paused = false) {
  return { ...scanSessionQueryOptions(id), enabled: Number.isInteger(id) && !paused }
}

export function useScanSession(id: number, { paused = false }: { paused?: boolean } = {}) {
  return useQuery(scanSessionObserverOptions(id, paused))
}
