import { mutationOptions, useIsMutating, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { recordMissingCandidate } from '@/api/scanResults'
import type { MissingCandidateReviewRequest } from '@/types/scan/missingCandidate'
import { changeState, recheckPermissionIfForbidden, runChangeOnce, type Submission } from './changeOnce'
import { invalidateAfterMissingReview, invalidateAfterMissingReviewError } from './invalidate'
import { assertAuthSession, assertCanRecord, changeNetworkMode, sendCheckFor } from './mutationGuard'
import { scanKeys } from './queryKeys'

/**
 * 소재불명 후보의 현장 확인 결과 저장. sessionId는 후보가 속한 회차(캐시 갱신용)다. 어느 회차·역할에서 허용할지는
 * 화면이 정하며(D3·D4), 여기서는 Backend처럼 로그인만 확인한다. 자동으로 다시 보내지 않는다.
 */
export const recordMissingReviewMutationOptions = (
  queryClient: QueryClient,
  sessionId: number,
  candidateId: number,
) =>
  mutationOptions({
    mutationKey: scanKeys.missingReview(candidateId),
    mutationFn: async ({ formSession, body }: Submission<MissingCandidateReviewRequest>) => {
      assertAuthSession(formSession)
      assertCanRecord(queryClient)
      return recordMissingCandidate(candidateId, body, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    onSuccess: () => invalidateAfterMissingReview(queryClient, sessionId).catch(() => {}),
    onError: (error) => {
      recheckPermissionIfForbidden(queryClient, error)
      void invalidateAfterMissingReviewError(queryClient, sessionId, error).catch(() => {})
    },
  })

export function useRecordMissingReview(sessionId: number, candidateId: number, formSession: string | null) {
  const queryClient = useQueryClient()
  const mutation = useMutation(recordMissingReviewMutationOptions(queryClient, sessionId, candidateId))
  const changing = useIsMutating({ mutationKey: scanKeys.missingReview(candidateId), exact: true }) > 0
  const run = (body: MissingCandidateReviewRequest) =>
    runChangeOnce(queryClient, scanKeys.missingReview(candidateId), () => mutation.mutate({ formSession, body }))
  return { ...changeState(mutation), run, changing }
}
