import {
  environmentManager,
  focusManager,
  InfiniteQueryObserver,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import type { ScanSessionStatus } from '@/types/scan/api'
import { scanKeys } from './queryKeys'
import { scanAnalysisQueryOptions } from './useScanAnalysis'
import { scanRoomsQueryOptions } from './useScanRooms'
import { SESSION_POLL_INTERVAL, scanSessionQueryOptions } from './useScanSession'
import { scanSessionsInfiniteQueryOptions } from './useScanSessions'

// 결과 대기 회차의 자동 조회와, 결과를 받은 뒤의 관련 조회 갱신. 실제 QueryObserver와 가짜 시간으로 확인한다.

const ID = 7
const DETAIL = `/api/scan-sessions/${ID}`
const ANALYSIS = `${DETAIL}/analysis`
const LIST = '/api/scan-sessions'
const ROOMS = '/api/scan-sessions/rooms'

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let status: ScanSessionStatus
/** 상세 조회만 바꾸는 응답. null이면 현재 status의 회차 */
let detailReply: (() => FakeReply | Error) | null
let unsubscribers: (() => void)[]

const session = () => ({ id: ID, status })
const count = (url: string) => requests.filter((request) => request.url === url).length
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function watch(observer: { subscribe: (listener: () => void) => () => void }) {
  const unsubscribe = observer.subscribe(() => {})
  unsubscribers.push(unsubscribe)
  return unsubscribe
}
const watchDetail = () => {
  const observer = new QueryObserver(client, scanSessionQueryOptions(ID))
  return { observer, unsubscribe: watch(observer) }
}

beforeEach(() => {
  vi.useFakeTimers()
  environmentManager.setIsServer(() => false) // node 환경에서도 자동 조회 타이머를 만든다
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  status = 'IN_PROGRESS'
  detailReply = null
  unsubscribers = []
  const fake = fakeAdapter(({ url }) => {
    if (url === DETAIL) return detailReply ? detailReply() : ok(session())
    if (url === LIST) return ok({ content: [session()], page: 0, size: 20, totalElements: 1, totalPages: 1 })
    return ok(url === ROOMS ? [] : { url })
  })
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  apiClient.defaults.adapter = originalAdapter
  focusManager.setFocused(undefined)
  environmentManager.setIsServer(() => typeof window === 'undefined')
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('자동 조회', () => {
  it('점검 목록을 열어 둔 동안 촬영 결과가 도착하면 검토 중으로 갱신하고 조회를 멈춘다', async () => {
    const list = new InfiniteQueryObserver(client, scanSessionsInfiniteQueryOptions())
    watch(list)
    await advance(0)
    expect(list.getCurrentResult().data?.pages[0].content[0].status).toBe('IN_PROGRESS')
    status = 'REVIEW'
    await advance(SESSION_POLL_INTERVAL)
    expect(list.getCurrentResult().data?.pages[0].content[0].status).toBe('REVIEW')
    await advance(60_000)
    expect(count(LIST)).toBe(2)
  })

  it('IN_PROGRESS: 5초마다 상세만 다시 조회한다', async () => {
    watchDetail()
    await advance(0)
    expect(count(DETAIL)).toBe(1)

    await advance(SESSION_POLL_INTERVAL - 1)
    expect(count(DETAIL)).toBe(1)
    await advance(1)
    expect(count(DETAIL)).toBe(2)
    await advance(SESSION_POLL_INTERVAL * 3)

    expect(count(DETAIL)).toBe(5)
    expect(requests).toHaveLength(5)
    expect(SESSION_POLL_INTERVAL).toBe(5_000)
  })

  it.each(['REVIEW', 'COMPLETED'] as const)('처음부터 %s이면 다시 조회하지 않는다', async (initial) => {
    status = initial
    watchDetail()
    await advance(60_000)

    expect(count(DETAIL)).toBe(1)
  })

  it('화면을 벗어나면 멈춘다', async () => {
    const { unsubscribe } = watchDetail()
    await advance(SESSION_POLL_INTERVAL)
    unsubscribe()
    await advance(60_000)

    expect(count(DETAIL)).toBe(2)
  })

  it('백그라운드에서는 조회하지 않고 돌아오면 이어서 조회한다', async () => {
    watchDetail()
    await advance(0)
    focusManager.setFocused(false)
    await advance(60_000)
    expect(count(DETAIL)).toBe(1)

    focusManager.setFocused(true)
    await advance(SESSION_POLL_INTERVAL)
    expect(count(DETAIL)).toBe(2)
  })

  it.each<[string, () => FakeReply | Error]>([
    ['네트워크 오류', () => new Error('Network Error')],
    ['서버 오류', () => fail(500, 'COMMON_999')],
  ])('%s: 받아 둔 상세와 오류를 함께 보이며 계속 확인하고, 회복되면 반영한다', async (_label, reply) => {
    const { observer } = watchDetail()
    await advance(0)
    detailReply = reply
    await advance(SESSION_POLL_INTERVAL * 2)

    expect(count(DETAIL)).toBe(3)
    expect(observer.getCurrentResult()).toMatchObject({ isError: true, data: { status: 'IN_PROGRESS' } })

    detailReply = null
    status = 'REVIEW'
    await advance(SESSION_POLL_INTERVAL)
    expect(observer.getCurrentResult()).toMatchObject({ isError: false, data: { status: 'REVIEW' } })
    await advance(60_000)
    expect(count(DETAIL)).toBe(4)
  })

  it('회차가 없다는 응답(404)을 받으면 멈춘다', async () => {
    watchDetail()
    await advance(0)
    detailReply = () => fail(404, 'SCAN_001')
    await advance(60_000)

    expect(count(DETAIL)).toBe(2)
  })

  it('응답이 간격보다 늦어도 요청이 겹치지 않는다', async () => {
    const respond = apiClient.defaults.adapter as Exclude<typeof originalAdapter, string | unknown[] | undefined>
    let started = 0
    apiClient.defaults.adapter = async (config) => {
      started += 1
      await new Promise((resolve) => setTimeout(resolve, SESSION_POLL_INTERVAL * 2.5))
      return respond(config)
    }
    watchDetail()
    await advance(SESSION_POLL_INTERVAL * 2)

    expect(started).toBe(1)
  })

  it('mock 모드는 자동으로 다시 조회하지 않는다', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    resetScanStore()
    const read = vi.spyOn(getScanStore(), 'getSession')
    const observer = new QueryObserver(client, scanSessionQueryOptions(1))
    watch(observer)
    await advance(60_000)

    expect(observer.getCurrentResult().data?.status).toBe('IN_PROGRESS')
    expect(read).toHaveBeenCalledTimes(1)
    expect(requests).toHaveLength(0)
  })
})

describe('결과 대기가 끝난 뒤의 갱신', () => {
  it.each(['REVIEW', 'COMPLETED'] as const)(
    '%s: 화면의 분석·목록·자료실을 한 번 다시 불러오고 자동 조회를 멈춘다',
    async (next) => {
      watchDetail()
      watch(new QueryObserver(client, scanAnalysisQueryOptions(ID)))
      // 상세 화면이 목록을 무효화한 횟수만 측정한다.
      watch(new InfiniteQueryObserver(client, { ...scanSessionsInfiniteQueryOptions(), refetchInterval: false }))
      watch(new QueryObserver(client, scanRoomsQueryOptions()))
      await advance(SESSION_POLL_INTERVAL)
      expect([count(ANALYSIS), count(LIST), count(ROOMS)]).toEqual([1, 1, 1]) // 대기 중에는 상세만 조회한다

      status = next
      await advance(SESSION_POLL_INTERVAL)
      expect([count(DETAIL), count(ANALYSIS), count(LIST), count(ROOMS)]).toEqual([3, 2, 2, 2])

      await advance(60_000)
      expect([count(DETAIL), count(ANALYSIS), count(LIST), count(ROOMS)]).toEqual([3, 2, 2, 2])
      expect(client.getQueryState(scanKeys.session(ID))?.isInvalidated).toBe(false)
    },
  )

  it('화면에 없는 조회는 무효화해 다음에 새로 불러오고, 다른 회차의 분석은 그대로 둔다', async () => {
    await client.fetchQuery(scanAnalysisQueryOptions(ID))
    await client.fetchQuery(scanAnalysisQueryOptions(8))
    watchDetail()
    await advance(0)

    status = 'REVIEW'
    await advance(SESSION_POLL_INTERVAL)

    expect(client.getQueryState(scanKeys.analysis(ID))?.isInvalidated).toBe(true)
    expect(client.getQueryState(scanKeys.analysis(8))?.isInvalidated).toBe(false)
  })

  it('상세를 본 적이 없어도 목록이 결과 대기로 알고 있으면 목록을 갱신한다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions(['IN_PROGRESS']))
    status = 'REVIEW'
    await client.fetchQuery(scanSessionQueryOptions(ID))
    await advance(0)

    expect(client.getQueryState(scanKeys.sessionList(['IN_PROGRESS'], 20))?.isInvalidated).toBe(true)
  })

  it('결과 대기로 알던 곳이 없으면 아무것도 갱신하지 않는다', async () => {
    status = 'REVIEW'
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions())
    await client.fetchQuery(scanSessionQueryOptions(ID))
    await advance(0)

    expect(client.getQueryState(scanKeys.sessionList(undefined, 20))?.isInvalidated).toBe(false)
  })
})

