import type { InfiniteData, Query, QueryClient, QueryKey } from '@tanstack/react-query'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isOutcomeUnknown } from '@/api/outcome'
import { bookKeys } from '@/hooks/book/queryKeys'
import { disposalKeys } from '@/hooks/disposal/useDisposalDecisions'
import {
  dropFromOpenSessions,
  homeCompletedSessionsTarget,
  homeSessionListTargets,
  refreshOpenSessions,
} from '@/hooks/home/refreshHomeSessions'
import type { PageResponse, ScanSessionResponse } from '@/types/scan/api'
import type { MisplacementDecision } from '@/types/scan/misplacement'
import type { FinalizeResponse } from '@/types/scan/review'
import { MISPLACEMENT_DONE_CODE } from './misplacementPrecheck'
import { MISSING_STALE_CODE } from './missingPrecheck'
import { scanKeys } from './queryKeys'
import { REVIEW_STALE_CODE } from './reviewPrecheck'

interface Target {
  queryKey: QueryKey
  exact?: boolean
}

const sessionTarget = (sessionId: number): Target => ({ queryKey: scanKeys.session(sessionId), exact: true })
const reviewsTarget = (sessionId: number): Target => ({ queryKey: scanKeys.sessionReviews(sessionId) })
const misplacementsTarget = (sessionId: number): Target => ({ queryKey: scanKeys.misplacements(sessionId) })
const actionSummaryTarget = (sessionId: number): Target => ({ queryKey: scanKeys.actionSummary(sessionId) })
const evaluationStatusTarget = (sessionId: number): Target => ({
  queryKey: scanKeys.evaluationStatus(sessionId),
  exact: true,
})

/** 받아 둔 조치 목록에서 관측 하나의 기록을 바꾸거나 뺀다. 받아 둔 목록이 없으면 만들지 않는다. */
function writeDecision(
  queryClient: QueryClient,
  sessionId: number,
  observationId: number,
  next?: MisplacementDecision,
) {
  queryClient.setQueryData<MisplacementDecision[]>(
    scanKeys.misplacements(sessionId),
    (list) => list && [...list.filter((d) => d.observationId !== observationId), ...(next ? [next] : [])],
  )
}

