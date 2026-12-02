import {
  mutationOptions,
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { getMisplacementDecisions, saveMisplacementDecision } from '@/api/misplacements'
import type { MisplacementDecisionRequest } from '@/types/scan/misplacement'
import { changeState, recheckPermissionIfForbidden, runChangeOnce, type Submission } from './changeOnce'
import { invalidateAfterMisplacementChange, invalidateAfterMisplacementError } from './invalidate'
import { assertAuthSession, assertCanReview, changeNetworkMode, sendCheckFor } from './mutationGuard'
import { isRequestableId, scanKeys } from './queryKeys'

export const misplacementsQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: scanKeys.misplacements(sessionId),
    queryFn: () => getMisplacementDecisions(sessionId),
    enabled: isRequestableId(sessionId),
  })

/** 조회하지 않아야 하면 NaN을 넘긴다. */
export function useMisplacements(sessionId: number) {
  return useQuery(misplacementsQueryOptions(sessionId))
}

export type MisplacementSubmission = Submission<MisplacementDecisionRequest> & {
  /** 보내기 직전에 통과해야 하는 확인(misplacementPrecheck.ts). 입력처럼 제출할 때 고정한다. */
  precondition: () => Promise<void>
}

/** 자동으로 다시 보내지 않는다. 검토와 같은 조건(사서, REVIEW 회차)에서만 보낸다. */
export function saveMisplacementMutationOptions(queryClient: QueryClient, sessionId: number, observationId: number) {
  return mutationOptions({
    mutationKey: scanKeys.misplacementChange(sessionId, observationId),
    mutationFn: async ({ formSession, body, precondition }: MisplacementSubmission) => {
      const assertSendable = () => {
        assertAuthSession(formSession)
        assertCanReview(queryClient, sessionId)
      }
      assertSendable()
      await precondition()
      // 확인하는 동안 로그인, 권한, 회차 상태가 바뀌었을 수 있다.
      assertSendable()
      return saveMisplacementDecision(sessionId, observationId, body, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    onSuccess: (saved) => invalidateAfterMisplacementChange(queryClient, saved).catch(() => {}),
    onError: (error) => {
      recheckPermissionIfForbidden(queryClient, error)
      void invalidateAfterMisplacementError(queryClient, sessionId, observationId, error).catch(() => {})
    },
  })
}

export function useSaveMisplacement(sessionId: number, observationId: number, formSession: string | null) {
  const queryClient = useQueryClient()
  const mutation = useMutation(saveMisplacementMutationOptions(queryClient, sessionId, observationId))
  const mutationKey = scanKeys.misplacementChange(sessionId, observationId)
  const changing = useIsMutating({ mutationKey, exact: true }) > 0
  const run = (body: MisplacementDecisionRequest, precondition: () => Promise<void>) =>
    runChangeOnce(queryClient, mutationKey, () => mutation.mutate({ formSession, body, precondition }))
  return { ...changeState(mutation), run, changing }
}
