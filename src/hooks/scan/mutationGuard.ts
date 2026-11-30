import { onlineManager, type QueryClient } from '@tanstack/react-query'
import { ApiError, isApiError } from '@/api/ApiError'
import { apiMode } from '@/config/env'
import { isSameAuthSession, readAuthSession, scanMeQueryOptions } from './authSession'

// 데이터를 바꾸는 장서점검 요청(생성·삭제)을 보내기 직전의 확인. mock 모드는 확인하지 않는다.

export const OFFLINE_CODE = 'CLIENT_OFFLINE'
export const PERMISSION_UNVERIFIED_CODE = 'CLIENT_PERMISSION_UNVERIFIED'

const BLOCKED_TEXT: Record<string, string> = {
  [OFFLINE_CODE]: '네트워크에 연결되어 있지 않아 요청을 보내지 않았습니다. 연결을 확인한 뒤 다시 시도해 주세요.',
  [PERMISSION_UNVERIFIED_CODE]: '사용자 권한을 확인하지 못해 요청을 보내지 않았습니다. 권한을 확인한 뒤 다시 시도해 주세요.',
}

/**
 * 데이터를 바꾸는 mutation의 연결 정책. http 모드의 'always'는 오프라인에서도 보관하지 않고 바로 실행해
 * assertCanChangeScan에서 실패시킨다. 보관된 요청은 화면을 벗어난 뒤에도 연결이 돌아오면 전송되기 때문이다.
 * Mock은 기존 동작을 유지한다.
 */
export function changeNetworkMode(): 'always' | 'online' {
  return apiMode() === 'http' ? 'always' : 'online'
}

const blocked = (code: string) => new ApiError(0, { code, message: BLOCKED_TEXT[code], errors: [] })

/**
 * 요청을 보낼 수 없으면 보내기 전에 실패시킨다(status 0: 처리되지 않은 것이 분명한 실패).
 * 연결돼 있어야 하고, 지금 저장된 토큰의 세션에서 사서로 확인돼 있어야 한다. 서버 연결이나 인가를 보장하지는 않는다.
 */
export function assertCanChangeScan(queryClient: QueryClient): void {
  if (apiMode() !== 'http') return
  // onlineManager는 이벤트로만 갱신돼, 오프라인에서 연 화면은 navigator도 확인해야 한다.
  const offline = !onlineManager.isOnline() || (typeof navigator !== 'undefined' && navigator.onLine === false)
  if (offline) throw blocked(OFFLINE_CODE)
  const session = readAuthSession()
  const me = session && queryClient.getQueryState(scanMeQueryOptions(session.key).queryKey)
  if (!me || me.status !== 'success' || me.data?.role !== 'LIBRARIAN') throw blocked(PERMISSION_UNVERIFIED_CODE)
}

/**
 * 요청이 의도한 로그인(expected)의 것이 아니면 보내기 전에 실패시킨다. actual을 주지 않으면 지금 저장된 토큰을 본다.
 * assertCanChangeScan은 지금 로그인의 권한만 확인하므로, 화면에서 받은 입력을 보내는 요청은 이것도 확인한다.
 */
export function assertAuthSession(expected: string | null, actual?: string | null): void {
  if (!isSameAuthSession(expected, actual)) throw blocked(PERMISSION_UNVERIFIED_CODE)
}

/** 요청을 보내지 않고 막은 실패의 안내. 그 외의 오류는 null */
export function describeBlocked(error: unknown): string | null {
  return isApiError(error) && error.status === 0 ? (BLOCKED_TEXT[error.code] ?? null) : null
}
