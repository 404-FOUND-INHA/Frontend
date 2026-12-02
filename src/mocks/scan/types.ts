// Mock 저장소 내부 모델. 실제 API 계약이 아니라 DB 테이블(shelf, scan_session, scan_session_shelf,
// book, book_observation, observation_match_candidate, review, app_user, missing_candidate)을 단순화한 것이다.
import type {
  BookLifecycleStatus,
  CandidateReason,
  ObservationAnalysisStatus,
  ObservationStatusReason,
  ScanShelfStatus,
} from '@/types/scan/analysis'
import type { ScanSessionStatus } from '@/types/scan/api'
import type { CompositeCandidateStatus } from '@/types/scan/evaluation'
import type { EvaluationRunStatus } from '@/types/scan/evaluationRun'
import type { MissingCandidateStatus } from '@/types/scan/missingCandidate'
import type { ConditionSeverity, ConditionType } from '@/types/conditionReport'
import type { MisplacementAction } from '@/types/scan/misplacement'
import type { ReviewAction, ReviewFinalStatus } from '@/types/scan/review'

export interface MockShelf {
  id: number
  shelfCode: string
  zone: string | null
  floorNo: number | null
  widthCm: number | null
  depthCm: number | null
  /** 지도 좌표. 해석(단위, 기준점)은 seedShelfPositions.ts 설명을 따른다. */
  mapX: number | null
  mapY: number | null
  rotationDegree: number | null
  displayOrder: number | null
  active: boolean
}

/** 응답 DTO에서 저장하지 않고 계산하는 값(processingStage, floorNo)을 뺀 회차 */
export interface MockSession {
  id: number
  sessionName: string
  status: ScanSessionStatus
  zone: string | null
  plannedStartDate: string | null
  startedAt: string | null
  finalizedAt: string | null
  /** 회차를 확정한 사용자. finalizedAt과 함께 COMPLETED에만 있다. 회차 조회 응답에는 담지 않는다. */
  finalizedBy: number | null
  createdAt: string
}

export type MockScanShelfStatus = ScanShelfStatus

/**
 * 회차의 점검 대상 서가. 회차 생성 시점의 활성 서가가 등록된다.
 * 관측 수(detectedBookCount)와 촬영 시각(scannedAt)은 저장하지 않고 관측에서 계산한다.
 */
export interface MockSessionShelf {
  sessionId: number
  shelfId: number
  scanStatus: MockScanShelfStatus
}

/** 대출 상태 (Backend LoanStatus). 소재불명 후보에서 대출 중과 분실 처리 도서를 제외하는 데 쓴다. */
export type MockLoanStatus = 'AVAILABLE' | 'ON_LOAN' | 'RESERVED' | 'LOST'

/** 도서 원장. currentShelfId와 loanStatus는 조회 응답에 담지 않는다. */
export interface MockBook {
  author?: string
  isbn?: string
  publisher?: string
  publishedYear?: number
  classificationNo?: string
  bookSymbol?: string
  createdAt?: string
  id: number
  registrationNo: string
  title: string
  callNumber: string
  copyNumber: string | null
  lifecycleStatus: BookLifecycleStatus
  /** 정상 배치 서가. 회차를 확정해도 바뀌지 않는다. */
  expectedShelfId: number | null
  /** 마지막으로 확인한 서가. 회차를 확정하면 관측 서가가 된다. */
  currentShelfId: number | null
  loanStatus: MockLoanStatus
  widthCm: number | null
}

export interface MockCandidate {
  rank: number
  reason: CandidateReason | null
  bookId: number
}

/**
 * 관측 1건과 자동 분석 결과. 판정은 시드(또는 테스트 데이터)가 정해 두며 Mock은 매칭을 수행하지 않는다.
 * Backend는 detectedShelfId에 NULL을 허용하지만 결과 수신 시 항상 채우므로 Mock에서는 필수다.
 */
export interface MockObservation {
  id: number
  sessionId: number
  shelfId: number
  detectedOrder: number
  xPositionCm: number | null
  detectedLabelRaw: string | null
  detectedTitle: string | null
  detectedClassificationNo: string | null
  detectedBookSymbol: string | null
  detectedCopyNumber: string | null
  detectedAt: string | null
  receivedAt: string
  analysisStatus: ObservationAnalysisStatus
  statusReason: ObservationStatusReason | null
  matchConfidence: number | null
  bookId: number | null
  candidates: MockCandidate[]
}

