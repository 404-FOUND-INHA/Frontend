import {
  environmentManager,
  InfiniteQueryObserver,
  MutationObserver,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query'
import { AxiosError, type AxiosAdapter } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/ApiError'
import { apiClient } from '@/api/client'
import { deleteScanSession } from '@/api/scanSessions'
import { clearTokens } from '@/auth/tokenStore'
import { meQueryOptions } from '@/hooks/auth/useMe'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { validateZone } from '@/pages/scan/scanCreateForm'
import { getRemovalView } from '@/pages/scan/scanDeleteView'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { signIn, storeTokens } from '@/test/scanAuth'
import { readAuthSession, scanMeQueryOptions } from './authSession'
import { scanKeys } from './queryKeys'
import {
  deleteScanSessionMutationOptions,
  runRemovalOnce,
  selectRemovalAttempt,
  watchSessionRemoval,
  type RemovalAction,
  type RemovalContext,
  type RemovalOutcome,
} from './useDeleteScanSession'
import { scanAnalysisQueryOptions } from './useScanAnalysis'
import { scanRoomsQueryOptions } from './useScanRooms'
import { scanSessionObserverOptions, scanSessionQueryOptions } from './useScanSession'
import { scanSessionsInfiniteQueryOptions } from './useScanSessions'

// 회차 삭제: 요청 형식, 성공·실패·결과 미확인의 처리와 캐시 정리. 실제 observer와 가짜 서버로 확인한다.

const ID = 7
const OTHER = 8
const LIST = '/api/scan-sessions'
const ROOMS = '/api/scan-sessions/rooms'
const DETAIL = `${LIST}/${ID}`

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let deleted: boolean
let status: string
let onDelete: () => FakeReply | Error
/** 상세 조회만 바꾸는 응답 */
let onDetail: (() => FakeReply | Error) | null
let unsubscribers: (() => void)[]

const session = (id: number) => ({ id, status: id === ID ? status : 'REVIEW' })
const sessionPage = () => {
  const content = (deleted ? [OTHER] : [ID, OTHER]).map(session)
  return { content, page: 0, size: 20, totalElements: content.length, totalPages: 1 }
}
/** 실제 응답처럼 data가 없는 성공 */
const done = (): FakeReply => {
  deleted = true
  return { status: 200, data: { success: true } }
}
const count = (method: string, url: string) => requests.filter((r) => r.method === method && r.url === url).length
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const subscribe = (observer: { subscribe: (listener: () => void) => () => void }) =>
  unsubscribers.push(observer.subscribe(() => {}))
const remove = (action: RemovalAction = 'delete') =>
  new MutationObserver(client, deleteScanSessionMutationOptions(client, ID)).mutate(action)
const listIds = () => {
  const data = client.getQueryData<{ pages: { content: { id: number }[] }[] }>(scanKeys.sessionList(undefined, 20))
  return data?.pages.flatMap((page) => page.content.map((item) => item.id))
}

/** 회차에 딸린 조회들. 삭제한 회차의 것만 없어져야 한다. */
const ownKeys = (id: number) => [
  scanKeys.session(id),
  scanKeys.analysis(id),
  scanKeys.shelfObservations(id, 1),
  scanKeys.observation(id, 2),
  scanKeys.reviews(id),
  scanKeys.allReviews(id),
  scanKeys.missingCandidates(id),
  scanKeys.allMissingCandidates(id),
  scanKeys.disposalCandidates(id),
  scanKeys.disposalCandidatesByShelf(id),
]
const exists = (key: readonly unknown[]) => client.getQueryCache().find({ queryKey: key, exact: true }) !== undefined
/** 화면이 읽는 것과 같은 모양의 삭제 시도 기록 */
const attempts = (sessionId = ID) =>
  client.getMutationCache().findAll({ mutationKey: scanKeys.remove(sessionId), exact: true }).map((m) => ({
    status: m.state.status,
    action: m.state.variables as RemovalAction,
    outcome: m.state.data as RemovalOutcome | undefined,
    error: m.state.error,
    authSession: (m.state.context as RemovalContext | undefined)?.authSession,
  }))
const shown = () => selectRemovalAttempt(attempts(), readAuthSession()?.key ?? null)
const removalView = () =>
  getRemovalView({ status: 'REVIEW', permission: 'allowed', latest: shown(), finalizing: false })
const button = () => removalView().button

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  signIn(client)
  deleted = false
  status = 'REVIEW'
  onDelete = done
  onDetail = null
  unsubscribers = []
  const fake = fakeAdapter(({ method, url }) => {
    if (method === 'DELETE') return onDelete()
    if (url === DETAIL) return onDetail ? onDetail() : deleted ? fail(404, 'SCAN_001') : ok(session(ID))
    if (url === LIST) return ok(sessionPage())
    if (url === ROOMS) return ok([{ zone: 'A', floorNo: 1, shelfCount: 1, hasOpenSession: !deleted }])
    if (url === '/api/users/me') return ok({ id: 1, role: 'STUDENT_WORKER' })
    return ok({ url })
  })
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

describe('DELETE 요청', () => {
  it('본문 없이 회차 경로로 보내고, data 없는 성공 응답을 처리한다', async () => {
    await expect(deleteScanSession(ID)).resolves.toBeUndefined()

    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ method: 'DELETE', url: DETAIL, data: undefined, params: undefined })
  })

  it.each([
    [401, 'COMMON_004'],
    [403, 'COMMON_005'],
    [404, 'SCAN_001'],
    [409, 'SCAN_011'],
    [409, 'SCAN_012'],
    [500, 'COMMON_999'],
  ])('%s %s는 ApiError다', async (code, errorCode) => {
    clearTokens() // 401의 재발급은 공통 클라이언트가 맡는다
    onDelete = () => fail(code, errorCode)
    const error = await deleteScanSession(ID).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: code, code: errorCode })
  })

  it('실패해도 Mock 저장소를 대신 지우지 않는다', async () => {
    resetScanStore()
    const before = getScanStore().snapshot()
    onDelete = () => new Error('Network Error')

    await expect(deleteScanSession(1)).rejects.toThrow()
    expect(getScanStore().snapshot()).toStrictEqual(before)
  })
})

