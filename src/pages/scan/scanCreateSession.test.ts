import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { readAuthSession, scanMeQueryOptions } from '@/hooks/scan/authSession'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { createScanSessionMutationOptions } from '@/hooks/scan/useCreateScanSession'
import { getScanPermission } from '@/hooks/scan/useScanPermission'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { fakeAccessToken, signIn, storeTokens } from '@/test/scanAuth'
import type { UserRole } from '@/types/auth'
import { nextVerifiedSession, showsCreateForm, submitFromForm } from './scanCreateForm'

// 회차 생성 화면의 권한 기록, 제출, 결과 콜백. 실제 QueryObserver·MutationObserver 위에서 화면이 쓰는 함수로 확인한다.
// React를 그리지 않으므로, 토큰을 바꾼 직후의 제출·응답은 화면을 다시 그리기 전의 것과 같다.

const CREATE = '/api/scan-sessions'
const ME = '/api/users/me'
const CREATED = { id: 9, status: 'IN_PROGRESS' }
const BODY = { sessionName: 'A가 입력한 회차', zone: 'A' }

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let meReply: UserRole | 'error'
let createReply: () => FakeReply | Error
let releaseCreate: () => void
/** adapter가 받은 생성 요청의 본문과 형식(실제로 전송할 모양) */
let sentBodies: [data: unknown, contentType: unknown][]
let unsubscribers: (() => void)[]

const creates = () => requests.filter((r) => r.method === 'POST' && r.url === CREATE)
const posts = () => creates().length
const formSessionNow = () => readAuthSession()?.key ?? null
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  const defaults = appQueryClient.getDefaultOptions()
  client = new QueryClient({ defaultOptions: { ...defaults, queries: { ...defaults.queries, retry: false } } })
  signIn(client)
  meReply = 'LIBRARIAN'
  createReply = () => ok(CREATED)
  releaseCreate = () => {}
  sentBodies = []
  unsubscribers = []
  const fake = fakeAdapter(({ method, url }) => {
    if (url === ME) return meReply === 'error' ? fail(500, 'COMMON_999') : ok({ id: 1, role: meReply })
    if (method === 'POST' && url === CREATE) return createReply()
    return ok([])
  })
  requests = fake.requests
  // 생성 요청의 응답은 풀어 줄 때까지 붙잡는다.
  apiClient.defaults.adapter = (async (config) => {
    if (config.method === 'post' && config.url === CREATE) {
      sentBodies.push([config.data, config.headers.get('Content-Type')])
      await new Promise<void>((resolve) => (releaseCreate = resolve))
    }
    return (fake.adapter as AxiosAdapter)(config)
  }) as AxiosAdapter
})

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

/** 생성 화면의 권한 확인. 조회할 때마다 화면처럼 기록을 갱신하고 폼을 보여 주는지 판단한다. */
function createScreen() {
  const session = readAuthSession()!.key
  const observer = new QueryObserver(client, { ...scanMeQueryOptions(session), refetchOnMount: false })
  unsubscribers.push(observer.subscribe(() => {}))
  let verified: string | null = null
  const render = () => {
    const permission = getScanPermission(observer.getCurrentResult())
    verified = nextVerifiedSession(permission, session, verified)
    return [permission, showsCreateForm(permission, session, verified)]
  }
  return {
    render,
    async check(reply: UserRole | 'error') {
      meReply = reply
      await observer.refetch()
      return render()
    },
  }
}

describe('권한을 다시 확인할 때의 생성 폼', () => {
  it('사서가 아니라고 확인된 뒤에는 확인에 실패해도 폼이 다시 나타나지 않고, 사서로 확인되면 돌아온다', async () => {
    const screen = createScreen()
    expect(screen.render()).toEqual(['allowed', true])

    await expect(screen.check('STUDENT_WORKER')).resolves.toEqual(['denied', false])
    await expect(screen.check('error')).resolves.toEqual(['failed', false])
    await expect(screen.check('error')).resolves.toEqual(['failed', false])

    await expect(screen.check('LIBRARIAN')).resolves.toEqual(['allowed', true])
    await expect(screen.check('error')).resolves.toEqual(['failed', true])
  })

  it('거절 없이 확인에만 실패하면 폼을 유지한다', async () => {
    const screen = createScreen()
    screen.render()

    await expect(screen.check('error')).resolves.toEqual(['failed', true])
    await expect(screen.check('LIBRARIAN')).resolves.toEqual(['allowed', true])
  })
})

