import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getEvaluationStatus } from '@/api/evaluationRuns'
import { isActiveRun, isFinishedRun, type EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import { invalidateAfterEvaluationEnd } from './invalidate'
import { isRequestableId, scanKeys } from './queryKeys'

/** 진행 중인 평가를 다시 조회하는 간격 */
export const EVALUATION_POLL_MS = 1000
/** 조회가 실패하는 동안의 간격. 마지막으로 받은 상태는 그대로 보여 준다. */
export const EVALUATION_POLL_ERROR_MS = 5000

export const evaluationStatusQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: scanKeys.evaluationStatus(sessionId),
    queryFn: async () => {
      const status = await getEvaluationStatus(sessionId)
      // 다른 회차의 평가를 이 회차의 것으로 보이지 않는다.
      if (status.sessionId !== sessionId) throw new Error('다른 회차의 가치평가 상태입니다.')
      return status
    },
    enabled: isRequestableId(sessionId),
    // 다른 사서의 재시도나 서버의 진행으로 달라지므로 화면에 들어올 때마다 다시 받는다.
    staleTime: 0,
    // 진행 중일 때만 주기적으로 조회한다. 끝난 상태에 이르거나 화면을 떠나면 멈춘다. 평가는 서버에서 계속된다.
    refetchInterval: (query) =>
      isActiveRun(query.state.data?.status)
        ? query.state.status === 'error'
          ? EVALUATION_POLL_ERROR_MS
          : EVALUATION_POLL_MS
        : false,
  })

/** 진행 중이던 것을 본 회차. 끝난 것을 확인할 때 한 번만 결과 화면을 갱신한다. */
const seenActive = new Set<number>()

/** 테스트용 */
export function resetEvaluationSettleMarks(): void {
  seenActive.clear()
}

/**
 * 회차의 가치평가 상태. 진행 중이면 1초마다 다시 조회하고, 진행 중이던 평가가 끝난 것을 확인하면 평가 결과가 들어가는
 * 조회를 한 번 갱신한다. 같은 끝난 상태를 다시 조회해도 갱신하지 않는다.
 */
export function useEvaluationStatus(sessionId: number) {
  const queryClient = useQueryClient()
  const query = useQuery(evaluationStatusQueryOptions(sessionId))
  const data: EvaluationStatusResponse | undefined = query.data
  const status = data?.status

  useEffect(() => {
    if (data === undefined || data.sessionId !== sessionId) return
    if (isActiveRun(status)) seenActive.add(sessionId)
    else if (isFinishedRun(status) && seenActive.delete(sessionId)) {
      void invalidateAfterEvaluationEnd(queryClient, sessionId).catch(() => {})
    }
  }, [queryClient, sessionId, status, data])

  return query
}