describe('삭제 성공', () => {
  it('이 회차의 조회만 지우고 다른 회차와 서가 정보는 남긴다', async () => {
    for (const key of [...ownKeys(ID), ...ownKeys(OTHER), scanKeys.shelves(), scanKeys.shelf(1)]) {
      client.setQueryData(key, { key })
    }

    await expect(remove()).resolves.toBe('deleted')

    expect(ownKeys(ID).filter(exists)).toEqual([])
    expect(ownKeys(OTHER).every(exists)).toBe(true)
    for (const key of [...ownKeys(OTHER), scanKeys.shelves(), scanKeys.shelf(1)]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false)
    }
  })

  it('화면에 없는 목록에서도 바로 빠지고, 목록과 자료실은 다시 불러올 상태가 된다', async () => {
    await client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions())
    await client.fetchQuery(scanRoomsQueryOptions())

    await remove()
    await settle()

    expect(listIds()).toEqual([OTHER])
    expect(client.getQueryState(scanKeys.sessionList(undefined, 20))?.isInvalidated).toBe(true)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(true)
    await expect(client.fetchQuery({ ...scanRoomsQueryOptions(), staleTime: 0 })).resolves.toMatchObject([
      { hasOpenSession: false },
    ])
  })

  it('화면에 있는 목록과 자료실은 한 번씩 다시 불러온다', async () => {
    subscribe(new InfiniteQueryObserver(client, scanSessionsInfiniteQueryOptions()))
    subscribe(new QueryObserver(client, scanRoomsQueryOptions()))
    await settle()

    await remove()
    await settle()

    expect(count('GET', LIST)).toBe(2)
    expect(count('GET', ROOMS)).toBe(2)
    expect(listIds()).toEqual([OTHER])
  })

  it('삭제 전에 시작한 조회의 늦은 응답이 회차를 되살리지 않는다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    const held: (() => void)[] = []
    apiClient.defaults.adapter = async (config) => {
      if (config.method !== 'get') return respond(config)
      const early = await respond(config) // 삭제 전의 내용을 담은 응답
      await new Promise<void>((resolve) => held.push(resolve))
      return early
    }
    const detail = client.fetchQuery(scanSessionQueryOptions(ID)).catch(() => {})
    const list = client.fetchInfiniteQuery(scanSessionsInfiniteQueryOptions()).catch(() => {})
    await settle()

    await remove()
    for (const release of held) release()
    await Promise.all([detail, list])
    await settle()

    expect(exists(scanKeys.session(ID))).toBe(false)
    expect(listIds() ?? []).not.toContain(ID)
  })

  it('화면에 있는 목록의 첫 조회가 삭제 전의 응답으로 끝나지 않는다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    const held: (() => void)[] = []
    let hold = true
    apiClient.defaults.adapter = async (config) => {
      const early = await respond(config)
      if (config.method === 'get' && hold) await new Promise<void>((resolve) => held.push(resolve))
      return early
    }
    const list = new InfiniteQueryObserver(client, scanSessionsInfiniteQueryOptions())
    subscribe(list)
    await settle()
    hold = false

    await remove()
    await settle()
    for (const release of held) release()
    await settle()

    expect(listIds()).toEqual([OTHER])
  })

  it('DELETE는 한 번이고 지운 회차를 다시 조회하지 않는다', async () => {
    client.setQueryData(scanKeys.session(ID), session(ID))
    await remove()
    await settle()

    expect(count('DELETE', DETAIL)).toBe(1)
    expect(count('GET', DETAIL)).toBe(0)
  })
})

