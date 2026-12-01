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
 * 종합 평가가 없으면 404(EVAL_006)다. 가중치와 기준 점수는 구조화되어 오지 않고 composite.reason 문장에만 있다.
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
}