/** 폼의 로그인(formSession)에서의 제출. 화면과 같이 제품의 mutation과 제출 함수를 쓴다. */
function submit(formSession = formSessionNow()) {
  const screen = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() }
  const observer = new MutationObserver(client, createScanSessionMutationOptions(client, formSession))
  unsubscribers.push(observer.subscribe(() => {}))
  let done: Promise<unknown> = Promise.resolve()
  /** 화면이 제출 잠금을 걸고 mutation을 시작하는 자리 */
  const start = vi.fn()
  submitFromForm(formSession, screen, (callbacks) => {
    start()
    done = observer.mutate(BODY, callbacks).catch(() => {})
  })
  return {
    screen,
    observer,
    start,
    async respond() {
      releaseCreate()
      await done
      await settle()
    },
  }
}

const otherAccount = { sub: '2', sid: 'b' }

describe('화면을 다시 그리기 전의 제출', () => {
  it.each<[string, () => void]>([
    ['다른 계정(그 계정의 사서 확인 기록 있음)', () => signIn(client, otherAccount)],
    ['다른 계정(확인 기록 없음)', () => storeTokens(otherAccount)],
    ['로그아웃', () => clearTokens()],
    ['같은 계정의 새 로그인', () => signIn(client, { sid: 's2' })],
    ['역할이 바뀐 토큰', () => signIn(client, { role: 'STUDENT_WORKER' })],
  ])('%s: mutation을 시작하지 않고 POST를 보내지 않는다', async (_change, change) => {
    const screen = createScreen()
    screen.render()
    const formSession = formSessionNow()

    change()
    const request = submit(formSession)
    await settle()

    expect(request.start).not.toHaveBeenCalled() // 제출 잠금도 걸리지 않는다.
    expect(request.observer.getCurrentResult().status).toBe('idle')
    expect(client.getMutationCache().getAll()).toEqual([])
    expect(posts()).toBe(0)
    for (const callback of Object.values(request.screen)) expect(callback).not.toHaveBeenCalled()
  })

  it.each<[string, () => void]>([
    ['다른 계정', () => signIn(client, otherAccount)],
    ['로그아웃', () => clearTokens()],
  ])('제출한 직후 전송 전에 %s(으)로 바뀌면 보내지 않는다', async (_change, change) => {
    const request = submit()
    change() // mutation은 시작했지만 아직 실행되기 전이다.
    await settle()
    await request.respond()

    expect(request.start).toHaveBeenCalledTimes(1)
    expect(posts()).toBe(0)
    expect(request.observer.getCurrentResult().error).toMatchObject({ status: 0, code: 'CLIENT_PERMISSION_UNVERIFIED' })
    expect(request.screen.onError).not.toHaveBeenCalled()
    expect(request.screen.onSettled).toHaveBeenCalledTimes(1) // 제출 잠금은 푼다.
  })

  it.each<[string, () => void]>([
    ['다른 계정', () => signIn(client, otherAccount)],
    ['로그아웃', () => clearTokens()],
  ])('권한 확인 뒤 인증 헤더를 붙이기 전에 %s(으)로 바뀌면 전송 직전에 막는다', async (_change, change) => {
    // 나중에 등록한 요청 interceptor가 먼저 실행돼, 공통 interceptor가 토큰을 읽기 전에 로그인이 바뀐다.
    let changed = 0
    const id = apiClient.interceptors.request.use((config) => {
      if (config.method === 'post') {
        changed += 1
        change()
      }
      return config
    })
    try {
      const request = submit()
      await settle()
      await request.respond()

      expect(changed).toBe(1)
      expect(posts()).toBe(0)
      expect(request.observer.getCurrentResult().error).toMatchObject({ status: 0, code: 'CLIENT_PERMISSION_UNVERIFIED' })
      expect(request.screen.onError).not.toHaveBeenCalled()
      expect(request.screen.onSettled).toHaveBeenCalledTimes(1)
    } finally {
      apiClient.interceptors.request.eject(id)
    }
  })

  /** 공통 interceptor가 인증 헤더를 붙인 뒤, 전송하기 전에 change를 실행한다. */
  function afterAuthHeader(change: (config: InternalAxiosRequestConfig) => void) {
    const { transitional } = apiClient.defaults
    // 기본 설정은 나중에 등록한 요청 interceptor를 먼저 실행한다. 등록한 순서로 바꿔 공통 interceptor 뒤에 둔다.
    apiClient.defaults.transitional = { ...transitional, legacyInterceptorReqResOrdering: false }
    /** change를 실행할 때 요청에 붙어 있던 인증 헤더 */
    const headers: unknown[] = []
    const id = apiClient.interceptors.request.use((config) => {
      if (config.method === 'post') {
        headers.push(config.headers.get('Authorization'))
        change(config)
      }
      return config
    })
    const eject = () => {
      apiClient.interceptors.request.eject(id)
      apiClient.defaults.transitional = transitional
    }
    return { headers, eject }
  }

  it.each<[string, (config: InternalAxiosRequestConfig) => void]>([
    ['헤더는 폼의 계정, 지금은 다른 계정', () => signIn(client, otherAccount)],
    ['헤더는 폼의 계정, 지금은 같은 계정의 새 로그인', () => signIn(client, { sid: 's2' })],
    ['헤더는 폼의 계정, 지금은 로그인 없음', () => clearTokens()],
    [
      '헤더는 다른 계정, 지금은 폼의 계정',
      (config) => config.headers.set('Authorization', `Bearer ${fakeAccessToken(otherAccount)}`),
    ],
  ])('%s이면 전송 직전에 막는다', async (_label, change) => {
    const hook = afterAuthHeader(change)
    try {
      const request = submit()
      await settle()
      await request.respond()

      expect(hook.headers).toEqual([`Bearer ${fakeAccessToken()}`]) // 폼의 헤더를 붙인 뒤에 바꿨다.
      expect(posts()).toBe(0)
      expect(request.observer.getCurrentResult().error).toMatchObject({ status: 0, code: 'CLIENT_PERMISSION_UNVERIFIED' })
      expect(request.screen.onSuccess).not.toHaveBeenCalled()
      expect(request.screen.onSettled).toHaveBeenCalledTimes(1) // 제출 잠금은 푼다.
    } finally {
      hook.eject()
    }
  })

  it.each<[string, () => void]>([
    ['그대로이면', () => {}],
    ['같은 로그인의 토큰으로 재발급되면', () => storeTokens({}, 100)],
  ])('헤더를 붙인 뒤의 로그인이 %s 그 헤더로 한 번 보낸다', async (_label, change) => {
    const hook = afterAuthHeader(change)
    try {
      const request = submit()
      await settle()
      await request.respond()

      expect(hook.headers).toEqual([`Bearer ${fakeAccessToken()}`])
      expect(creates().map((r) => [r.data, r.authorization])).toEqual([[BODY, `Bearer ${fakeAccessToken()}`]])
      expect(sentBodies).toEqual([[JSON.stringify(BODY), 'application/json']])
      expect(request.screen.onSuccess).toHaveBeenCalledTimes(1)
      expect(request.screen.onSettled).toHaveBeenCalledTimes(1)
    } finally {
      hook.eject()
    }
  })

  it.each<[string, 'before' | 'after']>([
    ['제출 전에', 'before'],
    ['제출 직후 전송 전에', 'after'],
  ])('%s 같은 로그인의 토큰을 재발급하면 새 토큰으로 한 번 보낸다', async (_label, when) => {
    const formSession = formSessionNow()
    const reissue = () => storeTokens({}, 100)
    if (when === 'before') reissue()
    const request = submit(formSession)
    if (when === 'after') reissue()
    await settle()
    await request.respond()

    expect(creates().map((r) => [r.data, r.authorization])).toEqual([[BODY, `Bearer ${fakeAccessToken({}, 100)}`]])
    expect(request.screen.onSuccess).toHaveBeenCalledTimes(1)
  })

  it('로그인이 그대로면 폼의 입력을 그 로그인으로 보낸다', async () => {
    const request = submit()
    await settle()
    await request.respond()

    expect(creates().map((r) => [r.data, r.authorization])).toEqual([[BODY, `Bearer ${fakeAccessToken()}`]])
    // 전송 직전의 확인을 넣어도 본문은 공통 설정대로 JSON으로 보낸다.
    expect(sentBodies).toEqual([[JSON.stringify(BODY), 'application/json']])
    expect(request.screen.onSuccess).toHaveBeenCalledTimes(1)
  })
})

