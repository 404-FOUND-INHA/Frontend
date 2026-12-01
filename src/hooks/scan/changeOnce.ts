import type { MutationKey, QueryClient } from '@tanstack/react-query'
import { isForbidden, isOutcomeUnknown } from '@/api/outcome'
import { meQueryOptions } from '@/hooks/auth/useMe'

/**
 * 로그인 확인이 필요한 변경의 입력. formSession은 제출할 때 입력과 함께 고정한다. mutation 옵션은 다음 렌더에
 * 진행 중인 요청의 것까지 바뀌므로, 확인 기준을 옵션에 두지 않는다.
 */
export interface Submission<TBody> {
  /** 입력을 받은 화면의 로그인. mock 모드처럼 로그인 정보가 없으면 null */
  formSession: string | null
  body: TBody
}

/**
 * 같은 대상의 변경이 진행 중이면 보내지 않는다. 화면의 pending은 다음 렌더에 반영돼 같은 틱의 연타를 여기서 막고,
 * 다른 화면 인스턴스에서 시작한 요청도 함께 본다. 보냈으면 true
 */
export function runChangeOnce(queryClient: QueryClient, mutationKey: MutationKey, send: () => void): boolean {
  if (queryClient.isMutating({ mutationKey, exact: true }) > 0) return false
  send()
  return true
}

/**
 * 화면에 넘기는 mutation 상태. mutate·mutateAsync는 넘기지 않는다. 직접 부르면 중복 요청 확인을 건너뛰기 때문이다.
 */
export function changeState<TData>(mutation: {
  data: TData | undefined
  error: Error | null
  isPending: boolean
  isSuccess: boolean
  isError: boolean
  reset: () => void
}) {
  const { data, error, isPending, isSuccess, isError, reset } = mutation
  return { data, error, isPending, isSuccess, isError, reset, outcomeUnknown: isError && isOutcomeUnknown(error) }
}

/** 403은 알고 있던 권한이 다를 수 있어 사용자 정보를 다시 확인한다. */
export function recheckPermissionIfForbidden(queryClient: QueryClient, error: unknown): void {
  if (isForbidden(error)) void queryClient.invalidateQueries({ queryKey: meQueryOptions().queryKey })
}
