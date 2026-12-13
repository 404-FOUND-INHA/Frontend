import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { getEvaluationOutcome } from '@/pages/scan/scanResultsView'
import type {
  AnalysisCounts,
  ScanAnalysisResponse,
  ShelfObservationsResponse,
} from '@/types/scan/analysis'
import type { EvaluationSummary, ShelfCandidatesResponse } from '@/types/scan/evaluation'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import type { ReviewItem } from '@/types/scan/review'
import type { ShelfResponse } from '@/types/scan/shelf'
import { summarizeObservations, type ShelfDecision, type ShelfStatusResponse, type ShelfObservationSummary } from '@/types/scan/shelfStatus'
import type { MisplacementDecision } from '@/types/scan/misplacement'
import { findRelocation, relocationsOf, type Relocations } from './actions/misplaced/misplacedRecords'
import { disposalDecisionsOf, disposalStateOf, type DisposalDecisions } from './disposalState'
import { displayStatusOf, shelfStatusCounts, type ShelfStatusCounts } from './observationStatus'

// 서가 배치도의 서가별 표시 모델(순수 함수). 점검 결과, 소재불명 후보, 폐기 검토 후보는 서로 다른 기준의
// 분류라 따로 판단하고, 한 분류를 알 수 없어도 나머지는 표시한다. 좌표의 해석은 여기서 하지 않는다.
//   - 점검 결과: 그 회차에서 관측한 서가. 자동 분석에 사서 검토 결과를 겹친 상태다. (observationStatus.ts)
//   - 소재불명 후보: 후보를 만든 시점의 예상 서가
//   - 폐기 검토 후보: 조회 시점의 도서 원장의 현재 서가 (대상 서가가 아니거나 관측이 0건이어도 있을 수 있다)

/** 조회 한 건의 상태. stale은 재조회에 실패해 받아 둔 값을 보여 주는 경우다. */
export type Source<T> =
  | { status: 'ready'; data: T; stale: boolean }
  | { status: 'loading' | 'error' | 'sessionMissing' }
  /** 조회 대상이 아니다: 확정 전 회차의 후보, 점검 이력이 없는 자료실 */
  | { status: 'notProduced' }

/** 값을 받아 둔 조회 */
export type ReadySource<T> = Extract<Source<T>, { status: 'ready' }>

export const NOT_PRODUCED = { status: 'notProduced' } as const

/** TanStack Query 결과를 모델의 입력으로 바꾼다. 조회하지 않는 분류는 이 함수 대신 NOT_PRODUCED를 쓴다. */
export function toSource<T>(query: { data: T | undefined; isError: boolean; error: unknown }): Source<T> {
  // 회차가 없다는 명시적인 응답은 캐시가 있어도 이전 결과를 보여 주지 않는다.
  const { error } = query
  if (query.isError && isApiError(error) && error.status === 404 && error.code === ERROR_CODE.SCAN_SESSION_NOT_FOUND) {
    return { status: 'sessionMissing' }
  }
  if (query.data !== undefined) return { status: 'ready', data: query.data, stale: query.isError }
  return { status: query.isError ? 'error' : 'loading' }
}

export interface ShelfMapSources {
  /** zone의 서가(비활성 포함). 최초 조회의 로딩과 실패는 화면이 처리하고, 서가를 받은 뒤의 상태를 넘긴다. */
  shelves: ReadySource<readonly ShelfResponse[]>
  analysis: Source<ScanAnalysisResponse>
  /** 회차의 검토 대상 전체와 각 검토 결과 */
  reviews: Source<readonly ReviewItem[]>
  /** 확정한 회차인가 */
  finalized: boolean
  missing: Source<readonly MissingCandidateResponse[]>
  disposal: Source<ShelfCandidatesResponse>
  /** 회차 전체의 평가 현황 */
  evaluation: Source<EvaluationSummary>
  /** 배치도는 서가별 상세 관측을 내려받지 않고 회차 요약으로 정상 건수를 계산한다. */
  observationSummary?: Source<ShelfStatusResponse['shelves']>
  /** 상세나 상태 목록에서 이미 받은 관측은 분석과 대조한다. */
  observations: ReadonlyMap<number, Source<ShelfObservationsResponse>>
  /** 회차의 오배치 조치 기록. 유효한 이동 완료는 정상으로 센다. 없으면 조치 기록이 없는 것이다. */
  decisions?: Source<readonly MisplacementDecision[]>
  /** 회차의 폐기 조치. 유지·폐기 대상 선정을 마친 후보는 폐기 검토로 세지 않는다. 없으면 조치가 없는 것이다. */
  disposalDecisions?: Source<readonly ShelfDecision[]>
}

