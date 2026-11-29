import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { resetScanStore } from '@/mocks/scan/store'
import { interpretCreateError } from '@/pages/scan/scanCreateForm'
import { describeDeleteError } from '@/pages/scan/scanDeleteView'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { fakeAccessToken, signIn, storeTokens } from '@/test/scanAuth'
import { readAuthSession, scanMeQueryOptions, subscribeAuthSession } from './authSession'
import { OFFLINE_CODE, PERMISSION_UNVERIFIED_CODE, assertCanChangeScan } from './mutationGuard'
import { createScanSessionMutationOptions } from './useCreateScanSession'
import { deleteScanSessionMutationOptions } from './useDeleteScanSession'

// 데이터를 바꾸는 요청을 보내기 직전의 확인: 연결(보관 후 지연 전송 금지)과 지금 토큰의 세션에서 확인한 사서 권한.

const LIST = '/api/scan-sessions'
const DETAIL = `${LIST}/7`
const REFRESH = '/api/auth/refresh'
const ME = '/api/users/me'
const body = { sessionName: '점검', zone: 'A' }
const created = { id: 7, status: 'IN_PROGRESS' }

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const sent = (method: string, url: string) => requests.filter((r) => r.method === method && r.url === url).length
const changes = () => requests.filter((r) => r.method !== 'GET').length
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

const mutations = {
  생성: () => {
    const observer = new MutationObserver(client, createScanSessionMutationOptions(client))
    return { observer, run: () => observer.mutate(body), method: 'POST', url: LIST }
  },
  삭제: () => {
    const observer = new MutationObserver(client, deleteScanSessionMutationOptions(client, 7))
    return { observer, run: () => observer.mutate('delete'), method: 'DELETE', url: DETAIL }
  },
}
const KINDS = ['생성', '삭제'] as const

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  // 앱의 실제 설정(재시도 1 등)을 그대로 쓴다.
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  client.mount() // 연결이 돌아오면 보관한 mutation을 실행하는 구독
  reply = ({ method }) => (method === 'POST' ? ok(created) : method === 'DELETE' ? { status: 200, data: { success: true } } : ok([]))
  const fake = fakeAdapter((request) => reply(request))
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
})

