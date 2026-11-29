// 기준 변경 예상 영향(미리보기) API(POST /api/evaluation/settings/preview)의 DTO 타입.
// 필드명, nullable 여부는 Backend(EvaluationPreviewRequest, EvaluationPreviewResponse)를 따른다.
import type { CriterionWeight } from './settings'

/** 저장하지 않은 기준. 규칙은 설정 저장 요청과 같다. sessionId를 생략하면 종합 평가를 가장 최근에 실행한 회차다. */
export interface EvaluationPreviewRequest {
  disposalThreshold: number
  weights: CriterionWeight[]
  sessionId?: number
}

/** 판정별 도서 수. 합계는 evaluatedBooks와 같다. */
export interface PreviewCounts {
  disposalReview: number
  keep: number
  notEvaluable: number
}

/**
 * 같은 회차의 같은 평가축 점수로 현재 활성 기준(current)과 요청 기준(preview)을 각각 계산한 결과.
 * 종합 평가를 실행한 회차가 없으면 회차 정보가 null이고 모든 수가 0이다.
 */
export interface EvaluationPreviewResponse {
  sessionId: number | null
  sessionName: string | null
  zone: string | null
  evaluatedBooks: number
  current: PreviewCounts
  preview: PreviewCounts
}
