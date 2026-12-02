import { QueriesObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { apiClient } from '@/api/client'
import { allMissingCandidatesQueryOptions } from '@/hooks/scan/useAllMissingCandidates'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { misplacementsQueryOptions } from '@/hooks/scan/useMisplacements'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { disposalCandidatesByShelfQueryOptions } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { observationShelfIds, toSource } from '../shelfMapModel'
import { fakeAdapter, ok, type RecordedRequest } from '@/test/fakeAdapter'
import { shelfObservationQueries, useShelfObservationSources } from '../useShelfObservationSources'
import { useShelfRoundData, type MapBasis } from '../useShelfRoundData'
import { useShelfDetail } from './useShelfDetail'
import { allDisposalDecisionsQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'

// 필요한 조회를 캐시에 먼저 만들고 Hook을 정적 렌더링해 결과를 확인한다.

let client: QueryClient

beforeEach(() => {
  resetDisposalDecisionStore([])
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
  await client.fetchQuery(misplacementsQueryOptions(sessionId))
  if (getScanStore().getSession(sessionId).status !== 'COMPLETED') return
  await client.fetchQuery(allMissingCandidatesQueryOptions(sessionId))
  await client.fetchQuery(disposalCandidatesByShelfQueryOptions(sessionId))
  await client.fetchQuery(
    allDisposalDecisionsQueryOptions(undefined, getScanStore().getSession(sessionId).zone ?? undefined),
  )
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

describe('배치도와 상세의 관측 조회와 정상 건수', () => {
  const read = <T,>(data: T) => toSource({ data, isError: false, error: null })
  const neededShelves = (sessionId: number) => {
    const store = getScanStore()
    return observationShelfIds({
      analysis: read(store.getAnalysis(sessionId)),
      reviews: read(store.getReviews(sessionId, { size: 100 }).items.content),
      finalized: true,
      disposal: read(store.getDisposalCandidatesByShelf(sessionId)),
    })
  }
  const settled = () => vi.waitFor(() => expect(client.isFetching()).toBe(0), { timeout: 5000 })

  it('배치도가 필요한 서가를 한 번씩 조회하면, 상세로 이동하고 돌아와도 다시 요청하지 않는다', async () => {
    client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
    await loadRound(shelfOf('A-01').zone!, 5)
    const needed = neededShelves(5)
    const reads = vi.spyOn(getScanStore(), 'getShelfObservations')
    const options = () => needed.map((shelfId) => shelfObservationsQueryOptions(5, shelfId))
    const visit = async (queries: ReturnType<typeof options>) => {
      const observer = new QueriesObserver(client, queries)
      const unsubscribe = observer.subscribe(() => {})
      await settled()
      unsubscribe()
    }

    await visit(options()) // 배치도
    await visit([options()[0]]) // 서가 상세
    await visit(options()) // 배치도로 돌아옴

    expect(needed.length).toBeGreaterThan(1)
    expect(reads.mock.calls).toEqual(needed.map((shelfId) => [5, shelfId]))
  })

  it.each([5, 6, 7])('회차 %i의 상세 정상 건수는 폐기 표시 없는 정상 도서의 수다', async (sessionId) => {
    const analysis = getScanStore().getAnalysis(sessionId)
    for (const { shelfId } of analysis.shelves) {
      const { zone } = getScanStore().getShelf(shelfId)
      await loadRound(zone!, sessionId)
      await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelfId))
      const { model } = run(shelfId, zone!, basisOf(sessionId))
      if (model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')

      expect(model.entry.normal).toBe(
        model.books!.filter((b) => b.status === 'NORMAL' && b.disposalCandidate !== true).length,
      )
    }
  })
})

describe('맞지 않는 응답의 다시 시도', () => {
  const settled = () => vi.waitFor(() => expect(client.isFetching()).toBe(0), { timeout: 5000 })

  it('후보 목록과 평가 현황이 어긋나면 알리고, 다시 시도로 둘을 함께 받아 정상 건수를 되살린다', async () => {
    const shelf = shelfOf('A-01')
    await loadRound(shelf.zone!, 5)
    await client.fetchQuery(shelfObservationsQueryOptions(5, shelf.id))
    const expected = run(shelf.id, shelf.zone!, basisOf(5)).model
    if (expected.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    // 후보 목록만 예전 응답(0건)인 상태
    client.setQueryData(disposalCandidatesByShelfQueryOptions(5).queryKey, { totalCandidates: 0, shelves: [] })

    const broken = run(shelf.id, shelf.zone!, basisOf(5))
    if (broken.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    expect(broken.model.entry.normal).toBe('mismatch')
    expect(broken.model.entry.markers).not.toContain('normal')
    expect(broken.failures.map((f) => f.label)).toEqual(['정상 도서 집계'])

    const list = vi.spyOn(getScanStore(), 'getDisposalCandidatesByShelf')
    const summary = vi.spyOn(getScanStore(), 'getDisposalCandidates')
    broken.failures[0].retry()
    await settled()

    expect([list.mock.calls.length, summary.mock.calls.length]).toEqual([1, 1])
    const restored = run(shelf.id, shelf.zone!, basisOf(5))
    if (restored.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    expect(restored.model.entry.normal).toBe(expected.entry.normal)
    expect(typeof restored.model.entry.normal).toBe('number')
    expect(restored.failures).toEqual([])
  })

  it('후보가 없는 회차에서도 관측이 분석과 다르면 알리고, 다시 받으면 되살린다', async () => {
    const shelf = shelfOf('A-01')
    await loadRound(shelf.zone!, 7)
    const options = shelfObservationsQueryOptions(7, shelf.id)
    const full = await client.fetchQuery(options)
    client.setQueryData(options.queryKey, { ...full, observations: full.observations.slice(1) })

    const broken = run(shelf.id, shelf.zone!, basisOf(7))
    if (broken.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    expect([broken.model.entry.normal, broken.model.entry.markers]).toEqual(['mismatch', []])

    broken.failures[0].retry()
    await settled()
    const restored = run(shelf.id, shelf.zone!, basisOf(7))
    if (restored.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    expect(typeof restored.model.entry.normal).toBe('number')
    expect(restored.model.entry.markers).toEqual(['normal'])
    expect(restored.failures).toEqual([])
  })

  it('받아 둔 관측을 대조에 쓰되, 필요하지 않은 서가의 관측은 요청하지 않는다', async () => {
    client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
    const [first, second, third] = getScanStore().getAnalysis(7).shelves.map((s) => s.shelfId)
    await client.fetchQuery(shelfObservationsQueryOptions(7, second))
    await client.invalidateQueries({ queryKey: shelfObservationsQueryOptions(7, second).queryKey })
    const reads = vi.spyOn(getScanStore(), 'getShelfObservations')

    // 화면과 같은 옵션으로 구독한다. 필요한 서가는 첫 번째뿐이다.
    const observer = new QueriesObserver(
      client,
      shelfObservationQueries(7, [first], [first, second, third]).map((q) => q.options),
    )
    const unsubscribe = observer.subscribe(() => {})
    await settled()
    unsubscribe()
    expect(reads.mock.calls).toEqual([[7, first]])

    let sources!: ReturnType<typeof useShelfObservationSources>
    function Probe() {
      sources = useShelfObservationSources(7, [], [second, third])
      return null
    }
    renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
    expect([[...sources.sources.keys()], sources.loading, sources.failures]).toEqual([[second], false, []])

    // 다시 시도도 조회하지 않던 서가는 새로 요청하지 않는다.
    reads.mockClear()
    sources.refetchShelves([second, third])
    await settled()
    expect(reads.mock.calls).toEqual([[7, second]])
  })
})

describe('정상 도서 집계 다시 시도의 요청(http)', () => {
  const originalAdapter = apiClient.defaults.adapter
  let requests: RecordedRequest[]

  /** Backend 대신 Mock 저장소의 값을 돌려주고, 보낸 요청을 남긴다. */
  function serve({ method, url, params }: RecordedRequest) {
    const store = getScanStore()
    const query = params as Record<string, never>
    if (url === '/api/shelves') return ok(store.getShelves(query))
    if (url === '/api/disposal-decisions') return ok({ content: [], page: 0, size: 100, totalElements: 0, totalPages: 0 })
    const [, id, rest] = /^\/api\/scan-sessions\/(\d+)\/(.+)$/.exec(url) ?? []
    const sessionId = Number(id)
    const shelfId = /^shelves\/(\d+)\/observations$/.exec(rest ?? '')?.[1]
    if (method !== 'GET' || !rest) return new Error(`예상하지 않은 요청 ${method} ${url}`)
    if (shelfId) return ok(store.getShelfObservations(sessionId, Number(shelfId)))
    if (rest === 'analysis') return ok(store.getAnalysis(sessionId))
    if (rest === 'reviews') return ok(store.getReviews(sessionId, query))
    if (rest === 'missing-candidates') return ok(store.getMissingCandidates(sessionId, query))
    if (rest === 'misplacement-decisions') return ok(store.getMisplacementDecisions(sessionId))
    if (rest === 'disposal-candidates') return ok(store.getDisposalCandidates(sessionId, query))
    if (rest === 'disposal-candidates/by-shelf') return ok(store.getDisposalCandidatesByShelf(sessionId))
    return new Error(`예상하지 않은 요청 ${url}`)
  }

  beforeEach(() => {
    vi.stubEnv('VITE_API_MODE', 'http')
    const fake = fakeAdapter(serve)
    apiClient.defaults.adapter = fake.adapter
    requests = fake.requests
  })

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter
    vi.unstubAllEnvs()
  })

  const settled = () => vi.waitFor(() => expect(client.isFetching()).toBe(0), { timeout: 5000 })
  const sent = () => requests.map((r) => `${r.method} ${r.url}`).sort()

  /** 받아 둔 관측이 분석과 다른 상태를 만들고 서가 상세의 다시 시도를 실행한다. */
  async function retryBrokenDetail(sessionId: number, code: string) {
    const shelf = shelfOf(code)
    await loadRound(shelf.zone!, sessionId)
    const options = shelfObservationsQueryOptions(sessionId, shelf.id)
    const full = await client.fetchQuery(options)
    client.setQueryData(options.queryKey, { ...full, observations: full.observations.slice(1) })
    const basis = basisOf(sessionId)
    const broken = run(shelf.id, shelf.zone!, basis)
    if (broken.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    expect(broken.model.entry.normal).toBe('mismatch')

    requests.length = 0
    broken.failures.find((f) => f.label === '정상 도서 집계')!.retry()
    await settled()
    const restored = run(shelf.id, shelf.zone!, basis)
    if (restored.model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    return { shelf, restored: restored.model.entry, failures: restored.failures }
  }

  it('검토 중 회차는 분석·검토·조치·관측만 다시 조회하고 폐기 검토는 요청하지 않는다', async () => {
    const { shelf, restored, failures } = await retryBrokenDetail(2, 'B-01')

    expect(sent()).toEqual([
      'GET /api/scan-sessions/2/analysis',
      'GET /api/scan-sessions/2/misplacement-decisions',
      'GET /api/scan-sessions/2/reviews',
      `GET /api/scan-sessions/2/shelves/${shelf.id}/observations`,
    ])
    expect(typeof restored.normal).toBe('number')
    expect(failures).toEqual([])
  })

  it('확정 회차는 후보 목록과 평가 현황도 함께 다시 조회한다', async () => {
    const { shelf, restored, failures } = await retryBrokenDetail(5, 'A-01')

    expect(sent()).toEqual([
      'GET /api/scan-sessions/5/analysis',
      'GET /api/scan-sessions/5/disposal-candidates',
      'GET /api/scan-sessions/5/disposal-candidates/by-shelf',
      'GET /api/scan-sessions/5/misplacement-decisions',
      'GET /api/scan-sessions/5/reviews',
      `GET /api/scan-sessions/5/shelves/${shelf.id}/observations`,
    ])
    expect(typeof restored.normal).toBe('number')
    expect(failures).toEqual([])
  })

  it.each<[string, () => MapBasis, string[]]>([
    ['기준 회차 없음', () => ({ status: 'none' }), []],
    ['기준 회차를 정하는 중', () => ({ status: 'loading' }), []],
    [
      '결과를 기다리는 회차',
      () => basisOf(1),
      [
        'GET /api/scan-sessions/1/analysis',
        'GET /api/scan-sessions/1/misplacement-decisions',
        'GET /api/scan-sessions/1/reviews',
      ],
    ],
    [
      '검토 중 회차',
      () => basisOf(2),
      [
        'GET /api/scan-sessions/2/analysis',
        'GET /api/scan-sessions/2/misplacement-decisions',
        'GET /api/scan-sessions/2/reviews',
      ],
    ],
  ])('배치도가 함께 쓰는 다시 조회: %s에는 회차 ID가 있는 필요한 조회만 보낸다', async (_label, basis, expected) => {
    const given = basis()
    let round!: ReturnType<typeof useShelfRoundData>
    function Probe() {
      round = useShelfRoundData('가', given, [])
      return null
    }
    renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))

    round.refetchNormalSources()
    await settled()

    expect(sent()).toEqual(expected)
  })
})
