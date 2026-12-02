import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isForbidden, isOutcomeUnknown } from '@/api/outcome'
import { describeBlocked } from '@/hooks/scan/mutationGuard'
import { REVIEW_STALE_CODE, REVIEW_UNVERIFIED_CODE } from '@/hooks/scan/reviewPrecheck'
import type { ScanPermission } from '@/hooks/scan/useScanPermission'
import type { LoanStatus } from '@/types/book'
import type { BookLifecycleStatus } from '@/types/scan/analysis'
import type { ScanSessionStatus } from '@/types/scan/api'
import type { ReviewAction, ReviewFinalStatus, ReviewResult } from '@/types/scan/review'

// 서가 상세의 사서 검토 문구와 상태 판단(순수 함수). 판정은 Backend의 값을 보여 주고 여기서 계산하지 않는다.

export const REVIEW_ACTION_LABEL: Record<ReviewAction, string> = {
  IDENTIFY_BOOK: '도서 확정',
  MARK_UNIDENTIFIED: '식별 불가',
  EXCLUDE: '점검에서 제외',
}


export const FINAL_STATUS_LABEL: Record<ReviewFinalStatus, string> = {
  NORMAL: '정상',
  MISPLACED: '오배치',
  UNIDENTIFIED: '식별 불가',
  EXCLUDED: '제외',
}

export const PENDING_LOCATION_TEXT = '회차를 확정하기 전에는 검토 결과가 실제 도서 위치에 반영되지 않습니다.'

const LIFECYCLE_LABEL: Record<BookLifecycleStatus, string> = {
  NORMAL: '정상',
  MISSING: '소재불명',
  DAMAGED: '훼손',
  DISPOSED: '제적',
}

const LOAN_LABEL: Record<LoanStatus, string> = {
  AVAILABLE: '대출 가능',
  ON_LOAN: '대출 중',
  RESERVED: '예약',
  LOST: '분실',
}

/** 확인이 필요한 특수 상태. 정상이고 대출 가능한 도서는 빈 배열이다. */
export function specialStates(book: { lifecycleStatus: BookLifecycleStatus; loanStatus?: LoanStatus }): string[] {
  const { lifecycleStatus, loanStatus } = book
  return [
    lifecycleStatus === 'NORMAL' ? null : LIFECYCLE_LABEL[lifecycleStatus],
    loanStatus === undefined || loanStatus === 'AVAILABLE' ? null : LOAN_LABEL[loanStatus],
  ].filter((label) => label !== null)
}

/** 'YYYY-MM-DDTHH:mm:ss' → 'YYYY.MM.DD HH:mm' */
export function reviewDateText(reviewedAt: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(reviewedAt)
  return match ? `${match[1]}.${match[2]}.${match[3]} ${match[4]}` : '확인 불가'
}

/** 검토 기록의 항목. 받지 못한 값은 만들지 않는다. */
export function reviewFields(review: ReviewResult): { label: string; value: string }[] {
  const book = review.finalBook
  return [
    { label: '처리', value: REVIEW_ACTION_LABEL[review.action] },
    ...(book
      ? [
          { label: '판정', value: FINAL_STATUS_LABEL[review.finalStatus] },
          { label: '확정 도서', value: `${book.title} (${book.registrationNo})` },
        ]
      : []),
    { label: '검토자', value: review.reviewerName ?? '확인 불가' },
    { label: '검토 일시', value: reviewDateText(review.reviewedAt) },
    { label: '메모', value: review.comment ?? '없음' },
  ]
}

/**
 * editable: 저장·취소할 수 있다. closed: 검토 중인 회차가 아니다(읽기 전용). refreshing·stale: 회차 상태나 검토 결과가
 * 최신인지 아직 모른다. 나머지는 사용자 권한에 따른다.
 */
export type ReviewAccess = 'editable' | 'closed' | 'denied' | 'checking' | 'permissionFailed' | 'refreshing' | 'stale'

export interface ReviewAccessInput {
  /** 기준 회차의 지금 상태. 기준 회차가 없으면 null */
  sessionStatus: ScanSessionStatus | null
  sessionFailed: boolean
  permission: ScanPermission
  /** 검토 결과를 받았고 마지막 조회가 성공했는가 */
  reviewsReady: boolean
  reviewsFetching: boolean
}

export function reviewAccessOf(input: ReviewAccessInput): ReviewAccess {
  if (input.sessionStatus !== 'REVIEW') return 'closed'
  if (input.permission === 'denied') return 'denied'
  if (input.permission === 'checking') return 'checking'
  if (input.permission === 'failed') return 'permissionFailed'
  if (input.reviewsFetching) return 'refreshing'
  if (input.sessionFailed || !input.reviewsReady) return 'stale'
  return 'editable'
}

