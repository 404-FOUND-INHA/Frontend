import { useShelfObservations } from '@/hooks/scan/useShelfObservations'
import type { ShelfObservationsResponse } from '@/types/scan/analysis'
import { NOT_PRODUCED, buildShelfMapModel, toSource, type Source } from '../shelfMapModel'
import type { ShelfMapStatus } from '../shelfMapText'
import { failureOf, mismatchFailures, useShelfRoundData, type MapBasis, type MapProblem } from '../useShelfRoundData'
import { buildShelfDetail, type ShelfDetailModel } from './shelfDetailModel'

interface ShelfDetailArgs {
  shelfId: number
  /** 배치도의 자료실. 서가 탭은 서가의 자료실, 회차 배치도는 회차의 자료실이다. */
  zone: string
  /** 배치도에서 쓰던 기준 회차. 여기서 다시 고르지 않는다. */
  basis: MapBasis
  /** 화면에서 따로 조회하다 실패한 정보 */
  problems?: readonly MapProblem[]
}

/**
 * 서가 하나의 상세. 배치도와 같은 조회와 서가별 집계를 쓰고, 결과를 받은 점검 대상 서가만 관측 목록을 더 조회한다.
 */
export function useShelfDetail({ shelfId, zone, basis, problems = [] }: ShelfDetailArgs) {
  const round = useShelfRoundData(zone, basis, problems)
  const { shelves, analysis, reviews, finalized, missing, disposal, evaluation, decisions, disposalDecisions } = round
  const buildMap = (observed: ReadonlyMap<number, Source<ShelfObservationsResponse>>) =>
    shelves.status === 'ready'
      ? buildShelfMapModel({
          shelves,
          analysis,
          reviews,
          finalized,
          missing,
          disposal,
          evaluation,
          observations: observed,
          observationSummary: round.observationSummary,
          decisions,
          disposalDecisions,
        })
      : null
  // 점검 대상이고 결과를 받았는지는 관측 목록 없이 정해진다. 관측을 받은 뒤 그 목록으로 서가 모델을 다시 만든다.
  const outline = buildMap(new Map())
  const inspection =
    outline?.kind === 'map' ? outline.entries.find((e) => e.shelfId === shelfId)?.inspection : undefined
  const received = inspection === 'observed' || inspection === 'noObservation'
  const observationsQuery = useShelfObservations(
    received && basis.status === 'ready' ? basis.session.id : Number.NaN,
    shelfId,
  )

  // 점검 대상인지 모르면 관측도 아직 모른다. 대상이 아니거나 수신 전, 이력 없음이면 조회하지 않는다.
  const observations: Source<ShelfObservationsResponse> = received
    ? toSource(observationsQuery)
    : inspection === 'unknown'
      ? { status: analysis.status === 'loading' ? 'loading' : 'error' }
      : NOT_PRODUCED
  const observationsFailed = received && observationsQuery.isError
  const map = buildMap(new Map([[shelfId, observations]]))
  const mismatched = mismatchFailures(
    map?.kind === 'map' ? map.entries.filter((e) => e.shelfId === shelfId) : [],
    () => {
      round.refetchNormalSources()
      void observationsQuery.refetch({ cancelRefetch: false })
    },
  )

  const model: ShelfDetailModel = buildShelfDetail(map, shelves.status === 'loading' ? 'loading' : 'error', shelfId, {
    observations,
    reviews,
    finalized,
    missing,
    disposal,
    analysisStatus: analysis.status,
    decisions,
    disposalDecisions,
  })

  /** 배치도와 같은 요약 문구를 만드는 데 필요한 조회 상태 */
  const status: ShelfMapStatus | null =
    map?.kind === 'map'
      ? {
          analysis: analysis.status,
          reviews: reviews.status,
          missing: missing.status,
          disposal: disposal.status,
          evaluation: map.evaluation,
          decisions: decisions.status,
          disposalDecisions: disposalDecisions.status,
        }
      : null

  return {
    model,
    status,
    failures: [
      ...round.failures,
      ...(observationsFailed ? [failureOf('관측 도서', observationsQuery)] : []),
      ...mismatched,
    ],
    retryFailed: () => {
      round.retryFailed()
      if (observationsFailed) void observationsQuery.refetch({ cancelRefetch: false })
    },
  }
}
