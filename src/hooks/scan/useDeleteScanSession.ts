import {
  matchMutation,
  mutationOptions,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { isApiError } from '@/api/ApiError'
import { isForbidden, isOutcomeUnknown, isSessionNotFound } from '@/api/outcome'
import { SCAN_SESSION_NOT_DELETABLE_CODE } from '@/api/scanSessionCodes'
import { deleteScanSession, getScanSession } from '@/api/scanSessions'
import { meQueryOptions } from '@/hooks/auth/useMe'
import type { ScanSessionResponse } from '@/types/scan/api'
import { readAuthSession, useAuthSessionKey } from './authSession'
import {
  discardRemovedSession,
  invalidateAfterResultReceived,
  invalidateAfterStatusConflict,
  invalidateListsAndRooms,
} from './invalidate'
import { assertCanChangeScan, changeNetworkMode } from './mutationGuard'
import { scanKeys } from './queryKeys'

/** delete: 삭제 요청. check: 삭제 요청 없이 회차가 남아 있는지만 다시 확인한다. */
export type RemovalAction = 'delete' | 'check'

/**
 * deleted: 삭제 성공 응답을 받았다. gone: 회차가 서버에 없다(누가 삭제했는지는 알 수 없다).
 * remains: 결과를 알 수 없었고 지금은 회차가 남아 있다(앞선 요청이 늦게 처리될 수 있다).
 * unverified: 결과를 알 수 없고 회차도 확인하지 못했다.
 */
export type RemovalOutcome = 'deleted' | 'gone' | 'remains' | 'unverified'

export type RemovedOutcome = Extract<RemovalOutcome, 'deleted' | 'gone'>

export const isRemoved = (outcome: RemovalOutcome | undefined): outcome is RemovedOutcome =>
  outcome === 'deleted' || outcome === 'gone'

/** 시도를 시작할 때의 정보. 회차 캐시가 지워지고 로그인이 바뀐 뒤에도 알 수 있게 mutation에 남긴다. */
export interface RemovalContext {
  /** 시작한 인증 세션. mock 모드처럼 로그인 정보가 없으면 null */
  authSession: string | null
  sessionName: string | undefined
}

const currentAuthSession = () => readAuthSession()?.key ?? null

/**
 * 회차가 남아 있는지 확인한다. 조회 하나만 보내고, 오프라인에서도 기다리지 않고 바로 실패한다.
 * 남아 있으면 받은 상태를 상세 캐시에 반영한다.
 */
async function checkRemoval(queryClient: QueryClient, sessionId: number): Promise<Exclude<RemovalOutcome, 'deleted'>> {
  const queryKey = scanKeys.session(sessionId)
  // 삭제 요청 전에 시작한 조회의 늦은 응답이 확인 결과를 덮어쓰지 않게 한다.
  await queryClient.cancelQueries({ queryKey, exact: true })
  let session: ScanSessionResponse
  try {
    session = await getScanSession(sessionId)
  } catch (error) {
    return isSessionNotFound(error) ? 'gone' : 'unverified'
  }
  const before = queryClient.getQueryData<ScanSessionResponse>(queryKey)
  queryClient.setQueryData(queryKey, session)
  if (before && before.status !== session.status) {
    // 'remains'로 끝나면 onSuccess가 목록을 갱신하므로 홈의 진행 중 목록은 그때 한 번만 받는다.
    void invalidateAfterResultReceived(queryClient, sessionId, { openListFollows: true }).catch(() => {})
  }
  return 'remains'
}

async function runRemoval(queryClient: QueryClient, sessionId: number, action: RemovalAction): Promise<RemovalOutcome> {
  if (action === 'check') return checkRemoval(queryClient, sessionId)
  assertCanChangeScan(queryClient)
  try {
    await deleteScanSession(sessionId)
  } catch (error) {
    if (isSessionNotFound(error)) return 'gone'
    if (!isOutcomeUnknown(error)) throw error
    // 서버에서 삭제됐을 수 있다. 다시 삭제를 요청하지 않고 확인만 한다.
    return checkRemoval(queryClient, sessionId)
  }
  return 'deleted'
}

/**
 * 같은 로그인에서 이 회차에 보낸 끝난 시도의 기록을 지운다. 새 시도(진행 중)가 그 자리를 대신한다.
 * 진행 중인 시도, 다른 회차, 다른 로그인의 기록은 두어 회차와 로그인마다 마지막 기록 하나가 남는다.
 */
function forgetFinishedAttempts(queryClient: QueryClient, sessionId: number, authSession: string | null): void {
  const cache = queryClient.getMutationCache()
  for (const attempt of cache.findAll({ mutationKey: scanKeys.remove(sessionId), exact: true })) {
    const started = attempt.state.context as RemovalContext | undefined
    if (attempt.state.status !== 'pending' && started?.authSession === authSession) cache.remove(attempt)
  }
}

export const deleteScanSessionMutationOptions = (queryClient: QueryClient, sessionId: number) =>
  mutationOptions({
    // 화면을 벗어났다가 돌아와도 진행 중인 삭제와 마지막 결과를 알 수 있도록 회차별 키를 둔다.
    mutationKey: scanKeys.remove(sessionId),
    mutationFn: (action: RemovalAction) => runRemoval(queryClient, sessionId, action),
    networkMode: changeNetworkMode(),
    retry: false,
    // 결과를 모르는 시도의 기록이 시간이 지나 사라지면 확인 없이 다시 삭제할 수 있게 된다. 앱이 열려 있는 동안 남긴다.
    // 보존 시간은 시도를 시작할 때 정해져 결과별로 다르게 둘 수 없어, 새 시도 때 지난 기록을 지워 쌓이지 않게 한다.
    // 로그인·로그아웃의 캐시 정리와 새로고침에는 함께 없어진다.
    gcTime: Infinity,
    onMutate: async (): Promise<RemovalContext> => {
      const queryKey = scanKeys.session(sessionId)
      const context = {
        authSession: currentAuthSession(),
        sessionName: queryClient.getQueryData<ScanSessionResponse>(queryKey)?.sessionName,
      }
      forgetFinishedAttempts(queryClient, sessionId, context.authSession)
      // 진행 중인 상세 조회가 삭제와 겹쳐 화면을 바꾸지 않게 한다.
      await queryClient.cancelQueries({ queryKey, exact: true })
      return context
    },
    onSuccess: async (outcome) => {
      if (isRemoved(outcome)) return discardRemovedSession(queryClient, sessionId)
      // 결과를 알 수 없었다: 목록과 자료실도 다시 확인하게 한다.
      void invalidateListsAndRooms(queryClient).catch(() => {})
    },
    onError: (error) => {
      // 알고 있던 권한이 다를 수 있어 사용자 정보를 다시 확인한다.
      if (isForbidden(error)) void queryClient.invalidateQueries({ queryKey: meQueryOptions().queryKey })
      if (isApiError(error) && error.code === SCAN_SESSION_NOT_DELETABLE_CODE) {
        void invalidateAfterStatusConflict(queryClient, sessionId).catch(() => {})
      }
    },
  })

/**
 * 같은 회차의 삭제·확인이 진행 중이면 보내지 않는다. 화면의 pending은 다음 렌더에 반영돼 같은 틱의 연타를 여기서 막는다.
 * 다른 화면 인스턴스에서 시작한 요청도 함께 본다.
 */
export function runRemovalOnce(queryClient: QueryClient, sessionId: number, send: () => void): void {
  if (queryClient.isMutating({ mutationKey: scanKeys.remove(sessionId), exact: true }) === 0) send()
}

export interface RemovedSession {
  outcome: RemovedOutcome
  sessionName: string | undefined
}

/**
 * 지켜보는 동안 이 회차의 삭제·확인이 "회차 없음"으로 끝나면 한 번 알린다.
 * 요청을 시작한 화면이 아니어도(벗어났다가 다시 들어온 화면) 알 수 있다.
 * 완료되는 순간의 사건만 보므로 지켜보기 전에 끝난 시도는 알리지 않는다. 지금과 다른 로그인에서 시작한 시도도 알리지 않는다.
 */
export function watchSessionRemoval(
  queryClient: QueryClient,
  sessionId: number,
  onRemoved: (removed: RemovedSession) => void,
): () => void {
  const filters = { mutationKey: scanKeys.remove(sessionId), exact: true }
  const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return
    if (!matchMutation(filters, event.mutation)) return
    const outcome = event.mutation.state.data as RemovalOutcome | undefined
    const started = event.mutation.state.context as RemovalContext | undefined
    if (!isRemoved(outcome) || started?.authSession !== currentAuthSession()) return
    unsubscribe()
    onRemoved({ outcome, sessionName: started.sessionName })
  })
  return unsubscribe
}