/** 조치할 수 없는 까닭. 조치할 수 있거나 읽기 전용 회차면 null */
export const REVIEW_ACCESS_TEXT: Record<ReviewAccess, string | null> = {
  editable: null,
  closed: null,
  denied: '검토는 사서만 할 수 있습니다.',
  checking: '권한을 확인하는 중입니다.',
  permissionFailed: '권한을 확인하지 못해 검토 기능을 표시하지 않습니다.',
  refreshing: '검토 상태를 확인하는 중입니다.',
  stale: '최신 검토 상태를 확인하지 못했습니다.',
}

/**
 * 고른 도서의 저장 전 예상 판정. 발견 서가와 정상 배치 서가를 ID로 비교한다. 정상 배치 서가를 모르면 판정하지 않는다.
 */
export function previewJudgement(
  book: { expectedShelf: { id: number } | null },
  shelfId: number,
): 'NORMAL' | 'MISPLACED' | null {
  if (!book.expectedShelf) return null
  return book.expectedShelf.id === shelfId ? 'NORMAL' : 'MISPLACED'
}

export const PREVIEW_TEXT = {
  NORMAL: '예상 판정: 정상. 발견 서가가 정상 배치 서가입니다. 저장하면 서버가 최종 판정합니다.',
  MISPLACED: '예상 판정: 오배치. 발견 서가와 정상 배치 서가가 다릅니다. 저장하면 서버가 최종 판정합니다.',
  unknown: '정상 배치 서가 정보가 없어 예상 판정을 표시할 수 없습니다. 저장하면 서버가 판정합니다.',
}

export const OUTCOME_UNKNOWN_TEXT =
  '처리 결과를 확인하지 못했습니다. 요청은 다시 보내지 않았습니다. 아래의 현재 검토 결과를 확인해 주세요.'

export const REVIEW_CHANGED_TEXT = '그사이 검토 결과가 바뀌었습니다. 최신 결과를 불러와 확인해 주세요.'

/** 특수 상태를 확인한 대상. 도서나 확인할 상태가 달라지면 값이 달라진다. */
export const stateKeyOf = (bookId: number, states: readonly string[]) => `${bookId}:${states.join(',')}`

const ERROR_TEXT: Record<string, string> = {
  [REVIEW_STALE_CODE]:
    '다른 곳에서 검토 결과가 바뀌어 요청을 보내지 않았습니다. 최신 결과를 불러와 확인한 뒤 다시 진행해 주세요.',
  [REVIEW_UNVERIFIED_CODE]: '최신 검토 결과를 확인하지 못해 요청을 보내지 않았습니다. 다시 시도해 주세요.',
  [ERROR_CODE.REVIEW_BOOK_ALREADY_ASSIGNED]: '이 회차의 다른 관측에 이미 확정된 도서입니다. 다른 도서를 선택해 주세요.',
  [ERROR_CODE.REVIEW_SESSION_NOT_OPEN]: '검토 중인 회차가 아니어서 처리할 수 없습니다.',
  [ERROR_CODE.REVIEW_NOT_REQUIRED]: '사서 검토 대상이 아닌 관측입니다.',
  [ERROR_CODE.REVIEW_NOT_FOUND]: '취소할 검토 기록이 없습니다. 이미 취소됐을 수 있습니다.',
  [ERROR_CODE.SCAN_SESSION_NOT_FOUND]: '장서점검 회차를 찾을 수 없습니다.',
  [ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND]: '관측 정보를 찾을 수 없습니다.',
  [ERROR_CODE.BOOK_NOT_FOUND]: '선택한 도서를 찾을 수 없습니다. 다시 검색해 주세요.',
}

/** 저장·취소 실패의 안내. 결과를 알 수 없는 실패는 실패라고 하지 않는다. */
export function reviewErrorText(error: unknown): string {
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  if (isOutcomeUnknown(error)) return OUTCOME_UNKNOWN_TEXT
  if (isForbidden(error)) return '검토 권한이 없어 처리하지 못했습니다.'
  const known = isApiError(error) ? ERROR_TEXT[error.code] : undefined
  return known ?? '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'
}

/** 저장·취소에 성공한 뒤 서가에 알리는 문구. result가 없으면 검토를 취소한 것이다. */
export function reviewDoneText(result: ReviewResult | undefined): string {
  if (!result) return '검토를 취소했습니다. 다시 검토 필요 상태입니다.'
  return `검토 결과를 저장했습니다. 판정: ${FINAL_STATUS_LABEL[result.finalStatus]}`
}
