import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { UserResponse } from '@/types/auth'
import { SEED_LIBRARIAN_REQUESTS, createLibrarianRequestStore } from './librarianRequestStore'

const store = () => createLibrarianRequestStore(SEED_LIBRARIAN_REQUESTS)

function thrown(fn: () => unknown): ApiError {
  try {
    fn()
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('오류가 나지 않았습니다')
}

describe('사서 권한 신청 목록', () => {
  it('대기 중인 신청만 먼저 신청한 순으로 돌려준다', () => {
    expect(store().list().map((u) => u.id)).toEqual([11, 12])
  })

  it('신청 시각이 같으면 id 순이고, 탈퇴한 사용자는 뺀다', () => {
    const base = SEED_LIBRARIAN_REQUESTS[0]
    const users: UserResponse[] = [
      { ...base, id: 3 },
      { ...base, id: 2 },
      { ...base, id: 1, status: 'WITHDRAWN' },
    ]
    expect(createLibrarianRequestStore(users).list().map((u) => u.id)).toEqual([2, 3])
  })

  it('돌려준 목록을 바꿔도 저장소는 바뀌지 않는다', () => {
    const s = store()
    s.list()[0].name = '바뀜'
    expect(s.list()[0].name).toBe('박근로')
  })
})

describe('사서 권한 신청 처리', () => {
  it('승인하면 사서가 되고 목록에서 빠진다', () => {
    const s = store()
    const user = s.review(11, 'APPROVE')
    expect(user).toMatchObject({ id: 11, role: 'LIBRARIAN', librarianRequestStatus: 'APPROVED' })
    expect(s.list().map((u) => u.id)).toEqual([12])
  })

  it('반려하면 근로생 그대로이고 목록에서 빠진다', () => {
    const s = store()
    expect(s.review(12, 'REJECT')).toMatchObject({ role: 'STUDENT_WORKER', librarianRequestStatus: 'REJECTED' })
    expect(s.list().map((u) => u.id)).toEqual([11])
  })

  it('이미 처리한 신청은 다시 처리할 수 없다', () => {
    const s = store()
    s.review(11, 'APPROVE')
    const error = thrown(() => s.review(11, 'REJECT'))
    expect(error.status).toBe(409)
    expect(error.code).toBe(ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING)
    expect(thrown(() => s.review(13, 'APPROVE')).code).toBe(ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING)
  })

  it('없는 사용자는 404다', () => {
    const error = thrown(() => store().review(999, 'APPROVE'))
    expect(error.status).toBe(404)
    expect(error.code).toBe(ERROR_CODE.USER_NOT_FOUND)
  })
})
