import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SEED_ZONES } from '@/mocks/scan/seed'
import type { LibrarianRequestDecision, UserResponse } from '@/types/auth'

// 사서 권한 신청의 메모리 저장소. 규칙은 Backend UserService(pendingLibrarianRequests, reviewLibrarianRequest)를 따른다.
// - 목록: 탈퇴하지 않은 사용자의 대기 중인 신청만, 먼저 신청한 순(같으면 id 순)
// - 처리: 대기 중인 신청만 승인·반려할 수 있다. 승인하면 역할이 사서가 된다.

/** 시드: 사서를 신청하고 승인을 기다리는 근로생 두 명과, 이미 반려된 한 명 */
export const SEED_LIBRARIAN_REQUESTS: readonly UserResponse[] = [
  {
    id: 11,
    email: 'park.worker@example.com',
    name: '박근로',
    role: 'STUDENT_WORKER',
    status: 'ACTIVE',
    lastLoginAt: null,
    createdAt: '2026-11-24T09:12:00',
    zone: SEED_ZONES.HUMANITIES,
    librarianRequestStatus: 'PENDING',
    librarianRequestedAt: '2026-11-24T09:12:00',
  },
  {
    id: 12,
    email: 'lee.desk@example.com',
    name: '이도서',
    role: 'STUDENT_WORKER',
    status: 'ACTIVE',
    lastLoginAt: null,
    createdAt: '2026-11-27T14:40:00',
    zone: null,
    librarianRequestStatus: 'PENDING',
    librarianRequestedAt: '2026-11-27T14:40:00',
  },
  {
    id: 13,
    email: 'choi.part@example.com',
    name: '최반려',
    role: 'STUDENT_WORKER',
    status: 'ACTIVE',
    lastLoginAt: null,
    createdAt: '2026-11-10T11:00:00',
    zone: SEED_ZONES.SCIENCE,
    librarianRequestStatus: 'REJECTED',
    librarianRequestedAt: '2026-11-10T11:00:00',
  },
]

export interface LibrarianRequestStore {
  list(): UserResponse[]
  review(userId: number, decision: LibrarianRequestDecision): UserResponse
}

export function createLibrarianRequestStore(seed: readonly UserResponse[]): LibrarianRequestStore {
  const users = seed.map((user) => ({ ...user }))

  return {
    list() {
      return users
        .filter((user) => user.status === 'ACTIVE' && user.librarianRequestStatus === 'PENDING')
        .sort((a, b) => (a.librarianRequestedAt ?? '').localeCompare(b.librarianRequestedAt ?? '') || a.id - b.id)
        .map((user) => ({ ...user }))
    },
    review(userId, decision) {
      const user = users.find((u) => u.id === userId && u.status === 'ACTIVE')
      if (!user) throw new ApiError(404, { code: ERROR_CODE.USER_NOT_FOUND, message: '사용자를 찾을 수 없습니다.', errors: [] })
      if (user.librarianRequestStatus !== 'PENDING') {
        throw new ApiError(409, {
          code: ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING,
          message: '승인을 기다리는 사서 권한 신청이 없습니다.',
          errors: [],
        })
      }
      if (decision === 'APPROVE') {
        user.role = 'LIBRARIAN'
        user.librarianRequestStatus = 'APPROVED'
      } else {
        user.librarianRequestStatus = 'REJECTED'
      }
      return { ...user }
    },
  }
}

let current: LibrarianRequestStore | null = null

export function getLibrarianRequestStore(): LibrarianRequestStore {
  current ??= createLibrarianRequestStore(SEED_LIBRARIAN_REQUESTS)
  return current
}

/** 테스트용: 시드(또는 지정한 사용자 목록)로 되돌린다. */
export function resetLibrarianRequestStore(seed: readonly UserResponse[] = SEED_LIBRARIAN_REQUESTS): void {
  current = createLibrarianRequestStore(seed)
}
