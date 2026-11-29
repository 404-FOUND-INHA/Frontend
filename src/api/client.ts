import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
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

// 동시에 여러 요청이 401을 받아도 재발급은 한 번만 한다(Refresh Token은 한 번 쓰면 다시 쓸 수 없다).
let refreshing: Promise<boolean> | null = null

async function refreshTokens(): Promise<boolean> {
  const tokens = getTokens()
  if (!tokens) return false
  try {
    const res = await apiClient.post<ApiEnvelope<TokenResponse>>('/api/auth/refresh', {
      refreshToken: tokens.refreshToken,
    })
    saveTokens(res.data.data)
    return true
  } catch {
    return false
  }
}

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean }

apiClient.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as RetriableConfig | undefined
  if (error.response?.status !== 401 || !config || config._retried || isPublic(config.url)) throw error

  refreshing ??= refreshTokens().finally(() => {
    refreshing = null
  })
  if (!(await refreshing)) {
    clearTokens()
    onAuthExpired()
    throw error
  }
  config._retried = true
  return apiClient.request(config)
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