describe('명확한 실패', () => {
  beforeEach(() => {
    for (const key of ownKeys(ID)) client.setQueryData(key, { id: ID, status })
  })
  const untouched = () => ownKeys(ID).every((key) => client.getQueryState(key)?.isInvalidated === false)

  it('404 SCAN_001: 없는 회차로 보고 정리하되 삭제 성공과 구분한다', async () => {
    onDelete = () => fail(404, 'SCAN_001')

    await expect(remove()).resolves.toBe('gone')
    expect(ownKeys(ID).filter(exists)).toEqual([])
    expect(count('GET', DETAIL)).toBe(0)
  })

  it('403: 사용자 정보를 다시 확인하게 하고 회차 캐시는 그대로다', async () => {
    const me = new QueryObserver(client, scanMeQueryOptions(readAuthSession()!.key))
    subscribe(me)
    client.setQueryData(meQueryOptions().queryKey, { id: 1 } as never)
    onDelete = () => fail(403, 'COMMON_005')

    await expect(remove()).rejects.toMatchObject({ status: 403 })
    await settle()

    expect(client.getQueryState(meQueryOptions().queryKey)?.isInvalidated).toBe(true)
    expect(me.getCurrentResult().data?.role).toBe('STUDENT_WORKER')
    expect(untouched()).toBe(true)
  })

  it('409 SCAN_011: 최신 상태를 다시 불러온다', async () => {
    const detail = new QueryObserver(client, { ...scanSessionQueryOptions(ID), refetchOnMount: false })
    subscribe(detail)
    status = 'COMPLETED'
    onDelete = () => fail(409, 'SCAN_011')

    await expect(remove()).rejects.toMatchObject({ code: 'SCAN_011' })
    await settle()

    expect(detail.getCurrentResult().data).toMatchObject({ status: 'COMPLETED' })
    expect(count('DELETE', DETAIL)).toBe(1)
  })

  it('409 SCAN_012: 회차와 결과를 그대로 둔다', async () => {
    onDelete = () => fail(409, 'SCAN_012')

    await expect(remove()).rejects.toMatchObject({ code: 'SCAN_012' })
    await settle()

    expect(untouched()).toBe(true)
    expect(requests.map((r) => r.method)).toEqual(['DELETE'])
  })
})

