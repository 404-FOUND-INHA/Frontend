import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { dropFromSessionLists } from '@/hooks/scan/invalidate'
import { createScanSessionMutationOptions } from '@/hooks/scan/useCreateScanSession'
import { deleteScanSessionMutationOptions } from '@/hooks/scan/useDeleteScanSession'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { signIn } from '@/test/scanAuth'
import { homeKeys, homeSessionsQueryOptions, OPEN_SESSION_STATUSES } from './homeQueries'

// 장서점검 화면에서 회차를 생성·삭제한 뒤의 홈 갱신 (http 모드).

const LIST = '/api/scan-sessions'
const openKey = homeKeys.sessions(OPEN_SESSION_STATUSES)

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
/** 서버의 진행 중 회차 ID */
let open: number[]
let postReply: 'ok' | (() => FakeReply | Error)
let deleteReply: 'ok' | (() => FakeReply | Error)
/** 홈의 진행 중 목록 조회가 실패한다. */
let listBroken: boolean
/** 삭제 뒤의 회차 확인(상세 조회)이 실패한다. */
let detailBroken: boolean
let holds: (config: InternalAxiosRequestConfig) => boolean
let held: (() => void)[]
let unsubscribers: (() => void)[]

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const isHomeOpenList = (config: { url?: string; params?: unknown }) =>
  config.url === LIST && JSON.stringify((config.params as { status?: string[] })?.status) === '["IN_PROGRESS","REVIEW"]' &&
  (config.params as { size?: number }).size === 100
/** 홈의 진행 중 목록 요청 수 */
const homeRequests = () => requests.filter((r) => r.method === 'GET' && isHomeOpenList(r)).length
const cached = () => client.getQueryData<{ id: number }[]>(openKey)?.map((s) => s.id)

const create = () =>
  new MutationObserver(client, createScanSessionMutationOptions(client)).mutate({ sessionName: '점검', zone: 'A' })
const remove = (id: number) => new MutationObserver(client, deleteScanSessionMutationOptions(client, id)).mutate('delete')

/** 홈을 열어 둔다. */
function showHome() {
  const observer = new QueryObserver(client, homeSessionsQueryOptions(OPEN_SESSION_STATUSES))
  const close = observer.subscribe(() => {})
  unsubscribers.push(close)
  return { ids: () => observer.getCurrentResult().data?.map((s) => s.id), close }
}
/** 홈을 한 번 열었다가 벗어난다. */
async function visitHome() {
  const home = showHome()
  await settle()
  home.close()
}
/** 홈이 아닌 조회. 생성·삭제가 건드리지 않아야 한다. */
function keepOthers() {
  const keys = [
    homeKeys.rooms(),
    homeKeys.sessions(['COMPLETED']),
    homeKeys.analysis(1),
    homeKeys.missingCount(1),
  ]
  for (const key of keys) client.setQueryData(key, 'kept')
  return () => {
    for (const key of keys) {
      expect(client.getQueryData(key)).toBe('kept')
      expect(client.getQueryState(key)?.isInvalidated).toBe(false)
    }
  }
}

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({
    defaultOptions: { ...appQueryClient.getDefaultOptions(), queries: { retry: false, staleTime: 60_000 } },
  })
  signIn(client)
  open = [1]
  postReply = 'ok'
  deleteReply = 'ok'
  listBroken = false
  detailBroken = false
  holds = () => false
  held = []
  unsubscribers = []
  const item = (id: number) => ({ id, status: 'IN_PROGRESS' })
  const fake = fakeAdapter(({ method, url, params }) => {
    if (method === 'POST') {
      const id = Math.max(0, ...open) + 1
      const reply = postReply === 'ok' ? ok(item(id)) : postReply()
      // 응답을 받지 못했거나 5xx여도 서버에는 만들어졌다. 409는 만들지 않는다.
      if (reply instanceof Error || reply.status !== 409) open = [id, ...open]
      return reply
    }
    if (method === 'DELETE') {
      const id = Number(url.split('/').at(-1))
      const reply = deleteReply === 'ok' ? ok(undefined) : deleteReply()
      if (reply instanceof Error ? true : reply.status !== 409) open = open.filter((x) => x !== id)
      return reply
    }
    if (url === LIST) {
      if (listBroken && isHomeOpenList({ url, params })) return new Error('Network Error')
      const content = open.map(item)
      return ok({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })
    }
    const detail = /^\/api\/scan-sessions\/(\d+)$/.exec(url)
    if (detail) {
      if (detailBroken) return new Error('Network Error')
      const id = Number(detail[1])
      return open.includes(id) ? ok(item(id)) : fail(404, 'SCAN_001')
    }
    return ok([])
  })
  requests = fake.requests
  const base = fake.adapter as AxiosAdapter
  apiClient.defaults.adapter = async (config) => {
    const response = await base(config)
    if (holds(config)) await new Promise<void>((resolve) => held.push(resolve))
    return response
  }
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

