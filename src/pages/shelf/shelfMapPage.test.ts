import { InfiniteQueryObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { allMissingCandidatesQueryOptions } from '@/hooks/scan/useAllMissingCandidates'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { misplacementsQueryOptions } from '@/hooks/scan/useMisplacements'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { disposalCandidatesByShelfQueryOptions } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { floorListOptions, mapRoomsOptions } from '@/api/shelfFloors'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { loadMoreScanSessions } from '@/hooks/scan/useScanSessions'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { shelfQueryOptions } from '@/hooks/scan/useShelf'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { SEED_ZONES, createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { memoryStorage } from '@/test/memoryStorage'
import FloorSettingsDialog from './FloorSettingsDialog'
import SessionShelfMapPage from './SessionShelfMapPage'
import ShelfMapPage from './ShelfMapPage'
import { shelfAccessibleName, shelfSummary, type ShelfMapStatus } from './shelfMapText'
import type { ShelfStatusCounts } from './observationStatus'
import { observationShelfIds, toSource, type ShelfMapEntry } from './shelfMapModel'
import { useShelfObservationSources } from './useShelfObservationSources'
import { allDisposalDecisionsQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'

// 배치도 화면을 정적 마크업으로 렌더링해 조회 상태에 따른 화면을 확인한다. 필요한 상태는 캐시에 먼저 만든다.
// 이동·확대·선택 같은 조작은 브라우저에서 확인한다.

let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  resetDisposalDecisionStore([])
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const render = (path: string, route: string, element: ReactNode) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(Routes, null, createElement(Route, { path: route, element })),
      ),
    ),
  )
const renderTab = (zone?: string, floor?: number) =>
  render(zone ? `/shelf?zone=${encodeURIComponent(zone)}${floor === undefined ? '' : `&floor=${floor}`}` : '/shelf', '/shelf', createElement(ShelfMapPage))
const renderSession = (id: number) =>
  render(`/scan/${id}/shelf-map`, '/scan/:sessionId/shelf-map', createElement(SessionShelfMapPage))

/** 자료실의 서가와 한 회차의 조회 결과를 캐시에 만든다. */
async function loadMap(zone: string, sessionId?: number) {
  await client.fetchQuery(shelvesQueryOptions({ zone, includeInactive: true }))
  if (sessionId === undefined) return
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
  for (const shelfId of neededShelves(sessionId)) {
    await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelfId))
  }
}
/** 확정 회차의 배치도가 관측을 조회하는 서가. 화면과 같은 함수로 정한다. */
function neededShelves(sessionId: number) {
  const read = <T,>(data: T) => toSource({ data, isError: false, error: null })
  const store = getScanStore()
  return observationShelfIds({
    analysis: read(store.getAnalysis(sessionId)),
    reviews: read(store.getReviews(sessionId, { size: 100 }).items.content),
    finalized: true,
    disposal: read(store.getDisposalCandidatesByShelf(sessionId)),
  })
}
async function loadTab(zone: string, sessionId?: number) {
  await client.fetchQuery(mapRoomsOptions)
  if (sessionId !== undefined) await client.fetchQuery(scanSessionQueryOptions(sessionId))
  await loadMap(zone, sessionId)
}
async function loadSessionMap(id: number) {
  const session = await client.fetchQuery(scanSessionQueryOptions(id))
  await loadMap(session.zone!, id)
}

/** 상세 화면의 "더보기"처럼 캐시된 폐기 검토 후보의 다음 페이지를 요청해 실패시킨다. */
async function failNextDisposalPage(sessionId: number, error: Error) {
  const observer = new InfiniteQueryObserver(client, disposalCandidatesInfiniteQueryOptions(sessionId))
  const unsubscribe = observer.subscribe(() => {})
  vi.spyOn(getScanStore(), 'getDisposalCandidates').mockImplementation(() => {
    throw error
  })
  await loadMoreScanSessions((options) => observer.fetchNextPage(options))
  expect(observer.getCurrentResult().isFetchNextPageError).toBe(true)
  unsubscribe()
}