/**
 * 서가 화면의 정상 건수: 정상으로 판정한 관측(사서의 정상 확정 포함) 가운데 도서가 폐기 검토 후보가 아닌 것.
 * 검토 결과나 후보와의 겹침을 확인하지 못하면 건수가 아니다. loading: 조회 중, error: 조회 실패,
 * mismatch: 받은 분석·검토·후보·평가 현황·관측이 서로 맞지 않는다.
 */
export type NormalCount = number | 'loading' | 'error' | 'mismatch'

/**
 * notTargeted: 회차의 점검 대상이 아니다. waiting: 결과 수신 대기. noObservation: 수신했고 관측 0건.
 * observed: 관측 있음. unknown: 분석 결과를 몰라 대상인지 알 수 없다. noSession: 기준 회차가 없다.
 */
export type ShelfInspection = 'notTargeted' | 'waiting' | 'noObservation' | 'observed' | 'unknown' | 'noSession'

export type ShelfMarker = 'normal' | 'misplaced' | 'reviewRequired' | 'missing' | 'disposal'

export interface ShelfMapEntry {
  shelfId: number
  shelfCode: string
  /** 서가 조회 결과. 점검 대상이지만 이 자료실의 서가 조회에 없으면 null */
  shelf: ShelfResponse | null
  /** 지도 좌표가 모두 있는가. false인 서가는 지도에 놓지 않는다. */
  placed: boolean
  inspection: ShelfInspection
  /** 이 서가에서 관측한 표시 상태별 건수. 대상 서가가 아니거나 수신 전이거나 분석 결과를 모르면 null */
  counts: ShelfStatusCounts | null
  /**
   * 이 서가가 예상 서가인 소재불명 후보. total은 아직 종결하지 않은 권수, closed는 찾음·종결로 조치를 마친 권수다.
   * 알 수 없으면 null (0권과 다르다)
   */
  missing: { total: number; closed: number } | null
  /** 이 서가가 현재 서가인 폐기 검토 후보 중 조치 전인 권수. 알 수 없으면 null (0권과 다르다) */
  disposal: number | null
  /** 이 서가가 현재 서가이고 폐기 대상으로 선정한 권수. 조치를 모르면 0이다. */
  disposalSelected: number
  /** 화면에 보여 주는 정상 건수. counts가 없으면 null. 판정 정상 건수(counts.normal)와 다를 수 있다. */
  normal: NormalCount | null
  /** 정상 건수에서 뺀 후보 도서 가운데 현재 서가가 이 서가가 아닌 권수. 확인한 것만 센다. */
  movedCandidates: number
  markers: ShelfMarker[]
}

/**
 * 회차의 가치평가 상태. none: 저장된 평가가 없다. partial: 일부 도서가 평가 불가. complete: 평가 불가 없음.
 */
export type ShelfMapEvaluation =
  | 'notProduced'
  | 'loading'
  | 'error'
  | 'none'
  | 'allNotEvaluable'
  | 'partial'
  | 'complete'

/** 이 배치도의 어느 서가에도 담지 못한 후보 수. outside: 다른 서가, unassigned: 서가 미지정 */
export interface OffMapCandidates {
  outside: number
  unassigned: number
}