describe('홈을 벗어난 상태의 생성·삭제', () => {
  it('생성에 성공하면 이전 목록을 지워 다시 열 때 새 목록만 보인다. 홈을 열기 전에는 요청하지 않는다', async () => {
    await visitHome()
    const untouched = keepOthers()

    await create()
    await settle()
    expect(cached()).toBeUndefined()
    expect(homeRequests()).toBe(1)
    untouched()

    const home = showHome()
    expect(home.ids()).toBeUndefined() // 변경 전 목록을 잠시도 보이지 않는다
    await settle()
    expect(home.ids()).toEqual([2, 1])
    expect(homeRequests()).toBe(2)
  })

  it('삭제에 성공하면 다시 열 때 삭제한 회차가 없다', async () => {
    await visitHome()
    const untouched = keepOthers()

    await remove(1)
    await settle()
    expect(cached()).toBeUndefined()
    expect(homeRequests()).toBe(1)
    untouched()

    const home = showHome()
    await settle()
    expect(home.ids()).toEqual([])
  })

  it('다시 열 때의 조회가 실패하면 변경 전 목록을 보이지 않는다', async () => {
    await visitHome()
    await remove(1)
    listBroken = true

    const home = showHome()
    await settle()
    expect(home.ids()).toBeUndefined()
    expect(client.getQueryState(openKey)?.status).toBe('error')
  })

  it('변경 전에 시작한 첫 조회가 늦게 끝나도 반영하지 않는다', async () => {
    holds = isHomeOpenList
    const first = showHome()
    await settle()
    first.close()
    holds = () => false

    await create()
    held[0]()
    await settle()
    expect(cached()).toBeUndefined()

    const home = showHome()
    await settle()
    expect(home.ids()).toEqual([2, 1])
  })

  it('거절이 분명한 생성(409)은 홈의 목록을 바꾸지 않는다', async () => {
    await visitHome()
    postReply = () => fail(409, 'SCAN_002')

    await expect(create()).rejects.toThrow()
    await settle()
    expect(cached()).toEqual([1])
    expect(homeRequests()).toBe(1)
  })
})

describe('결과를 알 수 없는 생성·삭제', () => {
  it.each<[string, () => FakeReply | Error]>([
    ['네트워크 오류', () => new Error('Network Error')],
    ['500', () => fail(500, 'COMMON_999')],
  ])('생성 %s: 이전 목록을 지우고, 다시 열면 서버의 목록을 그대로 보인다', async (_label, reply) => {
    await visitHome()
    postReply = reply

    await expect(create()).rejects.toThrow()
    expect(cached()).toBeUndefined()

    const home = showHome()
    await settle()
    expect(home.ids()).toEqual([2, 1])
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1)
  })

  it('삭제 결과도 확인도 알 수 없으면 목록에서 임의로 빼지 않고 다시 조회한다', async () => {
    const home = showHome()
    await settle()
    // 서버에서는 지워지지 않았고, 응답과 확인 조회가 모두 실패한다.
    deleteReply = () => new Error('Network Error')
    detailBroken = true
    listBroken = true
    const before = open.slice()

    await expect(remove(1)).resolves.toBe('unverified')
    open = before
    await settle()
    expect(home.ids()).toEqual([1]) // 지워졌다고 단정하지 않는다
    expect(homeRequests()).toBe(2)
    expect(requests.filter((r) => r.method === 'DELETE')).toHaveLength(1)
  })
})

describe('홈이 열려 있는 동안 끝난 생성·삭제', () => {
  it('생성하면 홈의 목록을 한 번 다시 조회한다', async () => {
    const home = showHome()
    await settle()

    await create()
    await settle()
    expect(home.ids()).toEqual([2, 1])
    expect(homeRequests()).toBe(2)
  })

  it('생성은 홈의 재조회를 기다리지 않는다', async () => {
    showHome()
    await settle()
    holds = isHomeOpenList

    await expect(create()).resolves.toMatchObject({ id: 2 })
    expect(held).toHaveLength(1)
  })

  it('데이터가 없는 첫 조회 중에 생성하면 새로 조회해 이전 응답을 쓰지 않는다', async () => {
    holds = isHomeOpenList
    const home = showHome()
    await settle()
    holds = () => false

    await create()
    held[0]()
    await settle()
    expect(home.ids()).toEqual([2, 1])
    expect(homeRequests()).toBe(2)
  })

  it('삭제한 회차는 재조회에 실패해도 홈에 남지 않는다', async () => {
    open = [1, 2]
    const home = showHome()
    await settle()
    listBroken = true

    await remove(1)
    await settle()
    expect(home.ids()).toEqual([2])
  })

  it('삭제 전에 시작한 재조회가 늦게 끝나도 삭제한 회차를 되살리지 않는다', async () => {
    open = [1, 2]
    const home = showHome()
    await settle()
    holds = isHomeOpenList
    void client.refetchQueries({ queryKey: openKey })
    await settle()
    holds = () => false

    await remove(1)
    await settle()
    held[0]()
    await settle()
    expect(home.ids()).toEqual([2])
  })

  it('다른 곳에서 삭제돼 없다고 확인한 회차도 뺀다', async () => {
    open = [1, 2]
    const home = showHome()
    await settle()
    listBroken = true
    open = [2]

    await dropFromSessionLists(client, 1)
    await settle()
    expect(home.ids()).toEqual([2])
  })
})
