import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { homeKeys } from '@/hooks/home/homeQueries'
import type { ScanSessionResponse } from '@/types/scan/api'
import { recentFinalizedSessions } from './homeView'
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
  finalizedAt: `2026-0${id}-01T00:00:00`,
  createdAt: '2026-01-01T00:00:00',
})

/** 완료 회차가 count개일 때 홈이 넘기는 회차로 카드를 렌더링한다. */
function render(count: number) {
  const completed = Array.from({ length: count }, (_, i) => session(i + 1))
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(TrendCard, { sessions: recentFinalizedSessions(completed, 'A'), roomName: 'A자료실 (1층)' }),
    ),
  )
}

const meta = (html: string) => /<span class="home-card-meta">([^<]*)<\/span>/.exec(html)?.[1] ?? null
/** 표에 실린 회차 이름(표시 순서) */
const rows = (html: string) => [...html.matchAll(/<th scope="row">([^<]*)<\/th>/g)].map((m) => m[1])
const columns = (html: string) => html.split('class="home-col"').length - 1

const EMPTY = '확정한 점검 회차가 없습니다'

describe('회차별 상태 추이', () => {
  it('완료 회차가 없으면 회차 수 문구 없이 안내만 보인다', () => {
    const html = render(0)

    expect(meta(html)).toBeNull()
    expect(html).not.toContain('개 회차</span>')
    expect(html).toContain(EMPTY)
    expect(columns(html)).toBe(0)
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
    expect(columns(html)).toBe(names.length)
    expect(html).not.toContain(EMPTY)
  })

  it.each([0, 3])('완료 회차 %i개: 기준 자료실 이름을 카드 안에 보인다', (count) => {
    expect(render(count)).toContain('<p class="home-card-room">A자료실 (1층)</p>')
  })

  it('받은 상태별 권수를 그래프와 표에 보인다', () => {
    client.setQueryData(homeKeys.analysis(1), {
      session: { status: 'COMPLETED' },
      counts: { total: 6, normal: 4, misplaced: 2, reviewRequired: 0 },
    })
    client.setQueryData(homeKeys.missingCount(1), 1)
    client.setQueryData(homeKeys.disposalCount(1), 0)
    const html = render(1)

    expect(html).toContain('<span class="home-bar-value">4</span>')
    expect(html).toContain('home-bar home-bar--normal" style="height:140px"')
    expect(html).toContain('home-seg home-swatch--misplaced')
    expect(html).toContain('home-seg home-swatch--missing')
    expect(html).not.toContain('home-seg home-swatch--disposal')
    expect(html).toContain('<td>4권</td>')
    expect(html).toContain('<td>2권</td>')
  })
})