export type ShelfMapModel =
  /** 회차가 없다. 아무것도 보여 주지 않는다. */
  | { kind: 'sessionMissing' }
  | {
      kind: 'map'
      entries: ShelfMapEntry[]
      evaluation: ShelfMapEvaluation
      /** 폐기 검토 후보 목록이 전부라고 확인됐는가. false면 목록에 없는 도서를 후보가 아니라고 할 수 없다. */
      candidatesVerified: boolean
      /** 알 수 없으면 null */
      offMap: { missing: OffMapCandidates | null; disposal: OffMapCandidates | null }
    }

export const CLOSED_STATUSES: ReadonlySet<string> = new Set(['FOUND', 'RESOLVED'])

function evaluationOf(source: Source<EvaluationSummary>): ShelfMapEvaluation {
  if (source.status !== 'ready') return source.status === 'sessionMissing' ? 'error' : source.status
  const outcome = getEvaluationOutcome(source.data)
  if (outcome === 'none' || outcome === 'allNotEvaluable') return outcome
  return source.data.notEvaluable > 0 ? 'partial' : 'complete'
}

/** 서가별 후보 수. 서가가 없는 후보는 null에 모은다. */
function countByShelf<T>(items: readonly T[], shelfIdOf: (item: T) => number | null, countOf: (item: T) => number) {
  const counts = new Map<number | null, number>()
  for (const item of items) {
    const id = shelfIdOf(item)
    counts.set(id, (counts.get(id) ?? 0) + countOf(item))
  }
  return counts
}

function offMapOf(counts: Map<number | null, number>, shown: Set<number>): OffMapCandidates {
  let outside = 0
  for (const [shelfId, count] of counts) if (shelfId !== null && !shown.has(shelfId)) outside += count
  return { outside, unassigned: counts.get(null) ?? 0 }
}

/** 후보 도서별 현재 서가. 도서 목록이 회차 전체의 후보 수와 맞지 않으면 null이며 비교에 쓰지 않는다. */
function candidateShelves({ shelves, totalCandidates }: ShelfCandidatesResponse): Map<number, number | null> | null {
  const books = new Map(
    shelves.flatMap((group) => group.books.map((book) => [book.bookId, group.shelf?.shelfId ?? null] as const)),
  )
  return books.size === totalCandidates ? books : null
}

/**
 * 전부라고 확인한 후보 목록(도서별 현재 서가). 목록을 받지 못했거나, 목록이 후보 수와 맞지 않거나, 평가 현황의
 * 폐기 검토 수(후보 목록과 같은 범위: 회차의 폐기 검토 도서 전체)와 다르면 null이다. 빈 목록은 후보가 0권이다.
 */
function verifiedCandidates(
  disposal: Source<ShelfCandidatesResponse>,
  evaluation: Source<EvaluationSummary>,
): Map<number, number | null> | null {
  if (disposal.status !== 'ready') return null
  const books = candidateShelves(disposal.data)
  return books && evaluation.status === 'ready' && evaluation.data.disposalReview !== books.size ? null : books
}

/** 한 서가에서 발견한 관측의 조치 기록 */
function relocationsAt(decisions: ShelfMapSources['decisions'], shelfId: number): Relocations {
  const all = relocationsOf(decisions)
  return all === 'unknown' ? all : all.filter((d) => d.detectedShelf?.shelfId === shelfId)
}

const reviewMap = (items: readonly ReviewItem[]) => new Map(items.map((item) => [item.observationId, item]))

/**
 * 자동 정상은 ID만 사용하고 사서의 검토·이동 결과를 반영한다. 같은 책을 여러 번 관측해도
 * 건수를 유지한다. 분석·검토와 맞지 않거나 정상 도서를 식별할 수 없으면 null이다.
 */