const REPLIES: [string, () => FakeReply | Error, 'onSuccess' | 'onError'][] = [
  ['성공', () => ok(CREATED), 'onSuccess'],
  ['거절(409)', () => fail(409, 'SCAN_002'), 'onError'],
  ['결과 미확인', () => new Error('Network Error'), 'onError'],
]

describe('생성 결과의 화면 반영', () => {
  describe.each(REPLIES)('%s 응답', (_label, reply, callback) => {
    it.each<[string, () => void]>([
      ['다른 계정의 로그인', () => storeTokens({ sub: '2', sid: 'b' })],
      ['같은 계정의 새 로그인', () => storeTokens({ sid: 's2' })],
      ['역할이 바뀐 토큰', () => storeTokens({ role: 'STUDENT_WORKER' })],
      ['로그아웃', () => clearTokens()],
    ])('%s 뒤에는 화면을 바꾸지 않고 다시 보내지 않는다', async (_change, change) => {
      createReply = reply
      const screen = createScreen()
      screen.render()
      const request = submit()
      await settle()
      await expect(screen.check('error')).resolves.toEqual(['failed', true]) // 폼이 요청의 결과를 기다린다.

      change()
      await request.respond()

      expect(request.screen.onSuccess).not.toHaveBeenCalled()
      expect(request.screen.onError).not.toHaveBeenCalled()
      expect(request.screen.onSettled).toHaveBeenCalledTimes(1) // 제출 잠금은 푼다.
      expect(posts()).toBe(1)
    })

    it.each<[string, () => void]>([
      ['그대로인 로그인', () => {}],
      ['재발급한 토큰', () => storeTokens({}, 100)],
    ])('%s이면 권한 재확인에 실패해도 결과를 한 번 처리한다', async (_change, change) => {
      createReply = reply
      const screen = createScreen()
      screen.render()
      const request = submit()
      await settle()
      await screen.check('error')

      change()
      await request.respond()

      expect(request.screen[callback]).toHaveBeenCalledTimes(1)
      expect(request.screen[callback === 'onSuccess' ? 'onError' : 'onSuccess']).not.toHaveBeenCalled()
      expect(request.screen.onSettled).toHaveBeenCalledTimes(1)
      expect(posts()).toBe(1)
    })
  })

  it('요청 중 401로 같은 로그인의 토큰을 재발급해 다시 보낸 결과도 처리한다', async () => {
    const respond = apiClient.defaults.adapter as AxiosAdapter
    let refreshed = false
    apiClient.defaults.adapter = async (config) => {
      if (config.url !== '/api/auth/refresh') return respond(config)
      refreshed = true
      const tokens = { accessToken: fakeAccessToken({}, 100), refreshToken: 'refresh-new' }
      return { data: { success: true, data: tokens }, status: 200, statusText: '', headers: {}, config }
    }
    createReply = () => (refreshed ? ok(CREATED) : fail(401, 'COMMON_004'))
    const request = submit()
    await settle()

    releaseCreate() // 401 → 재발급 → 공통 클라이언트가 한 번 다시 보낸다.
    await settle()
    await request.respond()

    expect(refreshed).toBe(true)
    expect(request.screen.onSuccess).toHaveBeenCalledTimes(1)
    expect(request.screen.onError).not.toHaveBeenCalled()
  })

  it('화면 반영을 막아도 훅의 캐시 갱신은 그대로다', async () => {
    client.setQueryData(scanKeys.rooms(), [])
    const created = submit()
    await settle()
    storeTokens({ sub: '2', sid: 'b' })
    await created.respond()

    expect(client.getQueryData(scanKeys.session(CREATED.id))).toEqual(CREATED)
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(true)

    signIn(client) // 다음 제출은 권한을 확인한 로그인에서 한다.
    client.setQueryData(scanKeys.rooms(), [])
    createReply = () => new Error('Network Error')
    const unknown = submit()
    await settle()
    storeTokens({ sub: '3', sid: 'c' })
    await unknown.respond()

    expect(posts()).toBe(2)
    expect(unknown.screen.onError).not.toHaveBeenCalled()
    expect(client.getQueryState(scanKeys.rooms())?.isInvalidated).toBe(true)
  })

  it.each<[string, () => void]>([
    ['로그인 정보 없이', () => clearTokens()],
    ['로그인한 채', () => {}],
  ])('mock 모드는 %s 회차를 만든다', async (_label, prepare) => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
    prepare()
    const zone = getScanStore().getRooms().find((room) => !room.hasOpenSession)!.zone
    const screen = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() }
    const formSession = formSessionNow()
    const observer = new MutationObserver(client, createScanSessionMutationOptions(client, formSession))
    unsubscribers.push(observer.subscribe(() => {}))

    submitFromForm(formSession, screen, (callbacks) => {
      void observer.mutate({ sessionName: '점검', zone }, callbacks).catch(() => {})
    })
    await settle()

    expect(screen.onSuccess).toHaveBeenCalledTimes(1)
    expect(screen.onError).not.toHaveBeenCalled()
    expect(requests).toEqual([])
  })

  it('mock 모드도 제출한 직후 로그인이 바뀌면 회차를 만들지 않는다', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
    const rooms = () => getScanStore().getRooms()
    const zone = rooms().find((room) => !room.hasOpenSession)!.zone
    const formSession = formSessionNow()
    const observer = new MutationObserver(client, createScanSessionMutationOptions(client, formSession))
    unsubscribers.push(observer.subscribe(() => {}))

    const done = observer.mutate({ sessionName: '점검', zone }).catch(() => {})
    storeTokens(otherAccount)
    await done

    expect(rooms().find((room) => room.zone === zone)!.hasOpenSession).toBe(false)
    expect(observer.getCurrentResult().error).toMatchObject({ status: 0 })
  })

  it('http 모드에서 로그인 정보가 없는 폼은 제출을 시작하지 않는다', () => {
    clearTokens()
    const start = vi.fn()

    submitFromForm(null, { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() }, start)

    expect(start).not.toHaveBeenCalled()
  })
})
