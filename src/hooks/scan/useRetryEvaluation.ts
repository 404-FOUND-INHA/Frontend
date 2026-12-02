import { mutationOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { retryEvaluation } from '@/api/evaluationRuns'
import { recheckPermissionIfForbidden, runChangeOnce } from './changeOnce'
import { invalidateAfterEvaluationRetryError } from './invalidate'
import { assertAuthSession, assertCanChangeScan, changeNetworkMode, sendCheckFor } from './mutationGuard'
import { scanKeys } from './queryKeys'
import { useAuthSessionKey } from './authSession'

export interface RetryEvaluationSubmission {
  /** 버튼을 누른 화면의 로그인. mock 모드처럼 로그인 정보가 없으면 null */
  formSession: string | null
}

/**
 * 가치평가 재시도(사서). 실패하거나 응답을 받지 못해도 자동으로 다시 보내지 않고 평가 상태만 다시 조회한다.
 * 성공 응답의 상태를 바로 캐시에 넣어 진행 상태 조회가 이어서 시작된다.
 */
export const retryEvaluationMutationOptions = (queryClient: QueryClient, sessionId: number) =>
  mutationOptions({
    mutationKey: scanKeys.evaluationRetry(sessionId),
    mutationFn: async ({ formSession }: RetryEvaluationSubmission) => {
      assertAuthSession(formSession)
      assertCanChangeScan(queryClient)
      return retryEvaluation(sessionId, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    onSuccess: async (status) => {
      const key = scanKeys.evaluationStatus(sessionId)
      await queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData(key, status)
      // 폐기 조치와 평가는 서로 이어지므로, 시작한 평가가 끝나기 전에는 보이던 결과를 새로 받지 않는다.
    },
    onError: (error) => {
      recheckPermissionIfForbidden(queryClient, error)
      return invalidateAfterEvaluationRetryError(queryClient, sessionId, error).catch(() => {})
    },
  })

export function useRetryEvaluation(sessionId: number) {
  const queryClient = useQueryClient()
  const formSession = useAuthSessionKey()
  const mutation = useMutation(retryEvaluationMutationOptions(queryClient, sessionId))
  return {
    isPending: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error,
    reset: mutation.reset,
    /** 같은 회차의 재시도가 진행 중이면 보내지 않는다. */
    run: () => runChangeOnce(queryClient, scanKeys.evaluationRetry(sessionId), () => mutation.mutate({ formSession })),
  }
}