function resolvedNormalIds(
  { normalBookIds, exceptions }: ShelfObservationSummary,
  automatic: AnalysisCounts,
  items: readonly ReviewItem[],
  judged: number,
  finalized: boolean,
  relocations: Relocations,
): number[] | null {
  const targets = new Set(exceptions.filter((o) => o.analysisStatus === 'REVIEW_REQUIRED').map((o) => o.observationId))
  if (
    normalBookIds.length + exceptions.length !== automatic.total ||
    normalBookIds.length !== automatic.normal ||
    exceptions.filter((o) => o.analysisStatus === 'MISPLACED').length !== automatic.misplaced ||
    targets.size !== automatic.reviewRequired ||
    !items.every((item) => targets.has(item.observationId))
  ) return null

  const ids = [...normalBookIds]
  const reviewed = reviewMap(items)
  for (const o of exceptions) {
    const item = reviewed.get(o.observationId)
    const status = displayStatusOf(o.analysisStatus, item, finalized)
    const bookId = o.analysisStatus === 'REVIEW_REQUIRED' ? item?.review?.finalBook?.bookId : o.bookId
    if (status === 'NORMAL' || (status === 'MISPLACED' && relocations !== 'unknown' &&
      findRelocation(relocations, { observationId: o.observationId, bookId: bookId ?? undefined }))) {
      ids.push(bookId ?? null)
    }
  }
  return ids.length === judged && ids.every((id) => id !== null) ? ids : null
}

/**
 * 한 서가의 화면 정상 건수. 판정 정상 관측을 도서 ID로 후보와 비교한다(검토한 관측은 확정한 도서).
 * 후보 수를 빼지 않는다. 후보에는 오배치 도서나 다른 서가에서 관측한 도서가 있다.
 */
function normalCountOf(
  shelfId: number,
  counts: ShelfStatusCounts,
  automatic: AnalysisCounts,
  items: readonly ReviewItem[],
  { reviews, finalized, disposal, observations, observationSummary, decisions, disposalDecisions }: ShelfMapSources,
  actions: DisposalDecisions,
  /** verifiedCandidates의 결과 */
  candidates: ReadonlyMap<number, number | null> | null,
): { normal: NormalCount; movedCandidates: number } {
  const unknown = (normal: NormalCount) => ({ normal, movedCandidates: 0 })
  const judged = counts.normal
  const relocations = relocationsAt(decisions, shelfId)
  const source = observations.get(shelfId)
  const summary = source?.status === 'ready'
    ? summarizeObservations(source.data.observations)
    : observationSummary?.status === 'ready' ? observationSummary.data[shelfId] : undefined
  const bookIds = summary && resolvedNormalIds(summary, automatic, items, judged, finalized, relocations)
  if (bookIds === null) return unknown('mismatch')
  // 검토 대상의 결과나 조치 기록을 모르면 정상이 몇 건인지 정할 수 없다. 검토 필요는 아는 결과다.
  if (counts.unconfirmed > 0) {
    const pending = [reviews, decisions].find((s) => s?.status === 'loading' || s?.status === 'error')?.status
    return unknown(pending === 'loading' || pending === 'error' ? pending : 'mismatch')
  }
  // 확정 전에는 폐기 검토 후보를 산출하지 않는다.
  if (judged === 0 || !finalized || disposal.status === 'notProduced') return unknown(judged)
  if (disposal.status !== 'ready') return unknown(disposal.status === 'loading' ? 'loading' : 'error')
  if (!candidates) return unknown('mismatch')
  if (candidates.size === 0) return unknown(judged)

  if (!bookIds) {
    if (observationSummary?.status === 'ready') return unknown('mismatch')
    if (observationSummary?.status === 'error' || source?.status === 'error') return unknown('error')
    return unknown('loading')
  }

  // 후보의 조치를 모르면 유지로 정상이 됐는지 알 수 없다.
  if (actions === 'unknown' && bookIds.some((id) => candidates.has(id))) {
    return unknown(disposalDecisions?.status === 'loading' ? 'loading' : 'error')
  }
  // 유지한 후보는 정상이다. 조치 전과 폐기 대상은 정상으로 세지 않는다.
  const excluded = bookIds.filter((id) => candidates.has(id) && disposalStateOf(id, actions) !== 'kept')
  return {
    normal: bookIds.length - excluded.length,
    movedCandidates: new Set(
      excluded.filter((id) => disposalStateOf(id, actions) === 'pending' && candidates.get(id) !== shelfId),
    ).size,
  }
}