/**
 * 화면에 보일 시도. 진행 중인 요청은 누가 시작했든 보여 중복 요청을 막는다.
 * 끝난 결과(안내, 재삭제 제한)는 지금 로그인에서 시작한 마지막 시도만 보인다.
 */
export function selectRemovalAttempt<T extends { status: string; authSession: string | null | undefined }>(
  attempts: readonly T[],
  authSession: string | null,
): T | undefined {
  return (
    attempts.find((attempt) => attempt.status === 'pending') ??
    attempts.filter((attempt) => attempt.authSession === authSession).at(-1)
  )
}

/** 이 회차의 삭제 mutation과, 화면을 다시 열어도 유지되는 마지막 시도의 상태 */
export function useDeleteScanSession(sessionId: number) {
  const queryClient = useQueryClient()
  const authSession = useAuthSessionKey()
  const mutation = useMutation(deleteScanSessionMutationOptions(queryClient, sessionId))
  const attempts = useMutationState({
    filters: { mutationKey: scanKeys.remove(sessionId), exact: true },
    select: (item) => ({
      status: item.state.status,
      action: item.state.variables as RemovalAction | undefined,
      outcome: item.state.data as RemovalOutcome | undefined,
      error: item.state.error,
      authSession: (item.state.context as RemovalContext | undefined)?.authSession,
    }),
  })
  const run: typeof mutation.mutate = (action, options) =>
    runRemovalOnce(queryClient, sessionId, () => mutation.mutate(action, options))
  return { run, latest: selectRemovalAttempt(attempts, authSession) }
}
