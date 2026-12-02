import { mutationOptions, useIsMutating, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { deleteScanReview, saveScanReview } from '@/api/scanReviews'
import type { ReviewRequest } from '@/types/scan/review'
import { changeState, recheckPermissionIfForbidden, runChangeOnce, type Submission } from './changeOnce'
import { invalidateAfterReviewChange, invalidateAfterReviewError } from './invalidate'
import { assertAuthSession, assertCanReview, changeNetworkMode, sendCheckFor } from './mutationGuard'
import { scanKeys } from './queryKeys'

// 사서 검토의 저장·취소. formSession은 입력을 받은 화면의 로그인이며, 그 로그인의 요청으로만 보낸다.
// 자동으로 다시 보내지 않는다. 결과를 알 수 없으면 받아 둔 검토 결과를 버리고 다시 받는다.

/** precondition은 보내기 직전에 통과해야 하는 확인(reviewPrecheck.ts)이며, 입력처럼 제출할 때 고정한다. */
export type ReviewSubmission<TBody> = Submission<TBody> & { precondition?: () => Promise<void> }

function reviewChangeOptions<TBody, TData>(
  queryClient: QueryClient,
  sessionId: number,
  observationId: number,
  send: (body: TBody, check: ReturnType<typeof sendCheckFor>) => Promise<TData>,
) {
  return mutationOptions({
    mutationKey: scanKeys.reviewChange(sessionId, observationId),
    mutationFn: async ({ formSession, body, precondition }: ReviewSubmission<TBody>) => {
      const assertSendable = () => {
        assertAuthSession(formSession)
        assertCanReview(queryClient, sessionId)
      }
      assertSendable()
      if (precondition) {
        await precondition()
        // 확인하는 동안 로그인, 권한, 회차 상태가 바뀌었을 수 있다.
        assertSendable()
      }
      return send(body, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    // 갱신이 끝날 때까지 mutation을 pending으로 유지한다. 갱신의 실패는 저장의 성패와 다르다.
    onSuccess: () => invalidateAfterReviewChange(queryClient, sessionId, observationId).catch(() => {}),
    onError: (error) => {
      recheckPermissionIfForbidden(queryClient, error)
      void invalidateAfterReviewError(queryClient, sessionId, observationId, error).catch(() => {})
    },
  })
}

export const saveReviewMutationOptions = (queryClient: QueryClient, sessionId: number, observationId: number) =>
  reviewChangeOptions(queryClient, sessionId, observationId, (body: ReviewRequest, check) =>
    saveScanReview(sessionId, observationId, body, check),
  )

export const deleteReviewMutationOptions = (queryClient: QueryClient, sessionId: number, observationId: number) =>
  reviewChangeOptions(queryClient, sessionId, observationId, (_: void, check) =>
    deleteScanReview(sessionId, observationId, check),
  )

/** 이 관측의 검토 저장·취소 중 하나라도 진행 중인가 */
function useReviewChanging(sessionId: number, observationId: number) {
  return useIsMutating({ mutationKey: scanKeys.reviewChange(sessionId, observationId), exact: true }) > 0
}

export function useSaveReview(sessionId: number, observationId: number, formSession: string | null) {
  const queryClient = useQueryClient()
  const mutation = useMutation(saveReviewMutationOptions(queryClient, sessionId, observationId))
  const changing = useReviewChanging(sessionId, observationId)
  const run = (body: ReviewRequest, precondition: () => Promise<void>) =>
    runChangeOnce(queryClient, scanKeys.reviewChange(sessionId, observationId), () =>
      mutation.mutate({ formSession, body, precondition }),
    )
  return { ...changeState(mutation), run, changing }
}

export function useDeleteReview(sessionId: number, observationId: number, formSession: string | null) {
  const queryClient = useQueryClient()
  const mutation = useMutation(deleteReviewMutationOptions(queryClient, sessionId, observationId))
  const changing = useReviewChanging(sessionId, observationId)
  const run = (precondition: () => Promise<void>) =>
    runChangeOnce(queryClient, scanKeys.reviewChange(sessionId, observationId), () =>
      mutation.mutate({ formSession, body: undefined, precondition }),
    )
  return { ...changeState(mutation), run, changing }
}
