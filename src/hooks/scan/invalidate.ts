import type { InfiniteData, Query, QueryClient, QueryKey } from '@tanstack/react-query'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isOutcomeUnknown } from '@/api/outcome'
import type { PageResponse, ScanSessionResponse } from '@/types/scan/api'
import type { FinalizeResponse } from '@/types/scan/review'
import { scanKeys } from './queryKeys'

interface Target {
  queryKey: QueryKey
  exact?: boolean
}

const sessionTarget = (sessionId: number): Target => ({ queryKey: scanKeys.session(sessionId), exact: true })
const reviewsTarget = (sessionId: number): Target => ({ queryKey: scanKeys.sessionReviews(sessionId) })

/** 회차 확정으로 응답이 달라지는 조회 */
const finalizeTargets = (sessionId: number): Target[] => [
  { queryKey: scanKeys.sessionLists() }, // 상태, 확정일 (확정한 회차 전체 조회 포함)
  sessionTarget(sessionId),
  { queryKey: scanKeys.rooms() }, // hasOpenSession
  { queryKey: scanKeys.analysis(sessionId), exact: true }, // session.status
  reviewsTarget(sessionId),
  // 관측의 matchedBook은 도서의 현재 상태를 담으므로 다른 회차의 관측도 달라질 수 있다.
  { queryKey: scanKeys.allShelfObservations() },
  { queryKey: scanKeys.allObservations() },
  { queryKey: scanKeys.sessionMissingCandidates(sessionId) }, // 확정과 함께 산출된다
  // 폐기 검토 후보의 서가는 도서의 현재 서가라 다른 회차의 목록도 달라질 수 있다.
  { queryKey: scanKeys.allDisposalCandidates() },
  { queryKey: scanKeys.allShelves() }, // 도서의 현재 서가가 바뀌어 서가별 도서 수가 달라진다
]

const hasNoData = (query: Query) => query.state.data === undefined

/**
 * 비활성 쿼리 취소 → (선택) 캐시에 직접 반영 → 무효화. 활성 쿼리의 재조회가 끝나면 완료되고, 재조회 실패로는 거부되지 않는다.
 * 화면에 떠 있는(active) 쿼리는 즉시 다시 불러오고, 그렇지 않은 쿼리는 무효화 표시만 남아 다음에 쓸 때 새로 불러온다.
 *
 * 비활성(inactive) 쿼리는 무효화 전에 진행 중인 요청을 먼저 취소하고, 취소가 끝난 뒤에 무효화한다.
 * - 취소하지 않으면 변경 이전에 시작한 요청(예: 더보기)의 늦은 응답이 도착해 무효화 표시를 지우고(isInvalidated=false),
 *   변경 이전 첫 페이지와 이후 다음 페이지가 한 캐시에 섞여 항목이 중복·누락된다.
 * - 취소는 요청 시작 시점의 상태로 되돌리므로(revert), 무효화를 먼저 하면 그 표시가 되돌려져 사라진다.
 *   그래서 취소를 먼저 호출한 다음 invalidateQueries를 호출한다. 현재 TanStack Query(5.107)는 되돌리기를 동기로
 *   처리하지만, 그 세부 동작에 기대지 않도록 cancelQueries가 끝나기를 기다린 뒤 무효화한다.
 *
 * 활성(active) 쿼리의 진행 중인 요청은 "조용한(silent) 취소 후 새 요청"으로 교체해야 한다. 교체된 요청을 기다리던
 * 앞선 mutation은 새 요청이 끝날 때까지 이어서 기다린다. 되돌리기(revert)로만 취소하면 그 대기가 바로 끝난다.
 * - 데이터가 있는 쿼리는 invalidateQueries가 이렇게 교체한다.
 * - 데이터가 없는 최초 요청은 invalidateQueries가 재사용하므로(갱신 이전의 늦은 응답이 캐시에 남는다) 직접 취소한다.
 *   취소와 invalidateQueries 사이에 await가 있으면 새 요청이 시작되기 전에 대기가 끝나므로 이어서 호출한다.
 *
 * 취소된 요청의 늦은 응답은 TanStack Query가 무시한다. 캐시를 지우거나 staleTime을 바꾸지 않는다.
 */
async function refresh(queryClient: QueryClient, targets: Target[], write?: () => void): Promise<void> {
  await Promise.all(targets.map((target) => queryClient.cancelQueries({ ...target, type: 'inactive' })))
  write?.()
  await Promise.all(
    targets.map((target) => {
      void queryClient.cancelQueries({ ...target, type: 'active', predicate: hasNoData }, { silent: true })
      return queryClient.invalidateQueries(target)
    }),
  )
}

/**
 * 회차 확정 성공 후의 갱신. 캐시에 있는 회차 상세에는 확정 응답의 상태를 먼저 반영해,
 * 재조회가 실패해도 확정 전 상태(확정 가능)로 보이지 않게 한다. 캐시에 없는 상세는 만들지 않는다.
 */
export function invalidateAfterFinalize(queryClient: QueryClient, response: FinalizeResponse): Promise<void> {
  const { sessionId, status, finalizedAt } = response
  return refresh(queryClient, finalizeTargets(sessionId), () => {
    queryClient.setQueryData<ScanSessionResponse>(
      scanKeys.session(sessionId),
      (session) => session && { ...session, status, processingStage: 'ANALYSIS_DONE', finalizedAt },
    )
  })
}

