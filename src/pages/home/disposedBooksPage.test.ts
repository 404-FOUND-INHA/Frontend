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
import { DISPOSED_VISIBLE_STEP, disposedCountText, searchDisposed } from './disposedView'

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
})

describe('홈의 폐기 확정 도서 카드', () => {
  const renderCard = (zone: string) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, null, createElement(DisposedBooksCard, { zone })),
      ),
    )

  it('이 자료실에 폐기 확정 도서가 없어도 전체 목록으로 가는 상세보기를 보여 준다', async () => {
    const zone = '폐기 도서 없는 자료실'
    await client.fetchQuery(disposalDecisionsQueryOptions({ decision: 'DISPOSE', zone, size: DISPOSED_PREVIEW_SIZE }))
    const html = renderCard(zone)
    expect(html).toContain('폐기 확정된 도서가 없습니다')
    expect(html).toMatch(/href="\/disposed"[^>]*>상세보기/)
  })
})
