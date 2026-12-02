import { mapRoomsOptions } from '@/api/shelfFloors'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allMissingCandidatesQueryOptions } from '@/hooks/scan/useAllMissingCandidates'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { misplacementsQueryOptions } from '@/hooks/scan/useMisplacements'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { disposalCandidatesByShelfQueryOptions } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { completedSessionsQueryOptions } from '@/hooks/scan/useLatestCompletedSession'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { shelfQueryOptions } from '@/hooks/scan/useShelf'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { getActiveNavKey } from '@/layouts/navigation'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import type { MissingCandidateStatus } from '@/types/scan/missingCandidate'
import SessionShelfDetailPage from './SessionShelfDetailPage'
import ShelfDetailPage from './ShelfDetailPage'
import ShelfSummaryCard from './ShelfSummaryCard'
import { BookInfoCard, DisposalList, MissingList } from './detail/ShelfSheets'
import MissingSheet from './actions/missing/MissingSheet'
import { MISSING_EFFECT_TEXT } from './actions/missing/missingText'
import type { ShelfBook, ShelfDetailModel } from './detail/shelfDetailModel'
import { bookCardView, disposalText, pendingPositionText, type CardContext } from './detail/shelfDetailText'
import { useShelfDetail } from './detail/useShelfDetail'
import type { ShelfMapEntry } from './shelfMapModel'
import { FROM_MAP_STATE, isFromMap, sessionDetailBackPath, shelfPaths } from './shelfPaths'
import { finalizableSeed, relocateAll } from '@/test/relocate'
import { allDisposalDecisionsQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'

// 서가 상세 화면을 정적 마크업으로 렌더링해 진입 경로, 기준 회차, 상태별 화면과 카드를 확인한다.
// 2D·3D 전환, 회전·이동·확대와 눌러서 고르는 조작은 브라우저에서 확인한다.

const NOW = Date.parse('2026-11-26T03:00:00Z')
let client: QueryClient

beforeEach(() => {
  resetDisposalDecisionStore([])
  resetScanStore({ now: () => NOW })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
})

const render = (element: ReactNode, path = '/', route = '*') =>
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
const renderTab = (shelfId: number | string, query = '') =>
  render(createElement(ShelfDetailPage), `/shelf/${shelfId}${query}`, '/shelf/:shelfId')
const renderSession = (sessionId: number | string, shelfId: number | string) =>
  render(
    createElement(SessionShelfDetailPage),
    `/scan/${sessionId}/shelf-map/${shelfId}`,
    '/scan/:sessionId/shelf-map/:shelfId',
  )

const shelfOf = (code: string) => getScanStore().getShelves({ includeInactive: true }).find((s) => s.shelfCode === code)!

/** 한 회차의 서가 상세가 쓰는 조회를 캐시에 만든다. */
async function load(code: string, sessionId?: number) {
  const shelf = shelfOf(code)
  await client.fetchQuery(shelfQueryOptions(shelf.id))
  await client.fetchQuery(mapRoomsOptions)
  await client.fetchQuery(completedSessionsQueryOptions())
  await client.fetchQuery(shelvesQueryOptions({ zone: shelf.zone!, includeInactive: true }))
  if (sessionId === undefined) return shelf
  const session = await client.fetchQuery(scanSessionQueryOptions(sessionId))
  const analysis = await client.fetchQuery(scanAnalysisQueryOptions(sessionId))
  await client.fetchQuery(allScanReviewsQueryOptions(sessionId))
  await client.fetchQuery(misplacementsQueryOptions(sessionId))
  if (analysis.shelves.some((s) => s.shelfId === shelf.id && s.scanStatus === 'RESULT_RECEIVED')) {
    await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelf.id))
  }
  if (session.status === 'COMPLETED') {
    await client.fetchQuery(allMissingCandidatesQueryOptions(sessionId))
    await client.fetchQuery(disposalCandidatesByShelfQueryOptions(sessionId))
    await client.fetchQuery(
      allDisposalDecisionsQueryOptions(undefined, getScanStore().getSession(sessionId).zone ?? undefined),
    )
    await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(sessionId))
  }
  return shelf
}

