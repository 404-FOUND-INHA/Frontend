import { useQueries } from '@tanstack/react-query'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { toSource } from './shelfMapModel'
import type { RoundFailure } from './useShelfRoundData'

// 배치도에서 정상 건수를 정하는 데 필요한 서가의 관측 조회. 서가 상세와 같은 조회(키)라 받아 둔 결과를 함께 쓴다.

/**
 * needed의 서가는 조회하고, 나머지 cached의 서가는 요청하지 않고 받아 둔 결과만 읽는다(분석과의 대조에 쓴다).
 * 어느 서가가 필요한지는 observationShelfIds(shelfMapModel.ts)가 정한다.
 */
export function shelfObservationQueries(sessionId: number, needed: readonly number[], cached: readonly number[]) {
  return [...new Set([...needed, ...cached])].map((shelfId) => {
    const options = shelfObservationsQueryOptions(sessionId, shelfId)
    const isNeeded = needed.includes(shelfId)
    return { shelfId, needed: isNeeded, options: isNeeded ? options : { ...options, enabled: false } }
  })
}

export function useShelfObservationSources(sessionId: number, needed: readonly number[], cached: readonly number[]) {
  const shelves = shelfObservationQueries(sessionId, needed, cached)
  const results = useQueries({ queries: shelves.map(({ options }) => options) })
  const queries = results.map((query, index) => ({ query, ...shelves[index] }))
  // 필요하지 않은 서가는 받아 둔 결과가 있을 때만 다룬다.
  const used = queries.filter(({ needed, query }) => needed || query.data !== undefined)
  const required = used.filter(({ needed }) => needed).map(({ query }) => query)
  const refetch = (targets: typeof results) => {
    for (const query of targets) void query.refetch({ cancelRefetch: false })
  }
  // 받아 둔 결과만 읽는 서가도 실패(상세에서의 재조회 등)를 알리고 다시 시도한다. 실패하지 않으면 요청하지 않는다.
  const failed = used.filter(({ query }) => query.isError).map(({ query }) => query)
  // 서가가 여럿이어도 안내는 처음부터 받지 못한 것과 이전 결과가 있는 것으로 한 번씩만 알린다.
  const failures: RoundFailure[] = [false, true].flatMap((stale) => {
    const group = failed.filter((query) => (query.data !== undefined) === stale)
    if (group.length === 0) return []
    const busy = group.some((query) => query.isFetching)
    return [{ label: '관측 도서', stale, busy, retry: () => refetch(group) }]
  })

  return {
    sources: new Map(used.map(({ shelfId, query }) => [shelfId, toSource(query)])),
    loading: required.some((query) => query.isPending),
    failures,
    retryFailed: () => refetch(failed),
    /** 해당 서가에서 쓰고 있는 관측을 성공한 것까지 다시 조회한다. 조회하지 않던 서가는 새로 요청하지 않는다. */
    refetchShelves: (targets: readonly number[]) =>
      refetch(used.filter(({ shelfId }) => targets.includes(shelfId)).map(({ query }) => query)),
  }
}