/** 회차 확정으로 응답이 달라지는 조회 */
const finalizeTargets = (sessionId: number): Target[] => [
  { queryKey: scanKeys.sessionLists() }, // 상태, 확정일 (확정한 회차 전체 조회 포함)
  sessionTarget(sessionId),
  { queryKey: scanKeys.rooms() }, // hasOpenSession
  { queryKey: scanKeys.analysis(sessionId), exact: true }, // session.status
  reviewsTarget(sessionId),
  actionSummaryTarget(sessionId),
  evaluationStatusTarget(sessionId), // 확정과 함께 가치평가가 자동으로 시작된다
  // 조치 기록은 도서의 현재 서가와 유효 여부를 담는다.
  { queryKey: scanKeys.allMisplacements() },
  // 관측의 matchedBook은 도서의 현재 상태를 담으므로 다른 회차의 관측도 달라질 수 있다.
  { queryKey: scanKeys.allShelfObservations() },
  { queryKey: scanKeys.allObservations() },
  { queryKey: scanKeys.sessionMissingCandidates(sessionId) }, // 확정과 함께 산출된다
  // 폐기 검토 후보의 서가는 도서의 현재 서가라 다른 회차의 목록도 달라질 수 있다.
  { queryKey: scanKeys.allDisposalCandidates() },
  { queryKey: scanKeys.allShelves() }, // 도서의 현재 서가가 바뀌어 서가별 도서 수가 달라진다
  // 도서 검색·상세와 평가 근거 상세도 도서의 현재 서가와 상태를 담는다.
  { queryKey: bookKeys.all() },
  { queryKey: disposalKeys.allEvaluations() },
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
 * 회차의 상태가 바뀌었거나 바뀌었을 수 있을 때의 갱신. 홈의 회차 목록도 무효화해, 새로 받기 전의 값을 홈이 최신으로
 * 보이지 않게 하고 변경 전에 시작한 응답을 버린다. 홈의 재조회는 기다리지 않는다.
 */
function refreshStatusChange(
  queryClient: QueryClient,
  targets: Target[],
  write?: () => void,
  homeTargets: Target[] = homeSessionListTargets(),
): Promise<void> {
  void refresh(queryClient, homeTargets).catch(() => {})
  return refresh(queryClient, targets, write)
}

/**
 * 회차 확정 성공 후의 갱신. 캐시에 있는 회차 상세에는 확정 응답의 상태를 먼저 반영해,
 * 재조회가 실패해도 확정 전 상태(확정 가능)로 보이지 않게 한다. 캐시에 없는 상세는 만들지 않는다.
 */
export function invalidateAfterFinalize(queryClient: QueryClient, response: FinalizeResponse): Promise<void> {
  const { sessionId, status, finalizedAt } = response
  return refreshStatusChange(queryClient, finalizeTargets(sessionId), () => {
    queryClient.setQueryData<ScanSessionResponse>(
      scanKeys.session(sessionId),
      (session) => session && { ...session, status, processingStage: 'ANALYSIS_DONE', finalizedAt },
    )
  })
}

/**
 * 회차가 결과 대기를 벗어난 것을 확인한 뒤의 갱신. 방금 받은 회차 상세는 두고, 상태에 따라 달라지는 조회를 다시 불러온다.
 * 대상은 확정과 같다. 검토 중을 거치지 않고 바로 완료를 확인할 수도 있다.
 * 호출한 쪽이 이어서 invalidateListsAndRooms를 부르면 openListFollows를 준다. 홈의 진행 중 목록은 그쪽에서 한 번만
 * 갱신하고 여기서는 확정 목록만 갱신한다. 두 번 갱신하면 앞선 조회를 취소하고 같은 요청을 다시 보낸다.
 */
export function invalidateAfterResultReceived(
  queryClient: QueryClient,
  sessionId: number,
  { openListFollows = false }: { openListFollows?: boolean } = {},
): Promise<void> {
  const detail = scanKeys.session(sessionId)[1]
  return refreshStatusChange(
    queryClient,
    finalizeTargets(sessionId).filter((target) => target.queryKey[1] !== detail),
    undefined,
    openListFollows ? [homeCompletedSessionsTarget()] : undefined,
  )
}

/** 회차의 상태가 알던 것과 다르다는 응답(확정된 회차의 삭제 거절 등) 뒤의 갱신. 대상은 확정과 같다. */
export function invalidateAfterStatusConflict(queryClient: QueryClient, sessionId: number): Promise<void> {
  return refreshStatusChange(queryClient, finalizeTargets(sessionId))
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
 * 홈의 진행 중 회차 목록도 갱신한다. 다른 회차의 상세 캐시는 건드리지 않는다.
 * 아직 데이터가 없는 화면의 첫 조회도 취소하고 새로 보낸다. invalidateQueries는 그런 요청을 재사용해,
 * 변경 전에 시작한 응답이 최신 값으로 남기 때문이다.
 */
export function invalidateListsAndRooms(queryClient: QueryClient): Promise<void> {
  // 홈의 재조회는 기다리지 않는다. 이 갱신을 기다리는 생성 요청이 홈의 조회 때문에 늦어지지 않게 한다.
  void refreshOpenSessions(queryClient).catch(() => {})
  return refresh(queryClient, [{ queryKey: scanKeys.sessionLists() }, { queryKey: scanKeys.rooms() }])
}

/**
 * 서버에 없다고 확인한 회차를 목록 캐시에서 빼고, 목록과 자료실(hasOpenSession)을 다시 불러오게 한다.
 * 진행 중인 목록 조회는 삭제 전의 응답이 덮어쓰지 않게 먼저 취소한다. 재조회는 기다리지 않는다.
 */
export async function dropFromSessionLists(queryClient: QueryClient, sessionId: number): Promise<void> {
  const lists = { queryKey: scanKeys.sessionLists() }
  await Promise.all([queryClient.cancelQueries(lists), dropFromOpenSessions(queryClient, sessionId)])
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
    misplacementsTarget(sessionId),
    actionSummaryTarget(sessionId),
    { queryKey: scanKeys.sessionMissingCandidates(sessionId) },
    { queryKey: scanKeys.sessionDisposalCandidates(sessionId) },
    { queryKey: disposalKeys.sessionEvaluations(sessionId) },
    { queryKey: disposalKeys.shelfStatus(sessionId) },
  ]
  for (const target of targets) queryClient.removeQueries(target)
  // 삭제한 회차의 오손 기록은 남고 회차 연결만 해제된다.
  void refresh(queryClient, [{ queryKey: bookKeys.allConditionReports() }]).catch(() => {})
}

/**
 * 회차 확정 실패 후의 갱신. 결과를 알 수 없으면 확정됐을 수 있으므로 관련 조회를 모두 다시 불러온다.
 * 거절이 분명하면 오류가 알려 주는 범위만 다시 불러오고, 그 외의 오류에는 캐시를 바꾸지 않는다.
 */
export function invalidateAfterFinalizeError(queryClient: QueryClient, sessionId: number, error: unknown): Promise<void> {
  if (isOutcomeUnknown(error)) return refreshStatusChange(queryClient, finalizeTargets(sessionId))
  const code = isApiError(error) ? error.code : undefined
  // 이미 확정됐거나 상태가 달라졌다. 확정 시각은 응답에 없으므로 직접 쓰지 않고 다시 불러온다.
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FINALIZABLE) return refreshStatusChange(queryClient, finalizeTargets(sessionId))
  // 아직 끝나지 않은 조치가 있다. 화면의 조치 현황이 지난 값이다.
  if (code === ERROR_CODE.SCAN_REVIEW_INCOMPLETE || code === ERROR_CODE.SCAN_MISPLACEMENT_INCOMPLETE) {
    return refresh(queryClient, [reviewsTarget(sessionId), misplacementsTarget(sessionId), actionSummaryTarget(sessionId)])
  }
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FOUND) return refresh(queryClient, [sessionTarget(sessionId)])
  return Promise.resolve()
}