describe('결과를 알 수 없을 때', () => {
  const timeout: AxiosAdapter = async (config) => {
    throw new AxiosError('timeout', 'ECONNABORTED', config)
  }
  const unknown: [string, () => FakeReply | Error][] = [
    ['네트워크 오류', () => new Error('Network Error')],
    ['Backend 형식의 500', () => fail(500, 'COMMON_999')],
    ['본문이 다른 502', () => ({ status: 502, data: '<html></html>' })],
  ]

  it.each(unknown)('%s, 회차가 없어졌으면 정리한다', async (_label, reply) => {
    client.setQueryData(scanKeys.session(ID), session(ID))
    onDelete = () => {
      deleted = true // 서버는 삭제를 마쳤다
      return reply()
    }

    await expect(remove()).resolves.toBe('gone')

    expect(count('DELETE', DETAIL)).toBe(1)
    expect(count('GET', DETAIL)).toBe(1)
    expect(exists(scanKeys.session(ID))).toBe(false)
  })

  it.each(unknown)('%s, 회차가 남아 있으면 최신 상태를 반영하고 다시 삭제하지 않는다', async (_label, reply) => {
    client.setQueryData(scanKeys.session(ID), { id: ID, status: 'IN_PROGRESS' })
    client.setQueryData(scanKeys.analysis(ID), {})
    await client.fetchQuery(scanRoomsQueryOptions())
    onDelete = reply

    await expect(remove()).resolves.toBe('remains')
    await settle()

    expect(client.getQueryData(scanKeys.session(ID))).toMatchObject({ status: 'REVIEW' })
    expect(client.getQueryState(scanKeys.analysis(ID))?.isInvalidated).toBe(true)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(true)
    expect(count('DELETE', DETAIL)).toBe(1)
    expect(count('GET', DETAIL)).toBe(1)
  })

  it('시간 초과 뒤에도 삭제 요청은 하나다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let sent = 0
    apiClient.defaults.adapter = async (config) => {
      if (config.method !== 'delete') return respond(config)
      sent += 1
      return timeout(config)
    }

    await expect(remove()).resolves.toBe('remains')
    expect(sent).toBe(1)
  })

  it('확인도 실패하면 알 수 없음이고 회차를 지우지 않는다. 확인만 다시 할 수 있다', async () => {
    client.setQueryData(scanKeys.session(ID), session(ID))
    onDelete = () => new Error('Network Error')
    onDetail = () => new Error('Network Error')

    await expect(remove()).resolves.toBe('unverified')
    expect(client.getQueryData(scanKeys.session(ID))).toBeDefined()
    expect(count('GET', DETAIL)).toBe(1)

    onDetail = () => fail(404, 'SCAN_001')
    await expect(remove('check')).resolves.toBe('gone')
    expect(count('DELETE', DETAIL)).toBe(1) // check는 삭제를 요청하지 않는다
    expect(exists(scanKeys.session(ID))).toBe(false)
  })
})

describe('중복 요청 방지', () => {
  it('같은 회차의 요청이 진행 중이면 보내지 않는다', async () => {
    const observer = new MutationObserver(client, deleteScanSessionMutationOptions(client, ID))
    const sent: Promise<RemovalOutcome>[] = []
    const send = vi.fn(() => void sent.push(observer.mutate('delete')))

    runRemovalOnce(client, ID, send)
    runRemovalOnce(client, ID, send)
    await expect(Promise.all(sent)).resolves.toEqual(['deleted'])

    expect(send).toHaveBeenCalledTimes(1)
    expect(count('DELETE', DETAIL)).toBe(1)
    runRemovalOnce(client, ID, send) // 끝난 뒤에는 다시 보낼 수 있다
    await expect(Promise.all(sent)).resolves.toEqual(['deleted', 'deleted'])
    expect(send).toHaveBeenCalledTimes(2)
    expect(count('DELETE', DETAIL)).toBe(2)
    expect(client.isMutating()).toBe(0)
  })
})