const textOf = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const observedIds = (html: string) => [...html.matchAll(/data-observation-id="(\d+)"/g)].map((m) => Number(m[1]))
const fillsOf = (html: string) => new Set([...html.matchAll(/data-fill="(\w+)"/g)].map((m) => m[1]))
const markerSets = (html: string) => new Set([...html.matchAll(/data-markers="([^"]*)"/g)].map((m) => m[1]))
const chipsOf = (html: string) => textOf(/aria-label="서가 점검 현황">(.*?)<\/ul>/.exec(html)![1]).trim()

describe('진입 경로와 기준 회차', () => {
  it('상세 경로는 기준 회차를 담고, 하단 탭은 들어온 곳을 유지한다', () => {
    expect([shelfPaths.detail(3, 5), shelfPaths.detail(3), shelfPaths.sessionDetail(5, 3)]).toEqual([
      '/shelf/3?session=5',
      '/shelf/3',
      '/scan/5/shelf-map/3',
    ])
    expect(shelfPaths.map('가 나')).toBe(`/shelf?zone=${encodeURIComponent('가 나')}`)
    expect([getActiveNavKey('/shelf/3'), getActiveNavKey('/scan/5/shelf-map/3')]).toEqual(['shelf', 'scan'])
    expect([isFromMap(FROM_MAP_STATE), isFromMap(null), isFromMap({ fromDetail: true })]).toEqual([true, false, false])
  })

  it.each<[number | null, boolean, string]>([
    [5, false, '/scan/5/shelf-map'],
    [99_999, true, '/scan'],
    [null, false, '/scan'],
  ])('주소로 들어온 회차 %s의 상세(없는 회차 %s)는 %s로 돌아간다', (sessionId, notFound, path) => {
    expect(sessionDetailBackPath(sessionId, notFound)).toBe(path)
  })

  it.each([
    ['주소에 회차가 있는 상세', '?session=5'],
    ['주소에 회차가 없는 상세', ''],
  ])('%s는 최근 회차를 다시 확인하지 못하면 받아 둔 결과를 최근 점검이라 하지 않고 확정일로 쓴다', async (_label, query) => {
    const shelf = await load('A-02', 5)
    expect(textOf(renderTab(shelf.id, query))).toContain('최근 점검: 2026.06.20')

    vi.spyOn(getScanStore(), 'listMapRooms').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.refetchQueries({ queryKey: mapRoomsOptions.queryKey })
    const text = textOf(renderTab(shelf.id, query))

    expect(text).toContain('확정일: 2026.06.20')
    expect(text).not.toContain('최근 점검:')
    // 받아 둔 서가는 계속 보여 준다. 최근 회차로 기준을 정하는 상세는 기존대로 실패도 알린다.
    expect(text).toContain('A-02 서가')
    expect(text.includes('최근 점검 회차')).toBe(query === '')
  })

  it('배치도의 요약 카드는 상세보기로 이동한다', () => {
    const entry = { shelfId: 3, shelfCode: 'A-01', inspection: 'observed', markers: [], counts: null } as unknown
    const html = render(
      createElement(ShelfSummaryCard, {
        entry: entry as ShelfMapEntry,
        status: { analysis: 'ready', reviews: 'ready', missing: 'ready', disposal: 'ready', evaluation: 'complete' },
        detailTo: shelfPaths.detail(3, 5),
      }),
    )
    expect(html).toMatch(/<a [^>]*href="\/shelf\/3\?session=5"[^>]*>상세보기/)
    expect(textOf(html)).not.toContain('준비 중')
  })

  it('기준 회차가 주소에 없으면 서가 자료실의 최근 확정 회차다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderTab(shelf.id)

    expect(textOf(html)).toContain('서가 상세')
    expect(textOf(html)).toContain('A-02 서가 최근 점검: 2026.06.20')
    expect(observedIds(html).length).toBeGreaterThan(0)
  })

  it('배치도에서 넘긴 회차는 그사이 새 회차가 확정돼도 바뀌지 않는다', async () => {
    resetScanStore({ now: () => NOW, data: finalizableSeed(createSeedData()) })
    relocateAll(getScanStore(), 3)
    getScanStore().finalizeSession(3)
    const shelf = await load('C-01', 121)
    const html = renderTab(shelf.id, '?session=121')

    const stored = getScanStore().getShelfObservations(121, shelf.id).observations
    expect(observedIds(html).every((id) => stored.some((o) => o.observationId === id))).toBe(true)
    expect(observedIds(html).length).toBeGreaterThan(0)
    // 가장 최근 확정 회차가 아니면 "최근 점검"이라 하지 않는다.
    expect(textOf(html)).toContain('확정일:')
    expect(textOf(html)).not.toContain('최근 점검:')
  })

  it('회차 배치도의 상세는 그 회차를 보여 준다', async () => {
    const shelf = await load('B-02', 2)
    expect(textOf(renderSession(2, shelf.id))).toContain('B-02 서가 검토 중 · 시작 2026.11.03')
  })
})

