import { mutationOptions, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { findDisposalDecision, getBookEvaluation, saveDisposalDecision } from '@/api/disposalDecisions'
import { isRejected } from '@/api/outcome'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import type { DisposalDecisionRequest } from '@/types/disposal/decision'
import { disposalKeys } from './useDisposalDecisions'

// 서가 상세의 폐기 검토 후보 조치: 평가 상세(점수·선정 근거·조치에 쓸 평가 ID)와 현재 조치, 조치 저장.

export const bookEvaluationQueryOptions = (sessionId: number, bookId: number) =>
  queryOptions({
    queryKey: disposalKeys.bookEvaluation(sessionId, bookId),
    queryFn: () => getBookEvaluation(sessionId, bookId),
    // 거절(4xx: 평가 결과 없음 등)은 다시 시도하지 않는다.
    retry: (failureCount, error) => !isRejected(error) && failureCount < 1,
  })

/** 회차에서 도서 하나의 평가 상세. 회차나 도서가 없으면(NaN) 조회하지 않는다. */
export function useBookEvaluation(sessionId: number, bookId: number) {
  return useQuery({
    ...bookEvaluationQueryOptions(sessionId, bookId),
    enabled: isRequestableId(sessionId) && isRequestableId(bookId),
  })
}

export const disposalDecisionOfQueryOptions = (evaluationId: number, zone?: string) =>
  queryOptions({
    queryKey: disposalKeys.decisionOf(evaluationId),
    queryFn: () => findDisposalDecision(evaluationId, zone),
  })

/** 종합 평가 하나의 현재 조치(없으면 null). 평가 ID를 모르면(NaN) 조회하지 않는다. */
export function useDisposalDecisionOf(evaluationId: number, zone?: string) {
  return useQuery({
    ...disposalDecisionOfQueryOptions(evaluationId, zone),
    enabled: Number.isFinite(evaluationId),
  })
}

export const saveDisposalDecisionMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: disposalKeys.saveDecision(),
    mutationFn: ({ evaluationId, request }: { evaluationId: number; request: DisposalDecisionRequest }) =>
      saveDisposalDecision(evaluationId, request),
    // 응답이 곧 현재 조치이므로 이 평가의 조치는 바로 바꾸고, 조치 목록(홈의 폐기 확정 도서 등)은 다시 조회한다.
    onSuccess: async (response) => {
      const key = disposalKeys.decisionOf(response.evaluationId)
      await queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData(key, response)
      void queryClient.invalidateQueries({
        queryKey: disposalKeys.allDecisions(),
        predicate: (query) => query.queryKey[2] !== 'of',
      })
      void queryClient.invalidateQueries({ queryKey: ['home'] })
    },
  })

/** 폐기 검토 후보의 조치 저장(사서). 중복 요청을 막는 화면 제어는 호출하는 쪽이 맡는다. */
export function useSaveDisposalDecision() {
  const queryClient = useQueryClient()
  return useMutation(saveDisposalDecisionMutationOptions(queryClient))
}