describe('삭제 전에 시작한 자료실의 첫 조회', () => {
  /** 켜져 있는 동안의 조회는 요청 시점의 내용을 담은 채 응답을 붙잡는다. */
  function holdReads(url: string) {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    const held: (() => void)[] = []
    let holding = true
    apiClient.defaults.adapter = async (config) => {
      if (config.method !== 'get' || config.url !== url || !holding) return respond(config)
      const early = await respond(config)
      await new Promise<void>((resolve) => held.push(resolve))
      return early
    }
    return {
      stop: () => (holding = false),
      release: async () => {
        for (const resolve of held.splice(0)) resolve()
        await settle()
      },
    }
  }
  const watchRooms = async () => {
    const rooms = new QueryObserver(client, scanRoomsQueryOptions())
    subscribe(rooms)
    await settle()
    return rooms
  }
  const expectFresh = (rooms: Awaited<ReturnType<typeof watchRooms>>) => {
    const result = rooms.getCurrentResult()
    expect(result.data).toMatchObject([{ zone: 'A', hasOpenSession: false }])
    expect(result.fetchStatus).toBe('idle')
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(false)
    expect(validateZone('A', result.data!)).toBeNull() // 새 회차를 만들 수 있다
  }

  it.each<[string, () => FakeReply]>([
    ['삭제 성공', done],
    [
      '이미 없는 회차(404)',
      () => {
        deleted = true
        return fail(404, 'SCAN_001')
      },
    ],
    [
      '결과 미확인 뒤 없어진 것을 확인',
      () => {
        deleted = true
        return fail(500, 'COMMON_999')
      },
    ],
  ])('%s: 새로 한 번 조회하고, 늦게 온 이전 응답은 반영하지 않는다', async (_label, reply) => {
    onDelete = reply
    const hold = holdReads(ROOMS)
    const rooms = await watchRooms() // 캐시가 없는 첫 조회가 진행 중
    hold.stop()

    await remove()
    await settle()
    await hold.release() // 삭제 전에 시작한 응답이 뒤늦게 도착

    expectFresh(rooms)
    expect(count('GET', ROOMS)).toBe(2)
  })

  it('이전 응답이 새 응답보다 먼저 도착해도 반영하지 않는다', async () => {
    const hold = holdReads(ROOMS)
    const rooms = await watchRooms()
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let releaseNew = () => {}
    apiClient.defaults.adapter = async (config) => {
      const response = await respond(config)
      if (config.method === 'get' && count('GET', ROOMS) === 2) {
        await new Promise<void>((resolve) => (releaseNew = resolve))
      }
      return response
    }

    await remove() // 이후의 새 조회도 붙잡힌다
    await settle()
    hold.stop()
    await hold.release()
    expect(rooms.getCurrentResult().data).toBeUndefined()

    releaseNew()
    await settle()
    expectFresh(rooms)
  })

  it('결과를 확인하지 못해도 이전 응답 대신 새로 조회한 값을 쓴다', async () => {
    onDelete = () => {
      deleted = true
      return new Error('Network Error')
    }
    onDetail = () => new Error('Network Error')
    const hold = holdReads(ROOMS)
    const rooms = await watchRooms()
    hold.stop()

    await expect(remove()).resolves.toBe('unverified')
    await settle()
    await hold.release()

    expectFresh(rooms)
    expect(count('GET', ROOMS)).toBe(2)
  })

  it('상세에서 404를 받은 경우(다른 사용자의 삭제)도 같다', async () => {
    const hold = holdReads(ROOMS)
    const rooms = await watchRooms()
    hold.stop()
    deleted = true

    await client.fetchQuery({ ...scanSessionQueryOptions(ID), retry: false }).catch(() => {})
    await settle()
    await hold.release()

    expectFresh(rooms)
    expect(count('GET', ROOMS)).toBe(2)
  })

  it('자료실과 목록이 아닌 진행 중 조회는 취소하지 않는다', async () => {
    const url = `${LIST}/${OTHER}/analysis`
    const hold = holdReads(url)
    const analysis = new QueryObserver(client, scanAnalysisQueryOptions(OTHER))
    subscribe(analysis)
    await settle()
    hold.stop()

    await remove()
    await hold.release()

    expect(analysis.getCurrentResult().data).toEqual({ url })
    expect(count('GET', url)).toBe(1)
  })
})

