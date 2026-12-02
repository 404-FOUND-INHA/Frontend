import { mutationOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { finalizeScanSession } from '@/api/scanSessions'
import { recheckPermissionIfForbidden } from './changeOnce'
import { invalidateAfterFinalize, invalidateAfterFinalizeError } from './invalidate'
import { assertAuthSession, assertCanReview, changeNetworkMode, sendCheckFor } from './mutationGuard'
import { scanKeys } from './queryKeys'

// 캐시 갱신의 실패는 확정의 성패와 다르다. 갱신 오류가 성공한 확정을 실패로 바꾸거나 확정 오류를 가리지 않게 한다.
const ignoreRefreshFailure = () => {}

export interface FinalizeSubmission {
  /** 확인 창을 연 화면의 로그인. 이 로그인의 요청으로만 보낸다. mock 모드처럼 로그인 정보가 없으면 null */
  formSession: string | null
}

/** 되돌릴 수 없는 요청이라 자동으로 다시 보내지 않는다. 사서이고 REVIEW 회차로 확인됐을 때만 보낸다. */
export const finalizeScanSessionMutationOptions = (queryClient: QueryClient, sessionId: number) =>
  mutationOptions({
    // 화면을 다시 열어도 진행 중인 확정을 알 수 있도록 회차별 키를 둔다.
    mutationKey: scanKeys.finalize(sessionId),
    mutationFn: async ({ formSession }: FinalizeSubmission) => {
      assertAuthSession(formSession)
      assertCanReview(queryClient, sessionId)
      return finalizeScanSession(sessionId, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    // 갱신이 끝날 때까지 mutation을 pending으로 유지한다.
    onSuccess: (response) => invalidateAfterFinalize(queryClient, response).catch(ignoreRefreshFailure),
    onError: (error) => {
      recheckPermissionIfForbidden(queryClient, error)
      return invalidateAfterFinalizeError(queryClient, sessionId, error).catch(ignoreRefreshFailure)
    },
  })

/** 1차 조치를 마친 회차의 확정. 중복 요청을 막는 화면 제어는 호출하는 쪽이 맡는다. */
export function useFinalizeScanSession(sessionId: number) {
  const queryClient = useQueryClient()
  return useMutation(finalizeScanSessionMutationOptions(queryClient, sessionId))
}
