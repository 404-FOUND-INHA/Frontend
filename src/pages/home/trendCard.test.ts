import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { homeKeys } from '@/hooks/home/homeQueries'
import type { ScanSessionResponse } from '@/types/scan/api'
import { finalizedRoomSessions } from './homeView'
import TrendCard from './TrendCard'

// 회차별 상태 추이 카드. 정적 마크업으로 렌더링하며 요청은 보내지 않는다.

let client: QueryClient

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => client.clear())

/** id가 클수록 나중에 확정한 회차 */
const session = (id: number): ScanSessionResponse => ({
  id,
  sessionName: `회차 ${id}`,
  status: 'COMPLETED',
  processingStage: 'ANALYSIS_DONE',
  zone: 'A',
  floorNo: 1,
  plannedStartDate: null,
  startedAt: null,
  finalizedAt: `2026-${String(id).padStart(2, '0')}-01T00:00:00`,
  createdAt: '2026-01-01T00:00:00',
})

/** 완료 회차가 count개일 때 홈이 넘기는 회차로 카드를 렌더링한다. */
function render(count: number) {
  const completed = Array.from({ length: count }, (_, i) => session(i + 1))
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(TrendCard, {
        sessions: finalizedRoomSessions(completed, 'A'),
        rooms: [{ zone: 'A', floorNo: 1, shelfCount: 1, hasOpenSession: false }],
        zone: 'A',
        onZoneChange: () => {},
      }),
    ),
  )
}

const meta = (html: string) => /<option [^>]*selected=""[^>]*>(최근 [^<]*)<\/option>/.exec(html)?.[1] ?? null
/** 표에 실린 회차 이름(표시 순서) */
const rows = (html: string) => [...html.matchAll(/<th scope="row">([^<]*)<\/th>/g)].map((m) => m[1])
const series = (html: string) => html.split('class="home-mini-line"').length - 1

const EMPTY = '확정한 점검 회차가 없습니다'

describe('회차별 상태 추이', () => {
  it('완료 회차가 없어도 자료실 선택은 유지하고 회차 수 선택만 숨긴다', () => {
    const html = render(0)

    expect(meta(html)).toBeNull()
    expect(html).toContain('aria-label="점검 추이 자료실"')
    expect(html).not.toContain('aria-label="최근 점검 회차 수"')
    expect(html).toContain(EMPTY)
    expect(series(html)).toBe(0)
  })

  it.each([
    [1, '최근 1개 회차', ['회차 1']],
    [2, '최근 2개 회차', ['회차 1', '회차 2']],
    [3, '최근 3개 회차', ['회차 1', '회차 2', '회차 3']],
    [4, '최근 3개 회차', ['회차 2', '회차 3', '회차 4']],
    [6, '최근 3개 회차', ['회차 4', '회차 5', '회차 6']],
  ])('완료 회차 %i개: "%s"와 그래프의 회차가 일치한다', (count, label, names) => {
    const html = render(count)

    expect(meta(html)).toBe(label)
    expect(rows(html)).toEqual(names)
    expect(series(html)).toBe(5)
    expect(html).not.toContain(EMPTY)
  })

  it.each([
    [1, 1],
    [4, 4],
    [9, 9],
    [10, 10],
    [12, 10],
  ])('확정 %i회에서 1회부터 %i회까지 빠짐없이 선택한다', (count, limit) => {
    const options = [...render(count).matchAll(/<option value="(\d+)"/g)]
    expect(options.map((match) => Number(match[1]))).toEqual(Array.from({ length: limit }, (_, i) => i + 1))
  })

  it('처음에는 최근 세 회차만 조회한다', () => {
    const html = render(6)
    expect(html.match(/>최근 \d+개 회차<\/option>/g)).toHaveLength(6)
    expect(html).toContain('최근 6개 회차')
    expect(client.getQueryState(homeKeys.analysis(3))).toBeUndefined()
    expect(client.getQueryState(homeKeys.analysis(4))).toBeDefined()
  })

  it.each([0, 3])('완료 회차 %i개: 기준 자료실 이름을 카드 안에 보인다', (count) => {
    expect(render(count)).toContain('<option value="A" selected="">A (1층)</option>')
  })

  it('받은 상태별 권수를 그래프와 표에 보인다', () => {
    client.setQueryData(homeKeys.analysis(1), {
      session: { status: 'COMPLETED' },
      counts: { total: 6, normal: 4, misplaced: 2, reviewRequired: 0 },
    })
    client.setQueryData(homeKeys.missingCount(1), 1)
    client.setQueryData(homeKeys.disposalCount(1), 0)
    const html = render(1)

    expect(html).toContain('<strong>4권</strong>')
    expect(html).toContain('<strong>0권</strong>')
    expect(html.match(/<circle /g)).toHaveLength(5)
    expect(html).not.toContain('<line ')
    expect(html).toContain('<td>4권</td>')
    expect(html).toContain('<td>2권</td>')
  })

  it('중간 회차가 누락되면 선을 연결하거나 증감을 계산하지 않는다', () => {
    client.setQueryData(homeKeys.missingCount(1), 3)
    client.setQueryData(homeKeys.missingCount(3), 1)
    const html = render(3)
    expect(html.match(/<circle /g)).toHaveLength(2)
    expect(html).not.toContain('<line ')
    expect(html).not.toContain('−2권')
  })

  it('회차별 점과 선, 최신 증감을 같은 데이터로 표시한다', () => {
    ;[0, 3, 2].forEach((n, i) => client.setQueryData(homeKeys.missingCount(i + 1), n))
    const html = render(3)
    expect(html.match(/<line /g)).toHaveLength(2)
    expect(html).toContain('−1권')
  })
})
