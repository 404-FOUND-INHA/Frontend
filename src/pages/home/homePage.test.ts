import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens } from '@/auth/tokenStore'
import { COMPLETED_SESSION_STATUSES, homeKeys, OPEN_SESSION_STATUSES } from '@/hooks/home/homeQueries'
import { readAuthSession, scanMeQueryOptions } from '@/hooks/scan/authSession'
import { signIn, storeTokens } from '@/test/scanAuth'
import type { ScanSessionResponse, ScanSessionStatus } from '@/types/scan/api'
import HomePage from './HomePage'

// 홈 상단(진행 현황·신규 점검 안내)과 카드 배치. 실제 화면을 정적 마크업으로 렌더링한다. 정적 렌더링은 요청을 보내지 않는다.

let client: QueryClient

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
  clearTokens()
  vi.unstubAllEnvs()
})

const session = (id: number, status: ScanSessionStatus, zone = 'A'): ScanSessionResponse => ({
  id,
  sessionName: `회차 ${id}`,
  status,
  processingStage: status === 'IN_PROGRESS' ? 'VISION_WAITING' : 'ANALYSIS_DONE',
  zone,
  floorNo: 1,
  plannedStartDate: null,
  startedAt: null,
  finalizedAt: status === 'COMPLETED' ? '2026-01-01T00:00:00' : null,
  createdAt: '2026-01-01T00:00:00',
})

/** 홈이 받은 회차 */
function seed(sessions: ScanSessionResponse[]) {
  client.setQueryData(
    homeKeys.rooms(),
    ['A', 'B', 'C'].map((zone) => ({ zone, floorNo: 1, shelfCount: 1, hasOpenSession: false })),
  )
  client.setQueryData(
    homeKeys.sessions(COMPLETED_SESSION_STATUSES),
    sessions.filter((s) => s.status === 'COMPLETED'),
  )
  client.setQueryData(
    homeKeys.sessions(OPEN_SESSION_STATUSES),
    sessions.filter((s) => s.status !== 'COMPLETED'),
  )
}

const render = () =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, null, createElement(HomePage)),
    ),
  )

/** 상단 카드의 바로가기: 연결했으면 주소, 아니면 null */
const ctaHref = (html: string) => /<a class="home-cta" href="([^"]+)"/.exec(html)?.[1] ?? null
const disabled = (html: string) => html.includes('home-cta home-cta--disabled')
/** 진행 현황의 [상태 이름, 표시한 값] */
const stats = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd><strong>([^<]*)<\/strong>(?:<span class="home-stat-unit">([^<]*)<\/span>)?/g)].map(
    (m) => [m[1].replace(/<[^>]*>/g, ''), `${m[2]}${m[3] ?? ''}`],
  )

const failMe = () =>
  client
    .fetchQuery({
      ...scanMeQueryOptions(readAuthSession()!.key),
      staleTime: 0,
      queryFn: () => Promise.reject(new Error('network')),
    })
    .catch(() => {})

const PROGRESS = '장서점검 진행 현황'
const EMPTY = '아직 점검 이력이 없습니다'
const DENIED = '새 점검은 사서만 만들 수 있어요'
const CHECKING = '권한을 확인하는 중이에요'
const FAILED = '권한을 확인하지 못했어요'

describe.each(['mock', 'http'] as const)('%s 모드의 진행 현황', (mode) => {
  beforeEach(() => vi.stubEnv('VITE_API_MODE', mode))

  const signInIfHttp = () => {
    if (mode === 'http') signIn(client, { role: 'LIBRARIAN' })
  }

  it('모든 자료실의 완료 전 회차를 상태별로 세고 회차 목록으로 연결한다', () => {
    signInIfHttp()
    seed([
      session(1, 'IN_PROGRESS', 'A'),
      session(2, 'REVIEW', 'B'),
      session(3, 'REVIEW', 'C'),
      session(4, 'COMPLETED', 'A'),
    ])
    const html = render()

    expect(html).toContain('장서점검 한눈에 보기')
    expect(html).toContain(PROGRESS)
    expect(html).toContain('전체 자료실 기준')
    expect(html).toContain('href="/scan?status=in-progress"')
    expect(html).toContain('href="/scan?status=review"')
    expect(stats(html)).toEqual([
      ['진행 중', '1개'],
      ['검토 중', '2개'],
    ])
    expect(ctaHref(html)).toBe('/scan')
    expect(html).toContain('회차 목록 보기')
    expect(disabled(html)).toBe(false)
    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('href="/scan/new"')
  })

  it.each<[ScanSessionStatus, string[]]>([
    ['IN_PROGRESS', ['1개', '0개']],
    ['REVIEW', ['0개', '1개']],
  ])('%s 회차만 있으면 다른 상태는 0개다', (status, expected) => {
    signInIfHttp()
    seed([session(7, status, 'B')])
    expect(stats(render()).map(([, value]) => value)).toEqual(expected)
  })

  it('대표 회차의 이름, 권수, 회차별 안내와 상세 바로가기를 보이지 않는다', () => {
    signInIfHttp()
    seed([session(7, 'REVIEW')])
    const html = render()
    const hero = html.slice(html.indexOf('<section class="home-hero"'), html.indexOf('<section class="home-card"'))

    expect(hero).not.toContain('회차 7')
    for (const text of ['전체 관측', '오배치', '소재불명', '폐기 검토', '검토 이어하기', '회차 확정', '점검 결과 보기']) {
      expect(hero).not.toContain(text)
    }
    expect(html).not.toContain('href="/scan/7"')
    // 대표 회차를 위한 조회를 만들지 않는다.
    expect(client.getQueryCache().findAll({ queryKey: homeKeys.analysis(7) })).toHaveLength(0)
  })

  it('완료 회차만 있으면 상단 카드 없이 추이가 제목 바로 아래에 온다', () => {
    signInIfHttp()
    seed([session(4, 'COMPLETED', 'B')])
    const html = render()

    expect(html).not.toContain('home-hero')
    expect(html).not.toContain(PROGRESS)
    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('home-cta')
    expect(html).toMatch(/<\/header><section class="home-card" aria-labelledby="home-trend-title">/)
    expect(html).toContain('폐기 확정 도서')
    expect(html).toContain('최근 1개 회차')
  })

  it('추이와 폐기 확정 도서 카드에 각각 기준 자료실을 보이고, 제목 아래에는 없다', () => {
    signInIfHttp()
    seed([session(1, 'IN_PROGRESS', 'A'), session(4, 'COMPLETED', 'B')])
    const html = render()

    expect(html.split('<p class="home-card-room">B (1층)</p>')).toHaveLength(3)
    expect(html).toContain('장서점검 한눈에 보기</h2></header>')
  })
})

