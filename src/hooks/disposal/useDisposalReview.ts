import { mutationOptions, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ApiError, ERROR_CODE, isApiError } from '@/api/ApiError'
import { findDisposalDecision, getBookEvaluation, saveDisposalDecision } from '@/api/disposalDecisions'
import { isRejected } from '@/api/outcome'
import { bookKeys } from '@/hooks/book/queryKeys'
import { recheckPermissionIfForbidden } from '@/hooks/scan/changeOnce'
import { invalidateEvaluationStatus } from '@/hooks/scan/invalidate'
import { assertAuthSession, assertCanChangeScan, changeNetworkMode, sendCheckFor } from '@/hooks/scan/mutationGuard'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import type { DisposalDecisionRequest, DisposalDecisionResponse } from '@/types/disposal/decision'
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

/** 다른 사서가 먼저 조치를 바꿔 보내지 않은 요청 */
export const DISPOSAL_STALE_CODE = 'CLIENT_DISPOSAL_CHANGED'

export interface DisposalSubmission {
  evaluationId: number
  request: DisposalDecisionRequest
  /** 입력을 받은 화면의 로그인. mock 모드처럼 로그인 정보가 없으면 null */
  formSession: string | null
  /** 화면에 보이던 조치. 보내기 직전의 조치가 이와 다르면 덮어쓰지 않는다. */
  base: DisposalDecisionResponse | null
  zone: string
  /** 조치하는 회차. 가치평가가 끝나지 않았다는 응답을 받으면 이 회차의 평가 상태를 다시 조회한다. */
  sessionId?: number
}

const decisionKeyOf = (d: DisposalDecisionResponse | null) =>
  d ? JSON.stringify([d.decisionId, d.decision, d.memo, d.decidedAt.slice(0, 23)]) : 'none'

/** 사서의 확인된 로그인으로만 보내며 자동으로 다시 보내지 않는다. 후보인지는 Backend가 판단한다. */
export const saveDisposalDecisionMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: disposalKeys.saveDecision(),
    mutationFn: async ({ evaluationId, request, formSession, base, zone }: DisposalSubmission) => {
      const assertSendable = () => {
        assertAuthSession(formSession)
        assertCanChangeScan(queryClient)
      }
      assertSendable()
      const latest = await findDisposalDecision(evaluationId, zone || undefined)
      if (decisionKeyOf(latest) !== decisionKeyOf(base)) {
        throw new ApiError(0, { code: DISPOSAL_STALE_CODE, message: '조치 요청을 보내지 않았습니다.', errors: [] })
      }
      assertSendable()
      return saveDisposalDecision(evaluationId, request, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    // 응답이 곧 현재 조치이므로 이 평가의 조치는 바로 바꾸고, 조치 목록(서가의 후보 상태, 홈의 폐기 확정 도서 등)은
    // 다시 조회한다.
    onSuccess: async (response) => {
      const key = disposalKeys.decisionOf(response.evaluationId)
      await queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData(key, response)
      await queryClient
        .invalidateQueries({ queryKey: disposalKeys.allDecisions(), predicate: (query) => query.queryKey[2] !== 'of' })
        .catch(() => {})
      void queryClient.invalidateQueries({ queryKey: ['home'] })
      void queryClient.invalidateQueries({ queryKey: bookKeys.catalog() })
    },
    // 저장됐을 수 있거나 서버의 값이 달라졌으면 조치를 다시 받는다.
    onError: (error, { sessionId }) => {
      recheckPermissionIfForbidden(queryClient, error)
      if (sessionId !== undefined && isApiError(error) && error.code === ERROR_CODE.DISPOSAL_EVALUATION_NOT_COMPLETED) {
        void invalidateEvaluationStatus(queryClient, sessionId).catch(() => {})
      }
      void queryClient.invalidateQueries({ queryKey: disposalKeys.allDecisions() })
    },
  })

/** 폐기 검토 후보의 조치 저장(사서). 중복 요청을 막는 화면 제어는 호출하는 쪽이 맡는다. */
export function useSaveDisposalDecision() {
  const queryClient = useQueryClient()
  return useMutation(saveDisposalDecisionMutationOptions(queryClient))
}
