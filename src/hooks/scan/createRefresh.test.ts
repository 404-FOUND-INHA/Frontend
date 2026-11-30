import { InfiniteQueryObserver, MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { applyCreateFailure, describeFailure, isRoomsOutdated, type CreateFailure } from '@/pages/scan/scanCreateForm'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { signIn } from '@/test/scanAuth'
import type { ScanSessionStatus } from '@/types/scan/api'
import { scanKeys } from './queryKeys'
import { createScanSessionMutationOptions } from './useCreateScanSession'
import { scanAnalysisQueryOptions } from './useScanAnalysis'
import { scanRoomsQueryOptions } from './useScanRooms'
import { scanSessionsInfiniteQueryOptions } from './useScanSessions'

// 회차 생성 뒤(성공·결과 미확인)의 목록·자료실 갱신: 생성 전에 시작한 조회의 응답이 최신 값으로 남지 않아야 한다.

const LIST = '/api/scan-sessions'
const ROOMS = '/api/scan-sessions/rooms'
const ANALYSIS = '/api/scan-sessions/1/analysis'

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
/** 서버의 회차 ID. 생성하면 늘어난다. */
let sessions: number[]
/** 응답을 붙잡을 조회인가. 붙잡은 응답은 요청 시점의 내용을 담는다. */
let holds: (config: InternalAxiosRequestConfig) => boolean
let held: (() => void)[]
/** 생성 요청의 응답. 'ok'가 아니어도 서버에는 회차가 만들어진다(409 제외). */
let postReply: 'ok' | (() => FakeReply | Error)
/** 이 조회는 지금부터 실패한다. */
let broken: string | null
let unsubscribers: (() => void)[]

const count = (url: string) => requests.filter((r) => r.method === 'GET' && r.url === url).length
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const subscribe = (observer: { subscribe: (listener: () => void) => () => void }) =>
  unsubscribers.push(observer.subscribe(() => {}))
const release = async (index: number) => {
  held[index]()
  await settle()
}
const holdReads = (url: string) => {
  holds = (config) => config.method === 'get' && config.url === url
}
const stopHolding = () => {
  holds = () => false
}

function create() {
  let done = false
  const result = new MutationObserver(client, createScanSessionMutationOptions(client))
    .mutate({ sessionName: '점검', zone: 'A' })
    .then((created) => {
      done = true
      return created
    })
  return { result, done: () => done }
}
function watchList(statuses?: ScanSessionStatus[]) {
  const observer = new InfiniteQueryObserver(client, scanSessionsInfiniteQueryOptions(statuses))
  subscribe(observer)
  const ids = () => observer.getCurrentResult().data?.pages.flatMap((page) => page.content.map((s) => s.id))
  return { observer, ids }
}
function watchRooms() {
  const observer = new QueryObserver(client, scanRoomsQueryOptions())
  subscribe(observer)
  return { observer, open: () => observer.getCurrentResult().data?.[0].hasOpenSession }
}
const fresh = (key: readonly unknown[]) =>
  expect(client.getQueryState(key)).toMatchObject({ isInvalidated: false, fetchStatus: 'idle', status: 'success' })

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  signIn(client)
  sessions = [1]
  held = []
  unsubscribers = []
  postReply = 'ok'
  broken = null
  stopHolding()
  const fake = fakeAdapter(({ method, url }) => {
    if (method === 'POST') {
      const id = sessions.length + 1
      const reply = postReply === 'ok' ? ok({ id, status: 'IN_PROGRESS' }) : postReply()
      if (reply instanceof Error || reply.status !== 409) sessions = [id, ...sessions]
      return reply
    }
    if (url === broken) return new Error('Network Error')
    if (url === LIST) {
      const content = sessions.map((id) => ({ id, status: 'IN_PROGRESS' }))
      return ok({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })
    }
    if (url === ROOMS) return ok([{ zone: 'A', floorNo: 1, shelfCount: 1, hasOpenSession: sessions.length > 1 }])
    return ok({ url })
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

describe('데이터가 아직 없는 첫 조회가 진행 중일 때', () => {
  it.each<[string, ScanSessionStatus[] | undefined]>([
    ['전체 목록', undefined],
    ['상태 필터 목록', ['IN_PROGRESS']],
  ])('%s: 새로 한 번 조회해 새 회차를 보이고, 늦게 온 이전 응답은 반영하지 않는다', async (_label, statuses) => {
    holdReads(LIST)
    const list = watchList(statuses)
    await settle()
    stopHolding()

    const creating = create()
    await settle()
    await release(0) // 생성 전에 시작한 응답이 늦게 도착
    await creating.result

    expect(list.ids()).toEqual([2, 1])
    fresh(scanKeys.sessionList(statuses, 20))
    expect(count(LIST)).toBe(2)
  })

  it('이전 응답이 먼저 도착해도 반영하지 않고, 새 응답을 받을 때까지 생성은 진행 중이다', async () => {
    holdReads(LIST)
    const list = watchList()
    await settle()

    const creating = create() // 생성 뒤의 새 조회도 붙잡힌다
    await settle()
    await release(0)
    expect(list.ids()).toBeUndefined()
    expect(creating.done()).toBe(false)

    await release(1)
    expect(creating.done()).toBe(true)
    expect(list.ids()).toEqual([2, 1])
    expect(count(LIST)).toBe(2)
  })

  it('자료실의 첫 조회도 새로 보내고, 이전 응답은 반영하지 않는다', async () => {
    holdReads(ROOMS)
    const rooms = watchRooms()
    await settle()
    stopHolding()

    const creating = create()
    await settle()
    await release(0)
    await creating.result

    expect(rooms.open()).toBe(true)
    fresh(scanKeys.rooms())
    expect(count(ROOMS)).toBe(2)
  })

  it('화면에 없는 첫 조회의 늦은 응답도 남기지 않는다', async () => {
    holdReads(LIST)
    const early = client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions()).catch(() => {})
    await settle()
    stopHolding()

    await create().result
    await release(0)
    await early

    expect(client.getQueryData(scanKeys.sessionList(undefined, 20))).toBeUndefined()
    expect(count(LIST)).toBe(1) // 화면에 없으면 지금 다시 조회하지 않는다
  })

  it('겹친 생성: 먼저 시작한 생성도 새 목록을 받은 뒤에 끝나고, 두 회차가 모두 보인다', async () => {
    holdReads(LIST)
    const list = watchList()
    await settle()

    const first = create()
    await settle()
    const second = create()
    await settle()
    await release(0)
    await release(1)
    expect([first.done(), second.done()]).toEqual([false, false])

    await release(2)
    expect([first.done(), second.done()]).toEqual([true, true])
    expect(list.ids()).toEqual([3, 2, 1])
  })
})

describe('데이터가 있는 조회', () => {
  it('목록과 자료실을 한 번씩만 다시 조회한다', async () => {
    const list = watchList()
    const rooms = watchRooms()
    await settle()

    await create().result

    expect(list.ids()).toEqual([2, 1])
    expect(rooms.open()).toBe(true)
    expect([count(LIST), count(ROOMS)]).toEqual([2, 2])
  })

  it('진행 중이던 재조회는 새 조회로 바꾸고, 늦은 응답은 반영하지 않는다', async () => {
    const list = watchList()
    await settle()
    holdReads(LIST)
    void list.observer.refetch()
    await settle()
    stopHolding()

    await create().result
    await release(0)

    expect(list.ids()).toEqual([2, 1])
    expect(count(LIST)).toBe(3)
  })
})

describe('관련 없는 조회', () => {
  it('진행 중인 다른 조회는 취소하지 않고, 다른 회차의 캐시는 그대로다', async () => {
    client.setQueryData(scanKeys.session(1), { id: 1 })
    const before = client.getQueryState(scanKeys.session(1))
    holdReads(ANALYSIS)
    const analysis = new QueryObserver(client, scanAnalysisQueryOptions(1))
    subscribe(analysis)
    await settle()
    stopHolding()

    await create().result
    await release(0)

    expect(analysis.getCurrentResult().data).toEqual({ url: ANALYSIS })
    expect(count(ANALYSIS)).toBe(1)
    expect(client.getQueryState(scanKeys.session(1))).toBe(before)
  })
})

describe('생성 결과를 알 수 없을 때', () => {
  const unknownReplies: [string, () => FakeReply | Error][] = [
    ['네트워크 오류', () => new Error('Network Error')],
    ['HTTP 500', () => fail(500, 'COMMON_999')],
    ['본문이 다른 504', () => ({ status: 504, data: '<html></html>' })],
  ]
  const posts = () => requests.filter((r) => r.method === 'POST').length
  const roomsCount = () => client.getQueryState(scanKeys.rooms())?.dataUpdateCount ?? 0

  /** 화면의 생성 요청. 실패하면 화면의 오류 콜백까지 실행한 결과를 모은다. */
  function submit() {
    const screen = { failure: null as CreateFailure | null, mark: null as number | null, refetches: 0, succeeded: false }
    const observer = new MutationObserver(client, createScanSessionMutationOptions(client))
    subscribe(observer)
    const done = observer
      .mutate(
        { sessionName: '점검', zone: 'A' },
        {
          onSuccess: () => {
            screen.succeeded = true
          },
          onError: (error, _body, context) =>
            applyCreateFailure(error, context?.roomsMark, {
              setFailure: (failure) => {
                screen.failure = failure
              },
              clearZone: () => {},
              setConflictMark: (mark) => {
                screen.mark = mark
              },
              roomsCount,
              refreshRooms: () => {
                screen.refetches += 1
              },
            }),
        },
      )
      .catch(() => {})
    return { screen, done }
  }
  const outdated = (mark: number | null, rooms: ReturnType<typeof watchRooms>) =>
    isRoomsOutdated(mark, {
      isSuccess: rooms.observer.getCurrentResult().isSuccess,
      dataUpdateCount: roomsCount(),
    })

  describe.each(unknownReplies)('%s', (_label, reply) => {
    beforeEach(() => {
      postReply = reply
    })

    it.each<[string, ScanSessionStatus[] | undefined]>([
      ['전체 목록', undefined],
      ['상태 필터 목록', ['IN_PROGRESS']],
    ])('첫 %s 조회가 진행 중이면 새로 조회해 만들어진 회차를 보이고, 늦은 이전 응답은 반영하지 않는다', async (_name, statuses) => {
      holdReads(LIST)
      const list = watchList(statuses)
      await settle()
      stopHolding()

      const { screen, done } = submit()
      await done
      await settle()
      expect(list.ids()).toEqual([2, 1])
      await release(0)

      expect(list.ids()).toEqual([2, 1])
      fresh(scanKeys.sessionList(statuses, 20))
      expect([posts(), count(LIST)]).toEqual([1, 2])
      expect(screen.succeeded).toBe(false) // 목록에 보여도 이번 요청의 성공으로 단정하지 않는다
      expect(screen.failure).toMatchObject({ outcomeUnknown: true })
      expect(client.getQueryData(scanKeys.session(2))).toBeUndefined()
    })

    it('이전 목록 응답이 새 응답보다 먼저 도착해도 반영하지 않는다', async () => {
      holdReads(LIST)
      const list = watchList()
      await settle()

      await submit().done
      await settle()
      await release(0)
      expect(list.ids()).toBeUndefined()

      await release(1)
      expect(list.ids()).toEqual([2, 1])
      expect([posts(), count(LIST)]).toEqual([1, 2])
    })

    it('첫 자료실 조회: 늦은 이전 응답을 반영하지 않고, 요청은 한 번만 더 보낸다', async () => {
      holdReads(ROOMS)
      const rooms = watchRooms()
      await settle()
      stopHolding()

      const { screen, done } = submit()
      await done
      await settle()
      expect(rooms.open()).toBe(true)
      await release(0)

      expect(rooms.open()).toBe(true)
      fresh(scanKeys.rooms())
      expect(outdated(screen.mark, rooms)).toBe(false)
      expect([posts(), count(ROOMS), screen.refetches]).toEqual([1, 2, 0])
    })

    it('첫 자료실 조회: 이전 응답이 먼저 도착해도 제출 제한은 새 응답을 받아야 풀린다', async () => {
      holdReads(ROOMS)
      const rooms = watchRooms()
      await settle()

      const { screen, done } = submit()
      await done
      await settle()
      expect(screen.mark).toBe(0) // 새 조회를 시작하기 전의 성공 횟수

      await release(0)
      expect(rooms.open()).toBeUndefined()
      expect(outdated(screen.mark, rooms)).toBe(true)

      await release(1)
      expect(rooms.open()).toBe(true)
      expect(outdated(screen.mark, rooms)).toBe(false)
      expect(count(ROOMS)).toBe(2)
    })
  })

  it('다시 조회하기가 실패하면, 늦은 이전 응답이 와도 제출 제한을 유지한다', async () => {
    postReply = () => new Error('Network Error')
    holdReads(ROOMS)
    const rooms = watchRooms()
    await settle()
    stopHolding()
    broken = ROOMS

    const { screen, done } = submit()
    await done
    await settle()
    // 앱의 기본 설정은 조회를 한 번 더 시도한다.
    await vi.waitFor(() => expect(rooms.observer.getCurrentResult().isError).toBe(true), { timeout: 3000 })
    await release(0)

    expect(rooms.observer.getCurrentResult().isError).toBe(true)
    expect(rooms.open()).toBeUndefined()
    expect(outdated(screen.mark, rooms)).toBe(true)
    expect(describeFailure(screen.failure!, 'failed')).toContain('확인할 수 없습니다')
    expect(posts()).toBe(1)
  })

  it('데이터가 있는 자료실: 진행 중이던 재조회를 바꾸고, 늦은 응답으로 제한이 풀리지 않는다', async () => {
    postReply = () => new Error('Network Error')
    const rooms = watchRooms()
    await settle()
    holdReads(ROOMS)
    void rooms.observer.refetch()
    await settle()

    const { screen, done } = submit()
    await done
    await settle()
    await release(0)
    expect(rooms.open()).toBe(false)
    expect(outdated(screen.mark, rooms)).toBe(true)

    await release(1)
    expect(rooms.open()).toBe(true)
    expect(outdated(screen.mark, rooms)).toBe(false)
    expect(count(ROOMS)).toBe(3)
  })

  it('거절이 분명한 409는 진행 중인 조회를 바꾸지 않는다', async () => {
    postReply = () => fail(409, 'SCAN_002')
    holdReads(LIST)
    const list = watchList()
    await settle()
    stopHolding()

    const { screen, done } = submit()
    await done
    await release(0)

    expect(list.ids()).toEqual([1])
    expect([posts(), count(LIST), screen.refetches]).toEqual([1, 1, 1])
  })
})
