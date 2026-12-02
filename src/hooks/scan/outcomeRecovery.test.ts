import { InfiniteQueryObserver, MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { AxiosError, type AxiosAdapter } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/ApiError'
import { apiClient, setAuthExpiredHandler } from '@/api/client'
import { isForbidden, isOutcomeUnknown } from '@/api/outcome'
import { clearTokens } from '@/auth/tokenStore'
import {
  FAILURE_FORBIDDEN,
  applyCreateFailure,
  describeFailure,
  interpretCreateError,
  isRoomsOutdated,
  type CreateFailure,
} from '@/pages/scan/scanCreateForm'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { signIn } from '@/test/scanAuth'
import { scanKeys } from './queryKeys'
import { createScanSessionMutationOptions } from './useCreateScanSession'
import { finalizeScanSessionMutationOptions } from './useFinalizeScanSession'
import { scanRoomsQueryOptions } from './useScanRooms'
import { scanSessionsInfiniteQueryOptions } from './useScanSessions'
import { readAuthSession } from './authSession'

// 데이터를 바꾸는 요청의 결과를 알 수 없을 때: 다시 조회하되 다시 보내지 않고, 성공·실패로 단정하지 않는다.

const LIST = '/api/scan-sessions'
const ROOMS = '/api/scan-sessions/rooms'
const body = { sessionName: '점검', zone: 'A' }

const apiError = (status: number) => new ApiError(status, { code: 'X', message: 'x', errors: [] })
/** 응답 본문이 Backend 오류 형식이 아닌 HTTP 실패(게이트웨이 등) */
const plain = (status: number): FakeReply => ({ status, data: '<html></html>' })

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let unsubscribers: (() => void)[]

function serve(handler: (request: RecordedRequest) => FakeReply | Error) {
  const fake = fakeAdapter(handler)
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
}
const reads = (url: string) => requests.filter((r) => r.method === 'GET' && r.url === url).length
const posts = (url = LIST) => requests.filter((r) => r.method === 'POST' && r.url === url).length
const page = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }
const readReply = ({ url }: RecordedRequest) => ok(url === ROOMS ? [] : page)
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

async function watchLists() {
  const rooms = new QueryObserver(client, scanRoomsQueryOptions())
  const list = new InfiniteQueryObserver(client, scanSessionsInfiniteQueryOptions())
  unsubscribers.push(rooms.subscribe(() => {}), list.subscribe(() => {}))
  await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions(['REVIEW'])) // 화면에 없는 목록
  await settle()
}
const create = () => new MutationObserver(client, createScanSessionMutationOptions(client)).mutate(body)
const failure = () =>
  create().then(
    () => {
      throw new Error('거부되어야 합니다')
    },
    (error: unknown) => error,
  )

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  signIn(client) // 생성 요청은 사서로 확인된 세션에서만 보낸다
  unsubscribers = []
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

describe('실패 구분', () => {
  const axiosError = (code: string, status?: number) =>
    new AxiosError('x', code, undefined, undefined, status ? ({ status } as never) : undefined)

  it.each<[string, unknown, boolean]>([
    ['Backend 400', apiError(400), false],
    ['Backend 403', apiError(403), false],
    ['Backend 409', apiError(409), false],
    ['Backend 형식의 500', apiError(500), true],
    ['Backend 형식의 503', apiError(503), true],
    ['본문이 다른 500', axiosError('ERR_BAD_RESPONSE', 500), true],
    ['보내지 않고 막은 요청', new ApiError(0, { code: 'CLIENT_OFFLINE', message: 'x', errors: [] }), false],
    ['본문이 다른 413', axiosError('ERR_BAD_REQUEST', 413), false],
    ['시간 초과', axiosError('ECONNABORTED'), true],
    ['네트워크 오류', axiosError('ERR_NETWORK'), true],
    ['본문이 다른 502', axiosError('ERR_BAD_RESPONSE', 502), true],
    ['응답을 해석하지 못한 오류', new TypeError('x'), true],
  ])('%s', (_label, error, unknown) => {
    expect(isOutcomeUnknown(error)).toBe(unknown)
  })

  it('403만 권한 오류다', () => {
    expect(isForbidden(apiError(403))).toBe(true)
    expect(isForbidden(axiosError('ERR_BAD_REQUEST', 403))).toBe(true)
    expect(isForbidden(apiError(401))).toBe(false)
    expect(isForbidden(new Error('x'))).toBe(false)
  })
})

