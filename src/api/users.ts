import { apiMode } from '@/config/env'
import { getLibrarianRequestStore } from '@/mocks/auth/librarianRequestStore'
import type { LibrarianRequestDecision, UserResponse } from '@/types/auth'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 사용자 관리(사서 권한 신청) 데이터 접근 계층. http 모드면 Backend를, mock 모드면 Mock 저장소를 쓴다.

/** GET /api/users/librarian-requests (사서 전용). 승인을 기다리는 사서 권한 신청, 먼저 신청한 순 */
export async function getLibrarianRequests(): Promise<UserResponse[]> {
  if (apiMode() === 'http') return request<UserResponse[]>({ method: 'GET', url: '/api/users/librarian-requests' })
  await simulateLatency()
  return getLibrarianRequestStore().list()
}

/** PUT /api/users/{userId}/librarian-request (사서 전용). 처리한 사용자의 최신 정보를 돌려준다. */
export async function reviewLibrarianRequest(userId: number, decision: LibrarianRequestDecision): Promise<UserResponse> {
  if (apiMode() === 'http') {
    return request<UserResponse>({ method: 'PUT', url: `/api/users/${userId}/librarian-request`, data: { decision } })
  }
  await simulateLatency()
  return getLibrarianRequestStore().review(userId, decision)
}
