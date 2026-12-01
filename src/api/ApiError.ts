import type { ErrorResponse, FieldError } from '@/types/scan/api'

/** Backend ErrorCode 중 Frontend에서 구분해 처리하는 코드 */
export const ERROR_CODE = {
  INVALID_INPUT: 'COMMON_001',
  UNAUTHORIZED: 'COMMON_004',
  FORBIDDEN: 'COMMON_005',
  CONCURRENT_UPDATE: 'COMMON_006',
  INVALID_CREDENTIALS: 'AUTH_001',
  EMAIL_DUPLICATED: 'USER_001',
  USER_NOT_FOUND: 'USER_002',
  LIBRARIAN_REQUEST_NOT_PENDING: 'USER_003',
  ZONE_NOT_FOUND: 'USER_004',
  SHELF_NOT_FOUND: 'SHELF_001',
  SCAN_SESSION_NOT_FOUND: 'SCAN_001',
  SCAN_SESSION_ALREADY_OPEN: 'SCAN_002',
  SCAN_NO_ACTIVE_SHELF: 'SCAN_003',
  SCAN_SHELF_NOT_IN_SESSION: 'SCAN_007',
  SCAN_OBSERVATION_NOT_FOUND: 'SCAN_008',
  SCAN_SESSION_NOT_FINALIZABLE: 'SCAN_009',
  SCAN_REVIEW_INCOMPLETE: 'SCAN_010',
  BOOK_NOT_FOUND: 'BOOK_001',
  REVIEW_NOT_FOUND: 'REVIEW_001',
  REVIEW_SESSION_NOT_OPEN: 'REVIEW_002',
  REVIEW_NOT_REQUIRED: 'REVIEW_003',
  REVIEW_BOOK_ALREADY_ASSIGNED: 'REVIEW_004',
  MISSING_CANDIDATE_NOT_FOUND: 'MISSING_001',
  EVALUATION_NOT_FOUND: 'EVAL_006',
  EVALUATION_INVALID_WEIGHTS: 'EVAL_001',
  DISPOSAL_NOT_CANDIDATE: 'DISPOSAL_001',
  INTERNAL_SERVER_ERROR: 'COMMON_999',
} as const

/** 상태 코드와 Backend 에러 코드를 함께 확인할 수 있는 API 오류. Mock과 이후 HTTP 구현이 같은 형태로 던진다. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly errors: FieldError[]

  constructor(status: number, body: ErrorResponse) {
    super(body.message)
    this.name = 'ApiError'
    this.status = status
    this.code = body.code
    this.errors = body.errors
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