describe('회차가 하나도 없는 홈', () => {
  it('mock 모드는 로그인 없이 생성 화면으로 연결한다', () => {
    seed([])
    const html = render()

    expect(html).toContain(EMPTY)
    expect(html).not.toContain(PROGRESS)
    expect(ctaHref(html)).toBe('/scan/new')
    expect(html).not.toContain(CHECKING)
    expect(html).not.toContain(DENIED)
  })

  describe('http 모드', () => {
    beforeEach(() => vi.stubEnv('VITE_API_MODE', 'http'))

    it('사서로 확인되면 생성 화면으로 연결한다', () => {
      signIn(client, { role: 'LIBRARIAN' })
      seed([])
      const html = render()

      expect(ctaHref(html)).toBe('/scan/new')
      expect(html).not.toContain(DENIED)
    })

    it('근로생은 연결하지 않고 권한이 없음을 알린다', () => {
      signIn(client, { role: 'STUDENT_WORKER' })
      seed([])
      const html = render()

      expect(disabled(html)).toBe(true)
      expect(ctaHref(html)).toBeNull()
      expect(html).not.toContain('href="/scan/new"')
      expect(html).toContain(DENIED)
      expect(html).not.toContain('다시 시도')
    })

    it('권한 확인 중에는 연결하지 않고, 권한이 없다고 하지 않는다', () => {
      storeTokens({ role: 'LIBRARIAN' })
      seed([])
      const html = render()

      expect(ctaHref(html)).toBeNull()
      expect(html).toContain(CHECKING)
      expect(html).not.toContain(DENIED)
      expect(html).not.toContain(FAILED)
    })

    it('권한 확인에 실패하면 근로생으로 보지 않고 다시 시도를 제공한다', async () => {
      storeTokens({ role: 'STUDENT_WORKER' })
      await failMe()
      seed([])
      const html = render()

      expect(ctaHref(html)).toBeNull()
      expect(html).toContain(FAILED)
      expect(html).toContain('다시 시도')
      expect(html).not.toContain(DENIED)
    })

    it('사서로 확인한 뒤 재확인에 실패하면 연결하지 않는다', async () => {
      signIn(client, { role: 'LIBRARIAN' })
      await failMe()
      seed([])
      const html = render()

      expect(ctaHref(html)).toBeNull()
      expect(html).toContain(FAILED)
    })

    it('다른 계정의 토큰으로 바뀌면 앞선 사서 확인을 쓰지 않는다', () => {
      signIn(client, { sub: '1', sid: 'a', role: 'LIBRARIAN' })
      storeTokens({ sub: '2', sid: 'b', role: 'STUDENT_WORKER' })
      seed([])
      const html = render()

      expect(ctaHref(html)).toBeNull()
      expect(html).toContain(CHECKING)
    })
  })
})

describe('회차 목록 이동의 권한', () => {
  beforeEach(() => vi.stubEnv('VITE_API_MODE', 'http'))

  it.each<[string, () => void | Promise<unknown>]>([
    ['사서', () => signIn(client, { role: 'LIBRARIAN' })],
    ['근로생', () => signIn(client, { role: 'STUDENT_WORKER' })],
    ['권한 확인 중', () => storeTokens({ role: 'LIBRARIAN' })],
    [
      '권한 확인 실패',
      () => {
        storeTokens({ role: 'LIBRARIAN' })
        return failMe()
      },
    ],
  ])('%s: 목록으로 이동할 수 있고 권한 안내를 보이지 않는다', async (_label, arrange) => {
    await arrange()
    seed([session(7, 'REVIEW')])
    const html = render()

    expect(ctaHref(html)).toBe('/scan')
    expect(disabled(html)).toBe(false)
    for (const note of [DENIED, CHECKING, FAILED]) expect(html).not.toContain(note)
  })
})