export function buildShelfMapModel(sources: ShelfMapSources, floorNo?: number | null): ShelfMapModel {
  const { shelves, analysis, reviews, finalized, missing, disposal, evaluation, observations } = sources
  const reads: Source<unknown>[] = [analysis, reviews, missing, disposal, evaluation, ...observations.values()]
  if (sources.decisions) reads.push(sources.decisions)
  if (sources.disposalDecisions) reads.push(sources.disposalDecisions)
  if (sources.observationSummary) reads.push(sources.observationSummary)
  if (reads.some((source) => source.status === 'sessionMissing')) {
    return { kind: 'sessionMissing' }
  }

  const targets = new Map(analysis.status === 'ready' ? analysis.data.shelves.map((s) => [s.shelfId, s]) : [])
  const missingCounts =
    missing.status === 'ready'
      ? countByShelf(missing.data, (c) => c.expectedShelfId, (c) => (CLOSED_STATUSES.has(c.status) ? 0 : 1))
      : null
  const closedCounts =
    missing.status === 'ready'
      ? countByShelf(missing.data, (c) => c.expectedShelfId, (c) => (CLOSED_STATUSES.has(c.status) ? 1 : 0))
      : null
  const actions = disposalDecisionsOf(sources.disposalDecisions)
  /** 서가별 후보 중 주어진 상태의 권수. 조치를 모르면 후보가 있는 서가의 값은 알 수 없다. */
  const disposalCountsBy = (state: 'pending' | 'selected') =>
    disposal.status === 'ready'
      ? countByShelf(
          disposal.data.shelves,
          (g) => g.shelf?.shelfId ?? null,
          (g) => g.books.filter((book) => disposalStateOf(book.bookId, actions) === state).length,
        )
      : null
  const disposalTotals =
    disposal.status === 'ready'
      ? countByShelf(disposal.data.shelves, (g) => g.shelf?.shelfId ?? null, (g) => g.candidateCount)
      : null
  const disposalCounts = disposalCountsBy('pending')
  const selectedCounts = disposalCountsBy('selected')
  const evaluationState = evaluationOf(evaluation)
  // 평가한 결과를 확인하지 못하면(조회 중·실패, 결과 없음, 전부 평가 불가) 후보가 없는 서가를 "0권"이라 할 수 없다.
  const disposalUnjudged = evaluationState !== 'complete' && evaluationState !== 'partial'
  const reviewItems = reviews.status === 'ready' ? reviews.data : []
  // 서가마다 다시 만들지 않는다.
  const candidates = verifiedCandidates(disposal, evaluation)

  const inspectionOf = (shelfId: number): ShelfInspection => {
    if (analysis.status === 'notProduced') return 'noSession'
    if (analysis.status !== 'ready') return 'unknown'
    const target = targets.get(shelfId)
    if (!target) return 'notTargeted'
    if (target.scanStatus === 'WAITING') return 'waiting'
    return target.counts.total === 0 ? 'noObservation' : 'observed'
  }

  const entryOf = (shelfId: number, shelfCode: string, shelf: ShelfResponse | null): ShelfMapEntry => {
    const inspection = inspectionOf(shelfId)
    const received = inspection === 'observed' || inspection === 'noObservation'
    const automatic = received ? (targets.get(shelfId)?.counts ?? null) : null
    const ownReviews = reviewItems.filter((item) => item.shelfId === shelfId)
    const counts =
      automatic && shelfStatusCounts(automatic, ownReviews, finalized, relocationsAt(sources.decisions, shelfId))
    const { normal, movedCandidates } =
      automatic && counts
        ? normalCountOf(shelfId, counts, automatic, ownReviews, sources, actions, candidates)
        : { normal: null, movedCandidates: 0 }
    const missingCount = missingCounts && {
      total: missingCounts.get(shelfId) ?? 0,
      closed: closedCounts?.get(shelfId) ?? 0,
    }
    const candidatesHere = disposalTotals?.get(shelfId) ?? 0
    const disposalCount =
      disposalCounts === null || (candidatesHere === 0 && disposalUnjudged) || (candidatesHere > 0 && actions === 'unknown')
        ? null
        : (disposalCounts.get(shelfId) ?? 0)

    // 이상 분류는 확인한 것이 있으면 각각 표시한다.
    const markers: ShelfMarker[] = []
    if (counts && counts.misplaced > 0) markers.push('misplaced')
    if (counts && counts.reviewRequired > 0) markers.push('reviewRequired')
    if (missingCount && missingCount.total > 0) markers.push('missing')
    if (disposalCount !== null && disposalCount > 0) markers.push('disposal')
    // 정상은 확인한 이상이 없다는 표시다. 화면 정상(폐기 검토 후보가 아닌 정상 관측)이 있고 위의 표시가 하나도 없을 때만
    // 붙인다. 조회 중이거나 실패해 확인하지 못한 분류가 있으면 이상이 없다고 하지 않는다. 확정 전이라 산출하지 않은 후보와
    // 평가 결과가 없는 폐기 검토(미산출)는 확인 실패가 아니라서 막지 않는다.
    // 재조회에 실패해 받아 둔 값은 다른 분류처럼 그대로 쓴다(화면이 실패를 알린다).
    const missingChecked = missing.status === 'ready' || missing.status === 'notProduced'
    const disposalChecked =
      disposal.status === 'notProduced' ||
      (disposal.status === 'ready' && evaluationState !== 'loading' && evaluationState !== 'error')
    // 이 서가에서 정상으로 관측한 도서가 지금 다른 서가의 후보여도 이상 없는 서가로 표시하지 않는다.
    const clearNormal = typeof normal === 'number' && normal > 0 && movedCandidates === 0
    if (markers.length === 0 && clearNormal && counts?.unconfirmed === 0 && missingChecked && disposalChecked) {
      markers.push('normal')
    }

    return {
      shelfId,
      shelfCode,
      shelf,
      placed: shelf !== null && shelf.mapX !== null && shelf.mapY !== null,
      inspection,
      counts,
      missing: missingCount,
      disposal: disposalCount,
      disposalSelected: selectedCounts?.get(shelfId) ?? 0,
      normal,
      movedCandidates,
      markers,
    }
  }

  // 사용 중 서가, 점검 대상 서가, 후보가 있는 서가를 담는다. 그 밖의 사용하지 않는 서가는 담지 않는다.
  const listed = shelves.data.filter(
    (shelf) => (floorNo === undefined || shelf.floorNo === floorNo) &&
      (shelf.active || targets.has(shelf.id) || missingCounts?.has(shelf.id) || disposalTotals?.has(shelf.id)),
  )
  const listedIds = new Set(listed.map((shelf) => shelf.id))
  const entries = [
    ...listed.map((shelf) => entryOf(shelf.id, shelf.shelfCode, shelf)),
    ...[...targets.values()]
      .filter((target) => floorNo === undefined && !listedIds.has(target.shelfId))
      .map((target) => entryOf(target.shelfId, target.shelfCode, null)),
  ]
  const shown = new Set(entries.map((entry) => entry.shelfId))

  return {
    kind: 'map',
    entries,
    evaluation: evaluationState,
    candidatesVerified: candidates !== null,
    offMap: {
      missing: missingCounts && offMapOf(missingCounts, shown),
      disposal: disposalCounts && actions !== 'unknown' ? offMapOf(disposalCounts, shown) : null,
    },
  }
}
