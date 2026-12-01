import {
  mutationOptions,
  queryOptions,
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { createConditionReport, getConditionReports } from '@/api/conditionReports'
import { isOutcomeUnknown, isRejected } from '@/api/outcome'
import { useAuthSessionKey } from '@/hooks/scan/authSession'
import { recheckPermissionIfForbidden, runChangeOnce, type Submission } from '@/hooks/scan/changeOnce'
import { invalidateAfterConditionReport, invalidateAfterConditionReportError } from '@/hooks/scan/invalidate'
import {
  assertAuthSession,
  assertCanRecord,
  changeNetworkMode,
  describeBlocked,
  sendCheckFor,
} from '@/hooks/scan/mutationGuard'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { selectRemovalAttempt } from '@/hooks/scan/useDeleteScanSession'
import type { ConditionReportCreateRequest } from '@/types/conditionReport'
import { bookKeys } from './queryKeys'

export const conditionReportsQueryOptions = (bookId: number) =>
  queryOptions({
    queryKey: bookKeys.conditionReports(bookId),
    queryFn: () => getConditionReports(bookId),
    enabled: isRequestableId(bookId),
    retry: (failureCount, error) => !isRejected(error) && failureCount < 1,
  })

/** 도서의 오손 기록(최신순) */
export function useConditionReports(bookId: number) {
  return useQuery(conditionReportsQueryOptions(bookId))
}

interface AttemptContext {
  /** 제출 당시의 로그인. mock 모드처럼 로그인 정보가 없으면 null */
  authSession: string | null
}

/**
 * 서버로 보낸 새 시도가 같은 로그인의 지난 기록을 대신한다. 보내지 않고 막은 시도는 아무것도 지우지 않으며,
 * 다른 로그인의 기록은 건드리지 않는다. 지금 끝나는 시도는 콜백 동안 pending이라 남는다.
 */
function forgetReplacedAttempts(queryClient: QueryClient, bookId: number, authSession: string | null): void {
  const cache = queryClient.getMutationCache()
  for (const attempt of cache.findAll({ mutationKey: bookKeys.createConditionReport(bookId), exact: true })) {
    const started = attempt.state.context as AttemptContext | undefined
    if (attempt.state.status !== 'pending' && started?.authSession === authSession) cache.remove(attempt)
  }
}

/**
 * 오손 기록 등록. 어느 도서·회차에 기록할지는 화면이 정하며(D5), 여기서는 Backend처럼 로그인만 확인한다.
 * 같은 요청이 기록을 하나 더 만들므로 자동으로 다시 보내지 않는다. 결과를 알 수 없는 시도는 앱이 열려 있는 동안 남겨,
 * 화면을 다시 열어도 알 수 있게 한다(useConditionReportAttempt).
 */
export const createConditionReportMutationOptions = (queryClient: QueryClient, bookId: number) =>
  mutationOptions({
    mutationKey: bookKeys.createConditionReport(bookId),
    mutationFn: async ({ formSession, body }: Submission<ConditionReportCreateRequest>) => {
      assertAuthSession(formSession)
      assertCanRecord(queryClient)
      return createConditionReport(bookId, body, sendCheckFor(formSession))
    },
    networkMode: changeNetworkMode(),
    retry: false,
    gcTime: Infinity,
    onMutate: ({ formSession }): AttemptContext => ({ authSession: formSession }),
    onSuccess: (_, { formSession }) => {
      forgetReplacedAttempts(queryClient, bookId, formSession)
      return invalidateAfterConditionReport(queryClient, bookId).catch(() => {})
    },
    onError: (error, { formSession, body }) => {
      if (describeBlocked(error) === null) forgetReplacedAttempts(queryClient, bookId, formSession)
      recheckPermissionIfForbidden(queryClient, error)
      void invalidateAfterConditionReportError(queryClient, bookId, body.scanSessionId, error).catch(() => {})
    },
  })

/**
 * 이 도서의 등록 시도.
 * - latest: 마지막 제출. 진행 중인 요청은 누가 시작했든 보이고, 끝난 결과는 지금 로그인의 것만 보인다.
 *   제출의 진행·성공·실패 안내에 쓴다.
 * - unknownAttempt: 지금 로그인이 보냈지만 결과를 알 수 없는 시도. 그 뒤에 보내지 못한 제출이 있어도 그대로다.
 *   값이 있으면 기록됐을 수 있으므로, 화면은 이 body·error로 안내하고 목록을 확인하기 전에 다시 보내지 않게 해야 한다.
 */
export function useConditionReportAttempt(bookId: number) {
  const authSession = useAuthSessionKey()
  const attempts = useMutationState({
    filters: { mutationKey: bookKeys.createConditionReport(bookId), exact: true },
    select: (item) => ({
      status: item.state.status,
      error: item.state.error,
      body: (item.state.variables as Submission<ConditionReportCreateRequest> | undefined)?.body,
      authSession: (item.state.context as AttemptContext | undefined)?.authSession,
    }),
  })
  const unknownAttempt = attempts
    .filter((item) => item.authSession === authSession && item.status === 'error' && isOutcomeUnknown(item.error))
    .at(-1)
  return { latest: selectRemovalAttempt(attempts, authSession), unknownAttempt }
}

export function useCreateConditionReport(bookId: number, formSession: string | null) {
  const queryClient = useQueryClient()
  const { mutate } = useMutation(createConditionReportMutationOptions(queryClient, bookId))
  const changing = useIsMutating({ mutationKey: bookKeys.createConditionReport(bookId), exact: true }) > 0
  const attempt = useConditionReportAttempt(bookId)
  const run = (body: ConditionReportCreateRequest) =>
    runChangeOnce(queryClient, bookKeys.createConditionReport(bookId), () => mutate({ formSession, body }))
  return { run, changing, ...attempt }
}
