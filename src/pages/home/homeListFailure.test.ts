import { MutationObserver, onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import {
  COMPLETED_SESSION_STATUSES,
  homeKeys,
  homeSessionsQueryOptions,
  OPEN_SESSION_STATUSES,
} from '@/hooks/home/homeQueries'
import { dropFromSessionLists } from '@/hooks/scan/invalidate'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { createScanSessionMutationOptions } from '@/hooks/scan/useCreateScanSession'
import { deleteScanSessionMutationOptions } from '@/hooks/scan/useDeleteScanSession'
import { fail, fakeAdapter, ok, type RecordedRequest } from '@/test/fakeAdapter'
import { signIn } from '@/test/scanAuth'
import type { UserRole } from '@/types/auth'
import type { ScanSessionStatus } from '@/types/scan/api'
import HomePage from './HomePage'

// 진행 중 회차 목록을 새로 받지 못한 홈 (http 모드). 실제 조회·생성·삭제를 실행하고, 그때의 캐시로 화면을 렌더링한다.

const LIST = '/api/scan-sessions'
const ROOMS = '/api/scan-sessions/rooms'
const openKey = homeKeys.sessions(OPEN_SESSION_STATUSES)

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
/** 서버의 진행 중 회차 ID */
let open: number[]
/** 서버의 확정 회차 ID */
let done: number[]
/** 한 페이지에 담는 회차 수 */
let pageSize: number
let listBroken: boolean
let doneBroken: boolean
let detailBroken: boolean
/** 상세 조회가 돌려주는 회차 상태 */
let detailStatus: ScanSessionStatus
/** 응답을 받지 못하는 변경 요청. 서버에는 반영된다. */
let lostWrites: boolean
/** 삭제 요청이 서버에 반영되지 않는다. */
let deleteIgnored: boolean
let holds: (config: InternalAxiosRequestConfig) => boolean
let held: (() => void)[]
let unsubscribers: (() => void)[]

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const statusOf = (params: unknown) => (params as { status?: string[] } | undefined)?.status?.join()
const isOpenList = (config: { url?: string; params?: unknown }) =>
  config.url === LIST && statusOf(config.params) === 'IN_PROGRESS,REVIEW'
const openRequests = () => requests.filter((r) => r.method === 'GET' && isOpenList(r)).length
const isDoneList = (config: { url?: string; params?: unknown }) =>
  config.url === LIST && statusOf(config.params) === 'COMPLETED'
const doneRequests = () => requests.filter((r) => r.method === 'GET' && isDoneList(r)).length
const session = (id: number, status: ScanSessionStatus = 'IN_PROGRESS') => ({
  id,
  sessionName: `회차 ${id}`,
  status,
  processingStage: 'VISION_WAITING',
  zone: 'A',
  floorNo: 1,
  plannedStartDate: null,
  startedAt: null,
  finalizedAt: null,
  createdAt: '2026-01-01T00:00:00',
})

const create = () =>
  new MutationObserver(client, createScanSessionMutationOptions(client)).mutate({ sessionName: '점검', zone: 'A' })
const remove = (id: number) => new MutationObserver(client, deleteScanSessionMutationOptions(client, id)).mutate('delete')

/** 홈이 열려 있는 것처럼 두 회차 목록을 구독한다. */
async function openHome(role: UserRole = 'LIBRARIAN') {
  signIn(client, { role })
  client.setQueryData(homeKeys.rooms(), [{ zone: 'A', floorNo: 1, shelfCount: 1, hasOpenSession: false }])
  const observer = new QueryObserver(client, homeSessionsQueryOptions(OPEN_SESSION_STATUSES))
  const completed = new QueryObserver(client, homeSessionsQueryOptions(COMPLETED_SESSION_STATUSES))
  unsubscribers.push(observer.subscribe(() => {}), completed.subscribe(() => {}))
  await settle()
  return {
    ids: () => observer.getCurrentResult().data?.map((s) => s.id),
    /** 화면의 다시 시도 버튼과 같은 호출 */
    retry: () => void observer.refetch({ cancelRefetch: false }),
    retryCompleted: () => void completed.refetch({ cancelRefetch: false }),
  }
}

const render = () =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(HomePage))),
  )

