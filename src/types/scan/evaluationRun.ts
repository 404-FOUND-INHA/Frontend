/** 회차 가치평가의 실행 상태. 점검 회차 상태와는 별개다. NOT_STARTED는 실행 이력이 없는 회차다. (Backend EvaluationRunStatus) */
export const EVALUATION_RUN_STATUSES = [
  'NOT_STARTED',
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'PARTIALLY_FAILED',
  'FAILED',
] as const
export type EvaluationRunStatus = (typeof EVALUATION_RUN_STATUSES)[number]

/** 평가 단계. 실행 전이나 끝난 뒤에는 null일 수 있다. */
export type EvaluationStage = 'JEV' | 'COMPOSITE'

export interface EvaluationFailure {
  bookId: number
  reason: string
}

/**
 * GET /api/scan-sessions/{sessionId}/evaluation-status 와 POST .../evaluations/retry 의 data.
 * processedBooks는 JEV 단계에서 처리한 도서(성공 + 실패 + 이미 평가돼 건너뜀)로 최대 totalBooks다.
 * jevSucceeded는 이 회차의 JEV 결과가 있는 도서, jevFailed는 이번 실행에서 실패한 도서다.
 * evaluatedBooks, notEvaluable, disposalCandidates는 종합 평가가 끝난 뒤에만 의미가 있다.
 */
export interface EvaluationStatusResponse {
  sessionId: number
  sessionStatus: 'IN_PROGRESS' | 'REVIEW' | 'COMPLETED'
  status: EvaluationRunStatus
  stage: EvaluationStage | null
  totalBooks: number
  processedBooks: number
  jevSucceeded: number
  jevFailed: number
  evaluatedBooks: number
  notEvaluable: number
  disposalCandidates: number
  startedAt: string | null
  completedAt: string | null
  retryable: boolean
  errorMessage: string | null
  failures: EvaluationFailure[]
}

/** 진행 중인 상태(주기적으로 다시 조회한다) */
export const isActiveRun = (status: EvaluationRunStatus | undefined): boolean =>
  status === 'PENDING' || status === 'RUNNING'

/** 더 이상 바뀌지 않는 상태 */
export const isFinishedRun = (status: EvaluationRunStatus | undefined): boolean =>
  status === 'COMPLETED' || status === 'PARTIALLY_FAILED' || status === 'FAILED'
