import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isForbidden, isOutcomeUnknown } from '@/api/outcome'
import { MISPLACEMENT_DONE_CODE, MISPLACEMENT_UNVERIFIED_CODE } from '@/hooks/scan/misplacementPrecheck'
import { describeBlocked } from '@/hooks/scan/mutationGuard'
import { REVIEW_STALE_CODE, REVIEW_UNVERIFIED_CODE } from '@/hooks/scan/reviewPrecheck'
import type { MisplacementAction, MisplacementInvalidReason } from '@/types/scan/misplacement'

// 오배치 조치 화면의 문구.

/** 사서가 고를 수 있는 조치는 이동 완료 하나다. */
export const MISPLACED_CHOICE = {
  value: 'RELOCATED' as const satisfies MisplacementAction,
  label: '정상으로 처리하기',
  description: '도서를 정상 배치 서가로 이동했습니다.',
}

export const MISPLACEMENT_ACTION_LABEL: Record<MisplacementAction, string> = {
  RELOCATED: MISPLACED_CHOICE.label,
  FALSE_DETECTION: '오탐 처리',
  HOLD: '조치 보류',
}

export const INVALID_REASON_TEXT: Record<MisplacementInvalidReason, string> = {
  REVIEW_CHANGED: '사서 검토 결과가 바뀌었습니다.',
  REVIEW_CANCELED: '사서 검토가 취소되었습니다.',
  NOT_MISPLACED: '지금은 오배치가 아닙니다.',
  BOOK_CHANGED: '대상 도서가 바뀌었습니다.',
  EXPECTED_SHELF_CHANGED: '정상 배치 서가가 바뀌었습니다.',
  NOT_RELOCATED: '이동 완료로 저장한 조치가 아닙니다.',
}

export const MISPLACED_PENDING_TEXT =
  '회차를 확정하기 전에는 도서의 현재 서가가 바뀌지 않습니다. 확정하면 정상 배치 서가로 반영됩니다.'

export const NO_EXPECTED_SHELF_TEXT = '정상 배치 서가를 확인할 수 없어 조치를 완료할 수 없습니다.'

const FAILURE_TEXT: Record<string, string> = {
  [MISPLACEMENT_DONE_CODE]: '이미 이동 완료로 저장된 도서라 보내지 않았습니다. 조치 결과를 다시 확인합니다.',
  [MISPLACEMENT_UNVERIFIED_CODE]: '지금의 조치 결과를 확인하지 못해 보내지 않았습니다. 다시 시도해 주세요.',
  [REVIEW_STALE_CODE]: '검토 결과가 바뀌어 보내지 않았습니다. 바뀐 내용을 확인해 주세요.',
  [REVIEW_UNVERIFIED_CODE]: '지금의 검토 결과를 확인하지 못해 보내지 않았습니다. 다시 시도해 주세요.',
  [ERROR_CODE.MISPLACEMENT_SESSION_NOT_OPEN]: '검토 중인 회차가 아니어서 저장하지 않았습니다.',
  [ERROR_CODE.MISPLACEMENT_NOT_TARGET]: '지금은 오배치로 판정된 도서가 아니어서 저장하지 않았습니다.',
  [ERROR_CODE.MISPLACEMENT_NO_EXPECTED_SHELF]: '정상 배치 서가가 지정되지 않아 이동 완료로 저장할 수 없습니다.',
  [ERROR_CODE.SCAN_SESSION_NOT_FOUND]: '장서점검 회차를 찾을 수 없습니다.',
  [ERROR_CODE.CONCURRENT_UPDATE]: '다른 작업과 겹쳐 저장하지 않았습니다. 조치 결과를 확인해 주세요.',
}

/** 저장 실패의 안내. 결과를 알 수 없으면 실패했다고 하지 않는다. */
export function misplacementFailureText(error: unknown): string {
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  const known = isApiError(error) ? FAILURE_TEXT[error.code] : undefined
  if (known) return known
  if (isForbidden(error)) return '사서만 저장할 수 있습니다.'
  return isOutcomeUnknown(error)
    ? '저장 결과를 확인하지 못했습니다. 조치 결과를 확인한 뒤 필요하면 다시 시도해 주세요.'
    : '조치 결과를 저장하지 못했습니다.'
}