/** 검토자 (app_user 중 응답에 필요한 값) */
export interface MockUser {
  id: number
  name: string
}

/**
 * 관측 1건에 대한 사서의 검토 결과(관측당 최대 1건). 자동 분석 결과(MockObservation)는 바꾸지 않고 따로 보관한다.
 * 검토 건수와 완료 여부는 저장하지 않고 이 기록에서 계산한다.
 */
export interface MockReview {
  id: number
  observationId: number
  action: ReviewAction
  finalStatus: ReviewFinalStatus
  finalBookId: number | null
  reviewerId: number
  comment: string | null
  reviewedAt: string
}

/** 오배치 관측 1건에 대한 사서의 조치(관측당 최대 1건, misplacement_decision) */
export interface MockMisplacementDecision {
  id: number
  observationId: number
  sessionId: number
  bookId: number
  detectedShelfId: number
  decision: MisplacementAction
  memo: string | null
  expectedShelfId: number | null
  decidedBy: number
  decidedAt: string
  /** 검토 변경·취소로 무효 표시한 시각과 이유 */
  invalidatedAt: string | null
  invalidatedReason: 'REVIEW_CHANGED' | 'REVIEW_CANCELED' | null
}

/**
 * 회차를 확정할 때 점검에서 발견되지 않은 도서(소재불명 후보). 회차·도서당 최대 1건이다.
 * 연속 미발견 횟수는 생성할 때 정해 저장한다. 확인 결과는 다시 기록하면 덮어쓴다.
 */
export interface MockMissingCandidate {
  id: number
  sessionId: number
  bookId: number
  expectedShelfId: number
  consecutiveMissingCount: number
  status: MissingCandidateStatus
  reviewedBy: number | null
  reviewedAt: string | null
  note: string | null
  /** 회차 확정 시각 */
  createdAt: string
}

/**
 * 회차의 도서 1권에 대한 종합 평가(book_evaluation의 BACKEND 결과). 회차·도서당 최대 1건이다.
 * 점수와 판정은 시드(또는 테스트 데이터)가 정해 두며 Mock은 평가를 실행하거나 점수를 계산하지 않는다.
 */
export interface MockEvaluation {
  id: number
  sessionId: number
  bookId: number
  /** 평가 불가(NOT_EVALUABLE)이면 null */
  finalScore: number | null
  candidateStatus: CompositeCandidateStatus
  profileVersion: string
  evaluatedAt: string
}

/**
 * 회차 가치평가 실행(evaluation_run)의 Mock. 시작 시각과 시나리오만 저장하고 진행 상태는 지금 시각으로 계산한다.
 * (mocks/scan/evaluationRun.ts)
 */
export interface MockEvaluationRun {
  id: number
  sessionId: number
  startedAtMs: number
  startedAt: string
  /** 평가 대상 도서(회차에서 발견을 확정한 도서) */
  targets: number[]
  /** 이전 실행에서 JEV 결과가 있어 다시 평가하지 않는 도서 */
  reused: number[]
  /** 이전 실행을 다시 시도한 실행인가 */
  retry: boolean
  outcome: 'COMPLETED' | 'PARTIALLY_FAILED' | 'FAILED'
  failedBookIds: number[]
  /** 끝난 실행의 평가 결과를 이미 만들었는가 */
  materialized: boolean
}

/** 도서 오손 기록(book_condition_report) */
export interface MockConditionReport {
  id: number
  bookId: number
  sessionId: number | null
  reporterId: number
  conditionType: ConditionType
  severity: ConditionSeverity
  note: string | null
  imageUrl: string | null
  reportedAt: string
}

export interface MockData {
  shelves: MockShelf[]
  sessions: MockSession[]
  sessionShelves: MockSessionShelf[]
  books: MockBook[]
  observations: MockObservation[]
  users: MockUser[]
  reviews: MockReview[]
  missingCandidates: MockMissingCandidate[]
  evaluations: MockEvaluation[]
  /** 시드에는 없다. 화면에서 등록하면 쌓인다. */
  conditionReports?: MockConditionReport[]
  /** 시드에는 없다. 화면에서 조치하면 쌓인다. */
  misplacementDecisions?: MockMisplacementDecision[]
  /** 시드에는 없다. 회차를 확정하면 쌓인다. */
  evaluationRuns?: MockEvaluationRun[]
  /** 스냅샷에만 있다. 조회한 시각의 회차별 평가 상태로, 폐기 조치 저장 규칙이 쓴다. */
  evaluationRunStates?: Record<number, EvaluationRunStatus>
}