afterEach(() => {
  onlineManager.setOnline(true)
  client.unmount()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe.each(KINDS)('%s: 오프라인', (kind) => {
  beforeEach(() => signIn(client))

  it('바로 실패하고, 화면을 벗어난 뒤 연결이 돌아와도 보내지 않는다', async () => {
    onlineManager.setOnline(false)
    const { observer, run } = mutations[kind]()
    const unsubscribe = observer.subscribe(() => {})
    const done = run().catch((e: unknown) => e)
    unsubscribe() // 화면 이탈

    await expect(done).resolves.toMatchObject({ status: 0, code: OFFLINE_CODE })
    expect(client.getMutationCache().getAll().map((m) => m.state.isPaused)).toEqual([false])

    onlineManager.setOnline(true)
    await client.resumePausedMutations()
    await settle()
    expect(changes()).toBe(0)
  })

  it('제출 직후에 연결이 끊겨도 대기하지 않고 보내지 않는다', async () => {
    const { run } = mutations[kind]()
    const done = run().catch((e: unknown) => e)
    onlineManager.setOnline(false) // mutationFn이 실행되기 전

    await expect(done).resolves.toMatchObject({ code: OFFLINE_CODE })
    onlineManager.setOnline(true)
    await settle()
    expect(changes()).toBe(0)
  })

  it('이벤트를 받지 못했어도 navigator가 오프라인이면 보내지 않는다', async () => {
    vi.stubGlobal('navigator', { onLine: false })

    await expect(mutations[kind]().run()).rejects.toMatchObject({ code: OFFLINE_CODE })
    expect(changes()).toBe(0)
  })

  it('연결돼 있으면 한 번 보낸다', async () => {
    const { run, method, url } = mutations[kind]()
    await run()
    expect(sent(method, url)).toBe(1)
    expect(changes()).toBe(1)
  })

  it('보낸 뒤의 네트워크 오류는 보내기 전 차단과 달리 결과 미확인이다', async () => {
    reply = () => new Error('Network Error')
    const { run, method, url } = mutations[kind]()
    const result = await run().catch((e: unknown) => e)
    await settle()

    expect(sent(method, url)).toBe(1) // 다시 보내지 않는다
    if (kind === '생성') expect(interpretCreateError(result)).toMatchObject({ outcomeUnknown: true })
    else expect(result).toBe('unverified')
  })
})

it('차단 안내는 결과 미확인 문구가 아니다', () => {
  const offline = (() => {
    signIn(client)
    onlineManager.setOnline(false)
    try {
      assertCanChangeScan(client)
    } catch (error) {
      return error
    }
  })()

  expect(interpretCreateError(offline)).toStrictEqual({
    message: expect.stringContaining('요청을 보내지 않았습니다'),
    refreshRooms: false,
    fields: {},
  })
  expect(describeDeleteError(offline)).toContain('요청을 보내지 않았습니다')
})

describe.each(KINDS)('%s: 지금 세션의 권한', (kind) => {
  const rejected = () =>
    expect(mutations[kind]().run()).rejects.toMatchObject({ status: 0, code: PERMISSION_UNVERIFIED_CODE })

  it('로그인 정보가 없으면 보내지 않는다', async () => {
    await rejected()
    expect(requests).toHaveLength(0)
  })

  it('사용자 정보를 확인하기 전에는 보내지 않는다', async () => {
    storeTokens()
    await rejected()
    expect(requests).toHaveLength(0)
  })

  it('근로생이면 보내지 않는다', async () => {
    signIn(client, { role: 'STUDENT_WORKER' })
    await rejected()
    expect(requests).toHaveLength(0)
  })

  it('다른 탭에서 계정이 바뀌면 이전 사서 권한으로 보내지 않는다', async () => {
    signIn(client, { sub: '1', sid: 'a' })
    storeTokens({ sub: '2', sid: 'b', role: 'STUDENT_WORKER' }) // 화면이 다시 그려지기 전
    await rejected()

    storeTokens({ sub: '3', sid: 'c', role: 'LIBRARIAN' }) // 새 계정이 사서여도 확인 전에는 보내지 않는다
    await rejected()
    expect(requests).toHaveLength(0)
  })

  it('다른 탭에서 로그아웃하면 보내지 않는다', async () => {
    signIn(client)
    clearTokens()
    await rejected()
    expect(requests).toHaveLength(0)
  })

  it('마지막 사용자 정보 확인이 실패했으면 보내지 않는다', async () => {
    signIn(client)
    const options = scanMeQueryOptions(readAuthSession()!.key)
    await client.fetchQuery({ ...options, staleTime: 0, retry: false, queryFn: () => Promise.reject(new Error('x')) }).catch(() => {})
    await rejected()
    expect(changes()).toBe(0)
  })

  it('토큰을 재발급해도(같은 세션) 다시 확인하지 않고 보낸다', async () => {
    signIn(client)
    const before = readAuthSession()!.key
    storeTokens({}, 100) // 새 Access Token

    expect(readAuthSession()!.key).toBe(before)
    await mutations[kind]().run()
    expect(sent('GET', ME)).toBe(0)
    expect(changes()).toBe(1)
  })

  it('401은 기존처럼 재발급한 뒤 같은 요청을 한 번 다시 보낸다', async () => {
    signIn(client)
    const renewed = { accessToken: fakeAccessToken({}, 200), refreshToken: 'next', tokenType: 'Bearer', expiresIn: 1800 }
    const normal = reply
    const { run, method, url } = mutations[kind]()
    reply = (request) => {
      if (request.url === REFRESH) return ok(renewed)
      return request.method === method && sent(method, url) === 1 ? fail(401, 'COMMON_004') : normal(request)
    }

    await run()

    expect(sent(method, url)).toBe(2)
    expect(sent('POST', REFRESH)).toBe(1)
    expect(requests.at(-1)?.authorization).toBe(`Bearer ${renewed.accessToken}`)
  })
})

describe('mock 모드', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    resetScanStore()
  })

  it('확인 없이 동작하고 오프라인의 mutation 정책도 기존 그대로다', () => {
    expect(() => assertCanChangeScan(client)).not.toThrow()
    expect(createScanSessionMutationOptions(client).networkMode).toBe('online')
    expect(deleteScanSessionMutationOptions(client, 1).networkMode).toBe('online')
  })
})

