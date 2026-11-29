import type { QueryClient } from '@tanstack/react-query'
import { saveTokens } from '@/auth/tokenStore'
import { readAuthSession, scanMeQueryOptions } from '@/hooks/scan/authSession'
import type { UserResponse, UserRole } from '@/types/auth'

// 장서점검 권한 테스트용 로그인. Backend의 Access Token처럼 sub·sid·role을 담은 서명 없는 JWT를 저장한다.

export interface Account {
  sub?: string
  sid?: string
  role?: UserRole
}

const encode = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const fakeAccessToken = ({ sub = '1', sid = 's1', role = 'LIBRARIAN' }: Account = {}, issued = 0) =>
  `${encode({ alg: 'HS256' })}.${encode({ sub, sid, role, iat: issued })}.signature`

/** 토큰만 저장한다. 사용자 정보는 아직 확인하지 않은 상태다. */
export function storeTokens(account: Account = {}, issued = 0): void {
  saveTokens({ accessToken: fakeAccessToken(account, issued), refreshToken: `refresh-${account.sid ?? 's1'}-${issued}` })
}

/** 토큰을 저장하고, 그 세션의 사용자 정보를 확인한 상태로 만든다. */
export function signIn(client: QueryClient, account: Account = {}): void {
  storeTokens(account)
  const user = { id: Number(account.sub ?? '1'), role: account.role ?? 'LIBRARIAN' } as UserResponse
  client.setQueryData(scanMeQueryOptions(readAuthSession()!.key).queryKey, user)
}
