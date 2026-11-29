import { mutationOptions, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getLibrarianRequests, reviewLibrarianRequest } from '@/api/users'
import type { LibrarianRequestDecision, UserResponse } from '@/types/auth'

export const userKeys = {
  all: () => ['users'] as const,
  librarianRequests: () => ['users', 'librarianRequests'] as const,
}

/** 승인을 기다리는 사서 권한 신청. 다른 사서가 함께 처리하므로 화면에 들어올 때마다 다시 조회한다. */
export const librarianRequestsQueryOptions = () =>
  queryOptions({
    queryKey: userKeys.librarianRequests(),
    queryFn: getLibrarianRequests,
    staleTime: 0,
  })

/** enabled가 false면(사서가 아니면) 조회하지 않는다. Backend가 403을 돌려주기 때문이다. */
export function useLibrarianRequests(enabled: boolean) {
  return useQuery({ ...librarianRequestsQueryOptions(), enabled })
}

export interface ReviewVariables {
  userId: number
  decision: LibrarianRequestDecision
}

export const reviewLibrarianRequestMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: ['users', 'reviewLibrarianRequest'] as const,
    mutationFn: ({ userId, decision }: ReviewVariables) => reviewLibrarianRequest(userId, decision),
    // 처리한 신청은 목록에서 바로 뺀다. 진행 중인 조회가 옛 목록으로 덮어쓰지 않게 먼저 취소한다.
    onSuccess: async (user) => {
      await queryClient.cancelQueries({ queryKey: userKeys.librarianRequests() })
      queryClient.setQueryData<UserResponse[]>(userKeys.librarianRequests(), (list) => list?.filter((u) => u.id !== user.id))
    },
    // 성공해도 실패해도(다른 사서가 먼저 처리한 경우 등) 최신 목록으로 맞춘다.
    onSettled: () => queryClient.invalidateQueries({ queryKey: userKeys.librarianRequests() }),
  })

/** 사서 권한 신청 승인·반려. 중복 요청을 막는 화면 제어는 호출하는 쪽이 맡는다. */
export function useReviewLibrarianRequest() {
  const queryClient = useQueryClient()
  return useMutation(reviewLibrarianRequestMutationOptions(queryClient))
}