const codeOf = (error: unknown) => (isApiError(error) ? error.code : undefined)

/**
 * 가치평가가 끝난(완료·일부 실패·실패) 것을 확인한 뒤의 갱신. 평가 결과와 폐기 검토 후보에서 나오는 화면을 다시 받는다:
 * 회차 상세의 평가 결과, 서가 배치도·서가 상세·상태별 목록(후보와 조치), 홈. 도서의 위치와 점검 결과는 평가와 무관해 두지 않는다.
 */
export function invalidateAfterEvaluationEnd(queryClient: QueryClient, sessionId: number): Promise<void> {
  const targets: Target[] = [
    { queryKey: scanKeys.allDisposalCandidates() },
    { queryKey: disposalKeys.allEvaluations() },
    { queryKey: disposalKeys.allDecisions() },
    { queryKey: ['home'] },
  ]
  void sessionId
  return refresh(queryClient, targets)
}

/**
 * 가치평가 재시도 실패 뒤의 갱신. 결과를 알 수 없거나 상태가 서버와 달랐으면 POST를 다시 보내지 않고 상태만 다시 조회한다.
 * 확정되지 않은 회차로 확인되면 회차도 다시 받는다.
 */
export function invalidateAfterEvaluationRetryError(
  queryClient: QueryClient,
  sessionId: number,
  error: unknown,
): Promise<void> {
  const code = codeOf(error)
  if (code === ERROR_CODE.EVALUATION_SESSION_NOT_COMPLETED || code === ERROR_CODE.SCAN_SESSION_NOT_FOUND) {
    return refresh(queryClient, [evaluationStatusTarget(sessionId), sessionTarget(sessionId)])
  }
  const stateChanged =
    isOutcomeUnknown(error) ||
    code === ERROR_CODE.EVALUATION_JEV_IN_PROGRESS ||
    code === ERROR_CODE.EVALUATION_RUN_IN_PROGRESS ||
    code === ERROR_CODE.EVALUATION_ALREADY_COMPLETED ||
    code === ERROR_CODE.EVALUATION_LOCKED_BY_DISPOSAL
  return stateChanged ? refresh(queryClient, [evaluationStatusTarget(sessionId)]) : Promise.resolve()
}

