import type { Query, QueryClient } from '@tanstack/react-query'
import type { ScanSessionResponse } from '@/types/scan/api'
import { COMPLETED_SESSION_STATUSES, homeKeys, OPEN_SESSION_STATUSES } from './homeQueries'

// 장서점검 화면에서 회차를 바꾼 뒤의 홈 갱신. 생성·삭제가 바꾸는 홈 조회는 진행 중 회차 목록뿐이라
// 확정 회차 목록, 자료실, 회차별 건수는 건드리지 않는다.

const openSessions = () => ({ queryKey: homeKeys.sessions(OPEN_SESSION_STATUSES), exact: true })
const hasNoData = (query: Query) => query.state.data === undefined

export const homeCompletedSessionsTarget = () => ({
  queryKey: homeKeys.sessions(COMPLETED_SESSION_STATUSES),
  exact: true,
})

/** 회차의 상태가 바뀌면 달라지는 홈 조회: 진행 중 목록과 확정 목록 */
export const homeSessionListTargets = () => [openSessions(), homeCompletedSessionsTarget()]

/**
 * 진행 중 회차 목록을 다시 불러오게 한다. 결과를 알 수 없는 요청 뒤에도 쓰며, 성공·실패를 가정해 내용을 바꾸지 않는다.
 * 화면에 없는 목록은 지운다. 무효화만 하면 홈에 돌아왔을 때 재조회가 끝나기 전까지(실패하면 계속) 변경 전 목록이
 * 보이기 때문이다. 지운 조회의 늦은 응답은 TanStack Query가 무시한다.
 * 화면에 있는 목록은 진행 중인 조회를 취소하고 새로 조회한다. 데이터가 없는 첫 조회는 invalidateQueries가
 * 재사용하므로 직접 취소한다.
 */
export function refreshOpenSessions(queryClient: QueryClient): Promise<void> {
  const target = openSessions()
  queryClient.removeQueries({ ...target, type: 'inactive' })
  void queryClient.cancelQueries({ ...target, type: 'active', predicate: hasNoData }, { silent: true })
  return queryClient.invalidateQueries(target)
}

/**
 * 서버에 없다고 확인한 회차를 목록에서 뺀다. 재조회에 실패해도 없어진 회차의 바로가기가 남지 않는다.
 * 확인 전에 시작한 조회의 응답이 되돌리지 않게 먼저 취소한다. 다시 불러오는 것은 refreshOpenSessions가 한다.
 */
export async function dropFromOpenSessions(queryClient: QueryClient, sessionId: number): Promise<void> {
  const target = openSessions()
  await queryClient.cancelQueries(target)
  queryClient.setQueryData<ScanSessionResponse[]>(target.queryKey, (sessions) =>
    sessions?.filter((session) => session.id !== sessionId),
  )
}