/** 상단 카드의 바로가기: 연결돼 있으면 주소, 아니면 null */
const ctaHref = (html: string) => /<a class="home-cta" href="([^"]+)"/.exec(html)?.[1] ?? null
/** 진행 현황의 [진행 중, 검토 중] 표시. 카드가 없으면 null */
const counts = (html: string) => {
  const values = [...html.matchAll(/<dd><strong>([^<]*)<\/strong>/g)].map((m) => m[1])
  return values.length === 0 ? null : values
}
const UNKNOWN = ['—', '—']
const EMPTY = '아직 점검 이력이 없습니다'
const CHECKING = '최신 점검 목록을 확인하는 중이에요'
const FAILED = '점검 목록을 새로 불러오지 못했어요'
const retryButton = (html: string) => /<button type="button" class="home-retry"( disabled="")?>(다시 시도|불러오는 중…)<\/button>/.exec(html)

/** 확인하지 못한 상태: 개수는 대시, 신규 점검 카드는 없고, 회차 목록으로는 이동할 수 있다. */
function expectUnknown(html: string) {
  expect(counts(html)).toEqual(UNKNOWN)
  expect(html).not.toContain('home-stat-unit')
  expect(html).not.toContain(EMPTY)
  expect(html).not.toContain('href="/scan/new"')
  expect(html).not.toContain('새 점검 시작하기')
  expect(ctaHref(html)).toBe('/scan')
}

function expectFailed(html: string) {
  expectUnknown(html)
  expect(html).toContain(FAILED)
  expect(html).not.toContain(CHECKING)
}

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
  open = []
  done = []
  pageSize = 100
  listBroken = false
  doneBroken = false
  detailBroken = false
  detailStatus = 'IN_PROGRESS'
  lostWrites = false
  deleteIgnored = false
  holds = () => false
  held = []
  unsubscribers = []
  const fake = fakeAdapter(({ method, url, params }) => {
    if (method === 'POST') {
      const id = Math.max(0, ...open) + 1
      open = [id, ...open]
      return lostWrites ? new Error('Network Error') : ok(session(id))
    }
    if (method === 'DELETE') {
      if (!deleteIgnored) open = open.filter((id) => id !== Number(url.split('/').at(-1)))
      return lostWrites ? new Error('Network Error') : ok(undefined)
    }
    if (url === LIST) {
      const completed = isDoneList({ url, params })
      if (completed ? doneBroken : listBroken) return fail(503, 'COMMON_999')
      const all = completed ? done.map((id) => session(id, 'COMPLETED')) : open.map((id) => session(id))
      const page = (params as { page?: number }).page ?? 0
      const content = all.slice(page * pageSize, (page + 1) * pageSize)
      const totalPages = Math.max(1, Math.ceil(all.length / pageSize))
      return ok({ content, page, size: pageSize, totalElements: all.length, totalPages })
    }
    if (url === ROOMS) return ok([{ zone: 'A', floorNo: 1, shelfCount: 1, hasOpenSession: open.length > 0 }])
    if (/^\/api\/scan-sessions\/\d+$/.test(url)) {
      if (detailBroken) return new Error('Network Error')
      const id = Number(url.split('/').at(-1))
      return open.includes(id) ? ok(session(id, detailStatus)) : fail(404, 'SCAN_001')
    }
    return new Error('not used')
  })
  requests = fake.requests
  const base = fake.adapter as AxiosAdapter
  apiClient.defaults.adapter = async (config) => {
    const wait = holds(config) ? new Promise<void>((resolve) => held.push(resolve)) : null
    if (wait) await wait
    return base(config)
  }
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