describe('회차 생성의 결과를 알 수 없을 때', () => {
  const timeout: AxiosAdapter = async (config) => {
    throw new AxiosError('timeout of 10000ms exceeded', 'ECONNABORTED', config)
  }

  it.each<[string, () => FakeReply | Error]>([
    ['네트워크 오류', () => new Error('Network Error')],
    ['게이트웨이 시간 초과(504)', () => plain(504)],
    ['Backend 형식의 500', () => fail(500, 'COMMON_999')],
    ['본문이 다른 500', () => plain(500)],
  ])('%s: 목록과 자료실을 다시 불러오고 POST는 한 번뿐이다', async (_label, reply) => {
    serve((request) => (request.method === 'POST' ? reply() : readReply(request)))
    await watchLists()
    const before = { list: reads(LIST), rooms: reads(ROOMS) }

    const error = await failure()
    await settle()

    expect(isOutcomeUnknown(error)).toBe(true)
    expect(posts()).toBe(1)
    expect(reads(ROOMS)).toBe(before.rooms + 1)
    expect(reads(LIST)).toBe(before.list + 1)
    expect(client.getQueryState(scanKeys.sessionList(['REVIEW'], 20))?.isInvalidated).toBe(true)
    // 만들어졌다고 가정한 상세 캐시를 만들지 않는다
    expect(client.getQueryCache().findAll({ queryKey: ['scan', 'session'] })).toHaveLength(0)
  })

  it('요청 시간 초과: 보낸 요청은 하나이고 자료실을 다시 불러온다', async () => {
    serve(readReply)
    await watchLists()
    const before = reads(ROOMS)
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let sent = 0
    apiClient.defaults.adapter = async (config) => {
      if (config.method !== 'post') return respond(config)
      sent += 1
      return timeout(config)
    }

    await failure()
    await settle()

    expect(sent).toBe(1)
    expect(reads(ROOMS)).toBe(before + 1)
  })

  it('다시 불러오기도 실패하면 결과를 확인할 수 없다고 안내한다', async () => {
    let offline = false
    serve((request) => (offline || request.method === 'POST' ? new Error('Network Error') : readReply(request)))
    await watchLists()
    offline = true

    const error = await failure()
    await settle()

    expect(client.getQueryState(scanKeys.rooms())?.status).toBe('error')
    expect(describeFailure(interpretCreateError(error), 'failed')).toContain('확인할 수 없습니다')
    expect(posts()).toBe(1)
  })

  it('안내는 성공·실패를 단정하지 않고 목록 확인을 요청한다', () => {
    const unknown = interpretCreateError(new Error('Network Error'))
    expect(unknown).toMatchObject({ outcomeUnknown: true, refreshRooms: true })

    for (const phase of ['refreshing', 'failed', 'done'] as const) {
      const text = describeFailure(unknown, phase)
      expect(text).toContain('결과를 확인하지 못했습니다')
      expect(text).not.toMatch(/생성하지 못했습니다|생성했습니다|다른 자료실을 선택/)
    }
    expect(describeFailure(unknown, 'done')).toContain('목록에서 생성 여부를 확인')
  })

  it.each([
    [409, 'SCAN_002'],
    [403, 'COMMON_005'],
  ])('Backend가 거절한 %s: 캐시를 바꾸지 않는다', async (status, code) => {
    serve((request) => (request.method === 'POST' ? fail(status, code) : readReply(request)))
    await watchLists()
    const before = requests.length

    await failure()
    await settle()

    expect(requests).toHaveLength(before + 1)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(false)
  })

  it('403은 일반 실패와 다른 권한 안내다', () => {
    expect(interpretCreateError(apiError(403))).toStrictEqual({
      message: FAILURE_FORBIDDEN,
      refreshRooms: false,
      fields: {},
    })
    expect(interpretCreateError(apiError(400)).message).not.toBe(FAILURE_FORBIDDEN)
  })
})

describe('토큰 재발급과 함께', () => {
  const REFRESH = '/api/auth/refresh'
  const tokens = { accessToken: 'new', refreshToken: 'r2', tokenType: 'Bearer', expiresIn: 1800 }

  it('401로 거절된 요청만 다시 보내고, 다시 보낸 요청의 결과를 모르면 더 보내지 않는다', async () => {
    serve((request) => {
      if (request.url === REFRESH) return ok(tokens)
      return posts() === 1 ? fail(401, 'COMMON_004') : new Error('Network Error')
    })

    const error = await failure()
    await settle()

    expect(isOutcomeUnknown(error)).toBe(true)
    expect(posts()).toBe(2)
    expect(posts(REFRESH)).toBe(1)
  })

  it('네트워크 오류에는 재발급하지도 다시 보내지도 않는다', async () => {
    serve((request) => (request.method === 'POST' ? new Error('Network Error') : readReply(request)))

    await failure()
    await settle()

    expect(posts()).toBe(1)
    expect(posts(REFRESH)).toBe(0)
  })

  it('재발급에 실패하면 거절된 요청으로 보고 다시 보내지 않는다', async () => {
    setAuthExpiredHandler(() => {})
    serve(() => fail(401, 'COMMON_004'))

    const error = await failure()

    expect(isOutcomeUnknown(error)).toBe(false)
    expect(posts()).toBe(1)
  })
})

