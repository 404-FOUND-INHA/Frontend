import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isOutcomeUnknown } from '@/api/outcome'
import { MISSING_STALE_CODE, MISSING_UNVERIFIED_CODE } from '@/hooks/scan/missingPrecheck'
import { describeBlocked } from '@/hooks/scan/mutationGuard'

// 소재불명 조치 화면의 문구.

export const MISSING_CHOICE = {
  label: '정상으로 처리하기',
  description: '도서를 찾아 정상 배치 서가에 두었습니다.',
}

/** 저장하면 바뀌는 것. 도서의 현재 서가와 상태를 함께 바꾸고, 대출·훼손 상태는 건드리지 않는다. */
export const MISSING_EFFECT_TEXT =
  '저장하면 도서의 현재 서가가 정상 배치 서가로 바뀌고, 소재불명 상태였다면 정상으로 돌아옵니다. 대출·훼손 상태는 바뀌지 않습니다.'

export const MISSING_LIBRARIAN_ONLY_TEXT = '정상 배치 처리는 사서만 할 수 있습니다.'

/** 조치 기록에 덧붙이는 설명. 도서가 실제로 정상 배치 서가에 있는지 지금 값으로 확인한다. */
export function missingRecordNote(status: string, book: { currentShelfId: number | null; currentShelfCode: string | null }, expectedShelfId: number | null, expectedShelfCode: string | null): string | undefined {
  if (status !== 'FOUND') return undefined
  if (expectedShelfId !== null && book.currentShelfId === expectedShelfId) {
    return `도서의 현재 서가가 정상 배치 서가(${expectedShelfCode ?? '확인 불가'})로 반영되었습니다.`
  }
  // 도서를 바꾸기 전에 저장한 기록이거나 그 뒤에 도서가 옮겨졌다.
  return `이 기록은 도서에 반영되지 않았거나 그 뒤에 도서가 옮겨졌습니다. 도서의 현재 서가는 ${book.currentShelfCode ?? '확인 불가'}입니다.`
}

export const MISSING_MEMO_MAX_LENGTH = 1000

export function missingFailureText(error: unknown): string {
  if (isApiError(error) && error.code === MISSING_STALE_CODE) {
    return '다른 곳에서 확인 결과가 바뀌어 보내지 않았습니다. 바뀐 내용을 확인해 주세요.'
  }
  if (isApiError(error) && error.code === MISSING_UNVERIFIED_CODE) {
    return '지금의 확인 결과를 확인하지 못해 보내지 않았습니다. 다시 시도해 주세요.'
  }
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  if (isApiError(error)) {
    switch (error.code) {
      case ERROR_CODE.MISSING_CANDIDATE_NOT_FOUND:
        return '소재불명 후보를 찾을 수 없습니다.'
      case ERROR_CODE.FORBIDDEN:
        return MISSING_LIBRARIAN_ONLY_TEXT
      case ERROR_CODE.MISSING_BOOK_NO_EXPECTED_SHELF:
        return '정상 배치 서가가 없는 도서라 정상 배치 처리할 수 없습니다.'
      case ERROR_CODE.MISSING_EXPECTED_SHELF_CHANGED:
        return '후보를 만든 뒤 도서의 정상 배치 서가가 바뀌어 저장하지 않았습니다. 목록을 다시 불러옵니다.'
      case ERROR_CODE.MISSING_BOOK_NOT_RESTORABLE:
        return '제적·대출 중·분실 처리된 도서는 정상 배치 처리할 수 없습니다.'
      case ERROR_CODE.MISSING_CANDIDATE_OUTDATED:
        return '더 최근 점검에서 이 서가를 다시 확인해, 과거 회차의 후보로는 도서를 바꿀 수 없습니다.'
    }
  }
  return isOutcomeUnknown(error)
    ? '저장 결과를 확인하지 못했습니다. 확인 결과를 본 뒤 필요하면 다시 시도해 주세요.'
    : '조치 결과를 저장하지 못했습니다.'
}
