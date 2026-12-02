import { AxiosError } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, getTokens, saveTokens } from '@/auth/tokenStore'
import { memoryStorage } from '@/test/memoryStorage'
import { fakeAccessToken } from '@/test/scanAuth'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { ApiError } from './ApiError'
import { apiClient, request, setAuthExpiredHandler } from './client'

const originalAdapter = apiClient.defaults.adapter
let expired: ReturnType<typeof vi.fn<() => void>>

function use(handler: (req: RecordedRequest) => FakeReply | Error) {
  const fake = fakeAdapter(handler)
  apiClient.defaults.adapter = fake.adapter
  return fake.requests
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  clearTokens()
  expired = vi.fn<() => void>()
  setAuthExpiredHandler(expired)
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  clearTokens()
  vi.unstubAllGlobals()
})

describe('HTTP 요청', () => {
  it('성공 응답의 봉투를 벗긴 data를 돌려준다', async () => {
    use(() => ok({ id: 1 }))
    await expect(request({ method: 'GET', url: '/api/x' })).resolves.toEqual({ id: 1 })
  })

  it('Backend 오류 응답은 상태 코드와 에러 코드를 가진 ApiError다', async () => {
    use(() => ({ status: 409, data: { code: 'USER_001', message: '이미 가입된 이메일입니다.', errors: [{ field: 'email', reason: 'dup' }] } }))
    const error = await request({ method: 'POST', url: '/api/auth/signup' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, code: 'USER_001', errors: [{ field: 'email', reason: 'dup' }] })
  })

  it('네트워크 오류처럼 응답 본문이 없으면 ApiError가 아니다', async () => {
    use(() => new Error('down'))
    const error = await request({ method: 'GET', url: '/api/x' }).catch((e: unknown) => e)
    expect(error).not.toBeInstanceOf(ApiError)
  })

  it('배열 쿼리는 status=A&status=B 로 보낸다', async () => {
    const requests = use(() => ok([]))
    await request({ method: 'GET', url: '/api/scan-sessions', params: { status: ['IN_PROGRESS', 'REVIEW'], size: 100 } })
    expect(requests[0].query).toBe('?status=IN_PROGRESS&status=REVIEW&size=100')
  })
})

