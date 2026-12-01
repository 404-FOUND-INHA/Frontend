// 폐기 검토 후보 조회 API(GET /api/scan-sessions/{sessionId}/disposal-candidates, .../by-shelf)의 DTO 타입.
// 필드명, 타입, nullable 여부는 Backend 코드(origin/main)의 EvaluationListResponse, EvaluationItem, ShelfInfo를 따른다.
// BigDecimal(점수, 지도 좌표)은 JSON 숫자다.
import type { LoanStatus } from '@/types/book'
import type { CriterionType } from '@/types/evaluation/settings'
import type { BookLifecycleStatus } from './analysis'
import type { PageResponse } from './api'

/**
 * 회차의 종합 평가 판정. Backend CandidateStatus의 UNDECIDED는 JEV 원본 결과에만 있고 종합 평가 응답에는 없다.
 * NOT_EVALUABLE은 점수가 없는 평가축이 있어 판정하지 못한 도서이며 폐기 검토 후보가 아니다.
 */
export type CompositeCandidateStatus = 'KEEP' | 'DISPOSAL_REVIEW' | 'NOT_EVALUABLE'

/** 도서의 현재 서가 위치. 서가 코드 외의 값은 서가에 등록되지 않았으면 null이다. */
export interface ShelfInfo {
  shelfId: number
  shelfCode: string
  zone: string | null
  floorNo: number | null
  shelfNo: number | null
  levelNo: number | null
  mapX: number | null
  mapY: number | null
  mapZ: number | null
}

export interface EvaluationItem {
  evaluationId: number
  bookId: number
  title: string
  registrationNo: string
  callNumber: string
  /** 종합 점수(0~100, 소수 둘째 자리). 높을수록 폐기 검토 필요성이 크다. 평가 불가이면 null */
  finalScore: number | null
  candidateStatus: CompositeCandidateStatus
  /** 계산에 쓴 평가 설정 버전. 저장된 설정이 없으면 "default" */
  profileVersion: string
  evaluatedAt: string
  /** 현재 서가가 지정되지 않은 도서는 null */
  shelf: ShelfInfo | null
}

/** 필터와 페이지에 상관없이 회차 전체를 센다. total은 종합 평가가 저장된 도서 수다. */
export interface EvaluationSummary {
  total: number
  disposalReview: number
  keep: number
  notEvaluable: number
}

/** 목록 필드의 이름은 page다. 점수 내림차순, 같으면 도서 ID 오름차순이다. */
export interface EvaluationListResponse {
  summary: EvaluationSummary
  page: PageResponse<EvaluationItem>
}

export interface ShelfCandidateBook {
  bookId: number
  title: string
  callNumber: string
  finalScore: number | null
}

/** 서가 하나의 후보. maxScore는 가장 높은 종합 점수이고 books는 점수 내림차순, 같으면 도서 ID 순이다. */
export interface ShelfCandidateGroup {
  /** 현재 서가가 지정되지 않은 도서의 묶음은 null */
  shelf: ShelfInfo | null
  candidateCount: number
  maxScore: number | null
  books: ShelfCandidateBook[]
}

/**
 * GET /api/scan-sessions/{sessionId}/disposal-candidates/by-shelf (Backend ShelfCandidatesResponse). 페이지가 없다.
 * 조회 시점의 현재 서가로 묶으며 후보가 없는 서가는 나오지 않는다. 후보 수 내림차순, 같으면 서가 코드 순이고
 * 서가 미지정 묶음은 마지막이다. 평가 현황(summary)은 담지 않는다.
 */
export interface ShelfCandidatesResponse {
  totalCandidates: number
  shelves: ShelfCandidateGroup[]
}

/** 쿼리 파라미터. page는 0부터이고 size는 1~100으로 보정된다. */
export interface DisposalCandidateListParams {
  page?: number
  size?: number
}

/** 평가 주체. Backend가 계산한 축과 JEV가 판단한 축 */
export type EvaluatorType = 'BACKEND' | 'JEV'

/**
 * 평가축 하나의 결과(Backend EvaluationDetailResponse.Axis). 신뢰도·선택 단계·확률 분포는 JEV 축에만 있다.
 * JEV의 rawScore는 0~4 단계 점수, normalizedScore는 0~100이다.
 */
export interface EvaluationAxis {
  criterionType: CriterionType
  evaluatorType: EvaluatorType
  /** Backend 축은 평가 설정 버전, JEV 축은 모델 이름 */
  modelVersion: string
  rawScore: number | null
  normalizedScore: number | null
  confidence: number | null
  selectedGrade: number | null
  /** 키는 단계 번호 문자열, 값은 0~1 */
  probabilityDistribution: Record<string, number> | null
}

/**
 * GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation. 종합 평가가 없으면 404(EVAL_006)다.
 * 가중치와 기준 점수는 구조화되어 오지 않고 composite.reason 문장에만 있다. JEV 결과는 종합 평가보다 나중에 저장될 수
 * 있어, jev가 있어도 종합 점수에 반영되지 않았을 수 있다(각 evaluatedAt으로 구분한다).
 */
export interface EvaluationDetailResponse {
  sessionId: number
  book: {
    bookId: number
    registrationNo: string
    title: string
    author: string | null
    callNumber: string
    lifecycleStatus: BookLifecycleStatus
    loanStatus: LoanStatus
  }
  /** 도서의 현재 서가. 지정되지 않았으면 null */
  shelf: ShelfInfo | null
  composite: {
    evaluationId: number
    finalScore: number | null
    candidateStatus: CompositeCandidateStatus
    profileVersion: string
    reason: string | null
    evaluatedAt: string
  }
  /** JEV 평가가 저장되지 않았으면 null */
  jev: { evaluationId: number; modelVersion: string; evaluatedAt: string } | null
  /** 평가축 순서(CRITERION_TYPES). 결과가 없는 축은 빠진다. */
  axes: EvaluationAxis[]
}
