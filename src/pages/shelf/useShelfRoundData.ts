import { useQuery } from '@tanstack/react-query'
import { allDisposalDecisionsQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { useAllMissingCandidates } from '@/hooks/scan/useAllMissingCandidates'
import { useAllScanReviews } from '@/hooks/scan/useAllScanReviews'
import { useDisposalCandidates } from '@/hooks/scan/useDisposalCandidates'
import { useDisposalCandidatesByShelf } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { useMisplacements } from '@/hooks/scan/useMisplacements'
import { useScanAnalysis } from '@/hooks/scan/useScanAnalysis'
import { useShelves } from '@/hooks/scan/useShelves'
import type { ScanSessionResponse } from '@/types/scan/api'
import { NOT_PRODUCED, toSource, type ShelfMapEntry, type Source } from './shelfMapModel'

// 한 자료실과 기준 회차의 서가 점검 현황 조회. 배치도와 서가 상세가 같은 조회와 같은 정책을 쓴다.

/** 기준 회차. none: 점검 이력이 없다. loading·error: 기준 회차를 아직 정하지 못했다. */
export type MapBasis = { status: 'ready'; session: ScanSessionResponse } | { status: 'none' | 'loading' | 'error' }

/** 화면에서 따로 조회하다 실패한 정보 */
export interface MapProblem {
  label: string
  /** 받아 둔 값을 보여 주는 중인가 */
  stale: boolean
  retry: () => void
}

/** 실패 안내에 보여 줄 항목 */
export interface RoundFailure extends MapProblem {
  busy: boolean
}

export interface TrackedQuery {
  data: unknown
  isError: boolean
  isFetching: boolean
  refetch: (options: { cancelRefetch: boolean }) => unknown
}

/** 실패한 조회를 안내 항목으로 바꾼다. */
export function failureOf(label: string, query: TrackedQuery): RoundFailure {
  return {
    label,
    stale: query.data !== undefined,
    busy: query.isFetching,
    retry: () => void query.refetch({ cancelRefetch: false }),
  }
}

/** 받은 결과가 서로 맞지 않아 정상 건수를 정하지 못한 서가가 있으면, 다시 조회할 수 있게 알린다. */
export function mismatchFailures(
  entries: readonly ShelfMapEntry[],
  refetch: (shelfIds: number[]) => void,
): RoundFailure[] {
  const shelfIds = entries.filter((entry) => entry.normal === 'mismatch').map((entry) => entry.shelfId)
  if (shelfIds.length === 0) return []
  return [{ label: '정상 도서 집계', stale: false, busy: false, retry: () => refetch(shelfIds) }]
}

/** problems는 화면에서 따로 조회하다 실패한 정보로, 실패 안내와 재시도에 함께 담는다. */
export function useShelfRoundData(zone: string, basis: MapBasis, problems: readonly MapProblem[]) {
  const session = basis.status === 'ready' ? basis.session : null
  // 후보는 확정한 회차에만 있다. 조회하지 않을 때는 NaN을 넘긴다.
  const completedId = session?.status === 'COMPLETED' ? session.id : Number.NaN
  const shelvesQuery = useShelves({ zone, includeInactive: true })
  const analysisQuery = useScanAnalysis(session?.id ?? Number.NaN)
  const reviewsQuery = useAllScanReviews(session?.id ?? Number.NaN)
  const decisionsQuery = useMisplacements(session?.id ?? Number.NaN)
  const missingQuery = useAllMissingCandidates(completedId)
  const disposalQuery = useDisposalCandidatesByShelf(completedId)
  const evaluationQuery = useDisposalCandidates(completedId)
  // 조치 목록에는 회차 조건이 없어 자료실의 조치를 모두 받아 이 회차의 것만 쓴다.
  const disposalDecisionsQuery = useQuery({
    ...allDisposalDecisionsQueryOptions(undefined, zone),
    enabled: !Number.isNaN(completedId),
  })

  // 조회하지 않는 분류: 이력이 없거나 확정 전이면 산출 대상이 아니고, 기준 회차를 모르면 로딩·오류다.
  const idle: Source<never> =
    basis.status === 'loading' || basis.status === 'error' ? { status: basis.status } : NOT_PRODUCED
  const candidateSource = <T,>(query: { data: T | undefined; isError: boolean; error: unknown }): Source<T> =>
    Number.isNaN(completedId) ? idle : toSource(query)

  const analysis = session ? toSource(analysisQuery) : idle
  const reviews = session ? toSource(reviewsQuery) : idle
  const finalized = session?.status === 'COMPLETED'
  const decisions = session ? toSource(decisionsQuery) : idle
  const missing = candidateSource(missingQuery)
  const disposal = candidateSource(disposalQuery)
  const evaluationRead = candidateSource({
    data: evaluationQuery.data?.summary,
    isError: evaluationQuery.isError,
    error: evaluationQuery.error,
  })
  // 상세 화면의 "더보기" 실패는 받아 둔 평가 현황에 영향이 없다.
  // 회차가 없다는 응답은 어느 페이지에서 받아도 우선하므로 ready가 아니라 여기에 해당하지 않는다.
  const nextPageOnly = evaluationQuery.isFetchNextPageError && evaluationRead.status === 'ready'
  const evaluation = nextPageOnly ? { ...evaluationRead, stale: false } : evaluationRead
  const shelves = toSource(shelvesQuery)
  const disposalDecisions = candidateSource({
    data: disposalDecisionsQuery.data?.items.filter((d) => d.sessionId === completedId),
    isError: disposalDecisionsQuery.isError,
    error: disposalDecisionsQuery.error,
  })

  const tracked: [label: string, query: TrackedQuery, failed: boolean][] = [
    ['서가 목록', shelvesQuery, shelvesQuery.isError],
    ['자동 분석 결과', analysisQuery, session !== null && analysisQuery.isError],
    ['사서 검토 결과', reviewsQuery, session !== null && reviewsQuery.isError],
    ['오배치 조치 결과', decisionsQuery, session !== null && decisionsQuery.isError],
    ['소재불명 후보', missingQuery, !Number.isNaN(completedId) && missingQuery.isError],
    ['폐기 검토 후보', disposalQuery, !Number.isNaN(completedId) && disposalQuery.isError],
    ['가치평가 현황', evaluationQuery, !Number.isNaN(completedId) && evaluationQuery.isError && !nextPageOnly],
    ['폐기 조치 결과', disposalDecisionsQuery, !Number.isNaN(completedId) && disposalDecisionsQuery.isError],
  ]
  const failures: RoundFailure[] = [
    ...problems.map((problem) => ({ ...problem, busy: false })),
    ...tracked.filter(([, , failed]) => failed).map(([label, query]) => failureOf(label, query)),
  ]
  /** 실패한 조회와 화면의 실패를 모두 다시 요청한다. */
  const retryFailed = () => {
    for (const [, query, failed] of tracked) if (failed) void query.refetch({ cancelRefetch: false })
    for (const problem of problems) problem.retry()
  }

  /**
   * 정상 건수를 정하는 조회가 서로 맞지 않을 때, 성공한 것까지 다시 조회한다. 후보 목록과 평가 현황은 함께 받는다.
   * refetch()는 조회하지 않기로 한(enabled: false) 조회도 실행하므로, 요청할 회차 ID가 있는 것만 부른다.
   */
  const refetchNormalSources = () => {
    const sessionId = session?.id ?? Number.NaN
    const sources: [query: TrackedQuery, id: number][] = [
      [analysisQuery, sessionId],
      [reviewsQuery, sessionId],
      [decisionsQuery, sessionId],
      [disposalQuery, completedId],
      [evaluationQuery, completedId],
    ]
    for (const [query, id] of sources) if (isRequestableId(id)) void query.refetch({ cancelRefetch: false })
  }

  return {
    shelvesQuery,
    shelves,
    analysis,
    reviews,
    finalized,
    missing,
    disposal,
    evaluation,
    decisions,
    disposalDecisions,
    failures,
    retryFailed,
    refetchNormalSources,
  }
}
