// 도서 평가 상세 조회 API(GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation)의 DTO 타입.
// 필드명, nullable 여부는 Backend EvaluationDetailResponse(origin/main)를 따른다. BigDecimal은 JSON 숫자다.
import type { BookLifecycleStatus } from '@/types/scan/analysis'
import type { ShelfInfo } from '@/types/scan/evaluation'
import type { CriterionType } from './settings'

/** Backend CandidateStatus. UNDECIDED는 JEV 원본 결과에만 있다. */
export type EvaluationCandidateStatus = 'KEEP' | 'DISPOSAL_REVIEW' | 'NOT_EVALUABLE' | 'UNDECIDED'

/** JEV: JEV 원본 결과(희소성·내용 유효성), BACKEND: Backend 계산(수요성·중복성·물리적 상태) */
export type EvaluatorType = 'JEV' | 'BACKEND'

export interface EvaluationDetailBook {
  bookId: number
  registrationNo: string
  title: string
  author: string | null
  callNumber: string
  lifecycleStatus: BookLifecycleStatus
  loanStatus: string
  /** 복본기호(예: C.2). 없으면 null */
  copyNumber: string | null
  publishedYear: number | null
}

/** Backend 종합 결과. reason은 선정 근거(여러 줄 문장)다. */
export interface EvaluationComposite {
  /** 조치 저장(PUT /api/evaluations/{evaluationId}/disposal-decision)에 쓰는 종합 평가 ID */
  evaluationId: number
  /** 평가 불가이면 null */
  finalScore: number | null
  candidateStatus: EvaluationCandidateStatus
  profileVersion: string
  reason: string | null
  evaluatedAt: string
  /** 이 평가에 쓴 기준 점수(선정 근거 문장에서 꺼낸 값). 지금의 설정과 다를 수 있고, 점수를 계산하지 않았으면 null */
  threshold: number | null
}

export interface EvaluationJevInfo {
  evaluationId: number
  modelVersion: string | null
  evaluatedAt: string
}

/** 평가축 하나. confidence·selectedGrade·probabilityDistribution은 JEV 평가축에만 있다. */
export interface EvaluationAxis {
  criterionType: CriterionType
  evaluatorType: EvaluatorType
  modelVersion: string | null
  rawScore: number | null
  normalizedScore: number | null
  confidence: number | null
  selectedGrade: number | null
  probabilityDistribution: Record<string, number> | null
}

/**
 * 평가축 하나가 종합 점수에 반영된 값(평가 시점 그대로). weight는 0~1이고 합이 1이며, contribution = score × weight다.
 * 점수가 없는 평가축은 score·weight·contribution이 null이다. basis는 점수의 근거 문장이다.
 * 선정 근거 문장에 없는 평가축은 빠지고, 평가축 순서는 axes와 같다.
 */
export interface EvaluationContribution {
  criterionType: CriterionType
  score: number | null
  weight: number | null
  contribution: number | null
  basis: string | null
}

/** 화면에 함께 보여 주는 현재 사실: 최근 recentLoanYears년의 대출 건수, 같은 청구기호의 도서 수(자기 포함) */
export interface EvaluationFacts {
  recentLoanYears: number
  recentLoanCount: number
  copyCount: number
}

/**
 * 종합 평가가 없으면 404(EVAL_006)다. 가중치와 평가 근거는 contributions, 평가에 쓴 기준 점수는 composite.threshold로 온다.
 * JEV 결과는 종합 평가보다 나중에 저장될 수 있어, jev가 있어도 종합 점수에 반영되지 않았을 수 있다(각 evaluatedAt으로
 * 구분한다). JEV 축의 rawScore는 0~4 단계 점수, normalizedScore는 0~100이고, 확률 분포의 키는 단계 번호, 값은 0~1이다.
 * 결과가 없는 평가축은 axes에서 빠진다.
 */
export interface EvaluationDetailResponse {
  sessionId: number
  book: EvaluationDetailBook
  /** 도서의 현재 서가. 지정되지 않았으면 null */
  shelf: ShelfInfo | null
  composite: EvaluationComposite
  /** 이 회차의 JEV 평가 정보. 없으면 null */
  jev: EvaluationJevInfo | null
  axes: EvaluationAxis[]
  /** 종합 점수에 반영한 평가축별 점수·가중치·기여도·근거. 선정 근거 문장을 읽지 못하면 빈 배열 */
  contributions: EvaluationContribution[]
  /** 도서 정보를 읽을 수 없으면 null */
  facts: EvaluationFacts | null
}