describe('삭제 중에 같은 회차 화면으로 다시 들어온 경우', () => {
  const NAME = '지울 회차'
  /** DELETE의 응답을 붙잡는다. */
  function holdDelete() {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let release = () => {}
    apiClient.defaults.adapter = async (config) => {
      if (config.method !== 'delete') return respond(config)
      await new Promise<void>((resolve) => (release = resolve))
      return respond(config)
    }
    return async () => {
      release()
      await settle()
    }
  }
  const watch = (sessionId = ID) => {
    const onRemoved = vi.fn()
    const stop = watchSessionRemoval(client, sessionId, onRemoved)
    unsubscribers.push(stop)
    return { onRemoved, stop }
  }
  /** 첫 화면에서 삭제를 시작한다. leave는 화면을 벗어나는 것이다. */
  async function startOnFirstScreen(action: RemovalAction = 'delete') {
    client.setQueryData(scanKeys.session(ID), { ...session(ID), sessionName: NAME })
    const first = watch()
    const observer = new MutationObserver(client, deleteScanSessionMutationOptions(client, ID))
    const unsubscribe = observer.subscribe(() => {})
    const ownCallback = vi.fn()
    observer.mutate(action, { onSuccess: ownCallback }).catch(() => {})
    await settle()
    const leave = () => {
      first.stop()
      unsubscribe()
    }
    return { first, ownCallback, leave }
  }
  it.each<[string, () => FakeReply, string]>([
    ['삭제 성공', done, 'deleted'],
    [
      '이미 없는 회차',
      () => {
        deleted = true
        return fail(404, 'SCAN_001')
      },
      'gone',
    ],
    [
      '결과 미확인 뒤 없어진 것을 확인',
      () => {
        deleted = true
        return fail(500, 'COMMON_999')
      },
      'gone',
    ],
  ])('%s: 다시 들어온 화면에 한 번만 알린다', async (_label, reply, outcome) => {
    onDelete = reply
    const release = holdDelete()
    const { first, ownCallback, leave } = await startOnFirstScreen()
    leave()
    const second = watch()
    const other = watch(OTHER)

    await release()

    expect(second.onRemoved.mock.calls).toEqual([[{ outcome, sessionName: NAME }]])
    expect(first.onRemoved).not.toHaveBeenCalled()
    expect(ownCallback).not.toHaveBeenCalled() // 첫 화면의 콜백에는 의존할 수 없다
    expect(other.onRemoved).not.toHaveBeenCalled()
    expect(button()).toBeNull()
  })

  it('진행 중에는 다시 들어온 화면의 버튼이 비활성이고 다시 보내지 않는다', async () => {
    const release = holdDelete()
    const { leave } = await startOnFirstScreen()
    leave()
    const send = vi.fn()

    expect(button()).toStrictEqual({ label: '삭제 중…', disabled: true })
    runRemovalOnce(client, ID, send)
    expect(send).not.toHaveBeenCalled()
    await release()
    expect(count('DELETE', DETAIL)).toBe(1)
  })

  it('벗어나지 않은 첫 화면에도 한 번 알리고, 이후의 시도에 다시 알리지 않는다', async () => {
    const release = holdDelete()
    const { first } = await startOnFirstScreen()

    await release()
    await remove('check')

    expect(first.onRemoved).toHaveBeenCalledTimes(1)
  })

  it('다른 회차 화면에 있으면 알리지 않는다', async () => {
    const release = holdDelete()
    const { first, leave } = await startOnFirstScreen()
    leave()
    const other = watch(OTHER)

    await release()

    expect(other.onRemoved).not.toHaveBeenCalled()
    expect(first.onRemoved).not.toHaveBeenCalled()
    expect(exists(scanKeys.session(ID))).toBe(false) // 정리는 지켜보는 화면이 없어도 한다
  })

  it('이미 끝난 삭제는 이후에 들어온 화면에 알리지 않는다', async () => {
    const release = holdDelete()
    const { leave } = await startOnFirstScreen()
    leave()
    await release()

    const later = watch()
    await settle()

    expect(later.onRemoved).not.toHaveBeenCalled()
  })

  it('확인(check)으로 없어진 것을 알게 돼도 알린다', async () => {
    deleted = true
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let release = () => {}
    apiClient.defaults.adapter = async (config) => {
      await new Promise<void>((resolve) => (release = resolve))
      return respond(config)
    }
    const { leave } = await startOnFirstScreen('check')
    leave()
    const second = watch()
    release()
    await settle()

    expect(second.onRemoved).toHaveBeenCalledExactlyOnceWith({ outcome: 'gone', sessionName: NAME })
  })

  it.each<[string, () => FakeReply | Error]>([
    ['거절(409)', () => fail(409, 'SCAN_012')],
    ['회차가 남아 있음', () => new Error('Network Error')],
  ])('%s: 알리지 않는다', async (_label, reply) => {
    onDelete = reply
    const release = holdDelete()
    const { leave } = await startOnFirstScreen()
    leave()
    const second = watch()

    await release()

    expect(second.onRemoved).not.toHaveBeenCalled()
  })

  describe('다시 들어온 화면의 상세 조회', () => {
    /** 상세 화면의 조회 구독. 화면처럼 삭제 중(paused)인지에 따라 옵션을 바꾼다. */
    function enter(paused: boolean) {
      const observer = new QueryObserver(client, scanSessionObserverOptions(ID, paused))
      subscribe(observer)
      return observer
    }
    const makeStale = () =>
      client.setQueryData(scanKeys.session(ID), (data: unknown) => data, { updatedAt: Date.now() - 120_000 })

    it('삭제 중이 아니면 화면을 열 때 다시 확인한다', async () => {
      client.setQueryData(scanKeys.session(ID), session(ID))
      enter(false)
      await settle()

      expect(count('GET', DETAIL)).toBe(1)
    })

    it('삭제 중에는 요청하지 않고 받아 둔 값을 보여 주며, 삭제되면 알리고 지운 조회를 다시 만들지 않는다', async () => {
      const release = holdDelete()
      const { leave } = await startOnFirstScreen()
      leave()
      const second = watch()
      const observer = enter(true)
      await settle()

      expect(count('GET', DETAIL)).toBe(0)
      expect(observer.getCurrentResult().data).toMatchObject({ sessionName: NAME })
      await release()

      expect(second.onRemoved).toHaveBeenCalledTimes(1)
      expect(count('GET', DETAIL)).toBe(0)
      expect(exists(scanKeys.session(ID))).toBe(false)
    })

    it('받아 둔 값이 없어도 삭제 중에는 요청하지 않고, 풀리면 조회한다', async () => {
      const observer = enter(true)
      await settle()
      expect(count('GET', DETAIL)).toBe(0)
      expect(observer.getCurrentResult()).toMatchObject({ data: undefined, isFetching: false })

      observer.setOptions(scanSessionObserverOptions(ID, false))
      await settle()

      expect(count('GET', DETAIL)).toBe(1)
      expect(observer.getCurrentResult().data).toMatchObject({ id: ID })
    })

    it('삭제가 거절돼 풀리면 지난 값은 다시 조회한다', async () => {
      onDelete = () => fail(403, 'COMMON_005')
      const release = holdDelete()
      const { leave } = await startOnFirstScreen()
      leave()
      makeStale()
      const observer = enter(true)
      await release()
      expect(count('GET', DETAIL)).toBe(0)

      observer.setOptions(scanSessionObserverOptions(ID, false))
      await settle()

      expect(count('GET', DETAIL)).toBe(1)
    })

    it('삭제 결과 확인의 조회는 그대로 보내고, 그 결과를 화면이 받는다', async () => {
      onDelete = () => new Error('Network Error')
      const release = holdDelete()
      const { leave } = await startOnFirstScreen()
      leave()
      const observer = enter(true)
      await release()

      expect(count('GET', DETAIL)).toBe(1) // 확인 한 번뿐이다
      expect(shown()).toMatchObject({ outcome: 'remains' })
      expect(observer.getCurrentResult().data).toEqual(session(ID))
    })

    it('직접 요청하는 조회는 막지 않는다', async () => {
      client.setQueryData(scanKeys.session(ID), session(ID))
      const observer = enter(true)

      await observer.refetch()

      expect(count('GET', DETAIL)).toBe(1)
    })
  })

  describe('로그인이 바뀐 경우', () => {
    it('같은 세션의 토큰 재발급은 알린다', async () => {
      const release = holdDelete()
      await startOnFirstScreen().then(({ leave }) => leave())
      const second = watch()
      storeTokens({}, 100)

      await release()

      expect(second.onRemoved).toHaveBeenCalledTimes(1)
    })

    it('다른 로그인에서 시작한 삭제의 결과는 알리지 않고, 진행 중에는 중복 요청만 막는다', async () => {
      const release = holdDelete()
      await startOnFirstScreen().then(({ leave }) => leave())
      signIn(client, { sub: '2', sid: 'b' })
      const second = watch()

      expect(button()).toMatchObject({ disabled: true })
      await release()

      expect(second.onRemoved).not.toHaveBeenCalled()
      expect(shown()).toBeUndefined()
    })

    it('이전 로그인의 실패와 재삭제 제한은 새 로그인에 보이지 않는다', async () => {
      onDelete = () => fail(403, 'COMMON_005')
      await remove().catch(() => {})
      expect(shown()).toMatchObject({ status: 'error' })

      signIn(client, { sub: '2', sid: 'b' })

      expect(shown()).toBeUndefined()
      expect(button()).toStrictEqual({ label: '점검 회차 삭제', disabled: false })
    })
  })
})