/** 폐기 조치가 가치평가 완료 전이라는 응답 뒤의 갱신. 화면의 평가 상태가 지난 값이다. */
export function invalidateEvaluationStatus(queryClient: QueryClient, sessionId: number): Promise<void> {
  return refresh(queryClient, [evaluationStatusTarget(sessionId)])
}

/**
 * 검토 저장·취소 성공 후의 갱신. 검토 결과를 담는 조회는 회차의 검토 조회(목록, 전체, 진행 현황)와, 검토가 바뀌면
 * 무효가 될 수 있는 오배치 조치다. 이 관측의 조치는 다시 받기 전까지 유효하다고 보지 않는다.
 * 관측 목록·상세와 분석 요약은 자동 분석 결과라 바뀌지 않고, 도서 위치는 회차를 확정할 때 반영된다.
 */
export function invalidateAfterReviewChange(
  queryClient: QueryClient,
  sessionId: number,
  observationId: number,
): Promise<void> {
  const targets = [reviewsTarget(sessionId), misplacementsTarget(sessionId), actionSummaryTarget(sessionId)]
  return refresh(queryClient, targets, () => writeDecision(queryClient, sessionId, observationId))
}

/**
 * 검토 저장·취소 실패 후의 갱신. 결과를 알 수 없거나 서버의 검토 결과가 바뀐 것을 확인했으면, 받아 둔 검토 결과를
 * 지우고 다시 받는다. 다시 받는 데 성공하기 전까지 화면은 검토 결과를 모르는 것으로 보인다(지난 값을 지금 값처럼
 * 보이지 않는다). 그 밖의 보내지 않은 요청은 바꾸지 않는다.
 */
export function invalidateAfterReviewError(
  queryClient: QueryClient,
  sessionId: number,
  observationId: number,
  error: unknown,
): Promise<void> {
  if (isOutcomeUnknown(error) || codeOf(error) === REVIEW_STALE_CODE) {
    writeDecision(queryClient, sessionId, observationId)
    void refresh(queryClient, [misplacementsTarget(sessionId), actionSummaryTarget(sessionId)]).catch(() => {})
    return queryClient.resetQueries(reviewsTarget(sessionId))
  }
  switch (codeOf(error)) {
    case ERROR_CODE.SCAN_SESSION_NOT_FOUND:
    case ERROR_CODE.REVIEW_SESSION_NOT_OPEN:
      return invalidateAfterStatusConflict(queryClient, sessionId)
    case ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND:
    case ERROR_CODE.REVIEW_NOT_FOUND:
    case ERROR_CODE.REVIEW_NOT_REQUIRED:
    case ERROR_CODE.REVIEW_BOOK_ALREADY_ASSIGNED:
      return refresh(queryClient, [
        reviewsTarget(sessionId),
        actionSummaryTarget(sessionId),
        { queryKey: scanKeys.observation(sessionId, observationId), exact: true },
      ])
    case ERROR_CODE.BOOK_NOT_FOUND:
      return refresh(queryClient, [{ queryKey: bookKeys.all() }])
    default:
      return Promise.resolve()
  }
}

/** 오배치 조치 저장 성공 후의 갱신. 저장한 기록을 먼저 반영한다. 도서 원장은 회차를 확정할 때 바뀐다. */
export function invalidateAfterMisplacementChange(queryClient: QueryClient, saved: MisplacementDecision): Promise<void> {
  const { sessionId, observationId } = saved
  return refresh(queryClient, [misplacementsTarget(sessionId), actionSummaryTarget(sessionId)], () =>
    writeDecision(queryClient, sessionId, observationId, saved),
  )
}

/**
 * 오배치 조치 저장 실패 후의 갱신. 결과를 알 수 없으면 저장됐을 수 있으므로 조치 기록을 다시 받는다. 거절됐으면 오류가
 * 알려 주는 범위를 다시 받는다. 그 밖의 보내지 않은 요청은 바꾸지 않는다.
 */