/** 사례 A: 홈에서 빈 목록을 받은 뒤 생성은 성공하고 목록 재조회가 실패한다. */
async function createdButListFails() {
  const home = await openHome()
  expect(ctaHref(render())).toBe('/scan/new')
  listBroken = true
  await create()
  await settle()
  return home
}

/** 사례 B: 삭제는 서버에 반영됐지만 응답, 상세 확인, 목록 재조회가 모두 실패한다. */
async function removedButUnknown(role: UserRole = 'LIBRARIAN') {
  open = [1]
  const home = await openHome(role)
  expect(counts(render())).toEqual(['1', '0'])
  lostWrites = true
  detailBroken = true
  listBroken = true
  // 근로생 화면은 다른 곳의 삭제를 흉내 낸다. 삭제 요청은 사서만 보낼 수 있다.
  if (role === 'LIBRARIAN') await expect(remove(1)).resolves.toBe('unverified')
  else {
    open = []
    await client.invalidateQueries({ queryKey: openKey })
  }
  await settle()
  return home
}

describe('생성에 성공했지만 목록을 새로 받지 못한 홈', () => {
  it('0개나 이력 없음으로 보이지 않고, 신규 점검 카드 없이 다시 시도를 제공한다', async () => {
    const home = await createdButListFails()
    const html = render()

    expect(home.ids()).toEqual([])
    expectFailed(html)
    expect(retryButton(html)?.[1]).toBeUndefined()
  })

  it('다시 시도에 성공하면 만든 회차를 센다', async () => {
    const home = await createdButListFails()
    listBroken = false
    home.retry()
    await settle()
    const html = render()

    expect(counts(html)).toEqual(['1', '0'])
    expect(html).not.toContain(FAILED)
    expect(ctaHref(html)).toBe('/scan')
  })

  it('새 목록을 받기 전에도 개수를 보이지 않고, 실패라고 하지 않는다', async () => {
    await openHome()
    holds = isOpenList
    await create()
    await settle()
    const html = render()

    expectUnknown(html)
    expect(html).toContain(CHECKING)
    expect(html).not.toContain(FAILED)
    holds = () => false
    held[0]()
    await settle()
    expect(counts(render())).toEqual(['1', '0'])
  })
})

describe('삭제 결과를 알 수 없고 목록도 새로 받지 못한 홈', () => {
  it('회차가 지워졌거나 남았다고 단정하지 않고 개수를 대시로 보인다', async () => {
    const home = await removedButUnknown()
    const html = render()

    expect(home.ids()).toEqual([1])
    expectFailed(html)
    expect(html).not.toContain('삭제')
    expect(html).not.toContain('href="/scan/1"')
  })

  it('다시 시도하는 동안에도 개수를 보이지 않고, 요청은 한 번만 보낸다', async () => {
    const home = await removedButUnknown()
    holds = isOpenList
    const before = openRequests()
    const sent = () => openRequests() - before + held.length

    home.retry()
    home.retry()
    await settle()
    home.retry()
    await settle()
    const html = render()

    expect(held).toHaveLength(1)
    expect(sent()).toBe(1)
    expectFailed(html)
    expect(retryButton(html)?.[1]).toBe(' disabled=""')
    expect(retryButton(html)?.[2]).toBe('불러오는 중…')
  })

  it('다시 시도에 실패하면 안내를 유지한다', async () => {
    const home = await removedButUnknown()
    const before = openRequests()
    home.retry()
    await settle()
    const html = render()

    expect(openRequests() - before).toBe(1)
    expectFailed(html)
    expect(retryButton(html)?.[2]).toBe('다시 시도')
  })

  it('다시 시도에 성공해 회차가 없으면 사서에게 신규 점검 카드를 보인다', async () => {
    const home = await removedButUnknown()
    listBroken = false
    home.retry()
    await settle()
    const html = render()

    expect(home.ids()).toEqual([])
    expect(html).toContain(EMPTY)
    expect(counts(html)).toBeNull()
    expect(ctaHref(html)).toBe('/scan/new')
    expect(html).not.toContain(FAILED)
  })

  it('다시 시도에 성공해도 근로생의 새 점검 바로가기는 막는다', async () => {
    const home = await removedButUnknown('STUDENT_WORKER')
    expectFailed(render())
    listBroken = false
    home.retry()
    await settle()
    const html = render()

    expect(html).toContain(EMPTY)
    expect(ctaHref(html)).toBeNull()
    expect(html).toContain('새 점검은 사서만 만들 수 있어요')
    expect(html).not.toContain(FAILED)
  })
})

