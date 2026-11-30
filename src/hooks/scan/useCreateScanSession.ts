import { mutationOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { isOutcomeUnknown } from '@/api/outcome'
import { createScanSession } from '@/api/scanSessions'
import type { ScanSessionCreateRequest } from '@/types/scan/api'
import { sessionKeyOfHeader } from './authSession'
import { invalidateListsAndRooms } from './invalidate'
import { assertAuthSession, assertCanChangeScan, changeNetworkMode } from './mutationGuard'
import { scanKeys } from './queryKeys'

export interface CreateMutationContext {
  /** 결과를 알 수 없어 자료실을 다시 불러오기 직전의 조회 성공 횟수. 화면은 이보다 늘어야 다시 제출을 받는다. */
  roomsMark?: number
}

/** formSession은 입력을 받은 폼의 로그인이다. 주면 그 로그인의 요청으로만 보낸다. */
export const createScanSessionMutationOptions = (queryClient: QueryClient, formSession?: string | null) =>
  mutationOptions({
    mutationFn: async (body: ScanSessionCreateRequest) => {
      // 제출한 뒤 전송하기까지의 사이에도 로그인이 바뀔 수 있다. 여기와 전송 직전에 확인한다.
      if (formSession !== undefined) assertAuthSession(formSession)
      assertCanChangeScan(queryClient)
      if (formSession === undefined) return createScanSession(body)
      return createScanSession(body, (authorization) => {
        // 폼, 요청에 실제로 붙은 헤더, 지금 저장된 토큰의 로그인이 모두 같아야 보낸다. 헤더를 붙인 뒤에 바뀔 수 있다.
        assertAuthSession(formSession, sessionKeyOfHeader(authorization))
        assertAuthSession(formSession)
      })
    },
    networkMode: changeNetworkMode(),
    retry: false,
    onMutate: (): CreateMutationContext => ({}),
    onSuccess: async (created) => {
      // 생성 응답은 상세 응답과 같은 형태라 상세 캐시로 바로 쓴다. (생성 직후 상세 화면을 기다림 없이 보인다)
      queryClient.setQueryData(scanKeys.session(created.id), created)
      // 목록과 자료실 갱신이 끝날 때까지 mutation을 pending으로 유지한다.
      // 화면의 첫 조회가 진행 중이면 생성 전의 응답이 남지 않게 새로 조회한다.
      await invalidateListsAndRooms(queryClient)
    },
    // 거절이 분명한 실패(409 등)에는 캐시를 바꾸지 않는다. 결과를 알 수 없으면 서버에 회차가 만들어졌을 수 있어
    // 목록과 자료실을 다시 불러온다(진행 중인 첫 조회도 새로 보낸다). 요청은 다시 보내지 않는다.
    // 이 경우의 자료실 재조회는 여기서만 시작한다.
    // 기다리지 않는다: 확인 중·확인 실패는 화면이 자료실 재조회 상태로 알린다.
    onError: (error, _body, context) => {
      if (!isOutcomeUnknown(error)) return
      if (context) context.roomsMark = queryClient.getQueryState(scanKeys.rooms())?.dataUpdateCount ?? 0
      void invalidateListsAndRooms(queryClient).catch(() => {})
    },
  })

export function useCreateScanSession(formSession: string | null) {
  const queryClient = useQueryClient()
  return useMutation(createScanSessionMutationOptions(queryClient, formSession))
}
