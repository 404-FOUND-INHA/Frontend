import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import { authSessionOf } from '@/auth/sessionKey'
import { clearTokens, getTokens, saveTokens } from '@/auth/tokenStore'
import { env } from '@/config/env'
import type { TokenResponse } from '@/types/auth'
import type { ErrorResponse } from '@/types/scan/api'
import { ApiError } from './ApiError'

// 실제 Backend 호출(http 모드). 성공 응답의 봉투({ success, data })를 벗기고, 실패 응답은 Mock과 같은 ApiError로 바꾼다.
// 네트워크 오류·시간 초과처럼 응답 본문이 없는 실패는 ApiError가 아닌 원래 오류를 그대로 던진다.

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: env.apiTimeout,
  headers: { 'Content-Type': 'application/json' },
  // 배열 쿼리를 status=A&status=B 로 보낸다(Spring의 List 바인딩). 기본값 status[]=A 는 Backend가 읽지 못한다.
  paramsSerializer: { indexes: null },
})

/** 토큰 없이 호출하는 경로. 이 요청의 401은 재발급하지 않는다(로그인 실패, 만료된 Refresh Token). */
const PUBLIC_PATHS = ['/api/auth/login', '/api/auth/signup', '/api/auth/refresh', '/api/auth/zones']

const isPublic = (url: string | undefined) => PUBLIC_PATHS.some((path) => url?.startsWith(path))

apiClient.interceptors.request.use((config) => {
  const tokens = getTokens()
  if (tokens && !isPublic(config.url)) config.headers.set('Authorization', `Bearer ${tokens.accessToken}`)
  return config
})

interface ApiEnvelope<T> {
  success: boolean
  data: T
}

/** 인증이 끝났을 때(재발급 실패) 할 일. 기본은 로그인 화면으로 이동한다. 테스트에서 바꿀 수 있다. */
let onAuthExpired: () => void = () => {
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') window.location.assign('/login')
}

export function setAuthExpiredHandler(handler: () => void): void {
  onAuthExpired = handler
}

/**
 * 재발급 결과.
 * - ok: 새 토큰을 저장했다.
 * - invalid: Refresh Token이 거부됐다(만료·폐기). 다시 로그인해야 한다.
 * - transient: 네트워크 오류·시간 초과·서버 오류처럼 일시적인 실패. 토큰은 그대로 둔다.
 * - stale: 재발급하는 사이 로그아웃하거나 다른 계정으로 로그인했다. 지금 세션의 토큰은 건드리지 않는다.
 */
type RefreshResult = { kind: 'ok' } | { kind: 'invalid' } | { kind: 'transient'; error: unknown } | { kind: 'stale' }

/** Refresh Token 자체가 거부된 응답. 그 밖의 실패(응답 없음, 408·429·5xx)는 일시적인 실패로 본다. */
const isRefreshRejected = (error: unknown) =>
  error instanceof AxiosError && [400, 401, 403].includes(error.response?.status ?? 0)

async function refreshTokens(refreshToken: string): Promise<RefreshResult> {
  // 응답을 기다리는 사이 세션이 바뀌었으면 결과를 버린다(늦게 온 이전 세션의 응답이 새 세션 토큰을 덮어쓰거나 지우지 않게).
  const stale = () => getTokens()?.refreshToken !== refreshToken
  try {
    const res = await apiClient.post<ApiEnvelope<TokenResponse>>('/api/auth/refresh', { refreshToken })
    if (stale()) return { kind: 'stale' }
    saveTokens(res.data.data)
    return { kind: 'ok' }
  } catch (error) {
    if (stale()) return { kind: 'stale' }
    return isRefreshRejected(error) ? { kind: 'invalid' } : { kind: 'transient', error }
  }
}

// 같은 세션의 요청이 동시에 401을 받아도 재발급은 한 번만 한다(Refresh Token은 한 번 쓰면 다시 쓸 수 없다).
// 진행 중인 재발급은 Refresh Token별로 묶으므로, 로그아웃·재로그인 뒤 새 세션은 이전 세션의 재발급을 기다리지 않는다.
let refreshing: { refreshToken: string; promise: Promise<RefreshResult> } | null = null

function refreshOnce(refreshToken: string): Promise<RefreshResult> {
  if (refreshing?.refreshToken === refreshToken) return refreshing.promise
  const entry = { refreshToken, promise: refreshTokens(refreshToken) }
  refreshing = entry
  void entry.promise.finally(() => {
    if (refreshing === entry) refreshing = null
  })
  return entry.promise
}

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean }

/** 이 요청에 실제로 붙은 Access Token이 지금 저장된 Access Token과 다른 로그인의 것인가 */
function sentByOtherSession(config: InternalAxiosRequestConfig, currentAccessToken: string): boolean {
  const header = config.headers.get('Authorization')
  const sentToken = typeof header === 'string' ? header.replace(/^Bearer /, '') : ''
  if (!sentToken) return false
  const sent = authSessionOf(sentToken)
  const current = authSessionOf(currentAccessToken)
  return sent.userId !== null && current.userId !== null && sent.key !== current.key
}

apiClient.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as RetriableConfig | undefined
  if (error.response?.status !== 401 || !config || config._retried || isPublic(config.url)) throw error

  const tokens = getTokens()
  if (!tokens) {
    onAuthExpired()
    throw error
  }
  // 요청을 보낸 로그인과 지금 로그인이 다르면(계정 전환) 지금 로그인의 토큰으로 다시 보내지 않는다.
  // 토큰 재발급은 같은 로그인이라 key가 같다. 토큰의 사용자 정보를 읽을 수 없으면 비교하지 않는다.
  if (sentByOtherSession(config, tokens.accessToken)) throw error
  const result = await refreshOnce(tokens.refreshToken)
  switch (result.kind) {
    case 'ok':
      config._retried = true
      return apiClient.request(config)
    case 'invalid':
      clearTokens()
      onAuthExpired()
      throw error
    case 'transient':
      throw result.error
    case 'stale':
      throw error
  }
})

function isErrorBody(data: unknown): data is ErrorResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    typeof (data as ErrorResponse).code === 'string' &&
    typeof (data as ErrorResponse).message === 'string'
  )
}

/** Backend 오류 응답이면 ApiError로 바꾸고, 아니면(네트워크 오류 등) 그대로 둔다. */
export function toApiError(error: unknown): unknown {
  if (error instanceof AxiosError && error.response && isErrorBody(error.response.data)) {
    const body = error.response.data
    return new ApiError(error.response.status, {
      code: body.code,
      message: body.message,
      errors: Array.isArray(body.errors) ? body.errors : [],
    })
  }
  return error
}

/** 요청을 보내고 봉투를 벗긴 data를 돌려준다. */
export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  try {
    const res = await apiClient.request<ApiEnvelope<T>>(config)
    return res.data.data
  } catch (error) {
    throw toApiError(error)
  }
}
