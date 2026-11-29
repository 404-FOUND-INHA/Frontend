import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { allMissingCandidatesQueryOptions } from '@/hooks/scan/useAllMissingCandidates'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { disposalCandidatesByShelfQueryOptions } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import type { MapBasis } from '../useShelfRoundData'
import { useShelfDetail } from './useShelfDetail'

// 필요한 조회를 캐시에 먼저 만들고 Hook을 정적 렌더링해 결과를 확인한다.

let client: QueryClient

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
})

const shelfOf = (code: string) => getScanStore().getShelves({ includeInactive: true }).find((s) => s.shelfCode === code)!
const basisOf = (sessionId: number): MapBasis => ({ status: 'ready', session: getScanStore().getSession(sessionId) })

/** 배치도가 받아 두는 조회 */
async function loadRound(zone: string, sessionId: number) {
  await client.fetchQuery(shelvesQueryOptions({ zone, includeInactive: true }))
  await client.fetchQuery(scanAnalysisQueryOptions(sessionId))
  await client.fetchQuery(allScanReviewsQueryOptions(sessionId))
  if (getScanStore().getSession(sessionId).status !== 'COMPLETED') return
  await client.fetchQuery(allMissingCandidatesQueryOptions(sessionId))
  await client.fetchQuery(disposalCandidatesByShelfQueryOptions(sessionId))
  await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(sessionId))
}

function run(shelfId: number, zone: string, basis: MapBasis) {
  let result!: ReturnType<typeof useShelfDetail>
  function Probe() {
    result = useShelfDetail({ shelfId, zone, basis })
    return null
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
  return result
}

const idsOf = (result: ReturnType<typeof useShelfDetail>) =>
  result.model.kind === 'shelf' ? result.model.books?.map((b) => b.observationId) : result.model.kind
/** 저장된 관측 가운데 서가에 놓는 것: 식별 불가·제외로 마친 관측은 뺀다. */
const storedIds = (sessionId: number, shelfId: number) => {
  const hidden = new Set(
    getScanStore()
      .getReviews(sessionId, { shelfId, size: 100 })
      .items.content.filter(({ review }) => review?.finalStatus === 'UNIDENTIFIED' || review?.finalStatus === 'EXCLUDED')
      .map((item) => item.observationId),
  )
  return getScanStore()
    .getShelfObservations(sessionId, shelfId)
    .observations.map((o) => o.observationId)
    .filter((id) => !hidden.has(id))
}

describe('useShelfDetail', () => {
  it('넘겨받은 기준 회차를 쓰며 최근 회차로 바꾸지 않는다', async () => {
    const shelf = shelfOf('A-02')
    for (const sessionId of [6, 5]) {
      await loadRound(shelf.zone!, sessionId)
      await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelf.id))
    }

    expect(idsOf(run(shelf.id, shelf.zone!, basisOf(6)))).toEqual(storedIds(6, shelf.id))
    expect(idsOf(run(shelf.id, shelf.zone!, basisOf(5)))).toEqual(storedIds(5, shelf.id))
    expect(storedIds(6, shelf.id)).not.toEqual(storedIds(5, shelf.id))
  })

  it.each([
    ['수신 대기', 1, 'A-01', 'waiting'],
    ['점검 대상이 아닌', 5, 'A-04', 'notTargeted'],
  ] as const)('%s 서가는 관측 목록을 조회 대상으로 두지 않는다', async (_label, sessionId, code, inspection) => {
    // 회차의 대상이 아닌 사용 중 서가를 만든다.
    const data = createSeedData()
    data.shelves.find((s) => s.shelfCode === 'A-04')!.active = true
    resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z'), data })
    const shelf = shelfOf(code)
    await loadRound(shelf.zone!, sessionId)
    const { model, failures } = run(shelf.id, shelf.zone!, basisOf(sessionId))

    expect(model).toMatchObject({ kind: 'shelf', entry: { inspection }, books: null, observationStatus: 'notProduced' })
    expect(failures).toEqual([])
    const observationQueries = client.getQueryCache().findAll({ queryKey: ['scan', 'shelfObservations'] })
    expect(observationQueries.every((query) => query.isDisabled())).toBe(true)
  })

  it('점검 이력이 없으면 서가만 보여 주고 아무것도 0건으로 만들지 않는다', async () => {
    const shelf = shelfOf('F-01')
    await client.fetchQuery(shelvesQueryOptions({ zone: shelf.zone!, includeInactive: true }))
    const { model } = run(shelf.id, shelf.zone!, { status: 'none' })

    expect(model).toMatchObject({
      kind: 'shelf',
      entry: { inspection: 'noSession' },
      books: null,
      missing: null,
      disposal: null,
    })
  })

  it('자료실의 배치도에 없는 서가를 알린다', async () => {
    const shelf = shelfOf('A-02')
    await loadRound(shelf.zone!, 5)
    expect(run(shelfOf('C-01').id, shelf.zone!, basisOf(5)).model).toEqual({ kind: 'shelfNotFound' })
  })

  it('관측 목록만 실패하면 건수는 유지하고 그 조회를 다시 시도하게 한다', async () => {
    const shelf = shelfOf('A-02')
    await loadRound(shelf.zone!, 5)
    const read = vi.spyOn(getScanStore(), 'getShelfObservations').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(shelfObservationsQueryOptions(5, shelf.id))
    const result = run(shelf.id, shelf.zone!, basisOf(5))

    expect(result.model).toMatchObject({ kind: 'shelf', books: null, observationStatus: 'error' })
    expect(result.model.kind === 'shelf' && result.model.entry.counts!.total).toBeGreaterThan(0)
    expect(result.failures.map((f) => [f.label, f.stale])).toEqual([['관측 도서', false]])
    read.mockClear()
    result.retryFailed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
  })

  it('검토 결과를 불러오지 못하면 도서는 미확인으로 두고 그 조회를 다시 시도하게 한다', async () => {
    const shelf = shelfOf('A-02')
    await loadRound(shelf.zone!, 5)
    await client.fetchQuery(shelfObservationsQueryOptions(5, shelf.id))
    client.removeQueries({ queryKey: allScanReviewsQueryOptions(5).queryKey })
    const read = vi.spyOn(getScanStore(), 'getReviews').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(allScanReviewsQueryOptions(5))
    const result = run(shelf.id, shelf.zone!, basisOf(5))

    expect(result.model.kind === 'shelf' && result.model.books!.filter((b) => b.status === 'UNCONFIRMED')).toHaveLength(1)
    expect(result.failures.map((f) => [f.label, f.stale])).toEqual([['사서 검토 결과', false]])
    read.mockClear()
    result.retryFailed()
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
  })

  it('관측 조회에서 회차가 없다는 응답을 받으면 받아 둔 도서도 보여 주지 않는다', async () => {
    const shelf = shelfOf('A-02')
    await loadRound(shelf.zone!, 5)
    const observer = new QueryObserver(client, shelfObservationsQueryOptions(5, shelf.id))
    await observer.refetch()
    vi.spyOn(getScanStore(), 'getShelfObservations').mockImplementation(() => {
      throw new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: 'x', errors: [] })
    })
    await observer.refetch()

    expect(run(shelf.id, shelf.zone!, basisOf(5)).model).toEqual({ kind: 'sessionMissing' })
  })
})