describe('서가와 도서의 표시', () => {
  it('완료 회차는 정상·오배치·폐기 검토 도서와 소재불명 현황을 보여 주고 식별 불가는 서가에 놓지 않는다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)

    expect(fillsOf(html)).toEqual(new Set(['plain', 'misplaced', 'disposal']))
    expect([...markerSets(html)].join(' ')).not.toContain('reviewRequired')
    expect(chipsOf(html)).toMatch(/오배치 \d+권.*소재불명 1권.*폐기 검토 \d+권/)
    // 식별 불가 관측은 서가에도 아래의 목록에도 없다.
    expect(textOf(html)).not.toContain('식별 불가')
    expect(textOf(html)).not.toContain('2단')
    const hidden = getScanStore()
      .getReviews(5, { shelfId: shelf.id })
      .items.content.map((item) => item.observationId)
    expect(observedIds(html)).not.toContain(hidden[0])
  })

  it('정상 도서에는 색 강조나 표시를 더하지 않고, 정상 건수는 누를 수 없는 요약 항목이다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)
    const plain = [...html.matchAll(/data-fill="plain" data-markers="([^"]*)"/g)].map((m) => m[1])

    expect(plain.length).toBeGreaterThan(0)
    expect(new Set(plain)).toEqual(new Set(['']))
    expect(html).not.toContain('s3d-marker shelf-swatch--normal')
    expect(chipsOf(html)).toMatch(/^정상 \d+권 오배치/)
    expect(html).toMatch(/<span class="shelf-chip shelf-chip--normal">/)
    expect(html).not.toMatch(/<button [^>]*class="shelf-chip shelf-chip--normal"/)
  })

  it('표시가 둘인 도서는 점검 상태, 폐기 검토 순서로 나란히 놓고 책은 점검 상태의 색이다', async () => {
    const shelf = await load('A-01', 5)
    const html = renderSession(5, shelf.id)
    const sets = [...html.matchAll(/data-markers="([^"]+)"/g)].map((m) => m[1])
    const pairs = sets.filter((set) => set.includes(' '))

    expect(pairs).toEqual(['misplaced disposal'])
    expect(html).toMatch(/data-fill="misplaced" data-markers="misplaced disposal"/)
    // 나란히 놓는 모양은 표시가 둘인 도서에만 쓰고, 왼쪽부터 점검 상태, 폐기 검토다.
    expect(html.match(/s3d-markers--pair/g)).toHaveLength(pairs.length)
    expect(html).toMatch(/s3d-markers--pair[^>]*><span class="s3d-marker shelf-swatch--misplaced"><\/span><span class="s3d-marker shelf-swatch--disposal">/)
    expect(sets.length).toBeGreaterThan(pairs.length)
  })

  it('검토 중 회차는 검토 필요를 보여 주고 폐기 검토는 확정 후라고 알린다', async () => {
    const shelf = await load('B-02', 2)
    const html = renderSession(2, shelf.id)

    expect(fillsOf(html)).toEqual(new Set(['plain', 'misplaced', 'reviewRequired']))
    expect([...markerSets(html)].join(' ')).not.toContain('disposal')
    expect(chipsOf(html)).toContain('검토 필요 1권')
    expect(textOf(html)).toContain('소재불명·폐기 검토 후보는 확정 후 산출됩니다.')
  })

  it('관측 도서만 누를 수 있고 위·아래 단의 장식은 읽기와 선택에서 빠진다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)
    const decorations = html.split('data-tier=').filter((part) => part.startsWith('"decoration"'))

    expect(decorations).toHaveLength(2)
    expect(html.match(/aria-hidden="true" data-tier="decoration"/g)).toHaveLength(2)
    for (const part of decorations) {
      // 다음 단이나 조작 버튼 앞까지가 이 단이다.
      const tier = part.split(/data-tier=|class="s3d-toolbar"/)[0]
      expect(tier).not.toContain('data-candidate-id')
      expect(tier).toContain('s3d-book')
      expect(tier).not.toContain('<button')
      expect(tier).not.toContain('data-observation-id')
    }
    const buttons = [...html.matchAll(/<button type="button" class="s3d-front"[^>]*>(.*?)<\/button>/g)]
    // 관측 도서마다 하나이고, 소재불명 예상 위치가 하나 더 있다.
    expect(buttons).toHaveLength(observedIds(html).length + 1)
    // 책등에는 글이 없다.
    expect(buttons.map(([, inner]) => textOf(inner).trim()).join('')).toBe('')
    expect(html).toMatch(/aria-pressed="false" aria-label="관측 순서 1번째, [^"]+"/)
  })

  it('처음에는 회전과 원근이 없는 2D 보기이고, 3D로 바꿀 수 있다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)

    expect(html).toContain('data-dimension="2d"')
    expect(html).toContain('data-mode="move"')
    // 도서가 많은 서가는 기본 배율에서 왼쪽 끝부터 보인다.
    expect(html).toMatch(/data-view="0\.0 0\.0 1\.000 [1-9]\d+ 0"/)
    expect(html).not.toMatch(/perspective|rotate[XY]\(0|transform-origin/)
    expect(html).toMatch(/aria-label="2D 보기" aria-pressed="true"[^>]*>2D</)
    expect(html).toMatch(/aria-label="3D 보기" aria-pressed="false"[^>]*>3D</)
  })

  it('2D의 보기 조작은 확대·축소·전체 보기이고 회전과 이동 전환이 없다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)

    for (const label of ['축소', '확대', '전체 보기']) expect(html).toContain(`aria-label="${label}"`)
    expect(html).not.toMatch(/aria-label="축소" disabled/)
    for (const label of ['이동', '회전', '기본 보기']) expect(html).not.toContain(`aria-label="${label}"`)
  })

  it('다 들어오는 서가에서는 축소할 수 없고 같은 버튼이 기본 보기다', async () => {
    const shelf = await load('F-01')
    const html = renderTab(shelf.id)

    expect(html).toMatch(/aria-label="축소" disabled=""/)
    expect(html).toContain('aria-label="기본 보기"')
    expect(html).not.toContain('aria-label="전체 보기"')
  })
})