/** 요청이 진행되는 동안 홈으로 이동하고, 앱과 같이 조회를 한 번 자동 재시도한다. */
describe.each<[string, 'post' | 'delete', string[]]>([
  ['생성 요청 중에 홈을 연 경우', 'post', ['0', '0']],
  ['삭제 요청 중에 홈을 연 경우', 'delete', ['1', '0']],
])('%s', (_label, method, before) => {
  it('결과 뒤의 자동 재시도 동안에도, 끝내 실패한 뒤에도 개수와 신규 점검 카드를 보이지 않는다', async () => {
    client.setDefaultOptions({
      queries: { retry: 1, retryDelay: 100, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 },
    })
    signIn(client)
    open = method === 'post' ? [] : [1]
    holds = (config) => config.method === method
    const writing = method === 'post' ? create() : remove(1)
    const finished = writing.then(
      (value) => value,
      (error: unknown) => error,
    )
    await settle()
    await openHome()
    // 결과를 받기 전의 홈은 서버의 이전 상태를 보인다.
    if (method === 'post') expect(render()).toContain(EMPTY)
    else expect(counts(render())).toEqual(before)

    lostWrites = method === 'delete'
    detailBroken = method === 'delete'
    listBroken = true
    const sent = openRequests()
    holds = () => false
    held[0]()
    await settle() // 첫 재조회가 실패하고 자동 재시도를 기다린다.
    const retrying = render()
    expectUnknown(retrying)
    expect(retrying).toContain(CHECKING)

    await finished
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(openRequests() - sent).toBe(2)
    expectFailed(render())
  })
})

describe('생성·삭제 뒤의 진행 현황', () => {
  it('완료 회차만 있는 홈에서 생성하면 진행 현황이 생기고, 삭제하면 다시 사라진다', async () => {
    done = [10]
    await openHome()
    expect(counts(render())).toBeNull()
    expect(render()).not.toContain(EMPTY)

    await create()
    await settle()
    expect(counts(render())).toEqual(['1', '0'])

    await remove(1)
    await settle()
    const html = render()
    expect(counts(html)).toBeNull()
    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('home-hero')
  })

  it('여러 회차 중 하나를 삭제하면 개수가 줄어든다', async () => {
    open = [2, 1]
    await openHome()
    expect(counts(render())).toEqual(['2', '0'])
    await remove(1)
    await settle()
    expect(counts(render())).toEqual(['1', '0'])
  })

  it('여러 페이지의 회차를 모두 센다', async () => {
    pageSize = 2
    open = [5, 4, 3, 2, 1]
    await openHome()
    expect(counts(render())).toEqual(['5', '0'])
    expect(openRequests()).toBe(3)
  })

  it('다음 페이지를 받지 못하면 받은 만큼만 센 개수를 보이지 않는다', async () => {
    open = [3, 2, 1]
    await openHome()
    pageSize = 2
    holds = (config) => isOpenList(config) && (config.params as { page?: number }).page === 1
    void client.invalidateQueries({ queryKey: openKey })
    await settle()
    listBroken = true
    held[0]()
    await settle()
    expectFailed(render())
  })
})