describe('인증 토큰', () => {
  it('토큰이 있으면 보호된 요청에 Bearer 헤더를 붙이고, 공개 요청에는 붙이지 않는다', async () => {
    saveTokens({ accessToken: 'A1', refreshToken: 'R1' }, false)
    const requests = use(() => ok(null))
    await request({ method: 'GET', url: '/api/users/me' })
    await request({ method: 'POST', url: '/api/auth/login', data: {} })
    expect(requests[0].authorization).toBe('Bearer A1')
    expect(requests[1].authorization).toBeUndefined()
  })

  it('401이면 한 번만 재발급하고 원래 요청들을 새 토큰으로 다시 보낸다', async () => {
    saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, true)
    const requests = use((req) => {
      if (req.url === '/api/auth/refresh') return ok({ accessToken: 'NEW', refreshToken: 'R2', tokenType: 'Bearer', expiresIn: 1800 })
      return req.authorization === 'Bearer NEW' ? ok(req.url) : fail(401, 'COMMON_004')
    })
    const results = await Promise.all([
      request({ method: 'GET', url: '/api/a' }),
      request({ method: 'GET', url: '/api/b' }),
    ])
    expect(results).toEqual(['/api/a', '/api/b'])
    expect(requests.filter((r) => r.url === '/api/auth/refresh')).toHaveLength(1)
    expect(requests.find((r) => r.url === '/api/auth/refresh')?.data).toEqual({ refreshToken: 'R1' })
    expect(getTokens()).toEqual({ accessToken: 'NEW', refreshToken: 'R2' })
    // 로그인 유지였으면 재발급한 토큰도 localStorage에 남는다
    expect(localStorage.getItem('libsync:auth')).toContain('NEW')
    expect(expired).not.toHaveBeenCalled()
  })

  it('재발급에 실패하면 토큰을 지우고 로그인 만료 처리를 하며 원래 오류를 던진다', async () => {
    saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, false)
    use((req) => (req.url === '/api/auth/refresh' ? fail(401, 'AUTH_002') : fail(401, 'COMMON_004')))
    const error = await request({ method: 'GET', url: '/api/a' }).catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 401, code: 'COMMON_004' })
    expect(getTokens()).toBeNull()
    expect(expired).toHaveBeenCalledTimes(1)
  })

  it('재발급이 일시적으로 실패하면(네트워크·서버 오류) 토큰을 지우지 않고 그 오류를 던진다', async () => {
    saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, true)
    for (const reply of [new Error('down'), fail(503, 'COMMON_000')]) {
      use((req) => (req.url === '/api/auth/refresh' ? reply : fail(401, 'COMMON_004')))
      const error = await request({ method: 'GET', url: '/api/a' }).catch((e: unknown) => e)
      expect(error).not.toMatchObject({ code: 'COMMON_004' })
      expect(getTokens()).toEqual({ accessToken: 'OLD', refreshToken: 'R1' })
    }
    expect(expired).not.toHaveBeenCalled()
  })

  it('재발급하는 사이 다시 로그인하면 늦게 온 이전 세션의 결과가 새 토큰을 덮어쓰거나 지우지 않는다', async () => {
    for (const reply of [ok({ accessToken: 'OLD2', refreshToken: 'R2', tokenType: 'Bearer', expiresIn: 1 }), fail(401, 'AUTH_002')]) {
      saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, true)
      use((req) => {
        if (req.url !== '/api/auth/refresh') return fail(401, 'COMMON_004')
        saveTokens({ accessToken: 'NEW', refreshToken: 'N1' }, false) // 응답이 오기 전 다른 계정으로 로그인
        return reply
      })
      await expect(request({ method: 'GET', url: '/api/a' })).rejects.toMatchObject({ code: 'COMMON_004' })
      expect(getTokens()).toEqual({ accessToken: 'NEW', refreshToken: 'N1' })
    }
    expect(expired).not.toHaveBeenCalled()
  })

  it('새 세션의 401은 이전 세션의 재발급을 기다리지 않고 자기 Refresh Token으로 재발급한다', async () => {
    saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, false)
    let releaseOld: () => void = () => {}
    const oldReply = new Promise<void>((resolve) => (releaseOld = resolve))
    const requests: RecordedRequest[] = []
    apiClient.defaults.adapter = async (config) => {
      const body = typeof config.data === 'string' ? (JSON.parse(config.data) as { refreshToken?: string }) : {}
      requests.push({ method: '', url: config.url ?? '', params: undefined, data: body, authorization: config.headers.get('Authorization')?.toString(), query: '' })
      if (config.url === '/api/auth/refresh') {
        if (body.refreshToken === 'R1') await oldReply
        const next = body.refreshToken === 'R1' ? 'OLD2' : 'NEW2'
        return { data: { success: true, data: { accessToken: next, refreshToken: `${next}-R` } }, status: 200, statusText: '', headers: {}, config }
      }
      const auth = config.headers.get('Authorization')?.toString()
      if (auth === 'Bearer NEW2') return { data: { success: true, data: 'ok' }, status: 200, statusText: '', headers: {}, config }
      throw new AxiosError('fail', 'ERR_BAD_RESPONSE', config, undefined, { data: { code: 'COMMON_004', message: 'x' }, status: 401, statusText: '', headers: {}, config })
    }
    const oldRequest = request({ method: 'GET', url: '/api/a' }).catch((e: unknown) => e)
    await vi.waitFor(() => expect(requests.some((r) => r.url === '/api/auth/refresh')).toBe(true))

    clearTokens() // 로그아웃 후 다른 계정으로 로그인
    saveTokens({ accessToken: 'NEW', refreshToken: 'N1' }, false)
    await expect(request({ method: 'GET', url: '/api/b' })).resolves.toBe('ok')

    releaseOld()
    expect(await oldRequest).toMatchObject({ code: 'COMMON_004' })
    expect(getTokens()).toEqual({ accessToken: 'NEW2', refreshToken: 'NEW2-R' })
    expect(expired).not.toHaveBeenCalled()
  })

  it('로그인 실패(공개 요청의 401)는 재발급하지 않는다', async () => {
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, false)
    const requests = use(() => fail(401, 'AUTH_001'))
    const error = await request({ method: 'POST', url: '/api/auth/login', data: {} }).catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'AUTH_001' })
    expect(requests).toHaveLength(1)
    expect(expired).not.toHaveBeenCalled()
  })

  it('다시 보낸 요청도 401이면 더 재발급하지 않는다', async () => {
    saveTokens({ accessToken: 'OLD', refreshToken: 'R1' }, false)
    const requests = use((req) =>
      req.url === '/api/auth/refresh' ? ok({ accessToken: 'NEW', refreshToken: 'R2', tokenType: 'Bearer', expiresIn: 1 }) : fail(401, 'COMMON_004'),
    )
    await expect(request({ method: 'GET', url: '/api/a' })).rejects.toMatchObject({ status: 401 })
    expect(requests.filter((r) => r.url === '/api/auth/refresh')).toHaveLength(1)
    expect(requests.filter((r) => r.url === '/api/a')).toHaveLength(2)
  })
})

