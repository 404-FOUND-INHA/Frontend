import { useQuery } from '@tanstack/react-query'
import { apiMode } from '@/config/env'
import type { UserRole } from '@/types/auth'
import { scanMeQueryOptions, useAuthSessionKey } from './authSession'

/** 사서 전용 기능(회차 생성·확정·삭제)의 사용 가능 여부. checking·failed에서는 허용하지 않는다. */
export type ScanPermission = 'allowed' | 'denied' | 'checking' | 'failed'

export function getScanPermission(me: { isError: boolean; data: { role: UserRole } | undefined }): ScanPermission {
  // 이전에 받은 값이 있어도 마지막 확인이 실패하면 허용하지 않는다.
  if (me.isError) return 'failed'
  if (!me.data) return 'checking'
  return me.data.role === 'LIBRARIAN' ? 'allowed' : 'denied'
}

/**
 * 화면에 보일 기능을 정하는 값이며 Backend의 인증·인가를 대신하지 않는다.
 * 지금 저장된 토큰의 세션에서 확인한 사용자 정보만 쓴다. 계정이 바뀌면 다시 확인할 때까지 checking이다.
 * mock 모드는 로그인 없이 사서 화면을 보여 주므로 확인하지 않고 허용한다.
 */
export function useScanPermission() {
  const http = apiMode() === 'http'
  const session = useAuthSessionKey()
  // 로그인 정보가 없으면 스스로 요청하지 않는다. 다른 탭이 토큰을 교체하는 순간일 수 있고,
  // 토큰 없는 요청의 401은 공통 처리에서 저장된 토큰을 지운다. 다시 시도하면 요청해 로그인 화면으로 이어진다.
  const me = useQuery({ ...scanMeQueryOptions(session), enabled: http && session !== null })
  const permission: ScanPermission = !http ? 'allowed' : session === null ? 'failed' : getScanPermission(me)
  return {
    permission,
    busy: me.isFetching,
    retry: () => void me.refetch({ cancelRefetch: false }),
  }
}