const textOf = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
/** 지도와 위치 미등록 목록의 서가: 서가 코드별 표시 */
const markersOf = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<(?:g|button) [^>]*>/g)].flatMap(([tag]) => {
      const code = /aria-label="([A-Z]-\d\d) 서가/.exec(tag)
      const markers = /data-markers="([^"]*)"/.exec(tag)
      return code && markers ? [[code[1], markers[1]]] : []
    }),
  )

describe('서가 탭', () => {
  it('저장된 선택이 없으면 배치도가 기본이고 주소로 픽셀 뷰를 열 수 있다', async () => {
    await loadTab(SEED_ZONES.HUMANITIES, 5)
    const initial = renderTab(SEED_ZONES.HUMANITIES)
    expect(initial).toContain('class="shelf-node"')
    expect(initial).toContain('aria-label="서가 보기 방식"')
    expect(initial).toMatch(/aria-pressed="true"><svg[^]*?<\/svg>배치도<\/button>/)
    const pixel = render('/shelf?zone=인문과학정보실&floor=3&view=pixel', '/shelf', createElement(ShelfMapPage))
    expect(pixel).not.toContain('class="shelf-node"')
    expect(pixel).toMatch(/aria-pressed="true"><svg[^]*?<\/svg>픽셀 뷰<\/button>/)
  })

  it('서가 탭을 다시 열면 마지막 보기 방식을 사용하고 직접 지정한 주소를 우선한다', async () => {
    await loadTab(SEED_ZONES.PERIODICALS, 4)
    sessionStorage.setItem('libsync:shelf-view', 'pixel')
    expect(renderTab()).not.toContain('class="shelf-node"')
    expect(renderTab()).toMatch(/aria-pressed="true"><svg[^]*?<\/svg>픽셀 뷰<\/button>/)
    sessionStorage.setItem('libsync:shelf-view', 'map')
    expect(renderTab()).toContain('class="shelf-node"')
    expect(render('/shelf?view=pixel', '/shelf', createElement(ShelfMapPage))).not.toContain('class="shelf-node"')
  })

  it('설정 팝업에서 현재 자료실을 기본 선택하고 동명의 다른 층도 선택지로 표시한다', () => {
    client.setQueryData(floorListOptions.queryKey, [
      { id: 1, zone: '공학자료실', floorNo: 3, revision: 0 },
      { id: 2, zone: '공학자료실', floorNo: 4, revision: 0 },
    ])
    const html = render('/shelf', '/shelf', createElement(FloorSettingsDialog, {
      currentId: 2, onClose: vi.fn(), onDeleted: vi.fn(),
    }))
    expect(html).toContain('<option value="1">공학자료실 (3층)</option>')
    expect(html).toContain('<option value="2" selected="">공학자료실 (4층)</option>')
  })

  it('확정 회차의 자료실은 기존 후보와 집계를 표시한다', async () => {
    await loadTab(SEED_ZONES.HUMANITIES, 5)
    const html = renderTab(SEED_ZONES.HUMANITIES)

    expect(html).toContain(`selected="">${SEED_ZONES.HUMANITIES} (3층)</option>`)
    expect(textOf(html)).toContain('최근 점검: 2026.06.20')
    // 회차명과 평가 설명은 쓰지 않고, 범례는 짧은 이름을 쓴다.
    expect(textOf(html)).not.toContain('정기 장서점검')
    expect(textOf(html)).not.toContain('가치평가')
    expect(textOf(html)).toContain('정상 오배치 소재불명 검토 필요 폐기 검토')
    // 정상 관측이 있어도 확인한 이상이 있는 서가에는 이상 표시만 붙인다.
    expect(markersOf(html)).toEqual({
      'A-01': 'misplaced missing disposal',
      'A-02': 'misplaced missing disposal',
      'A-03': 'misplaced disposal',
    })
  })

  it('없는 자료실 주소는 기본 자료실로 보여 준다', async () => {
    await loadTab(SEED_ZONES.PERIODICALS, 4)
    for (const html of [renderTab(), renderTab('없는 자료실')]) {
      expect(html).toContain(`selected="">${SEED_ZONES.PERIODICALS} (2층)</option>`)
      expect(textOf(html)).toContain('결과 수신 · 검토 중')
    }
  })

  it('같은 자료실에서 한 서가만 수신하면 선택한 서가의 최근 결과로 연결한다', async () => {
    const data = createSeedData()
    const captured = data.shelves.find((s) => s.shelfCode === 'A-01')!
    const waiting = data.shelves.find((s) => s.shelfCode === 'A-02')!
    data.sessionShelves.find((s) => s.sessionId === 1 && s.shelfId === captured.id)!.scanStatus = 'RESULT_RECEIVED'
    resetScanStore({ data })
    await loadTab(SEED_ZONES.HUMANITIES, 1)
    await loadTab(SEED_ZONES.HUMANITIES, 5)
    for (const [shelf, session] of [[captured, 1], [waiting, 5]] as const) {
      await client.fetchQuery(shelfQueryOptions(shelf.id))
      const html = render(`/shelf?shelfId=${shelf.id}`, '/shelf', createElement(ShelfMapPage))
      expect(html).toContain(`href="/shelf/${shelf.id}?session=${session}"`)
    }
    const html = renderTab(SEED_ZONES.HUMANITIES)
    expect(textOf(html)).toContain('결과 수신 · 점검 진행 중')
    expect(html).toContain('A-02 서가, 수신 대기')
  })

  it('평가 시드가 있는 이력 회차에서 정상·폐기·위치 미등록 서가를 구분한다', async () => {
    const data = createSeedData()
    data.sessionShelves = data.sessionShelves.filter((s) => s.sessionId !== 2)
    resetScanStore({ data })
    await loadTab(SEED_ZONES.SOCIAL, 120)
    const html = renderTab(SEED_ZONES.SOCIAL)

    expect(markersOf(html)).toEqual({ 'B-01': 'normal', 'B-02': 'disposal', 'B-03': 'normal', 'B-04': 'normal' })
    expect(html).toMatch(/aria-label="위치 미등록 서가"[\s\S]*B-04/)
  })

  it('점검 이력이 없는 자료실은 이력 없음을 알리고 표시를 하지 않는다', async () => {
    await loadTab(SEED_ZONES.MULTIMEDIA)
    const html = renderTab(SEED_ZONES.MULTIMEDIA)

    expect(textOf(html)).toContain('점검 이력이 없어 서가 배치만 표시합니다.')
    expect(textOf(html)).toContain('지도에 위치가 등록된 서가가 없습니다.')
    expect(markersOf(html)).toEqual({ 'F-01': '' })
  })

  it('최근 회차 조회에 실패하면 이력 없음이 아니라 실패로 알린다', async () => {
    vi.spyOn(getScanStore(), 'getSession').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.fetchQuery(mapRoomsOptions)
    await client.prefetchQuery({ ...scanSessionQueryOptions(5), retry: false })
    await loadMap(SEED_ZONES.HUMANITIES)
    const text = textOf(renderTab(SEED_ZONES.HUMANITIES))

    expect(text).toContain('점검 이력 확인 실패')
    expect(text).toContain('불러오지 못한 정보: 최근 점검 회차')
    expect(text).not.toContain('점검 이력 없음')
    expect(text).not.toContain('점검 이력이 없어')
  })

  it('서가를 새로 불러오지 못하면 배치와 정상을 포함한 표시를 유지하고 실패를 알린다', async () => {
    const data = createSeedData()
    data.sessionShelves = data.sessionShelves.filter((s) => s.sessionId !== 2)
    resetScanStore({ data })
    await loadTab(SEED_ZONES.SOCIAL, 120)
    const observer = new QueryObserver(client, shelvesQueryOptions({ zone: SEED_ZONES.SOCIAL, includeInactive: true }))
    vi.spyOn(getScanStore(), 'getShelves').mockImplementation(() => {
      throw new Error('실패')
    })
    await observer.refetch()
    const html = renderTab(SEED_ZONES.SOCIAL)

    expect(markersOf(html)).toEqual({ 'B-01': 'normal', 'B-02': 'disposal', 'B-03': 'normal', 'B-04': 'normal' })
    expect(textOf(html)).toContain('새로 불러오지 못해 이전 결과를 표시: 서가 목록')
  })

  it('서가를 한 번도 받지 못하면 배치도 대신 오류와 재시도를 보여 준다', async () => {
    await client.fetchQuery(mapRoomsOptions)
    await client.fetchQuery(scanSessionQueryOptions(5))
    vi.spyOn(getScanStore(), 'getShelves').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(shelvesQueryOptions({ zone: SEED_ZONES.HUMANITIES, includeInactive: true }))
    const html = renderTab(SEED_ZONES.HUMANITIES)

    expect(textOf(html)).toContain('서가 배치를 불러오지 못했습니다. 다시 시도')
    expect(html).not.toContain('shelf-node')
  })

  it('동명 자료실은 드롭다운에서 층별로 선택하고 해당 서가만 그린다', async () => {
    const data = createSeedData()
    data.shelves.find((s) => s.shelfCode === 'A-03')!.floorNo = 4
    resetScanStore({ data })
    await loadTab(SEED_ZONES.HUMANITIES, 5)
    const html = renderTab(SEED_ZONES.HUMANITIES)

    expect(html).not.toContain('aria-label="층 선택"')
    expect(html).toContain(`${SEED_ZONES.HUMANITIES} (3층)</option>`)
    expect(html).toContain(`${SEED_ZONES.HUMANITIES} (4층)</option>`)
    expect(Object.keys(markersOf(renderTab(SEED_ZONES.HUMANITIES, 4)))).toEqual(['A-03'])
    expect(Object.keys(markersOf(html))).not.toContain('A-03')
  })
})