describe('앱의 조회 설정(재시도 1)에서 거절과 일시 오류', () => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  })
  const html = (code: number): FakeReply => ({ status: code, data: '<html></html>' })

  it.each<[string, () => FakeReply]>([
    ['Backend 형식의 403', () => fail(403, 'COMMON_005')],
    ['본문이 다른 403', () => html(403)],
    ['Backend 형식의 404', () => fail(404, 'SCAN_001')],
    ['본문이 다른 404', () => html(404)],
  ])('자동 조회 중 %s: 그 요청이 마지막이다', async (_label, reply) => {
    watchDetail()
    await advance(0)
    detailReply = reply
    await advance(SESSION_POLL_INTERVAL)
    expect(count(DETAIL)).toBe(2)

    await advance(60_000)
    expect(count(DETAIL)).toBe(2)
  })

  it('처음 조회가 404면 다시 시도하지 않는다', async () => {
    detailReply = () => fail(404, 'SCAN_001')
    const { observer } = watchDetail()
    await advance(60_000)

    expect(count(DETAIL)).toBe(1)
    expect(observer.getCurrentResult().isError).toBe(true)
  })

  it.each<[string, () => FakeReply | Error]>([
    ['네트워크 오류', () => new Error('Network Error')],
    ['Backend 형식의 500', () => fail(500, 'COMMON_999')],
    ['본문이 다른 502', () => html(502)],
  ])('%s: 한 번 다시 시도하고 5초 간격 확인을 이어 간다', async (_label, reply) => {
    watchDetail()
    await advance(0)
    detailReply = reply
    await advance(SESSION_POLL_INTERVAL)
    await advance(1_000) // 재시도 지연
    expect(count(DETAIL)).toBe(3)

    detailReply = null
    await advance(SESSION_POLL_INTERVAL)
    expect(count(DETAIL)).toBe(4)
  })
})

