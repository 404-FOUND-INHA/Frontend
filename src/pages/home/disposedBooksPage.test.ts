import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { allDisposalDecisionsQueryOptions, disposalDecisionsQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { homeKeys } from '@/hooks/home/homeQueries'
import { SEED_DECISIONS, resetDisposalDecisionStore, type StoredDecision } from '@/mocks/disposal/decisionStore'
import { SEED_ZONES } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import DisposedBooksCard, { DISPOSED_PREVIEW_SIZE } from './DisposedBooksCard'
import DisposedBooksPage from './DisposedBooksPage'
import { DIRECT_ENTRY_STATE, disposedListPath, isDirectEntry } from './disposedPaths'
import { DISPOSED_VISIBLE_STEP, disposedCountText, disposedOptions, readDisposedFilters, searchDisposed } from './disposedView'

let client: QueryClient

beforeEach(() => {
  resetScanStore()
  resetDisposalDecisionStore()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  client.setQueryData(homeKeys.rooms(), getScanStore().getRooms())
})
afterEach(() => client.clear())

const render = (path: string) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(Routes, null, createElement(Route, { path: '/disposed', element: createElement(DisposedBooksPage) })),
      ),
    ),
  )

const book = (title: string, callNumber: string, registrationNo: string) =>
  ({ title, callNumber, registrationNo }) as DisposalDecisionResponse

describe('폐기 확정 도서 검색', () => {
  const items = [book('데이터베이스 시스템', '005.74 김12ㄷ', 'EM209418'), book('운영체제', '005.43 이54ㅇ', 'EM100001')]

  it('제목·청구기호·등록번호에서 대소문자와 공백을 무시하고 찾는다', () => {
    expect(searchDisposed(items, '데이터').map((i) => i.title)).toEqual(['데이터베이스 시스템'])
    expect(searchDisposed(items, '005.74김12').map((i) => i.title)).toEqual(['데이터베이스 시스템'])
    expect(searchDisposed(items, 'em1000').map((i) => i.title)).toEqual(['운영체제'])
    expect(searchDisposed(items, '  ')).toHaveLength(2)
    expect(searchDisposed(items, '없는 책')).toEqual([])
  })

  it('권수 문구: 검색 중이면 결과와 전체를 함께', () => {
    expect(disposedCountText(6, 6, '')).toBe('총 6권')
    expect(disposedCountText(6, 2, '데이터')).toBe('검색 결과 2권 / 총 6권')
  })

  it('목록 주소', () => {
    expect(disposedListPath()).toBe('/disposed')
    expect(disposedListPath('인문 과학')).toBe('/disposed?zone=%EC%9D%B8%EB%AC%B8+%EA%B3%BC%ED%95%99')
  })

  it('주소로 바로 들어왔는지: 첫 진입 키이거나, 자료실을 바꾸며 넘긴 상태가 있으면 바로 들어온 것이다', () => {
    expect(isDirectEntry({ key: 'default', state: null })).toBe(true)
    expect(isDirectEntry({ key: 'a1b2', state: DIRECT_ENTRY_STATE })).toBe(true)
    expect(isDirectEntry({ key: 'a1b2', state: null })).toBe(false)
    expect(isDirectEntry({ key: 'a1b2', state: { directEntry: 'yes' } })).toBe(false)
  })
})

describe('폐기 확정 도서 상세 필터', () => {
  const items = [
    { ...book('다', '003', 'EM03'), sessionId: 4, sessionName: '정기', shelf: null, memo: '  ',
      finalScore: null, decidedAt: '2026-11-02T09:00:00' },
    { ...book('가', '001', 'EM01'), sessionId: 3, sessionName: '정기', shelf: { shelfId: 7, shelfCode: 'A-10' },
      memo: '훼손', finalScore: 80.25, decidedAt: '2026-11-01T23:59:59.999999' },
    { ...book('나', '002', 'EM02'), sessionId: 3, sessionName: '정기', shelf: { shelfId: 8, shelfCode: 'A-2' },
      memo: null, finalScore: 0, decidedAt: '2026-11-01T00:00:00' },
  ] as DisposalDecisionResponse[]
  const filter = (params: string, keyword = '', sort = 'recent') =>
    searchDisposed(items, keyword, readDisposedFilters(new URLSearchParams(params)), sort).map(b => b.title)

  it('서가·회차·확정일·점수·메모와 검색어를 동시에 적용한다', () => {
    const params = 'shelf=7&session=3&from=2026-11-01&to=2026-11-01&minScore=80.25&maxScore=80.25&memo=with'
    expect(filter(params, 'em01')).toEqual(['가'])
    expect(filter(params, 'em02')).toEqual([])
    expect(filter('session=4&memo=with')).toEqual([])
    expect(filter('session=3&shelf=8')).toEqual(['나'])
  })

  it('당일 자정부터 마지막 소수 초까지 포함하고 한쪽 범위도 적용한다', () => {
    expect(filter('from=2026-11-01&to=2026-11-01')).toEqual(['가', '나'])
    expect(filter('from=2026-11-02')).toEqual(['다'])
    expect(filter('to=2026-11-01')).toEqual(['가', '나'])
  })

  it('점수 0과 미평가를 구분하고, 서가와 메모가 없는 책도 찾는다', () => {
    expect(filter('minScore=0')).toEqual(['가', '나'])
    expect(filter('maxScore=0')).toEqual(['나'])
    expect(filter('memo=without')).toEqual(['다', '나'])
    expect(filter('shelf=none')).toEqual(['다'])
  })

  it('점수 없는 도서는 점수순의 끝에 두며 원래 목록 순서는 유지한다', () => {
    expect(filter('', '', 'high')).toEqual(['가', '나', '다'])
    expect(filter('', '', 'low')).toEqual(['나', '가', '다'])
    expect(filter('', '', 'title')).toEqual(['가', '나', '다'])
    expect(filter('', '', 'oldest')).toEqual(['나', '가', '다'])
    expect(filter('')).toEqual(['다', '가', '나'])
  })

  it('같은 이름의 회차는 번호로 구별하고 서가는 코드의 숫자 순으로 정렬한다', () => {
    const { shelves, sessions } = disposedOptions(items)
    expect([...sessions.values()]).toEqual(['#4 · 정기', '#3 · 정기'])
    expect(shelves.get('none')).toBe('서가 미지정')
    expect([...shelves.values()].filter(s => s.startsWith('A'))).toEqual(['A-2', 'A-10'])
  })

  it('주소의 잘못된 조건을 무시한다', () => {
    expect(filter('shelf=x&from=2026-02-30&maxScore=-1&minScore=101&memo=x&session=0')).toHaveLength(3)
  })
})

