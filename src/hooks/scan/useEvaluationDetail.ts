import { queryOptions, useQuery } from '@tanstack/react-query'
import { isRejected } from '@/api/outcome'
import { getEvaluationDetail } from '@/api/scanResults'
import { isRequestableId, scanKeys } from './queryKeys'

export const evaluationDetailQueryOptions = (sessionId: number, bookId: number) =>
  queryOptions({
    queryKey: scanKeys.evaluationDetail(sessionId, bookId),
    queryFn: () => getEvaluationDetail(sessionId, bookId),
    enabled: isRequestableId(sessionId) && isRequestableId(bookId),
    // 거절(4xx: 평가 결과 없음 등)은 다시 시도하지 않는다.
    retry: (failureCount, error) => !isRejected(error) && failureCount < 1,
  })

/** 회차의 도서 한 권의 평가 근거. 평가 결과가 없으면 EVAL_006 오류다. */
export function useEvaluationDetail(sessionId: number, bookId: number) {
  return useQuery(evaluationDetailQueryOptions(sessionId, bookId))
}
