import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import {
  COMPLETED_SESSION_STATUSES,
  homeKeys,
  homeSessionsQueryOptions,
  OPEN_SESSION_STATUSES,
} from '@/hooks/home/homeQueries'
import {
  invalidateAfterFinalize,
  invalidateAfterFinalizeError,
  invalidateAfterResultReceived,
  invalidateAfterStatusConflict,
} from '@/hooks/scan/invalidate'
import { finalizeScanSessionMutationOptions } from '@/hooks/scan/useFinalizeScanSession'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { fail, fakeAdapter, ok } from '@/test/fakeAdapter'
import { signIn } from '@/test/scanAuth'
import type { ScanSessionStatus } from '@/types/scan/api'
import type { FinalizeResponse } from '@/types/scan/review'
import HomePage from './HomePage'
import { finalizableSeed, relocateAll } from '@/test/relocate'

// 회차의 상태가 바뀐 뒤의 홈. 홈은 회차 화면에 있는 동안 닫혀 있다가 다시 열린다.

const LIST = '/api/scan-sessions'
const openKey = homeKeys.sessions(OPEN_SESSION_STATUSES)
const doneKey = homeKeys.sessions(COMPLETED_SESSION_STATUSES)
const EMPTY = '아직 점검 이력이 없습니다'

let client: QueryClient
let unsubscribers: (() => void)[]

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

/** 홈을 연다. 돌려주는 함수는 홈을 닫는다. */
function openHome() {
  const subscriptions = [OPEN_SESSION_STATUSES, COMPLETED_SESSION_STATUSES].map((status) =>
    new QueryObserver(client, homeSessionsQueryOptions(status)).subscribe(() => {}),
  )
  const close = () => subscriptions.forEach((unsubscribe) => unsubscribe())
  unsubscribers.push(close)
  return close
}

const render = () =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(HomePage))),
  )

const counts = (html: string) => {
  const values = [...html.matchAll(/<dd><strong>([^<]*)<\/strong>/g)].map((m) => m[1])
  return values.length === 0 ? null : values
}

/** 홈의 두 목록이 바뀔 때마다의 화면 */
function recordScreens() {
  const screens: string[] = []
  const lists = [openKey, doneKey].map((key) => JSON.stringify(key))
  unsubscribers.push(
    client.getQueryCache().subscribe((event) => {
      // 렌더링이 만드는 이벤트(observer 설정 등)에는 반응하지 않는다. 반응하면 끝없이 다시 그린다.
      if (event.type !== 'updated' || !lists.includes(JSON.stringify(event.query.queryKey))) return
      if (client.getQueryData(openKey) && client.getQueryData(doneKey)) screens.push(render())
    }),
  )
  return screens
}

const seedRooms = (zone: string) =>
  client.setQueryData(homeKeys.rooms(), [{ zone, floorNo: 1, shelfCount: 1, hasOpenSession: false }])

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: true, staleTime: 60_000 } },
  })
  unsubscribers = []
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  vi.unstubAllEnvs()
})

describe('mock 모드의 회차 확정', () => {
  const REVIEWED = 3

  beforeEach(() => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    // 검토를 마친 회차 하나만 있고 확정한 회차는 없다.
    const data = finalizableSeed(createSeedData())
    const kept = (row: { sessionId: number }) => row.sessionId === REVIEWED
    const observations = data.observations.filter(kept)
    const ids = new Set(observations.map((o) => o.id))
    resetScanStore({
      data: {
        ...data,
        observations,
        sessions: data.sessions.filter((s) => s.id === REVIEWED),
        sessionShelves: data.sessionShelves.filter(kept),
        reviews: data.reviews.filter((r) => ids.has(r.observationId)),
        missingCandidates: [],
        evaluations: [],
      },
    })
    seedRooms(data.sessions.find((s) => s.id === REVIEWED)!.zone!)
  })

  it('첫 회차를 확정하면 진행 현황이 사라지고 추이에 반영하며, 그 사이에 신규 점검 카드를 보이지 않는다', async () => {
    const close = openHome()
    await vi.waitFor(() => expect(counts(render())).toEqual(['0', '1']))
    expect(render()).toContain('확정한 점검 회차가 없습니다')
    close()

    relocateAll(getScanStore(), REVIEWED)
    await new MutationObserver(client, finalizeScanSessionMutationOptions(client, REVIEWED)).mutate({ formSession: null })
    // 다시 받기 전에는 확정 전의 개수를 최신으로 보이지 않는다.
    expect(counts(render())).toEqual(['—', '—'])

    const screens = recordScreens()
    openHome()
    await vi.waitFor(() => expect(counts(render())).toBeNull())
    await settle()
    const html = render()

    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('home-hero')
    expect(html).toContain('최근 1개 회차')
    expect(screens.length).toBeGreaterThan(0)
    for (const screen of screens) {
      expect(screen).not.toContain(EMPTY)
      expect(screen).not.toContain('href="/scan/new"')
    }
  })
})