describe('확인하지 못한 회차의 확정', () => {
  it('REVIEW로 확인하지 않은 회차는 요청을 보내지 않고, 결과 미확인으로 보지 않아 캐시도 바꾸지 않는다', async () => {
    serve(readReply)
    await watchLists()
    const before = requests.length

    await expect(
      new MutationObserver(client, finalizeScanSessionMutationOptions(client, 3)).mutate({
        formSession: readAuthSession()?.key ?? null,
      }),
    ).rejects.toMatchObject({ status: 0 })
    await settle()

    expect(requests).toHaveLength(before)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(false)
  })
})

describe('실제 생성 화면의 오류 콜백과 함께', () => {
  /** 생성 화면처럼 hook의 mutation을 실행하고 호출별 onError에서 화면의 콜백(applyCreateFailure)을 부른다. */
  async function submit() {
    const rooms = new QueryObserver(client, scanRoomsQueryOptions())
    unsubscribers.push(rooms.subscribe(() => {}))
    await settle()
    const before = reads(ROOMS)
    const count = () => client.getQueryState(scanKeys.rooms())?.dataUpdateCount ?? 0
    const screen = { failure: null as CreateFailure | null, mark: null as number | null, zoneCleared: false }
    const observer = new MutationObserver(client, createScanSessionMutationOptions(client))
    unsubscribers.push(observer.subscribe(() => {}))
    observer
      .mutate(body, {
        onError: (error, _body, context) =>
          applyCreateFailure(error, context?.roomsMark, {
            setFailure: (failure) => (screen.failure = failure),
            clearZone: () => (screen.zoneCleared = true),
            setConflictMark: (mark) => (screen.mark = mark),
            roomsCount: count,
            refreshRooms: () => void rooms.refetch(),
          }),
      })
      .catch(() => {})
    await settle()
    const outdated = () => {
      const result = rooms.getCurrentResult()
      return isRoomsOutdated(screen.mark, { isSuccess: result.isSuccess, dataUpdateCount: count() })
    }
    return { screen, rooms, outdated, extraReads: () => reads(ROOMS) - before }
  }

  it.each<[string, () => FakeReply | Error]>([
    ['네트워크 오류', () => new Error('Network Error')],
    ['Backend 형식의 500', () => fail(500, 'COMMON_999')],
  ])('%s: 자료실은 한 번만 다시 불러오고, 그 조회가 성공해 제출 제한이 풀린다', async (_label, reply) => {
    serve((request) => (request.method === 'POST' ? reply() : readReply(request)))

    const { screen, outdated, extraReads } = await submit()

    expect(extraReads()).toBe(1)
    expect(screen).toMatchObject({ failure: { outcomeUnknown: true }, zoneCleared: true })
    expect(outdated()).toBe(false)
    expect(posts()).toBe(1)
  })

  it('다시 불러오기가 실패하면 제한을 유지하고, 이후의 새 조회가 성공해야 푼다', async () => {
    let down = false
    serve((request) => {
      if (request.method !== 'POST') return down ? new Error('Network Error') : readReply(request)
      down = true
      return new Error('Network Error')
    })

    const { rooms, outdated, extraReads } = await submit()
    expect(extraReads()).toBe(1)
    expect(rooms.getCurrentResult().isError).toBe(true)
    expect(outdated()).toBe(true) // 이전에 받은 자료실이 남아 있어도 풀지 않는다

    down = false
    await rooms.refetch()
    expect(outdated()).toBe(false)
  })

  it('자료실 재조회가 화면의 콜백보다 먼저 끝나도 그 조회를 새 확인으로 본다', async () => {
    serve((request) => (request.method === 'POST' ? new Error('Network Error') : readReply(request)))
    const rooms = new QueryObserver(client, scanRoomsQueryOptions())
    unsubscribers.push(rooms.subscribe(() => {}))
    await settle()
    const options = createScanSessionMutationOptions(client)
    const observer = new MutationObserver(client, options)
    await observer.mutate(body).catch(() => {})
    await settle() // 재조회가 끝난 뒤에 콜백이 실행되는 순서

    const context = client.getMutationCache().getAll()[0].state.context as { roomsMark?: number }
    const count = client.getQueryState(scanKeys.rooms())!.dataUpdateCount
    expect(context.roomsMark).toBe(count - 1)
    expect(isRoomsOutdated(context.roomsMark!, { isSuccess: true, dataUpdateCount: count })).toBe(false)
  })

  it('409는 기존처럼 화면이 한 번 다시 불러온다', async () => {
    serve((request) => (request.method === 'POST' ? fail(409, 'SCAN_002') : readReply(request)))

    const { screen, outdated, extraReads } = await submit()

    expect(extraReads()).toBe(1)
    expect(screen.failure?.outcomeUnknown).toBeUndefined()
    expect(outdated()).toBe(false)
  })

  it('403은 다시 불러오지 않는다', async () => {
    serve((request) => (request.method === 'POST' ? fail(403, 'COMMON_005') : readReply(request)))

    const { screen, extraReads } = await submit()

    expect(extraReads()).toBe(0)
    expect(screen).toMatchObject({ mark: null, zoneCleared: false })
  })
})