/**
 * 회차가 결과 대기를 벗어난 것을 확인한 뒤의 갱신. 방금 받은 회차 상세는 두고, 상태에 따라 달라지는 조회를 다시 불러온다.
 * 대상은 확정과 같다. 검토 중을 거치지 않고 바로 완료를 확인할 수도 있다.
 */
export function invalidateAfterResultReceived(queryClient: QueryClient, sessionId: number): Promise<void> {
  const detail = scanKeys.session(sessionId)[1]
  return refresh(
    queryClient,
    finalizeTargets(sessionId).filter((target) => target.queryKey[1] !== detail),
  )
}

/** 회차의 상태가 알던 것과 다르다는 응답(확정된 회차의 삭제 거절 등) 뒤의 갱신. 대상은 확정과 같다. */
export function invalidateAfterStatusConflict(queryClient: QueryClient, sessionId: number): Promise<void> {
  return refresh(queryClient, finalizeTargets(sessionId))
}

/** 목록 캐시에서 회차 하나를 뺀다. 목록 형태가 아닌 캐시(확정 회차 전체 등)는 그대로 둔다. */
function withoutSession(data: unknown, sessionId: number): unknown {
  const list = data as Partial<InfiniteData<PageResponse<ScanSessionResponse>>> | undefined
  if (!list?.pages) return data
  return {
    ...list,
    pages: list.pages.map((page) => ({ ...page, content: page.content.filter((item) => item.id !== sessionId) })),
  }
}

/**
 * 회차를 생성·삭제했거나 그랬을 수 있을 때의 목록(모든 상태 필터·페이지 크기)과 자료실(hasOpenSession) 갱신.
 * 다른 회차의 상세 캐시는 건드리지 않는다.
 * 아직 데이터가 없는 화면의 첫 조회도 취소하고 새로 보낸다. invalidateQueries는 그런 요청을 재사용해,
 * 변경 전에 시작한 응답이 최신 값으로 남기 때문이다.
 */
export function invalidateListsAndRooms(queryClient: QueryClient): Promise<void> {
  return refresh(queryClient, [{ queryKey: scanKeys.sessionLists() }, { queryKey: scanKeys.rooms() }])
}

/**
 * 서버에 없다고 확인한 회차를 목록 캐시에서 빼고, 목록과 자료실(hasOpenSession)을 다시 불러오게 한다.
 * 진행 중인 목록 조회는 삭제 전의 응답이 덮어쓰지 않게 먼저 취소한다. 재조회는 기다리지 않는다.
 */
export async function dropFromSessionLists(queryClient: QueryClient, sessionId: number): Promise<void> {
  const lists = { queryKey: scanKeys.sessionLists() }
  await queryClient.cancelQueries(lists)
  queryClient.setQueriesData(lists, (data: unknown) => withoutSession(data, sessionId))
  void invalidateListsAndRooms(queryClient).catch(() => {})
}

/**
 * 삭제 성공 또는 404로 없어진 것을 확인한 회차의 캐시 정리. 목록에서 빼고 이 회차에 딸린 조회는 지운다.
 * 다른 회차와 서가·도서 정보는 건드리지 않는다.
 *
 * 지운 조회의 늦은 응답은 TanStack Query가 무시한다.
 * 목록 재조회를 기다리지 않아야 호출한 쪽이 곧바로 화면을 옮겨 지운 조회가 다시 만들어지지 않는다.
 */
export async function discardRemovedSession(queryClient: QueryClient, sessionId: number): Promise<void> {
  await dropFromSessionLists(queryClient, sessionId)
  const targets: Target[] = [
    sessionTarget(sessionId),
    { queryKey: scanKeys.analysis(sessionId), exact: true },
    { queryKey: scanKeys.sessionShelfObservations(sessionId) },
    { queryKey: scanKeys.sessionObservations(sessionId) },
    reviewsTarget(sessionId),
    { queryKey: scanKeys.sessionMissingCandidates(sessionId) },
    { queryKey: scanKeys.sessionDisposalCandidates(sessionId) },
  ]
  for (const target of targets) queryClient.removeQueries(target)
}

/**
 * 회차 확정 실패 후의 갱신. 결과를 알 수 없으면 확정됐을 수 있으므로 관련 조회를 모두 다시 불러온다.
 * 거절이 분명하면 오류가 알려 주는 범위만 다시 불러오고, 그 외의 오류에는 캐시를 바꾸지 않는다.
 */
export function invalidateAfterFinalizeError(queryClient: QueryClient, sessionId: number, error: unknown): Promise<void> {
  if (isOutcomeUnknown(error)) return refresh(queryClient, finalizeTargets(sessionId))
  const code = isApiError(error) ? error.code : undefined
  // 이미 확정됐거나 상태가 달라졌다. 확정 시각은 응답에 없으므로 직접 쓰지 않고 다시 불러온다.
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FINALIZABLE) return refresh(queryClient, finalizeTargets(sessionId))
  if (code === ERROR_CODE.SCAN_REVIEW_INCOMPLETE) return refresh(queryClient, [reviewsTarget(sessionId)])
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FOUND) return refresh(queryClient, [sessionTarget(sessionId)])
  return Promise.resolve()
}