describe('상태 변경 뒤 두 목록의 응답 순서 (가짜 서버)', () => {
  const originalAdapter = apiClient.defaults.adapter
  let server: Map<number, ScanSessionStatus>
  let holds: (config: InternalAxiosRequestConfig) => boolean
  let held: { status: string; release: () => void }[]
  let broken: string | null

  const statusOf = (config: { params?: unknown }) => (config.params as { status?: string[] } | undefined)?.status?.join()
  const OPEN = 'IN_PROGRESS,REVIEW'
  const DONE = 'COMPLETED'
  const finalized: FinalizeResponse = {
    sessionId: 1,
    status: 'COMPLETED',
    finalizedAt: '2026-01-02T00:00:00',
  } as FinalizeResponse

  beforeEach(() => {
    vi.stubEnv('VITE_API_MODE', 'http')
    signIn(client)
    seedRooms('A')
    server = new Map([[1, 'REVIEW']])
    holds = () => false
    held = []
    broken = null
    const fake = fakeAdapter(({ url, params }) => {
      if (url !== LIST) return new Error('not used')
      const status = statusOf({ params })!
      if (status === broken) return fail(503, 'COMMON_999')
      const content = [...server]
        .filter(([, s]) => status.split(',').includes(s))
        .map(([id, s]) => ({
          id,
          sessionName: `회차 ${id}`,
          status: s,
          processingStage: s === 'IN_PROGRESS' ? 'VISION_WAITING' : 'ANALYSIS_DONE',
          zone: 'A',
          floorNo: 1,
          plannedStartDate: null,
          startedAt: null,
          finalizedAt: s === 'COMPLETED' ? finalized.finalizedAt : null,
          createdAt: '2026-01-01T00:00:00',
        }))
      return ok({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })
    })
    const base = fake.adapter as AxiosAdapter
    // 붙잡은 요청은 보낸 시점의 서버 상태로 응답한다.
    apiClient.defaults.adapter = async (config) => {
      if (!holds(config)) return base(config)
      const reply = base(config)
      reply.catch(() => {})
      await new Promise<void>((resolve) => held.push({ status: statusOf(config)!, release: resolve }))
      return reply
    }
  })

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter
  })

  /** 확정 전의 홈을 보고 닫은 뒤 확정한다. */
  async function finalizeAway() {
    const close = openHome()
    await settle()
    expect(counts(render())).toEqual(['0', '1'])
    close()
    server.set(1, 'COMPLETED')
    await invalidateAfterFinalize(client, finalized)
  }

  it.each([
    ['진행 중 목록', OPEN, DONE],
    ['확정 목록', DONE, OPEN],
  ])('%s이 먼저 도착해도 신규 점검 카드를 보이지 않는다', async (_label, first, second) => {
    await finalizeAway()
    holds = () => true
    const screens = recordScreens()
    openHome()
    await settle()
    expect(held.map((h) => h.status).sort()).toEqual([DONE, OPEN])

    held.find((h) => h.status === first)!.release()
    await settle()
    const between = render()
    expect(between).not.toContain(EMPTY)
    expect(between).not.toContain('href="/scan/new"')

    held.find((h) => h.status === second)!.release()
    await settle()
    expect(counts(render())).toBeNull()
    expect(render()).not.toContain(EMPTY)
    for (const screen of screens) expect(screen).not.toContain(EMPTY)
  })

  it('확정 전에 보낸 확정 목록의 늦은 응답은 쓰지 않는다', async () => {
    const close = openHome()
    await settle()
    holds = (config) => statusOf(config) === DONE
    void client.refetchQueries({ queryKey: doneKey })
    await settle()
    close()

    server.set(1, 'COMPLETED')
    await invalidateAfterFinalize(client, finalized)
    holds = () => false
    openHome()
    await settle()
    held[0].release()
    await settle()

    expect(client.getQueryData<{ id: number }[]>(doneKey)?.map((s) => s.id)).toEqual([1])
    expect(counts(render())).toBeNull()
    expect(render()).not.toContain(EMPTY)
  })

  it.each([
    ['진행 중 목록', OPEN],
    ['확정 목록', DONE],
  ])('확정 뒤 %s을 받지 못하면 신규 점검 카드 대신 확인 실패를 보인다', async (_label, status) => {
    await finalizeAway()
    broken = status
    openHome()
    await settle()
    const html = render()

    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('href="/scan/new"')
    expect(counts(html)).toEqual(['—', '—'])
    expect(html).toContain('점검 목록을 새로 불러오지 못했어요')
    expect(html).toContain('href="/scan"')
  })

  it.each<[string, () => Promise<void>, ScanSessionStatus, ScanSessionStatus, string[] | null]>([
    ['촬영 결과 수신', () => invalidateAfterResultReceived(client, 1), 'IN_PROGRESS', 'REVIEW', ['0', '1']],
    ['삭제 거절(상태 불일치)', () => invalidateAfterStatusConflict(client, 1), 'REVIEW', 'COMPLETED', null],
    [
      '결과를 알 수 없는 확정',
      () => invalidateAfterFinalizeError(client, 1, new ApiError(503, { code: 'COMMON_999', message: 'x', errors: [] })),
      'REVIEW',
      'COMPLETED',
      null,
    ],
    [
      '이미 확정된 회차의 확정 거절',
      () =>
        invalidateAfterFinalizeError(
          client,
          1,
          new ApiError(409, { code: ERROR_CODE.SCAN_SESSION_NOT_FINALIZABLE, message: 'x', errors: [] }),
        ),
      'REVIEW',
      'COMPLETED',
      null,
    ],
  ])('%s 뒤에는 두 목록을 다시 받는다', async (_label, refresh, from, to, expected) => {
    server.set(1, from)
    const close = openHome()
    await settle()
    close()
    server.set(1, to)
    await refresh()

    expect(client.getQueryState(openKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(doneKey)?.isInvalidated).toBe(true)
    expect(counts(render())).toEqual(['—', '—'])
    openHome()
    await settle()
    expect(counts(render())).toEqual(expected)
  })

  it('검토 미완료로 거절된 확정은 홈의 목록을 바꾸지 않는다', async () => {
    openHome()
    await settle()
    await invalidateAfterFinalizeError(
      client,
      1,
      new ApiError(409, { code: ERROR_CODE.SCAN_REVIEW_INCOMPLETE, message: 'x', errors: [] }),
    )

    expect(client.getQueryState(openKey)?.isInvalidated).toBe(false)
    expect(counts(render())).toEqual(['0', '1'])
  })
})
