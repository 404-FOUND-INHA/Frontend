import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { REVIEW_ERROR_TEXT, formatDate, isForbidden, requestStatusView, reviewDoneText, reviewErrorText } from './meView'

const apiError = (status: number, code: string) => new ApiError(status, { code, message: '', errors: [] })

describe('formatDate', () => {
  it('날짜시간과 날짜를 점 형식으로 바꾼다', () => {
    expect(formatDate('2026-11-24T09:12:00.123456')).toBe('2026.11.24')
    expect(formatDate('2026-03-01')).toBe('2026.03.01')
  })

  it('없거나 형식이 다르면 null', () => {
    expect(formatDate(null)).toBeNull()
    expect(formatDate('24/11/2026')).toBeNull()
  })
})

describe('requestStatusView', () => {
  it('승인 대기면 신청일과 재로그인 안내를 보여 준다', () => {
    const view = requestStatusView({ role: 'STUDENT_WORKER', librarianRequestStatus: 'PENDING', librarianRequestedAt: '2026-11-24T09:12:00' })
    expect(view?.tone).toBe('pending')
    expect(view?.desc).toContain('2026.11.24에 신청했어요.')
    expect(view?.desc).toContain('다시 로그인')
  })

  it('신청일이 없어도 대기 안내는 보여 준다', () => {
    const view = requestStatusView({ role: 'STUDENT_WORKER', librarianRequestStatus: 'PENDING', librarianRequestedAt: null })
    expect(view?.desc.startsWith('사서가 승인하면')).toBe(true)
  })

  it('반려됐으면 반려 안내', () => {
    expect(requestStatusView({ role: 'STUDENT_WORKER', librarianRequestStatus: 'REJECTED', librarianRequestedAt: null })?.tone).toBe('rejected')
  })

  it('신청하지 않았거나 이미 사서면 보여 줄 것이 없다', () => {
    expect(requestStatusView({ role: 'STUDENT_WORKER', librarianRequestStatus: null, librarianRequestedAt: null })).toBeNull()
    expect(requestStatusView({ role: 'LIBRARIAN', librarianRequestStatus: 'APPROVED', librarianRequestedAt: null })).toBeNull()
    expect(requestStatusView({ role: 'LIBRARIAN', librarianRequestStatus: null, librarianRequestedAt: null })).toBeNull()
  })
})

describe('사서 권한 신청 처리 문구', () => {
  it('처리 완료 안내', () => {
    expect(reviewDoneText('박근로', 'APPROVE')).toBe('박근로 님을 사서로 승인했어요.')
    expect(reviewDoneText('박근로', 'REJECT')).toBe('박근로 님의 신청을 반려했어요.')
  })

  it('이미 처리된 신청과 없는 사용자는 같은 안내', () => {
    expect(reviewErrorText(apiError(409, ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING))).toBe(REVIEW_ERROR_TEXT.alreadyHandled)
    expect(reviewErrorText(apiError(404, ERROR_CODE.USER_NOT_FOUND))).toBe(REVIEW_ERROR_TEXT.alreadyHandled)
  })

  it('동시 처리, 권한 없음, 네트워크, 그 밖의 오류', () => {
    expect(reviewErrorText(apiError(409, ERROR_CODE.CONCURRENT_UPDATE))).toBe(REVIEW_ERROR_TEXT.conflict)
    expect(reviewErrorText(apiError(403, ERROR_CODE.FORBIDDEN))).toBe(REVIEW_ERROR_TEXT.forbidden)
    expect(reviewErrorText(new Error('Network Error'))).toBe(REVIEW_ERROR_TEXT.network)
    expect(reviewErrorText(apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR))).toBe(REVIEW_ERROR_TEXT.generic)
  })

  it('isForbidden', () => {
    expect(isForbidden(apiError(403, ERROR_CODE.FORBIDDEN))).toBe(true)
    expect(isForbidden(apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR))).toBe(false)
    expect(isForbidden(new Error('x'))).toBe(false)
  })
})
