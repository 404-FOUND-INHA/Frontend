import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, getTokens, saveTokens } from '@/auth/tokenStore'
import { memoryStorage } from '@/test/memoryStorage'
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