describe('세션 식별', () => {
  it('계정·로그인·역할이 다르면 달라지고, 토큰 원문은 키에 남지 않는다', () => {
    const keyOf = (...args: Parameters<typeof storeTokens>) => {
      storeTokens(...args)
      return readAuthSession()!.key
    }
    const base = keyOf({ sub: '1', sid: 'a', role: 'LIBRARIAN' })

    expect(keyOf({ sub: '1', sid: 'a', role: 'LIBRARIAN' }, 999)).toBe(base)
    expect(keyOf({ sub: '2', sid: 'a', role: 'LIBRARIAN' })).not.toBe(base)
    expect(keyOf({ sub: '1', sid: 'b', role: 'LIBRARIAN' })).not.toBe(base)
    expect(keyOf({ sub: '1', sid: 'a', role: 'STUDENT_WORKER' })).not.toBe(base)
    expect(base).not.toContain('signature')
  })

  it('읽을 수 없는 토큰은 토큰마다 다른 키이며 원문을 담지 않는다', async () => {
    const { saveTokens } = await import('@/auth/tokenStore')
    saveTokens({ accessToken: 'opaque-secret-1', refreshToken: 'r' })
    const first = readAuthSession()!
    saveTokens({ accessToken: 'opaque-secret-2', refreshToken: 'r' })

    expect(first.userId).toBeNull()
    expect(readAuthSession()!.key).not.toBe(first.key)
    expect(first.key).not.toContain('opaque')
  })

  it('storage 이벤트를 구독하고 해제한다', () => {
    const target = new EventTarget()
    vi.stubGlobal('window', target)
    const onChange = vi.fn()

    const unsubscribe = subscribeAuthSession(onChange)
    target.dispatchEvent(new Event('storage'))
    unsubscribe()
    target.dispatchEvent(new Event('storage'))

    expect(onChange).toHaveBeenCalledTimes(1)
  })
})

describe('세션별 사용자 정보', () => {
  const me = (id: number, role = 'LIBRARIAN') => ok({ id, role })
  const fetchMe = (key: string) => client.fetchQuery({ ...scanMeQueryOptions(key), retry: false })

  it('계정이 바뀐 뒤에 도착한 이전 요청의 응답은 권한이 되지 않는다', async () => {
    storeTokens({ sub: '1', sid: 'a' })
    const oldKey = readAuthSession()!.key
    reply = () => {
      storeTokens({ sub: '2', sid: 'b', role: 'STUDENT_WORKER' }) // 응답이 오기 전에 계정이 바뀐다
      return me(1)
    }

    await expect(fetchMe(oldKey)).rejects.toMatchObject({ code: 'CLIENT_AUTH_CHANGED' })

    expect(client.getQueryData(scanMeQueryOptions(oldKey).queryKey)).toBeUndefined()
    expect(client.getQueryData(scanMeQueryOptions(readAuthSession()!.key).queryKey)).toBeUndefined()
    expect(() => assertCanChangeScan(client)).toThrow()
  })

  it('다른 사용자의 응답은 받아들이지 않는다', async () => {
    storeTokens({ sub: '1' })
    reply = () => me(2)

    await expect(fetchMe(readAuthSession()!.key)).rejects.toMatchObject({ code: 'CLIENT_AUTH_CHANGED' })
  })

  it('같은 세션의 응답은 그 세션 캐시에만 담고 공통 캐시는 바꾸지 않는다', async () => {
    storeTokens({ sub: '1' })
    reply = () => me(1)

    await fetchMe(readAuthSession()!.key)

    expect(() => assertCanChangeScan(client)).not.toThrow()
    expect(client.getQueryData(['auth', 'me'])).toBeUndefined()
    expect(sent('GET', ME)).toBe(1)
  })

  it('조회 중 401로 재발급돼도 같은 세션이면 성공한다', async () => {
    storeTokens({ sub: '1', sid: 'a' })
    const key = readAuthSession()!.key
    reply = ({ url }) => {
      if (url === REFRESH) {
        return ok({ accessToken: fakeAccessToken({ sub: '1', sid: 'a' }, 5), refreshToken: 'next', tokenType: 'Bearer', expiresIn: 1 })
      }
      return sent('GET', ME) === 1 ? fail(401, 'COMMON_004') : me(1)
    }

    await expect(fetchMe(key)).resolves.toMatchObject({ id: 1 })
    expect(sent('GET', ME)).toBe(2)
    expect(readAuthSession()!.key).toBe(key)
  })
})