describe('회차의 배치도', () => {
  it('검토 중 회차는 분석 결과만 표시하고 후보를 조회하지 않는다', async () => {
    await loadSessionMap(2)
    const reads = [
      vi.spyOn(getScanStore(), 'getMissingCandidates'),
      vi.spyOn(getScanStore(), 'getDisposalCandidatesByShelf'),
    ]
    const html = renderSession(2)
    const markers = Object.values(markersOf(html)).join(' ')

    expect(markersOf(html)).toMatchObject({ 'B-01': 'misplaced', 'B-02': 'misplaced reviewRequired' })
    expect(textOf(html)).toContain('검토 중 · 시작 2026.11.03')
    expect(textOf(html)).toContain('확정 후 산출됩니다.')
    expect(html).not.toContain('<select')
    expect(markers).toMatch(/misplaced|reviewRequired/)
    expect(markers).not.toMatch(/normal|missing|disposal/)
    for (const read of reads) expect(read).not.toHaveBeenCalled()
  })

  it('검토를 모두 마친 회차는 검토 필요로 표시하지 않는다', async () => {
    await loadSessionMap(3)
    const html = renderSession(3)

    expect(Object.values(markersOf(html)).join(' ')).toContain('misplaced')
    expect(Object.values(markersOf(html)).join(' ')).not.toContain('reviewRequired')
    expect(html).not.toContain('식별 불가')
  })

  it('검토 결과를 불러오지 못하면 알리고 검토 대상을 검토 필요나 정상으로 세지 않는다', async () => {
    vi.spyOn(getScanStore(), 'getReviews').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.fetchQuery(scanSessionQueryOptions(2))
    const { zone } = getScanStore().getSession(2)
    await client.fetchQuery(shelvesQueryOptions({ zone: zone!, includeInactive: true }))
    await client.fetchQuery(scanAnalysisQueryOptions(2))
    await client.prefetchQuery(allScanReviewsQueryOptions(2))
    await client.fetchQuery(misplacementsQueryOptions(2))
    const html = renderSession(2)

    expect(textOf(html)).toContain('불러오지 못한 정보: 사서 검토 결과')
    expect(html).toContain('검토 결과 확인 불가')
    expect(markersOf(html)).toMatchObject({ 'B-01': 'misplaced', 'B-02': 'misplaced' })
    expect(Object.values(markersOf(html)).join(' ')).not.toMatch(/normal|reviewRequired/)
  })

  it('결과를 기다리는 회차는 수신 대기로 표시한다', async () => {
    await loadSessionMap(1)
    const html = renderSession(1)

    expect(html).toContain('aria-label="A-01 서가, 수신 대기"')
    expect(Object.values(markersOf(html)).join('')).toBe('')
  })

  it('회차가 없다는 응답을 받으면 캐시가 있어도 배치를 보여 주지 않는다', async () => {
    await loadSessionMap(5)
    vi.spyOn(getScanStore(), 'getAnalysis').mockImplementation(() => {
      throw new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: 'x', errors: [] })
    })
    await client.refetchQueries({ queryKey: scanAnalysisQueryOptions(5).queryKey })
    const html = renderSession(5)

    expect(textOf(html)).toContain('장서점검 회차를 찾을 수 없습니다.')
    expect(html).not.toContain('shelf-node')
  })

  it('폐기 검토 후보의 다음 페이지에서 회차가 없다는 응답을 받아도 배치를 보여 주지 않는다', async () => {
    await loadSessionMap(5)
    expect(renderSession(5)).toContain('shelf-node')
    await failNextDisposalPage(5, new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: 'x', errors: [] }))
    const html = renderSession(5)

    expect(textOf(html)).toContain('장서점검 회차를 찾을 수 없습니다.')
    expect(html).not.toContain('shelf-node')
    expect(html).not.toContain('data-markers')
  })

  it('폐기 검토 후보의 다음 페이지가 그 밖의 오류로 실패하면 받아 둔 평가 현황을 그대로 쓴다', async () => {
    const store = getScanStore()
    const read = store.getDisposalCandidates
    // 평가 현황을 쓰는 확정 회차에 다음 페이지가 있는 것으로 만든다.
    vi.spyOn(store, 'getDisposalCandidates').mockImplementation((id, params) => {
      const response = read(id, params)
      return { ...response, page: { ...response.page, totalPages: 2 } }
    })
    await loadSessionMap(120)
    const before = renderSession(120)
    await failNextDisposalPage(120, new Error('network'))
    const html = renderSession(120)

    expect(Object.values(markersOf(html))).toContain('normal')
    expect(markersOf(html)).toEqual(markersOf(before))
    expect(textOf(html)).not.toContain('가치평가 현황')
  })

  const failObservations = async (sessionId: number) => {
    vi.spyOn(getScanStore(), 'getShelfObservations').mockImplementation(() => {
      throw new Error('실패')
    })
    await loadWithout(sessionId)
    for (const shelfId of neededShelves(sessionId)) {
      await client.prefetchQuery(shelfObservationsQueryOptions(sessionId, shelfId))
    }
  }
  /** 관측을 뺀 배치도의 조회 */
  async function loadWithout(sessionId: number) {
    const session = await client.fetchQuery(scanSessionQueryOptions(sessionId))
    await client.fetchQuery(shelvesQueryOptions({ zone: session.zone!, includeInactive: true }))
    await client.fetchQuery(scanAnalysisQueryOptions(sessionId))
    await client.fetchQuery(allScanReviewsQueryOptions(sessionId))
    await client.fetchQuery(misplacementsQueryOptions(sessionId))
    await client.fetchQuery(allMissingCandidatesQueryOptions(sessionId))
    await client.fetchQuery(disposalCandidatesByShelfQueryOptions(sessionId))
    await client.fetchQuery(
      allDisposalDecisionsQueryOptions(undefined, getScanStore().getSession(sessionId).zone ?? undefined),
    )
    await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(sessionId))
  }

  it('필요한 관측을 불러오지 못하면 한 번만 알리고 다시 시도를 보여 준다', async () => {
    await failObservations(5)
    const text = textOf(renderSession(5))

    expect(text).toContain('불러오지 못한 정보: 관측 도서 다시 시도')
    expect(text.match(/관측 도서/g)).toHaveLength(1)
  })

  it('받은 관측이 분석과 맞지 않으면 정상 도서 집계를 알리고 다시 시도를 보여 준다', async () => {
    await loadSessionMap(5)
    const [shelfId] = neededShelves(5)
    const options = shelfObservationsQueryOptions(5, shelfId)
    client.setQueryData(options.queryKey, (old) => old && { ...old, observations: old.observations.slice(1) })

    expect(textOf(renderSession(5))).toContain('불러오지 못한 정보: 정상 도서 집계 다시 시도')
  })

  it('상세에서 받아 둔 관측이 분석과 다르면 배치도도 그 서가를 정상으로 표시하지 않는다', async () => {
    await loadSessionMap(7)
    expect(neededShelves(7)).toEqual([])
    const [shelfId] = getScanStore().getAnalysis(7).shelves.map((s) => s.shelfId)
    const options = shelfObservationsQueryOptions(7, shelfId)
    const full = await client.fetchQuery(options)
    expect(markersOf(renderSession(7))['A-01']).toBe('normal')
    client.setQueryData(options.queryKey, { ...full, observations: full.observations.slice(1) })
    const html = renderSession(7)

    expect(markersOf(html)['A-01']).toBe('')
    expect(markersOf(html)['A-02']).toBe('normal')
    expect(textOf(html)).toContain('불러오지 못한 정보: 정상 도서 집계 다시 시도')
  })

  it('올바르지 않은 회차 주소를 알린다', () => {
    expect(textOf(renderSession(0))).toContain('올바르지 않은 회차 주소입니다')
  })
})