describe('폐기 확정 도서 목록 화면', () => {
  it('전체 자료실 칩과 자료실별 칩, 검색창을 보여 주고 기본은 전체다', async () => {
    await client.fetchQuery(allDisposalDecisionsQueryOptions('DISPOSE'))
    const html = render('/disposed')
    expect(html).toMatch(/aria-pressed="true">전체<\/button>/)
    for (const room of getScanStore().getRooms()) expect(html).toContain(`>${room.zone}</button>`)
    expect(html).toContain('제목, 청구기호, 등록번호로 검색')
    expect(html).toContain('전체 자료실')
    // 전체를 볼 때는 도서마다 자료실을 보여 준다.
    expect(html).toContain(`${SEED_ZONES.HUMANITIES}<span aria-hidden="true"> · </span>등록번호`)
  })

  it('주소의 자료실을 골라 둔 채로 그 자료실의 폐기 확정 도서를 보여 준다', async () => {
    await client.fetchQuery(allDisposalDecisionsQueryOptions('DISPOSE', SEED_ZONES.HUMANITIES))
    const html = render(disposedListPath(SEED_ZONES.HUMANITIES))
    const disposed = SEED_DECISIONS.filter((d) => d.decision === 'DISPOSE')
    expect(html).toMatch(new RegExp(`aria-pressed="true">${SEED_ZONES.HUMANITIES}</button>`))
    expect(html).toContain(`총 ${disposed.length}권`)
    expect(html.match(/class="home-disposed-item"/g)).toHaveLength(disposed.length)
    expect(html).toContain('표지 훼손 심함')
    expect(html).not.toContain('더보기')
  })

  it('많으면 일부만 보여 주고 남은 권수와 더보기를 보여 준다', async () => {
    const [seed] = SEED_DECISIONS
    const many: StoredDecision[] = Array.from({ length: DISPOSED_VISIBLE_STEP + 5 }, (_, i) => ({ ...seed, id: i + 1 }))
    resetDisposalDecisionStore(many)
    await client.fetchQuery(allDisposalDecisionsQueryOptions('DISPOSE'))
    const html = render('/disposed')
    expect(html.match(/class="home-disposed-item"/g)).toHaveLength(DISPOSED_VISIBLE_STEP)
    expect(html).toContain('더보기 (5권 남음)')
  })

  it('더보기 이전에도 전체 목록에서 조건을 만족한 도서를 찾고 해제 버튼을 표시한다', async () => {
    const many = Array.from({ length: 110 }, (_, i) => ({ ...SEED_DECISIONS[0], id: i + 1, memo: i === 0 ? '보존 기한' : null }))
    resetDisposalDecisionStore(many)
    await client.fetchQuery(allDisposalDecisionsQueryOptions('DISPOSE'))
    const html = render('/disposed?memo=with')
    expect(html).toContain('보존 기한')
    expect(html).toContain('검색 결과 1권 / 총 110권')
    expect(html).toContain('메모 있음 해제')
    expect(html).toContain('전체 초기화')
    expect(html).not.toContain('더보기')
  })
})

describe('홈의 폐기 확정 도서 카드', () => {
  const renderCard = () =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, null, createElement(DisposedBooksCard)),
      ),
    )

  it('자료실 필터 없이 전체 권수와 최근 확정 도서 다섯 권을 보여 준다', async () => {
    await client.fetchQuery(disposalDecisionsQueryOptions({ decision: 'DISPOSE', size: DISPOSED_PREVIEW_SIZE }))
    const html = renderCard()
    expect(html).toContain(`총 ${SEED_DECISIONS.filter(d => d.decision === 'DISPOSE').length}권`)
    expect(html.match(/class="home-disposed-item"/g)).toHaveLength(DISPOSED_PREVIEW_SIZE)
    expect(html).toMatch(/href="\/disposed"[^>]*>상세보기/)
  })

  it('폐기 확정 도서가 없어도 전체 목록으로 가는 상세보기를 보여 준다', async () => {
    resetDisposalDecisionStore([])
    await client.fetchQuery(disposalDecisionsQueryOptions({ decision: 'DISPOSE', size: DISPOSED_PREVIEW_SIZE }))
    const html = renderCard()
    expect(html).toContain('폐기 확정된 도서가 없습니다')
    expect(html).toMatch(/href="\/disposed"[^>]*>상세보기/)
  })
})