describe('같은 전환은 한 번만 처리한다', () => {
  const listKey = scanKeys.sessionList(['IN_PROGRESS'], 20)
  const analysisKey = scanKeys.analysis(ID)
  const refetchDetail = async () => {
    await client.fetchQuery({ ...scanSessionQueryOptions(ID), staleTime: 0 })
    await advance(0)
  }
  const invalidated = () => client.getQueryState(analysisKey)?.isInvalidated

  it('화면에 없는 목록에 결과 대기가 남아 있어도 REVIEW를 다시 조회할 때마다 갱신하지 않는다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions(['IN_PROGRESS']))
    status = 'REVIEW'
    await refetchDetail() // 전환 확인: 목록은 무효화되고 데이터는 지난 값 그대로다
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true)

    await client.fetchQuery(scanAnalysisQueryOptions(ID))
    await refetchDetail()
    await refetchDetail()

    expect(invalidated()).toBe(false)
  })

  it('상세 캐시가 REVIEW면 새로 받은 목록의 지난 상태를 보지 않는다', async () => {
    status = 'REVIEW'
    await refetchDetail()
    await client.fetchQuery(scanAnalysisQueryOptions(ID))
    status = 'IN_PROGRESS'
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions(['IN_PROGRESS']))
    status = 'REVIEW'
    await refetchDetail()

    expect(invalidated()).toBe(false)
  })

  it('상세 캐시가 없어도 무효화된 목록만 남아 있으면 전환으로 보지 않는다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions(['IN_PROGRESS']))
    await client.invalidateQueries({ queryKey: listKey, refetchType: 'none' })
    await client.fetchQuery(scanAnalysisQueryOptions(ID))
    status = 'REVIEW'
    await refetchDetail()

    expect(invalidated()).toBe(false)
  })
})

describe('화면을 다시 열 때의 확인', () => {
  const reopen = async (cached: ScanSessionStatus) => {
    client.setQueryData(scanKeys.session(ID), { id: ID, status: cached })
    const { observer } = watchDetail()
    await advance(0)
    return observer
  }

  it('확정 전 회차는 받아 둔 값이 있어도 서버에 확인한다. 삭제됐으면 오류가 된다', async () => {
    detailReply = () => fail(404, 'SCAN_001')
    const observer = await reopen('REVIEW')

    expect(count(DETAIL)).toBe(1)
    expect(observer.getCurrentResult()).toMatchObject({ isError: true, error: { code: 'SCAN_001' } })
  })

  it('삭제됐으면 받아 둔 목록에서도 빠지고, 목록과 자료실은 다시 불러올 상태가 된다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions())
    await client.fetchQuery(scanRoomsQueryOptions())
    detailReply = () => fail(404, 'SCAN_001')
    await reopen('REVIEW')

    const list = client.getQueryData<{ pages: { content: unknown[] }[] }>(scanKeys.sessionList(undefined, 20))
    expect(list?.pages.flatMap((page) => page.content)).toEqual([])
    expect(client.getQueryState(scanKeys.sessionList(undefined, 20))?.isInvalidated).toBe(true)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(true)
  })

  it('그 밖의 실패는 목록을 바꾸지 않는다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions())
    detailReply = () => fail(403, 'COMMON_005')
    await reopen('REVIEW')

    expect(client.getQueryState(scanKeys.sessionList(undefined, 20))?.isInvalidated).toBe(false)
  })

  it('확정한 회차와 mock 모드는 기존처럼 받아 둔 값을 쓴다', async () => {
    await reopen('COMPLETED')
    expect(count(DETAIL)).toBe(0)

    vi.stubEnv('VITE_API_MODE', 'mock')
    resetScanStore()
    const read = vi.spyOn(getScanStore(), 'getSession')
    client.setQueryData(scanKeys.session(1), getScanStore().getSession(1))
    read.mockClear()
    watch(new QueryObserver(client, scanSessionQueryOptions(1)))
    await advance(0)
    expect(read).not.toHaveBeenCalled()
  })
})