describe('서가 요약', () => {
  const countsOf = (parts: Partial<ShelfStatusCounts>): ShelfStatusCounts => {
    const counts = { normal: 0, misplaced: 0, reviewRequired: 0, unidentified: 0, unconfirmed: 0, excluded: 0, ...parts }
    const { normal, misplaced, reviewRequired, unidentified, unconfirmed } = counts
    return { ...counts, total: normal + misplaced + reviewRequired + unidentified + unconfirmed }
  }
  const entry = (overrides: Partial<ShelfMapEntry> = {}): ShelfMapEntry => ({
    shelfId: 1,
    shelfCode: 'A-01',
    shelf: null,
    placed: true,
    inspection: 'observed',
    counts: countsOf({ normal: 2, misplaced: 2, reviewRequired: 1 }),
    missing: { total: 3, closed: 1 },
    disposal: 0,
    disposalSelected: 0,
    normal: overrides.counts === null ? null : 2,
    movedCandidates: 0,
    markers: ['misplaced', 'reviewRequired', 'missing'],
    ...overrides,
  })
  const status = (overrides: Partial<ShelfMapStatus> = {}): ShelfMapStatus => ({
    analysis: 'ready',
    reviews: 'ready',
    missing: 'ready',
    disposal: 'ready',
    evaluation: 'complete',
    ...overrides,
  })
  const texts = (e: ShelfMapEntry, s: ShelfMapStatus) => shelfSummary(e, s).map((item) => item.text)
  const clean = (overrides: Partial<ShelfMapEntry> = {}) => {
    const counts = overrides.counts === undefined ? countsOf({ normal: 5 }) : overrides.counts
    return entry({
      counts,
      // 후보가 없으면 화면의 정상 건수는 판정 정상 건수와 같다.
      normal: counts?.normal ?? null,
      missing: { total: 0, closed: 0 },
      markers: [],
      ...overrides,
    })
  }

  it('0건이 아닌 분류만 색 표시, 건수와 함께 쓴다', () => {
    expect(shelfSummary(entry(), status())).toEqual([
      { marker: 'normal', text: '정상 2권' },
      { marker: 'misplaced', text: '오배치 2권' },
      { marker: 'reviewRequired', text: '검토 필요 1권' },
      { marker: 'missing', text: '소재불명 3권' },
      { text: '소재불명 조치 완료 1권', list: 'missing' },
    ])
    expect(texts(entry({ disposal: 2 }), status())).toContain('폐기 검토 2권')
    expect(texts(entry({ disposalSelected: 1 }), status())).toContain('폐기 대상 1권')
  })

  it('정상 건수는 판정 정상이 아니라 화면의 정상 건수이고, 0건이면 쓰지 않는다', () => {
    expect(texts(clean({ normal: 3 }), status())).toEqual(['정상 3권'])
    expect(texts(clean({ normal: 0, disposal: 5 }), status())).toEqual(['폐기 검토 5권'])
  })

  it.each([
    ['loading', '정상 확인 중'],
    ['error', '정상 확인 불가'],
    ['mismatch', '정상 확인 불가'],
  ] as const)('정상 건수가 %s이면 "%s"이고 건수를 쓰지 않는다', (normal, text) => {
    expect(shelfSummary(clean({ normal }), status())).toEqual([{ text }])
  })

  it('다른 서가의 후보인 도서가 있으면 표시 없이 알리고, 판정 보류로 두지 않는다', () => {
    expect(shelfSummary(clean({ normal: 0, movedCandidates: 2 }), status())).toEqual([
      { text: '다른 서가 소속 폐기 검토 2권' },
    ])
  })

  it('정상만 있는 서가는 정상 건수를 쓴다', () => {
    expect(shelfSummary(clean({ markers: ['normal'] }), status())).toEqual([{ marker: 'normal', text: '정상 5권' }])
  })

  it.each<[string, Partial<ShelfMapStatus>, Partial<ShelfMapEntry>, string]>([
    ['평가 없음', { evaluation: 'none' }, { disposal: null }, '폐기 검토 미산출'],
    ['전체 평가 불가', { evaluation: 'allNotEvaluable' }, { disposal: null }, '폐기 검토 미산출'],
    ['평가 현황 실패', { evaluation: 'error' }, {}, '폐기 검토 확인 불가'],
    ['폐기 후보 조회 실패', { disposal: 'error' }, { disposal: null }, '폐기 검토 확인 불가'],
    ['소재불명 조회 실패', { missing: 'error' }, { missing: null }, '소재불명 확인 불가'],
    ['후보 조회 중', { missing: 'loading' }, { missing: null }, '불러오는 중'],
    ['일부 평가 불가', { evaluation: 'partial' }, {}, '판정 보류'],
    ['확정 전', { missing: 'notProduced', disposal: 'notProduced', evaluation: 'notProduced' }, { missing: null, disposal: null }, '판정 보류'],
  ])('%s인 서가는 알 수 없는 분류를 0건으로 쓰지 않는다', (_label, statusOverrides, entryOverrides, text) => {
    // 확인한 정상 건수는 함께 보여 주고, 정상도 없으면 알 수 없다는 안내만 남는다.
    const known = text === '판정 보류' ? [] : [text]
    expect(texts(clean(entryOverrides), status(statusOverrides))).toEqual(['정상 5권', ...known])
    const noNormal = clean({ counts: countsOf({}), ...entryOverrides })
    expect(texts(noNormal, status(statusOverrides))).toEqual([text])
  })

  it.each<[string, Partial<ShelfStatusCounts>]>([
    ['식별 불가', { unidentified: 2 }],
    ['제외', { excluded: 2 }],
  ])('%s는 항목이나 이름으로 쓰지 않고 정상으로도 읽히지 않게 한다', (_label, parts) => {
    const hidden = clean({ counts: countsOf(parts) })
    expect(shelfSummary(hidden, status())).toEqual([{ text: '판정 보류' }])
    expect(shelfAccessibleName(hidden, status())).toBe('A-01 서가')
  })

  it.each([
    ['error', '검토 결과 확인 불가'],
    ['ready', '검토 결과 확인 불가'],
    ['loading', '불러오는 중'],
  ] as const)('검토 결과(%s)를 모르는 관측이 있으면 알린다', (reviews, text) => {
    const unknown = clean({ counts: countsOf({ normal: 3, unconfirmed: 1 }) })
    expect(texts(unknown, status({ reviews }))).toEqual(['정상 3권', text])
    expect(shelfAccessibleName(unknown, status({ reviews }))).toBe(`A-01 서가, ${text}`)
  })

  it('점검하지 않은 서가는 상태를 쓰고 있는 후보를 함께 쓴다', () => {
    const notTargeted = clean({ inspection: 'notTargeted', counts: null, disposal: 2, markers: ['disposal'] })
    expect(texts(notTargeted, status())).toEqual(['점검 대상 아님', '폐기 검토 2권'])
  })

  it('점검 이력이 없으면 후보를 말하지 않는다', () => {
    const summary = shelfSummary(
      entry({ inspection: 'noSession', counts: null, missing: null, disposal: null, markers: [] }),
      status({ analysis: 'notProduced', reviews: 'notProduced', missing: 'notProduced', disposal: 'notProduced', evaluation: 'notProduced' }),
    )
    expect(summary).toEqual([{ text: '점검 이력 없음' }])
  })
})

