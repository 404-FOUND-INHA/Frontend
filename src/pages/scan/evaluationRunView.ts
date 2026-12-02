import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isOutcomeUnknown } from '@/api/outcome'
import { describeBlocked } from '@/hooks/scan/mutationGuard'
import type { EvaluationStatusResponse } from '@/types/scan/evaluationRun'

// 회차 가치평가 카드의 표시 규칙(순수 함수). 진행률은 Backend가 준 처리 권수로만 계산한다.

export interface Progress {
  /** 0~1. 평가 대상 수를 아직 모르면 null */
  ratio: number | null
  /** 정수 퍼센트 */
  percent: number | null
}

/** processedBooks / totalBooks. 처리 권수에는 성공, 실패, 이미 평가돼 건너뛴 도서가 모두 들어 있다. */
export function progressOf({ totalBooks, processedBooks }: Pick<EvaluationStatusResponse, 'totalBooks' | 'processedBooks'>): Progress {
  if (totalBooks <= 0) return { ratio: null, percent: null }
  const ratio = Math.min(1, Math.max(0, processedBooks / totalBooks))
  return { ratio, percent: Math.floor(ratio * 100) }
}

const MAX_ERROR_LENGTH = 120
const TECHNICAL = /(exception|stack ?trace|\bat [\w.$]+\(|java\.|org\.|com\.__found|sql|nullpointer|status code|http\s?\d{3})/i
const GENERIC_ERROR = '가치평가 중 문제가 생겼습니다. 다시 시도해 주세요.'

/** Backend의 오류 메시지를 사용자에게 보여 줄 만큼 정리한다. 기술 정보가 보이면 일반 문구로 바꾸고, 길면 줄인다. */
export function evaluationErrorText(message: string | null): string {
  const text = message?.replace(/\s+/g, ' ').trim()
  if (!text || TECHNICAL.test(text)) return GENERIC_ERROR
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH)}…` : text
}

/** 재시도 요청이 실패했을 때의 안내 */
export function retryErrorText(error: unknown): string {
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  if (isOutcomeUnknown(error)) {
    return '재시도가 시작됐는지 확인하지 못했습니다. 평가 상태를 다시 확인했으니 상태를 보고 필요하면 다시 시도해 주세요.'
  }
  if (!isApiError(error)) return '가치평가를 다시 시작하지 못했습니다.'
  switch (error.code) {
    case ERROR_CODE.FORBIDDEN:
      return '가치평가 재시도는 사서만 할 수 있습니다.'
    case ERROR_CODE.EVALUATION_JEV_NOT_CONFIGURED:
      return '평가 서비스가 설정되어 있지 않아 가치평가를 실행할 수 없습니다. 관리자에게 문의해 주세요.'
    case ERROR_CODE.EVALUATION_JEV_IN_PROGRESS:
    case ERROR_CODE.EVALUATION_RUN_IN_PROGRESS:
      return '이미 가치평가가 진행 중입니다. 진행 상태를 확인해 주세요.'
    case ERROR_CODE.EVALUATION_SESSION_NOT_COMPLETED:
      return '확정된 회차만 가치평가를 실행할 수 있습니다.'
    case ERROR_CODE.EVALUATION_ALREADY_COMPLETED:
      return '이미 가치평가가 완료되었습니다.'
    case ERROR_CODE.EVALUATION_LOCKED_BY_DISPOSAL:
      return '폐기 조치가 저장된 회차는 가치평가를 다시 실행할 수 없습니다.'
    case ERROR_CODE.SCAN_SESSION_NOT_FOUND:
      return '점검 회차를 찾을 수 없습니다.'
    default:
      return '가치평가를 다시 시작하지 못했습니다.'
  }
}

/** 폐기 조치를 저장할 수 있는가. 가치평가가 완료되지 않은 회차에서는 저장하지 않는다. */
export type DisposalGate =
  | { allowed: true }
  | { allowed: false; kind: 'checking' | 'unknown' | 'running' | 'partial' | 'failed'; text: string }

/**
 * Backend 규칙: 평가 실행 이력이 있는 회차는 평가가 COMPLETED일 때만 조치한다. 실행 이력이 없는 회차(NOT_STARTED,
 * 자동 평가 도입 이전에 평가를 마친 회차)는 기존 평가 결과가 있으므로 그대로 조치할 수 있다.
 */
export function disposalGateOf(run: { data: EvaluationStatusResponse | undefined; isError: boolean }): DisposalGate {
  const status = run.data?.status
  if (!status) {
    return run.isError
      ? { allowed: false, kind: 'unknown', text: '가치평가 상태를 확인하지 못해 폐기 조치를 저장할 수 없습니다.' }
      : { allowed: false, kind: 'checking', text: '가치평가 상태를 확인하는 중입니다.' }
  }
  switch (status) {
    case 'COMPLETED':
    case 'NOT_STARTED':
      return { allowed: true }
    case 'PENDING':
    case 'RUNNING':
      return {
        allowed: false,
        kind: 'running',
        text: '가치평가가 진행 중입니다. 가치평가가 완료된 뒤에 폐기 조치를 저장할 수 있습니다.',
      }
    case 'PARTIALLY_FAILED':
      return {
        allowed: false,
        kind: 'partial',
        text: '일부 도서의 가치평가가 실패했습니다. 가치평가를 다시 시도해 완료한 뒤에 폐기 조치를 저장할 수 있습니다.',
      }
    case 'FAILED':
      return {
        allowed: false,
        kind: 'failed',
        text: '가치평가가 실패했습니다. 가치평가를 다시 시도해 완료한 뒤에 폐기 조치를 저장할 수 있습니다.',
      }
  }
}
