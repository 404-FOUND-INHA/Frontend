import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens } from '@/auth/tokenStore'
import { meQueryOptions } from '@/hooks/auth/useMe'
import { readAuthSession, scanMeQueryOptions } from '@/hooks/scan/authSession'
import { getScanPermission } from '@/hooks/scan/useScanPermission'
import { actionSummaryQueryOptions } from '@/hooks/scan/useActionSummary'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { resetScanStore } from '@/mocks/scan/store'
import { signIn, storeTokens } from '@/test/scanAuth'
import type { UserRole } from '@/types/auth'
import ScanCreatePage from './ScanCreatePage'
import ScanDetailPage from './ScanDetailPage'
import ScanListPage from './ScanListPage'
import { finalizableSeed } from '@/test/relocate'
import { createSeedData } from '@/mocks/scan/seed'

// 사서 전용 기능(회차 생성·확정)의 노출. 실제 화면을 정적 마크업으로 렌더링한다. 정적 렌더링은 요청을 보내지 않는다.

let client: QueryClient

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z'), data: finalizableSeed(createSeedData()) })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
  clearTokens()
  vi.unstubAllEnvs()
})

const as = (role: UserRole) => signIn(client, { role })
const sessionMe = () => scanMeQueryOptions(readAuthSession()!.key)
const failMe = () =>
  client.fetchQuery({ ...sessionMe(), staleTime: 0, queryFn: () => Promise.reject(new Error('network')) }).catch(() => {})

const render = (path: string, route: string, page: ComponentType) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(Routes, null, createElement(Route, { path: route, element: createElement(page) })),
      ),
    ),
  )
const list = () => render('/scan', '/scan', ScanListPage)
const createPage = () => render('/scan/new', '/scan/new', ScanCreatePage)
const detail = () => render('/scan/3', '/scan/:sessionId', ScanDetailPage)

/** 검토를 마친 회차 3을 Mock으로 캐시에 채운 뒤 http 모드로 전환한다. */
async function loadThenHttp() {
  await client.fetchQuery(scanSessionQueryOptions(3))
  await client.fetchQuery(actionSummaryQueryOptions(3))
  vi.stubEnv('VITE_API_MODE', 'http')
}

const FAB = 'aria-label="회차 생성"'
const FORM = 'id="scan-create-form"'
const CONFIRM = '점검 회차 확정'
const NOTICE = '권한을 확인하지 못해 사서 기능을 표시하지 않습니다.'
const roomsQueries = () => client.getQueryCache().findAll({ queryKey: ['scan', 'rooms'] })

describe('권한 판정', () => {
  it.each<[string, Parameters<typeof getScanPermission>[0], string]>([
    ['사서', { isError: false, data: { role: 'LIBRARIAN' } }, 'allowed'],
    ['근로생', { isError: false, data: { role: 'STUDENT_WORKER' } }, 'denied'],
    ['알 수 없는 역할', { isError: false, data: { role: 'OTHER' as UserRole } }, 'denied'],
    ['조회 중', { isError: false, data: undefined }, 'checking'],
    ['조회 실패', { isError: true, data: undefined }, 'failed'],
    ['이전 값이 있는 재조회 실패', { isError: true, data: { role: 'LIBRARIAN' } }, 'failed'],
  ])('%s', (_label, me, expected) => {
    expect(getScanPermission(me)).toBe(expected)
  })
})

describe('http 모드', () => {
  it('사서: 생성 버튼과 생성 폼, 확정 버튼을 보인다', async () => {
    await loadThenHttp()
    as('LIBRARIAN')

    expect(list()).toContain(FAB)
    expect(createPage()).toContain(FORM)
    const html = detail()
    expect(html).toContain(CONFIRM)
    expect(html).toContain('오배치 7권의 조치를 마치면 회차를 확정할 수 있습니다.')
  })

  it('근로생: 조회 화면은 그대로이고 생성·확정 기능이 없다', async () => {
    await loadThenHttp()
    as('STUDENT_WORKER')

    expect(list()).not.toContain(FAB)
    expect(list()).toContain('장서점검 기록')
    const html = detail()
    expect(html).not.toContain(CONFIRM)
    expect(html).toContain('자동 분석 결과')
    expect(html).toContain('1차 조치 현황')
    expect(html).toContain('href="/scan/3/shelf-map"')
  })

  it('근로생이 생성 주소로 들어오면 폼과 자료실 조회 없이 이유와 목록 이동을 보인다', () => {
    vi.stubEnv('VITE_API_MODE', 'http')
    as('STUDENT_WORKER')
    const html = createPage()

    expect(html).toContain('점검 회차는 사서만 생성할 수 있습니다.')
    expect(html).toContain('href="/scan"')
    expect(html).not.toContain(FORM)
    expect(html).not.toContain('type="submit"')
    expect(roomsQueries()).toHaveLength(0)
  })

  it('사용자 정보를 받기 전에는 사서 기능을 보이지 않는다', async () => {
    await loadThenHttp()
    storeTokens()

    expect(list()).not.toContain(FAB)
    expect(list()).not.toContain(NOTICE)
    expect(detail()).not.toContain(CONFIRM)
    const html = createPage()
    expect(html).toContain('권한을 확인하는 중…')
    expect(html).not.toContain(FORM)
    expect(roomsQueries()).toHaveLength(0)
  })

  it.each([
    ['처음부터 실패', false],
    ['이전에 사서였지만 재확인 실패', true],
  ])('사용자 정보 조회 실패(%s): 사서 기능 대신 안내와 다시 시도를 보인다', async (_label, cached) => {
    await loadThenHttp()
    storeTokens()
    if (cached) as('LIBRARIAN')
    await failMe()

    for (const html of [list(), detail()]) {
      expect(html).toContain(NOTICE)
      expect(html).toContain('다시 시도')
    }
    expect(list()).not.toContain(FAB)
    expect(detail()).not.toContain(CONFIRM)
    const html = createPage()
    expect(html).toContain('권한을 확인하지 못해 회차를 생성할 수 없습니다.')
    expect(html).not.toContain(FORM)
    expect(roomsQueries()).toHaveLength(0)
  })
})

describe('mock 모드', () => {
  it('사용자 정보를 확인하지 않고 기존처럼 생성·확정 기능을 보인다', async () => {
    await client.fetchQuery(scanSessionQueryOptions(3))
    await client.fetchQuery(actionSummaryQueryOptions(3))

    expect(list()).toContain(FAB)
    expect(createPage()).toContain(FORM)
    expect(detail()).toContain(CONFIRM)
    expect(client.getQueryState(meQueryOptions().queryKey)?.fetchStatus ?? 'idle').toBe('idle')
    expect(client.getQueryData(meQueryOptions().queryKey)).toBeUndefined()
  })
})