describe('받아 둔 결과만 읽는 서가의 관측 실패', () => {
  const SESSION = 3 // 확정 전 회차: 배치도는 관측을 조회하지 않는다.
  const received = () =>
    getScanStore()
      .getAnalysis(SESSION)
      .shelves.filter((s) => s.scanStatus !== 'WAITING')
      .map((s) => s.shelfId)
  const options = (shelfId: number) => shelfObservationsQueryOptions(SESSION, shelfId)

  /** 서가 상세에서 받은 뒤, 다시 조회하다 실패한 상태를 만든다. */
  async function failAfterLoad(shelfId: number, error: Error) {
    await client.fetchQuery(options(shelfId))
    const spy = vi.spyOn(getScanStore(), 'getShelfObservations').mockImplementation(() => {
      throw error
    })
    await client.fetchQuery({ ...options(shelfId), staleTime: 0 }).catch(() => {})
    return spy
  }
  /** 화면이 쓰는 훅의 결과 */
  function observe(needed: number[], cached: number[]) {
    let result!: ReturnType<typeof useShelfObservationSources>
    const Probe = () => {
      result = useShelfObservationSources(SESSION, needed, cached)
      return null
    }
    renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
    return result
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

  it('실패를 알리고, 다시 시도하면 그 서가만 요청해 복구한다', async () => {
    const [failedShelf] = received()
    const spy = await failAfterLoad(failedShelf, new Error('server'))
    spy.mockClear()

    const failed = observe([], received())
    expect(failed.failures.map(({ label, stale }) => [label, stale])).toEqual([['관측 도서', true]])
    expect(failed.sources.get(failedShelf)).toMatchObject({ status: 'ready', stale: true })
    expect([...failed.sources.keys()]).toEqual([failedShelf]) // 받아 둔 값이 없는 서가는 다루지 않는다
    expect(failed.loading).toBe(false)

    spy.mockRestore()
    const retried = vi.spyOn(getScanStore(), 'getShelfObservations')
    failed.failures[0].retry()
    await settle()

    expect(retried.mock.calls.map(([, shelfId]) => shelfId)).toEqual([failedShelf])
    const recovered = observe([], received())
    expect(recovered.failures).toEqual([])
    expect(recovered.sources.get(failedShelf)).toMatchObject({ status: 'ready', stale: false })
  })

  it('전체 다시 시도에도 담고, 실패하지 않은 관측은 요청하지 않는다', async () => {
    const [failedShelf, other] = received()
    await client.fetchQuery(options(other))
    const spy = await failAfterLoad(failedShelf, new Error('server'))
    spy.mockClear()

    observe([], received()).retryFailed()
    await settle()

    expect(spy.mock.calls.map(([, shelfId]) => shelfId)).toEqual([failedShelf])
  })

  it('배치도 화면에 이전 결과를 보여 준다고 알린다', async () => {
    await loadSessionMap(SESSION)
    await failAfterLoad(received()[0], new Error('server'))

    expect(textOf(renderSession(SESSION))).toContain('새로 불러오지 못해 이전 결과를 표시: 관측 도서')
  })

  it('회차가 없다는 응답은 회차 누락으로 처리하고 다시 시도에 담는다', async () => {
    const [failedShelf] = received()
    const spy = await failAfterLoad(
      failedShelf,
      new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: 'x', errors: [] }),
    )
    spy.mockClear()

    const failed = observe([], received())
    expect(failed.sources.get(failedShelf)).toEqual({ status: 'sessionMissing' })
    failed.retryFailed()
    await settle()

    expect(spy).toHaveBeenCalledTimes(1)
  })
})