describe('완료 회차만 있는 홈', () => {
  it('진행 중 목록의 재조회가 실패하면 카드가 없는 채로 두지 않고 확인하지 못했음을 보인다', async () => {
    done = [10]
    await openHome()
    expect(counts(render())).toBeNull()
    listBroken = true
    await client.refetchQueries({ queryKey: openKey })
    expectFailed(render())
  })

  it('확정 목록의 재조회가 실패해도 신규 점검 카드를 보이지 않는다', async () => {
    done = [10]
    await openHome()
    doneBroken = true
    await client.refetchQueries({ queryKey: homeKeys.sessions(COMPLETED_SESSION_STATUSES) })
    const html = render()
    expect(html).not.toContain(EMPTY)
    expect(html).not.toContain('href="/scan/new"')
  })
})

describe('회차가 없다는 확인', () => {
  const doneKey = homeKeys.sessions(COMPLETED_SESSION_STATUSES)

  it('확정 목록의 재조회가 실패하면 신규 점검 카드 대신 확인 실패를 보이고, 그 목록을 다시 받으면 보인다', async () => {
    const home = await openHome()
    expect(render()).toContain(EMPTY)
    doneBroken = true
    await client.refetchQueries({ queryKey: doneKey })
    expectFailed(render())

    doneBroken = false
    const before = doneRequests()
    home.retryCompleted()
    await settle()
    expect(doneRequests() - before).toBe(1)
    expect(render()).toContain(EMPTY)
  })

  it.each<[string, typeof isOpenList]>([
    ['확정 목록', isDoneList],
    ['진행 중 목록', isOpenList],
  ])('%s을 다시 받는 동안에는 신규 점검 카드를 보이지 않는다', async (_label, target) => {
    await openHome()
    holds = target
    void client.refetchQueries({ queryKey: homeKeys.all() })
    await settle()
    const html = render()
    expectUnknown(html)
    expect(html).toContain(CHECKING)

    holds = () => false
    held[0]()
    await settle()
    expect(render()).toContain(EMPTY)
  })
})

describe('그 밖의 갱신', () => {
  it('받아 둔 목록의 재조회가 실패하면 이전 개수를 보이지 않는다', async () => {
    open = [1]
    await openHome()
    listBroken = true
    await client.refetchQueries({ queryKey: openKey })
    expectFailed(render())
  })

  it('실패한 목록에서 삭제를 확인한 회차를 빼도, 새 목록을 받기 전에는 개수를 보이지 않는다', async () => {
    open = [2, 1]
    const home = await openHome()
    listBroken = true
    await client.refetchQueries({ queryKey: openKey })
    holds = isOpenList
    open = [2]
    await dropFromSessionLists(client, 1)
    await settle()

    expect(home.ids()).toEqual([2])
    const checking = render()
    expectUnknown(checking)
    expect(checking).toContain(CHECKING)

    holds = () => false
    held[0]()
    await settle()
    expectFailed(render())
  })

  it('바뀐 것 없이 다시 받는 동안에는 받은 개수를 그대로 둔다', async () => {
    open = [1]
    await openHome()
    holds = isOpenList
    void client.refetchQueries({ queryKey: openKey })
    await settle()
    const html = render()

    expect(held).toHaveLength(1)
    expect(counts(html)).toEqual(['1', '0'])
    expect(html).not.toContain(CHECKING)
  })

  it('처음 조회에 실패하면 기존의 전체 오류 화면을 보인다', async () => {
    listBroken = true
    await openHome()
    const html = render()

    expect(html).toContain('점검 현황을 불러오지 못했습니다')
    expect(html).toContain('다시 시도')
    expect(html).not.toContain('home-cta')
    expect(html).not.toContain(FAILED)
  })
})

