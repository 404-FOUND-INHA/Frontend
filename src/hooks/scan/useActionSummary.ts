import { queryOptions, useQuery } from '@tanstack/react-query'
import { getActionSummary } from '@/api/scanSessions'
import { isRequestableId, scanKeys } from './queryKeys'

export const actionSummaryQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: scanKeys.actionSummary(sessionId),
    queryFn: () => getActionSummary(sessionId),
    enabled: isRequestableId(sessionId),
    // 다른 사서의 조치로 달라질 수 있고 확정 버튼의 근거라, 화면에 들어올 때마다 다시 받는다.
    staleTime: 0,
  })

/** 1차 사서 조치 현황. 검토·오배치 조치를 저장하거나 회차를 확정하면 갱신한다. */
export function useActionSummary(sessionId: number) {
  return useQuery(actionSummaryQueryOptions(sessionId))
}
