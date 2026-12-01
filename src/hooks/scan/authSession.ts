import { useSyncExternalStore } from 'react'
import { queryOptions } from '@tanstack/react-query'
import { ApiError } from '@/api/ApiError'
import { getTokens } from '@/auth/tokenStore'
import { apiMode } from '@/config/env'
import { meQueryOptions } from '@/hooks/auth/useMe'
import type { UserResponse } from '@/types/auth'

// 지금 저장된 토큰이 가리키는 인증 세션. 다른 탭에서 로그인·로그아웃해도 공통 ['auth','me'] 캐시는 그대로라,
// 장서점검의 사서 기능은 세션별로 확인한 사용자 정보만 쓴다. 토큰 보관과 재발급은 공통 모듈이 맡고 여기서는 읽기만 한다.

export interface AuthSession {
  /** 같은 로그인이면 토큰을 재발급해도 같고, 계정·로그인·역할이 바뀌면 달라진다. */
  key: string
  /** Access Token의 사용자 ID. 읽을 수 없는 토큰이면 null */
  userId: string | null
}

function readClaims(token: string): { sub?: unknown; sid?: unknown; role?: unknown } | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const value: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof value === 'object' && value !== null ? value : null
  } catch {
    return null
  }
}

/** 토큰 원문을 조회 키에 남기지 않기 위한 짧은 지문(djb2). 구분용이며 보안 기능이 아니다. */
function fingerprint(text: string): string {
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  return `token:${hash >>> 0}`
}

/** Access Token이 가리키는 인증 세션. 서명은 확인하지 않는다(인증·인가는 Backend가 한다). */
function authSessionOf(token: string): AuthSession {
  const claims = readClaims(token)
  if (!claims || typeof claims.sub !== 'string') return { key: fingerprint(token), userId: null }
  return { key: JSON.stringify([claims.sub, claims.sid ?? null, claims.role ?? null]), userId: claims.sub }
}

/** 저장된 토큰의 인증 세션. 로그인 정보가 없으면 null */
export function readAuthSession(): AuthSession | null {
  const token = getTokens()?.accessToken
  return token ? authSessionOf(token) : null
}

const sessionKey = () => readAuthSession()?.key ?? null

// tokenStore의 저장 키와 확인 순서. tokenStore는 메모리 값을 빼고 읽는 함수를 내보내지 않아 여기서 읽기만 한다.
const STORED_TOKEN_KEY = 'libsync:auth'
const tokenStorages = [() => localStorage, () => sessionStorage]

function storedAccessToken(raw: string | null): string | null {
  try {
    const value = JSON.parse(raw ?? 'null') as { accessToken?: unknown; refreshToken?: unknown } | null
    return typeof value?.accessToken === 'string' && typeof value.refreshToken === 'string' ? value.accessToken : null
  } catch {
    return null // 깨진 값은 tokenStore처럼 없는 것으로 본다
  }
}

/**
 * 브라우저 저장소에 있는 토큰의 로그인 key. 저장에 실패해 메모리에만 남은 토큰은 보지 않는다.
 * 저장된 토큰이 없거나 저장소를 읽지 못하면 확인할 수 없으므로 null
 */
export function readStoredSessionKey(): string | null {
  try {
    for (const storage of tokenStorages) {
      const token = storedAccessToken(storage().getItem(STORED_TOKEN_KEY))
      if (token) return authSessionOf(token).key
    }
  } catch {
    return null
  }
  return null
}

/** Authorization 헤더를 붙여 보내는 요청의 인증 세션 key. 헤더가 없으면 null */
export function sessionKeyOfHeader(authorization: string | undefined): string | null {
  const token = authorization?.replace(/^Bearer /, '')
  return token ? authSessionOf(token).key : null
}

/**
 * actual(기본: 지금 저장된 토큰의 세션)이 의도한 로그인(expected)인가. 토큰 재발급은 같은 로그인이다.
 * http 모드에서 로그인 정보가 없는 것은 어느 로그인도 아니다. mock 모드는 로그인 없이 쓸 수 있다.
 */
export function isSameAuthSession(expected: string | null, actual: string | null = sessionKey()): boolean {
  return actual === expected && (actual !== null || apiMode() !== 'http')
}

// 다른 탭에서 저장한 토큰은 storage 이벤트로 알 수 있다. 같은 탭의 변화는 다시 렌더링할 때 읽는다.
export function subscribeAuthSession(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}

export function useAuthSessionKey(): string | null {
  return useSyncExternalStore(subscribeAuthSession, sessionKey, sessionKey)
}

/**
 * 이 인증 세션의 사용자 정보. 공통 meQueryOptions의 조회를 그대로 쓰되 세션마다 다른 캐시에 담는다.
 * 요청하는 동안 세션이 바뀌었거나 다른 사용자의 응답이면 실패로 처리해 이전 권한이 남지 않게 한다.
 */
export function scanMeQueryOptions(key: string | null) {
  const { queryKey, queryFn } = meQueryOptions()
  return queryOptions({
    queryKey: [...queryKey, key] as const,
    queryFn: async (): Promise<UserResponse> => {
      const me = await (queryFn as () => Promise<UserResponse>)()
      const now = readAuthSession()
      if (now?.key !== key || (now.userId !== null && String(me.id) !== now.userId)) {
        throw new ApiError(0, { code: 'CLIENT_AUTH_CHANGED', message: '로그인 정보가 바뀌었습니다.', errors: [] })
      }
      return me
    },
  })
}
