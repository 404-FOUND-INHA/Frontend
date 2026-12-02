import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { PageResponse } from '@/types/scan/api'
import type { MissingCandidateResponse, MissingCandidateStatus } from '@/types/scan/missingCandidate'
import { timeKey } from './localDateTime'
import { bookBrief } from './review'
import type { MockData, MockMissingCandidate } from './types'

// 소재불명 후보 조회 응답을 Mock 데이터에서 만든다(Backend MissingCandidateService.list).
// 후보는 회차 확정(finalize.ts)이나 시드가 저장한 것을 그대로 읽는다. 입력 검증과 회차 확인은 store.ts가 한다.

/** 보정을 마친 조회 조건 */
export interface MissingCandidateQuery {
  status?: MissingCandidateStatus
  page: number
  size: number
}

export function toResponse(data: MockData, c: MockMissingCandidate): MissingCandidateResponse {
  const book = data.books.find((b) => b.id === c.bookId)
  const current = data.shelves.find((s) => s.id === book?.currentShelfId)
  return {
    candidateId: c.id,
    book: {
      ...bookBrief(data, c.bookId),
      lifecycleStatus: book!.lifecycleStatus,
      currentShelfId: book!.currentShelfId,
      currentShelfCode: current?.shelfCode ?? null,
    },
    expectedShelfId: c.expectedShelfId,
    expectedShelfCode: data.shelves.find((s) => s.id === c.expectedShelfId)?.shelfCode ?? null,
    consecutiveMissingCount: c.consecutiveMissingCount,
    status: c.status,
    reviewedBy: c.reviewedBy,
    reviewedByName: data.users.find((u) => u.id === c.reviewedBy)?.name ?? null,
    reviewedAt: c.reviewedAt,
    note: c.note,
    createdAt: c.createdAt,
  }
}

/** 회차의 후보 한 페이지. 연속 미발견 횟수가 많은 순이고, 같으면 후보 ID 순이다. */
export function buildMissingCandidatePage(
  data: MockData,
  sessionId: number,
  { status, page, size }: MissingCandidateQuery,
): PageResponse<MissingCandidateResponse> {
  const matched = data.missingCandidates
    .filter((c) => c.sessionId === sessionId && (status === undefined || c.status === status))
    .sort((a, b) => b.consecutiveMissingCount - a.consecutiveMissingCount || a.id - b.id)
  return {
    content: matched.slice(page * size, page * size + size).map((c) => toResponse(data, c)),
    page,
    size,
    totalElements: matched.length,
    totalPages: Math.ceil(matched.length / size),
  }
}

function conflict(code: string, message: string): ApiError {
  return new ApiError(409, { code, message, errors: [] })
}

/**
 * 후보를 「찾음」으로 처음 기록할 때 도서를 정상 배치 서가에 둔 것으로 바꾼다(Backend MissingCandidateService.restoreBook).
 * 도서의 현재 서가를 정상 배치 서가로 바꾸고 소재불명(MISSING)이던 도서만 정상으로 되돌린다. 훼손·대출 상태는 바꾸지 않는다.
 * 막아야 하면 아무것도 바꾸지 않고 던진다: 정상 배치 서가 없음(MISSING_002), 후보를 만든 뒤 정상 배치 서가가 바뀜(MISSING_003),
 * 제적·대출 중·분실 도서(MISSING_004), 후보 회차 뒤에 확정한 다른 회차가 그 서가를 다시 점검함(MISSING_005).
 */
export function restoreFoundBook(data: MockData, candidate: MockMissingCandidate): void {
  const book = data.books.find((b) => b.id === candidate.bookId)
  if (!book) throw new Error(`Mock 데이터에 없는 도서입니다: ${candidate.bookId}`)
  if (book.expectedShelfId === null) {
    throw conflict(ERROR_CODE.MISSING_BOOK_NO_EXPECTED_SHELF, '정상 배치 서가가 없는 도서라 정상 배치 처리할 수 없습니다.')
  }
  if (book.lifecycleStatus === 'DISPOSED' || book.loanStatus === 'ON_LOAN' || book.loanStatus === 'LOST') {
    throw conflict(ERROR_CODE.MISSING_BOOK_NOT_RESTORABLE, '제적·대출 중·분실 처리된 도서는 정상 배치 처리할 수 없습니다.')
  }
  if (candidate.expectedShelfId !== book.expectedShelfId) {
    throw conflict(
      ERROR_CODE.MISSING_EXPECTED_SHELF_CHANGED,
      '후보가 만들어진 뒤 도서의 정상 배치 서가가 바뀌었습니다. 목록을 다시 조회해 주세요.',
    )
  }
  const session = data.sessions.find((s) => s.id === candidate.sessionId)
  const finalizedAt = session?.finalizedAt ? timeKey(session.finalizedAt) : null
  if (finalizedAt) {
    const outdated = data.sessions.some(
      (other) =>
        other.id !== candidate.sessionId &&
        other.status === 'COMPLETED' &&
        other.finalizedAt !== null &&
        (timeKey(other.finalizedAt) ?? '') > finalizedAt &&
        data.sessionShelves.some(
          (link) => link.sessionId === other.id && link.shelfId === book.expectedShelfId && link.scanStatus === 'RESULT_RECEIVED',
        ),
    )
    if (outdated) {
      throw conflict(
        ERROR_CODE.MISSING_CANDIDATE_OUTDATED,
        '더 최근 점검에서 해당 서가가 다시 확인되어 과거 회차의 후보로는 도서를 바꿀 수 없습니다.',
      )
    }
  }
  book.currentShelfId = book.expectedShelfId
  if (book.lifecycleStatus === 'MISSING') book.lifecycleStatus = 'NORMAL'
}