describe('소재불명 예상 위치', () => {
  const candidateIds = (html: string) => [...html.matchAll(/data-candidate-id="(\d+)"/g)].map((m) => Number(m[1]))

  it('관측 도서와 구분해 점선 자리와 소재불명 표시를 두고 추정임을 알린다', async () => {
    const shelf = await load('A-02', 5)
    const html = renderSession(5, shelf.id)

    expect(candidateIds(html)).toEqual([5])
    const ghost = /<div class="s3d-book s3d-book--expected"[^>]*data-candidate-id="5">(.*?)<\/button>/.exec(html)![0]
    expect(ghost).toContain('shelf-swatch--missing')
    expect(ghost).toContain('aria-label="소재불명 도서의 예상 위치, 청구기호 기준 추정, A-02 소장 도서 330"')
    expect(ghost).not.toContain('data-observation-id')
    expect(ghost).not.toContain('s3d-left')
    expect(observedIds(html)).toHaveLength(getScanStore().getShelfObservations(5, shelf.id).observations.length - 1)
    expect(textOf(html)).toContain('빨간 점선은 소재불명 도서의 예상 배치 위치입니다.')
    expect(textOf(html)).toContain('점검 결과는 가운데 단에만 표시됩니다.')
    expect(chipsOf(html)).toContain('소재불명 1권')
  })

  it('추정할 수 없는 서가에는 점선 자리와 안내가 없다', async () => {
    const shelf = await load('C-01', 121)
    const html = renderSession(121, shelf.id)

    expect(candidateIds(html)).toEqual([])
    expect(textOf(html)).not.toContain('빨간 점선')
    expect(chipsOf(html)).toContain('소재불명 1권')
  })

  const missingCard = (props: Partial<Parameters<typeof MissingSheet>[0]> = {}) => {
    const candidate = getScanStore().getMissingCandidates(5, { size: 100 }).content[0]
    return render(
      createElement(MissingSheet, {
        sessionId: 5,
        candidate,
        position: null,
        onPrevious: null,
        onNext: null,
        onClose: () => {},
        onPendingChange: () => {},
        ...props,
      }),
    )
  }

  it('조치 카드는 도서와 배치 정보, 추정 위치, 확인 결과만 저장한다는 안내를 보여 주고 단은 말하지 않는다', async () => {
    const shelf = await load('A-02', 5)
    const candidate = getScanStore()
      .getMissingCandidates(5, { size: 100 })
      .content.find((c) => c.expectedShelfId === shelf.id)!
    const reference = (callNumber: string) => ({ observationId: 1, book: { ...candidate.book, callNumber } })
    const position = { candidate, previous: reference('120.20 가0277'), next: reference('120.21 가0278') }
    const html = missingCard({ candidate, position })
    const text = textOf(html)

    expect(text).toContain('도서 확인 및 조치 소재불명 A-02 소장 도서 330 120.205 가0330 등록번호: EM0000330')
    expect(text).toContain('정상 배치 서가 A-02 서가')
    expect(text).toContain('예상 위치 120.20 가0277 다음, 120.21 가0278 앞 (청구기호 기준 추정)')
    expect(text).toContain('확인 상태 확인 전')
    expect(text).toContain('도서의 현재 서가')
    expect(text).toContain('정상으로 처리하기 도서를 찾아 정상 배치 서가에 두었습니다.')
    expect(text).toContain(MISSING_EFFECT_TEXT)
    expect(html).not.toMatch(/<input type="radio"[^>]*checked/)
    expect(html).toMatch(/<button[^>]*action-save"[^>]*disabled=""[^>]*>조치 완료/)
    expect(text).not.toMatch(/\d단/)
  })

  it('조치를 마친 후보는 기록만 보여 주고 다시 조치하게 하지 않는다', () => {
    const base = getScanStore().getMissingCandidates(5, { size: 100 }).content[0]
    const candidate = {
      ...base,
      status: 'FOUND' as const,
      reviewedBy: 1,
      reviewedByName: '이사서',
      reviewedAt: '2026-11-26T12:00:00',
      note: '다른 서가에서 찾음',
      // 도서가 정상 배치 서가에 반영된 기록
      book: { ...base.book, lifecycleStatus: 'NORMAL' as const, currentShelfId: base.expectedShelfId, currentShelfCode: base.expectedShelfCode },
    }
    const html = missingCard({ candidate })
    const text = textOf(html)

    // 조치자 이름은 응답의 이름을 쓴다.
    expect(text).toContain('조치 기록 조치 결과 정상으로 처리하기 (찾음) 조치자 이사서 조치 일시 2026.11.26 12:00 조치 메모 다른 서가에서 찾음')
    expect(text).toContain(`도서의 현재 서가가 정상 배치 서가(${base.expectedShelfCode})로 반영되었습니다.`)
    expect(html).not.toContain('type="radio"')
    expect(text).not.toContain('조치 완료')
    expect(text).not.toContain('예상 위치')
  })

  it('도서에 반영되지 않은 기록은 현재 서가가 다르다고 알린다', () => {
    const base = getScanStore().getMissingCandidates(5, { size: 100 }).content[0]
    const candidate = { ...base, status: 'FOUND' as const, reviewedBy: 1, reviewedByName: null, reviewedAt: '2026-11-26T12:00:00' }
    const text = textOf(missingCard({ candidate: { ...candidate, book: { ...base.book, currentShelfId: 999, currentShelfCode: 'Z-99' } } }))
    expect(text).toContain('도서에 반영되지 않았거나 그 뒤에 도서가 옮겨졌습니다. 도서의 현재 서가는 Z-99입니다.')
  })

  it.each<[string, boolean, boolean]>([
    ['첫 대상', false, true],
    ['가운데', true, true],
    ['마지막 대상', true, false],
  ])('조치 카드의 이전·다음은 %s에서 갈 곳이 있는 쪽만 누를 수 있다', (_label, hasPrevious, hasNext) => {
    const html = missingCard({ onPrevious: hasPrevious ? () => {} : null, onNext: hasNext ? () => {} : null })
    const disabled = (label: string) => new RegExp(`aria-label="${label}"[^>]*disabled=""`).test(html)

    expect([disabled('이전 도서'), disabled('다음 도서')]).toEqual([!hasPrevious, !hasNext])
  })

  it('목록은 추정한 후보에는 위치 보기, 그 밖에는 조치하기나 기록 보기를 두고 권수에서 종결한 후보를 뺀다', async () => {
    const base = getScanStore().getMissingCandidates(5, { size: 100 }).content[0]
    const of = (candidateId: number, status: MissingCandidateStatus, title: string) => ({
      ...base,
      candidateId,
      status,
      book: { ...base.book, title },
    })
    const located = of(1, 'PENDING', '추정한 도서')
    const reference = { observationId: 1, book: base.book }
    const html = render(
      createElement(MissingList, {
        candidates: [located, of(2, 'NOT_FOUND', '추정 못 한 도서'), of(3, 'FOUND', '찾은 도서')],
        expected: [{ candidate: located, previous: reference, next: reference }],
        unlocated: [of(2, 'NOT_FOUND', '추정 못 한 도서')],
        pendingText: '위치 판단 보류',
        onShow: () => {},
        onClose: () => {},
      }),
    )
    const items = html.split('<li').slice(1)

    expect(items[0]).toContain('aria-label="추정한 도서 위치 보기"')
    expect(textOf(`<li${items[1]}`)).toContain('위치 추정 불가')
    expect(items[1]).not.toContain('위치 보기')
    expect(items[1]).toContain('aria-label="추정 못 한 도서 조치하기"')
    expect(textOf(`<li${items[2]}`)).not.toMatch(/위치 보기|위치 추정 불가/)
    expect(items[2]).toContain('aria-label="찾은 도서 기록 보기"')
    expect(textOf(html)).toContain('소재불명 2권')
    expect(textOf(html)).toContain('조치를 마친 도서 1권은 아래에 있습니다.')
  })

  it.each([
    ['loading', 'ready', '위치 확인 중'],
    ['ready', 'loading', '위치 확인 중'],
    ['error', 'ready', '위치 정보 조회 실패'],
    ['ready', 'error', '위치 정보 조회 실패'],
    ['loading', 'error', '위치 정보 조회 실패'],
    ['ready', 'ready', '위치 판단 보류'],
    ['notProduced', 'ready', '위치 판단 보류'],
  ] as const)('관측 %s, 검토 %s이면 판단하지 못한 후보는 "%s"이다', (observations, reviews, text) => {
    expect(pendingPositionText(observations, reviews)).toBe(text)
  })

  it('판단 전의 후보는 추정 불가라 하지 않고, 추정한 후보와 종결 후보의 표시는 그대로다', () => {
    const base = getScanStore().getMissingCandidates(5, { size: 100 }).content[0]
    const of = (candidateId: number, status: MissingCandidateStatus) => ({ ...base, candidateId, status })
    const reference = { observationId: 1, book: base.book }
    const html = render(
      createElement(MissingList, {
        candidates: [of(1, 'PENDING'), of(2, 'NOT_FOUND'), of(3, 'RESOLVED')],
        expected: [{ candidate: of(1, 'PENDING'), previous: reference, next: null }],
        unlocated: null,
        pendingText: '위치 확인 중',
        onClose: () => {},
      }),
    )
    const items = html.split('<li').slice(1).map((item) => textOf(`<li${item}`))

    expect(items[0]).toContain('위치 보기')
    expect(items[1]).toContain('위치 확인 중')
    expect(items[2]).not.toMatch(/위치/)
    expect(textOf(html)).not.toContain('위치 추정 불가')
  })
})

describe('예상 위치 확인 불가 영역', () => {
  const sectionOf = (html: string) => /<section class="shelf-unlocated".*?<\/section>/.exec(html)?.[0] ?? null

  it('추정 가능한 후보는 점선 자리로, 추정할 수 없는 후보는 아래의 도서 정보로 나눠 보여 준다', async () => {
    const shelf = await load('E-02', 123)
    const html = renderSession(123, shelf.id)
    const section = sectionOf(html)!
    const text = textOf(section)

    expect([...html.matchAll(/data-candidate-id="(\d+)"/g)].map((m) => m[1])).toEqual(['7', '8'])
    expect(text).toContain('소재불명 예상 위치 확인 불가 (3권)')
    expect(text).toContain('현재 점검 결과로는 해당 도서의 서가 내 예상 위치를 확인할 수 없습니다.')
    expect(section.match(/<li>/g)).toHaveLength(3)
    expect(text).toContain('소재불명 분실 의심 서가 내 위치 추정 불가 E-02 소장 도서 386 260.05 가0386 등록번호 EM0000407 정상 배치 E-02 서가')
    expect(text).toContain('참 260.5 가0398 등록번호 EM0000398')
    // 점선 자리의 도서와 찾은 도서는 아래에 없다. 자리를 뜻하는 정보는 만들지 않는다.
    for (const other of ['EM0000370', 'EM0000397', 'EM0000412']) expect(text).not.toContain(other)
    expect(text).not.toMatch(/\d단|번째|cm| 다음, /)
    // 버튼은 목록을 펼치는 것과 도서마다의 조치하기다.
    expect(section.match(/<button/g)).toHaveLength(4)
    expect(section.match(/조치하기<\/button>/g)).toHaveLength(3)
    expect(section).not.toContain('s3d-')
    // 서가 영역 밖, 그 아래에 둔다.
    expect(html.indexOf('class="shelf-unlocated"')).toBeGreaterThan(html.indexOf('class="s3d-toolbar"'))
    expect(chipsOf(html)).toContain('소재불명 5권')
    expect(chipsOf(html)).toContain('소재불명 조치 완료 1권')
  })

  it('처음에는 건수와 안내, 목록 보기만 보이고 도서 목록은 접혀 있다', async () => {
    const shelf = await load('C-01', 121)
    const html = renderSession(121, shelf.id)
    const section = sectionOf(html)!

    expect(section).toMatch(/<button type="button" class="shelf-unlocated-toggle" aria-expanded="false" aria-controls="shelf-unlocated-books">목록 보기</)
    expect(section).toContain('<ul id="shelf-unlocated-books" hidden="">')
    expect(textOf(section)).not.toContain('목록 접기')
    // 접힌 동안에는 서가 영역의 높이를 고정하지 않는다.
    expect(html).toMatch(/<div class="shelf-stage">/)
  })

  it.each<[number, string]>([
    [5, 'A-01'],
    [6, 'A-01'],
    [120, 'B-01'],
  ])('회차 %i의 %s에는 영역이 없다', async (sessionId, code) => {
    const shelf = await load(code, sessionId)
    expect(sectionOf(renderSession(sessionId, shelf.id))).toBeNull()
  })

  it('후보를 조회하지 못하면 영역 대신 기존의 조회 오류를 알린다', async () => {
    const shelf = await load('C-01', 121)
    client.removeQueries({ queryKey: allMissingCandidatesQueryOptions(121).queryKey })
    vi.spyOn(getScanStore(), 'getMissingCandidates').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(allMissingCandidatesQueryOptions(121))
    const html = renderSession(121, shelf.id)

    expect(sectionOf(html)).toBeNull()
    expect(textOf(html)).toContain('불러오지 못한 정보: 소재불명 후보')
  })

  it('후보를 받기 전에는 영역이 없다', async () => {
    const shelf = await load('C-01', 121)
    client.removeQueries({ queryKey: allMissingCandidatesQueryOptions(121).queryKey })
    expect(sectionOf(renderSession(121, shelf.id))).toBeNull()
  })
})

describe('상태별 화면', () => {
  it('점검 이력이 없는 서가는 빈 서가와 이력 없음을 보여 준다', async () => {
    const shelf = await load('F-01')
    const html = renderTab(shelf.id)

    expect(textOf(html)).toContain('F-01 서가 점검 이력 없음')
    expect(chipsOf(html)).toBe('점검 이력 없음')
    expect(observedIds(html)).toEqual([])
    expect(html).toContain('data-tier="decoration"')
  })

  it.each([
    [1, 'A-01', '수신 대기'],
    [3, 'C-04', '관측 없음'],
    [5, 'A-04', '점검 대상 아님'],
  ])('회차 %i의 %s 서가는 %s이며 0건이나 정상으로 쓰지 않는다', async (sessionId, code, text) => {
    // 회차의 대상이 아닌 사용 중 서가를 만든다.
    const data = createSeedData()
    data.shelves.find((s) => s.shelfCode === 'A-04')!.active = true
    resetScanStore({ now: () => NOW, data })
    const shelf = await load(code, sessionId)
    const html = renderSession(sessionId, shelf.id)

    expect(chipsOf(html)).toContain(text)
    expect(chipsOf(html)).not.toMatch(/정상| 0[건권]/)
    expect(observedIds(html)).toEqual([])
  })

  it('검토 결과를 불러오지 못하면 알리고 그 도서를 정상이나 검토 필요로 칠하지 않는다', async () => {
    const shelf = await load('B-02', 2)
    client.removeQueries({ queryKey: allScanReviewsQueryOptions(2).queryKey })
    vi.spyOn(getScanStore(), 'getReviews').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(allScanReviewsQueryOptions(2))
    const html = renderSession(2, shelf.id)

    expect(textOf(html)).toContain('불러오지 못한 정보: 사서 검토 결과')
    expect(chipsOf(html)).toContain('검토 결과 확인 불가')
    // 검토 대상의 결과를 모르면 자동 정상만으로 정상 건수를 쓰지 않는다.
    expect(chipsOf(html)).toContain('정상 확인 불가')
    expect(chipsOf(html)).not.toMatch(/정상 \d+권/)
    expect(fillsOf(html)).toContain('unconfirmed')
    expect(fillsOf(html)).not.toContain('reviewRequired')
  })

  it('평가가 없는 회차는 폐기 검토를 미산출로 알린다', async () => {
    const shelf = await load('C-01', 121)
    expect(chipsOf(renderSession(121, shelf.id))).toContain('폐기 검토 미산출')
  })

  it('관측 목록을 불러오지 못하면 건수는 두고 오류와 재시도를 보여 준다', async () => {
    const shelf = await load('A-02', 5)
    client.removeQueries({ queryKey: shelfObservationsQueryOptions(5, shelf.id).queryKey })
    vi.spyOn(getScanStore(), 'getShelfObservations').mockImplementation(() => {
      throw new Error('실패')
    })
    await client.prefetchQuery(shelfObservationsQueryOptions(5, shelf.id))
    const html = renderSession(5, shelf.id)

    expect(textOf(html)).toContain('불러오지 못한 정보: 관측 도서 다시 시도')
    expect(textOf(html)).toContain('도서 목록을 확인할 수 없습니다.')
    expect(chipsOf(html)).toContain('오배치')
    expect(observedIds(html)).toEqual([])
  })

  it('회차가 없다는 응답을 받으면 받아 둔 서가도 보여 주지 않는다', async () => {
    const shelf = await load('A-02', 5)
    const observer = new QueryObserver(client, scanAnalysisQueryOptions(5))
    const { ApiError, ERROR_CODE } = await import('@/api/ApiError')
    vi.spyOn(getScanStore(), 'getAnalysis').mockImplementation(() => {
      throw new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: 'x', errors: [] })
    })
    await observer.refetch()
    const html = renderSession(5, shelf.id)

    expect(textOf(html)).toContain('장서점검 회차를 찾을 수 없습니다. 다시 시도')
    expect(html).not.toContain('s3d-')
  })

  it('그 점검의 배치도에 없는 서가를 알린다', async () => {
    await load('A-02', 5)
    const other = shelfOf('C-01')
    expect(textOf(renderSession(5, other.id))).toContain('이 점검의 서가 배치도에 없는 서가입니다.')
  })

  it('없는 서가와 올바르지 않은 주소를 알린다', async () => {
    await client.prefetchQuery(shelfQueryOptions(99_999))
    expect(textOf(renderTab(99_999))).toContain('서가를 찾을 수 없습니다')
    expect(textOf(renderTab('abc'))).toContain('올바르지 않은 서가 주소입니다')
    expect(textOf(renderTab(1, '?session=abc'))).toContain('올바르지 않은 회차 주소입니다')
    expect(textOf(renderSession(0, 1))).toContain('올바르지 않은 회차 주소입니다')
    expect(textOf(renderSession(5, 'abc'))).toContain('올바르지 않은 서가 주소입니다')
  })

  it('받기 전에는 불러오는 중이다', () => {
    expect(textOf(renderTab(1))).toContain('불러오는 중')
  })
})