export function invalidateAfterMisplacementError(
  queryClient: QueryClient,
  sessionId: number,
  observationId: number,
  error: unknown,
): Promise<void> {
  const decisions = misplacementsTarget(sessionId)
  if (isOutcomeUnknown(error) || codeOf(error) === MISPLACEMENT_DONE_CODE) {
    return refresh(queryClient, [decisions, actionSummaryTarget(sessionId)])
  }
  if (codeOf(error) === REVIEW_STALE_CODE) return invalidateAfterReviewError(queryClient, sessionId, observationId, error)
  switch (codeOf(error)) {
    case ERROR_CODE.SCAN_SESSION_NOT_FOUND:
    case ERROR_CODE.MISPLACEMENT_SESSION_NOT_OPEN:
      return invalidateAfterStatusConflict(queryClient, sessionId)
    case ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND:
    case ERROR_CODE.MISPLACEMENT_NOT_TARGET:
    case ERROR_CODE.MISPLACEMENT_NO_EXPECTED_SHELF:
    case ERROR_CODE.BOOK_NOT_FOUND:
      return refresh(queryClient, [
        decisions,
        reviewsTarget(sessionId),
        actionSummaryTarget(sessionId),
        { queryKey: scanKeys.sessionShelfObservations(sessionId) },
        { queryKey: bookKeys.all() },
      ])
    default:
      return Promise.resolve()
  }
}

/**
 * 소재불명 확인 저장 후의 갱신. 후보의 상태·메모가 바뀐다. 「찾음」(bookChanged)은 도서의 현재 서가와 상태도 바꾸므로
 * 관측의 도서 정보, 서가별 도서 수, 폐기 검토 후보의 서가, 도서 정보도 다시 받는다.
 */
export function invalidateAfterMissingReview(
  queryClient: QueryClient,
  sessionId: number,
  bookChanged = false,
): Promise<void> {
  const targets: Target[] = [{ queryKey: scanKeys.sessionMissingCandidates(sessionId) }]
  if (bookChanged) {
    targets.push(
      { queryKey: scanKeys.allShelfObservations() },
      { queryKey: scanKeys.allObservations() },
      { queryKey: scanKeys.allDisposalCandidates() },
      { queryKey: scanKeys.allShelves() },
      { queryKey: bookKeys.all() },
      { queryKey: disposalKeys.allEvaluations() },
      { queryKey: ['home'] },
    )
  }
  return refresh(queryClient, targets)
}

export function invalidateAfterMissingReviewError(
  queryClient: QueryClient,
  sessionId: number,
  error: unknown,
  bookChanged = false,
): Promise<void> {
  const code = codeOf(error)
  // 도서의 서가·상태가 달라져 거절된 경우(정상 배치 서가 변경, 더 최근 점검 등)는 화면의 도서 정보가 지난 값이다.
  const bookStale =
    code === ERROR_CODE.MISSING_EXPECTED_SHELF_CHANGED ||
    code === ERROR_CODE.MISSING_CANDIDATE_OUTDATED ||
    code === ERROR_CODE.MISSING_BOOK_NOT_RESTORABLE ||
    code === ERROR_CODE.MISSING_BOOK_NO_EXPECTED_SHELF
  const stale =
    isOutcomeUnknown(error) ||
    code === ERROR_CODE.MISSING_CANDIDATE_NOT_FOUND ||
    code === MISSING_STALE_CODE ||
    bookStale
  return stale ? invalidateAfterMissingReview(queryClient, sessionId, bookChanged || bookStale) : Promise.resolve()
}

/** 오손 기록 등록 후의 갱신. 도서의 상태와 기존 평가 결과는 바뀌지 않는다. */
export function invalidateAfterConditionReport(queryClient: QueryClient, bookId: number): Promise<void> {
  return refresh(queryClient, [{ queryKey: bookKeys.conditionReports(bookId), exact: true }])
}

export function invalidateAfterConditionReportError(
  queryClient: QueryClient,
  bookId: number,
  scanSessionId: number | null | undefined,
  error: unknown,
): Promise<void> {
  if (isOutcomeUnknown(error)) return invalidateAfterConditionReport(queryClient, bookId)
  if (codeOf(error) === ERROR_CODE.BOOK_NOT_FOUND) return refresh(queryClient, [{ queryKey: bookKeys.all() }])
  if (codeOf(error) === ERROR_CODE.SCAN_SESSION_NOT_FOUND && scanSessionId != null) {
    return invalidateAfterStatusConflict(queryClient, scanSessionId)
  }
  return Promise.resolve()
}