describe('삭제 결과 기록의 보존과 정리', () => {
  const TEN_MINUTES = 10 * 60 * 1000
  const OTHER_DETAIL = `${LIST}/${OTHER}`
  const removeOther = () =>
    new MutationObserver(client, deleteScanSessionMutationOptions(client, OTHER)).mutate('delete')
  /** 삭제도 확인도 실패해 결과를 알 수 없게 한다. */
  const loseConnection = () => {
    onDelete = () => new Error('Network Error')
    onDetail = () => new Error('Network Error')
  }

  // node에서는 TanStack Query가 서버로 판단해 기록을 지우지 않는다. 브라우저의 보존 시간(기본 5분)을 적용한다.
  beforeEach(() => environmentManager.setIsServer(() => false))
  afterEach(() => {
    vi.useRealTimers()
    environmentManager.setIsServer(() => true)
  })

  it('보존 시간이 지나도 미확인 결과가 남아 다시 삭제할 수 없고, 다시 확인할 수 있다', async () => {
    vi.useFakeTimers()
    loseConnection()
    const screen = new MutationObserver(client, deleteScanSessionMutationOptions(client, ID))
    const leave = screen.subscribe(() => {})
    const done = screen.mutate('delete')
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(done).resolves.toBe('unverified')

    leave() // 화면을 벗어나야 보존 시간이 흐른다.
    await vi.advanceTimersByTimeAsync(TEN_MINUTES)

    expect(button()).toStrictEqual({ label: '점검 회차 삭제', disabled: true })
    expect(removalView()).toMatchObject({ canRecheck: true, notice: expect.stringContaining('확인할 수 없습니다') })
  })

  it('확인되면 미확인 상태가 풀리고, 같은 회차에는 마지막 기록 하나만 남는다', async () => {
    loseConnection()
    await expect(remove()).resolves.toBe('unverified')
    for (let i = 0; i < 3; i += 1) await expect(remove('check')).resolves.toBe('unverified')
    expect(attempts()).toHaveLength(1)

    onDetail = null
    await expect(remove('check')).resolves.toBe('remains')

    expect(attempts()).toEqual([expect.objectContaining({ action: 'check', outcome: 'remains' })])
    expect(button()).toStrictEqual({ label: '점검 회차 삭제', disabled: false })
    expect(removalView().canRecheck).toBe(false)
  })

  it('실패한 시도의 기록도 다음 시도 때 정리한다', async () => {
    onDelete = () => fail(403, 'COMMON_005')
    await remove().catch(() => {})
    await remove().catch(() => {})

    expect(attempts()).toHaveLength(1)
  })

  it('다른 회차의 기록은 지우지 않는다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    apiClient.defaults.adapter = async (config) => {
      if (config.url !== OTHER_DETAIL) return respond(config)
      throw new AxiosError('Network Error', 'ERR_NETWORK', config)
    }
    await expect(removeOther()).resolves.toBe('unverified')

    await remove()
    await remove('check')

    expect(attempts(OTHER)).toEqual([expect.objectContaining({ outcome: 'unverified' })])
    expect(attempts()).toHaveLength(1)
  })

  it('진행 중인 시도는 지우지 않는다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let release = () => {}
    apiClient.defaults.adapter = async (config) => {
      if (config.method === 'delete') await new Promise<void>((resolve) => (release = resolve))
      return respond(config)
    }
    const first = remove()
    await settle()
    const check = remove('check')
    await check

    expect(attempts().map((a) => [a.action, a.status])).toEqual([
      ['delete', 'pending'],
      ['check', 'success'],
    ])
    release()
    await expect(first).resolves.toBe('deleted')
  })

  it('다른 로그인에는 보이지 않고 그 로그인의 시도가 지우지도 않으며, 원래 로그인에는 남아 있다', async () => {
    loseConnection()
    await expect(remove()).resolves.toBe('unverified')

    signIn(client, { sub: '2', sid: 'b' })
    expect(shown()).toBeUndefined()
    expect(button()).toStrictEqual({ label: '점검 회차 삭제', disabled: false })
    onDetail = null
    await remove('check')
    expect(shown()).toMatchObject({ outcome: 'remains' })

    signIn(client)
    expect(shown()).toMatchObject({ outcome: 'unverified' })
    expect(button()).toMatchObject({ disabled: true })
    expect(attempts()).toHaveLength(2) // 로그인마다 하나
  })

  it('로그인·로그아웃의 캐시 정리에는 함께 없어진다', async () => {
    loseConnection()
    await expect(remove()).resolves.toBe('unverified')

    client.clear() // useLogout과 로그인 화면이 부른다.

    expect(attempts()).toEqual([])
    expect(attempts(OTHER)).toEqual([])
  })
})