describe('도서 정보 카드', () => {
  /** 화면과 같은 조회로 만든 서가의 도서 */
  async function booksOf(sessionId: number, code: string) {
    const shelf = await load(code, sessionId)
    let model!: ShelfDetailModel
    const session = getScanStore().getSession(sessionId)
    function Probe() {
      model = useShelfDetail({ shelfId: shelf.id, zone: shelf.zone!, basis: { status: 'ready', session } }).model
      return null
    }
    render(createElement(Probe))
    if (model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
    return model
  }
  const context = (finalized: boolean, evaluation: CardContext['status']['evaluation'] = 'complete'): CardContext => ({
    finalized,
    status: { disposal: 'ready', evaluation },
  })
  const card = (book: ShelfBook, cardContext: CardContext, children?: ReactNode) =>
    textOf(
      render(
        createElement(
          BookInfoCard,
          { book, context: cardContext, onPrevious: null, onNext: () => {}, onClose: () => {} },
          children,
        ),
      ),
    )

  it('오배치한 폐기 검토 도서는 도서 정보, 정상 배치 서가, 폐기 검토를 보여 준다', async () => {
    const { books } = await booksOf(5, 'A-01')
    const book = books!.find((b) => b.appearance.markers.length === 2)!
    const text = card(book, context(true, 'partial'))

    expect(text).toContain('오배치 폐기 검토')
    expect(text).not.toContain('관측 순서')
    expect(text).toContain(`${book.book!.title} ${book.book!.callNumber}`)
    expect(text).toContain(`등록번호 ${book.book!.registrationNo}`)
    expect(text).toContain(`정상 배치 ${book.bookDetail!.expectedShelfCode} 서가`)
    // 정상 배치 서가만 강조한다.
    const markup = render(
      createElement(BookInfoCard, { book, context: context(true), onPrevious: null, onNext: null, onClose: () => {} }),
    )
    expect(markup.match(/class="shelf-field--highlight">[^<]*/g)).toEqual([
      `class="shelf-field--highlight">${book.bookDetail!.expectedShelfCode} 서가`,
    ])
    expect(text).toContain('폐기 검토 대상')
    expect(text).not.toContain('2단')
  })

  it('폐기 검토 후보인 정상 도서는 폐기 검토 배지만 붙이고, 판정과 후보 정보는 그대로다', async () => {
    const { books } = await booksOf(5, 'A-01')
    const book = books!.find((b) => b.status === 'NORMAL' && b.disposalCandidate === true)!
    const pills = (target: ShelfBook) => {
      const markup = render(
        createElement(BookInfoCard, { book: target, context: context(true), onPrevious: null, onNext: null, onClose: () => {} }),
      )
      return [...markup.matchAll(/<span class="shelf-pill shelf-pill--(\w+)">/g)].map((m) => m[1])
    }

    expect(pills(book)).toEqual(['disposal'])
    expect(card(book, context(true))).toContain('폐기 검토 대상')
    expect(card(book, context(true))).toContain(`등록번호 ${book.book!.registrationNo}`)
    expect([book.status, book.observation.analysisStatus, book.appearance]).toEqual([
      'NORMAL',
      'NORMAL',
      { fill: 'disposal', markers: ['disposal'] },
    ])
    // 폐기 후보가 아닌 정상 도서와 다른 이상 상태의 배지는 그대로다.
    expect(pills(books!.find((b) => b.status === 'NORMAL' && b.disposalCandidate !== true)!)).toEqual(['NORMAL'])
    expect(pills(books!.find((b) => b.appearance.markers.length === 2)!)).toEqual(['MISPLACED', 'disposal'])
  })

  it('검토 필요 도서는 Vision 인식 정보와 사유를 보여 주고 폐기 검토를 말하지 않는다', async () => {
    const { books } = await booksOf(2, 'B-02')
    const text = card(books!.find((b) => b.status === 'REVIEW_REQUIRED')!, context(false))

    expect(text).toContain('검토 필요')
    expect(text).not.toContain('관측 순서')
    expect(text).toContain('Vision 인식 정보 일치하는 도서 없음 인식 라벨 005.74 김99ㄷ')
    expect(text).not.toContain('폐기 검토')
    expect(text).not.toContain('자동 매칭 도서')
  })

  it('자동 매칭 도서가 있는 검토 필요 도서는 그 정보를 함께 보여 준다', async () => {
    const { books } = await booksOf(2, 'B-03')
    const book = books!.find((b) => b.status === 'REVIEW_REQUIRED')
    // 회차 2의 B-03 중복 관측은 하나를 확정하고 하나를 제외했으므로, 확정 전의 목록으로 만든다.
    expect(book).toBeUndefined()
    const pending = getScanStore().getShelfObservations(2, shelfOf('B-03').id).observations
    const observation = pending.find((o) => o.analysisStatus === 'REVIEW_REQUIRED')!
    const text = card(
      {
        observationId: observation.observationId,
        observation,
        status: 'REVIEW_REQUIRED',
        resolution: null,
        invalidDecision: null,
        actionUnknown: false,
        review: null,
        book: observation.matchedBook,
        bookDetail: observation.matchedBook,
        disposalCandidate: null,
        disposalState: null,
        appearance: { fill: 'reviewRequired', markers: ['reviewRequired'] },
      },
      context(false),
    )
    expect(text).toContain(`자동 매칭 도서 ${observation.matchedBook!.title}`)
    expect(text).toContain('인식 정보 없음')
  })

  it('사서가 확정한 도서를 보여 주고, 알 수 없는 정상 배치 서가는 확인 불가다', async () => {
    const { books } = await booksOf(3, 'C-03')
    const book = books!.find((b) => b.observationId === 213)!
    expect(card(book, context(false))).toContain(`${book.review!.finalBook!.title}`)
    const misplaced = bookCardView({ ...book, status: 'MISPLACED' }, context(false))
    expect(misplaced.identified!.fields).toContainEqual({ label: '정상 배치', value: '확인 불가' })
    expect(misplaced.identified!.fields).toContainEqual({ label: '폐기 검토', value: '확정 후 산출' })
  })

  it.each<[boolean | null, CardContext['status'], string]>([
    [true, { disposal: 'ready', evaluation: 'loading' }, '대상'],
    [false, { disposal: 'ready', evaluation: 'complete' }, '대상 아님'],
    [null, { disposal: 'loading', evaluation: 'complete' }, '불러오는 중'],
    [null, { disposal: 'ready', evaluation: 'loading' }, '불러오는 중'],
    [null, { disposal: 'ready', evaluation: 'none' }, '미산출'],
    [null, { disposal: 'ready', evaluation: 'allNotEvaluable' }, '미산출'],
    [null, { disposal: 'ready', evaluation: 'partial' }, '확인 불가'],
    [null, { disposal: 'ready', evaluation: 'error' }, '확인 불가'],
    [null, { disposal: 'error', evaluation: 'none' }, '확인 불가'],
  ])('후보 여부 %s, %o은 "%s"이다', (disposalCandidate, status, text) => {
    expect(disposalText({ disposalCandidate } as ShelfBook, { finalized: true, status })).toBe(text)
  })

  it('카드 아래에 다른 화면의 내용을 이어 붙일 수 있다', async () => {
    const { books } = await booksOf(5, 'A-02')
    expect(card(books![0], context(true), createElement('p', null, '추가 영역'))).toContain('추가 영역')
  })

  it('후보 목록은 소재불명 도서와 폐기 검토 도서를 읽기 전용으로 보여 준다', async () => {
    const { missing, disposal } = await booksOf(5, 'A-02')
    const missingText = textOf(render(createElement(MissingList, { candidates: missing!, unlocated: null, pendingText: '', onClose: () => {} })))
    expect(missingText).toContain(`소재불명 1권`)
    expect(missingText).toContain(`${missing![0].book.title}`)
    expect(missingText).toContain('확인 전')

    const unknown = { ...disposal!, assigned: disposal!.assigned.map((b, i) => ({ ...b, observedHere: i ? null : false })) }
    const text = textOf(render(createElement(DisposalList, { disposal: unknown, onClose: () => {} })))
    expect(text).toContain('이번 점검에서 미관측')
    expect(text).toContain('관측 여부 확인 불가')
  })
})