describe('다른 로그인의 요청 재전송 차단', () => {
  const A = (issued = 0) => fakeAccessToken({ sub: '1', sid: 'sA' }, issued)
  const B = (issued = 0) => fakeAccessToken({ sub: '2', sid: 'sB' }, issued)

  it('요청을 보낸 뒤 다른 계정으로 로그인하면 401을 받아도 새 계정의 토큰으로 재발급·재전송하지 않는다', async () => {
    saveTokens({ accessToken: A(), refreshToken: 'RA' }, true)
    const requests = use(() => {
      // A의 요청이 응답을 기다리는 사이 B가 로그인했다.
      saveTokens({ accessToken: B(), refreshToken: 'RB' }, false)
      return fail(401, 'COMMON_004')
    })
    await expect(request({ method: 'DELETE', url: '/api/scan-sessions/3' })).rejects.toMatchObject({ status: 401 })
    expect(requests.map((r) => r.url)).toEqual(['/api/scan-sessions/3'])
    expect(getTokens()).toEqual({ accessToken: B(), refreshToken: 'RB' })
    expect(expired).not.toHaveBeenCalled()
  })

  it('로그아웃한 뒤의 401은 다시 보내지 않는다', async () => {
    saveTokens({ accessToken: A(), refreshToken: 'RA' }, true)
    const requests = use(() => {
      clearTokens()
      return fail(401, 'COMMON_004')
    })
    await expect(request({ method: 'POST', url: '/api/scan-sessions', data: {} })).rejects.toMatchObject({ status: 401 })
    expect(requests).toHaveLength(1)
  })

  it('같은 로그인의 Access Token 갱신은 새 로그인으로 보지 않고 한 번 다시 보낸다', async () => {
    saveTokens({ accessToken: A(1), refreshToken: 'RA' }, true)
    const requests = use((req) => {
      if (req.url === '/api/auth/refresh') return ok({ accessToken: A(2), refreshToken: 'RA2', tokenType: 'Bearer', expiresIn: 1800 })
      return req.authorization === `Bearer ${A(2)}` ? ok('done') : fail(401, 'COMMON_004')
    })
    await expect(request({ method: 'POST', url: '/api/scan-sessions', data: {} })).resolves.toBe('done')
    expect(requests.map((r) => r.url)).toEqual(['/api/scan-sessions', '/api/auth/refresh', '/api/scan-sessions'])
    expect(getTokens()).toEqual({ accessToken: A(2), refreshToken: 'RA2' })
  })

  it('다른 요청이 먼저 토큰을 갱신해 둔 같은 로그인의 늦은 401도 정상적으로 이어서 처리한다', async () => {
    saveTokens({ accessToken: A(1), refreshToken: 'RA' }, true)
    const requests = use((req) => {
      if (req.url === '/api/auth/refresh') return ok({ accessToken: A(3), refreshToken: 'RA3', tokenType: 'Bearer', expiresIn: 1800 })
      if (req.authorization === `Bearer ${A(3)}`) return ok('done')
      // 응답을 기다리는 사이 같은 로그인의 토큰이 갱신됐다.
      saveTokens({ accessToken: A(2), refreshToken: 'RA2' }, true)
      return fail(401, 'COMMON_004')
    })
    await expect(request({ method: 'GET', url: '/api/x' })).resolves.toBe('done')
    expect(requests.some((r) => r.url === '/api/auth/refresh')).toBe(true)
  })

  it('사용자 정보를 읽을 수 없는 토큰은 기존처럼 갱신해 다시 보낸다', async () => {
    saveTokens({ accessToken: 'OPAQUE1', refreshToken: 'R1' }, true)
    use((req) => {
      if (req.url === '/api/auth/refresh') return ok({ accessToken: 'OPAQUE2', refreshToken: 'R2', tokenType: 'Bearer', expiresIn: 1 })
      return req.authorization === 'Bearer OPAQUE2' ? ok('done') : fail(401, 'COMMON_004')
    })
    await expect(request({ method: 'GET', url: '/api/x' })).resolves.toBe('done')
  })
})
