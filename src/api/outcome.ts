import { isAxiosError } from 'axios'
import { ERROR_CODE, isApiError } from './ApiError'

// 데이터를 바꾸는 요청의 실패 구분

const statusOf = (error: unknown): number | undefined =>
  isApiError(error) ? error.status : isAxiosError(error) ? error.response?.status : undefined

/**
 * 요청이 서버에 반영됐는지 알 수 없는 실패인가.
 * 5xx는 응답 본문이 Backend 오류 형식이어도 알 수 없다. 저장이 끝난 뒤 응답을 만들다가 실패할 수 있어
 * 오류 본문만으로는 저장이 취소됐는지 판단할 수 없다. 시간 초과, 네트워크 오류처럼 응답이 없는 실패도 같다.
 * 4xx 거절과 요청을 보내지 않은 Frontend의 오류(status 0)는 처리되지 않은 것이 분명하다.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  const status = statusOf(error)
  return status === undefined || status >= 500
}

/** 서버가 요청을 거절한 응답(4xx)인가. 같은 요청을 다시 보내도 결과가 같다. */
export function isRejected(error: unknown): boolean {
  const status = statusOf(error)
  return status !== undefined && status >= 400 && status < 500
}

/** 회차가 서버에 없다는 응답인가 (삭제된 회차 등) */
export function isSessionNotFound(error: unknown): boolean {
  return isApiError(error) && error.status === 404 && error.code === ERROR_CODE.SCAN_SESSION_NOT_FOUND
}

/** 권한이 없어 거절된 요청인가 */
export function isForbidden(error: unknown): boolean {
  return statusOf(error) === 403
}
