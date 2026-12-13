import { apiMode } from '@/config/env'
import { simulateLatency } from '@/mocks/latency'
import type { LoginRequest, SignupRequest, TokenResponse, UserResponse } from '@/types/auth'
import { request } from './client'

// 인증·사용자 데이터 접근 계층. http 모드면 Backend를, mock 모드면 아래 Mock을 쓴다.
// Mock은 Backend 없이 화면을 볼 수 있도록 어떤 계정으로든 로그인되는 사서 계정을 흉내 낸다.

const MOCK_USER: UserResponse = {
  id: 1,
  email: 'librarian@example.com',
  name: '김사서',
  role: 'LIBRARIAN',
  status: 'ACTIVE',
  lastLoginAt: null,
  createdAt: '2026-03-01T09:00:00',
  zone: null,
  librarianRequestStatus: null,
  librarianRequestedAt: null,
}

const MOCK_TOKENS: TokenResponse = { accessToken: 'mock-access', refreshToken: 'mock-refresh', tokenType: 'Bearer', expiresIn: 1800 }

/** POST /api/auth/login */
export async function login(body: LoginRequest): Promise<TokenResponse> {
  if (apiMode() === 'http') return request<TokenResponse>({ method: 'POST', url: '/api/auth/login', data: body })
  await simulateLatency()
  return MOCK_TOKENS
}

/** POST /api/auth/signup. 사서를 신청하면 근로생으로 가입되고 사서 신청은 승인 대기다. */
export async function signup(body: SignupRequest): Promise<UserResponse> {
  if (apiMode() === 'http') return request<UserResponse>({ method: 'POST', url: '/api/auth/signup', data: body })
  await simulateLatency()
  const librarian = body.requestedRole === 'LIBRARIAN'
  return {
    ...MOCK_USER,
    id: 2,
    email: body.email,
    name: body.name,
    role: 'STUDENT_WORKER',
    zone: body.zone ?? null,
    librarianRequestStatus: librarian ? 'PENDING' : null,
    librarianRequestedAt: librarian ? MOCK_USER.createdAt : null,
  }
}

/** GET /api/auth/zones (로그인 없이 호출). 회원가입에서 고를 수 있는 자료실 이름 */
export async function getSignupZones(): Promise<string[]> {
  if (apiMode() === 'http') return request<string[]>({ method: 'GET', url: '/api/auth/zones' })
  await simulateLatency()
  const { getScanStore } = await import('@/mocks/scan/store')
  return getScanStore()
    .getRooms()
    .map((room) => room.zone)
}

/** POST /api/auth/logout. 서버의 현재 세션(Refresh Token)을 폐기한다. 토큰 삭제는 호출하는 쪽이 맡는다. */
export async function logout(): Promise<void> {
  if (apiMode() === 'http') return request<void>({ method: 'POST', url: '/api/auth/logout' })
  await simulateLatency()
}

/** GET /api/users/me */
export async function getMe(): Promise<UserResponse> {
  if (apiMode() === 'http') return request<UserResponse>({ method: 'GET', url: '/api/users/me' })
  await simulateLatency()
  return MOCK_USER
}