describe('오프라인에서 다시 연 홈', () => {
  const options = (refetchOnMount: boolean) =>
    client.setDefaultOptions({ queries: { retry: false, retryOnMount: false, refetchOnMount, staleTime: 60_000 } })

  beforeEach(() => {
    client.mount() // 앱처럼 재연결을 알려 멈춘 조회를 이어 간다.
  })

  afterEach(() => {
    onlineManager.setOnline(true)
    client.unmount()
  })

  /** 회차가 없는 홈을 본 뒤 닫고, 연결이 끊긴 채 다시 연다. */
  async function reopenOffline() {
    await openHome()
    expect(render()).toContain(EMPTY)
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
    onlineManager.setOnline(false)
    options(true) // 다시 열 때 앱처럼 새로 받으려 한다.
    await openHome()
    options(false) // 렌더링은 캐시의 상태를 그대로 그린다.
    expect(client.getQueryState(openKey)?.fetchStatus).toBe('paused')
  }

  it('받아 둔 빈 목록을 회차 없음으로 보지 않고, 개수 대시와 회차 목록 이동만 제공한다', async () => {
    await reopenOffline()
    const html = render()

    expectUnknown(html)
    expect(html).toContain(CHECKING)
  })

  it.each<[string, number[], string[] | null]>([
    ['회차가 여전히 없으면 신규 점검 카드', [], null],
    ['그 사이 회차가 생겼으면 개수', [1], ['1', '0']],
  ])('다시 연결해 조회에 성공하면 복구한다: %s', async (_label, onServer, expected) => {
    await reopenOffline()
    open = onServer
    onlineManager.setOnline(true)
    await settle()
    const html = render()

    expect(counts(html)).toEqual(expected)
    if (expected === null) expect(ctaHref(html)).toBe('/scan/new')
    else expect(html).not.toContain(EMPTY)
    expect(html).not.toContain(CHECKING)
  })

  it.each([
    ['진행 중 목록', openKey],
    ['확정 목록', homeKeys.sessions(COMPLETED_SESSION_STATUSES)],
  ])('%s만 멈춰 있어도 신규 점검 카드를 보이지 않는다', async (_label, queryKey) => {
    await openHome()
    onlineManager.setOnline(false)
    void client.refetchQueries({ queryKey })
    await settle()

    expect(client.getQueryState(queryKey)?.fetchStatus).toBe('paused')
    expectUnknown(render())
  })
})

describe('삭제 결과를 확인하다가 회차 상태가 바뀐 것을 본 홈', () => {
  it.each(['delete', 'check'] as const)('%s: 진행 중 목록과 확정 목록을 한 번씩만 다시 받는다', async (action) => {
    open = [1]
    await openHome()
    client.setQueryData(scanKeys.session(1), session(1))
    lostWrites = true
    deleteIgnored = true
    detailStatus = 'REVIEW'
    const openBefore = openRequests()
    const doneBefore = doneRequests()

    await expect(
      new MutationObserver(client, deleteScanSessionMutationOptions(client, 1)).mutate(action),
    ).resolves.toBe('remains')
    await settle()

    expect(openRequests() - openBefore).toBe(1)
    expect(doneRequests() - doneBefore).toBe(1)
    expect(client.getQueryState(openKey)?.isInvalidated).toBe(false)
    expect(client.getQueryData(scanKeys.session(1))).toMatchObject({ status: 'REVIEW' })
  })

  it('상태가 그대로면 진행 중 목록만 한 번 다시 받는다', async () => {
    open = [1]
    await openHome()
    client.setQueryData(scanKeys.session(1), session(1))
    lostWrites = true
    deleteIgnored = true
    const openBefore = openRequests()
    const doneBefore = doneRequests()

    await new MutationObserver(client, deleteScanSessionMutationOptions(client, 1)).mutate('delete')
    await settle()

    expect(openRequests() - openBefore).toBe(1)
    expect(doneRequests() - doneBefore).toBe(0)
  })

  it('홈이 닫혀 있으면 다시 열 때 두 목록의 이전 값을 최신으로 보이지 않는다', async () => {
    open = [1]
    await openHome()
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
    client.setQueryData(scanKeys.session(1), session(1))
    lostWrites = true
    deleteIgnored = true
    detailStatus = 'REVIEW'

    await new MutationObserver(client, deleteScanSessionMutationOptions(client, 1)).mutate('delete')
    await settle()

    expect(client.getQueryData(openKey)).toBeUndefined()
    expect(client.getQueryState(homeKeys.sessions(COMPLETED_SESSION_STATUSES))?.isInvalidated).toBe(true)
  })
})
